---
postId: "872"
title: "AIは「使い分け」から「つなぐ」時代へ Gemini × Muse 連携利用の実録"
description: "私のAI環境は、ずっと「分断」されていた 生成AIを日常業務に使っている方なら、心当たりがあるはずです。ツールは増えたのに、仕事はつながっていない。私の環境もそうでした。普段の主力は Google Gemini と Antigravity です。新しいビジネス…"
pubDate: 2026-11-09
category: "tech-infra"
heroImage: "/wp-content/uploads/2026/11/01dfa68d-bacf-484e-b961-506c858a0323.webp"
draft: false
---

<h2><b>私のAI環境は、ずっと「分断」されていた</b></h2>
<span style="font-weight: 400;">生成AIを日常業務に使っている方なら、心当たりがあるはずです。ツールは増えたのに、仕事はつながっていない。私の環境もそうでした。普段の主力は Google Gemini と Antigravity です。新しいビジネスのシミュレーション、試作、検証は、ほぼこの組み合わせで回しています。高齢者向け対話エージェントの開発も、収益シミュレーターも、社内ITナレッジのチャットアプリも、原型は Gemini 側で作ってきました。成果物は GitHub に蓄積され、その多くはプライベートリポジトリとして眠っています。</span>

<span style="font-weight: 400;">一方で、2026年秋から Meta のパーソナルAIエージェント「Muse」も使い始めました。こちらは性格がまったく違います。会話の相手というより、私の経緯や決めたことを覚え続け、定期的な仕事を代行し、成果物を文書として仕上げてくれる「継続する相棒」型です。</span>

<span style="font-weight: 400;">問題は、この2つの陣営が</span><b>まったくつながっていなかった</b><span style="font-weight: 400;">ことです。Gemini 側で練った構想は、Muse 側には伝わらない。Muse が覚えた私の前提は、Gemini 側ではゼロから説明し直し。AI同士が分断されているせいで、結局、人間である私が「伝書鳩」としてコピー＆ペーストを繰り返していました。そこで今回、実際に手を動かして両者を連携させる環境を構築してみました。本記事は、その実録です。机上の連携論ではなく、今日一日で実際に起きたことを、そのまま数字つきで報告します。</span><span style="font-weight: 400;">

</span>
<h2><b>直接連携は「ない」。でも、それが本質ではなかった</b></h2>
<span style="font-weight: 400;">最初に正直に書きます。Muse と Gemini／Antigravity を直接つなぐコネクタは存在しません。 Muse が Gemini の会話やプロジェクトを自動で読みに行くことはできません。ここで諦める人が多いと思います。しかし現場の人間から言わせれば、システム連携とは本来そういうものです。異なるシステム同士が標準でつながっていないのは、企業ITでは40年以上ずっと当たり前でした。大事なのは「つながっていない」で止まることではなく、</span><b>どこを共通の置き場所にして、どの書式で渡し、誰が何を担当するかという設計</b><span style="font-weight: 400;">です。</span>

<span style="font-weight: 400;">今回私が取ったのは、次の3層構造でした。</span>
<ol>
 	<li style="font-weight: 400;" aria-level="1"><b>共通の置き場所を Google Drive にする</b><span style="font-weight: 400;"> Gemini も Antigravity も Google 側の道具なので、成果物は Drive と相性がよい。Muse 側にも Drive のコネクタがある。つまり Drive が両陣営の「中継基地」になる。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>受け渡しの書式を固定する</b><span style="font-weight: 400;"> 私は若い頃、現場で「提案書はA3横1枚に凝縮する」流儀を叩き込まれました。それを応用し、ビジネスごとに「名前／誰の困りごと・誰が使うか／誰が払うか／今の段階／次に決めること1つ」の5行で渡す書式を決めた。この5行があれば、どのAIが読んでも文脈を取り違えにくい。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>役割分担を決める</b><span style="font-weight: 400;"> Gemini＋Antigravity は「シミュレーションと試作」。膨らませる、試す、壊すのが仕事。Muse は「記憶・ゴール管理・最終文書・定例作業」。決まったことを覚え、文書に仕上げ、毎週の定型を回すのが仕事。</span></li>
