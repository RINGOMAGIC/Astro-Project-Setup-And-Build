import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';

const monetizeConfig = JSON.parse(
  fs.readFileSync(new URL('./src/data/monetize-links.json', import.meta.url), 'utf8')
);
const ADSENSE_REVIEW_MODE = Boolean(monetizeConfig.adsenseReviewMode);

/**
 * AdSense再審査期間中（adsenseReviewMode: true）のみ、記事本文内の A8.net アフィリエイト枠
 * および直前の誘導文・PR表記をビルド出力HTMLから除外する remark プラグイン。
 * 審査通過後に monetize-links.json の adsenseReviewMode を false に戻すだけで即時復帰可能。
 */
function remarkAdsenseReviewFilter() {
  return (tree) => {
    if (!ADSENSE_REVIEW_MODE || !tree || !Array.isArray(tree.children)) return;
    let inAffiliateBlock = false;
    tree.children = tree.children.filter((node) => {
      if (node.type === 'html' && typeof node.value === 'string') {
        if (/class="affiliate-box"/i.test(node.value)) {
          if (!/<\/(div|aside)>/i.test(node.value)) inAffiliateBlock = true;
          return false;
        }
        if (inAffiliateBlock) {
          if (/<\/(div|aside)>/i.test(node.value)) inAffiliateBlock = false;
          return false;
        }
        if (/a8\.net/i.test(node.value)) return false;
      }
      if (inAffiliateBlock) return false;
      if (node.type === 'paragraph' && Array.isArray(node.children)) {
        const text = node.children.map((c) => c.value || '').join('').trim();
        if (
          text.startsWith('※本記事にはアフィリエイト広告（PR）が含まれています。') ||
          text.startsWith('※本記事にはプロモーションが含まれています。') ||
          text.includes('以下も参考にしてみてください。') ||
          text.includes('公式ストアのラインナップも選択肢になります。') ||
          text.includes('メーカー直販ストアで確認できます。')
        ) {
          return false;
        }
        if (node.children.some((c) => typeof c.value === 'string' && /a8\.net/i.test(c.value))) {
          return false;
        }
      }
      return true;
    });
  };
}

/**
 * Markdown本文内の [SIMULATION_CTA:カテゴリID] プレースホルダーを生文字列として残さず除去する remark プラグイン
 * （実際の誘導カード描画は src/pages/archives/[id].astro 側の SimulationCtaCard コンポーネントで一括出力）
 */
function remarkStripSimulationCta() {
  return (tree) => {
    function walk(node) {
      if (!node || !Array.isArray(node.children)) return;
      node.children = node.children.filter((child) => {
        if (child.type === 'paragraph' && Array.isArray(child.children)) {
          const text = child.children.map((c) => c.value || '').join('').trim();
          if (/^\[SIMULATION_CTA:(tech-infra|business-governance|dx-practice)\]$/.test(text)) {
            return false;
          }
        }
        return true;
      });
      for (const child of node.children) {
        if (typeof child.value === 'string') {
          child.value = child.value.replace(
            /\[SIMULATION_CTA:(tech-infra|business-governance|dx-practice)\]/g,
            ''
          );
        }
        walk(child);
      }
    }
    walk(tree);
  };
}

export default defineConfig({
  site: 'https://askd-ai.com',
  output: 'static',
  trailingSlash: 'never',
  build: {
    format: 'file',
  },
  markdown: {
    remarkPlugins: [remarkStripSimulationCta, remarkAdsenseReviewFilter],
  },
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/404') && !page.includes('/category/'),
      serialize: (item) => {
        if (item.url === 'https://askd-ai.com/sim') {
          return { ...item, url: 'https://askd-ai.com/sim/' };
        }
        return item;
      },
    }),
  ],
});
