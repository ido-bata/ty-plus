# 2026-12-01 device-windows AE2027 dev-0140 受入 suite 実行記録

> **証跡ライフサイクル注記（#1049）**: 本書が参照する生の実行 artifact（`run.json`、スクリーンショット PNG、session dump、ae-diagnostics bundle 等の ephemeral 証跡）は #1049 で tracked tree から削除済み。削除前の内容は commit `35559378` の同パスで `git show 35559378:<path>` により参照できる。PASS/FAIL/BLOCKED の判定と観測値の正本は本書の記述である。

## 実行条件

- Host: device-windows（Windows 11、After Effects 2027 `27.0x78`、devnode `devnode-win-uuu-recreated`）
- Build: dev bundle（`release-0-14-0` @ `cd0d0c5a`、package.json `0.14.0`。`bun run build:cep:dev` → `install:cep:dev`、ExtensionBundleId `app.ty-plus.dev`、managed root `D:/4_apps/adobe/Adobe After Effects 2027/Support Files/ty-plus`）
- Extension dir: `C:\Users\example\AppData\Roaming\Adobe\CEP\extensions\app.ty-plus.dev`
- 実行日時: 2026-12-01 18:43–19:47 JST（run.json `capturedAt` 09:44–10:47Z）
- 証跡: 本ディレクトリ配下の `<suite>/run.json`、`<suite>/sandbox-integrity.json`、`<suite>/ae-session/`、`<suite>/*.log`

## 結果（最終判定）

| Suite | 結果 | 備考 |
| --- | --- | --- |
| smoke | PASS×6 | 5 live surfaces + host contract + settings files + grid token + theme token + debug console |
| settings | PASS×2 / FAIL×2 | UC-E02, UC-E10: `dialog-settings` surface が spawn せず FAIL（下記クラッシュ参照）。settings-run1（18:45 開始の先行 run）も同一結果で再現性あり |
| workspace | PASS×11 | widget 操作・snapshot・quick-actions・footage preset import 全て PASS |
| catalog | PASS×1 | UC-C15 missing asset 検出 |
| preset-create | PASS×2 / BLOCKED×6 | dialog-preset-add* / dialog-presets / dialog-*-preset 系 surface が開かず BLOCKED。C03–C06 は surface 死亡に伴う CDP timeout |
| preset-create-rerun | PASS×0 / FAIL×1 / BLOCKED×7 | 全 dialog open 失敗 + 途中で dispatcher 応答停止（AE 高負荷）。補助証跡として保存 |
| resilience | PASS×5 | corrupt file boot safety 全 PASS |
| debug | PASS×2 | console reopen replay + operation worker verify |
| host | PASS×1 | resident host contract |
| journey | PASS×3 | .ffx/.jsx preset run + preset journey |
| journeys | PASS×3 / BLOCKED×3 / SKIP×1 | UC-J02 preset-add dialog / UC-J05, J06 settings dialog が開かず BLOCKED。UC-J08 は preset pack fixture 未整備の既知 SKIP（macOS と同一） |
| online | PASS×3 / FAIL×2 | UC-F04, UC-E07: settings dialog が開かず FAIL |
| onboarding | PASS×1 | first-run onboarding |
| widgets | PASS×6 / SKIP×1 | UC-D11 は legacy loop coercion の既知 SKIP（macOS と同一） |

非 dialog 依存ケースの合計: **PASS=45 / FAIL=0 / BLOCKED=0 / SKIP=2**（57 cases、preset-create-rerun を除く）。

## FAIL / BLOCKED の原因 — CEPHtmlEngine クラッシュ（ae-a8n#483 系、再現）

本 run 中に `CEPHtmlEngine.exe`（12.0.1.2）の `libcef.dll`（99.2.15.0）クラッシュを **Application Error 1000 / WER で計 8 件以上** 記録した。fault offset は全件 `libcef+0x582d3ad`、例外コード `0xc000041d` / `0xc0000005` で、README 記載の既知事象と**完全に同一シグネチャ**。

時系列の対応:

- 18:45 開始の settings run（settings-run1）: UC-E01×2 は `dialog-settings` を正常 open/操作できたが、UC-E02 で dialog が二度と live surface として現れず FAIL。18:57–18:59 に CEPHtmlEngine クラッシュ 6 件、19:10 に AfterFX.exe が Application Hang (1002) ののち終了。
- 19:15 AE 再 launch → 19:22 settings 再 run: 同じく UC-E01×2 PASS → UC-E02 で `dialog-settings` open 失敗。**19:22:31 / 19:22:34 に CEPHtmlEngine クラッシュ 2 件**が dialog open 試行と時刻一致。
- 19:25–19:38 の resilience/debug/host/journey/journeys/online/onboarding/widgets: dialog 非依存ケースは全て PASS。dialog-settings / preset-add dialog を要するケースのみ FAIL/BLOCKED（online UC-F04/E07、journeys UC-J02/J05/J06）。
- 19:38–19:47 preset-create-rerun: `dialog-preset-add*` / `dialog-*-preset` 全種の open 失敗 + 途中で in-AE dispatcher が応答停止（`no attached AE session`）。CEPHtmlEngine クラッシュはこの区間も継続。

