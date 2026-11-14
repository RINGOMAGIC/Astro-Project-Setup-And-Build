#!/usr/bin/env node
/**
 * 1. src/content/blog/*.md 内の https://askd-ai.com/wp-content/uploads/... を /wp-content/uploads/... に正規化
 * 2. 残存ショートコードやHTML崩れ、サンプル記述の有無を点検
 * 3. 全記事の postId / title / category / 文字数 / 画像パス一覧を集計・出力
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BLOG_DIR = path.join(ROOT_DIR, 'src', 'content', 'blog');

function parseFrontmatterAndBody(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { frontmatter: {}, rawFrontmatter: '', body: content };
  const rawFrontmatter = match[1];
  const body = match[2];
  const fm = {};
  for (const line of rawFrontmatter.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (m) {
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        try {
          val = JSON.parse(val);
        } catch {
          val = val.slice(1, -1);
        }
      }
      fm[m[1]] = val;
    }
  }
  return { frontmatter: fm, rawFrontmatter, body };
}

function getPlainTextLength(htmlOrMd) {
  return htmlOrMd
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, '')
    .trim().length;
}

const files = fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith('.md')).sort();
const allImagePaths = new Set();
const reportRows = [];
const issues = [];

for (const file of files) {
  const fullPath = path.join(BLOG_DIR, file);
  let raw = fs.readFileSync(fullPath, 'utf-8');

  // 1. https?://askd-ai.com/wp-content/uploads/... を /wp-content/uploads/... に正規化
  // また https?://askd-ai.com/archives/123 等も内部相対パス /archives/123 に正規化
  const normalized = raw
    .replace(/https?:\/\/askd-ai\.com(\/wp-content\/uploads\/[^\s"'<>)\]]+)/gi, '$1')
    .replace(/https?:\/\/askd-ai\.com(\/archives\/\d+)\/?/gi, '$1');

  if (normalized !== raw) {
    fs.writeFileSync(fullPath, normalized, 'utf-8');
    raw = normalized;
  }

  // 画像パスの抽出 (/wp-content/uploads/...)
  const imgRegex = /\/wp-content\/uploads\/[^\s"'<>)\]]+/gi;
  let m;
  while ((m = imgRegex.exec(raw)) !== null) {
    // 末尾のカンマやセミコロン等を除去 (srcset対応)
    const cleanPath = m[0].replace(/[,;]+$/, '');
    if (cleanPath.startsWith('/wp-content/uploads/')) {
      allImagePaths.add(cleanPath);
    }
  }

  const { frontmatter, body } = parseFrontmatterAndBody(raw);
  const charCount = getPlainTextLength(body);

  // ショートコード残存チェック (Markdownリンク [text](url) や footnote [^1] や JSON配列等を除外)
  const shortcodeMatches = [
    ...body.matchAll(/\[(\/?[a-zA-Z_][a-zA-Z0-9_-]*(?:\s[^\]]*)?)\](?!\()/g),
  ].map((x) => x[0]);

  if (shortcodeMatches.length > 0) {
    issues.push({
      file,
      type: 'shortcode',
      detail: shortcodeMatches.slice(0, 10),
    });
  }

  if (body.includes('ここに本文のMarkdownを記述します')) {
    issues.push({
      file,
      type: 'sample-placeholder',
      detail: 'サンプルテキストが残っています',
    });
  }

  reportRows.push({
    file,
    postId: frontmatter.postId || '',
    numId: Number(frontmatter.postId) || 0,
    title: frontmatter.title || '',
    pubDate: frontmatter.pubDate || '',
    category: frontmatter.category || '',
    heroImage: frontmatter.heroImage || '',
    charCount,
  });
}

reportRows.sort((a, b) => a.numId - b.numId);

const summary = {
  totalFiles: files.length,
  uniqueImagesCount: allImagePaths.size,
  uniqueImages: [...allImagePaths].sort(),
  issues,
  posts: reportRows,
};

fs.writeFileSync(
  path.join(ROOT_DIR, 'scripts', 'audit-result.json'),
  JSON.stringify(summary, null, 2),
  'utf-8'
);

console.log(`Audited ${files.length} files. Found ${allImagePaths.size} unique image paths. Issues: ${issues.length}`);

