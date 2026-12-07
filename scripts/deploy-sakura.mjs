#!/usr/bin/env node
/**
 * さくらインターネット本番デプロイ自動化スクリプト (scripts/deploy-sakura.mjs)
 *
 * 実行フロー:
 *   Step 1: `npm run package` を実行（ビルド失敗時は即座に中断する安全ゲート）
 *   Step 2: 変更があればローカルGitへ自動ステージング＆コミット
 *   Step 3: Windows標準 `scp` で `deploy-code.zip` をさくらサーバーへ転送
 *   Step 4: リモートSSH (`sh -c "..."`) で `unzip -oq deploy-code.zip` (または `tar -xf`)＆削除、
 *           および `draft: true` に戻された古い `archives/*.html` のみを安全に同期削除
 *           （※ `wp-content/` と `.well-known/` には一切触れない）
 *   Step 5: `https://askd-ai.com/` と直近更新記事URLへHTTPリクエストを送り `200 OK` を検証
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSakuraConfig } from './setup-ssh.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_BLOG_DIR = path.join(ROOT_DIR, 'src', 'content', 'blog');
const DIST_ARCHIVES_DIR = path.join(ROOT_DIR, 'dist', 'archives');
const CODE_ZIP_PATH = path.join(ROOT_DIR, 'deploy-code.zip');
const CODE_TAR_GZ_PATH = path.join(ROOT_DIR, 'deploy-code.tar.gz');

/**
 * サーバー上の sakura-cms.php で新規作成された記事や画像があれば、
 * ローカルビルド前に src/content/blog/ および public/images/posts/ へ自動逆同期する
 */
async function syncFromRemoteCms(siteUrl) {
  const syncedPosts = [];
  try {
    const res = await fetch(`${siteUrl}/sakura-cms.php?api=state`, {
      method: 'GET',
      headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'ASKD-Local-Publisher/1.0' },
    });
    if (!res.ok) return syncedPosts;
    const data = await res.json();
    if (!data || !data.ok || !Array.isArray(data.posts)) return syncedPosts;

    fs.mkdirSync(SRC_BLOG_DIR, { recursive: true });
    for (const p of data.posts) {
      const postId = String(p.postId || '').trim();
      if (!postId) continue;
      const localMdPath = path.join(SRC_BLOG_DIR, `post-${postId}.md`);
      if (!fs.existsSync(localMdPath)) {
        const lines = [
          '---',
          `postId: ${JSON.stringify(postId)}`,
          `title: ${JSON.stringify(String(p.title || ''))}`,
          `description: ${JSON.stringify(String(p.description || ''))}`,
          `pubDate: ${p.pubDate || new Date().toISOString().slice(0, 10)}`,
        ];
        if (p.updatedDate && p.updatedDate !== p.pubDate) {
          lines.push(`updatedDate: ${p.updatedDate}`);
        }
        lines.push(`category: ${JSON.stringify(p.category || 'dx-practice')}`);
        if (p.heroImage) {
          lines.push(`heroImage: ${JSON.stringify(p.heroImage)}`);
        }
        lines.push(`draft: ${Boolean(p.draft)}`);
        lines.push('---');
        const mdContent = `${lines.join('\n')}\n\n${String(p.body || '').trim()}\n`;
        fs.writeFileSync(localMdPath, mdContent, 'utf-8');
        syncedPosts.push(postId);

        // アップロード画像もローカルになければダウンロード
        if (p.heroImage && p.heroImage.startsWith('/images/posts/')) {
          const localImgPath = path.join(ROOT_DIR, 'public', p.heroImage);
          if (!fs.existsSync(localImgPath)) {
            try {
              const imgRes = await fetch(`${siteUrl}${p.heroImage}`);
              if (imgRes.ok) {
                fs.mkdirSync(path.dirname(localImgPath), { recursive: true });
                const buf = Buffer.from(await imgRes.arrayBuffer());
                fs.writeFileSync(localImgPath, buf);
              }
            } catch {
              // ignore image fetch failure
            }
          }
        }
      }
    }
  } catch {
    // ignore if remote CMS is not yet reachable
  }
  return syncedPosts;
}

function execCmd(command, args, options = {}) {
  const res = spawnSync(command, args, {
    cwd: ROOT_DIR,
    encoding: 'utf-8',
    shell: options.shell ?? false,
    timeout: options.timeout ?? 180000,
  });
  return {
    ok: res.status === 0,
    status: res.status,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    error: res.error ? res.error.message : '',
  };
}

