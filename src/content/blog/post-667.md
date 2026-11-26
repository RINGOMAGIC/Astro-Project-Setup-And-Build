---
postId: "667"
title: "【実録・完全手順】オンプレUbuntu＋NocoDB＋Geminiで構築する「完全内製・社内ITナレッジ＆壁打ちAIポータル」実践ガイド"
description: "はじめに なぜ「完全内製」の社内AIポータルが必要だったのか？ 「社内サーバーの接続設定、どこにマニュアルありましたっけ？」 「PCの初期キッティング手順、前回のメモどこだっけ…」 「ワークステーションを買いたいんですが、CAD用と点群処理用でスペック基準って…"
pubDate: 2026-09-12
updatedDate: 2026-09-28
category: "tech-infra"
heroImage: "/wp-content/uploads/2026/09/5c41ac33-8ea8-464d-95b2-0dc609e0ea1f.jpg"
draft: false
---

※本記事にはアフィリエイト広告（PR）が含まれています。

<h2><b>はじめに</b><b>
</b><b>なぜ「完全内製」の社内AIポータルが必要だったのか？</b></h2>
<span style="font-weight: 400;">「社内サーバーの接続設定、どこにマニュアルありましたっけ？」</span>

<span style="font-weight: 400;">「PCの初期キッティング手順、前回のメモどこだっけ…」</span>

<span style="font-weight: 400;">「ワークステーションを買いたいんですが、CAD用と点群処理用でスペック基準ってどうなってますか？」</span>

<span style="font-weight: 400;">社内ITインフラや機器管理、総務・技術サポートを担当していると、日々このような質問が社内チャットや口頭で無数に寄せられます。</span>

<span style="font-weight: 400;">マニュアル自体は存在しているのです。しかし、「誰かのデスクトップのExcel」「散乱したPDF」「古い共有フォルダ」に散らばっており、探す側も教える側も多大な時間を浪費していました。</span>

<span style="font-weight: 400;">「社内ナレッジAIを導入しよう」と考えたとき、真っ先に候補に上がるのはクラウド型のエンタープライズAIサービスです。しかし、そこには中小企業・地方企業にとって無視できない2つの大きな壁がありました。</span>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>高額な月額コスト</b><b>
</b><span style="font-weight: 400;">1ユーザーあたり月額数千円。社員数十人〜100人規模で導入すると、年間で数十万〜数百万円が固定費として消える。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>セキュリティと機密性</b><b>
</b><span style="font-weight: 400;">社内の機器構成、IP体系、特定システムの手順など、外部クラウドに無条件にアップロードしたくないデータが多い。</span></li>
</ol>
<span style="font-weight: 400;">そこで今回挑戦したのが、</span><b>「社内の余剰オンプレミスLinuxサーバー（Ubuntu）を活用し、オープンソースのノーコードDB（NocoDB）と、圧倒的に安価かつ高精度なGoogle Gemini APIを組み合わせて、完全内製の社内ナレッジ＆壁打ちAIポータルをゼロから立ち上げる」</b><span style="font-weight: 400;"> というプロジェクトでした。</span>

<span style="font-weight: 400;">本記事では、このポータルをDockerコンテナ環境で立ち上げ、自社コーポレートデザインを適用したWebアプリとして稼働させるまでの</span><b>全設計、全ソースコード、そして実際に構築する中で踏み抜いた無数の「地雷エラー」と解決策の全記録</b><span style="font-weight: 400;">を完全公開します。</span>

&nbsp;
<h2><b>完成したポータルの全体像</b></h2>
<span style="font-weight: 400;">今回構築したシステムは、ブラウザから社内LAN経由でアクセスできるWebポータルです。</span>

&nbsp;
<h3><b>主な機能</b></h3>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>社内ITナレッジ一覧（左サイドバー）</b></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">NocoDBとREST APIでリアルタイム連動。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">タイトル検索・絞り込み、カテゴリ別の色分けバッジ（管理者用、ユーザーサポート用など）。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">記事をクリックすると、美しく整形されたモーダルウィンドウが開き、Markdownテキスト・表組み・PDF添付ファイル・外部公式URLリンクが閲覧可能。</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>対話型「社内IT壁打ちAI」（メイン画面）</b></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">「ワークステーションの選定基準は？」「メールアカウントの追加方法は？」など、フランクに相談可能。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">登録された社内ナレッジを自動検索・コンテキスト注入（簡易RAG構成）し、社内固有のルールに基づいた回答を即座に生成。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">回答の末尾には、根拠となった社内マニュアルへのクイックリンクカードを自動付与。</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>ワンクリック質問ボタン（クイックチップ）</b><span style="font-weight: 400;">：</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">よくある質問（機材スペック、共有サーバー接続、メール設定など）を1タップで壁打ち相談開始。</span></li>
</ul>
<h3><b>システムアーキテクチャ</b></h3>
&nbsp;

