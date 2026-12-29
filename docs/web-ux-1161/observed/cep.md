# 配布 CEP のダイアログと作業面

[比較の条件](README.md) ｜ [Web](web.md) ｜ [CEP](cep.md) ｜ [Native](native.md) ｜ [通知と復帰](routing.md)

[配布版の実装と Pen の再現を原寸で比較する](baseline.md)

以下は**変更案**との対応です。実装は英語、1440 × 900 の Storybook キャンバスに倍率 1 で描画しました。ウィンドウ外の余白は作業領域ではありません。部品だけを示す場合、隣の列は組み込み先の設計例です。

| 親画面・Story | 観測 | 対応する設計 | 操作と戻り先 |
| --- | --- | --- | --- |
| `catalog-dialog--default` | [gallery](../observed/library/gallery.webp) | [`Xc2P6`](../screens/states/library.webp) | 維持：見た目から選び、行の取得操作へ。 |
| `catalog-dialog--list-view` | [list](../observed/library/list.webp) | [`K2xyG`](../screens/states/library.webp) | 維持：名前・分類・ID で比較。取得後も一覧に残る。 |
| `catalog-dialog--cards-view` | [cards](../observed/library/cards.webp) | [`j4hEk`](../screens/states/library.webp) | 維持：説明を読んでから選ぶ。 |
| `catalog-dialog--gallery-zoomed-in` | [zoom](../observed/library/zoom.webp) | [`S3Pxn`](../screens/states/library.webp) | 維持：画像の大きさを変えても選択は同じ。 |
| `catalog-dialog--with-query` | [query](../observed/library/query.webp) | [`k8OWsI`](../screens/cep/online.webp) | 維持：12 件のうち Glow 2 件。検索語を消して戻る。 |
| `catalog-dialog--no-matches` | [noresults](../observed/library/noresults.webp) | [`fcXTa`](../screens/cep/online.webp) | 維持：条件の解除で復帰。 |
| `catalog-dialog--no-catalog` | [offline](../observed/library/offline.webp) | [`U0LdS`](../screens/cep/online.webp) | 移動：未取得の領域から再試行。 |
| `catalog-dialog--package-rows` | [packages](../observed/library/packages.webp) | [`bORJg`](../screens/states/library.webp) | 維持：パッケージの中身を確認して導入。 |
| `catalog-dialog--default` | [gallery-action](../observed/library/gallery-action.webp) | [`Xc2P6`](../screens/states/library.webp) | 維持：Gallery から List に切り替え。同一条件を保つ。 |
| `workspace-surface-grid--mixed-tiles` | [workspace](../observed/cep/workspace.webp) | [`nQKYP`](../screens/cep/grid.webp) | 維持：配置面に素材とウィジェットが混在。 |
| `workspace-surface-grid--selected-tiles` | [selected](../observed/cep/selected.webp) | [`TZ2F9`](../screens/cep/grid.webp) | 維持：選択と実行を分ける。 |
| `setting-settingsdialog--display-language` | [settings](../observed/cep/settings.webp) | [`PcMxN`](../screens/dialogs/preferences.webp) | 維持：言語を選んで保存。 |
| `setting-settingsdialog--display-appearance` | [appearance](../observed/cep/appearance.webp) | [`d2yTkl`](../screens/dialogs/preferences.webp) | 維持：テーマを試し、破棄で戻す。 |
| `preset-dialog-presetslist--default` | [presets](../observed/cep/presets.webp) | [`j4eg6M`](../screens/dialogs/browser.webp) | 統合：配置と登録元を分ける。 |
| `preset-dialog-presetslist--list-group-expand` | [groups](../observed/cep/groups.webp) | [`j4eg6M`](../screens/dialogs/browser.webp) | 維持：展開したグループで子を確認。 |
| `workspace-dialog-background--with-layers` | [background](../observed/cep/background.webp) | [`wxV29`](../screens/dialogs/background.webp) | 維持：対象面のレイヤーを編集。 |
| `preset-dialog-addpath--default` | [picker](../observed/cep/picker.webp) | [`D25BX4`](../screens/dialogs/picker.webp) | 維持：ファイルを登録し一覧へ戻る。 |
| `management-panel-controltoolbar--expanded` | [toolbar](../observed/cep/toolbar.webp) | [`nQKYP`](../screens/cep/grid.webp) | 維持：ツールを畳んでも配置を維持。 |
| `dialog-shell-layout--with-footer` | [shell](../observed/cep/shell.webp) | [`URIkH`](../screens/cep/shell.webp) | 維持：本文だけをスクロール。 |
| `widgetcore-easing--default` | [easing](../observed/widgets/easing.webp) | [`ahICw`](../screens/cep/curves.webp) | 維持：曲線を編集し選択キーに適用。 |
| `widgetcore-align--default` | [align](../observed/widgets/align.webp) | [`Gh1MK`](../screens/cep/geometry.webp) | 維持：整列と分布を別操作に。 |
| `widgetcore-loop--default` | [loop](../observed/widgets/loop.webp) | [`mjtfZ`](../screens/cep/curves.webp) | 維持：周期を変えて適用。 |
| `widgetutility-directorybrowser--with-presets` | [directory](../observed/widgets/directory.webp) | [`aA8ve`](../screens/cep/directory.webp) | 維持：ローカル参照。撮影結果は空。 |
| `widgetutility-directorybrowser--filters-expanded` | [directory-filters](../observed/widgets/directory-filters.webp) | [`FC2jd`](../screens/cep/directory.webp) | 維持：条件を開閉。ファイルは未表示。 |
| `widgetutility-fontviewer--default` | [fonts](../observed/widgets/fonts.webp) | [`gpEYr`](../screens/cep/fonts.webp) | 維持：読込前にローカルフォントを列挙しない。 |
| `notification-container--with-items` | [notices](../observed/notices/stack.webp) | [`P6PCq`](../screens/cep/online.webp) | 移動：作業面に重ね、同じ原因は集約。 |
| `notification-center--with-items` | [inbox](../observed/notices/inbox.webp) | [`aR5PS`](../screens/cep/online.webp) | 維持：配信済みのお知らせを開く。 |
| `notification-center--detail-view` | [detail](../observed/notices/detail.webp) | [`k2GkK`](../screens/states/library.webp) | 維持：本文から受信一覧へ戻る。 |

[表示切替と取得](../screens/cep/online.webp) ｜ [作業面](../screens/cep/grid.webp) ｜ [操作別の索引](../ledger/README.md)。グリッドの「?」や頭文字は Story の試験データです。実機のプレビュー画像やホスト操作の結果とは扱いません。
