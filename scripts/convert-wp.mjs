#!/usr/bin/env node
/**
 * WordPress (Cocoon) WXR XML Export -> Astro Content Collection Markdown 変換スクリプト
 *
 * 使い方:
 *   1. プロジェクトルートに `wordpress-export.xml` を配置
 *   2. `node scripts/convert-wp.mjs` を実行
 *   3. `src/content/blog/post-{postId}.md` に公開済み記事が出力されます
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const INPUT_XML = process.argv[2]
  ? path.resolve(process.cwd(), process.argv[2])
  : path.join(ROOT_DIR, 'wordpress-export.xml');
const OUTPUT_DIR = path.join(ROOT_DIR, 'src', 'content', 'blog');

/**
 * 旧WordPressカテゴリー名・スラッグから Astro 3カテゴリーへのマッピング
 */
function mapCategory(categories) {
  const joined = categories.join(' ').toLowerCase();
  if (
    joined.includes('dx') ||
    joined.includes('現場') ||
    joined.includes('実務') ||
    joined.includes('業務')
  ) {
    return 'dx-practice';
  }
  if (
    joined.includes('経営') ||
    joined.includes('ガバナンス') ||
    joined.includes('bcp') ||
    joined.includes('財務') ||
    joined.includes('マネジメント') ||
    joined.includes('governance')
  ) {
    return 'business-governance';
  }
  return 'tech-infra';
}

/**
 * XMLタグ内のテキストまたはCDATAを抽出するヘルパー
 */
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

/**
 * ショートコード属性をパースするヘルパー
 */
