---
postId: "835"
title: "【実録】Windows 11非対応PCを捨てないで！古いPCは、情シスのための「最強の実験場」になる"
description: "中小企業で”一人情シス”を務めていると、避けて通れないのが Windows 10サポート終了に伴うクライアントPCの更新問題 でした。もう、既に廃棄された企業も多いと思います。 現場のPCを点検していくと、誰もが一度はこう思うはずです。 「第7世代や第6世代の…"
pubDate: 2026-10-03
category: "tech-infra"
heroImage: "/wp-content/uploads/2026/10/169d9e2a-08ab-470d-8cb0-86bb69027e39.jpg"
draft: false
---

<span style="font-weight: 400;">中小企業で”一人情シス”を務めていると、避けて通れないのが</span><b>Windows 10サポート終了に伴うクライアントPCの更新問題</b><span style="font-weight: 400;">でした。もう、既に廃棄された企業も多いと思います。</span>

<span style="font-weight: 400;">
</span><span style="font-weight: 400;">現場のPCを点検していくと、誰もが一度はこう思うはずです。</span>

<span style="font-weight: 400;">「第7世代や第6世代のCore i5、メモリ16GB、SSD 512GB……事務用やWeb閲覧なら今でも十分サクサク動くのに、</span><b>『TPM 2.0非対応』や『CPU要件未達』という理由だけで産業廃棄物にするのはあまりにもったいない</b><span style="font-weight: 400;">」</span><span style="font-weight: 400;">

</span>

<span style="font-weight: 400;">予算が潤沢にある大企業ならリース満了で全台リプレイスも選べますが、限られた予算でやりくりする中小企業では1台でも多くのIT資産を有効活用したいところです。</span>

<span style="font-weight: 400;">そこで本記事では、筆者の現場で実践した「Windows 11にアップグレードできない良質な旧型PC」を、Linux（Ubuntu）を用いて社内専用の「AI連携APIサーバー」や「ノーコード業務DB」として実運用へ転生させた実例を詳しくご紹介します。</span>

<span style="font-weight: 400;">特別な高額機材やクラウドの追加課金は不要。現場のリアルな工夫と注意点、稟議を通すためのロジックまで、一人情シスの目線でお届けします。</span><span style="font-weight: 400;">

</span>
<h2><b>1. なぜ「Linux（Ubuntu）サーバー」としての再利用なのか？</b></h2>
<h3><b>Windows 10の延命ではなく「OSの切り替え」を選ぶ理由</b></h3>
<span style="font-weight: 400;">Windows 10のサポート終了後も非公式な抜け道を使ってWindows 11を導入する方法はネット上に散見されます。しかし、</span><b>企業の実務端末として抜け道アップグレードを適用するのはセキュリティ上・運用上ハイリスク</b><span style="font-weight: 400;">です。将来の大型機能アップデートで突然動作不能になるリスクを抱えることになり、情シス自身がトラブル対応に追われることになります。</span>

<span style="font-weight: 400;">一方、OSをオープンソースの</span><b>Ubuntu Linux</b><span style="font-weight: 400;">に乗せ替えるアプローチには、次のような決定的なメリットがあります。</span>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>OSライセンス費用がゼロ</b><span style="font-weight: 400;">（Windows Serverのような高額CALも不要）</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>ハードウェア要件が緩く、動作が極めて軽量</b><span style="font-weight: 400;">（GUIを省いたServer版ならアイドル時メモリ消費量は数百MB程度）</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>Dockerなどのコンテナ技術と相性抜群</b><span style="font-weight: 400;">（Webサーバーやデータベースをコマンド数行で展開・破棄可能）</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>ハードウェア寿命の限界まで安全に使い倒せる</b><span style="font-weight: 400;">（長期サポートLTS版なら5年〜10年のセキュリティ更新が公式提供）</span></li>
</ol>
<span style="font-weight: 400;">現場のクライアントPCとしては引退しても、</span><b>「社内LAN内だけで動く軽量な業務サーバー」として見れば、数年前のCore i5＋SSD＋16GBメモリというスペックは十分すぎるほどのハイパフォーマンス機</b><span style="font-weight: 400;">になります。</span><span style="font-weight: 400;">

