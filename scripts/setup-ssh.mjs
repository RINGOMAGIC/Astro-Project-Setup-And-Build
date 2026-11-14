#!/usr/bin/env node
/**
 * さくらインターネット SSH公開鍵セットアップ＆疎通確認スクリプト (scripts/setup-ssh.mjs)
 *
 * 使い方:
 *   npm run setup:ssh
 *
 * 機能:
 *   1. .env (なければデフォルト設定) から接続先情報を読み込む
 *   2. ~/.ssh/id_ed25519 (および .pub) の存在を確認し、未作成なら自動生成する
 *   3. 公開鍵認証での接続をテストし、未登録の場合はパスワード入力1回のみで
 *      リモートの ~/.ssh/authorized_keys (700/600) に公開鍵を安全に追記登録する
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export function loadSakuraConfig() {
  const envPath = path.join(ROOT_DIR, '.env');
  const envVars = {};

  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
        envVars[key] = val;
      }
    }
  }

  return {
    host: process.env.SAKURA_HOST || envVars.SAKURA_HOST || 'ringomagic.sakura.ne.jp',
    user: process.env.SAKURA_USER || envVars.SAKURA_USER || 'ringomagic',
    remoteDir:
      process.env.SAKURA_REMOTE_DIR ||
      envVars.SAKURA_REMOTE_DIR ||
      '/home/ringomagic/www/askd-ai_astro',
    siteUrl: process.env.SITE_URL || envVars.SITE_URL || 'https://askd-ai.com',
  };
}

export function getSshPaths() {
  const sshDir = path.join(os.homedir(), '.ssh');
  const privateKeyPath = path.join(sshDir, 'id_ed25519');
  const publicKeyPath = path.join(sshDir, 'id_ed25519.pub');
  return { sshDir, privateKeyPath, publicKeyPath };
}

export function checkSshKeyState() {
  const config = loadSakuraConfig();
  const { sshDir, privateKeyPath, publicKeyPath } = getSshPaths();
  const hasKeyPair = fs.existsSync(privateKeyPath) && fs.existsSync(publicKeyPath);
  const publicKey = hasKeyPair ? fs.readFileSync(publicKeyPath, 'utf-8').trim() : '';

  return {
    config,
    sshDir,
    privateKeyPath,
    publicKeyPath,
    hasKeyPair,
    publicKey,
  };
}

export function testBatchSshConnection(config = loadSakuraConfig()) {
  const target = `${config.user}@${config.host}`;
  const res = spawnSync(
    'ssh',
    [
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=8',
      '-o',
      'StrictHostKeyChecking=accept-new',
      target,
      'sh -c "echo SSH_AUTH_OK"',
    ],
    { encoding: 'utf-8', timeout: 12000 }
  );

  const ok = res.status === 0 && (res.stdout || '').includes('SSH_AUTH_OK');
  return {
    ok,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

function main() {
  const state = checkSshKeyState();
  const { config, sshDir, privateKeyPath, publicKeyPath } = state;
  const target = `${config.user}@${config.host}`;

  console.log('============================================================');
  console.log('  ASKD AI Report - さくらインターネット SSH公開鍵セットアップ');
  console.log('============================================================');
  console.log(`接続先ターゲット : ${target}`);
  console.log(`リモート公開パス : ${config.remoteDir}`);
  console.log(`ローカル鍵パス   : ${privateKeyPath}\n`);

  // 1. 鍵ペアが無ければ生成
  if (!state.hasKeyPair) {
    console.log('[1/3] SSH鍵ペア (~/.ssh/id_ed25519) が見つかりません。新規生成します...');
    fs.mkdirSync(sshDir, { recursive: true });
    const gen = spawnSync(
      'ssh-keygen',
      ['-t', 'ed25519', '-N', '', '-f', privateKeyPath, '-C', 'askd-local-publisher'],
      { stdio: 'inherit' }
    );
    if (gen.status !== 0) {
      console.error('[エラー] ssh-keygen による鍵生成に失敗しました。');
      process.exit(1);
    }
    console.log('[OK] SSH鍵ペアを生成しました。\n');
  } else {
    console.log('[1/3] 既存のSSH鍵ペア (~/.ssh/id_ed25519) を確認しました。\n');
  }

  // 2. パスワードなし接続テスト
  console.log('[2/3] 公開鍵認証でのSSH疎通を確認しています...');
  const initialTest = testBatchSshConnection(config);
  if (initialTest.ok) {
    console.log('[OK] すでにパスワードなし（公開鍵認証）でSSH接続可能です！\n');
    console.log('[3/3] リモートディレクトリを確認しています...');
    const mkdirRes = spawnSync(
      'ssh',
      [
        '-o',
        'BatchMode=yes',
        target,
        `sh -c "mkdir -p ${config.remoteDir} && ls -la ${config.remoteDir} | head -n 5"`,
      ],
      { encoding: 'utf-8' }
    );
    if (mkdirRes.status === 0) {
      console.log(mkdirRes.stdout.trim());
      console.log('\n✅ セットアップ完了！管理コンソールからワンクリック公開が利用可能です。');
      return;
    }
  }

  // 3. 公開鍵の登録
  const pubKeyContent = fs.readFileSync(publicKeyPath, 'utf-8').trim();
  console.log('\n------------------------------------------------------------');
  console.log('さくらサーバーへ公開鍵を登録します。');
  console.log(`プロンプトが表示されたら、${target} のSSHパスワードを入力してください。`);
  console.log('（一度登録すれば、以降のデプロイでパスワード入力は不要になります）');
  console.log('------------------------------------------------------------\n');

  const remoteCmd = `sh -c 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && cat >> ~/.ssh/authorized_keys && mkdir -p ${config.remoteDir}'`;

  const reg = spawnSync(
    'ssh',
    ['-o', 'StrictHostKeyChecking=accept-new', target, remoteCmd],
    {
      input: pubKeyContent + '\n',
      stdio: ['pipe', 'inherit', 'inherit'],
    }
  );

  if (reg.status !== 0) {
    console.error('\n[エラー] 公開鍵の登録に失敗しました。SSHパスワードやホスト設定を確認してください。');
    process.exit(1);
  }

  console.log('\n[3/3] 公開鍵登録後のパスワードなし接続を再検証しています...');
  const finalTest = testBatchSshConnection(config);
  if (finalTest.ok) {
    console.log('\n✅ SSH公開鍵の登録と疎通テストに成功しました！');
    console.log('管理コンソールの「ビルド＆本番公開」ボタンからパスワードなしでデプロイできます。');
  } else {
    console.error('\n⚠️ 公開鍵は送信されましたが、BatchMode接続テストに失敗しました:', finalTest.stderr);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
