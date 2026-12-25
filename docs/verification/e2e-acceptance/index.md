# E2E 受入体系（Issue #108）

> **証跡ライフサイクル注記（#1049）**: 本書が参照する生の実行 artifact（`run.json`、スクリーンショット PNG、session dump、ae-diagnostics bundle 等の ephemeral 証跡）は #1049 で tracked tree から削除済み。削除前の内容は commit `35559378` の同パスで `git show 35559378:<path>` により参照できる。PASS/FAIL/BLOCKED の判定と観測値の正本は本書の記述である。

このディレクトリは、ty-plus の全機能を対象とする体系的な E2E 受入の正本である。個別 Issue 対応型の Device Gate（`docs/verification/r0-device-gate.md`）を置き換えるものではなく、そのシナリオを含めて全機能へ拡張した上位の受入体系として運用する。

## 構成

| ファイル | 内容 |
| --- | --- |
| `feature-inventory.md` | ユーザーが触れる全 surface・機能・操作経路の棚卸し。永続化先と AE 側効果を各操作に対応付ける |
| `use-case-matrix.md` | ユースケース対応表。機能単位ではなく「ユーザーが達成したい一連の作業」単位で定義し、検証手段・OS・状態を管理する |
| `results/` | 実行記録。1 回の実行 = 1 ファイル（`<date>-<host>-<build>.md`）。証跡 JSON/PNG 等の生 artifact は ephemeral であり、#1049 以降 tracked tree にはコミットしない（過去分は commit `35559378` を参照） |

関連する既存の正本:

- `docs/verification/r0-device-gate.md` — R0 実機ゲート（D-01〜D-20, W-01〜W-05）。本体系の UC から参照・包含する
- `docs/user-guide/verification-checklist.md` — 販売品質チェックリスト（項目レベルの手動確認項目）
- `src/shared/scenario/` — Gherkin シナリオ仕様と `real_ae_e2e` evidence level の契約（runner は本体系のハーネスが担う）
- `docs/user-guide/verification/verification-matrix.md` — 2026-06 実機検証の ID 付き結果表（フォーマットの先例）

## 判定ルール

- **PASS にしてよいのは成果物を確認した場合だけ**。画面表示・モック・内部 API の成功だけでは PASS にしない。各 UC の「確認対象」列が求める永続化ファイル・AE 状態・生成物の実在を証跡として残す。
- 状態の値: `未実施` / `自動PASS` / `自動FAIL` / `手動PASS` / `手動FAIL` / `BLOCKED`（理由必須）/ `対象外`（理由必須）。
- 未実施・未確認を PASS にしない。FAIL は Issue 化して追跡する。
- 各結果には Build（commit SHA・bundle flavor）・Host（AE/OS バージョン）・実行日時・証跡パスを記録する。

## 既知の保証境界

PASS は「その build・host・sandbox 条件で確認対象の成果物が実在した」ことだけを意味する。次の境界を越える保証は本体系の結果からは導かない。

### CEPHtmlEngine クラッシュ（ae-a8n#483 系）

Windows AE2027 で `dialog-settings` surface の CEPHtmlEngine が spawn 直後に libcef.dll（Chromium 99.2.15.0）でクラッシュする事象を観測済み（0xc000041d / 0xc0000005、dump 解析で RIP=libcef+0x582d3ad・反復フレームによる深い再帰＝スタック枯渇の形）。原因は未確定であり、bundle 版・managed root・CEF profile・launch params・manifest のいずれにも非依存であることを除外実験で確認したが、残るトリガー条件は未同定。

macOS AE2027 の dev-0140 包括 e2e（全 suite 連続実行、`results/2026-12-01-device-macos-ae2027-dev-0140/`）では本クラッシュは**未再現**である。ただし未再現は原因確定を意味しない。本体系の PASS が保証するのは「実行したケースが通った経路」の範囲に限られ、未踏の surface・タイミング・ホスト状態での CEPHtmlEngine 安定性は保証しない。

最終 SHA `cd0d0c5a` での Windows AE2027 再検証（`results/2026-12-01-device-windows-ae2027-dev-0140/`）では本クラッシュが**再現**した。`dialog-settings` / `dialog-preset-add*` / `dialog-*-preset` 等の pooled dialog surface が spawn 時に libcef+0x582d3ad で落ち、当該 surface が live にならない。settings UC-E01 通過後の UC-E02 open 試行とクラッシュ時刻が一致し、再現性あり。dialog 非依存ケースは全て PASS で、dialog 依存ケースのみが本欠陥で FAIL/BLOCKED となる。原因は未確定のまま（製品/ホストスタックの欠陥として扱い、環境起因とは断定しない）。

### SKIP / 未実施 / 部分PASS

`use-case-matrix.md` に残る項目は本体系の PASS に含まれない。特に widget fixture 未 mount による SKIP（UC-D07, UC-D11 on AE2027 dev-0140）と、live gateway を要する download leg（UC-F01）は未検証のまま記録する。

### snapshot 資源の上限

named snapshot は `MAX_SNAPSHOTS = 10`、undo cache stack は `MAX_STACK_SIZE = 30` で頭打ちになる。ハーネス側も sandbox コピーと managed-root snapshot orphan を毎実行 prune する（#868, #864）。異常終了・連続実行での無制限蓄積はこの二重の bound で抑止するが、OS クラッシュ等プロセス外の要因は対象外。

