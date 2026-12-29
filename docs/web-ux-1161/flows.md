# ty-plus の利用の流れ

[全体ボード](screens/flows-all.webp)で各手順と対応する画面を確認できます。編集用のデータは [ty-plus.pen](ty-plus.pen) です。

## J-first：自分のプリセットを保存し、次の編集でも使う

[Home](screens/viewport/home.webp) で After Effects 上のパネルを確認します。初めて使う人は、紹介に添えた **Install the panel** から [OS 選択](screens/viewport/getTyPlus.webp) へ進みます。

インストールしてパネルを開いたら、After Effects で選んだ内容をプリセットとして保存します。ライブラリにまとめたプリセットをワークスペースに置き、対象レイヤーを選んで実行します。次の編集ではこの配置から再開できます。

すでにパネルを使っている人は、Home の **Explore tools** から [Tools](screens/viewport/tools.webp) へ直接進めます。設計例では単体スクリプトの Work Area from Selection と、パネル向けの Ease Curve Pack を並べています。[Plugins に絞り込んで 0 件](screens/viewport/toolsEmpty.webp)なら **Clear filters** で全種類に戻り、各カードの **View details** から詳細を確認します。

[J-first ボードを見る](screens/flows/jFirst.webp)

## J-share：パッケージを管理する、または公開リンクを共有する

既存パッケージを管理する場合は、[未認証の Home](screens/viewport/home.webp) のヘッダーから **Sign in** を選びます。[認証画面](screens/viewport/creator/dashboardSignIn.webp) で Google または GitHub を選ぶと、[Dashboard](screens/viewport/creator/dashboard.webp) に進みます。[認証済みの Home](screens/viewport/creator/homeSignedIn.webp) ではヘッダーの **Dashboard** から直接開けます。どちらの経路でも公開フォームは通りません。

新規公開は別の入口です。Home または Tools で **Publish a tool** を選び、必要なら認証して [Publish](screens/viewport/creator/publish.webp) へ進みます。Ease Curve Pack の ZIP と公開情報を入力し、受け手に表示される画像や説明を確かめて公開します。Dashboard で公開状態とリビジョンを確認し、**Copy link** で取得した URL を送ります。

受け手はサインインせずに[パッケージ詳細](screens/viewport/itemEasePack.webp)を開き、**Download package** から ZIP を取得できます。パネルがなければ、要件のそばにある **Install the panel** から導入します。準備ができたら ZIP を Preset Library に取り込み、ワークスペースに配置して実行します。[Work Area from Selection](screens/viewport/itemWorkArea.webp) の単体 `.jsx` は、パネルを導入しなくても実行できます。

[J-share ボードを見る](screens/flows/jShare.webp)

## J-recover：同じ操作を再試行して、作業に戻る

パネルが見つからない場合は、[Support](screens/viewport/support.webp) で **Panel won't open** を選びます。対象の After Effects にインストール済みか、拡張フォルダーが合っているか、After Effects を再起動したかを確認します。必要に応じて再インストールし、アプリを終了して起動し直します。

**Window → Extensions → ty-plus** を再度選び、パネルが開けば作業に戻れます。まだ開かなければ、OS、After Effects の版、試した操作と表示結果を添えて報告します。[Tools がカタログに接続できない場合](screens/viewport/toolsOffline.webp)は別の状態です。**Retry** で接続を試し直せます。既存のローカルプリセットやパネル内のツールは引き続き使えます。

[J-recover ボードを見る](screens/flows/jRecover.webp)