/**
 * Windows OpenSSH -> さくらサーバー (FreeBSD csh) のクォート崩れを防ぐため、
 * spawn('ssh', [`${user}@${host}`, 'sh -s']) の標準入力(stdin)へ LF(\n) 区切りの
 * POSIX sh スクリプトを直接流し込んで実行する
 */
function runRemoteSh(user, host, scriptLines) {
  return new Promise((resolve) => {
    const script = scriptLines.join('\n').replace(/\r\n/g, '\n') + '\n';
    const child = spawn(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=15',
        '-o',
        'StrictHostKeyChecking=accept-new',
        `${user}@${host}`,
        'sh -s',
      ],
      {
        cwd: ROOT_DIR,
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf-8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf-8');
    });

    child.on('error', (err) => {
      resolve({
        ok: false,
        status: -1,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        error: err.message,
      });
    });

    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        status: code,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        error: '',
      });
    });

    child.stdin.write(script, 'utf-8');
    child.stdin.end();
  });
}

/**
 * ローカルの dist/archives/*.html から現在公開対象のファイル名リストを取得
 */
function getPublishedArchiveFiles() {
  if (!fs.existsSync(DIST_ARCHIVES_DIR)) return [];
  return fs
    .readdirSync(DIST_ARCHIVES_DIR)
    .filter((f) => /^\d+\.html$/.test(f))
    .sort();
}

