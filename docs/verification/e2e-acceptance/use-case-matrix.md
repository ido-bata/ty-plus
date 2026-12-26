# ユースケース対応表

> **証跡ライフサイクル注記（#1049）**: 本書が参照する生の実行 artifact（`run.json`、スクリーンショット PNG、session dump、ae-diagnostics bundle 等の ephemeral 証跡）は #1049 で tracked tree から削除済み。削除前の内容は commit `35559378` の同パスで `git show 35559378:<path>` により参照できる。PASS/FAIL/BLOCKED の判定と観測値の正本は本書の記述である。

v0.14.0 の公開受入は `41c4db41` から開始します。以下の実機結果は各行の実行環境と候補に適用し、署名済み最終候補の実機結果は [v0.14.0 検証記録](../release-candidate-0-14-0.md) と [#1057](https://github.com/ido-bata/ty-plus/issues/1057) で照合します。

機能単位ではなく「ユーザーが達成したい一連の作業」単位で定義する。各 UC の確認対象は、画面表示ではなく成果物・AE 状態・永続化データを原則とする。状態の値と判定ルールは `index.md` を参照。

凡例: 自動化 = `auto`（`scripts/verify/acceptance` で実行可能）/ `semi`（CDP 操作 + 一部手動）/ `manual`（実機手動）。OS = `mac`/`win`/`both`。状態は `未実施` を初期値とし、実行記録（`results/`）と同期して更新する。

## A. 起動・初期化

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-A01 | 初回起動 → onboarding 10 ステップ完了 → workspace 表示 | managed root 生成、`settings/app.json`、`workspaces/workspace-1.json`、`presets.json`、panel DOM | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/onboarding/run.json ; #784 |
| UC-A02 | 既存データでの起動 → layout/settings/theme 復元 | workspace-N.json・app.json・theme.css の内容が起動後 UI に反映 | auto | both | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | results/2026-11-15-device-windows-ae2027-dev-smoke-run.json / results/macos-ae2026-dev/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/smoke/run.json |
| UC-A03 | panel-1〜5 の開閉と独立性 | 各 panel が別 surface として応答、layout が panel 毎に独立 | auto | both | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | results/2026-11-15-device-windows-ae2027-dev-smoke-run.json / results/macos-ae2026-dev/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/smoke/run.json |
| UC-A04 | AE 再起動をまたぐ host bundle 常駐/self-heal | `$.global.__TY_PLUS_HOST__` contract、worker verify ok | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-11-15-device-macos-ae2026-dev-extended.md / results/2026-11-15-device-windows-ae2027-dev-extended/host/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/host/run.json / #107修正済(PR #116) |
| UC-A05 | パネルを閉じて再度開く（10 回連続）| クラッシュなし、状態保持 | semi | both | 未実施 | |

## B. ワークスペース操作

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-B01 | preset を tile として配置（toolbar/catalog/drag）| workspace-N.json の gridCells に追加、tile DOM | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。作成dialog経路のみ。catalog/drag は未カバー) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json (UC-J02) / results/2026-11-15-device-macos-ae2026-dev-journey/run.json |
| UC-B02 | widget を Add Widget dialog から追加 | widgets.json record、tile 描画、layout reload | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json / results/2026-11-16-device-macos-ae2026-dev-workspace-sandbox/run.json |
| UC-B03 | tile 移動・リサイズ・削除・複製 | workspace-N.json の座標/サイズ更新、DOM 反映 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。移動+リサイズ。削除・複製は未カバー) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json ; #786 |
| UC-B04 | grid 設定（cell/gap/radius）変更 → live 反映 → reload 後維持 | theme.css `--ty-ws-*`、app.json `workspace.grid`、computed style、実セルサイズ | auto | both | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #95 / results/2026-11-15-device-windows-ae2027-dev-smoke-run.json / results/macos-ae2026-dev/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/smoke/run.json |
| UC-B05 | レイアウトスナップショット保存→変更→復元→削除 | snapshots.json、全パネル layout 復元 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json / results/2026-11-16-device-macos-ae2026-dev-workspace-sandbox/run.json |
| UC-B06 | Undo/Redo | 操作の巻き戻し/やり直しが layout に反映 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。widget tile move の undo/redo) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json ; #786, #882 |
| UC-B07 | 複数パネル間の preset 配置移動 | workspacePanels roster、対象 panel の tile | semi | both | 未実施 | |
| UC-B08 | 背景エディタで color/pattern/image レイヤー編集 | background-N.json、panel 背景描画 | semi | both | 未実施 | |
| UC-B09 | ControlPanel collapse/向き/位置変更 → reload 後維持 | panels/panel-N.json | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。collapse state) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json ; #786 |
| UC-B10 | Layout Lock widget で編集ロック | gesture が効かないこと、widget state | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json ; #786 |
| UC-B11 | 破損 workspace-N.json で起動・編集 | 既存データを消さない、空 layout 化しない | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。起動側のみ。編集 gesture は未カバー) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json (UC-I01) |