</span>
<h2><b>2. 転生PCで構築した「3つの実戦配備システム」</b></h2>
<span style="font-weight: 400;">筆者の環境では、余剰となったデスクトップPCを初期化してUbuntuをインストールし、主に以下の3つの用途で実稼働させています。
<img class=" wp-image-837 aligncenter" src="/wp-content/uploads/2026/10/社内LANシステム構成図-300x167.png" alt="" width="859" height="478" />
</span>
<h3><b>① ノーコードデータベース「NocoDB」による社内ナレッジ・台帳の一元化</b></h3>
<span style="font-weight: 400;">中小企業でよくあるのが、「社内FAQやIT機器の型番・購入日、各種マニュアルがExcelファイルに分散し、どこに何があるか分からない」という問題です。</span>

<span style="font-weight: 400;">クラウド型のノーコードSaaS（Airtableや各種国産ツール）は便利ですが、ユーザー数課金であることが多く、全社員分を契約すると毎月のランニングコストが重くのしかかります。</span>

<span style="font-weight: 400;">そこで、Dockerを用いてオープンソースのノーコードDB「NocoDB」をこの転生PC上でセルフホストしました。</span>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>用途</b><b>
</b><span style="font-weight: 400;">社内ITトラブル対応のナレッジ蓄積、機器貸出管理、マニュアル共有</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>効果</b><b>
</b><span style="font-weight: 400;">社員はブラウザからスプレッドシート感覚で閲覧・編集可能。追加コストゼロで「脱Excel・脱属人化」の基盤が整いました。</span><span style="font-weight: 400;">

</span></li>
</ul>
<h3><b>② 生成AI（LLM）連携による「社内規程・ITマニュアル相談窓口」</b></h3>
<span style="font-weight: 400;">2026年現在、業務効率化の主役は生成AIですが、機密情報保持の観点から「無料の一般向けAIチャットに社内文書を貼り付けるのは禁止」としている企業も多いでしょう。</span>

<span style="font-weight: 400;">そこで、このLinuxマシン上にPythonの</span><b>FastAPI</b><span style="font-weight: 400;">で軽量なAPIバックエンドを常駐させ、</span><b>社内規程やシステムマニュアルを参照して即答する社内アシスタント環境</b><span style="font-weight: 400;">を構築しました。</span>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>仕組み</b></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">マニュアル等の社内テキストをローカル側で検索・処理</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">Googleの</span><b>Gemini API</b><span style="font-weight: 400;">などの従量課金APIへプロンプトを投げて回答を生成</span></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>コストメリット</b></li>
</ul>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">AWSやGoogle Cloudの仮想マシン（EC2やCompute Engine）を24時間365日常時起動しておくと、最小構成でも月額数千円〜1万円以上の固定費がかかります。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">サーバー本体は手元の遊休PCを使い、課金が発生するのは「APIを叩いたトークン分（月数百円程度）」だけに抑えることで、</span><b>圧倒的な低コストで社内専用AIサービスを実現</b><span style="font-weight: 400;">できました。</span><span style="font-weight: 400;">

</span></li>
</ul>
<h3><b>③ 社内ツールの開発・ステージング（テスト）環境</b></h3>
<span style="font-weight: 400;">業務改善のために社内向けの採算管理ダッシュボードやスクリプトを自作する際、本番環境や自分の作業PCで直接動かすのはトラブルの元です。</span>

<span style="font-weight: 400;">このPCをテスト環境として割り当て、Dockerコンテナ上で検証を行うことで、実業務に一切影響を与えることなく新しいWeb技術や自動化ツールを試せるサンドボックスが手に入りました。</span><span style="font-weight: 400;">

