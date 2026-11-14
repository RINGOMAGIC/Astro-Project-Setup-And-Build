#!/usr/bin/env node
/**
 * src/content/blog/*.md 内の /wp-content/uploads/... 画像をすべて抽出し、
 * https://askd-ai.com からダウンロードして public/wp-content/uploads/... に保存するスクリプト。
 * また、Markdown内の https://askd-ai.com/wp-content/uploads/... を /wp-content/uploads/... に正規化する。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BLOG_DIR = path.join(ROOT_DIR, 'src', 'content', 'blog');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SITE_ORIGIN = 'https://askd-ai.com';

async function main() {
  const files = fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith('.md')).sort();
  const imagePaths = new Set();

  let updatedMdCount = 0;

  for (const file of files) {
    const fullPath = path.join(BLOG_DIR, file);
    const raw = fs.readFileSync(fullPath, 'utf-8');

    // https://askd-ai.com/wp-content/uploads/... を /wp-content/uploads/... へ正規化
    const normalized = raw
      .replace(/https?:\/\/askd-ai\.com(\/wp-content\/uploads\/[^\s"'<>)\]]+)/gi, '$1')
      .replace(/https?:\/\/askd-ai\.com(\/archives\/\d+)\/?/gi, '$1');

    if (normalized !== raw) {
      fs.writeFileSync(fullPath, normalized, 'utf-8');
      updatedMdCount++;
    }

    // /wp-content/uploads/... のパスをすべて抽出
    const regex = /\/wp-content\/uploads\/[^\s"'<>)\]]+/gi;
    let match;
    while ((match = regex.exec(normalized)) !== null) {
      const cleanPath = match[0].replace(/[,;]+$/, '');
      if (cleanPath.startsWith('/wp-content/uploads/')) {
        imagePaths.add(cleanPath);
      }
    }
  }

  console.log(`[download-images] Markdown正規化更新: ${updatedMdCount} 件`);
  console.log(`[download-images] 抽出されたユニーク画像パス数: ${imagePaths.size} 件`);

  let downloaded = 0;
  let skipped = 0;
  let failed = 0;

  for (const relPath of [...imagePaths].sort()) {
    // URLエンコードされた日本語ファイル名等がある場合に備え、ローカル保存先はデコードパスと元パスの両方に対応
    const decodedRelPath = decodeURI(relPath);
    const destPath = path.join(PUBLIC_DIR, decodedRelPath);

    if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
      skipped++;
      continue;
    }

    const url = new URL(relPath, SITE_ORIGIN).toString();
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; ASKD-AI-Astro-Migrator/1.0)',
        },
      });
      if (!res.ok) {
        console.error(`[download-images] HTTP ${res.status}: ${url}`);
        failed++;
        continue;
      }
      const arrayBuffer = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, buffer);
      downloaded++;
      console.log(`[download-images] 保存完了: ${decodedRelPath} (${buffer.length} bytes)`);
    } catch (err) {
      console.error(`[download-images] 取得失敗: ${url} - ${err.message}`);
      failed++;
    }
  }

  console.log(
    `[download-images] 完了: 新規取得 ${downloaded} 件 / 既存スキップ ${skipped} 件 / 失敗 ${failed} 件`
  );
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();