</ol>
<span style="font-weight: 400;">実際に私が Google Drive 上の共通ドキュメントに書き出している「5行の定義書」は、次のようなイメージです。</span>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><b>プロジェクト名：</b><span style="font-weight: 400;"> 高齢者向け対話エージェント（パイロット版）</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>誰の困りごと／誰が使うか：</b><span style="font-weight: 400;"> 離れて暮らす親の孤立を防ぎたい家族の不安／高齢者本人が日常の話し相手として使う</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>誰が払うか：</b><span style="font-weight: 400;"> 離れて暮らす家族（月額サブスクリプション想定）</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>今の段階：</b><span style="font-weight: 400;"> Antigravity で対話プロトタイプ検証完了、家族向け同意書・週次レポートの仕様策定フェーズ</span></li>
 	<li style="font-weight: 400;" aria-level="1"><b>次に決めること1つ：</b><span style="font-weight: 400;"> パイロット参加家族3組へのテスト導入案内と安全確認の運用フロー確定</span></li>
</ul>
<span style="font-weight: 400;">長々としたチャット履歴を丸ごと別のAIに読ませようとすると、トークンを浪費するだけでなく、途中で議論が迷走した枝葉の情報まで拾ってしまい、かえって出力のピントがボケてしまいます。人間側で一度「今、何が確定していて、次に何をすべきか」をこの5行に棚卸しして Drive に置く。このひと手間を挟むだけで、Gemini で広げた風呂敷を Muse が一瞬で正確に引き継ぎ、ブレのない事業文書へと落とし込んでくれるようになります。</span><span style="font-weight: 400;">

</span>
<h2><b>Drive接続のついでに、全7,822件を棚卸しして433件を片付けた</b></h2>
<span style="font-weight: 400;">連携の第一歩として、Muse に Google Drive を接続しました。接続自体は数分です。そこで Muse に「Driveを整理してほしい」と頼んだところ、返ってきた結果が想像以上でした。Muse は Drive 全体、</span><b>7,822件</b><span style="font-weight: 400;">のファイルを走査し、他人が所有するファイルと共有中のファイルを除外したうえで、整理候補を提示してきました。</span>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><span style="font-weight: 400;">中身が完全に同一の</span><b>重複コピー：336件</b><span style="font-weight: 400;">（約587MB分）</span></li>
 	<li style="font-weight: 400;" aria-level="1"><span style="font-weight: 400;">「無題のドキュメント」などの</span><b>無題ファイル：47件</b></li>
 	<li style="font-weight: 400;" aria-level="1"><span style="font-weight: 400;">中身のない</span><b>空フォルダ：50件</b></li>
</ul>
<span style="font-weight: 400;">合計 </span><b>433件</b><span style="font-weight: 400;">。しかも候補の提示で終わらず、「無題の動画には80MB、197MB級の大きなファイルが含まれており、無題＝不要とは限らない」「空フォルダにはアプリのプリセット用フォルダも混ざっている」という注意点まで添えてきました。これは地味に重要です。</span><b>黙って消すAIではなく、判断材料を出してから人間に選ばせるAI</b><span style="font-weight: 400;">だから、実務に使えるのです。</span>

<span style="font-weight: 400;">私は「ゴミ箱へ移動」を選択しました。433件すべてがゴミ箱へ移動され、</span><b>失敗は0件</b><span style="font-weight: 400;">でした。完全削除ではなくゴミ箱行きなので、30日以内なら復元できます。何年も手つかずだったデジタル資産の棚卸しが、会話の流れの中で数分で終わりました。これが「エージェント型AI」の実力です。チャットで助言をもらうのではなく、</span><b>実際のファイルを、実際に動かす</b><span style="font-weight: 400;">。この差は使ってみると想像以上に大きい。</span>

<span style="font-weight: 400;">そして何より、この整理によって Drive は「散らかった倉庫」から「Gemini と Muse の共通置き場」として使える状態になりました。連携の土台は、まず足元を片付けることから始まる。これは物理の現場も、ITの現場も同じです。</span><span style="font-weight: 400;">

</span>
<h2><b>カレンダーをつないだら、日曜の夕方に「来週」が届くようになった</b></h2>
<span style="font-weight: 400;">次に Google カレンダーも接続し、「日曜日に、今週の予定を通知してほしい」と頼みました。設定は一度だけです。毎週日曜の18時ごろに、Google カレンダーから翌週（月曜〜日曜）の予定を読み取り、一覧で通知する定例ジョブが組まれました。</span>

<span style="font-weight: 400;">初回は設定当日の18時10分に届きました。月曜＝予定なし、火曜＝月次の引き落とし・振込確認、金曜＝社外研修・出張（終日）、土曜＝定期検診の予約、といった具体的な一覧です。</span>