<span style="font-weight: 400;">Plaintext</span>

<span style="font-weight: 400;">[ 社内クライアントPC (ブラウザ) ]</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">             │  HTTP (Port: 3000)</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">             ▼</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">┌─【オンプレミス Ubuntu サーバー】─────────────────────────┐</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│                                                          │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│  [ Webアプリコンテナ (it-portal-app) ]                   │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│   ├─ フロント: HTML5 / Tailwind CSS / Marked.js          │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│   └─ バックエンド: Node.js / Express                     │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│             │                                            │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│             │ REST API (xc-token)                        │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│             ▼                                            │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│  [ NocoDBコンテナ ] ─── [ PostgreSQLコンテナ ]           │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│   └─ 社内マニュアル・PDF・スペック表の管理               │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">│                                                          │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">└───────────────────────────┬──────────────────────────────┘</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">                            │</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">                            │ HTTPS (API Key)</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">                            ▼</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">           [ Google Gemini API (gemini-3.6-flash) ]</span>

&nbsp;
<h2><b>本記事で得られるもの</b></h2>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>コピペでそのまま動く完全な設定ファイル＆ソースコード一式</b></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">docker-compose.yml（PostgreSQL ＋ NocoDB ＋ Webポータル）</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">Dockerfile ＆ package.json</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">server.js（Node.js / Express バックエンド）</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">public/index.html（Tailwind CSS による洗練されたコーポレートUI）</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>NocoDBのテーブル設計とAPIトークン・テーブルID取得のツボ</b></li>
 	<li style="font-weight: 400;" aria-level="1"><b>Excelデータ（機器スペック表や手順書）をMarkdownナレッジ化するテクニック</b></li>
 	<li style="font-weight: 400;" aria-level="1"><b>【現場直伝】本番導入で必ず直面する「地雷エラー」完全解決マニュアル</b></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">Docker Composeのインデント構文エラー</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">Dockerfileのnpmビルドエラー（exit code: 1）</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">Geminiモデルの世代廃止による404 Not Foundエラー</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">無料枠API制限（429 RESOURCE_EXHAUSTED / 1日20回上限）の現実と回避策</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">ブラウザ画面が更新されないキャッシュ問題＆DOM更新停止バグの解消</span></li>
</ul>
<span style="font-weight: 400;">社内インフラの強化、社内問い合わせ対応の工数削減、実用的な生成AI活用を目指すすべての情シス・DX担当者の方に、最短距離で動くものを作っていただける内容になっています。</span>

&nbsp;
<h1><b>【有料エリア】今回無料！</b></h1>
<span style="font-weight: 400;">ここからは、実際に現場で稼働しているシステムを構築するための全コード、設定手順、そして試行錯誤から得られたトラブルシューティングをすべてお届けします。</span>

&nbsp;
<h2><b>第1章：Docker Compose による基盤環境の構築</b></h2>
<span style="font-weight: 400;">まずは、データベース（PostgreSQL）、ノーコード基盤（NocoDB）、そして今回作成するWebポータルアプリ（Node.js）を統合管理する docker-compose.yml を作成します。</span>
<h3><b>ディレクトリ構成</b></h3>
<span style="font-weight: 400;">Ubuntuサーバー上の任意の場所（例: ~/nocodb）に以下のようなディレクトリ構成を作成します。</span>

&nbsp;

<span style="font-weight: 400;">Plaintext</span>

<span style="font-weight: 400;">~/nocodb/</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">├── docker-compose.yml</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">└── portal-app/</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    ├── Dockerfile</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    ├── package.json</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    ├── .env</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    ├── server.js</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    └── public/</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">        └── index.html</span>

&nbsp;
<h3><b>1. docker-compose.yml の完成形</b></h3>
&nbsp;

<span style="font-weight: 400;">YAML</span>

