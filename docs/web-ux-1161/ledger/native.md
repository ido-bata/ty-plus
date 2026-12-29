# AE ドックの操作と実装の境界

[台帳の読み方](README.md) ｜ [操作仕様](../../../native/operations.md) ｜ [実装の接続範囲](../../verification/native-parity.md)

「Board」は配置を使う場所、「Adjust」は選択中のレイヤーやキーを変更する場所、「Library」は素材を登録、取得する場所です。面番号は配置の保存先、コンポ名と選択数は実行対象です。5 面は論理面です。5 個の AE ドックを同時に開けるという意味ではありません。

## 日常の操作を配置の編集と分ける

- [workspace-compact · `OlGS2`](../screens/dock/workspace.webp) → [workspace-standard · `xr31L`](../screens/dock/workspace.webp) → [workspace-wide · `Aq019`](../screens/dock/workspace.webp) は同じ配置です。240 px でもタイル名と操作を残し、600 px では設定内容を横で確認できます。[日本語の設定](../screens/dock/settings.webp)では選択肢を縦に並べ、下端の保存と破棄を分けます。
- [workspace-apply · `V12Ju`](../screens/dock/workspace.webp) → [workspace-pending · `SvxTy`](../screens/dock/workspace.webp) → [workspace-success · `OBM6m`](../screens/dock/workspace.webp)：配置済みのプリセットはタイルで選び、対象を確認して適用します。処理中に二重実行させず、完了しても作業面は変えません。.ffx の内部の変更を推測せず、結果はコンポで確認します。スクリプトの[内容確認](../screens/dock/local.webp)は省きません。
- [layout-move-before · `b0wlV8`](../screens/dock/layout.webp) → [layout-move-resize · `E5uRyZ`](../screens/dock/layout.webp) → [layout-reopened · `Gyu4t`](../screens/dock/layout.webp)：編集時のタイル操作は移動・サイズ変更に限定します。配置の取り消しと AE の Undo は別です。別の面へ移すときは移動先を確保し、複製や登録元と区別します。
- [fade-preview · `hR15f`](../screens/dock/fade.webp) → [fade-save · `ERkU8`](../screens/dock/fade.webp) → [fade-reuse · `r2yKjS`](../screens/dock/fade.webp)：Title Stagger に保存するのは尺と間隔、順序です。Opening から Credits へ移ると、新しい選択と各 IN 点からキー位置を計算し直します。以前の承認を引き継ぎません。[選択変更と部分失敗](../screens/dock/fade.webp)では、再計算できる場合と、AE の履歴を先に調べる場合を分けます。
- [easing-captured · `Wha3Q`](../screens/dock/easing.webp) → [easing-target · `YSYOx`](../screens/dock/easing.webp) → [easing-applied · `g1LQW`](../screens/dock/easing.webp)：隣接 2 キーの相対曲線だけを転写します。時間整列では[移動と OUT の短縮](../screens/dock/align.webp)を分けます。整列の結果を独立した保存プリセットとは扱いません。
- [recovery-update-verify · `A3trL`](../screens/dock/recovery.webp) → [recovery-update-reserve · `pdLRq`](../screens/dock/recovery.webp) → [recovery-update-switched · `S0E8gy`](../screens/dock/recovery.webp)：更新候補の検証、予約、起動後の確認は別の状態です。予約だけでインストール済みとは表示しません。

## native/panel/src から設計を引く

[実際の入力と描画](../observed/native.md)は release `e651d3b7` が基準です。次のファイルリンクもこのコミットに固定しています。

右列は静的な設計案です。UI 以外のファイルには、その処理の結果を受け取る面を示します。OS 固有の実行を実証するものではありません。

