#!/usr/bin/env node
/**
 * 本番 https://askd-ai.com から以下を取得・照合するスクリプト:
 * 1. /sim/ai_business_model_diagram.html -> public/sim/ai_business_model_diagram.html
 * 2. /sim/ai_payment_simulator.html -> public/sim/ai_payment_simulator.html
 * 3. /simulation のHTML確認
 * 4. / (トップページ) の <head> 内 AdSense コード抽出
 * 5. /ads.txt の内容取得・照合
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ASKD-AI-Astro-Migrator/1.0)' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return await res.text();
}

async function main() {
  const simDir = path.join(PUBLIC_DIR, 'sim');
  fs.mkdirSync(simDir, { recursive: true });

  const simFiles = [
    'ai_business_model_diagram.html',
    'ai_payment_simulator.html',
  ];

  for (const file of simFiles) {
    const url = `https://askd-ai.com/sim/${file}`;
    const html = await fetchText(url);
    const dest = path.join(simDir, file);
    fs.writeFileSync(dest, html, 'utf-8');
    console.log(`[fetch-live] Saved ${dest} (${html.length} chars)`);
  }

  const topHtml = await fetchText('https://askd-ai.com/');
  const adsenseMatches = topHtml.match(/ca-pub-\d+/g) || [];
  const pubMatches = topHtml.match(/pub-\d+/g) || [];

  let liveAdsTxt = '';
  try {
    liveAdsTxt = (await fetchText('https://askd-ai.com/ads.txt')).trim();
  } catch (e) {
    liveAdsTxt = `ERROR: ${e.message}`;
  }

  const localAdsTxt = fs.readFileSync(path.join(PUBLIC_DIR, 'ads.txt'), 'utf-8').trim();

  const report = {
    adsenseMatches: [...new Set(adsenseMatches)],
    pubMatches: [...new Set(pubMatches)],
    liveAdsTxt,
    localAdsTxt,
    exactAdsTxtMatch: liveAdsTxt === localAdsTxt,
  };

  fs.writeFileSync(
    path.join(ROOT_DIR, 'scripts', 'live-check.json'),
    JSON.stringify(report, null, 2),
    'utf-8'
  );

  console.log('[fetch-live] AdSense check:', JSON.stringify(report));
}

main().catch((err) => {
  console.error('[fetch-live] Error:', err.message);
  process.exit(1);
});