## C. プリセット

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-C01 | Local preset 作成（path 指定）→ presets.json + tile | presets.json record、dialog 閉鎖、tile 配置 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。missing asset 拒否・footage 推論・duplicate path → distinct record) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785 |
| UC-C02 | Group preset 作成（folder 走査・icon rules） | groups.json/presets.json、group tile、メンバー展開 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。folder scan→presets.json+groups.json+group tile+catalog 展開) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785 |
| UC-C03 | Animation preset 作成（`.ffx` + AE save dialog） | .ffx ファイル生成、presets.json、tile | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。.ffx 未検出時の Create 拒否 + host no-selection guard) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785 |
| UC-C04 | Code preset 作成（Script/Expression） | .jsx 生成、presets.json | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。panel 作成 script→.jsx on disk+catalog record) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785 |
| UC-C05 | Layer/Comp preset 作成 | scriptRoot 配下ファイル、presets.json（失敗時の壊れた record 非残留も確認） | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。AE-state 整合 outcome・失敗時 ghost record 非残留) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785。guide既知の macOS 作成失敗事例は本 build では再現せず |
| UC-C06 | Footage/Import preset 作成・実行 | presets.json、AE への footage 追加 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。両 dialog で record 生成、footage は AE へ import) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785 |
| UC-C07 | Easing preset 作成（カーブ→`.jsx`） | .jsx 生成、presets.json | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。cubic-bezier→.jsx under scriptRoot+data.easing record) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun2/run.json ; #785 |
| UC-C08 | preset 編集（名前/説明/icon/メンバー） | presets.json 更新、tile/一覧反映 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。group edit: member list/Run/rename + preset edit rename round-trip) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/preset-create-rerun3/run.json ; #785 |
| UC-C09 | preset 複製・削除 | presets.json、workspace/group/search から消える | semi | both | 未実施（部分: journeys UC-J02 delete-attempt は host confirm gate まで確認） | results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json |
| UC-C10 | `.ffx` preset を選択レイヤーへ実行 | AE Effect Controls/レイヤーに効果適用 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #10 D-06 / results/2026-12-01-device-macos-ae2027-dev-0140/journey/run.json / results/2026-11-15-device-macos-ae2026-dev-journey/run.json |
| UC-C11 | `.jsx` script preset 実行 | AE 側の実行結果（例: レイヤー/テキスト変化）| semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #10 D-05 / results/2026-12-01-device-macos-ae2027-dev-0140/journey/run.json / results/2026-11-15-device-macos-ae2026-dev-journey/run.json |
| UC-C12 | footage preset 実行（PNG sequence 含む）| AE project への import | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。dialog 作成→実行→AE import) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json / results/2026-11-16-device-macos-ae2026-dev-workspace-sandbox/run.json |
| UC-C13 | `.aex` plugin preset 実行 | matchName で effect 適用 | manual | both | 未実施 | |
| UC-C14 | 実行失敗時の構造化エラー（alert 非モーダル）| モーダルでなく通知/エラー表示、AE 非ブロック | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。asset 欠落 preset の run 失敗が modal なく通知) / win:未実施 | #72 / results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json / results/2026-11-16-device-macos-ae2026-dev-workspace-sandbox/run.json |
| UC-C15 | preset asset 欠落時の検出 | verifyPresetAsset の typed failure、起動時 stale 検査 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/catalog/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/catalog/run.json |
| UC-C16 | 破損 presets.json で起動・編集 | 既存 record を消さない | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/resilience/run.json |
| UC-C17 | preset catalog browser（list/icon・検索・group 展開・hover actions）| DOM 状態、実行/編集/削除の動作 | semi | both | 未実施（部分: journeys UC-J08 で grouped catalog・member 展開・実行を確認。検索・hover actions は未カバー） | results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json |

