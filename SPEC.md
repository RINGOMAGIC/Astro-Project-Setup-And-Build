# ASKD AI Report - WordPress (Cocoon) to Astro 移行プロジェクト仕様書

## 1. プロジェクト目的
WordPress（Cocoon）で運用中の技術・経営実務メディア `https://askd-ai.com` を、URL構造（`/archives/[id]`）と既存画像パス（`/wp-content/uploads/...`）を100%維持したまま Astro v5 静的サイトへ移行する。Google AdSense審査要件（E-E-A-T、明確な運営者情報、プライバシーポリシー、高速でクリーンなDOM構造）を満たす構成とする。

## 2. 厳守する技術制約
- フレームワーク: Astro v5 (`output: 'static'`, `trailingSlash: 'never'`, `build.format: 'file'`)
- 追加のJSフレームワーク（React/Vue/Tailwind等）は導入せず、保守性の高い素のCSS（`src/styles/global.css`）で実装する。
- タグアーカイブ、月別アーカイブ、RSS `/feed` は一切生成しない。
- カテゴリーは `src/content.config.ts` に定義した3種（`dx-practice`, `tech-infra`, `business-governance`）のみとする。

## 3. Antigravityで実装するタスク一覧
1. **`src/styles/global.css` の作成**
   - B2B・経営層・情シス担当者が長文（3,000文字以上）を快適に読める落ち着いた配色（白背景・濃紺アクセント `#1a365d`・本文行間 `1.85`・最大本文幅 `780px`）。
   - Markdown内の見出し（h2, h3）、表（tableの横スクロール対応）、コードブロック、引用枠、レスポンシブ対応（スマホ閲覧時の余白と文字サイズ最適化）。
   - `@media print` 対応（記事単体をA4印刷した際にヘッダー・フッターナビを非表示にする）。

2. **一覧・固定ページの実装**
   - `src/pages/index.astro`: サイトのコンセプト紹介ヒーロー枠、シミュレーター等の注目ツール導線、最新記事一覧（`draft: false` のみ公開日降順）。
   - `src/pages/category/[slug].astro`: 3カテゴリーそれぞれの記事一覧ページ。
   - `src/pages/profile.astro`: 運営者（天野 昌彦）の40年の経歴概要、運営方針、外部プレゼンス（`https://ringomagic.sakuraweb.com/`、`https://note.com/ringomagic/`）へのリンク。
   - `src/pages/privacy.astro`: Google AdSense（Cookie・パーソナライズ広告およびGoogleの広告設定ページへの導線）、アクセス解析に関する標準的なプライバシーポリシー条項。
   - `src/pages/contact.astro`: 問い合わせ窓口案内ページ（Googleフォーム埋め込み枠または連絡先案内）。
   - `src/pages/404.astro`: トップページおよび各カテゴリーへ誘導する404ページ（`noindex: true`）。

3. **WordPress XML → Astro Markdown 変換スクリプト（`scripts/convert-wp.mjs`）の作成**
   - ルートに配置した WordPress エクスポートXML（`wordpress-export.xml`）を読み込み、公開済み投稿（`wp:post_type === 'post'` かつ `wp:status === 'publish'`）を抽出する Node.js スクリプトを作成する。
   - `<wp:post_id>` をフロントマターの `postId` にそのままセットし、`src/content/blog/post-{postId}.md` として出力する。
   - Cocoon独自ショートコード（`[box ...]`, `[chat ...]`, `[blogcard url="..."]` 等）を標準的なMarkdown/HTMLへクリーンアップする処理を含める。