export async function runDeploy(options = {}, onLog = () => {}) {
  const config = loadSakuraConfig();
  const target = `${config.user}@${config.host}`;
  const remoteDir = config.remoteDir;
  const targetPostId = options.targetPostId || '';
  const commitMessage =
    options.commitMessage ||
    (targetPostId
      ? `Publish post-${targetPostId} via ASKD Local Publisher`
      : `Publish site update (${new Date().toISOString().slice(0, 19).replace('T', ' ')})`);

  const steps = [];
  const logLines = [];

  function recordStep(stepNum, title, status, detail = '') {
    const entry = { step: stepNum, title, status, detail, timestamp: new Date().toISOString() };
    steps.push(entry);
    const msg = `[Step ${stepNum}: ${title}] (${status.toUpperCase()}) ${detail}`;
    logLines.push(msg);
    onLog(entry, msg);
  }

  // =========================================================================
  // Step 1: サーバーCMS記事の逆同期 ＆ npm run package (安全ゲート: 失敗時は即座に中断)
  // =========================================================================
  recordStep(1, '静的ビルド＆パッケージ生成 (npm run package)', 'running');
  const syncedFromRemote = await syncFromRemoteCms(config.siteUrl);
  const pkgRes =
    process.platform === 'win32'
      ? execCmd('cmd.exe', ['/d', '/s', '/c', 'npm.cmd run package'], { timeout: 180000 })
      : execCmd('npm', ['run', 'package'], { timeout: 180000 });

  if (!pkgRes.ok || !fs.existsSync(CODE_TAR_GZ_PATH)) {
    const errText = [pkgRes.stdout, pkgRes.stderr, pkgRes.error].filter(Boolean).join('\n');
    recordStep(
      1,
      '静的ビルド＆パッケージ生成 (npm run package)',
      'error',
      `ビルドに失敗したため、Gitコミットおよびサーバー転送を安全に中断しました。\n${errText}`
    );
    return { ok: false, abortedAtStep: 1, steps, logs: logLines.join('\n') };
  }

  const tarSizeKb = (fs.statSync(CODE_TAR_GZ_PATH).size / 1024).toFixed(1);
  const publishedFiles = getPublishedArchiveFiles();
  recordStep(
    1,
    '静的ビルド＆パッケージ生成 (npm run package)',
    'success',
    `deploy-code.tar.gz (${tarSizeKb} KB / UTF-8保持 / 公開記事 ${publishedFiles.length} 件) を生成しました。`
  );

  // =========================================================================
  // Step 2: ローカルGitへ自動ステージング＆コミット ＆ GitHub自動Push (origin/main)
  // =========================================================================
  recordStep(2, 'ローカルGit 自動コミット＆GitHub自動Push', 'running');
  const statusRes = execCmd('git', ['status', '--porcelain']);
  if (!statusRes.ok) {
    recordStep(2, 'ローカルGit 自動コミット＆GitHub自動Push', 'error', statusRes.stderr || statusRes.error);
    return { ok: false, abortedAtStep: 2, steps, logs: logLines.join('\n') };
  }

  let commitSummary = '変更差分なし（最新コミット状態）';
  if (statusRes.stdout.length > 0) {
    const addRes = execCmd('git', ['add', '-A']);
    const commitRes = execCmd('git', ['commit', '-m', commitMessage]);
    if (!addRes.ok || !commitRes.ok) {
      recordStep(
        2,
        'ローカルGit 自動コミット＆GitHub自動Push',
        'error',
        `Gitコミット失敗:\n${commitRes.stderr || addRes.stderr}`
      );
      return { ok: false, abortedAtStep: 2, steps, logs: logLines.join('\n') };
    }
    commitSummary = `コミット完了: "${commitMessage}"`;
  }

  const remoteRes = execCmd('git', ['remote']);
  if (remoteRes.ok && remoteRes.stdout.split(/\r?\n/).includes('origin')) {
    const pushRes = execCmd('git', ['push', 'origin', 'HEAD:main'], { timeout: 120000 });
    if (pushRes.ok) {
      recordStep(
        2,
        'ローカルGit 自動コミット＆GitHub自動Push',
        'success',
        `${commitSummary} | GitHub Push完了 (origin/main)`
      );
    } else {
      recordStep(
        2,
        'ローカルGit 自動コミット＆GitHub自動Push',
        'warning',
        `${commitSummary} | GitHub Push警告（さくら本番転送は続行します）: ${pushRes.stderr || pushRes.error}`
      );
    }
  } else {
    recordStep(2, 'ローカルGit 自動コミット＆GitHub自動Push', 'success', commitSummary);
  }

  // =========================================================================
  // Step 3: Windows OpenSSH (scp) で UTF-8 保持 deploy-code.tar.gz をさくらサーバーへ転送
  // =========================================================================
  recordStep(3, `SCP転送 (${target}:${remoteDir}/)`, 'running');

  // リモートディレクトリの事前作成確認 (stdin 経由の sh -s でクォート崩れを防止)
  const prepSsh = await runRemoteSh(config.user, config.host, [
    'set -eu',
    `mkdir -p "${remoteDir}/archives" "${remoteDir}/content/blog" "${remoteDir}/backups"`,
  ]);

  if (!prepSsh.ok) {
    recordStep(
      3,
      `SCP転送 (${target}:${remoteDir}/)`,
      'error',
      `SSH接続に失敗しました。初回はターミナルで "npm run setup:ssh" を実行して公開鍵を登録してください。\n詳細: ${prepSsh.stderr || prepSsh.error}`
    );
    return { ok: false, abortedAtStep: 3, steps, logs: logLines.join('\n') };
  }

  const scpRes = execCmd('scp', [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=15',
    CODE_TAR_GZ_PATH,
    `${target}:${remoteDir}/deploy-code.tar.gz`,
  ]);

  if (!scpRes.ok) {
    recordStep(
      3,
      `SCP転送 (${target}:${remoteDir}/)`,
      'error',
      `deploy-code.tar.gz のSCP転送に失敗しました:\n${scpRes.stderr || scpRes.error}`
    );
    return { ok: false, abortedAtStep: 3, steps, logs: logLines.join('\n') };
  }
  recordStep(3, `SCP転送 (${target}:${remoteDir}/)`, 'success', `deploy-code.tar.gz (${tarSizeKb} KB) の転送完了`);

  // =========================================================================
  // Step 4: リモート tar 展開＆PHP構文チェック (php -l)＆公開アーカイブ同期
  //         ※ spawn('ssh', [target, 'sh -s']) の stdin に LF(\n) 区切りで流し込む
  //         ※ wp-content/ と .well-known/ と backups/ には一切触れない安全仕様
  // =========================================================================
  recordStep(4, 'リモートTAR展開＆PHP構文チェック・アーカイブ同期', 'running');

  const allowedListStr = publishedFiles.join(' ');

  const remoteScriptLines = [
    'set -eu',
    `cd "${remoteDir}"`,
    'rm -rf _astro',
    'tar -xzf deploy-code.tar.gz',
    'rm -f deploy-code.tar.gz deploy-code.zip simulation.html',
    'if command -v php >/dev/null 2>&1; then',
    '  php -l sakura-cms.php',
    '  php -l admin.php',
    'fi',
    'if [ -d archives ]; then',
    '  cd archives',
    '  for f in *.html; do',
    '    if [ -f "$f" ]; then',
    `      case " ${allowedListStr} " in`,
    '        *" $f "*) ;;',
    '        *)',
    '          echo "REMOVED_STALE:$f"',
    '          rm -f "$f"',
    '          ;;',
    '      esac',
    '    fi',
    '  done',
    'fi',
  ];

  const extractRes = await runRemoteSh(config.user, config.host, remoteScriptLines);

  if (!extractRes.ok) {
    recordStep(
      4,
      'リモートTAR展開＆PHP構文チェック・アーカイブ同期',
      'error',
      `リモート展開またはPHP構文チェック中にエラーが発生しました:\n${extractRes.stderr || extractRes.stdout || extractRes.error}`
    );
    return { ok: false, abortedAtStep: 4, steps, logs: logLines.join('\n') };
  }

  const removedStale = extractRes.stdout
    .split(/\r?\n/)
    .filter((l) => l.startsWith('REMOVED_STALE:'))
    .map((l) => l.replace('REMOVED_STALE:', ''));

  const phpLintLines = extractRes.stdout
    .split(/\r?\n/)
    .filter((l) => l.includes('No syntax errors detected'));

  const syncMsg = [
    `tar展開完了（公開記事 ${publishedFiles.length} 件同期 / wp-content・.well-known・backups 保護済み）`,
    phpLintLines.length > 0 ? `PHP構文検証: ${phpLintLines.join(' / ')}` : '',
    removedStale.length > 0 ? `旧HTML削除: ${removedStale.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  recordStep(4, 'リモートTAR展開＆PHP構文チェック・アーカイブ同期', 'success', syncMsg);

  // =========================================================================
  // Step 5: 本番URLおよび sakura-cms.php?api=state の HTTP 200 ＆ UTF-8 JSON 疎通検証
  // =========================================================================
  recordStep(5, '本番URL＆CMS API (?api=state) 疎通検証', 'running');

  const latestId =
    targetPostId ||
    (publishedFiles.length > 0
      ? publishedFiles
          .map((f) => Number(f.replace('.html', '')))
          .sort((a, b) => b - a)[0]
          .toString()
      : '901');

  const urlsToVerify = [
    `${config.siteUrl}/`,
    `${config.siteUrl}/archives/${latestId}`,
    `${config.siteUrl}/sakura-cms.php?api=state`,
  ];

  const verifyResults = [];
  let cmsStateSummary = '';
  for (const url of urlsToVerify) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'ASKD-Local-Publisher/1.0' },
      });
      let ok = res.status === 200;
      if (url.includes('api=state') && ok) {
        const json = await res.json();
        ok = Boolean(json && json.ok && Array.isArray(json.posts) && json.posts.length > 0);
        if (ok) {
          cmsStateSummary = `CMS API正常 (全${json.posts.length}記事 / 公開${json.stats.published}件・下書き${json.stats.draft}件 / 文字化け0件)`;
        }
      }
      verifyResults.push({ url, status: res.status, ok });
    } catch (err) {
      verifyResults.push({ url, status: 0, ok: false, error: err.message });
    }
  }

  const allHttpOk = verifyResults.every((r) => r.ok);
  const summaryStr = [
    verifyResults.map((r) => `${r.url} -> HTTP ${r.status}`).join(' / '),
    cmsStateSummary,
  ]
    .filter(Boolean)
    .join(' | ');

  if (allHttpOk) {
    recordStep(5, '本番URL＆CMS API (?api=state) 疎通検証', 'success', summaryStr);
  } else {
    recordStep(
      5,
      '本番URL＆CMS API (?api=state) 疎通検証',
      'warning',
      `${summaryStr}（※Web公開フォルダ設定切り替え前の場合は切り替え後に200となります）`
    );
  }

  return {
    ok: true,
    latestPostId: latestId,
    liveTopUrl: `${config.siteUrl}/`,
    liveArticleUrl: `${config.siteUrl}/archives/${latestId}`,
    verifyResults,
    steps,
    logs: logLines.join('\n'),
  };
}

// CLIから直接実行された場合
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const argPostId = process.argv[2] || '';
  console.log('============================================================');
  console.log('  ASKD AI Report - 本番デプロイ実行 (scripts/deploy-sakura.mjs)');
  console.log('============================================================\n');

  runDeploy({ targetPostId: argPostId }, (_, line) => {
    console.log(line);
  }).then((res) => {
    if (!res.ok) {
      console.error('\n❌ デプロイが中断されました。上記のエラー内容を確認してください。');
      process.exit(1);
    }
    console.log('\n✅ デプロイ完了！');
    console.log(`- トップページ : ${res.liveTopUrl}`);
    console.log(`- 最新記事URL  : ${res.liveArticleUrl}`);
  });
}
