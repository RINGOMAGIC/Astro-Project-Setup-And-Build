#!/usr/bin/env node
/**
 * 1. 6記事 (442, 456, 462, 466, 506, 680) を draft: true に更新
 * 2. 公開15記事を3カテゴリー (各5件) に再配分
 * 3. 公開15記事内のリンク（退避6記事へのリンク、.html 単一ツールやシミュレーターへのリンク、全リンク一覧）を検査
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BLOG_DIR = path.join(ROOT_DIR, 'src', 'content', 'blog');

const DRAFT_IDS = new Set(['442', '456', '462', '466', '506', '680']);

const CATEGORY_MAP = {
  // dx-practice (5件)
  '796': 'dx-practice',
  '809': 'dx-practice',
  '819': 'dx-practice',
  '828': 'dx-practice',
  '855': 'dx-practice',
  // tech-infra (5件)
  '270': 'tech-infra',
  '429': 'tech-infra',
  '667': 'tech-infra',
  '835': 'tech-infra',
  '872': 'tech-infra',
  // business-governance (5件)
  '844': 'business-governance',
  '847': 'business-governance',
  '851': 'business-governance',
  '859': 'business-governance',
  '866': 'business-governance',
};

const files = fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith('.md')).sort();

const updatedPosts = [];
const linksToDrafts = [];
const htmlToolLinks = [];
const allExtractedLinks = [];

for (const file of files) {
  const fullPath = path.join(BLOG_DIR, file);
  const raw = fs.readFileSync(fullPath, 'utf-8');

  const idMatch = raw.match(/^postId:\s*["']?(\d+)["']?/m);
  if (!idMatch) continue;
  const postId = idMatch[1];

  const isDraft = DRAFT_IDS.has(postId);
  const targetCategory = CATEGORY_MAP[postId];

  let updated = raw.replace(/^draft:\s*(true|false)/m, `draft: ${isDraft}`);
  if (targetCategory) {
    updated = updated.replace(/^category:\s*["']?[a-z-]+["']?/m, `category: "${targetCategory}"`);
  }

  if (updated !== raw) {
    fs.writeFileSync(fullPath, updated, 'utf-8');
  }

  const catMatch = updated.match(/^category:\s*["']?([a-z-]+)["']?/m);
  const titleMatch = updated.match(/^title:\s*(.+)$/m);

  updatedPosts.push({
    postId,
    file,
    draft: isDraft,
    category: catMatch ? catMatch[1] : '',
    title: titleMatch ? titleMatch[1] : '',
  });

  // 公開15記事のみ本文のリンク検査を実施
  if (!isDraft) {
    const body = updated.replace(/^---[\s\S]*?---\r?\n?/, '');

    // HTMLの href="..." および Markdownの [label](url) を抽出
    const hrefRegex = /href=["']([^"']+)["']/gi;
    const mdLinkRegex = /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g;

    const urlsInPost = [];
    let m;
    while ((m = hrefRegex.exec(body)) !== null) {
      urlsInPost.push({ url: m[1], source: 'href' });
    }
    while ((m = mdLinkRegex.exec(body)) !== null) {
      urlsInPost.push({ url: m[2], label: m[1], source: 'markdown' });
    }

    // 本文中の生URLや退避記事IDへの言及もチェック
    for (const item of urlsInPost) {
      allExtractedLinks.push({ postId, file, ...item });

      // 退避した6記事へのリンクチェック
      if (/(?:\/archives\/|post-)(442|456|462|466|506|680)(?:\b|\/|$)/.test(item.url)) {
        linksToDrafts.push({ postId, file, url: item.url });
      }

      // .html やシミュレーター・単一ツールへのリンクチェック
      if (
        /\.html(?:[?#]|$)/i.test(item.url) ||
        /askd-ai\.com/i.test(item.url) ||
        (item.url.startsWith('/') && !item.url.startsWith('/wp-content/'))
      ) {
        htmlToolLinks.push({ postId, file, url: item.url });
      }
    }
  }
}

const report = {
  updatedPosts,
  linksToDrafts,
  htmlToolLinks,
  allExtractedLinks,
};

fs.writeFileSync(
  path.join(ROOT_DIR, 'scripts', 'link-scan.json'),
  JSON.stringify(report, null, 2),
  'utf-8'
);

console.log(
  `[reorganize-and-scan] Updated ${updatedPosts.length} posts. Links to drafts: ${linksToDrafts.length}, HTML/internal tool links: ${htmlToolLinks.length}, Total links in 15 posts: ${allExtractedLinks.length}`
);

