# 本番 PanelApp の入力試験と設計の対応

[比較の条件](README.md) ｜ [Web](web.md) ｜ [CEP](cep.md) ｜ [Native](native.md) ｜ [通知と復帰](routing.md)

各列は同じ入力試験の画像です。寸法は論理 px、倍率 1。リンクの明暗はテストの指定値ではなく描画された背景に従います。高さ 480 でも Arrival.ffx の新規設定と取り込みは明色です。各節の設計先は操作単位で、別のデータや分岐を含む場合があります。画像のない幅は「—」で示します。

[描画したソース](https://github.com/ido-bata/ty-plus/tree/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src) ｜ [入力と判定](https://github.com/ido-bata/ty-plus/tree/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/tiles/tests/proof) ｜ [提案の状態別 ID](../ledger/native.md)

## 編集と復元の実寸比較

[操作試験の定義](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/tiles/tests/proof/tasks/overwrite.rs)。登録済みの項目と作業フォルダー内のファイルは別の一覧です。登録済みなら詳細を開き、未登録なら内容を検証して登録します。配置と適用にはそれぞれ別の操作が必要です。

| 操作 | 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 | 設計 |
| --- | --- | --- | --- | --- | --- | --- |
| anchor-gesture | preview | [原寸](editors/anchor-gesture/240x480.webp) | [原寸](editors/anchor-gesture/360x480.webp) | [原寸](editors/anchor-gesture/600x480.webp) | [原寸](editors/anchor-gesture/360x320.webp) | [align](../screens/dock/align.webp) |
| background | after-discard | [原寸](editors/background/after-discard/240x480.webp) | [原寸](editors/background/after-discard/360x480.webp) | [原寸](editors/background/after-discard/600x480.webp) | [原寸](editors/background/after-discard/360x320.webp) | [配置編集](../screens/dock/layout.webp) |
| background | preview | [原寸](editors/background/preview/240x480.webp) | [原寸](editors/background/preview/360x480.webp) | [原寸](editors/background/preview/600x480.webp) | [原寸](editors/background/preview/360x320.webp) | [背景 `ONUBe`](../screens/dock/layout.webp) |
| curve | applied | [原寸](editors/curve/applied/240x480.webp) | [原寸](editors/curve/applied/360x480.webp) | [原寸](editors/curve/applied/600x480.webp) | [原寸](editors/curve/applied/360x320.webp) | [easing](../screens/dock/easing.webp) |
| curve | confirm | [原寸](editors/curve/confirm/240x480.webp) | [原寸](editors/curve/confirm/360x480.webp) | [原寸](editors/curve/confirm/600x480.webp) | [原寸](editors/curve/confirm/360x320.webp) | [easing](../screens/dock/easing.webp) |
| curve | edited | [原寸](editors/curve/edited/240x480.webp) | [原寸](editors/curve/edited/360x480.webp) | [原寸](editors/curve/edited/600x480.webp) | [原寸](editors/curve/edited/360x320.webp) | [easing](../screens/dock/easing.webp) |
| curve | saved | [原寸](editors/curve/saved/240x480.webp) | [原寸](editors/curve/saved/360x480.webp) | [原寸](editors/curve/saved/600x480.webp) | [原寸](editors/curve/saved/360x320.webp) | [easing](../screens/dock/easing.webp) |
| fade | applied | [原寸](editors/fade/applied/240x480.webp) | [原寸](editors/fade/applied/360x480.webp) | [原寸](editors/fade/applied/600x480.webp) | [原寸](editors/fade/applied/360x320.webp) | [fade](../screens/dock/fade.webp) |
| fade | confirm | [原寸](editors/fade/confirm/240x480.webp) | [原寸](editors/fade/confirm/360x480.webp) | [原寸](editors/fade/confirm/600x480.webp) | [原寸](editors/fade/confirm/360x320.webp) | [fade](../screens/dock/fade.webp) |
| fade | edited | [原寸](editors/fade/edited/240x480.webp) | [原寸](editors/fade/edited/360x480.webp) | [原寸](editors/fade/edited/600x480.webp) | [原寸](editors/fade/edited/360x320.webp) | [fade](../screens/dock/fade.webp) |
| fade | saved | [原寸](editors/fade/saved/240x480.webp) | [原寸](editors/fade/saved/360x480.webp) | [原寸](editors/fade/saved/600x480.webp) | [原寸](editors/fade/saved/360x320.webp) | [fade](../screens/dock/fade.webp) |
| folders | filtered | [原寸](editors/folders/240x480.webp) | [原寸](editors/folders/360x480.webp) | [原寸](editors/folders/600x480.webp) | [原寸](editors/folders/360x320.webp) | [local](../screens/dock/local.webp) |
| managed | actions | [原寸](editors/managed/actions/240x480.webp) | [原寸](editors/managed/actions/360x480.webp) | [原寸](editors/managed/actions/600x480.webp) | [原寸](editors/managed/actions/360x320.webp) | [local](../screens/dock/local.webp) |
| managed | filtered | [原寸](editors/managed/filtered/240x480.webp) | [原寸](editors/managed/filtered/360x480.webp) | [原寸](editors/managed/filtered/600x480.webp) | [原寸](editors/managed/filtered/360x320.webp) | [local](../screens/dock/local.webp) |
| paste | review | [原寸](editors/paste/240x480.webp) | [原寸](editors/paste/360x480.webp) | [原寸](editors/paste/600x480.webp) | [原寸](editors/paste/360x320.webp) | [easing](../screens/dock/easing.webp) |
| toolbar | collapsed | [原寸](editors/toolbar/collapsed/240x480.webp) | [原寸](editors/toolbar/collapsed/360x480.webp) | [原寸](editors/toolbar/collapsed/600x480.webp) | [原寸](editors/toolbar/collapsed/360x320.webp) | [折りたたみ `rHLyz`](../screens/dock/layout.webp) |
| toolbar | vertical | [原寸](editors/toolbar/vertical/240x480.webp) | [原寸](editors/toolbar/vertical/360x480.webp) | [原寸](editors/toolbar/vertical/600x480.webp) | [原寸](editors/toolbar/vertical/360x320.webp) | [縦配置 `NnL1X`](../screens/dock/layout.webp) |

## 起動と切替

維持：既存コピーを開く、新規作成、コピー先を選んで移す操作は分ける。完了後は配置面へ。 [設計 `TMp5n`](../screens/dock/recovery.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| first | [暗](../observed/native/narrow/setup/first.webp) | [暗](../observed/native/setup/first.webp) | [暗](../observed/native/wide/setup/first.webp) | [明](../observed/native/light/setup/first.webp) |
| new-workspace | [明](../observed/native/narrow/setup/new-workspace.webp) | [明](../observed/native/setup/new-workspace.webp) | [明](../observed/native/wide/setup/new-workspace.webp) | [明](../observed/native/light/setup/first.webp) |
| created | — | [暗](../observed/native/setup/created.webp) | — | [明](../observed/native/light/setup/created.webp) |
| imported | — | [暗](../observed/native/setup/imported.webp) | — | [明](../observed/native/light/setup/imported.webp) |

## 配置済みの素材

移動：対象と実行をタイルに近づける。選択は実行せず、反復時は同じ選択を使う。 [設計 `xr31L`](../screens/dock/workspace.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| board | [暗](../observed/native/narrow/board/default.webp) | [暗](../observed/native/board/default.webp) | [暗](../observed/native/wide/board/default.webp) | [明](../observed/native/light/board/default.webp) |
| hover | [暗](../observed/native/narrow/board/hover.webp) | [暗](../observed/native/board/hover.webp) | [暗](../observed/native/wide/board/hover.webp) | [明](../observed/native/light/board/hover.webp) |
| selected | [暗](../observed/native/narrow/board/selected.webp) | [暗](../observed/native/board/selected.webp) | [暗](../observed/native/wide/board/selected.webp) | [明](../observed/native/light/board/selected.webp) |
| repeat | [暗](../observed/native/narrow/board/repeat.webp) | [暗](../observed/native/board/repeat.webp) | [暗](../observed/native/wide/board/repeat.webp) | [明](../observed/native/light/board/repeat.webp) |
| busy | — | [暗](../observed/native/setup/busy.webp) | — | [明](../observed/native/light/setup/busy.webp) |

## 空の面

移動：3 面目が空なら、その面を配置先にしてライブラリーを開く。 [設計 `JjJgg`](../screens/dock/workspace.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| empty | [暗](../observed/native/narrow/board/empty.webp) | [暗](../observed/native/board/empty.webp) | [暗](../observed/native/wide/board/empty.webp) | [明](../observed/native/light/board/empty.webp) |

## 位置とサイズ

統合：同じ領域で移動、拡縮、衝突の確認。保存か破棄を選び、編集を終えるまで実行不可。 [設計 `b0wlV8`](../screens/dock/layout.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| edit | [暗](../observed/native/narrow/layout/edit.webp) | [暗](../observed/native/layout/edit.webp) | [暗](../observed/native/wide/layout/edit.webp) | [明](../observed/native/light/layout/edit.webp) |
| move | [暗](../observed/native/narrow/layout/move.webp) | [暗](../observed/native/layout/move.webp) | [暗](../observed/native/wide/layout/move.webp) | [明](../observed/native/light/layout/move.webp) |
| resize | [暗](../observed/native/narrow/layout/resize.webp) | [暗](../observed/native/layout/resize.webp) | [暗](../observed/native/wide/layout/resize.webp) | [明](../observed/native/light/layout/resize.webp) |
| saved | [暗](../observed/native/narrow/layout/saved.webp) | [暗](../observed/native/layout/saved.webp) | [暗](../observed/native/wide/layout/saved.webp) | [明](../observed/native/light/layout/saved.webp) |
| occupied | [暗](../observed/native/narrow/layout/occupied.webp) | [暗](../observed/native/layout/occupied.webp) | [暗](../observed/native/wide/layout/occupied.webp) | [明](../observed/native/light/layout/occupied.webp) |
| locked | [暗](../observed/native/narrow/layout/locked.webp) | [暗](../observed/native/layout/locked.webp) | [暗](../observed/native/wide/layout/locked.webp) | [明](../observed/native/light/layout/locked.webp) |

## 追加と検索

維持：種類と語句を併用。選択して配置し、編集終了後に情報を開く。 [設計 `PKDAU`](../screens/dock/layout.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| widget-search | [暗](../observed/native/narrow/widgets/widget-search.webp) | [暗](../observed/native/widgets/widget-search.webp) | [暗](../observed/native/wide/widgets/widget-search.webp) | [明](../observed/native/light/widgets/widget-search.webp) |
| widget-compact | [暗](../observed/native/narrow/widgets/widget-compact.webp) | [暗](../observed/native/widgets/widget-compact.webp) | [暗](../observed/native/wide/widgets/widget-compact.webp) | [明](../observed/native/light/widgets/widget-compact.webp) |
| widget | [暗](../observed/native/narrow/widgets/widget.webp) | [暗](../observed/native/widgets/widget.webp) | [暗](../observed/native/wide/widgets/widget.webp) | [明](../observed/native/light/widgets/widget.webp) |
| widget-japanese | [暗](../observed/native/narrow/widgets/widget-japanese.webp) | [暗](../observed/native/widgets/widget-japanese.webp) | [暗](../observed/native/wide/widgets/widget-japanese.webp) | [明](../observed/native/light/widgets/widget-japanese.webp) |
| layers | [暗](../observed/native/narrow/widgets/layers.webp) | [暗](../observed/native/widgets/layers.webp) | [暗](../observed/native/wide/widgets/layers.webp) | [明](../observed/native/light/widgets/layers.webp) |

## 尺と間隔

移動：保存値の呼び出し、数値変更、プレビュー、適用。対象と値を表示したまま反復。 [設計 `H661wE`](../screens/dock/fade.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| fade | [暗](../observed/native/narrow/motion/fade.webp) | [暗](../observed/native/motion/fade.webp) | [暗](../observed/native/wide/motion/fade.webp) | [明](../observed/native/light/motion/fade.webp) |

## カーブ

維持：選択キーを確認して適用。保存した曲線は別対象で再確認。 [設計 `GuNy0`](../screens/dock/easing.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| curve | [暗](../observed/native/narrow/motion/curve.webp) | [暗](../observed/native/motion/curve.webp) | [暗](../observed/native/wide/motion/curve.webp) | [明](../observed/native/light/motion/curve.webp) |

## 呼び出し

統合：保存した処理は一か所で検索し、適用前に対象を確認。 [設計 `G3VjZm`](../screens/dock/quick.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| quick | [暗](../observed/native/narrow/motion/quick.webp) | [暗](../observed/native/motion/quick.webp) | [暗](../observed/native/wide/motion/quick.webp) | [明](../observed/native/light/motion/quick.webp) |
| operation-quick | — | [暗](../observed/native/operations/quick.webp) | — | [明](../observed/native/light/operations/quick.webp) |

## 再選択

維持：対象がない、または変わった場合は以前の承認で書き込まない。 [設計 `RGhfH`](../screens/dock/workspace.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| no-target | [暗](../observed/native/narrow/board/no-target.webp) | [暗](../observed/native/board/no-target.webp) | [暗](../observed/native/wide/board/no-target.webp) | [明](../observed/native/light/board/no-target.webp) |
| retarget | — | [暗](../observed/native/local/retarget.webp) | — | [明](../observed/native/light/local/retarget.webp) |
| operation-no-target | — | [暗](../observed/native/operations/no-target.webp) | — | [明](../observed/native/light/operations/no-target.webp) |

## 再検索

移動：失敗と中断を分け、条件を残して同じ欄から再試行。 [設計 `L2pfy3`](../screens/dock/online.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| offline | [暗](../observed/native/narrow/online/offline.webp) | [暗](../observed/native/online/offline.webp) | [暗](../observed/native/wide/online/offline.webp) | [明](../observed/native/light/online/offline.webp) |
| pending | [暗](../observed/native/narrow/online/pending.webp) | [暗](../observed/native/online/pending.webp) | [暗](../observed/native/wide/online/pending.webp) | [明](../observed/native/light/online/pending.webp) |
| cancel | [暗](../observed/native/narrow/online/cancel.webp) | [暗](../observed/native/online/cancel.webp) | [暗](../observed/native/wide/online/cancel.webp) | [明](../observed/native/light/online/cancel.webp) |
| results | [暗](../observed/native/narrow/online/results.webp) | [暗](../observed/native/online/results.webp) | [暗](../observed/native/wide/online/results.webp) | [明](../observed/native/light/online/results.webp) |

## 入手

移動：Studio fade の取得内容を選択行で確認。登録だけでは実行しない。 [設計 `H3j75a`](../screens/dock/online.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| offer | [暗](../observed/native/narrow/online/offer.webp) | [暗](../observed/native/online/offer.webp) | [暗](../observed/native/wide/online/offer.webp) | [明](../observed/native/light/online/offer.webp) |
| registered | [暗](../observed/native/narrow/online/registered.webp) | [暗](../observed/native/online/registered.webp) | [暗](../observed/native/wide/online/registered.webp) | [明](../observed/native/light/online/registered.webp) |

## 登録済みの素材

維持：編集、取り外し、登録解除を区別。解除の取消で同じ項目へ。 [設計 `i1tDH9`](../screens/dock/local.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| library | [暗](../observed/native/narrow/library/index.webp) | [暗](../observed/native/library/index.webp) | [暗](../observed/native/wide/library/index.webp) | [明](../observed/native/light/library/index.webp) |
| detail | [暗](../observed/native/narrow/library/detail.webp) | [暗](../observed/native/library/detail.webp) | [暗](../observed/native/wide/library/detail.webp) | [明](../observed/native/light/library/detail.webp) |
| metadata | [暗](../observed/native/narrow/library/metadata.webp) | [暗](../observed/native/library/metadata.webp) | [暗](../observed/native/wide/library/metadata.webp) | [明](../observed/native/light/library/metadata.webp) |
| modify | [暗](../observed/native/narrow/library/metadata.webp) | [暗](../observed/native/library/metadata.webp) | [暗](../observed/native/wide/library/metadata.webp) | [明](../observed/native/light/library/metadata.webp) |
| confirm | [暗](../observed/native/narrow/library/confirm.webp) | [暗](../observed/native/library/confirm.webp) | [暗](../observed/native/wide/library/confirm.webp) | [明](../observed/native/light/library/confirm.webp) |

## 配置と適用

統合：配置先に移ってから適用。別のレイヤーでは同じ配置を使い、再検索しない。 [設計 `VGPDT`](../screens/dock/online.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| destination | [暗](../observed/native/narrow/library/destination.webp) | [暗](../observed/native/library/destination.webp) | [暗](../observed/native/wide/library/destination.webp) | [明](../observed/native/light/library/destination.webp) |
| ready | [暗](../observed/native/narrow/board/ready.webp) | [暗](../observed/native/board/ready.webp) | [暗](../observed/native/wide/board/ready.webp) | [明](../observed/native/light/board/ready.webp) |
| placed | [暗](../observed/native/narrow/board/placed.webp) | [暗](../observed/native/board/placed.webp) | [暗](../observed/native/wide/board/placed.webp) | [明](../observed/native/light/board/placed.webp) |
| reused | [暗](../observed/native/narrow/board/reused.webp) | [暗](../observed/native/board/reused.webp) | [暗](../observed/native/wide/board/reused.webp) | [明](../observed/native/light/board/reused.webp) |
| first-apply | — | [暗](../observed/native/local/first-apply.webp) | — | [明](../observed/native/light/local/first-apply.webp) |

## 手持ちの素材

維持：ファイル確認、登録、配置、対象の選択、適用を分ける。 [設計 `LSFLE`](../screens/dock/local.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| unused | — | [明](../observed/native/setup/unused.webp) | — | [明](../observed/native/light/setup/created.webp) |
| review-file | [明](../observed/native/narrow/local/review-file.webp) | [明](../observed/native/local/review-file.webp) | [明](../observed/native/wide/local/review-file.webp) | [明](../observed/native/light/local/review-file.webp) |
| registered-file | — | [明](../observed/native/local/registered-file.webp) | — | [明](../observed/native/light/local/registered-file.webp) |
| on-board | — | [明](../observed/native/local/on-board.webp) | — | [明](../observed/native/light/local/on-board.webp) |
| select-layers | — | [明](../observed/native/local/select-layers.webp) | — | [明](../observed/native/light/local/select-layers.webp) |
| arrival-7 | [明](../observed/native/narrow/local/arrival-7.webp) | [明](../observed/native/local/arrival-7.webp) | [明](../observed/native/wide/local/arrival-7.webp) | [明](../observed/native/light/local/arrival-7.webp) |
| arrival-9 | — | [明](../observed/native/local/arrival-9.webp) | — | [明](../observed/native/light/local/arrival-9.webp) |

## 保存操作の配置

維持：同じ登録を複数配置しても、実行時は押した配置を起点にする。 [設計 `j1F7z`](../screens/dock/local.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| operation-library | — | [暗](../observed/native/operations/library.webp) | — | [明](../observed/native/light/operations/library.webp) |
| operation-on-board | — | [暗](../observed/native/operations/on-board.webp) | — | [明](../observed/native/light/operations/on-board.webp) |
| operation-repeated | — | [暗](../observed/native/operations/repeated.webp) | — | [明](../observed/native/light/operations/repeated.webp) |
| operation-curve-tile | — | [暗](../observed/native/operations/curve-tile.webp) | — | [明](../observed/native/light/operations/curve-tile.webp) |

## 配置の履歴

維持：移動、取消、再適用、復元、取り外し。除いた配置への古い承認は失効。 [設計 `A4nXn9`](../screens/dock/layout.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| operation-edited | — | [暗](../observed/native/operations/edited.webp) | — | [明](../observed/native/light/operations/edited.webp) |
| operation-mixed | [暗](../observed/native/narrow/board/mixed.webp) | [暗](../observed/native/operations/mixed.webp) | [暗](../observed/native/wide/board/mixed.webp) | [明](../observed/native/light/operations/mixed.webp) |
| operation-detached | — | [暗](../observed/native/operations/detached.webp) | — | [明](../observed/native/light/operations/detached.webp) |

## 旧版の受領記録

維持：記録なしで置換を許可しない。別の版を確認する。 [設計 `VwmBg`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-older | — | [暗](../observed/native/packages/older.webp) | — | [明](../observed/native/light/packages/older.webp) |
| package-missing-receipt | — | [暗](../observed/native/packages/missing-receipt.webp) | — | [明](../observed/native/light/packages/missing-receipt.webp) |

## 導入の中断

維持：内容、導入の承認、取消を分離。元の版を残す。 [設計 `r8Y9Gl`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-cancel-offer | — | [暗](../observed/native/transfers/cancel-offer.webp) | — | [明](../observed/native/light/transfers/cancel-offer.webp) |
| package-cancel-confirm | — | [暗](../observed/native/transfers/cancel-confirm.webp) | — | [明](../observed/native/light/transfers/cancel-confirm.webp) |
| package-cancel | — | [暗](../observed/native/transfers/cancel.webp) | — | [明](../observed/native/light/transfers/cancel.webp) |

## 取得失敗と再試行

維持：旧版を残し、新版を再確認して導入。失敗時は同じ対象に戻る。 [設計 `n97P2`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-failure-offer | — | [暗](native/transfers/failure-offer.webp) | — | [明](../observed/native/light/transfers/cancel-offer.webp) |
| package-failure-confirm | — | [暗](../observed/native/transfers/cancel-confirm.webp) | — | [明](../observed/native/light/transfers/cancel-confirm.webp) |
| package-offline | — | [暗](../observed/native/transfers/offline.webp) | — | [明](../observed/native/light/transfers/offline.webp) |
| package-retry-offer | — | [暗](native/transfers/retry-offer.webp) | — | [明](../observed/native/light/transfers/cancel-offer.webp) |
| package-retry-confirm | — | [暗](../observed/native/transfers/cancel-confirm.webp) | — | [明](../observed/native/light/transfers/cancel-confirm.webp) |
| package-installed | [暗](../observed/native/narrow/packages/installed.webp) | [暗](../observed/native/packages/installed.webp) | [暗](../observed/native/wide/packages/installed.webp) | [明](../observed/native/light/packages/installed.webp) |

## 登録の確認

維持：版、対象ファイルを確認し、登録後にローカルで探せる。 [設計 `K51rxH`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-versions | [暗](../observed/native/narrow/packages/versions.webp) | [暗](../observed/native/packages/versions.webp) | [暗](../observed/native/wide/packages/versions.webp) | [明](../observed/native/light/packages/versions.webp) |
| package-register-files | — | [暗](../observed/native/receipts/register-files.webp) | — | [明](../observed/native/light/receipts/register-files.webp) |
| package-register-registered | — | [暗](../observed/native/receipts/register-registered.webp) | — | [明](../observed/native/light/receipts/register-registered.webp) |
| package-library | — | [暗](../observed/native/packages/library.webp) | — | [明](../observed/native/light/packages/library.webp) |

## 導入後の利用

維持：4 面目での配置と適用は別。導入処理が AE を変更しない。 [設計 `JBsvS`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-placed | — | [暗](../observed/native/packages/placed.webp) | — | [明](../observed/native/light/packages/placed.webp) |
| package-ready | — | [暗](../observed/native/packages/ready.webp) | — | [明](../observed/native/light/packages/ready.webp) |
| package-applied | [暗](../observed/native/narrow/packages/applied.webp) | [暗](../observed/native/packages/applied.webp) | [暗](../observed/native/wide/packages/applied.webp) | [明](../observed/native/light/packages/applied.webp) |

## 版を戻す

維持：戻す版を確認し、復元した素材を再利用。 [設計 `n97P2`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-restore-r1 | — | [暗](../observed/native/restore/review-r1.webp) | — | [明](../observed/native/light/restore/review-r1.webp) |
| package-restored-r1 | — | [暗](../observed/native/restore/restored-r1.webp) | — | [明](../observed/native/light/restore/restored-r1.webp) |
| package-rolled-back | — | [暗](../observed/native/restore/rolled-back.webp) | — | [明](../observed/native/light/restore/rolled-back.webp) |
| package-reused | — | [暗](../observed/native/restore/reused.webp) | — | [明](../observed/native/light/restore/reused.webp) |

## 再度新版を使う

維持：復元後のファイルを確認して登録。復元と再登録の完了を区別。 [設計 `n97P2`](../screens/flows/packages.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| package-restore-r2 | — | [暗](../observed/native/restore/review-r2.webp) | — | [明](../observed/native/light/restore/review-r2.webp) |
| package-restored-r2 | — | [暗](../observed/native/restore/restored-r2.webp) | — | [明](../observed/native/light/restore/restored-r2.webp) |
| package-reinstate-files | — | [暗](../observed/native/receipts/reinstate-files.webp) | — | [明](../observed/native/light/receipts/register-files.webp) |
| package-reinstate-registered | — | [暗](../observed/native/receipts/register-registered.webp) | — | [明](../observed/native/light/receipts/register-registered.webp) |
| package-reinstated | — | [暗](../observed/native/restore/reinstated.webp) | — | [明](../observed/native/light/restore/reinstated.webp) |

## 表示と更新先

維持：言語と更新先を確認して保存。更新先の保存で本体を更新しない。 [設計 `htgBe`](../screens/dock/settings.webp)

| 状態 | 240 × 480 | 360 × 480 | 600 × 480 | 360 × 320 |
| --- | --- | --- | --- | --- |
| settings | [暗](../observed/native/narrow/setup/settings.webp) | [暗](../observed/native/setup/settings.webp) | [暗](../observed/native/wide/setup/settings.webp) | [明](../observed/native/light/setup/settings.webp) |
| japanese | [暗](../observed/native/narrow/setup/japanese.webp) | [暗](../observed/native/setup/japanese.webp) | [暗](../observed/native/wide/setup/japanese.webp) | [明](../observed/native/light/setup/japanese.webp) |
