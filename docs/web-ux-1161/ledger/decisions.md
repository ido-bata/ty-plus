# 同じ作業をどこで終えられるか

[原寸の比較](../observed/README.md) ｜ [画面の索引](README.md) ｜ [通知と復帰](../observed/routing.md)

## Web：投稿管理と公開ツールを分ける

投稿者は [Packages](../screens/viewport/creator/dashboard.webp) で、作品ごとに版と次の操作を確認します。横並びの管理ナビゲーションの下に、状態切替、検索、更新、新規投稿を置きます。作品の情報と操作は同じカードに置き、別の詳細欄を開かなくても対象が分かるようにします。公開 URL は公開中だけ表示します。下書きは編集を続けられますが、公開停止後は再公開できません。削除が終わっていない保管ファイルの再試行は別の状態です。

| BOOTH で参照した場面 | 確認したこと | ty-plus で取り入れたこと |
| --- | --- | --- |
| [公式の出品ガイド](https://booth.fanbox.cc/posts/4198867) | アカウントメニューから商品管理を開く。状態で絞り込み、右端の「商品登録」から販売方法を選んで公開する。 | [管理一覧](../screens/viewport/creator/dashboard.webp)の右端に新規投稿を置く。[投稿](../screens/pages/publish.webp)では ZIP と GitHub Release を先に選ぶ。 |
| [出品者による売上管理の解説](https://note.com/firm_rue7725/n/nc9fe1e78229e) | 売上管理、注文一覧、商品管理が横並びで分かれる。売上管理で期間やアイテム別を切り替え、総売上と受取額を区別する。 | 管理ナビと領域の分け方を参照した。売上、受取額、注文、ダウンロード数は追加しない。 |
| [拡張機能を適用する前の下書き例](https://github.com/SKYMY-Workshop/Booth-Manage-View-Enhancer/blob/main/docs/before.jpg) | 正方形の画像、名前と状態、URL の下にバリエーションが並び、作品ごとの操作が右下にある。 | 正方形の画像と識別情報の下に、種類・配布元・版・更新日をそろえる。価格、在庫、いいねは持ち込まない。 |
| [ファイル差し替えのヘルプ](https://booth.pixiv.help/hc/ja/articles/115003627093) | 既存商品の配布ファイルを変更できる。 | 既存作品から変更を始める。ty-plus では同じ URL のまま版を上げ、ZIP 更新と GitHub Release の同期を配布元に応じて分ける。 |
| [After Effects の検索](https://booth.pm/ja/search/AfterEffects) | デスクトップでは左に条件、右に約 192 px 幅の作品画像が 5 列。 | [検索結果](../screens/pages/browse/dense-results.webp)は左に条件、右に正方形の作品画像と作者・種類・版を並べる。[390 px の例](../screens/pages/mobile/catalog-grid.webp)は 2 列で、1 件しかなければ 1 件だけ出す。 |
| [作品詳細](https://booth.pm/ja/items/4112016) | 左に作品画像、右に作者・作品名とバリエーションごとの取得操作がある。 | [詳細](../screens/viewport/itemEasePack.webp)では左で見た目を確認し、右で動作条件と取得先を判断する。購入やギフトは扱わない。 |

BOOTH の `manage.booth.pm/items` はサインインへ転送され、認証後の画面は操作していません。上の管理画面の根拠は公式ガイドと公開画像です。BOOTH の素材は設計に使っていません。[ty-plus の実装と設計](../screens/comparison/dashboard.webp)は、同じ試験用の 2 件を 1440 × 900 px で比較できます。5 件の管理一覧は状態の違いを見せる設計用データです。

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
