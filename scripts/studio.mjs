#!/usr/bin/env node
/**
 * ASKD Local Publisher — ローカル専用記事管理＆ワンクリック本番公開コンソール
 *
 * 起動方法:
 *   npm run studio  (または ASKD管理コンソール起動.bat をダブルクリック)
 *   -> http://127.0.0.1:4330 (外部ネットワークからはアクセス不可のローカル専用バインド)
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSshKeyState, testBatchSshConnection } from './setup-ssh.mjs';
import { runDeploy } from './deploy-sakura.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BLOG_DIR = path.join(ROOT_DIR, 'src', 'content', 'blog');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'images', 'posts');

const HOST = '127.0.0.1';
const PORT = Number(process.env.STUDIO_PORT || 4330);

const CATEGORIES = {
  'dx-practice': '現場DX実践記',
  'tech-infra': 'テクニカル・AI基盤',
  'business-governance': '経営・ガバナンス',
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function parseMarkdownFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: raw };
  }
  const fmRaw = match[1];
  const body = match[2];
  const fm = {};

  for (const line of fmRaw.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      try {
        val = JSON.parse(val);
      } catch {
        val = val.slice(1, -1);
      }
    } else if (val === 'true') {
      val = true;
    } else if (val === 'false') {
      val = false;
    }
    fm[key] = val;
  }

  return { frontmatter: fm, body };
}

function countPlainChars(text) {
  return String(text || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, '')
    .trim().length;
}

function serializeMarkdownPost(data) {
  const postId = String(data.postId || '').trim();
  const title = String(data.title || '').replace(/\r?\n/g, ' ').trim();
  const description = String(data.description || '').replace(/\r?\n/g, ' ').trim();
  const pubDate = String(data.pubDate || new Date().toISOString().slice(0, 10)).trim();
  const updatedDate = String(data.updatedDate || '').trim();
  const category = CATEGORIES[data.category] ? data.category : 'dx-practice';
  const heroImage = String(data.heroImage || '').trim();
  const draft = Boolean(data.draft);
  const body = String(data.body || '').replace(/\r\n/g, '\n').trim();

  const lines = [
    '---',
    `postId: ${JSON.stringify(postId)}`,
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    `pubDate: ${pubDate}`,
  ];
  if (updatedDate && updatedDate !== pubDate) {
    lines.push(`updatedDate: ${updatedDate}`);
  }
  lines.push(`category: ${JSON.stringify(category)}`);
  if (heroImage) {
    lines.push(`heroImage: ${JSON.stringify(heroImage)}`);
  }
  lines.push(`draft: ${draft}`);
  lines.push('---');

  return `${lines.join('\n')}\n\n${body}\n`;
}

function listAllPosts() {
  fs.mkdirSync(BLOG_DIR, { recursive: true });
  const files = fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith('.md'));
  const posts = [];
  let maxId = 900;

  for (const file of files) {
    const fullPath = path.join(BLOG_DIR, file);
    const { frontmatter, body } = parseMarkdownFile(fullPath);
    const postId = String(frontmatter.postId || file.replace(/^post-|\.md$/g, ''));
    const numId = Number(postId) || 0;
    if (numId > maxId) maxId = numId;

    posts.push({
      file,
      postId,
      numId,
      title: String(frontmatter.title || ''),
      description: String(frontmatter.description || ''),
      pubDate: String(frontmatter.pubDate || ''),
      updatedDate: String(frontmatter.updatedDate || ''),
      category: String(frontmatter.category || 'dx-practice'),
      categoryLabel: CATEGORIES[frontmatter.category] || String(frontmatter.category || ''),
      heroImage: String(frontmatter.heroImage || ''),
      draft: Boolean(frontmatter.draft),
      charCount: countPlainChars(body),
      body,
    });
  }

  posts.sort((a, b) => b.numId - a.numId);
  const nextPostId = String(maxId < 900 ? 901 : maxId + 1);
  return { posts, nextPostId };
}

function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const str = Buffer.concat(chunks).toString('utf-8');
        resolve(str ? JSON.parse(str) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function sanitizeImageFilename(originalName) {
  const ext = path.extname(originalName || '').toLowerCase() || '.png';
  const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']);
  const safeExt = allowedExts.has(ext) ? ext : '.png';

  const base = path
    .basename(originalName || 'image', ext)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'img';

  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('');

  return `${stamp}-${base}${safeExt}`;
}

function renderStudioHtml() {
  return `<!doctype html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="text-scale" content="scale" />
  <title>ASKD Local Publisher | 記事管理・ワンクリック本番公開コンソール</title>
  <style>
    :root {
      color-scheme: light;
      --bg: #e7e7e7;
      --surface: #f3f3f1;
      --surface-dark: #3f3f3e;
      --surface-muted: #d1d0cd;
      --border: #787774;
      --text: #242423;
      --text-muted: #4a4a48;
      --accent: #3f3f3e;
      --accent-hover: #242423;
      --success: #047857;
      --success-bg: #ecfdf5;
      --warn: #b45309;
      --warn-bg: #fffbeb;
      --danger: #dc2626;
      --danger-bg: #fef2f2;
      --font-sans: "Hiragino Kaku Gothic ProN", "BIZ UDPGothic", "Meiryo", system-ui, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }

    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--font-sans);
      background: var(--bg);
      color: var(--text);
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      line-height: 1.6;
    }

    /* Header */
    .top-bar {
      background: var(--surface-dark);
      color: #ffffff;
      padding: 0.75rem 1.25rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      border-bottom: 3px solid #10b981;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .brand-title {
      font-size: 1.15rem;
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .brand-badge {
      font-size: 0.75rem;
      background: #1e3a8a;
      color: #93c5fd;
      padding: 0.15rem 0.55rem;
      border-radius: 4px;
      border: 1px solid #3b82f6;
      font-family: var(--font-mono);
    }
    .top-actions {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    /* SSH Banner */
    .ssh-banner {
      background: var(--warn-bg);
      border-bottom: 1px solid #fcd34d;
      color: #92400e;
      padding: 0.6rem 1.25rem;
      font-size: 0.86rem;
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .ssh-banner.visible { display: flex; }
    .ssh-banner code {
      background: #fef3c7;
      padding: 0.15rem 0.45rem;
      border-radius: 4px;
      font-family: var(--font-mono);
      font-weight: 700;
    }

    /* Layout Grid */
    .workspace {
      flex: 1;
      display: grid;
      grid-template-columns: 360px 1fr;
      min-height: calc(100dvh - 62px);
    }

    /* Sidebar (Article List) */
    .sidebar {
      background: var(--surface);
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      max-height: calc(100dvh - 62px);
    }
    .sidebar-header {
      padding: 1rem;
      border-bottom: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }
    .sidebar-top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .filter-tabs {
      display: flex;
      gap: 0.35rem;
    }
    .filter-tab {
      flex: 1;
      padding: 0.35rem 0.5rem;
      font-size: 0.78rem;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      color: var(--text-muted);
      border-radius: 4px;
      cursor: pointer;
    }
    .filter-tab.active {
      background: var(--accent);
      color: #ffffff;
      border-color: var(--accent);
    }
    .article-list {
      flex: 1;
      overflow-y: auto;
      padding: 0.65rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .article-item {
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 0.75rem;
      background: var(--surface);
      cursor: pointer;
      transition: border-color 0.15s, background-color 0.15s;
    }
    .article-item:hover {
      border-color: var(--accent-hover);
      background: var(--surface-muted);
    }
    .article-item.active {
      border-color: var(--accent);
      border-left: 4px solid var(--accent);
      background: #eff6ff;
    }
    .article-item-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
      margin-bottom: 0.35rem;
      font-size: 0.76rem;
    }
    .post-id-pill {
      font-family: var(--font-mono);
      font-weight: 700;
      color: var(--accent);
    }
    .status-badge {
      padding: 0.1rem 0.45rem;
      border-radius: 3px;
      font-size: 0.72rem;
      font-weight: 700;
    }
    .status-badge.pub {
      background: var(--success-bg);
      color: var(--success);
      border: 1px solid #6ee7b7;
    }
    .status-badge.draft {
      background: #f1f5f9;
      color: #64748b;
      border: 1px solid #cbd5e1;
    }
    .article-item-title {
      font-size: 0.88rem;
      font-weight: 700;
      color: var(--text);
      margin-bottom: 0.4rem;
      line-height: 1.4;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .article-item-bottom {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.74rem;
      color: var(--text-muted);
      gap: 0.4rem;
    }
    .quick-toggle-btn {
      font-size: 0.72rem;
      padding: 0.15rem 0.45rem;
      border: 1px solid var(--border);
      background: #ffffff;
      color: var(--text-muted);
      border-radius: 3px;
      cursor: pointer;
    }
    .quick-toggle-btn:hover {
      border-color: var(--accent);
      color: var(--accent);
    }

    /* Main Editor Panel */
    .editor-panel {
      padding: 1.25rem 1.5rem;
      overflow-y: auto;
      max-height: calc(100dvh - 62px);
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 1.15rem 1.25rem;
    }
    .editor-header-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
      gap: 0.85rem;
      margin-bottom: 0.85rem;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
    }
    .field label {
      font-size: 0.8rem;
      font-weight: 700;
      color: var(--text-muted);
      display: flex;
      justify-content: space-between;
    }
    .field input, .field select, .field textarea {
      width: 100%;
      padding: 0.5rem 0.65rem;
      border: 1px solid var(--border);
      border-radius: 5px;
      font-family: inherit;
      font-size: 0.92rem;
      color: var(--text);
      background: #ffffff;
    }
    .field input:focus, .field select:focus, .field textarea:focus {
      outline: 2px solid var(--accent-hover);
      border-color: transparent;
    }

    /* Image Upload Dropzone */
    .upload-row {
      display: grid;
      grid-template-columns: 1fr 260px;
      gap: 1rem;
      align-items: stretch;
      margin-top: 0.5rem;
    }
    .dropzone {
      border: 2px dashed #94a3b8;
      background: var(--surface-muted);
      border-radius: 6px;
      padding: 0.85rem;
      text-align: center;
      cursor: pointer;
      transition: border-color 0.15s, background-color 0.15s;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      gap: 0.4rem;
    }
    .dropzone.dragover {
      border-color: var(--success);
      background: var(--success-bg);
    }
    .uploaded-actions {
      display: none;
      gap: 0.5rem;
      flex-wrap: wrap;
      margin-top: 0.4rem;
    }
    .uploaded-actions.visible { display: flex; }

    /* Markdown Editor & Preview Split */
    .md-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding-bottom: 0.6rem;
      border-bottom: 1px solid var(--border);
      margin-bottom: 0.75rem;
    }
    .md-tools {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
    }
    .md-tool-btn {
      padding: 0.28rem 0.6rem;
      font-size: 0.8rem;
      font-weight: 600;
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: 4px;
      cursor: pointer;
      color: var(--text);
    }
    .md-tool-btn:hover {
      background: #e2e8f0;
    }
    .md-split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 1rem;
      min-height: 460px;
    }
    .md-textarea {
      width: 100%;
      height: 100%;
      min-height: 460px;
      resize: vertical;
      font-family: var(--font-mono);
      font-size: 0.9rem;
      line-height: 1.7;
      padding: 0.85rem;
      border: 1px solid var(--border);
      border-radius: 6px;
    }
    .md-preview-box {
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 1rem 1.25rem;
      background: #ffffff;
      overflow-y: auto;
      max-height: 600px;
      line-height: 1.8;
      font-size: 0.95rem;
    }
    .md-preview-box h2 {
      font-size: 1.25rem;
      color: var(--accent);
      border-left: 4px solid var(--accent);
      background: var(--surface-muted);
      padding: 0.45rem 0.75rem;
      margin: 1.5rem 0 0.75rem 0;
    }
    .md-preview-box h3 {
      font-size: 1.08rem;
      color: var(--accent);
      border-bottom: 2px solid var(--border);
      padding-bottom: 0.25rem;
      margin: 1.25rem 0 0.6rem 0;
    }
    .md-preview-box img {
      max-width: 100%;
      height: auto;
      border-radius: 6px;
      border: 1px solid var(--border);
    }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.5rem 0.95rem;
      font-size: 0.88rem;
      font-weight: 700;
      border-radius: 5px;
      border: 1px solid transparent;
      cursor: pointer;
      text-decoration: none;
      transition: opacity 0.15s, background-color 0.15s;
    }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-primary {
      background: var(--accent);
      color: #ffffff;
    }
    .btn-primary:hover:not(:disabled) { background: var(--accent-hover); }
    .btn-deploy {
      background: #10b981;
      color: #06281e;
      font-size: 0.92rem;
      padding: 0.55rem 1.15rem;
    }
    .btn-deploy:hover:not(:disabled) { background: #34d399; }
    .btn-outline {
      background: #ffffff;
      color: var(--text);
      border-color: var(--border);
    }
    .btn-outline:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }

    /* Deploy Modal */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.65);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 1rem;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      background: var(--surface);
      border-radius: 10px;
      width: 100%;
      max-width: 720px;
      max-height: 90dvh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 20px 40px rgba(0, 0, 0, 0.3);
      overflow: hidden;
    }
    .modal-header {
      background: var(--surface-dark);
      color: #ffffff;
      padding: 1rem 1.25rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .modal-body {
      padding: 1.25rem;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .step-list {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .step-item {
      padding: 0.65rem 0.85rem;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface-muted);
      font-size: 0.86rem;
    }
    .step-item.success { border-color: #6ee7b7; background: var(--success-bg); color: #065f46; }
    .step-item.error { border-color: #fca5a5; background: var(--danger-bg); color: #991b1b; }
    .step-item.running { border-color: #93c5fd; background: #eff6ff; color: #1e40af; }
    .log-output {
      background: #0f172a;
      color: #e2e8f0;
      font-family: var(--font-mono);
      font-size: 0.8rem;
      padding: 0.85rem;
      border-radius: 6px;
      max-height: 220px;
      overflow-y: auto;
      white-space: pre-wrap;
    }

    .toast {
      position: fixed;
      bottom: 1.25rem;
      right: 1.25rem;
      background: var(--surface-dark);
      color: #ffffff;
      padding: 0.7rem 1.1rem;
      border-radius: 6px;
      border-left: 4px solid #10b981;
      font-size: 0.88rem;
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.2);
      display: none;
      z-index: 2000;
    }
    .toast.show { display: block; }

    @media (max-width: 64em) {
      .workspace { grid-template-columns: 1fr; }
      .sidebar { max-height: 320px; border-right: none; border-bottom: 1px solid var(--border); }
      .editor-panel { max-height: none; }
      .md-split { grid-template-columns: 1fr; }
      .upload-row { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="top-bar">
    <div class="brand">
      <span class="brand-title">ASKD Local Publisher</span>
      <span class="brand-badge">127.0.0.1:${PORT} (Local Only)</span>
      <span id="sshStatusBadge" class="brand-badge" style="background:#064e3b;color:#6ee7b7;border-color:#10b981;">SSH確認中...</span>
    </div>
    <div class="top-actions">
      <a id="localPreviewLink" href="http://localhost:4321/" target="_blank" rel="noopener" class="btn btn-outline" style="background:#1e293b;color:#e2e8f0;border-color:#475569;">
        🔍 ローカルプレビュー (:4321)
      </a>
      <button type="button" id="openDeployModalBtn" class="btn btn-deploy">
        🚀 ビルド＆本番公開（さくら転送）
      </button>
    </div>
  </header>

  <div id="sshBanner" class="ssh-banner">
    <div>
      <strong>🔑 初回SSH公開鍵設定のご案内：</strong>
      ワンクリック本番公開を行う前に、ターミナルで1回だけ <code>npm run setup:ssh</code> を実行してさくらサーバー（<span id="sshTargetText"></span>）へ公開鍵を登録してください。
    </div>
    <button type="button" id="recheckSshBtn" class="btn btn-outline" style="padding:0.25rem 0.65rem;font-size:0.78rem;">再チェック</button>
  </div>

  <div class="workspace">
    <!-- Left Sidebar -->
    <aside class="sidebar">
      <div class="sidebar-header">
        <div class="sidebar-top-row">
          <strong style="font-size:0.95rem;color:var(--accent);">記事一覧 (<span id="postCountLabel">0</span>件)</strong>
          <button type="button" id="newPostBtn" class="btn btn-primary" style="padding:0.35rem 0.75rem;font-size:0.82rem;">
            ＋ 新規記事作成
          </button>
        </div>
        <div class="filter-tabs">
          <button type="button" class="filter-tab active" data-filter="all">すべて</button>
          <button type="button" class="filter-tab" data-filter="pub">公開中</button>
          <button type="button" class="filter-tab" data-filter="draft">下書き</button>
        </div>
      </div>
      <div id="articleList" class="article-list"></div>
    </aside>

    <!-- Main Editor -->
    <main class="editor-panel">
      <div class="card">
        <div class="editor-header-bar" style="margin-bottom:0.85rem;">
          <div>
            <span id="editorModeBadge" class="status-badge pub">編集中</span>
            <strong id="editorFileLabel" style="margin-left:0.5rem;font-family:var(--font-mono);color:var(--accent);">post-901.md</strong>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <a id="articlePreviewBtn" href="http://localhost:4321/archives/901" target="_blank" rel="noopener" class="btn btn-outline">
              記事プレビューを開く ↗
            </a>
            <button type="button" id="savePostBtn" class="btn btn-primary">
              💾 記事を保存 (Ctrl+S)
            </button>
          </div>
        </div>

        <div class="form-grid">
          <div class="field">
            <label for="postIdInput">記事ID (postId)</label>
            <input type="text" id="postIdInput" placeholder="901" />
          </div>
          <div class="field">
            <label for="categoryInput">カテゴリー</label>
            <select id="categoryInput">
              <option value="dx-practice">現場DX実践記 (dx-practice)</option>
              <option value="tech-infra">テクニカル・AI基盤 (tech-infra)</option>
              <option value="business-governance">経営・ガバナンス (business-governance)</option>
            </select>
          </div>
          <div class="field">
            <label for="pubDateInput">公開日 (pubDate)</label>
            <input type="date" id="pubDateInput" />
          </div>
          <div class="field">
            <label for="draftSelect">公開ステータス</label>
            <select id="draftSelect">
              <option value="false">🟢 公開中 (draft: false)</option>
              <option value="true">⚪ 下書き保管 (draft: true)</option>
            </select>
          </div>
        </div>

        <div class="field" style="margin-bottom:0.85rem;">
          <label for="titleInput">記事タイトル (title)</label>
          <input type="text" id="titleInput" placeholder="記事のタイトルを入力してください" style="font-weight:700;font-size:1.02rem;" />
        </div>

        <div class="field" style="margin-bottom:0.85rem;">
          <label for="descInput">
            <span>メタディスクリプション / 要約 (description)</span>
            <span id="descCountLabel" style="font-weight:400;">0 文字</span>
          </label>
          <textarea id="descInput" rows="2" placeholder="検索結果や記事一覧カードに表示される120〜140文字程度の要約"></textarea>
        </div>

        <!-- Hero Image & Drag-and-Drop Uploader -->
        <div class="upload-row">
          <div>
            <div class="field">
              <label for="heroImageInput">アイキャッチ画像パス (heroImage)</label>
              <input type="text" id="heroImageInput" placeholder="/images/post-901-hero.svg または /wp-content/uploads/..." />
            </div>
            <div id="dropzone" class="dropzone" style="margin-top:0.5rem;">
              <input type="file" id="fileInput" accept="image/*" style="display:none;" />
              <div style="font-size:0.86rem;font-weight:700;color:var(--accent);">
                📁 画像をここにドラッグ＆ドロップ、またはクリックして選択
              </div>
              <div style="font-size:0.76rem;color:var(--text-muted);">
                <code>public/images/posts/</code> に自動保存され、<code>deploy-code.zip</code> に同梱されます
              </div>
            </div>
            <div id="uploadedActions" class="uploaded-actions">
              <span id="uploadedPathText" style="font-family:var(--font-mono);font-size:0.78rem;color:var(--success);align-self:center;"></span>
              <button type="button" id="setHeroBtn" class="md-tool-btn">アイキャッチにセット</button>
              <button type="button" id="insertImgMdBtn" class="md-tool-btn">本文カーソル位置に挿入</button>
            </div>
          </div>
          <div style="border:1px solid var(--border);border-radius:6px;background:var(--surface-muted);display:flex;align-items:center;justify-content:center;padding:0.5rem;min-height:130px;overflow:hidden;">
            <img id="heroPreviewImg" alt="アイキャッチプレビュー" style="max-width:100%;max-height:135px;object-fit:contain;display:none;" />
            <span id="heroPreviewEmpty" style="font-size:0.78rem;color:var(--text-muted);">アイキャッチ画像プレビュー</span>
          </div>
        </div>
      </div>

      <!-- Markdown Body Editor & Live Preview -->
      <div class="card" style="flex:1;display:flex;flex-direction:column;">
        <div class="md-toolbar">
          <div class="md-tools">
            <button type="button" class="md-tool-btn" data-insert="## 見出し2\n">H2 見出し</button>
            <button type="button" class="md-tool-btn" data-insert="### 見出し3\n">H3 見出し</button>
            <button type="button" class="md-tool-btn" data-insert="**強調テキスト**">太字</button>
            <button type="button" class="md-tool-btn" data-insert="\n<div class=&quot;info-box&quot;>\n<div class=&quot;info-box-title&quot;>ポイント</div>\nここに補足説明を記述します。\n</div>\n">情報ボックス</button>
            <button type="button" class="md-tool-btn" data-insert="\n| 項目 | 内容 | 備考 |\n| :--- | :--- | :--- |\n| 項目A | 内容A | 備考A |\n">テーブル</button>
            <button type="button" class="md-tool-btn" data-insert="\n\`\`\`bash\n# コマンド例\n\`\`\`\n">コードブロック</button>
          </div>
          <div style="font-size:0.82rem;color:var(--text-muted);font-weight:700;">
            本文文字数（概算）：<span id="bodyCharCount">0</span> 文字
          </div>
        </div>

        <div class="md-split">
          <textarea id="bodyInput" class="md-textarea" placeholder="ここにMarkdownまたはHTMLで本文を記述してください..."></textarea>
          <div id="mdPreview" class="md-preview-box"></div>
        </div>
      </div>
    </main>
  </div>

  <!-- Deploy Modal -->
  <div id="deployModalBackdrop" class="modal-backdrop">
    <div class="modal" role="dialog" aria-labelledby="deployModalTitle">
      <div class="modal-header">
        <strong id="deployModalTitle">🚀 ワンクリック ビルド＆さくら本番公開</strong>
        <button type="button" id="closeDeployModalBtn" style="background:none;border:none;color:#fff;font-size:1.2rem;cursor:pointer;">✕</button>
      </div>
      <div class="modal-body">
        <div style="font-size:0.86rem;color:var(--text-muted);">
          <div>1. <code>npm run package</code> でビルド＆<code>deploy-code.zip</code> を作成（エラー時は即中断）</div>
          <div>2. ローカルGitへ自動ステージング＆コミット</div>
          <div>3. <code>scp</code> でさくらサーバー（<code id="modalRemoteTarget"></code>）へ転送</div>
          <div>4. リモート展開＆<code>draft: true</code> に戻された古い記事HTMLのみを同期削除（<code>wp-content/</code>・<code>.well-known/</code> は完全保護）</div>
          <div>5. 本番URL（<code>https://askd-ai.com/</code>）の HTTP 200 応答を自動検証</div>
        </div>

        <div class="field">
          <label for="commitMsgInput">Gitコミットメッセージ（空欄時は自動生成）</label>
          <input type="text" id="commitMsgInput" placeholder="例: Publish post-901 via ASKD Local Publisher" />
        </div>

        <div style="display:flex;gap:0.75rem;align-items:center;">
          <button type="button" id="startDeployBtn" class="btn btn-deploy">
            🚀 今すぐビルド＆本番公開を実行する
          </button>
          <span id="deploySpinner" style="font-size:0.85rem;font-weight:700;color:var(--accent);display:none;">
            ⏳ 処理実行中...（約15〜30秒かかります）
          </span>
        </div>

        <div id="deployStepsContainer" class="step-list"></div>
        <pre id="deployLogBox" class="log-output" style="display:none;"></pre>
        <div id="deployResultLinks" style="display:none;padding:0.85rem;background:var(--success-bg);border:1px solid #6ee7b7;border-radius:6px;"></div>
      </div>
    </div>
  </div>

  <div id="toast" class="toast"></div>

  <script>
    let allPosts = [];
    let nextAutoId = '901';
    let currentFilter = 'all';
    let activePostId = '';
    let lastUploadedPath = '';

    const el = (id) => document.getElementById(id);

    function showToast(msg) {
      const t = el('toast');
      t.textContent = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 3200);
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }

    function renderSimpleMarkdown(md) {
      if (!md) return '<p style="color:#94a3b8;">プレビューがここに表示されます...</p>';
      let html = String(md);
      html = html.replace(/\`\`\`([a-zA-Z0-9_-]*)\\n([\\s\\S]*?)\`\`\`/g, (_, lang, code) => {
        return '<pre style="background:#0f172a;color:#f8fafc;padding:0.85rem;border-radius:6px;overflow-x:auto;"><code>' + escapeHtml(code) + '</code></pre>';
      });
      html = html.replace(/\[SIMULATION_CTA:(tech-infra|business-governance|dx-practice)\]/g, '<div style="margin:1rem 0;padding:0.85rem 1rem;background:#d1d0cd;border-left:5px solid #3f3f3e;border-radius:4px;"><strong>📊 [自動変換カード] カテゴリ対応シミュレーター案内枠 ($1)</strong></div>');
      html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
      html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
      html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
      html = html.replace(/!\\[([^\\]]*)\\]\\(([^)]+)\\)/g, '<img alt="$1" src="$2" />');
      html = html.replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
      html = html.replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
      html = html.replace(/\`([^\`]+)\`/g, '<code style="background:#f1f5f9;padding:0.1rem 0.35rem;border-radius:3px;">$1</code>');
      const blocks = html.split(/\\n{2,}/);
      return blocks
        .map((b) => {
          const t = b.trim();
          if (!t) return '';
          if (/^<(h[1-6]|div|ul|ol|table|pre|blockquote|img|p)/i.test(t)) return t;
          return '<p>' + t.replace(/\\n/g, '<br/>') + '</p>';
        })
        .join('\\n');
    }

    function updatePreviewAndCounts() {
      const body = el('bodyInput').value;
      const desc = el('descInput').value;
      const hero = el('heroImageInput').value.trim();
      const postId = el('postIdInput').value.trim() || '901';

      el('descCountLabel').textContent = desc.length + ' 文字';
      const plainLen = body.replace(/<[^>]+>/g, '').replace(/\\s+/g, '').length;
      el('bodyCharCount').textContent = plainLen.toLocaleString();

      const heroHtml = hero
        ? '<div style="margin-bottom:1rem;"><img src="' + hero + '" alt="Hero" style="max-height:200px;width:100%;object-fit:cover;" /></div>'
        : '';
      el('mdPreview').innerHTML =
        '<h1 style="font-size:1.35rem;margin-top:0;">' +
        escapeHtml(el('titleInput').value || '（無題）') +
        '</h1>' +
        heroHtml +
        renderSimpleMarkdown(body);

      if (hero) {
        el('heroPreviewImg').src = hero;
        el('heroPreviewImg').style.display = 'block';
        el('heroPreviewEmpty').style.display = 'none';
      } else {
        el('heroPreviewImg').style.display = 'none';
        el('heroPreviewEmpty').style.display = 'block';
      }

      el('articlePreviewBtn').href = 'http://localhost:4321/archives/' + postId;
      el('editorFileLabel').textContent = 'src/content/blog/post-' + postId + '.md';
    }

    function renderArticleList() {
      const container = el('articleList');
      const filtered = allPosts.filter((p) => {
        if (currentFilter === 'pub') return !p.draft;
        if (currentFilter === 'draft') return p.draft;
        return true;
      });

      el('postCountLabel').textContent = filtered.length + ' / ' + allPosts.length;
      container.innerHTML = '';

      for (const p of filtered) {
        const div = document.createElement('div');
        div.className = 'article-item' + (p.postId === activePostId ? ' active' : '');
        div.innerHTML = \`
          <div class="article-item-top">
            <div>
              <span class="post-id-pill">#\${p.postId}</span>
              <span style="margin-left:0.35rem;color:var(--text-muted);">\${p.pubDate}</span>
            </div>
            <span class="status-badge \${p.draft ? 'draft' : 'pub'}">\${p.draft ? '下書き' : '公開中'}</span>
          </div>
          <div class="article-item-title">\${escapeHtml(p.title)}</div>
          <div class="article-item-bottom">
            <span>\${p.categoryLabel} ・ 約 \${p.charCount.toLocaleString()} 字</span>
            <button type="button" class="quick-toggle-btn" data-toggle-id="\${p.postId}">
              \${p.draft ? '公開へ切替' : '下書きへ戻す'}
            </button>
          </div>
        \`;

        div.addEventListener('click', (e) => {
          const toggleBtn = e.target.closest('[data-toggle-id]');
          if (toggleBtn) {
            e.stopPropagation();
            toggleDraftStatus(p.postId, !p.draft);
            return;
          }
          selectPostIntoEditor(p);
        });

        container.appendChild(div);
      }
    }

    function selectPostIntoEditor(post) {
      activePostId = post.postId;
      el('postIdInput').value = post.postId;
      el('categoryInput').value = post.category || 'dx-practice';
      el('pubDateInput').value = (post.pubDate || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
      el('draftSelect').value = String(Boolean(post.draft));
      el('titleInput').value = post.title || '';
      el('descInput').value = post.description || '';
      el('heroImageInput').value = post.heroImage || '';
      el('bodyInput').value = post.body || '';

      const badge = el('editorModeBadge');
      badge.className = 'status-badge ' + (post.draft ? 'draft' : 'pub');
      badge.textContent = post.draft ? '下書き編集中' : '公開記事編集中';

      renderArticleList();
      updatePreviewAndCounts();
    }

    function startNewPost() {
      const today = new Date().toISOString().slice(0, 10);
      activePostId = nextAutoId;
      el('postIdInput').value = nextAutoId;
      el('categoryInput').value = 'dx-practice';
      el('pubDateInput').value = today;
      el('draftSelect').value = 'false';
      el('titleInput').value = '';
      el('descInput').value = '';
      el('heroImageInput').value = '';
      el('bodyInput').value = '## はじめに\\n\\nここに本文を記述します。\\n';

      const badge = el('editorModeBadge');
      badge.className = 'status-badge pub';
      badge.textContent = '新規作成 (#' + nextAutoId + ')';

      renderArticleList();
      updatePreviewAndCounts();
      el('titleInput').focus();
      showToast('新規記事 #' + nextAutoId + ' を採番しました');
    }

    async function loadPosts(selectId = '') {
      const res = await fetch('/api/posts');
      const data = await res.json();
      allPosts = data.posts || [];
      nextAutoId = data.nextPostId || '901';

      const target =
        allPosts.find((p) => p.postId === (selectId || activePostId)) ||
        allPosts[0];
      if (target) {
        selectPostIntoEditor(target);
      } else {
        startNewPost();
      }
    }

    async function saveCurrentPost() {
      const payload = {
        postId: el('postIdInput').value.trim(),
        category: el('categoryInput').value,
        pubDate: el('pubDateInput').value,
        draft: el('draftSelect').value === 'true',
        title: el('titleInput').value.trim(),
        description: el('descInput').value.trim(),
        heroImage: el('heroImageInput').value.trim(),
        body: el('bodyInput').value,
      };

      if (!payload.postId || !payload.title) {
        alert('記事ID (postId) とタイトルは必須です。');
        return;
      }

      const res = await fetch('/api/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();
      if (result.ok) {
        showToast('✅ post-' + payload.postId + '.md を保存しました');
        await loadPosts(payload.postId);
      } else {
        alert('保存エラー: ' + (result.error || '不明なエラー'));
      }
    }

    async function toggleDraftStatus(postId, nextDraft) {
      const res = await fetch('/api/posts/toggle-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId, draft: nextDraft }),
      });
      const result = await res.json();
      if (result.ok) {
        showToast('#' + postId + ' を「' + (nextDraft ? '下書き' : '公開中') + '」に変更しました');
        await loadPosts(activePostId);
      }
    }

    async function handleFileUpload(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = String(reader.result).split(',')[1] || '';
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            base64,
          }),
        });
        const data = await res.json();
        if (data.ok) {
          lastUploadedPath = data.publicPath;
          el('uploadedPathText').textContent = '保存完了: ' + data.publicPath;
          el('uploadedActions').classList.add('visible');
          el('heroImageInput').value = data.publicPath;
          updatePreviewAndCounts();
          showToast('🖼️ 画像を保存し heroImage にセットしました');
        } else {
          alert('画像アップロード失敗: ' + (data.error || ''));
        }
      };
      reader.readAsDataURL(file);
    }

    async function checkSshStatus() {
      const badge = el('sshStatusBadge');
      badge.textContent = 'SSH確認中...';
      const res = await fetch('/api/status');
      const data = await res.json();
      const targetStr = data.config.user + '@' + data.config.host + ':' + data.config.remoteDir;
      el('sshTargetText').textContent = targetStr;
      el('modalRemoteTarget').textContent = targetStr;

      if (data.sshOk) {
        badge.textContent = '🔑 SSH接続OK (' + data.config.host + ')';
        badge.style.background = '#064e3b';
        badge.style.color = '#6ee7b7';
        el('sshBanner').classList.remove('visible');
      } else {
        badge.textContent = '⚠️ SSH未登録 (要 npm run setup:ssh)';
        badge.style.background = '#78350f';
        badge.style.color = '#fde68a';
        el('sshBanner').classList.add('visible');
      }
    }

    // Event bindings
    document.querySelectorAll('.filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentFilter = btn.dataset.filter;
        renderArticleList();
      });
    });

    el('newPostBtn').addEventListener('click', startNewPost);
    el('savePostBtn').addEventListener('click', saveCurrentPost);
    el('recheckSshBtn').addEventListener('click', checkSshStatus);

    ['postIdInput', 'titleInput', 'descInput', 'heroImageInput', 'bodyInput', 'draftSelect'].forEach((id) => {
      el(id).addEventListener('input', updatePreviewAndCounts);
    });

    // Keyboard shortcut Ctrl+S / Cmd+S
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveCurrentPost();
      }
    });

    // Markdown toolbar insert
    document.querySelectorAll('[data-insert]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snippet = btn.dataset.insert.replace(/\\\\n/g, '\\n');
        const ta = el('bodyInput');
        const start = ta.selectionStart || 0;
        const end = ta.selectionEnd || 0;
        ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
        ta.focus();
        ta.selectionStart = ta.selectionEnd = start + snippet.length;
        updatePreviewAndCounts();
      });
    });

    // Dropzone events
    const dz = el('dropzone');
    const fi = el('fileInput');
    dz.addEventListener('click', () => fi.click());
    fi.addEventListener('change', () => {
      if (fi.files && fi.files[0]) handleFileUpload(fi.files[0]);
    });
    dz.addEventListener('dragover', (e) => {
      e.preventDefault();
      dz.classList.add('dragover');
    });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
        handleFileUpload(e.dataTransfer.files[0]);
      }
    });

    el('setHeroBtn').addEventListener('click', () => {
      if (lastUploadedPath) {
        el('heroImageInput').value = lastUploadedPath;
        updatePreviewAndCounts();
        showToast('アイキャッチにセットしました');
      }
    });

    el('insertImgMdBtn').addEventListener('click', () => {
      if (!lastUploadedPath) return;
      const tag = '\\n![' + (el('titleInput').value || '図解') + '](' + lastUploadedPath + ')\\n';
      const ta = el('bodyInput');
      const pos = ta.selectionStart || ta.value.length;
      ta.value = ta.value.slice(0, pos) + tag + ta.value.slice(pos);
      updatePreviewAndCounts();
      showToast('本文にMarkdown画像タグを挿入しました');
    });

    // Deploy Modal
    el('openDeployModalBtn').addEventListener('click', () => {
      el('commitMsgInput').value = 'Publish post-' + (el('postIdInput').value || '901') + ' via ASKD Local Publisher';
      el('deployModalBackdrop').classList.add('open');
    });
    el('closeDeployModalBtn').addEventListener('click', () => {
      el('deployModalBackdrop').classList.remove('open');
    });

    el('startDeployBtn').addEventListener('click', async () => {
      const btn = el('startDeployBtn');
      const spinner = el('deploySpinner');
      const stepsBox = el('deployStepsContainer');
      const logBox = el('deployLogBox');
      const resultLinks = el('deployResultLinks');

      // まず編集中の内容を自動保存してからデプロイ開始
      await saveCurrentPost();

      btn.disabled = true;
      spinner.style.display = 'inline';
      stepsBox.innerHTML = '<div class="step-item running">⏳ Step 1〜5 を順次実行しています...</div>';
      logBox.style.display = 'none';
      resultLinks.style.display = 'none';

      try {
        const res = await fetch('/api/deploy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetPostId: el('postIdInput').value.trim(),
            commitMessage: el('commitMsgInput').value.trim(),
          }),
        });
        const data = await res.json();

        stepsBox.innerHTML = '';
        for (const s of data.steps || []) {
          const item = document.createElement('div');
          item.className = 'step-item ' + (s.status === 'success' ? 'success' : s.status === 'error' ? 'error' : 'running');
          item.innerHTML = '<strong>Step ' + s.step + ': ' + escapeHtml(s.title) + '</strong><br/>' + escapeHtml(s.detail || '');
          stepsBox.appendChild(item);
        }

        if (data.logs) {
          logBox.textContent = data.logs;
          logBox.style.display = 'block';
        }

        if (data.ok) {
          resultLinks.style.display = 'block';
          resultLinks.innerHTML = \`
            <strong style="color:#065f46;">🎉 本番公開が完了しました！</strong>
            <div style="margin-top:0.5rem;display:flex;gap:1rem;flex-wrap:wrap;">
              <a href="\${data.liveTopUrl}" target="_blank" rel="noopener" style="font-weight:700;color:#047857;">🌐 本番トップページを開く (\${data.liveTopUrl}) ↗</a>
              <a href="\${data.liveArticleUrl}" target="_blank" rel="noopener" style="font-weight:700;color:#047857;">📄 公開記事を確認する (\${data.liveArticleUrl}) ↗</a>
            </div>
          \`;
          showToast('🚀 本番デプロイが完了しました！');
        }
      } catch (err) {
        stepsBox.innerHTML = '<div class="step-item error">通信エラー: ' + escapeHtml(err.message) + '</div>';
      } finally {
        btn.disabled = false;
        spinner.style.display = 'none';
      }
    });

    // Init
    loadPosts('901');
    checkSshStatus();
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    // 1. UI Top
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderStudioHtml());
      return;
    }

    // 2. GET /api/status (SSH & Config)
    if (req.method === 'GET' && pathname === '/api/status') {
      const state = checkSshKeyState();
      const sshTest = state.hasKeyPair ? testBatchSshConnection(state.config) : { ok: false };
      sendJson(res, 200, {
        ok: true,
        hasKeyPair: state.hasKeyPair,
        sshOk: sshTest.ok,
        config: state.config,
      });
      return;
    }

    // 3. GET /api/posts
    if (req.method === 'GET' && pathname === '/api/posts') {
      const data = listAllPosts();
      sendJson(res, 200, { ok: true, ...data });
      return;
    }

    // 4. POST /api/posts (Create or Update post-{postId}.md)
    if (req.method === 'POST' && pathname === '/api/posts') {
      const body = await readJsonBody(req);
      const postId = String(body.postId || '').replace(/[^0-9a-zA-Z_-]/g, '');
      if (!postId) {
        sendJson(res, 400, { ok: false, error: 'postId が未指定です' });
        return;
      }

      const mdContent = serializeMarkdownPost({ ...body, postId });
      const targetFile = path.join(BLOG_DIR, `post-${postId}.md`);
      fs.writeFileSync(targetFile, mdContent, 'utf-8');
      sendJson(res, 200, { ok: true, postId, file: `post-${postId}.md` });
      return;
    }

    // 5. POST /api/posts/toggle-draft
    if (req.method === 'POST' && pathname === '/api/posts/toggle-draft') {
      const body = await readJsonBody(req);
      const postId = String(body.postId || '').replace(/[^0-9a-zA-Z_-]/g, '');
      const targetFile = path.join(BLOG_DIR, `post-${postId}.md`);
      if (!fs.existsSync(targetFile)) {
        sendJson(res, 404, { ok: false, error: '対象記事ファイルが見つかりません' });
        return;
      }
      const raw = fs.readFileSync(targetFile, 'utf-8');
      const nextDraft = Boolean(body.draft);
      const updated = raw.replace(/^draft:\s*(true|false)/m, `draft: ${nextDraft}`);
      fs.writeFileSync(targetFile, updated, 'utf-8');
      sendJson(res, 200, { ok: true, postId, draft: nextDraft });
      return;
    }

    // 6. POST /api/upload (Save image to public/images/posts/)
    if (req.method === 'POST' && pathname === '/api/upload') {
      const body = await readJsonBody(req);
      if (!body.base64) {
        sendJson(res, 400, { ok: false, error: '画像データが空です' });
        return;
      }
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      const safeName = sanitizeImageFilename(body.filename || 'image.png');
      const destPath = path.join(UPLOAD_DIR, safeName);
      const buffer = Buffer.from(body.base64, 'base64');
      fs.writeFileSync(destPath, buffer);
      const publicPath = `/images/posts/${safeName}`;
      sendJson(res, 200, { ok: true, publicPath, bytes: buffer.length });
      return;
    }

    // 7. POST /api/deploy (Run 5-step deploy pipeline; dynamic import to always use latest script)
    if (req.method === 'POST' && pathname === '/api/deploy') {
      const body = await readJsonBody(req);
      const mod = await import(`./deploy-sakura.mjs?t=${Date.now()}`);
      const result = await mod.runDeploy({
        targetPostId: body.targetPostId || '',
        commitMessage: body.commitMessage || '',
      });
      sendJson(res, 200, result);
      return;
    }

    // 8. Serve static files from public/ (/images/..., /wp-content/...) for preview
    if (req.method === 'GET' && (pathname.startsWith('/images/') || pathname.startsWith('/wp-content/'))) {
      const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
      const fullPath = path.join(PUBLIC_DIR, safeRel);
      if (fullPath.startsWith(PUBLIC_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }
    }

    sendJson(res, 404, { ok: false, error: 'Not Found' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
});

server.listen(PORT, HOST, () => {
  console.log('============================================================');
  console.log(`  ASKD Local Publisher 起動完了`);
  console.log(`  管理コンソールURL : http://${HOST}:${PORT}`);
  console.log(`  バインドアドレス  : ${HOST} (外部非公開・ローカル専用)`);
  console.log('============================================================');
});