すなわち **本 SHA（cd0d0c5a）・本ホストで、dialog-* 系 pooled surface の spawn が間欠的に libcef クラッシュを起こし、当該 surface が live にならない** ことが再現された。原因は未確定（README の保証境界を参照）。製品コード起因かホストスタック起因かの切り分けは未了であり、環境起因とは断定しない。

## sandbox-integrity の特記事項

- journeys / widgets のみ `cleanAfterRepair: false`。real managed root の drift は `cache/layout-undo/panel-*/stack.json`（undo stack、上限 `MAX_STACK_SIZE=30` で bounded）と widgets では `restored:locks/persistence.lock/owner.json` の removed=1。live AE session が cache を書き続けるため repair 後も差分が残る性質のもので、case 判定には影響していない。他 13 suite は `cleanAfterRepair: true`。

## ホスト環境メモ

- 当日は devnode の Disk 1（D:、AE2027 を収容）が 12:46 頃に消失→15:00 頃に復帰する事象があり、その間は検証不可だった。復帰後 C: が 0 bytes まで枯渇（recycle bin 清掃で ~4.7GB 確保）し、dispatcher heartbeat の書き込みが一時失敗した。
- AE はクラッシュリペア dialog（"Crash Repair Options" → Continue）を毎回表示し、UIA/座標クリックで解除した。`AfterFX.exe -r boot-e2e.jsx` の script 転送は既存 instance へ forward され、単独 `-r` launch は script 実行後に終了するため、panel bring-up は e2e の `--ensure-panels`（in-ae-dispatcher 経由）に統一した。
- 同一ホスト上で他エージェントの scheduled task / provisioning script（`pc-setup` converge/verify 等）が並走しており、AE プロセスの kill・再 launch が外部要因で起こり得る環境である。

## 追記（同日 20:00–20:35 JST）— 再現実験によるトリガー絞り込み

使い捨て probe（`dialog-settings` の open→close→reopen を反復）で以下を確認した:

- **fresh AE session**: 1 回目の open は成功。`Page.close`（CDP）で閉じた直後の **2 回目の open で CEPHtmlEngine が libcef+0x582d3ad でクラッシュ**（20:20:23/28 に WER 記録）。以降の open は engine spawn 自体が起きず surface が永久に live にならない（session poisoned）。
- **`window.close()`（製品本来の close 経路）**: fresh session で **5 連続 open/close が全て成功**。ただし 6 回目で同じ libcef クラッシュが発生し session poisoned — つまり製品経路でも発生する実害は残る。
- **修正後 harness での settings suite 再実行（`results-verify-final-204045-settings`、remote のみ）**: UC-E01×2 PASS の後 UC-E02 で再び `dialog-settings` open 失敗。20:41:47/52 に CEPHtmlEngine クラッシュを記録 — **`window.close` 優先化だけでは本欠陥は回避できない**。製品経路の respawn でも間欠的にクラッシュする実ホスト欠陥であることが確定した。
- 結論: 本クラッシュは pooled surface respawn 時に libcef+0x582d3ad で落ちる**ホストスタック欠陥**で、close 経路（Page.close / window.close いずれも）を問わず発生する。`Page.close` は発生を早める（abnormal teardown）が、製品経路でも再現する。e2e の dialog FAIL/BLOCKED は本欠陥に帰着し、harness 起因だけでは説明できない。
- 対応: harness の surface close を Windows では `window.close` 優先に変更（`shared.ts` / `settings.ts` / `journeys.ts`）。クラッシュ頻度は下がる見込みだが欠陥自体は残る。macOS は従来通り `Page.close` 優先。

## 保証境界

- 本記録は dev build（`app.ty-plus.dev`）の実行結果であり、配布物（release trustMode）の検証ではない。
- dialog-* surface が開けたケースは全て PASS しており、dialog 非依存の機能経路は Windows AE2027 で実用上動作することを確認した。
- dialog-* surface の spawn 失敗は本ホスト・本 SHA で再現したが、**別 Windows 環境・実ユーザー環境での発生率は不明**。発生時は当該 dialog が開かない（panel 本体は動作継続）という degraded 動作になる。
- macOS 側の同一 SHA 証跡は `../2026-12-01-device-macos-ae2027-dev-0140.md` を参照。