| ソース | 利用面と Pen ID、または除外理由 |
| --- | --- |
| [bookmark.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/bookmark.rs) | [quick-menu · `l3Oikn`](../screens/dock/quick.webp) → [quick-remember · `H2xAZk`](../screens/dock/quick.webp) → [quick-recall · `bVuE7`](../screens/dock/quick.webp) → [quick-missing · `p6eqv`](../screens/dock/quick.webp) |
| [catalog.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/catalog.rs) | [online-search · `L2pfy3`](../screens/dock/online.webp) → [online-inspect · `H3j75a`](../screens/dock/online.webp) → [online-transfer-cancelled · `zcMNa`](../screens/dock/online.webp) |
| [dock/display.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/dock/display.rs) | [workspace-japanese · `KVhZl`](../screens/dock/workspace.webp) → [workspace-focus · `ibp7d`](../screens/dock/workspace.webp) |
| [dock/mod.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/dock/mod.rs) | [workspace-standard · `xr31L`](../screens/dock/workspace.webp) → [workspace-compact · `OlGS2`](../screens/dock/workspace.webp) → [workspace-wide · `Aq019`](../screens/dock/workspace.webp) |
| [editing/draft.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/editing/draft.rs) | [fade-preview · `hR15f`](../screens/dock/fade.webp) → [easing-target · `YSYOx`](../screens/dock/easing.webp) |
| [editing/mod.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/editing/mod.rs) | [fade-stale · `UaoeL`](../screens/dock/fade.webp) → [easing-invalid · `zOtKw`](../screens/dock/easing.webp) |
| [fixture.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/fixture.rs) | 対象外：試験データ生成 |
| [host.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/host.rs) | [workspace-missing-target · `RGhfH`](../screens/dock/workspace.webp) → [workspace-failure · `O2g9Dc`](../screens/dock/workspace.webp) |
| [installation/macos.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/installation/macos.rs) | [recovery-update-hold · `Dw6pE`](../screens/dock/recovery.webp) → [recovery-update-switched · `S0E8gy`](../screens/dock/recovery.webp) |
| [installation/mod.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/installation/mod.rs) | [recovery-update-verify · `A3trL`](../screens/dock/recovery.webp) → [recovery-update-reserve · `pdLRq`](../screens/dock/recovery.webp) → [recovery-update-repair · `Gzdk8`](../screens/dock/recovery.webp) |
| [installation/windows.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/installation/windows.rs) | [recovery-update-reject · `e5vXc`](../screens/dock/recovery.webp) |
| [lib.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/lib.rs) | [workspace-first-run · `iodSv`](../screens/dock/workspace.webp) |
| [offscreen.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/offscreen.rs) | 対象外：画面外レンダー検査 |
| [presets.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/presets.rs) | [local-search · `wDqy5`](../screens/dock/local.webp) → [local-missing · `eWzsj`](../screens/dock/local.webp) |
| [presets/ffx_import.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/presets/ffx_import.rs) | [local-import · `LSFLE`](../screens/dock/local.webp) → [local-apply-opening · `w6hT3Q`](../screens/dock/local.webp) |
| [presets/registration.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/presets/registration.rs) | [local-organize · `i1tDH9`](../screens/dock/local.webp) → [local-remove · `P459mb`](../screens/dock/local.webp) |
| [probe/mod.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/probe/mod.rs) | 対象外：計測専用 |
| [probe/observation.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/probe/observation.rs) | 対象外：観測結果の収集 |
| [probe/tests.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/probe/tests.rs) | 対象外：計測の試験 |
| [ui.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui.rs) | [workspace-standard · `xr31L`](../screens/dock/workspace.webp) → [workspace-pending · `SvxTy`](../screens/dock/workspace.webp) |
| [ui/actions.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/actions.rs) | [online-progress · `tYjvV`](../screens/dock/online.webp) → [online-downloaded · `zkZwD`](../screens/dock/online.webp) |
| [ui/alignment.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/alignment.rs) | [align-slide-in · `nQhYn`](../screens/dock/align.webp) → [align-slide-out · `p3AN0M`](../screens/dock/align.webp) → [align-space-in · `EnCQ5`](../screens/dock/align.webp) → [align-space-out · `NL7na`](../screens/dock/align.webp) → [align-trim-out · `UDJ6Q`](../screens/dock/align.webp) |
| [ui/alignment/arrange.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/alignment/arrange.rs) | [align-position · `VobLf`](../screens/dock/align.webp) → [align-distribute · `JuNGt`](../screens/dock/align.webp) |
| [ui/alignment/gestures.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/alignment/gestures.rs) | [align-anchor · `oQVAq`](../screens/dock/align.webp) → [settings-appearance · `Htphh`](../screens/dock/settings.webp) |
| [ui/alignment/spatial.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/alignment/spatial.rs) | [align-position · `VobLf`](../screens/dock/align.webp) → [align-anchor · `oQVAq`](../screens/dock/align.webp) → [align-locked · `eoVzK`](../screens/dock/align.webp) |
| [ui/animation/curve_review.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/animation/curve_review.rs) | [easing-target · `YSYOx`](../screens/dock/easing.webp) → [easing-invalid · `zOtKw`](../screens/dock/easing.webp) |
| [ui/animation/easing.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/animation/easing.rs) | [easing-captured · `Wha3Q`](../screens/dock/easing.webp) → [easing-save · `xPTGu`](../screens/dock/easing.webp) |
| [ui/animation/fade.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/animation/fade.rs) | [fade-input · `H661wE`](../screens/dock/fade.webp) → [fade-save · `ERkU8`](../screens/dock/fade.webp) → [fade-reuse · `r2yKjS`](../screens/dock/fade.webp) |
| [ui/animation/mod.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/animation/mod.rs) | [fade-input · `H661wE`](../screens/dock/fade.webp) → [easing-selection · `FFvl1`](../screens/dock/easing.webp) |
| [ui/animation/motion.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/animation/motion.rs) | [fade-preview · `hR15f`](../screens/dock/fade.webp) → [fade-stale · `UaoeL`](../screens/dock/fade.webp) → [fade-partial · `UUL0T`](../screens/dock/fade.webp) |
| [ui/animation/transfer.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/animation/transfer.rs) | [easing-edit · `GuNy0`](../screens/dock/easing.webp) → [easing-applied · `g1LQW`](../screens/dock/easing.webp) |
| [ui/details.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/details.rs) | [workspace-standard · `xr31L`](../screens/dock/workspace.webp) → [quick-remember · `H2xAZk`](../screens/dock/quick.webp) |
| [ui/background.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/background.rs) | 面ごとの背景を編集。色・パターン・画像の順序、透明度、プレビュー、保存と破棄。[CEP 側の対応操作](../screens/dialogs/background.webp)とは別の実装。 |
| [ui/grid.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/grid.rs) | [layout-move-before · `b0wlV8`](../screens/dock/layout.webp) → [layout-move-resize · `E5uRyZ`](../screens/dock/layout.webp) → [layout-reopened · `Gyu4t`](../screens/dock/layout.webp) |
| [ui/mark.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/mark.rs) | [workspace-compact · `OlGS2`](../screens/dock/workspace.webp) |
| [ui/navigation.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/navigation.rs) | [workspace-switch-face · `JjJgg`](../screens/dock/workspace.webp) → [workspace-search-many · `BQZfy`](../screens/dock/workspace.webp) |
| [ui/position.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/position.rs) | [layout-move-resize · `E5uRyZ`](../screens/dock/layout.webp) → [layout-transferred · `QPNRx`](../screens/dock/layout.webp) |
| [ui/preferences/labels.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/preferences/labels.rs) | [settings-japanese · `htgBe`](../screens/dock/settings.webp) → [workspace-japanese · `KVhZl`](../screens/dock/workspace.webp) |
| [ui/preferences/mod.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/preferences/mod.rs) | [settings-custom · `AGCw2`](../screens/dock/settings.webp) → [settings-feedback · `zQW0g`](../screens/dock/settings.webp) → [recovery-settings-conflict · `LdkSF`](../screens/dock/recovery.webp) → [recovery-damaged · `LthIc`](../screens/dock/recovery.webp) |
| [ui/preferences/transfer.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/preferences/transfer.rs) | [recovery-transfer · `efInW`](../screens/dock/recovery.webp) → [recovery-timeout · `tgoIl`](../screens/dock/recovery.webp) → [recovery-import-copy · `TMp5n`](../screens/dock/recovery.webp) |
| [ui/quick.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/quick.rs) | [quick-search · `g7EsN`](../screens/dock/quick.webp) → [quick-review · `Wd77l`](../screens/dock/quick.webp) → [quick-use · `G3VjZm`](../screens/dock/quick.webp) |
| [ui/shelf.rs](https://github.com/ido-bata/ty-plus/blob/e651d3b71095725dcb30c5488bb8062a83a98b2c/native/panel/src/ui/shelf.rs) | [settings-storage · `slaD7`](../screens/dock/settings.webp) → [local-import · `LSFLE`](../screens/dock/local.webp) → [layout-snapshot · `X0wTc`](../screens/dock/layout.webp) |

## 既存の利用例との対応

「接続」は基準時点の受入表の記載です。「一部」「タブ」「開発」「未接」「なし」の状態を変更しません。CEP 側の操作を設計に残しても native に移植済みとは限りません。起動回数、OS、入力方式、倍率等は表示例だけでは検証できません。

| UC | 対象 | 接続 | 設計上の確認先 |
| --- | --- | --- | --- |
| UC-A01 | 初回起動 → onboarding 10 ステップ完了 → workspace 表示 | 一部 | [workspace-first-run · `iodSv`](../screens/dock/workspace.webp) |
| UC-A02 | 既存データでの起動 → layout/settings/theme 復元 | 一部 | [settings-storage · `slaD7`](../screens/dock/settings.webp) |
| UC-A03 | panel-1〜5 の開閉と独立性 | タブ | [workspace-switch-face · `JjJgg`](../screens/dock/workspace.webp) |
| UC-A04 | AE 再起動をまたぐ host bundle 常駐/self-heal | なし | 対象外：常駐・プロセス再起動 |
| UC-A05 | パネルを閉じて再度開く（10 回連続） | 未接 | [workspace-standard · `xr31L`](../screens/dock/workspace.webp) |
| UC-B01 | preset を tile として配置（toolbar/catalog/drag） | 一部 | [local-place · `j1F7z`](../screens/dock/local.webp) |
| UC-B02 | widget を Add Widget dialog から追加 | なし | [layout-add · `PKDAU`](../screens/dock/layout.webp) |
| UC-B03 | tile 移動・リサイズ・削除・複製 | 接続 | [layout-actions · `s5p1N`](../screens/dock/layout.webp) |
| UC-B04 | grid 設定（cell/gap/radius）変更 → live 反映 → reload 後維持 | 一部 | [settings-density · `kNb4T`](../screens/dock/settings.webp) |
| UC-B05 | レイアウトスナップショット保存→変更→復元→削除 | 一部 | [layout-snapshot · `X0wTc`](../screens/dock/layout.webp) |
| UC-B06 | Undo/Redo | 接続 | [layout-undo-redo · `A4nXn9`](../screens/dock/layout.webp) |
| UC-B07 | 複数パネル間の preset 配置移動 | 一部 | [layout-transferred · `QPNRx`](../screens/dock/layout.webp) |
| UC-B08 | 背景エディタで color/pattern/image レイヤー編集 | なし | [background-dialog · `wxV29`](../screens/dialogs/background.webp) |
| UC-B09 | ControlPanel collapse/向き/位置変更 → reload 後維持 | なし | [toolbar · `qMsdG`](../screens/cep/grid.webp) |
| UC-B10 | Layout Lock widget で編集ロック | 一部 | [layout-group-locked · `gYbnb`](../screens/dock/layout.webp) |
| UC-B11 | 破損 workspace-N.json で起動・編集 | 一部 | [layout-snapshot-stale · `Oa5hx`](../screens/dock/layout.webp) |
| UC-C01 | Local preset 作成（path 指定）→ presets.json + tile | 一部 | [local-import · `LSFLE`](../screens/dock/local.webp) |
| UC-C02 | Group preset 作成（folder 走査・icon rules） | 一部 | [groups-scan · `aJp3p`](../screens/dialogs/groups.webp) |
| UC-C03 | Animation preset 作成（`.ffx` + AE save dialog） | なし | [author-animation · `NPaDg`](../screens/dialogs/author.webp) |
| UC-C04 | Code preset 作成（Script/Expression） | なし | [author-script · `k9ClM6`](../screens/dialogs/author.webp) / [author-expression · `LWI5R`](../screens/dialogs/author.webp) |
| UC-C05 | Layer/Comp preset 作成 | なし | [author-composition · `pgWcG`](../screens/dialogs/author.webp) |
| UC-C06 | Footage/Import preset 作成・実行 | なし | [author-footage · `j9emS`](../screens/dialogs/author.webp) |
| UC-C07 | Easing preset 作成（カーブ→`.jsx`） | 一部 | [easing-apply-save · `uCVNx`](../screens/cep/curves.webp) |
| UC-C08 | preset 編集（名前/説明/icon/メンバー） | 一部 | [author-edit · `i6EYxj`](../screens/dialogs/author.webp) |
| UC-C09 | preset 複製・削除 | 接続 | [author-duplicated · `k9jec`](../screens/dialogs/author.webp) / [author-delete · `PRwzg`](../screens/dialogs/author.webp) |
| UC-C10 | `.ffx` preset を選択レイヤーへ実行 | 接続 | [workspace-success · `OBM6m`](../screens/dock/workspace.webp) |
| UC-C11 | `.jsx` script preset 実行 | 接続 | [local-review · `XkFyl`](../screens/dock/local.webp) |
| UC-C12 | footage preset 実行（PNG sequence 含む） | なし | [author-footage-applied · `hN7l5`](../screens/dialogs/author.webp) |
| UC-C13 | `.aex` plugin preset 実行 | なし | [author-plugin-applied · `S75ZB5`](../screens/dialogs/author.webp) |
| UC-C14 | 実行失敗時の構造化エラー（alert 非モーダル） | 一部 | [workspace-failure · `O2g9Dc`](../screens/dock/workspace.webp) |
| UC-C15 | preset asset 欠落時の検出 | 一部 | [local-missing · `eWzsj`](../screens/dock/local.webp) |
| UC-C16 | 破損 presets.json で起動・編集 | 一部 | [browser-error · `pN63p`](../screens/dialogs/browser.webp) |
| UC-C17 | preset catalog browser（list/icon・検索・group 展開・hover actions） | 一部 | [browser-main · `j4eg6M`](../screens/dialogs/browser.webp) / [browser-icons · `t5VST`](../screens/dialogs/browser.webp) |
| UC-D01 | Add Widget dialog：検索・カテゴリ・view 切替・追加 | なし | [layout-add · `PKDAU`](../screens/dock/layout.webp) |
| UC-D02 | easing：カーブ編集 → AE 選択キーフレームへ apply | 一部 | [easing-applied · `g1LQW`](../screens/dock/easing.webp) |
| UC-D03 | easing：loop mode・複数セグメント・label colors | なし | [easing-label-swatches · `x8pw1`](../screens/cep/curves.webp) / [loop-applied · `QyFwo`](../screens/cep/curves.webp) |
| UC-D04 | easing：clipboard（copy/paste keyframe values） | なし | [easing-clipboard-captured · `umA2K`](../screens/cep/curves.webp) |
| UC-D05 | align：選択レイヤー整列/分布 | 一部 | [align-distribute · `JuNGt`](../screens/dock/align.webp) |
| UC-D06 | anchor-point：9 方向 + apply all/comp | 一部 | [align-anchor · `oQVAq`](../screens/dock/align.webp) |
| UC-D07 | info widget：comp/project 情報表示 | 接続 | [comp-info · `bRHO5`](../screens/cep/geometry.webp) |
| UC-D08 | font-viewer：フォント一覧・選択テキストへ適用 | なし | [fonts-variants · `o45lW`](../screens/cep/fonts.webp) |
| UC-D09 | directory-browser：遷移・filter・選択・preset 実行 | なし | [directory-filters · `FC2jd`](../screens/cep/directory.webp) |
| UC-D10 | menu/quick-actions：クイック実行 | 一部 | [quick-use · `G3VjZm`](../screens/dock/quick.webp) |
| UC-D11 | widget state 永続化（widgets/state/*.json） | 一部 | [grid-production-shell · `ePMFX`](../screens/cep/grid.webp) |
| UC-D12 | 破損 widgets.json で起動・編集 | 一部 | [読み込み失敗 `EF13P` → 再読込 `CoLBF` → 編集を止めてプリセットを使う `c5XWs`](../screens/cep/repair.webp) |
| UC-E01 | 言語切替 → 全 surface 反映 → reload 後維持 | 一部 | [settings-japanese · `htgBe`](../screens/dock/settings.webp) |
| UC-E02 | 外観色変更（accent/text/widget/panel）→ live → reload 維持 | 一部 | [settings-custom · `AGCw2`](../screens/dock/settings.webp) |
| UC-E03 | theme tokens 編集（Apply/Export/Import/reset） | 一部 | [settings-colors · `XhQR8`](../screens/dock/settings.webp) |
| UC-E04 | support root 変更 → relocation/copy/delete → 全パネル reload | 一部 | [pref-copy · `aZwz8`](../screens/dialogs/preferences.webp) / [pref-original · `DTSXv`](../screens/dialogs/preferences.webp) |
| UC-E05 | preset/script/plugin root 変更 | 一部 | [pref-paths · `b0qDI`](../screens/dialogs/preferences.webp) |
| UC-E06 | workspace backup export → 別状態で import | 一部 | [recovery-import-copy · `TMp5n`](../screens/dock/recovery.webp) |
| UC-E07 | update channel 変更 + check now | 一部 | [update-channels · `g8LmM6`](../screens/dialogs/preferences.webp) / [update-checking · `HBzWr`](../screens/dialogs/preferences.webp) |
| UC-E08 | feedback 送信 | 一部 | [pref-feedback · `d88oO`](../screens/dialogs/preferences.webp) |
| UC-E09 | inputs toggle（anchor/alignment gesture） | 一部 | [settings-appearance · `Htphh`](../screens/dock/settings.webp) |
| UC-E10 | settings 保存失敗 → dialog alert 表示・データ非破壊 | 一部 | [recovery-settings-conflict · `LdkSF`](../screens/dock/recovery.webp) |
| UC-E11 | theme.css surface 間同時書込の直列化 | 一部 | 対象外：書き込みの直列化 |
| UC-F01 | preset library：検索・view 切替・download → local catalog | 一部 | [online-registered · `b7Izb`](../screens/dock/online.webp) |
| UC-F02 | notification center：list/detail/既読/sync | 接続 | [notification-mark-read · `bJdDu`](../screens/cep/online.webp) / [notification-mark-unread · `e889u`](../screens/cep/online.webp) |
| UC-F03 | offline/degraded → core 機能継続 | 一部 | [online-offline · `TwcYI`](../screens/dock/online.webp) |
| UC-F04 | update feed 確認 | 一部 | [recovery-update-verify · `A3trL`](../screens/dock/recovery.webp) |
| UC-F05 | notification feed 確認 | 接続 | [notifications-items · `aR5PS`](../screens/cep/online.webp) |
| UC-G01 | debug console：ログ集約・filter・eval・clear | 開発 | [shell-debug · `fNzXL`](../screens/cep/shell.webp) |
| UC-G02 | console reopen で replay | 開発 | [shell-debug · `fNzXL`](../screens/cep/shell.webp) |
| UC-G03 | operation worker verify（spawn→accept→result→exit） | 一部 | 対象外：プロセス間の検証 |
| UC-G04 | panel surface の unhandled error が console に出る | 開発 | [shell-debug-filter · `NXF48`](../screens/cep/shell.webp) |
| UC-H01 | host context 取得（getHostContext/ping） | 開発 | [workspace-missing-target · `RGhfH`](../screens/dock/workspace.webp) |
| UC-H02 | 複数機能連続操作（preset 作成→配置→実行→保存→reload→再実行） | 一部 | [local-reuse-credits · `lUHNK`](../screens/dock/local.webp) |
| UC-H03 | 日本語 IME ON/OFF でのテキスト入力 | 一部 | [pref-feedback · `d88oO`](../screens/dialogs/preferences.webp) |
| UC-H04 | 日本語・空白・記号・長いパスでの preset/設定 | 一部 | [pref-paths · `b0qDI`](../screens/dialogs/preferences.webp) |
| UC-H05 | 表示倍率 100/125/150%・4K でのレイアウト | 一部 | [workspace-compact · `OlGS2`](../screens/dock/workspace.webp) |
| UC-H06 | AE 2026 / 1 世代前での smoke | 未接 | 対象外：ホスト版の互換試験 |
| UC-H07 | 未署名 worker の Windows SmartScreen/SAC 観察 | 一部 | 対象外：OS の保護警告 |
| UC-H08 | ZXP インストール → 起動 | 未接 | [導入 · `r0LAEe`](../screens/pages/getTyPlus.webp) |
| UC-H09 | 更新上書き → ユーザーデータ保持 → 旧版復旧 | 一部 | [recovery-update-repair · `Gzdk8`](../screens/dock/recovery.webp) |
| UC-H10 | 30 分/2 時間の耐久（メモリ・CPU・ログ） | なし | 対象外：長時間負荷 |
| UC-I01 | 破損 workspace-N.json 起動（D-09） | 一部 | [restore-corrupt · `P7Rdv`](../screens/cep/grid.webp) |
| UC-I02 | 破損 widgets.json 起動・編集（D-10） | 一部 | [元の設定を上書きしない `QCtCP`](../screens/cep/repair.webp) |
| UC-I03 | 権限不足ディレクトリでの保存（D-12） | 一部 | [pref-reload · `sPeT5`](../screens/dialogs/preferences.webp) |
| UC-I04 | theme.css 破損で起動 | 一部 | [recovery-damaged · `LthIc`](../screens/dock/recovery.webp) |
| UC-I05 | settings/app.json 破損で起動 | 接続 | [recovery-restore-previous · `M8QrL`](../screens/dock/recovery.webp) |
| UC-I06 | surface teardown/reload 連続（10 回） | 一部 | 対象外：破棄・再生成の反復試験 |
| UC-I07 | AE 強制終了後の再起動 → 状態復元 | 未接 | [layout-reopened · `Gyu4t`](../screens/dock/layout.webp) |
| UC-I08 | preset scan timeout/大量ファイル | 一部 | [検索中 `RjF7R`](../screens/dialogs/browser.webp) / [部分結果を保って再試行 `AHtGe` → `HU39h`](../screens/cep/repair.webp) |
| UC-J01 | 初めて使う：インストール→起動→onboarding→preset 取込→最初の preset 実行 | 一部 | [local-apply-opening · `w6hT3Q`](../screens/dock/local.webp) |
| UC-J02 | preset を作って使う：作成→配置→実行→編集→削除 | 一部 | [author-create · `dt6ST`](../screens/dialogs/author.webp) / [author-edit · `i6EYxj`](../screens/dialogs/author.webp) / [author-delete · `PRwzg`](../screens/dialogs/author.webp) |
| UC-J03 | レイアウトを作る：widget 追加→tile 配置→背景→snapshot→reload 復元 | 一部 | [layout-reopened · `Gyu4t`](../screens/dock/layout.webp) |
| UC-J04 | 外観を整える：Style/Tokens/Grid/言語変更→live 反映→reload 維持 | 一部 | [settings-custom · `AGCw2`](../screens/dock/settings.webp) |
| UC-J05 | トラブルから復旧：破損検知→backup import→動作確認 | 一部 | [recovery-import-copy · `TMp5n`](../screens/dock/recovery.webp) |
| UC-J06 | preset を渡す/受け取る：export→別環境 import→実行 | 一部 | [recovery-missing-dependency · `n498f`](../screens/dock/recovery.webp) |
| UC-J07 | 日常業務：quick-actions/menu から preset 連続実行 | 一部 | [quick-use · `G3VjZm`](../screens/dock/quick.webp) |
| UC-J08 | 実プリセットpack：階層group・サムネイル・.ffx実行 | 一部 | [groups-scan · `aJp3p`](../screens/dialogs/groups.webp) / [groups-locked · `H81COl`](../screens/dialogs/groups.webp) |

## ドックの状態別 ID

| 状態 | Pen ID | 論理幅 × 高さ |
| --- | --- | ---: |
| workspace-compact | [`OlGS2`](../screens/dock/workspace.webp) | 240 × 480 |
| workspace-standard | [`xr31L`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-wide | [`Aq019`](../screens/dock/workspace.webp) | 600 × 480 |
| workspace-first-run | [`iodSv`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-switch-face | [`JjJgg`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-search-many | [`BQZfy`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-search-empty | [`ajdqW`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-menu | [`Plsil`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-japanese | [`KVhZl`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-apply | [`V12Ju`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-pending | [`SvxTy`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-success | [`OBM6m`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-failure | [`O2g9Dc`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-missing-target | [`RGhfH`](../screens/dock/workspace.webp) | 360 × 480 |
| workspace-focus | [`ibp7d`](../screens/dock/workspace.webp) | 360 × 480 |
| layout-compact | [`iFcOg`](../screens/dock/layout.webp) | 240 × 480 |
| layout-move-before | [`b0wlV8`](../screens/dock/layout.webp) | 360 × 480 |
| layout-wide | [`x14nS0`](../screens/dock/layout.webp) | 600 × 480 |
| layout-move-resize | [`E5uRyZ`](../screens/dock/layout.webp) | 360 × 480 |
| layout-add | [`PKDAU`](../screens/dock/layout.webp) | 360 × 480 |
| layout-actions | [`s5p1N`](../screens/dock/layout.webp) | 360 × 480 |
| layout-move-face | [`JYRpo`](../screens/dock/layout.webp) | 360 × 480 |
| layout-remove | [`zVlHy`](../screens/dock/layout.webp) | 360 × 480 |
| layout-snapshot | [`X0wTc`](../screens/dock/layout.webp) | 360 × 480 |
| layout-snapshot-stale | [`Oa5hx`](../screens/dock/layout.webp) | 360 × 480 |
| layout-reopened | [`Gyu4t`](../screens/dock/layout.webp) | 360 × 480 |
| layout-group-locked | [`gYbnb`](../screens/dock/layout.webp) | 360 × 480 |
| layout-undo-redo | [`A4nXn9`](../screens/dock/layout.webp) | 360 × 480 |
| layout-transferred | [`QPNRx`](../screens/dock/layout.webp) | 360 × 480 |
| local-compact | [`U7Ljin`](../screens/dock/local.webp) | 240 × 480 |
| local-search | [`wDqy5`](../screens/dock/local.webp) | 360 × 480 |
| local-wide | [`xPfAT`](../screens/dock/local.webp) | 600 × 480 |
| local-import | [`LSFLE`](../screens/dock/local.webp) | 360 × 480 |
| local-organize | [`i1tDH9`](../screens/dock/local.webp) | 360 × 480 |
| local-place | [`j1F7z`](../screens/dock/local.webp) | 360 × 480 |
| local-apply-opening | [`w6hT3Q`](../screens/dock/local.webp) | 360 × 480 |
| local-reuse-credits | [`lUHNK`](../screens/dock/local.webp) | 360 × 480 |
| local-missing | [`eWzsj`](../screens/dock/local.webp) | 360 × 480 |
| local-review | [`XkFyl`](../screens/dock/local.webp) | 360 × 480 |
| local-remove | [`P459mb`](../screens/dock/local.webp) | 360 × 480 |
| online-search | [`L2pfy3`](../screens/dock/online.webp) | 360 × 480 |
| online-inspect | [`H3j75a`](../screens/dock/online.webp) | 360 × 480 |
| online-progress | [`tYjvV`](../screens/dock/online.webp) | 360 × 480 |
| online-offline | [`TwcYI`](../screens/dock/online.webp) | 360 × 480 |
| online-downloaded | [`zkZwD`](../screens/dock/online.webp) | 360 × 480 |
| online-registered | [`b7Izb`](../screens/dock/online.webp) | 360 × 480 |
| online-placed | [`VGPDT`](../screens/dock/online.webp) | 360 × 480 |
| online-update | [`l4i2Bd`](../screens/dock/online.webp) | 360 × 480 |
| online-revoked | [`G3soZ`](../screens/dock/online.webp) | 360 × 480 |
| online-file-types | [`BVnzk`](../screens/dock/online.webp) | 360 × 480 |
| online-transfer-cancelled | [`zcMNa`](../screens/dock/online.webp) | 360 × 480 |
| fade-compact | [`qdTaK`](../screens/dock/fade.webp) | 240 × 480 |
| fade-input | [`H661wE`](../screens/dock/fade.webp) | 360 × 480 |
| fade-wide | [`t97Ait`](../screens/dock/fade.webp) | 600 × 480 |
| fade-no-target | [`dA3xi`](../screens/dock/fade.webp) | 360 × 480 |
| fade-preview | [`hR15f`](../screens/dock/fade.webp) | 360 × 480 |
| fade-applied | [`Z8x6P`](../screens/dock/fade.webp) | 360 × 480 |
| fade-save | [`ERkU8`](../screens/dock/fade.webp) | 360 × 480 |
| fade-reuse | [`r2yKjS`](../screens/dock/fade.webp) | 360 × 480 |
| fade-stale | [`UaoeL`](../screens/dock/fade.webp) | 360 × 480 |
| fade-pending | [`E8DP8E`](../screens/dock/fade.webp) | 360 × 480 |
| fade-partial | [`UUL0T`](../screens/dock/fade.webp) | 360 × 480 |
| easing-selection | [`FFvl1`](../screens/dock/easing.webp) | 360 × 480 |
| easing-captured | [`Wha3Q`](../screens/dock/easing.webp) | 360 × 480 |
| easing-edit | [`GuNy0`](../screens/dock/easing.webp) | 360 × 480 |
| easing-target | [`YSYOx`](../screens/dock/easing.webp) | 360 × 480 |
| easing-reset-cancel | [`RkDH7`](../screens/dock/easing.webp) | 360 × 480 |
| easing-applied | [`g1LQW`](../screens/dock/easing.webp) | 360 × 480 |
| easing-save | [`xPTGu`](../screens/dock/easing.webp) | 360 × 480 |
| easing-invalid | [`zOtKw`](../screens/dock/easing.webp) | 360 × 480 |
| align-position | [`VobLf`](../screens/dock/align.webp) | 360 × 480 |
| align-distribute | [`JuNGt`](../screens/dock/align.webp) | 360 × 480 |
| align-anchor | [`oQVAq`](../screens/dock/align.webp) | 360 × 480 |
| align-locked | [`eoVzK`](../screens/dock/align.webp) | 360 × 480 |
| align-slide-in | [`nQhYn`](../screens/dock/align.webp) | 360 × 480 |
| align-slide-out | [`p3AN0M`](../screens/dock/align.webp) | 360 × 480 |
| align-space-in | [`EnCQ5`](../screens/dock/align.webp) | 360 × 480 |
| align-space-out | [`NL7na`](../screens/dock/align.webp) | 360 × 480 |
| align-trim-out | [`UDJ6Q`](../screens/dock/align.webp) | 360 × 480 |
| quick-search | [`g7EsN`](../screens/dock/quick.webp) | 360 × 480 |
| quick-review | [`Wd77l`](../screens/dock/quick.webp) | 360 × 480 |
| quick-use | [`G3VjZm`](../screens/dock/quick.webp) | 360 × 480 |
| quick-menu | [`l3Oikn`](../screens/dock/quick.webp) | 360 × 480 |
| quick-remember | [`H2xAZk`](../screens/dock/quick.webp) | 360 × 480 |
| quick-recall | [`bVuE7`](../screens/dock/quick.webp) | 360 × 480 |
| quick-missing | [`p6eqv`](../screens/dock/quick.webp) | 360 × 480 |
| quick-no-results | [`vvMkP`](../screens/dock/quick.webp) | 360 × 480 |
| quick-unavailable | [`l2pJ3B`](../screens/dock/quick.webp) | 360 × 480 |
| settings-appearance | [`Htphh`](../screens/dock/settings.webp) | 360 × 480 |
| settings-light | [`Q3Dje`](../screens/dock/settings.webp) | 360 × 480 |
| settings-custom | [`AGCw2`](../screens/dock/settings.webp) | 360 × 480 |
| settings-japanese | [`htgBe`](../screens/dock/settings.webp) | 240 × 480 |
| settings-storage | [`slaD7`](../screens/dock/settings.webp) | 360 × 480 |
| settings-density | [`kNb4T`](../screens/dock/settings.webp) | 360 × 480 |
| settings-colors | [`XhQR8`](../screens/dock/settings.webp) | 360 × 480 |
| settings-feedback | [`zQW0g`](../screens/dock/settings.webp) | 360 × 480 |
| recovery-settings-conflict | [`LdkSF`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-restore-previous | [`M8QrL`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-damaged | [`LthIc`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-transfer | [`efInW`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-timeout | [`tgoIl`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-export | [`cADPc`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-missing-dependency | [`n498f`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-import-copy | [`TMp5n`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-update-verify | [`A3trL`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-update-reject | [`e5vXc`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-update-reserve | [`pdLRq`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-update-hold | [`Dw6pE`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-update-switched | [`S0E8gy`](../screens/dock/recovery.webp) | 360 × 480 |
| recovery-update-repair | [`Gzdk8`](../screens/dock/recovery.webp) | 360 × 480 |