<span style="font-weight: 400;">これは単なるリマインダーではありません。</span><b>カレンダーは Google 側の資産なのに、それを読みに行き、整形して、決まった曜日に届けるのは Muse 側の仕事</b><span style="font-weight: 400;">です。つまりカレンダーデータは Google に、定例運用は Muse に、そしてその土台として予定情報が一箇所に集約されている。「どのAIが一番賢いか」ではなく「どのAIに何を持たせるか」という設計が、そのまま生活の改善になっています。</span><span style="font-weight: 400;">

</span>
<h2><b>構想は Gemini で、事業文書は Muse で</b></h2>
<span style="font-weight: 400;">もう一つ、現在進行形の事例を紹介します。私が開発中の高齢者向け対話エージェントでは、利用者（高齢者本人）と支払い手（離れて暮らす家族）を分けて考える必要がありました。構想のシミュレーションは Gemini＋Antigravity 側で回し、一方の Muse 側では、その結論を受けて家族向けパイロットの設計書を v1.2 まで文書化しました。週次レポートのサンプル、利用開始前の同意と安全の確認シート、参加家族への募集文の下書きまで揃っています（送付は私の承認後、という線引きも徹底されています）。</span>

<span style="font-weight: 400;">ここでも効いているのは3層構造です。試作は Google 側、文書化と継続管理は Muse 側、受け渡しは書式を決めて行う。おかげで「あの構想、どこまで決まったんだっけ」という状態がなくなりました。AIに覚えさせるのではなく、決まったことを置く場所と書式を決める。 それだけで、個人のAI活用は「便利なチャット」から「事業の基盤」に変わります。</span>
<h2><b>できないことも、はっきりしておく</b></h2>
<span style="font-weight: 400;">実録なので、限界も正直に書きます。</span>
<ul>
 	<li style="font-weight: 400;" aria-level="1"><span style="font-weight: 400;">Muse と Gemini の</span><b>直接連携は今もありません</b><span style="font-weight: 400;">。あくまで Drive と書式を介した連携です。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><span style="font-weight: 400;">GitHub のプライベートリポジトリは、Muse からはそのまま読めません。現状の現実解は、対象リポジトリを ZIP でダウンロードして渡す方法です。恒常的な共同開発の段階になれば、アクセス権の設計が次の課題になります。</span></li>
 	<li style="font-weight: 400;" aria-level="1"><span style="font-weight: 400;">連携は「つなげば終わり」ではありません。共通フォルダの構成や、最新版を1つに保つ運用ルールなど、育てていく部分が残っています。</span></li>
</ul>
<span style="font-weight: 400;">ただ、これらは「AIの性能」の問題ではなく、従来のシステム連携とまったく同じ「設計と運用」の問題です。思えば、かつてメインフレームとオープン系システムをつないだ時も、異なるベンダーの業務パッケージ同士を連携させた時も、最初は「データの置き場所（共有フォルダや中継DB）を決める」「CSVや固定長のインターフェース仕様を決める」「どちらがマスターデータを持つか役割分担を決める」という泥臭い取り決めからスタートしていました。相手が最新の生成AIや自律エージェントに変わっても、複数の仕組みを組み合わせて破綻なく業務を回すための急所は何一つ変わっていません。現場を知る人間にとっては、むしろ扱い慣れた領域であり、これまでの知見がそのまま活きる場面でもあります。</span><span style="font-weight: 400;">

</span>
<h2><b>勝負は「単体の賢さ」から「つなぎ方」へ移った</b></h2>
<span style="font-weight: 400;">今回の実践で得た結論は、シンプルです。</span>

<span style="font-weight: 400;">これからのAI活用の生産性は、どのAIを選ぶかではなく、AI同士をどうつなぐかで決まる。</span>

<span style="font-weight: 400;">具体的には、(1) 共通の置き場所を1つ決める、(2) 受け渡しの書式を固定する、(3) 役割分担を明文化する。この3つだけで、Gemini の試作力と Muse の継続力が、別々の道具から1つの作業環境に変わりました。7,822件の棚卸しも、日曜夕方の予定通知も、その副産物です。</span>

<span style="font-weight: 400;">AIエージェントの時代とは、賢いAIが1つ現れる時代ではなく、</span><b>複数のAIを自分の仕事の流れに組み込む設計力が問われる時代</b><span style="font-weight: 400;">なのだと思います。</span>
