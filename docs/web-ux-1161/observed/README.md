# 現物と設計を同じ倍率で比べる

[Web のルート別比較](web.md) ｜ [CEP の表示条件](cep.md) ｜ [Native の幅別比較](native.md) ｜ [制作画面の実寸索引](screens.md) ｜ [通知と復帰](routing.md) ｜ [参照した画面と判断](../ledger/decisions.md)

CEP はまず[実装と Pen の再現](baseline.md)を比較してください。以下の「設計」列は変更案です。原寸の画像を開き、ブラウザーの「画面に合わせる」を解除して比較してください。Pen のボードでは各画面を 100% で見ます。余白や説明が付いたボード全体の寸法は製品の表示領域ではありません。

| 確かめること | 現物 | 設計 | 見る位置 |
| --- | --- | --- | --- |
| 初回導入と再利用 | [公開中](web/home.webp)・[release](release/home.webp) | [Home](../screens/viewport/home.webp) | ファイルを探す前に、手持ちの素材をどう使うか分かるか。 |
| 1 件と多数の比較 | [検索結果 1 件](release/catalog.webp) | [同じ作品](../screens/viewport/tools.webp)・[多数の作例](../screens/pages/browse/dense-results.webp) | タイトル、効果、作者を縦に読み比べる。多数の作例は実在の品ぞろえではない。 |
| 共有 URL からの取得 | [Work Area from Selection](release/workarea.webp) | [単体 JSX](../screens/viewport/itemWorkArea.webp) | 選択レイヤーの範囲と取得先が同時に見えるか。 |
| 公開済みと下書き | [管理の全長](account/dashboard-full.webp) | [管理](../screens/pages/system/dashboard.webp) | 同じ 2 件のどちらを更新するか。新規投稿の入力と混ざらないか。 |
| 名前と見た目で探す | [リスト](library/list.webp)・[カード](library/cards.webp)・[ギャラリー](library/gallery.webp) | [カタログ](../screens/cep/online.webp) | 720 × 480。カテゴリ、タグ、検索語、選択、件数、取得操作がどこに残るか。 |
| 操作結果と配信記事 | [一時表示](notices/stack.webp)・[受信一覧](notices/inbox.webp)・[本文](notices/detail.webp) | [表示面と戻り先](routing.md) | エラーに気づくために受信一覧を開く必要がないか。 |
| いつもの配置を使う | [240](native/narrow/board/default.webp)・[360](native/board/default.webp)・[600](native/wide/board/default.webp)・[高さ 320](native/light/board/default.webp) | [通常](../screens/dock/workspace.webp) | 最初のタイルの高さ、コンポと対象、選択と実行の違い。 |
| 配置を変える | [選択](native/layout/edit.webp)・[移動](native/layout/move.webp)・[衝突](native/layout/occupied.webp) | [編集](../screens/dock/layout.webp) | 数値とハンドルで同じ範囲を指すか。取消で元の座標へ戻れるか。 |
| 低いドックで選択を確認する | [高さ 320 の編集](native/light/layout/resize.webp)・[取得前](native/light/online/offer.webp) | [幅と高さの比較](../screens/flows/matched.webp) | 幅を変えても確認先が同じ項目の近くにあるか。 |
| 取得前の確認 | [Studio fade](native/online/results.webp)・[取得内容](native/online/offer.webp) | [オンライン](../screens/dock/online.webp) | 検索から確認へ進んだとき、行と操作が離れないか。 |

## どの製品を描画したか

- **公開 Web**：[#1172](https://github.com/ido-bata/ty-plus/issues/1172) の入口 [ty-plus.cc](https://ty-plus.cc/) から [production の Worker](https://ty-plus-web.ty-plus-catalog.workers.dev/) への転送を観測しました。配備コミットは未確認です。画面例の共有先は公開用のドメインを使い、認証情報を転送する設計にはしません。
- **release Web**：[762e29f6](https://github.com/ido-bata/ty-plus/tree/762e29f64d9085facbc5d59dbd7ebfaf173c63c5/web/src) のルートと部品をローカルで描画しました。Cloudflare の開発環境では設定ファイルを解決できず、Vite と Node のサーバー描画を使用しました。公開一覧は実データ、通信失敗は接続不能なローカル宛先、認証と投稿は試験応答です。実際の認証、投稿、撤回はしていません。
- **配布 CEP**：[v0.14.0 のソース](https://github.com/ido-bata/ty-plus/tree/46b1a91b951d7d30a9679e6dddbab15ae80f0605/src)から Storybook の親画面と部品を Chromium で表示しました。Web と CEP は既存の依存関係と生成済みのスタイルを使用しています。配布 ZXP を起動して撮ったものではありません。[AE 内のライブラリー](../../user-guide/online-presets/screenshots/onlinePresets02LibraryVisible.webp)と[右クリック](../../user-guide/main-screen/screenshots/set-b/main11PresetTileRightClick.webp)は過去の実機資料で、配布版との同一性は未確認です。
- **Native**：[CI の本番 PanelApp](https://github.com/ido-bata/ty-plus/actions/runs/52528133412) が描いた画像です。検査コミット `216644a2` と release `e651d3b7` の Git ツリーは同じ `8f68765aea1ed91efdc156d504f304659386e324`。成果物 `18147891611` の `board` と `editors` から倍率 1 の画像を可逆変換し、同条件で全画素が一致するものはリンクを共有しています。AE、保存先、外部サービスは試験用です。実際の AE への書き込みや OS の表示倍率は確認できません。

## 比較できる範囲

Web の `web/src` と `packages/ui/src` は撮影元と `e651d3b7` で同じです。Home、公開 1 件の検索、管理の 2 件は実装と同じ条件で比べられます。投稿フォームは実装の試験データと提案の作品が異なるため、欄の並びと操作を比較してください。

CEP では一覧の表示切替をブラウザーで操作しました。ほかの状態には、操作後の条件を直接指定した Story が含まれます。Native の表は同じ入力試験の画像を並べたもので、全状態が一続きの操作ではありません。高さ 320 の試験は配色も変わるため、高さだけの効果を切り分ける比較には使えません。

撮影していない Story、実機上のウィンドウ間の通知、OS のファイル選択、実アカウントでの公開、AE での適用結果は未確認です。Pen の静止画では、マウスやキーボードの挙動、通知の消える時間、失敗後のデータ保全は検証できません。
