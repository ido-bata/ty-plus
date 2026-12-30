# 同じ作業をどこで終えられるか

[原寸の比較](../observed/README.md) ｜ [画面の索引](README.md) ｜ [通知と復帰](../observed/routing.md)

## Web：投稿管理と公開ツールを分ける

投稿者は [Packages](../screens/viewport/creator/dashboard.webp) で、作品名・状態・現在の版・更新日を列で比べます。一覧からは個別管理を開くか、公開中の作品のリンクをコピーできます。新しい版の追加、下書きの編集、掲載停止は対象の作品を開いてから行います。

| BOOTH で参照した場面 | 確認したこと | ty-plus で取り入れたこと |
| --- | --- | --- |
| [公式の出品ガイド](https://booth.fanbox.cc/posts/4198867) | アカウントメニューから商品管理を開く。状態で絞り込み、右端の「商品登録」から販売方法を選んで公開する。 | [管理一覧](../screens/viewport/creator/dashboard.webp)の右端に新規投稿を置く。[投稿](../screens/pages/publish.webp)では ZIP と GitHub Release を先に選ぶ。 |
| [出品者による売上管理の解説](https://note.com/firm_rue7725/n/nc9fe1e78229e) | 売上管理、注文一覧、商品管理が横並びで分かれる。売上管理で期間やアイテム別を切り替え、総売上と受取額を区別する。 | 管理ナビと領域の分け方を参照した。売上、受取額、注文、ダウンロード数は追加しない。 |
| [拡張機能を適用する前の下書き例](https://github.com/SKYMY-Workshop/Booth-Manage-View-Enhancer/blob/main/docs/before.jpg) | 正方形の画像、名前と状態、URL の下にバリエーションが並び、作品ごとの操作が右下にある。 | 一覧では正方形の画像と状態を手掛かりに作品を探す。版の履歴や配布元は個別管理に置く。 |
| [ファイル差し替えのヘルプ](https://booth.pixiv.help/hc/ja/articles/115003627093) | 既存商品の配布ファイルを変更できる。 | 同じ作品から変更を始める。公開済みの版を差し替えず、ZIP または GitHub Release から新しい版を追加する。 |
| [After Effects の検索](https://booth.pm/ja/search/AfterEffects) | デスクトップでは左に条件、右に約 192 px 幅の作品画像が 5 列。 | [検索結果](../screens/pages/browse/dense-results.webp)は左に条件、右に正方形の作品画像と作者・種類・版を並べる。[390 px の例](../screens/pages/mobile/catalog-grid.webp)は 2 列で、1 件しかなければ 1 件だけ出す。 |
| [作品詳細](https://booth.pm/ja/items/4112016) | 左に作品画像、右に作者・作品名とバリエーションごとの取得操作がある。 | [詳細](../screens/viewport/itemEasePack.webp)では左で見た目を確認し、右で動作条件と取得先を判断する。購入やギフトは扱わない。 |

BOOTH の `manage.booth.pm/items` はサインインへ転送され、認証後の画面は操作していません。上の管理画面の根拠は公式ガイドと公開画像です。BOOTH の素材は設計に使っていません。[ty-plus の実装と設計](../screens/comparison/dashboard.webp)は、同じ試験用の 2 件を 1440 × 900 px で比較できます。5 件の管理一覧は状態の違いを見せる設計用データです。

### 公開アドレスと版の設計

提案する公開アドレスは `https://ty-plus.cc/@kana-mori/ad270f4a-14e4-402c-b336-5318f4cf8d94` のように、作者のハンドルと作品に割り当てた固定 UUID で構成します。名前やハンドルが変わっても UUID で同じ作品を引き当てます。旧ハンドルはその作者に属していたこと、旧スラッグはその作品を一意に特定できることを検証してから転送します。下書き・公開停止済みの作品は転送や公開メタデータの対象にしません。

公開ページからパネルに渡すのは作品の不透明な UUID と確定した版です。CEP は信頼するカタログから公開状態と互換性を照合し、利用者が作品・作者・版・導入先を確認するまで取得しません。外部ファイルのパスは受け取りません。要求が切れたり対象の版が提供停止になったりしても、別の版を代わりに入れません。公開中の現在版を提供停止する前には、別の版を公開する必要があります。掲載全体の公開停止は別操作です。

現行の実装は `/catalog/$contentId` です。版ごとの提供停止 API と、Web から CEP に渡す導線は確認できていません。設計図は導入済みの機能や検証済みの通信仕様を示すものではありません。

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