## D. ウィジェット

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-D01 | Add Widget dialog：検索・カテゴリ・view 切替・追加 | widgets.json、対象 panel の tile | auto | both | 未実施（部分: workspace UC-B02 で Add Widget dialog からの tile 追加を確認。検索・カテゴリ・view 切替は未カバー） | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json |
| UC-D02 | easing：カーブ編集 → AE 選択キーフレームへ apply | AE keyframe influence/speed 変化 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。空選択 notice 経路) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json ; #786。実 keyframe apply は未カバー |
| UC-D03 | easing：loop mode・複数セグメント・label colors | AE keyframe/label 変化 | semi | both | 未実施 | |
| UC-D04 | easing：clipboard（copy/paste keyframe values）| clipboard.json、AE 値反映 | semi | both | 未実施 | |
| UC-D05 | align：選択レイヤー整列/分布 | AE レイヤー位置変化 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。align-left) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json ; #786 |
| UC-D06 | anchor-point：9 方向 + apply all/comp | AE anchor point/position 変化 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。top-left) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json ; #786 |
| UC-D07 | info widget：comp/project 情報表示 | DOM 内容が AE 状態と一致 | auto | both | mac:未実施(AE2027 dev-0140@6ac4db15 で SKIP: info widget が panel-1 に未 mount。fixture seed が必要) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json |
| UC-D08 | font-viewer：フォント一覧・選択テキストへ適用 | font 一覧取得、AE text font 変化 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。一覧+search filter。テキスト適用は未カバー) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json ; #786 |
| UC-D09 | directory-browser：遷移・filter・選択・preset 実行 | DOM、選択ファイルの preset 実行 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。open/search/遷移/選択。preset 実行は未カバー) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json ; #784 / #786 |
| UC-D10 | menu/quick-actions：クイック実行 | preset 実行結果 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #125修正済 / #786ケース追加 / results/2026-12-01-device-macos-ae2027-dev-0140/workspace/run.json / results/2026-11-16-device-macos-ae2026-dev-workspace-sandbox/run.json |
| UC-D11 | widget state 永続化（widgets/state/*.json）| reload 後の widget 状態復元 | auto | both | mac:自動PASS(AE2026, 2026-11-15) / mac(AE2027 dev-0140@6ac4db15):未実施(SKIP: easing widget が panel-1 に未 mount。fixture seed が必要) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/widgets/run.json / results/2026-11-15-device-macos-ae2026-dev-extended.md / results/2026-11-15-device-windows-ae2027-dev-rerun/widgets/run.json |
| UC-D12 | 破損 widgets.json で起動・編集 | 既存 record 非破壊 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json（UC-I02 alias） / results/2026-11-15-device-macos-ae2026-dev-extended.md |

## E. 設定

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-E01 | 言語切替 → 全 surface 反映 → reload 後維持 | ui.json locale、`documentElement.lang`、文言 DOM | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。app.json 経路 + Settings ListSelect UI 経路) / win:自動PASS（#121 修正・#122 merge 後の build で確認）| results/2026-12-01-device-macos-ae2027-dev-0140/settings/run.json / results/2026-11-15-device-macos-ae2026-dev-extended.md / results/2026-11-15-device-windows-ae2027-dev-rerun3/settings/run.json |
| UC-E02 | 外観色変更（accent/text/widget/panel）→ live → reload 維持 | app.json `ui.*`、theme.css token、computed style | auto | both | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15。smoke app.json 経路 + Settings ColorField/RangeField UI 経路) | #94 / results/2026-11-15-device-windows-ae2027-dev-smoke-run.json / results/macos-ae2026-dev/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/settings/run.json |
| UC-E03 | theme tokens 編集（Apply/Export/Import/reset）| theme.css、export/import round-trip | semi | both | 未実施 | #91 |
| UC-E04 | support root 変更 → relocation/copy/delete → 全パネル reload | app.json paths、managed root 移動、layout 復元 | semi | both | 未実施 | |
| UC-E05 | preset/script/plugin root 変更 | app.json paths、preset scan 反映 | semi | both | 未実施 | |
| UC-E06 | workspace backup export → 別状態で import | bundle JSON、settings/presets/theme/layouts/backgrounds 復元 | semi | both | 未実施 | |
| UC-E07 | update channel 変更 + check now | app.json、releases 参照、UI 表示 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。channel 変更の app.json 永続化 + Updates surface の feed check 終端状態) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #784 / results/2026-12-01-device-macos-ae2027-dev-0140/online/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-E08 | feedback 送信 | GitHub issue URL が事前入力で開く | manual | both | 未実施 | |
| UC-E09 | inputs toggle（anchor/alignment gesture）| app.json gestures、gesture 動作 | semi | both | 未実施 | |
| UC-E10 | settings 保存失敗 → dialog alert 表示・データ非破壊 | role=alert、app.json byte-identical | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | results/2026-12-01-device-macos-ae2027-dev-0140/settings/run.json ; #96, #10 D-12, #783 |
| UC-E11 | theme.css surface 間同時書込の直列化 | 最終 theme.css が両変更を含む | semi | both | 未実施 | #106 |

## F. オンライン/通知

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-F01 | preset library：検索・view 切替・download → local catalog | catalog DOM、download 完了、presets.json 反映 | semi | both | mac:部分PASS(AE2027 dev-0140@6ac4db15。browse chrome/検索 field/view 切替/degraded empty state。download→catalog leg は live gateway 要) / win:部分PASS(AE2027 dev-0140@4e6c7ae3・online suite で browse chrome PASS。download→install→AE実行 leg は case 自動化済み・GUI session 障害で未実施) | guide既知: 「Download complete」だが file 未保存の報告あり, #784 / results/2026-12-01-device-macos-ae2027-dev-0140/online/run.json ; download→install→AE実行 leg は online suite の UC-F01 case で自動化済み(1061@3fd9b059/4e6c7ae3)。win: browse PASS(4e6c7ae3・online suite)、download leg は devnode GUI session 障害で未実施 results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-F02 | notification center：list/detail/既読/sync | cache/notifications.json、DOM | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。seeded list→detail auto-mark read→toggle 永続化) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #784 / results/2026-12-01-device-macos-ae2027-dev-0140/online/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-F03 | offline/degraded → core 機能継続 | gateway なしで workspace/preset が動く | semi | both | 未実施 | #10 D-15, online-degraded.feature |
| UC-F04 | update feed 確認 | releases API 結果表示 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。feed check が終端 status に到達) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #10 D-13, #784 / results/2026-12-01-device-macos-ae2027-dev-0140/online/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-F05 | notification feed 確認 | 公式通知表示 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15。empty cache → remote sync → items or empty に settle) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #10 D-14, #784 / results/2026-12-01-device-macos-ae2027-dev-0140/online/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |

## G. デバッグ・診断

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-G01 | debug console：ログ集約・filter・eval・clear | debug-console DOM、eval 結果、clear 同期 | auto | both | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #10 D-07, W-03 / #786 eval/filter/clear拡張 / results/2026-11-15-device-windows-ae2027-dev-smoke-run.json / results/macos-ae2026-dev/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/smoke/run.json |
| UC-G02 | console reopen で replay | 過去ログ表示 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/debug/run.json / results/2026-11-15-device-macos-ae2026-dev-extended.md / results/2026-11-15-device-windows-ae2027-dev-rerun/debug/run.json |
| UC-G03 | operation worker verify（spawn→accept→result→exit）| verify JSON（rowCount/exit code）| auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/debug/run.json / results/2026-11-15-device-macos-ae2026-dev-extended.md / results/2026-11-15-device-windows-ae2027-dev-extended/debug/run.json |
| UC-G04 | panel surface の unhandled error が console に出る | #71/#69/#67 系の回帰観測 | auto | both | 未実施 | #71,#69,#67 |

## H. ホスト・AE 連携・環境

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-H01 | host context 取得（getHostContext/ping）| host 応答、app.version | auto | both | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | results/2026-11-15-device-windows-ae2027-dev-smoke-run.json / results/macos-ae2026-dev/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/smoke/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/smoke/run.json |
| UC-H02 | 複数機能連続操作（preset 作成→配置→実行→保存→reload→再実行）| 各段階の永続化 + AE 状態 | semi | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | ユーザー作業単位 / results/2026-12-01-device-macos-ae2027-dev-0140/journey/run.json / results/2026-11-15-device-macos-ae2026-dev-journey/run.json |
| UC-H03 | 日本語 IME ON/OFF でのテキスト入力 | IME 変換中の入力破壊なし | manual | both | 未実施 | |
| UC-H04 | 日本語・空白・記号・長いパスでの preset/設定 | パス解決・書込成功 | semi | both | 未実施 | |
| UC-H05 | 表示倍率 100/125/150%・4K でのレイアウト | 崩れなし | manual | win主 | 未実施 | |
| UC-H06 | AE 2026 / 1 世代前での smoke | boot + preset 実行 | semi | both | 未実施 | |
| UC-H07 | 未署名 worker の Windows SmartScreen/SAC 観察 | D-18〜D-20 の観察記録 | manual | win | 未実施 | #10 |
| UC-H08 | ZXP インストール → 起動 | D-20 | manual | both | 未実施 | #32 |
| UC-H09 | 更新上書き → ユーザーデータ保持 → 旧版復旧 | D-16/D-17 | semi | both | 未実施 | #10 |
| UC-H10 | 30 分/2 時間の耐久（メモリ・CPU・ログ）| リークなし | manual | both | 未実施 | checklist §27 |

## I. 異常系・復旧（#10 D-xx を包含）

| ID | ユースケース | 主な確認対象 | 自動化 | OS | 状態 | 証跡/Issue |
| --- | --- | --- | --- | --- | --- | --- |
| UC-I01 | 破損 workspace-N.json 起動（D-09）| 既存データ非破壊 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json / results/2026-11-15-device-windows-ae2027-dev-rerun/resilience/run.json |
| UC-I02 | 破損 widgets.json 起動・編集（D-10）| 同上 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/resilience/run.json |
| UC-I03 | 権限不足ディレクトリでの保存（D-12）| 失敗可視化 + 非破壊 | auto | both | 未実施 | |
| UC-I04 | theme.css 破損で起動 | fallback/復旧、他設定への影響 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json / results/2026-11-15-device-windows-ae2027-dev-rerun/resilience/run.json |
| UC-I05 | settings/app.json 破損で起動 | defaults への安全な退避 or 復旧 | auto | both | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | results/2026-12-01-device-macos-ae2027-dev-0140/resilience/run.json / results/2026-11-15-device-windows-ae2027-dev-extended/resilience/run.json |
| UC-I06 | surface teardown/reload 連続（10 回）| CEPHtmlEngine crash なし | semi | both | 未実施 | #71, W-04 |
| UC-I07 | AE 強制終了後の再起動 → 状態復元 | 未保存操作の扱い、データ整合 | manual | both | 未実施 | |
| UC-I08 | preset scan timeout/大量ファイル | presetScan 設定、UI 応答 | semi | both | 未実施 | |

## J. ユーザー作業単位（複合ジャーニー）

機能横断の「ユーザーがやりたいこと」単位。個別 UC の連鎖として評価する。

| ID | ジャーニー | 構成 UC | 状態 |
| --- | --- | --- | --- |
| UC-J01 | 初めて使う：インストール→起動→onboarding→preset 取込→最初の preset 実行 | A01, C10/C11 | 未実施（部分: UC-A01 onboarding PASS、UC-J08 実 pack 実行 PASS。通しの単一ジャーニーとしては未実施） results/2026-12-01-device-macos-ae2027-dev-0140/onboarding/run.json / results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json |
| UC-J02 | preset を作って使う：作成→配置→実行→編集→削除 | C01-C09, B01, C10 | mac:自動PASS(AE2027 dev-0140@6ac4db15。create→place→run→edit→delete-attempt) / win:FAIL(AE2027 dev-0140@4e6c7ae3。journey本体はPASS、delete の host confirm modal(#32770)が間欠的に未出現。evalScript bridge健全を計測済み、ae-a8n#483系のhost modal render flakeとして記録) results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-J03 | レイアウトを作る：widget 追加→tile 配置→背景→snapshot→reload 復元 | B02,B03,B05,B08,B09,D01 | mac:自動PASS(AE2027 dev-0140@6ac4db15。widget+tile+snapshot→reload→restore。背景エディタ B08 は未カバー) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-J04 | 外観を整える：Style/Tokens/Grid/言語変更→live 反映→reload 維持 | E01-E03,B04 | mac:自動PASS(AE2027 dev-0140@6ac4db15。accent/grid/locale→live→reload) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-J05 | トラブルから復旧：破損検知→backup import→動作確認 | I01-I05,E06 | mac:自動PASS(AE2027 dev-0140@6ac4db15。backup export→corrupt→boot fallback→import restore) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-J06 | preset を渡す/受け取る：export→別環境 import→実行 | E06,C10 | mac:自動PASS(AE2027 dev-0140@6ac4db15。export bundle→catalog wipe→import→AE 実行) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-J07 | 日常業務：quick-actions/menu から preset 連続実行 | D10,C10 | mac:自動PASS(AE2027 dev-0140@6ac4db15。script→ffx 連続実行) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
| UC-J08 | 実プリセットpack：階層group・サムネイル・.ffx実行 | C10,C11,B01 | mac:自動PASS(AE2027 dev-0140@6ac4db15。69 presets/22 groups seed、grouped catalog・sibling thumbnails・.ffx 実行) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) results/2026-12-01-device-macos-ae2027-dev-0140/journeys/run.json / results/2026-12-24-device-windows-ae2027-dev-0140.md |