<span style="font-weight: 400;">services:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">nocodb:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">image:</span> <span style="font-weight: 400;">nocodb/nocodb:latest</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">container_name:</span> <span style="font-weight: 400;">nocodb-app</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">restart:</span> <span style="font-weight: 400;">always</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">ports:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">"8080:8080"</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">environment:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">NC_DB:</span> <span style="font-weight: 400;">"pg://nocodb-db:5432?u=nocouser&amp;p=nocopassword123&amp;d=nocodb"</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">volumes:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">nocodb_data:/usr/app/data</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">depends_on:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">nocodb-db:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">        </span><span style="font-weight: 400;">condition:</span> <span style="font-weight: 400;">service_healthy</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">nocodb-db:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">image:</span> <span style="font-weight: 400;">postgres:16-alpine</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">container_name:</span> <span style="font-weight: 400;">nocodb-db</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">restart:</span> <span style="font-weight: 400;">always</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">environment:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">POSTGRES_USER:</span> <span style="font-weight: 400;">nocouser</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">POSTGRES_PASSWORD:</span> <span style="font-weight: 400;">nocopassword123</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">POSTGRES_DB:</span> <span style="font-weight: 400;">nocodb</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">volumes:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">nocodb_pgdata:/var/lib/postgresql/data</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">healthcheck:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">test:</span><span style="font-weight: 400;"> [</span><span style="font-weight: 400;">"CMD-SHELL"</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">"pg_isready -U nocouser -d nocodb"</span><span style="font-weight: 400;">]</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">interval:</span> <span style="font-weight: 400;">5s</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">timeout:</span> <span style="font-weight: 400;">5s</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">retries:</span> <span style="font-weight: 400;">5</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">it-portal-app:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">build:</span> <span style="font-weight: 400;">./portal-app</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">container_name:</span> <span style="font-weight: 400;">it-portal-app</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">restart:</span> <span style="font-weight: 400;">always</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">ports:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">"3000:3000"</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">volumes:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">./portal-app:/app</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">/app/node_modules</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">environment:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">PORT=3000</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <code>NOCODB_URL=http&#58;//nocodb-app:8080</code><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">NOCODB_API_TOKEN=your_nocodb_token_here</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">NOCODB_TABLE_ID=your_table_id_here</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">GEMINI_API_KEY=your_gemini_api_key_here</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">GEMINI_MODEL=gemini-3.6-flash</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">depends_on:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">-</span> <span style="font-weight: 400;">nocodb</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">volumes:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">nocodb_data:</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">nocodb_pgdata:</span>

&nbsp;

<b>★重要ポイント（ボリュームマウント）:</b>

<span style="font-weight: 400;">it-portal-app の volumes: に ./portal-app:/app を指定しておくことで、ホスト側でHTMLやJSを編集した際、Dockerイメージを毎回再ビルド（--build）することなく即時反映できるようになります。</span>

&nbsp;
<h2><b>第2章：NocoDBのナレッジテーブル設計</b></h2>
<span style="font-weight: 400;">NocoDBを起動（docker compose up -d nocodb）したら、ブラウザで http://&lt;サーバーIP&gt;:8080 にアクセスして初期アカウントを作成し、ナレッジテーブルを構築します。</span>
<h3><b>推奨テーブル定義</b></h3>
<table>
<tbody>
<tr>
<td><b>カラム名</b></td>
<td><b>タイプ</b></td>
<td><b>用途</b></td>
</tr>
<tr>
<td><b>title</b><span style="font-weight: 400;"> (または タイトル)</span></td>
<td><span style="font-weight: 400;">SingleLineText</span></td>
<td><span style="font-weight: 400;">マニュアルの名称（例: 【操作手順書】Teams ゲスト環境...）</span></td>
</tr>
<tr>
<td><b>content</b><span style="font-weight: 400;"> (または 内容)</span></td>
<td><span style="font-weight: 400;">LongText (Markdown)</span></td>
<td><span style="font-weight: 400;">手順の詳細説明、設定値、Markdownテーブルなど</span></td>
</tr>
<tr>
<td><b>category</b><span style="font-weight: 400;"> (または カテゴリ)</span></td>
<td><span style="font-weight: 400;">SingleSelect</span></td>
<td><span style="font-weight: 400;">「管理者用」「ユーザーサポート」「機器仕様」など</span></td>
</tr>
<tr>
<td><b>attachments</b><span style="font-weight: 400;"> (または 添付ファイル)</span></td>
<td><span style="font-weight: 400;">Attachment</span></td>
<td><span style="font-weight: 400;">PDFマニュアル原本、参考画像など</span></td>
</tr>
<tr>
<td><b>external_url</b></td>
<td><span style="font-weight: 400;">URL</span></td>
<td><span style="font-weight: 400;">公式サポートURL、ドライバー配布先など</span></td>
</tr>
</tbody>
</table>
<h3><b>API連携に必要な2つの情報の取得</b></h3>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>APIトークン（xc-token）</b><span style="font-weight: 400;">:</span></li>
</ol>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">NocoDBの画面左下のアカウントアイコン → </span><b>「Account Settings」</b><span style="font-weight: 400;"> → </span><b>「API Tokens」</b><span style="font-weight: 400;">。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">「Add New Token」で名前（例: portal-app）を入力して生成された文字列を控えます。</span></li>
</ul>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>テーブルID（Table ID）</b><span style="font-weight: 400;">:</span></li>
</ol>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">テーブルを開いた状態でブラウザのアドレスバーを確認します。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">.../tables/mxxxxxx/... の m から始まるID文字列、またはテーブルメニューの「Copy Table ID」から取得できます。</span></li>
</ul>
&nbsp;
<h2><b>第3章：Webポータル＆AIアプリの実装</b></h2>
<span style="font-weight: 400;">~/nocodb/portal-app/ 直下に以下のファイルを配置します。</span>
<h3><b>1. package.json</b></h3>
&nbsp;

