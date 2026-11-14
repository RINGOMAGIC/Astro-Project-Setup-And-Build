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
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSakuraConfig } from './setup-ssh.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_ARCHIVES_DIR = path.join(ROOT_DIR, 'dist', 'archives');
const CODE_ZIP_PATH = path.join(ROOT_DIR, 'deploy-code.zip');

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
  // Step 1: npm run package (安全ゲート: 失敗時は即座に中断)
  // =========================================================================
  recordStep(1, '静的ビルド＆パッケージ生成 (npm run package)', 'running');
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const pkgRes = execCmd(npmBin, ['run', 'package'], {
    shell: process.platform === 'win32',
    timeout: 180000,
  });

  if (!pkgRes.ok || !fs.existsSync(CODE_ZIP_PATH)) {
    const errText = [pkgRes.stdout, pkgRes.stderr, pkgRes.error].filter(Boolean).join('\n');
    recordStep(
      1,
      '静的ビルド＆パッケージ生成 (npm run package)',
      'error',
      `ビルドに失敗したため、Gitコミットおよびサーバー転送を安全に中断しました。\n${errText}`
    );
    return { ok: false, abortedAtStep: 1, steps, logs: logLines.join('\n') };
  }

  const zipSizeKb = (fs.statSync(CODE_ZIP_PATH).size / 1024).toFixed(1);
  const publishedFiles = getPublishedArchiveFiles();
  recordStep(
    1,
    '静的ビルド＆パッケージ生成 (npm run package)',
    'success',
    `deploy-code.zip (${zipSizeKb} KB / 公開記事 ${publishedFiles.length} 件) を生成しました。`
  );

  // =========================================================================
  // Step 2: ローカルGitへ自動ステージング＆コミット
  // =========================================================================
  recordStep(2, 'ローカルGit 自動ステージング＆コミット', 'running');
  const statusRes = execCmd('git', ['status', '--porcelain']);
  if (!statusRes.ok) {
    recordStep(2, 'ローカルGit 自動ステージング＆コミット', 'error', statusRes.stderr || statusRes.error);
    return { ok: false, abortedAtStep: 2, steps, logs: logLines.join('\n') };
  }

  if (statusRes.stdout.length === 0) {
    recordStep(2, 'ローカルGit 自動ステージング＆コミット', 'success', '変更差分なし（最新コミット状態）');
  } else {
    const addRes = execCmd('git', ['add', '-A']);
    const commitRes = execCmd('git', ['commit', '-m', commitMessage]);
    if (!addRes.ok || !commitRes.ok) {
      recordStep(
        2,
        'ローカルGit 自動ステージング＆コミット',
        'error',
        `Gitコミット失敗:\n${commitRes.stderr || addRes.stderr}`
      );
      return { ok: false, abortedAtStep: 2, steps, logs: logLines.join('\n') };
    }
    recordStep(2, 'ローカルGit 自動ステージング＆コミット', 'success', `コミット完了: "${commitMessage}"`);
  }

  // =========================================================================
  // Step 3: Windows OpenSSH (scp) で deploy-code.zip をさくらサーバーへ転送
  // =========================================================================
  recordStep(3, `SCP転送 (${target}:${remoteDir}/)`, 'running');

  // リモートディレクトリの事前作成確認
  const prepSsh = execCmd('ssh', [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=10',
    '-o',
    'StrictHostKeyChecking=accept-new',
    target,
    `sh -c "mkdir -p ${remoteDir}/archives"`,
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
    CODE_ZIP_PATH,
    `${target}:${remoteDir}/deploy-code.zip`,
  ]);

  if (!scpRes.ok) {
    recordStep(
      3,
      `SCP転送 (${target}:${remoteDir}/)`,
      'error',
      `deploy-code.zip のSCP転送に失敗しました:\n${scpRes.stderr || scpRes.error}`
    );
    return { ok: false, abortedAtStep: 3, steps, logs: logLines.join('\n') };
  }
  recordStep(3, `SCP転送 (${target}:${remoteDir}/)`, 'success', `deploy-code.zip (${zipSizeKb} KB) の転送完了`);

  // =========================================================================
  // Step 4: リモート展開＆古い下書き化記事HTMLの同期削除
  //         ※ wp-content/ と .well-known/ には一切触れない安全仕様
  // =========================================================================
  recordStep(4, 'リモートZIP展開＆公開アーカイブ同期', 'running');

  // 公開中の archives/*.html ホワイトリスト (例: "270.html 429.html ... 901.html")
  const allowedListStr = publishedFiles.join(' ');

  // FreeBSD のログインシェル (csh/sh) 差異に影響されないよう sh -c "..." で実行
  const remoteScript = [
    `cd ${remoteDir}`,
    `(unzip -oq deploy-code.zip 2>/dev/null || tar -xf deploy-code.zip)`,
    `rm -f deploy-code.zip`,
    `if [ -d archives ]; then`,
    `  cd archives`,
    `  for f in *.html; do`,
    `    [ -e "$f" ] || continue`,
    `    keep=0`,
    `    for a in ${allowedListStr}; do`,
    `      if [ "$f" = "$a" ]; then keep=1; break; fi`,
    `    done`,
    `    if [ "$keep" = "0" ]; then`,
    `      echo "REMOVED_STALE:$f"`,
    `      rm -f "$f"`,
    `    fi`,
    `  done`,
    `fi`,
    `echo "DEPLOY_EXTRACT_OK"`,
  ].join(' && ');

  const extractRes = execCmd('ssh', [
    '-o',
    'BatchMode=yes',
    '-o',
    'ConnectTimeout=15',
    target,
    `sh -c '${remoteScript}'`,
  ]);

  if (!extractRes.ok || !extractRes.stdout.includes('DEPLOY_EXTRACT_OK')) {
    recordStep(
      4,
      'リモートZIP展開＆公開アーカイブ同期',
      'error',
      `リモート展開中にエラーが発生しました:\n${extractRes.stderr || extractRes.stdout}`
    );
    return { ok: false, abortedAtStep: 4, steps, logs: logLines.join('\n') };
  }

  const removedStale = extractRes.stdout
    .split(/\r?\n/)
    .filter((l) => l.startsWith('REMOVED_STALE:'))
    .map((l) => l.replace('REMOVED_STALE:', ''));

  const syncMsg =
    removedStale.length > 0
      ? `展開完了（下書きに戻された旧HTMLを削除: ${removedStale.join(', ')} / wp-content・.well-known 保護済み）`
      : `展開完了（公開記事 ${publishedFiles.length} 件同期 / wp-content・.well-known 保護済み）`;

  recordStep(4, 'リモートZIP展開＆公開アーカイブ同期', 'success', syncMsg);

  // =========================================================================
  // Step 5: 本番URLのHTTPステータス (200 OK) 自動検証
  // =========================================================================
  recordStep(5, '本番URL HTTP 200 疎通検証', 'running');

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
  ];

  const verifyResults = [];
  for (const url of urlsToVerify) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'ASKD-Local-Publisher/1.0' },
      });
      verifyResults.push({ url, status: res.status, ok: res.status === 200 });
    } catch (err) {
      verifyResults.push({ url, status: 0, ok: false, error: err.message });
    }
  }

  const allHttpOk = verifyResults.every((r) => r.ok);
  const summaryStr = verifyResults.map((r) => `${r.url} -> HTTP ${r.status}`).join(' / ');

  if (allHttpOk) {
    recordStep(5, '本番URL HTTP 200 疎通検証', 'success', summaryStr);
  } else {
    recordStep(
      5,
      '本番URL HTTP 200 疎通検証',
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