### LogBus retention

shared-log retention の書き込みは timeout 延長ではなく収束まで retry する（#866）。収束しない場合は FAIL/BLOCKED として記録され、PASS にはならない。

### sandbox integrity

`sandbox-integrity.json` の `cleanAfterRepair: false` の実行は実ユーザーデータへの影響が残るため PASS 扱いしない。

## 実行方法

自動化ハーネスは `scripts/verify/acceptance/` にある。前提: 対象ビルドが CEP extensions にインストール済みで、After Effects が起動していること。パネルが開いていない場合でも `--ensure-panels` を付けると、ハーネスが ae-a8n の in-AE dispatcher 経由で AE へ attach し、Window メニューコマンド（先頭パネル）と `requestOpenExtension`（残り）でパネルを自律的に開く。dispatcher の導入は `ae-a8n dispatcher prepare` + `ae-a8n startup install`（`a8n-dispatcher.jsx` が `<AE>/Scripts/Startup` に置かれ、AE 起動時に自己活性化。heartbeat は `~/.ae-a8n/dispatcher`）。Windows ではこの dispatcher 経路が唯一の attach 手段である。フラグなしでは従来どおり live surface が無ければ即座に失敗する。

**AE 2027 の dispatcher heartbeat 回帰（2026-12 観測）**: native modal dialog（Crash Repair / Script Alert 系 `#32770`）が開いている間、`app.scheduleTask` の繰り返しタスクが AE 27 では例外もなく停止し、heartbeat が modal が閉じても復帰しない。対処として `~/.ae-a8n/dispatcher/a8n-host.js` に watchdog（`__a8nEnsureDispatcherTask` + pending flag + 30/60/90/120s の one-shot 再登録）を patch して運用した。`ae-a8n prepare` は同ファイルを再生成するため patch は揮発する。上流 ae-a8n 0.7.0 にも同修正は無く、Windows 実機 evidence も未整備のため恒久対応は upstream 側の課題として残る（[ae-a8n#672](https://github.com/ido-bata/ae-a8n/issues/672) に観測と回避策を記録）。modal が滞留したまま suite を流すと dispatcher が死んで全ケースが BLOCKED になるので、実行前に modal が無いことを確認すること。

```sh
# dev build の例。managed root は AE インストール内の ty-plus-init.json から自動検出する
bun run scripts/verify/acceptance/run.ts \
  --extension-dir "$HOME/Library/Application Support/Adobe/CEP/extensions/app.ty-plus.dev" \
  --suite smoke

# 別の場所へインストールした場合は --managed-root / --extension-dir を明示する
# 証跡は既定で .tmp/e2e/<timestamp>/ へ出力される（ephemeral、commit しない）。
# --out は repo の .tmp/ 配下の別スクラッチ dir への退避専用。
# runner が作成前に強制する（docs/verification/ 等の tracked path は拒否、#1049）。
```

実行結果の要約は `results/` 配下へ `<date>-<host>-<build>.md` として記録し、`use-case-matrix.md` の状態列を更新する。生の JSON/PNG 証跡は ephemeral artifact として tracked tree に残さない（#1049）。

### データ隔離（sandbox モード・既定）

ハーネスは既定で **sandbox モード** で動作し、実ユーザーデータを一切変更しない。

1. live AE が解決する実 managed root（`ty-plus-init.json` の `supportRoot` 配下）を検出し、全量を OS temp 配下へコピーする。
2. sandbox 側の `settings/app.json` / `paths.json` の絶対パスを書き換え、catalog fixture（`dg-*` preset 等）を sandbox 内に再 seed する。
3. `ty-plus-init.json` の `supportRoot` を sandbox へ向け、全 surface を reload する。panel-1 の accent sentinel（`#e2b701`）で sandbox 解決を probe する。probe 失敗・パネル未検出など locator 書換後のあらゆる失敗では locator を即座に復元する。
4. suite は sandbox root に対して実行される（`run.json` の `managedRoot` が sandbox、`realManagedRoot` が実 root）。
5. 終了時（成功・失敗・中断を問わず `finally`）に locator を復元し、reload 後に実 root を backup manifest と byte 比較する。差分は repair し、再検証して `sandbox-integrity.json` に記録する。
6. 中断・クラッシュで locator が sandbox を指したまま残った場合、次回実行時に state file（`ty-plus-e2e-sandbox-state.json`）から `recoverInterruptedSandbox` が復旧する。

例外的に実 root へ直接書き込む検証が必要な場合のみ `--no-sandbox` を明示する（その場合も各ケースの `withManagedRootSnapshot` による snapshot/restore は有効）。

sandbox が有効な実行では、`run.json` の `sandbox.integrity` に `driftBeforeRepair` / `filesRepaired` / `cleanAfterRepair` が記録される。`cleanAfterRepair: true` でない場合は実ユーザーデータへの影響が残っているため、結果を PASS 扱いせず原因を調査する。

## 更新ルール

- 機能追加・仕様変更があったら `feature-inventory.md` と `use-case-matrix.md` を同じ変更で更新する。
- 発見した欠陥は Issue 化し、修正・回帰テスト・レビューを経て `release-0-10-2` へ統合する。統合後に該当 UC の再実行で状態を更新する。
- 自動化できない項目は手動検証として管理し、未実施・失敗・成功を区別する。