<span style="font-weight: 400;">JSON</span>

<span style="font-weight: 400;">{</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">"name"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"it-knowledge-portal"</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">"version"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"1.0.0"</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">"description"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"社内ITナレッジポータル &amp; 壁打ちAIチャット"</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">"main"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"server.js"</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">"scripts"</span><span style="font-weight: 400;">: {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">"start"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"node server.js"</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  },</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">"dependencies"</span><span style="font-weight: 400;">: {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">"dotenv"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"^16.4.5"</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">"express"</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">"^4.19.2"</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">}</span>

&nbsp;

<span style="font-weight: 400;">※外部SDKに依存せず、Node標準の fetch を使用することでビルドエラーを回避する設計です。</span>
<h3><b>2. Dockerfile</b></h3>
&nbsp;

<span style="font-weight: 400;">Dockerfile</span>

<span style="font-weight: 400;">FROM</span><span style="font-weight: 400;"> node:</span><span style="font-weight: 400;">20</span><span style="font-weight: 400;">-alpine</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">WORKDIR</span><span style="font-weight: 400;"> /app</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">COPY</span><span style="font-weight: 400;"> package*.json ./</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">RUN</span><span style="font-weight: 400;"> npm install --production</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">COPY</span><span style="font-weight: 400;"> . .</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">EXPOSE</span> <span style="font-weight: 400;">3000</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">CMD</span><span style="font-weight: 400;"> [</span><span style="font-weight: 400;">"npm"</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">"start"</span><span style="font-weight: 400;">]</span>

&nbsp;
<h3><b>3. .env</b></h3>
&nbsp;

<span style="font-weight: 400;">コード スニペット</span>

<span style="font-weight: 400;">PORT=3000</span><span style="font-weight: 400;">
</span><code>NOCODB_URL=http&#58;//nocodb-app:8080</code><span style="font-weight: 400;">
</span><span style="font-weight: 400;">NOCODB_API_TOKEN=取得したxc-token</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">NOCODB_TABLE_ID=取得したテーブルID</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">GEMINI_API_KEY=取得したGemini_APIキー</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">GEMINI_MODEL=gemini-3.6-flash</span>

&nbsp;
<h3><b>4. バックエンド：server.js</b></h3>
<span style="font-weight: 400;">NocoDBの日本語カラム（タイトル、内容等）を自動判別し、Geminiにコンテキスト注入する堅牢なサーバーコードです。</span>

&nbsp;

<span style="font-weight: 400;">JavaScript</span>

<span style="font-weight: 400;">const</span><span style="font-weight: 400;"> express = </span><span style="font-weight: 400;">require</span><span style="font-weight: 400;">(</span><span style="font-weight: 400;">'express'</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> path = </span><span style="font-weight: 400;">require</span><span style="font-weight: 400;">(</span><span style="font-weight: 400;">'path'</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> dotenv = </span><span style="font-weight: 400;">require</span><span style="font-weight: 400;">(</span><span style="font-weight: 400;">'dotenv'</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">dotenv.config();</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> app = express();</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> PORT = process.env.PORT || </span><span style="font-weight: 400;">3000</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">app.use(express.json());</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">app.use(express.static(path.join(__dirname, </span><span style="font-weight: 400;">'public'</span><span style="font-weight: 400;">)));</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> NOCODB_URL = process.env.NOCODB_URL || </span><code>'http&#58;//nocodb-app:8080'</code><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> NOCODB_API_TOKEN = process.env.NOCODB_API_TOKEN;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> NOCODB_TABLE_ID = process.env.NOCODB_TABLE_ID;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> GEMINI_API_KEY = process.env.GEMINI_API_KEY;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> GEMINI_MODEL = process.env.GEMINI_MODEL || </span><span style="font-weight: 400;">'gemini-3.6-flash'</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">// 日本語・英語カラムを柔軟に吸収するヘルパー</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">function</span> <span style="font-weight: 400;">getField</span><span style="font-weight: 400;">(item, possibleKeys) </span><span style="font-weight: 400;">{</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">for</span><span style="font-weight: 400;"> (</span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> k </span><span style="font-weight: 400;">of</span><span style="font-weight: 400;"> possibleKeys) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">if</span><span style="font-weight: 400;"> (item[k] !== </span><span style="font-weight: 400;">undefined</span><span style="font-weight: 400;"> &amp;&amp; item[k] !== </span><span style="font-weight: 400;">null</span><span style="font-weight: 400;"> &amp;&amp; item[k] !== </span><span style="font-weight: 400;">''</span><span style="font-weight: 400;">) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">return</span><span style="font-weight: 400;"> item[k];</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">return</span> <span style="font-weight: 400;">''</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">}</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">function</span> <span style="font-weight: 400;">parseRecord</span><span style="font-weight: 400;">(item) </span><span style="font-weight: 400;">{</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> title = getField(item, [</span><span style="font-weight: 400;">'title'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'Title'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'タイトル'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'項  目'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'項目'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'CPU名'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'GPU名'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'購入対象者'</span><span style="font-weight: 400;">]);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> content = getField(item, [</span><span style="font-weight: 400;">'content'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'Content'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'内容'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'要求仕様'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'詳細'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'備考'</span><span style="font-weight: 400;">]);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> category = getField(item, [</span><span style="font-weight: 400;">'category'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'Category'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'カテゴリ'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'分類'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'シリーズ'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'性能'</span><span style="font-weight: 400;">]);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> attachments = item.attachments || item.Attachments || item[</span><span style="font-weight: 400;">'添付ファイル'</span><span style="font-weight: 400;">] || [];</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">return</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">id</span><span style="font-weight: 400;">: item.Id || item.id || </span><span style="font-weight: 400;">Math</span><span style="font-weight: 400;">.random().toString(),</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">title</span><span style="font-weight: 400;">: title || </span><span style="font-weight: 400;">'無題'</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">content</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">typeof</span><span style="font-weight: 400;"> content === </span><span style="font-weight: 400;">'object'</span><span style="font-weight: 400;"> ? </span><span style="font-weight: 400;">JSON</span><span style="font-weight: 400;">.stringify(content) : </span><span style="font-weight: 400;">String</span><span style="font-weight: 400;">(content),</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">category</span><span style="font-weight: 400;">: category || </span><span style="font-weight: 400;">'一般'</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">attachments</span><span style="font-weight: 400;">: attachments,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">raw</span><span style="font-weight: 400;">: item</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  };</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">}</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">// 記事一覧取得API</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">app.get(</span><span style="font-weight: 400;">'/api/articles'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">async</span><span style="font-weight: 400;"> (req, res) =&gt; {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">try</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> response = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> fetch(</span><span style="font-weight: 400;">`${NOCODB_URL}/api/v2/tables/${NOCODB_TABLE_ID}/records?limit=100`</span><span style="font-weight: 400;">, {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">headers</span><span style="font-weight: 400;">: { </span><span style="font-weight: 400;">'xc-token'</span><span style="font-weight: 400;">: NOCODB_API_TOKEN }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">if</span><span style="font-weight: 400;"> (!response.ok) </span><span style="font-weight: 400;">throw</span> <span style="font-weight: 400;">new</span> <span style="font-weight: 400;">Error</span><span style="font-weight: 400;">(</span><span style="font-weight: 400;">`NocoDB Error: ${response.statusText}`</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> data = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> response.json();</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> parsed = (data.list || []).map(parseRecord);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    res.json(parsed);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  } </span><span style="font-weight: 400;">catch</span><span style="font-weight: 400;"> (error) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">console</span><span style="font-weight: 400;">.error(</span><span style="font-weight: 400;">'Error fetching articles:'</span><span style="font-weight: 400;">, error);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    res.status(</span><span style="font-weight: 400;">500</span><span style="font-weight: 400;">).json({ </span><span style="font-weight: 400;">error</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'ナレッジの取得に失敗しました'</span><span style="font-weight: 400;"> });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">});</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">// AIチャットAPI（Gemini REST API 直接呼出）</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">app.post(</span><span style="font-weight: 400;">'/api/chat'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">async</span><span style="font-weight: 400;"> (req, res) =&gt; {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> { message, history } = req.body;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">try</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> response = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> fetch(</span><span style="font-weight: 400;">`${NOCODB_URL}/api/v2/tables/${NOCODB_TABLE_ID}/records?limit=100`</span><span style="font-weight: 400;">, {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">headers</span><span style="font-weight: 400;">: { </span><span style="font-weight: 400;">'xc-token'</span><span style="font-weight: 400;">: NOCODB_API_TOKEN }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">let</span><span style="font-weight: 400;"> contextArticles = [];</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">if</span><span style="font-weight: 400;"> (response.ok) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> data = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> response.json();</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      contextArticles = (data.list || []).map(parseRecord);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">// 社内ナレッジのテキスト化</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> knowledgeText = contextArticles.map(</span><span style="font-weight: 400;">a =&gt;</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">let</span><span style="font-weight: 400;"> extra = </span><span style="font-weight: 400;">''</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">if</span><span style="font-weight: 400;"> (a.raw) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">        extra = </span><span style="font-weight: 400;">Object</span><span style="font-weight: 400;">.entries(a.raw)</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">          .filter(</span><span style="font-weight: 400;">([k]) =&gt;</span><span style="font-weight: 400;"> ![</span><span style="font-weight: 400;">'Id'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'CreatedAt'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">'UpdatedAt'</span><span style="font-weight: 400;">].includes(k))</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">          .map(</span><span style="font-weight: 400;">([k, v]) =&gt;</span> <span style="font-weight: 400;">`${k}: ${v}`</span><span style="font-weight: 400;">)</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">          .join(</span><span style="font-weight: 400;">', '</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">return</span> <span style="font-weight: 400;">`【${a.title}】 (${a.category})\n${a.content}\n詳細: ${extra}`</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    }).slice(</span><span style="font-weight: 400;">0</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">30</span><span style="font-weight: 400;">).join(</span><span style="font-weight: 400;">'\n---\n'</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> systemPrompt = </span><span style="font-weight: 400;">`あなたは社内ITサポーター（壁打ち役）です。</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">社員のITに関する困りごとや質問に、対話を通じてフランクかつ丁寧に答えてください。</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">社内ルールやスペック基準は以下の【社内ナレッジ】を最優先の事実として案内してください。</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">【社内ナレッジ】</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">${knowledgeText}`</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> contents = [</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      { </span><span style="font-weight: 400;">role</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'user'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">parts</span><span style="font-weight: 400;">: [{ </span><span style="font-weight: 400;">text</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">`${systemPrompt}\n\n準備はいいですか？`</span><span style="font-weight: 400;"> }] },</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      { </span><span style="font-weight: 400;">role</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'model'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">parts</span><span style="font-weight: 400;">: [{ </span><span style="font-weight: 400;">text</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'了解しました。社内ITサポーターとして回答します。'</span><span style="font-weight: 400;"> }] }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    ];</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">if</span><span style="font-weight: 400;"> (</span><span style="font-weight: 400;">Array</span><span style="font-weight: 400;">.isArray(history)) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      history.forEach(</span><span style="font-weight: 400;">h =&gt;</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">        contents.push({</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">          </span><span style="font-weight: 400;">role</span><span style="font-weight: 400;">: h.role === </span><span style="font-weight: 400;">'user'</span><span style="font-weight: 400;"> ? </span><span style="font-weight: 400;">'user'</span><span style="font-weight: 400;"> : </span><span style="font-weight: 400;">'model'</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">          </span><span style="font-weight: 400;">parts</span><span style="font-weight: 400;">: [{ </span><span style="font-weight: 400;">text</span><span style="font-weight: 400;">: h.text }]</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">        });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    contents.push({ </span><span style="font-weight: 400;">role</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'user'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">parts</span><span style="font-weight: 400;">: [{ </span><span style="font-weight: 400;">text</span><span style="font-weight: 400;">: message }] });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">// Gemini API 呼び出し</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> geminiUrl = </span><span style="font-weight: 400;">`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> geminiRes = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> fetch(geminiUrl, {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">method</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'POST'</span><span style="font-weight: 400;">,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">headers</span><span style="font-weight: 400;">: { </span><span style="font-weight: 400;">'Content-Type'</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'application/json'</span><span style="font-weight: 400;"> },</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">body</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">JSON</span><span style="font-weight: 400;">.stringify({ contents })</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">if</span><span style="font-weight: 400;"> (!geminiRes.ok) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> errBody = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> geminiRes.text();</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">console</span><span style="font-weight: 400;">.error(</span><span style="font-weight: 400;">'Gemini API Error Detail:'</span><span style="font-weight: 400;">, errBody);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">throw</span> <span style="font-weight: 400;">new</span> <span style="font-weight: 400;">Error</span><span style="font-weight: 400;">(</span><span style="font-weight: 400;">`Gemini API Error: ${geminiRes.status}`</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> geminiData = </span><span style="font-weight: 400;">await</span><span style="font-weight: 400;"> geminiRes.json();</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> replyText = geminiData.candidates?.[</span><span style="font-weight: 400;">0</span><span style="font-weight: 400;">]?.content?.parts?.[</span><span style="font-weight: 400;">0</span><span style="font-weight: 400;">]?.text || </span><span style="font-weight: 400;">'回答を取得できませんでした。'</span><span style="font-weight: 400;">;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> matchedRefs = contextArticles.filter(</span><span style="font-weight: 400;">a =&gt;</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">const</span><span style="font-weight: 400;"> allText = a.title + </span><span style="font-weight: 400;">' '</span><span style="font-weight: 400;"> + a.content;</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">return</span><span style="font-weight: 400;"> message.split(</span><span style="font-weight: 400;">/\s+/</span><span style="font-weight: 400;">).some(</span><span style="font-weight: 400;">word =&gt;</span><span style="font-weight: 400;"> word &amp;&amp; allText.includes(word));</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    }).slice(</span><span style="font-weight: 400;">0</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">3</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    res.json({</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">reply</span><span style="font-weight: 400;">: replyText,</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">      </span><span style="font-weight: 400;">references</span><span style="font-weight: 400;">: matchedRefs.map(</span><span style="font-weight: 400;">a =&gt;</span><span style="font-weight: 400;"> ({ </span><span style="font-weight: 400;">id</span><span style="font-weight: 400;">: a.id, </span><span style="font-weight: 400;">title</span><span style="font-weight: 400;">: a.title, </span><span style="font-weight: 400;">attachments</span><span style="font-weight: 400;">: a.attachments }))</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  } </span><span style="font-weight: 400;">catch</span><span style="font-weight: 400;"> (error) {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    </span><span style="font-weight: 400;">console</span><span style="font-weight: 400;">.error(</span><span style="font-weight: 400;">'Chat Error:'</span><span style="font-weight: 400;">, error);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">    res.status(</span><span style="font-weight: 400;">500</span><span style="font-weight: 400;">).json({ </span><span style="font-weight: 400;">error</span><span style="font-weight: 400;">: </span><span style="font-weight: 400;">'AI回答の生成中にエラーが発生しました。'</span><span style="font-weight: 400;"> });</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  }</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">});</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">app.listen(PORT, </span><span style="font-weight: 400;">'0.0.0.0'</span><span style="font-weight: 400;">, </span><span style="font-weight: 400;">() =&gt;</span><span style="font-weight: 400;"> {</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">  </span><span style="font-weight: 400;">console</span><span style="font-weight: 400;">.log(</span><span style="font-weight: 400;">`Server running at http://0.0.0.0:${PORT}`</span><span style="font-weight: 400;">);</span><span style="font-weight: 400;">
</span><span style="font-weight: 400;">});</span>

&nbsp;
<h2><b>第4章：【実録】本番導入で必ずハマるトラブルシューティング集</b></h2>
<span style="font-weight: 400;">開発・本番稼働の過程で実際に直面し、解決に時間を費やした</span><b>5大トラブルと回避策</b><span style="font-weight: 400;">をすべて公開します。</span>

&nbsp;
<h3><b>1. YAML構文エラー：additional properties 'it-portal-app' not allowed</b></h3>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>現象:</b><span style="font-weight: 400;"> docker compose up 時にバリデーションエラーで停止する。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>原因:</b><span style="font-weight: 400;"> YAMLのインデントずれ。it-portal-app: が services: の子要素ではなく、ルート直下に置かれていた。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>教訓:</b><span style="font-weight: 400;"> Docker Composeではタブ文字は厳禁。services: の下は半角スペース2文字下げて記述する。</span></li>
</ul>
&nbsp;
<h3><b>2. Alpine Linuxでの npm install 失敗（exit code: 1）</b></h3>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>現象:</b><span style="font-weight: 400;"> Dockerfileの RUN npm install --production でビルドが即座に失敗。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>原因:</b><span style="font-weight: 400;"> Google公式の一部SDKがネイティブ依存関係を持ち、軽量なAlpineコンテナ上でコンパイルに失敗する。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>解決策:</b><span style="font-weight: 400;"> SDKに依存せず、Node.js標準の fetch を使用してREST APIを直接叩く方式に変更。依存ライブラリを最小化して超高速・安定ビルドを実現。</span></li>
</ul>
&nbsp;
<h3><b>3. Geminiモデル廃止による 404 Not Found エラー</b></h3>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>現象:</b><span style="font-weight: 400;"> models/gemini-1.5-flash や gemini-2.0-flash を指定すると 404 エラーが返る。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>APIからの返答:</b><span style="font-weight: 400;">
</span><span style="font-weight: 400;">"This model is no longer available... Please update your code to use models/gemini-3.6-flash"</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>教訓:</b><span style="font-weight: 400;"> Google Gemini APIは進化速度が極めて速く、旧世代モデルの非推奨化が早い。モデル名はハードコーディングせず、.env の GEMINI_MODEL=gemini-3.6-flash のように環境変数化していつでも切り替え可能にしておくのが鉄則。</span></li>
 	<li style="font-weight: 400;" aria-level="1"></li>
</ul>
<h3><b>4. 無料枠の壁：429 RESOURCE_EXHAUSTED（RPD: 20）</b></h3>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>現象:</b><span style="font-weight: 400;"> 数回質問をテストしただけで、「考え中…」のままエラーになり応答が止まる。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>ログ:</b><span style="font-weight: 400;"> Quota exceeded for metric: ... quotaValue: "20"</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>現実と解決策:</b><span style="font-weight: 400;">
</span><span style="font-weight: 400;">Google AI Studioの無料枠は「1日20リクエスト（RPD: 20）」と非常に厳しく、社内運用テストには耐えられません。</span><span style="font-weight: 400;">
</span><b>解決策は、Google AI Studioで「Set up billing（請求先紐付け）」を行い、従量課金（Pay-as-you-go）を有効にすること</b><span style="font-weight: 400;">です。Flashモデルは100万トークンあたり数十円程度と極めて安いため、社内PoCであれば月額数十円〜数百円で1日10,000回以上の実用上限に拡張できます。</span></li>
</ul>
&nbsp;
<h3><b>5. 画面が「考え中…」で止まる＆反映されない問題</b></h3>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>現象1:</b><span style="font-weight: 400;"> コードを修正してコンテナを restart してもブラウザの画面が変わらない。</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><b>原因:</b><span style="font-weight: 400;"> Dockerイメージ内に古いファイルが残っているため。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><b>対策:</b><span style="font-weight: 400;"> docker-compose.yml でホストディレクトリをボリュームマウント（- ./portal-app:/app）し、ホットリロード環境を作る。</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>現象2:</b><span style="font-weight: 400;"> 回答が表示された直後に「考え中…」が消えずに残る。</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><b>原因:</b><span style="font-weight: 400;"> レンダリング更新時のDOMセレクタ不整合。ローディング用DOM要素をIDで一意に特定し、APIレスポンス取得後に確実に置換する制御をフロントエンド側に実装して解決。</span></li>
</ul>
&nbsp;
<h2><b>社内ナレッジAI運用の展望</b></h2>
<span style="font-weight: 400;">オンプレミスのLinux環境とOSS（NocoDB）、そして最先端のLLM（Gemini）を連携させたことで、「自社内で安全にマニュアルを運用でき、かつ追加の固定SaaS費用がほぼゼロ」という理想的な社内AI基盤が完成しました。Excelの散乱や「あの手順書どこ？」という日常の消耗から解放される第一歩として、ぜひ自社環境でも試してみてください。</span>

## 【運用ステップアップ】24時間稼働の検証コンテナを省電力NASへ移設する

手元のPCや余剰機材でUbuntu環境を立ち上げるのは初期コストを抑えて始められる最良の方法ですが、検証が軌道に乗って24時間365日の常時稼働へ移行する段階になると、消費電力やファン音、ディスク冗長化（RAID）の不在がネックになってきます。Dockerや仮想環境に対応した最新のx86搭載NASであれば、ファイルサーバー機能と軽量な社内コンテナ基盤を1台の省電力筐体に集約でき、ひとり情シスの保守負担を大幅に減らせます。

Docker対応モデルを含む最新のハードウェア仕様は、メーカー直販ストアで確認できます。

<div class="affiliate-box">
<a href="https://px.a8.net/svt/ejp?a8mat=4BGTLQ+CM9VZ6+5ZH8+5YRHE" rel="nofollow">【UGREEN NAS公式ストア】</a>
<img border="0" width="1" height="1" src="https://www15.a8.net/0.gif?a8mat=4BGTLQ+CM9VZ6+5ZH8+5YRHE" alt="">
</div>

#Gemini,#Ubuntu,#NocoDB,#GoogleAIStudio