</span>
<h2><b>3. 一人情シスがつまずかないための「初期構築・運用ルール」</b></h2>
<span style="font-weight: 400;">サーバーを社内に物理設置するとなると、一人情シスとして気になるのは「運用の手間」と「セキュリティ」です。ここを疎かにすると、かえって自分の首を絞めることになります。筆者が実践している鉄則は以下の通りです。</span>
<h3><b>安定運用のための3箇条</b></h3>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>社内LAN限定公開（外向けポートは全閉じ）</b></li>
</ol>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">最も重要な防壁です。ルーター側で外からの通信（インバウンド）は一切通さず、社内Wi-Fi／有線LANにつながっているPCからのみアクセスを許可します。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">Ubuntu内でもファイアウォール（UFW）を有効化し、必要なポート（Web用の80/443、管理用のSSH等）のみを社内セグメント向けに開けます。</span></li>
</ul>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>管理はすべて「Windowsからのリモート」で完結させる</b></li>
</ol>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">サーバー用にディスプレイやキーボードを常設するスペースは不要です。初期セットアップ時だけ画面をつなぎ、以降は机の下やサーバラックの隙間に本体とLANケーブル、電源だけを配置（ヘッドレス運用）。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">管理作業は自席のWindowsからSSH（PowerShell/ターミナル）で行います。GUI操作が必要な場合は、Ubuntu側にxrdpを導入しておくことで、Windows標準の「リモートデスクトップ接続」から普段どおりログイン可能です。</span></li>
</ul>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>アプリは必ず「Docker」上で動かす（ホストOSを汚さない）</b></li>
</ol>
<ul>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">データベースやWebサーバーなどをUbuntu本体に直接インストールすると、バージョン衝突やアンインストール時のゴミ問題で環境が壊れやすくなります。</span></li>
 	<li style="font-weight: 400;" aria-level="2"><span style="font-weight: 400;">すべてdocker-compose.ymlで定義して起動・停止するようにすれば、バックアップも移行もフォルダ単位で完結します。</span><span style="font-weight: 400;">

</span></li>
</ul>
<h2><b>4. 稟議を通すための3大効果</b></h2>
<span style="font-weight: 400;">社内で「古いPCをサーバーにします」とだけ伝えると、「壊れたらどうするの？」「電気代の無駄では？」「新品のNASやクラウドを買ったほうが早いのでは？」という懸念を持たれがちです。</span>

<span style="font-weight: 400;">経営陣や上司を納得させるためのポイントを3点に整理しました。</span>
<h3><b>稟議用トーク例</b></h3>
<img class=" wp-image-836 aligncenter" style="margin: 0px auto;" src="/wp-content/uploads/2026/10/旧型PC活用_vs_新規クラウド導入の比較-300x167.png" alt="" width="735" height="409" />

<span style="font-weight: 400;">「Windows 11非対応となったPCを廃棄せず、OSを無償の高セキュリティLinuxに刷新します。これにより、新規のサーバー機器購入費や月額数万円規模のSaaS利用料をかけることなく、社内のナレッジベース構築と生成AI活用基盤のPoC（概念実証）を</span><b>追加予算ゼロ</b><span style="font-weight: 400;">で立ち上げます。ハードウェア故障対策としても、設定ファイルを日次バックアップしているため、万一の際は別の予備機ですぐに復旧可能です。」</span>

&nbsp;
<h2><b>5. 古いPCは、情シスのための「最強の実験場」になる</b></h2>
<span style="font-weight: 400;">Windows 11への切り替え期は、情シスにとって「大量のPC選定とセットアップに追われる過密スケジュール」になりがちです。しかし、手元に残る大量の旧型PCは、見方を変えれば「会社公認で自由に使える、貴重なコンピュート資源」でもあります。</span>

<span style="font-weight: 400;">クラウドサービス全盛の時代だからこそ、手元で自由に動かせるオンプレミスのLinuxサーバーが1台あるだけで、</span>

<span style="font-weight: 400;">・新しいオープンソースツールの試運転</span>

<span style="font-weight: 400;">・現場の不満を解消する社内向け軽量アプリの開発</span>

<span style="font-weight: 400;">・会社に合わせた生成AI活用の実験</span>

<span style="font-weight: 400;">といった施策を、予算の制約を受けずに圧倒的なスピード感で回せるようになります。</span>

<span style="font-weight: 400;">押し入れや倉庫に眠らせて廃棄処分を待つ前に、まずは1台、手元のPCにUbuntuを入れて「社内専用サーバー」へ仕立て直してみてはいかがでしょうか。一人情シスの業務効率化と社内DXは、そんな足元の1台から始まる気がします。</span>

&nbsp;

<span style="font-weight: 400;">#Windows11,#Ubuntu,#Linux</span>

&nbsp;