function parseShortcodeAttrs(attrString = '') {
  const attrs = {};
  const regex = /(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'\]]+))/g;
  let match;
  while ((match = regex.exec(attrString)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

/**
 * Cocoon独自ショートコードおよびWordPressブロックコメントをクリーンなHTML/Markdownへ変換する
 */
export function cleanCocoonContent(rawContent) {
  if (!rawContent) return '';
  let text = rawContent;

  // 1. WordPress Gutenberg ブロックコメント (<!-- wp:... --> / <!-- /wp:... -->) を除去
  text = text.replace(/<!--\s*\/?wp:[\s\S]*?-->\n?/g, '');

  // 2. Cocoon [info_box] / [box] / [sticky_box] / [tab_box] / [blank_box] 系のボックスショートコード
  text = text.replace(
    /\[(?:info_box|box|sticky_box|tab_box|blank_box|toggle_box)([^\]]*)\]([\s\S]*?)\[\/(?:info_box|box|sticky_box|tab_box|blank_box|toggle_box)\]/gi,
    (_, attrStr, inner) => {
      const attrs = parseShortcodeAttrs(attrStr);
      const titleHtml = attrs.title
        ? `<div class="info-box-title">${attrs.title}</div>\n`
        : '';
      return `\n<div class="info-box">\n${titleHtml}${inner.trim()}\n</div>\n`;
    }
  );

  // 3. Cocoon [chat ...] 吹き出しショートコード
  text = text.replace(
    /\[chat([^\]]*)\]([\s\S]*?)\[\/chat\]/gi,
    (_, attrStr, inner) => {
      const attrs = parseShortcodeAttrs(attrStr);
      const nameHtml = attrs.name
        ? `<div class="chat-name">${attrs.name}</div>\n`
        : '';
      return `\n<div class="chat-box">\n${nameHtml}<div class="chat-text">${inner.trim()}</div>\n</div>\n`;
    }
  );

  // 4. Cocoon [blogcard url="..."] ショートコード
  text = text.replace(
    /\[blogcard([^\]]*)\]/gi,
    (_, attrStr) => {
      const attrs = parseShortcodeAttrs(attrStr);
      const url = attrs.url || attrStr.replace(/["']/g, '').trim();
      if (!url) return '';
      const normalizedUrl = url.replace(/^https?:\/\/askd-ai\.com/, '');
      const label = attrs.title || url;
      return `\n<p><a href="${normalizedUrl}" class="blogcard-link">${label}</a></p>\n`;
    }
  );

  // 5. Cocoon [marker ...] マーカー装飾ショートコード
  text = text.replace(/\[marker[^\]]*\]([\s\S]*?)\[\/marker\]/gi, '<strong>$1</strong>');

  // 6. 目次・広告ショートコード ([toc], [ad]) の除去
  text = text.replace(/\[(?:toc|ad|adsense)[^\]]*\]/gi, '');

  // 7. 自サイト絶対URL (https://askd-ai.com/wp-content/uploads/...) をルート相対パスへ正規化
  text = text.replace(/https?:\/\/askd-ai\.com(\/wp-content\/uploads\/[^\s"'<>)]+)/gi, '$1');
  text = text.replace(/https?:\/\/askd-ai\.com(\/archives\/\d+)\/?/gi, '$1');

  // 8. 連続する空行の整理
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  return text;
}

/**
 * 本文からメタディスクリプション（120〜140文字程度）を生成する
 */
function generateDescription(excerpt, content, title) {
  const source = excerpt && excerpt.trim().length > 10 ? excerpt : content;
  const plain = source
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return `${title}に関する実務検証レポート。`;
  return plain.length > 130 ? `${plain.slice(0, 130)}…` : plain;
}

/**
 * YAMLフロントマター用に文字列をエスケープする
 */
function yamlString(str) {
  return JSON.stringify(String(str ?? '').replace(/\r?\n/g, ' ').trim());
}

function main() {
  if (!fs.existsSync(INPUT_XML)) {
    console.error(`[convert-wp] エラー: XMLファイルが見つかりません: ${INPUT_XML}`);
    console.error(`[convert-wp] ルートディレクトリに wordpress-export.xml を配置して再実行してください。`);
    process.exit(1);
  }

  const xml = fs.readFileSync(INPUT_XML, 'utf-8');
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];

  // 添付ファイル (attachment) の post_id -> ファイルパス マップを作成（アイキャッチ画像解決用）
  const attachmentMap = new Map();
  for (const item of items) {
    const postType = extractTag(item, 'wp:post_type');
    if (postType === 'attachment') {
      const id = extractTag(item, 'wp:post_id');
      const attachmentUrl = extractTag(item, 'wp:attachment_url');
      if (id && attachmentUrl) {
        const relPath = attachmentUrl.replace(/^https?:\/\/[^/]+/, '');
        attachmentMap.set(id, relPath);
      }
    }
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  let convertedCount = 0;

  for (const item of items) {
    const postType = extractTag(item, 'wp:post_type');
    const status = extractTag(item, 'wp:status');

    // 公開済み投稿のみ対象
    if (postType !== 'post' || status !== 'publish') {
      continue;
    }

    const postId = extractTag(item, 'wp:post_id');
    const title = extractTag(item, 'title') || `記事 #${postId}`;
    const rawDate = extractTag(item, 'wp:post_date');
    const rawModified = extractTag(item, 'wp:post_modified');
    const rawContent = extractTag(item, 'content:encoded');
    const rawExcerpt = extractTag(item, 'excerpt:encoded');

    // カテゴリー抽出
    const catMatches = [
      ...item.matchAll(/<category\s+domain="category"[^>]*>([\s\S]*?)<\/category>/gi),
    ];
    const categories = catMatches.map((m) =>
      m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim()
    );
    const category = mapCategory(categories);

    // アイキャッチ画像 (_thumbnail_id) の解決
    let heroImage = '';
    const metaBlocks = item.match(/<wp:postmeta>[\s\S]*?<\/wp:postmeta>/gi) || [];
    for (const meta of metaBlocks) {
      const key = extractTag(meta, 'wp:meta_key');
      if (key === '_thumbnail_id') {
        const thumbId = extractTag(meta, 'wp:meta_value');
        if (attachmentMap.has(thumbId)) {
          heroImage = attachmentMap.get(thumbId);
        }
      }
    }

    const cleanedBody = cleanCocoonContent(rawContent);
    const description = generateDescription(rawExcerpt, cleanedBody, title);

    const pubDate = rawDate ? rawDate.split(' ')[0] : '2026-01-01';
    const updatedDate =
      rawModified && rawModified.split(' ')[0] !== pubDate
        ? rawModified.split(' ')[0]
        : '';

    const frontmatterLines = [
      '---',
      `postId: ${yamlString(postId)}`,
      `title: ${yamlString(title)}`,
      `description: ${yamlString(description)}`,
      `pubDate: ${pubDate}`,
    ];
    if (updatedDate) {
      frontmatterLines.push(`updatedDate: ${updatedDate}`);
    }
    frontmatterLines.push(`category: "${category}"`);
    if (heroImage) {
      frontmatterLines.push(`heroImage: ${yamlString(heroImage)}`);
    }
    frontmatterLines.push('draft: false');
    frontmatterLines.push('---');

    const markdownOutput = `${frontmatterLines.join('\n')}\n\n${cleanedBody}\n`;
    const outputFilePath = path.join(OUTPUT_DIR, `post-${postId}.md`);
    fs.writeFileSync(outputFilePath, markdownOutput, 'utf-8');
    convertedCount++;
  }

  console.log(`[convert-wp] 完了: ${convertedCount} 件の公開記事を ${OUTPUT_DIR} に出力しました。`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}

