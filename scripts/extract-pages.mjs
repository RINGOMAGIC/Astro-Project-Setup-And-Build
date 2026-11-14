#!/usr/bin/env node
/**
 * wordpress-export.xml から固定ページ (wp:post_type === 'page') や
 * simulation 関連データをすべて抽出して scripts/pages-dump.json に保存する
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const INPUT_XML = path.join(ROOT_DIR, 'wordpress-export.xml');

function extractTag(itemXml, tagName) {
  const regex = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = itemXml.match(regex);
  if (!match) return '';
  let val = match[1].trim();
  const cdataMatch = val.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdataMatch) {
    val = cdataMatch[1];
  }
  return val.trim();
}

const xml = fs.readFileSync(INPUT_XML, 'utf-8');
const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];

const pages = [];
for (const item of items) {
  const postType = extractTag(item, 'wp:post_type');
  const status = extractTag(item, 'wp:status');
  const postName = extractTag(item, 'wp:post_name');
  const title = extractTag(item, 'title');
  const link = extractTag(item, 'link');
  const postId = extractTag(item, 'wp:post_id');
  const content = extractTag(item, 'content:encoded');

  if (
    postType === 'page' ||
    postName.includes('sim') ||
    title.includes('シミュ') ||
    link.includes('simulation')
  ) {
    pages.push({
      postId,
      postType,
      status,
      postName,
      title,
      link,
      content,
    });
  }
}

fs.writeFileSync(
  path.join(ROOT_DIR, 'scripts', 'pages-dump.json'),
  JSON.stringify(pages, null, 2),
  'utf-8'
);

console.log(`Extracted ${pages.length} pages/simulation items.`);
for (const p of pages) {
  console.log(`- [${p.postType}/${p.status}] id=${p.postId} slug=${p.postName} title=${p.title} link=${p.link} (len=${p.content.length})`);
}

