# ty-plus の利用の流れ

[全体ボード](screens/flows-all.webp)で、パネルの導入、パッケージの共有、失敗からの復旧を確認できます。[Pencil](ty-plus.pen) の各画面は設計見本です。公開済みの CEP で使える操作と、native AE Dock の提案を分けています。Home 下部の旧版の実写は、パネルの位置を示す参考です。

## J-first：Opening に使ったプリセットを Credits でも使う

[Home](screens/viewport/home.webp) から [Install the panel](screens/viewport/getTyPlus.webp) に進むと、公式 CEP 拡張を OS 別に取得できます。以降の Dock 画面は native 版の設計案で、この ZXP には含まれません。設計案では手持ちの `Title Rise.ffx` をローカルライブラリーに登録し、Titles に整理します。この段階では元のファイルの移動も実行も行いません。

Opening の作業面にタイルを置き、After Effects で Opening のタイトルレイヤーを選んでからタイルを押します。適用後も同じ作業面に留まり、結果はコンポジションで確認します。次のコンポジションでは Credits のタイトルレイヤーを選び、同じファイルを使います。ボードでは両方のタイトルの適用前後をイラストで示します。

公式の [Work Area from Selection](screens/viewport/itemWorkArea.webp) は別経路です。[Tools](screens/viewport/tools.webp) または直接リンクから `fit-selection.jsx` を取得し、After Effects で対象レイヤーを選びます。**File → Scripts → Run Script File** でファイルを開くと、最初の In 点から最後の Out 点に作業範囲が揃います。このスクリプトの実行にパネルは要りません。

[J-first の画面を見る](screens/flows/jFirst.webp)

## J-share：受け手が見るページを確かめてから共有する

公開する人は [Publish](screens/viewport/creator/publish.webp) で Ease Curve Pack の情報と ZIP を入力します。**Preview public page** で[公開詳細と同じ画面](screens/viewport/review/preview.webp)を確認し、必要なら編集に戻ります。公開が完了したら **Copy link** を押し、[共有リンク](screens/viewport/review/copied.webp)を送ります。既存のパッケージを管理するだけなら、Home の **Sign in** または **Dashboard** から管理画面に進めます。

受け手は[パッケージ詳細](screens/viewport/itemEasePack.webp)で `ease-curve-pack-0.1.0.zip` を匿名で取得できます。**CEP で使う場合**は、パネルの **Preset Library** からオンラインカタログを開き、同じ名前を検索して **Install** を選びます。パネルがなければ、先に公式 CEP ZXP を導入します。Web の ZIP を取得しただけではインストールされません。Ease Curve Pack は掲載例で、実際に取得できる配布物ではありません。

**native Dock の提案**では、Web の ZIP を手動で取り込み、カーブを Opening に置きます。隣り合う二つのキーに対してプレビューし、適用すると補間だけが変わる想定です。これは現在の CEP に備わる ZIP インストール経路ではありません。

[J-share の画面を見る](screens/flows/jShare.webp)

## J-recover：検索条件を保ったまま再試行する

[Tools が接続できない状態](screens/viewport/states/toolsOffline.webp)でも、入力した `ease` は残します。**Retry** で[同じ検索結果](screens/viewport/utility/restored.webp)に戻り、Ease Curve Pack の詳細からダウンロードを続けます。その間もローカルのプリセットは使えます。

まだ取得できない場合は、[報告の下書き](screens/viewport/utility/support-next.webp)で期待した結果と実際の結果を確認します。この設計では下書きから GitHub に移り、自分で送信します。[公開のためのサインインが中断された場合](screens/viewport/review/signin-failed.webp)は再認証して Publish に戻ります。公開ツールの閲覧や取得は、サインインの成否にかかわらず可能です。

CEP パネルが表示されない場合は、[Support](screens/viewport/support.webp) で拡張の配置場所を確かめ、After Effects を終了して起動し直します。**Window → Extensions → ty-plus** から同じ作業面を開きます。それでも表示されなければ、OS と After Effects の版、試した手順を報告します。

Work Area from Selection の対象が違う場合は、意図したレイヤーを選び直して同じ `.jsx` を実行します。変更後の作業範囲が最初の In 点から最後の Out 点までになったことを確かめます。

[J-recover の画面を見る](screens/flows/jRecover.webp)

## native Dock：取得・登録と実行には別々の承認が必要

[Packages ボード](screens/flows/packages.webp)では、ダウンロード、インストール、削除をそれぞれ確定します。保存済みの版を確認できないときは削除や実行に進まず、同じ版を探して検証し直すか、旧版を保持したまま新版を入れます。ライブラリーにコピーしたファイルはインストール済みの版を削除しても残ります。スクリプトを実行するときは、取得時の承認を流用せず、内容と After Effects の対象を改めて確認します。
