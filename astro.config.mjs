import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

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
    remarkPlugins: [remarkStripSimulationCta],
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
