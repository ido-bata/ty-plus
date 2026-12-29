# 同じ作業をどこで終えられるか

[原寸の比較](../observed/README.md) ｜ [画面の索引](README.md) ｜ [通知と復帰](../observed/routing.md)

## Web：目的の違う人を同じ説明に通さない

Web は 1440 × 900、英語、倍率 1 のブラウザー画像で比較しました。座標は左上が原点です。以下の実測はスクリーンショットの画素位置で、CSS の定義値ではありません。外部サイトの画像や意匠は設計素材に転用していません。

| 見た場面 | 画面から分かること | ty-plus での判断 |
| --- | --- | --- |
| [T3 Code](https://t3.codes/) の先頭、製品の紹介、下部の取得欄 | 冒頭は左に短い価値説明と高さ 48 px の入手ボタン（上端 y=483）、右に大きな製品像。ページ下部にも入手先がある。ナビの Download から[専用ページ](https://t3.codes/download)に移り、見出しの表示まで確認した。 | [公開中の Home](../observed/web/home.webp) はナビと本文で Download が重複し、実演はカーブを選ぶ例。[提案](../screens/viewport/home.webp)はファイルを別カットで使う変化と入手先を一緒に出す。評価、他社のロゴ、傾けた端末を見せる構成は採らない。 |
| [crates.io の serde 検索](https://crates.io/search?q=serde) | 横約 920 px の中央列。最初の結果は y=228 付近から高さ約 166 px。名前と版、短い説明、補助情報の順序が次の行でも変わらない。 | [release の一覧](../observed/release/catalog.webp)は検索欄が x=184–1255、結果の先頭は y=584。[提案](../screens/viewport/tools.webp)は条件と結果を並べ、名称から詳細へ進む。[多数の作例](../screens/pages/browse/dense-results.webp)では同じ操作名を繰り返さず効果を比較する。人気指標は使わない。 |
| [serde の詳細](https://crates.io/crates/serde)と Versions タブ | 本文を待っている間も右列にメタデータとインストール先が出る。タブを選ぶと作品名を残して版別の一覧に替わる。 | [実装](../observed/routes/workarea-full.webp)は説明、情報、取得が縦に連なる。[提案](../screens/viewport/itemWorkArea.webp)は取得先に版と条件、本文に適用範囲を置く。コマンド入力や公開 API が提供しない履歴は足さない。 |
| [npm 検索](https://www.npmjs.com/search?q=zod)・[zod](https://www.npmjs.com/package/zod) | 検索、詳細、Versions は HTTP 403。 | 未観測。実画面の寸法や遷移の根拠にしていない。 |

[管理画面の実装](../observed/account/dashboard-full.webp)では、サインイン後も認証の説明が残り、一覧が x=184–565 の約 382 px に収まっています。2 件の下までスクロールすると新規投稿が続きます。[管理の提案](../screens/viewport/creator/dashboard.webp)では、選択した作品にだけ版の変更と撤回を示します。新規投稿は別の入口です。比較元はローカルの試験アカウントで、外部サイトの非公開画面ではありません。

## AE：上端を作業対象に返す

[配布 CEP のリスト](../observed/library/list.webp)のウィンドウは (24, 24) から 720 × 480、左の条件欄は 224 px、行間隔は 65 px。名前、ID、種類と取得ボタンが同じ行にあります。[表示切替後](../observed/library/gallery-action.webp)も条件と件数が残ります。検索対象を種類だけに減らすと、同じ分類内の絞り込みや複数タグによる探索ができません。[設計側](../screens/cep/online.webp)でもテキスト中心の一覧と画像中心の比較を分け、同じ操作対象に戻せるようにします。

[Native の 360 × 480](../observed/native/board/default.webp)では、最初のタイルが y=220 にあります。[高さ 320](../observed/native/light/board/default.webp)では、検索と未選択の適用ボタンを常に出すと、下の素材を選ぶ前にスクロールが必要です。[通常面](../screens/dock/workspace.webp)では選択対象に応じて操作を出し、[配置編集](../screens/dock/layout.webp)では同じ座標のまま移動と拡縮に切り替えます。大きいボタンを小さくして同じ順序で積み直す案は採りません。

| 参照した状態 | 採るもの | 採らないもの |
| --- | --- | --- |
| [AE の Effect Controls](https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/effects-and-animation-presets/effects-animation-presets-overview.html) の展開行・値・ラベル、[パネルメニュー](https://helpx.adobe.com/after-effects/using/workspaces-panels-viewers.html) | 名前の左で開閉し、数値を列でそろえる。常用しない表示設定は面のメニューに置く。 | 効果ごとの色をフォーカスに流用しない。適用と取消をメニューの中へ移さない。 |
| [AE の Project と検索](https://helpx.adobe.com/after-effects/desktop/get-started/get-familiar-with-the-interface/general-user-interface-items.html) | 図では検索欄と表が隣接し、列の表示設定はパネルメニュー内にある。Effects & Presets の検索で親カテゴリが残ることは操作説明で確認。 | 設定を常設ツールバーに並べない。CEP では文字検索とカテゴリの指定を分け、AE 独自の検索構文を必須にしない。 |
| [Premiere Project](https://helpx.adobe.com/uk/premiere/desktop/get-started/customize-the-project-panel/customization-options-for-the-project-panel.html) の List・Icon・Freeform | 検索と件数は結果と別の帯に置く。名前で探すときは列、見た目で探すときはサムネイル。画像倍率は表示切替の近く。 | 自由な重なりは取り入れない。画像がなくても名称、種類、操作は残す。表示切替で選択を維持するのは ty-plus の提案。 |
| [Illustrator の Properties](https://helpx.adobe.com/illustrator/desktop/get-started/learn-the-basics/properties-panel-overview.html) と [Align](https://helpx.adobe.com/illustrator/using/moving-aligning-distributing-objects.html) | 選択中の対象に対応する軸と整列ボタンをまとめる。分布の間隔と基準は関連する欄で開く。 | 位置、アンカー、時間を同じ図記号だけで兼用しない。全機能を縦に展開しない。 |

Adobe はブラウザーで本文を開けなかったため、公式記事の図版をローカルで確認しました。AE の [Layers](https://helpx.adobe.com/after-effects/desktop/work-with-layers/manage-layers/layers.html) で取得できた図はラスタライズの比較で、Timeline の根拠には使えません。[既存の AE 画面](../../user-guide/main-screen/screenshots/set-b/main11PresetTileRightClick.webp)には Timeline、Project タブ、選択レイヤー、コンテキストメニューが写っています。Effects & Presets の検索操作、Illustrator の選択変更前後と追加オプションの実操作、実機と同じ倍率での字級・行高は未観測です。公式図版の画素を論理 px に換算していません。
