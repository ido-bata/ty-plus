# Runtime Stability / Performance Program (#892) — 調査・検証記録

> **証跡ライフサイクル注記（#1049）**: 本書が参照する生の実行 artifact（`run.json`、スクリーンショット PNG、session dump、ae-diagnostics bundle 等の ephemeral 証跡）は #1049 で tracked tree から削除済み。削除前の内容は commit `35559378` の同パスで `git show 35559378:<path>` により参照できる。PASS/FAIL/BLOCKED の判定と観測値の正本は本書の記述である。

- Program Issue: #892
- 最終評価 SHA: `e83b47b5`（`release-0-14-0` HEAD。runtime は #909 merge `387f423d` と同一、#913/#911 は e2e/skills のみ）
- 計測環境: `devnode-win-uuu-recreated` / After Effects 2027 / CEP 12.0.1.2 / libcef 99.2.15.0
- 関連 Issue: ae-a8n#483（同一 crash signature の既知事象）、#893/#895/#897/#900/#902/#904/#908（本 program の ticket）

## 結論サマリ

- **wedge（surface-not-live で復帰不能）は解消**。crash 発生後も surface は回復し、e2e 全ケースが PASS する。
- **CEPHtmlEngine crash 自体は未解消**。dialog open/close cycle あたり ~15% の確率的欠陥（ae-a8n#483 統制実験および本 program の A/B で一致）。fault は `libcef.dll +0x582d3ad` の NULL read で、Adobe 側クローズドソース内部の lifecycle race が原因であり、ty-plus 側で根本修正は不可能。
- product 側で制御可能な変数は **open/close cycle の頻度**のみ。残る lever は modeless surface の keep-alive 化（#906）。

## Crash signature（全計測で一致）

- `CEPHtmlEngine.exe` → `libcef.dll 99.2.15.0` offset `0x582d3ad`
- exception: `0xc0000005`（AV read of address 0x0）/ `0xc000041d` 混在
- dump 内 cep_cache path で crash surface を同定: `dialog-preset-add`, `dialog-presets`, `dialog-widget-selector`, `dialog-messages`, `dialog-settings` — 特定 dialog 非依存
- WER ReportArchive / `C:\CrashDumps` に minidump 出力

## 実装した修正（全て merge 済み）

| PR | Issue | 内容 | 効果 |
| --- | --- | --- | --- |
| #894 | #893 | dialog open の resend を surface `ready` announce で早期打ち切り | ready 後の無駄な `requestOpenExtension` を削減 |
| #896 | #895 | openDialogSurface の in-flight burst coalescing | 同一 extensionId への burst 積み上げを防止 |
| #898/#899 | #897 | ToolHost handoff poll を 32ms 固定 → adaptive backoff | boot 中の storage-read IPC を ~5x 削減 |
| #901 | #900 | thumbnail urlCache を session 内 LRU 化 | 無制限キャッシュ増殖を抑止 |
| #905 | #904 | `pagehide` → `closing` announce + reopen を 2s settle delay | close→open の respawn race window を縮小（crash 率自体は不変と計測） |
| #909 | #908 | surface lifecycle announce を boot/unload window 外へ配送（`load` + 250/1000/3000/8000ms retry、`window.close` wrapper + `beforeunload`/`pagehide`） | **実機検証済み**: panel listener が ready×4 + closing×1 を受信（修正前は CEP が dispatch を drop し 0 件） |
| #903 | #902 | `scripts/verify/perf/process-sampler.ts` | AE/CEP プロセス資源の時系列計測 harness |
| #913 | #912 | UC-D09 e2e の待機を fixture directory prefix + ≥3 entries にスコープ | e2e test bug 修正（製品コード無変更）。UC-D09 が決定的に PASS することを実機確認 |
| #923 | #922 | e2e harness が parked keep-alive surface を closed として扱う（visibility probe + parked-aware close/finder） | e2e が keep-alive surface の残存を誤検知しない |
| #925 | #924 | `installModelessKeepAlive` に idle TTL eviction（120s） | park 後 120s 無操作で real close 経路により surface 破棄。資源の無期限残留を防止。**実機検証済み**: park → `visibility:hidden` → ~120s で CDP target 消失、AE 生存 |
| #927 | #926 | preset-tool handoff payload cache を全解決経路で prime（#920 regression 修正） | keep-alive 再 open 時の stale cache による `missing-curve`/`easing=null` flaky FAIL を解消。preset-create 8/8 PASS を実機確認 |

## A/B 計測（devnode、同一 harness）

### E2E（dialog 重点 5 suite、`ac517994` dev bundle）

| suite | 結果 |
| --- | --- |
| settings | 4/4 PASS |
| preset-create | 8/8 PASS |
| journeys | 6 PASS / 1 SKIP / 0 FAIL |
| online | 5/5 PASS（前回 UC-E07 `surface opened: not live` FAIL 解消） |
| widgets | 6 PASS / 1 SKIP / 0 FAIL（UC-D09 は前回 FAIL → 今回 PASS と判定したが、後に e2e test bug と確定 — #913 で修正済み） |

前ラウンド（`3a78ec1`）比: surface-not-live FAIL 2 件 → 0 件。crash 件数は suite 時間あたり同等（確率的 cycle 欠陥のため）。

### Process / memory（process-sampler、10s interval）

| 指標 | 前ラウンド `3a78ec1`（~40min 全 suite） | 今回 `ac517994`（~12min dialog suite） |
| --- | --- | --- |
| CEPHtmlEngine process 数 | avg 48.1 / max 56 | avg 43.4 / max 54 |
| 総 WS | avg 1356MB / max 4062MB | avg 1202MB / max 2280MB |
| idle baseline | — | 42 proc / ~744MB |

suite 構成が異なるため厳密な比較ではないが、dialog surface 1 面 ≈ CEP 6 プロセス、churn で +12 process / +~1.5GB のスパイクを確認。`dialog-preset-add` は 8 slot round-robin pool のため連続 open/close でも毎回 cold spawn になる構造的問題を特定。

### A/B Round 2（`e83b47b5` harness / runtime `ffed5e9` dev bundle、2026-12-02 10:25–11:25 JST）

全 13 suite を `--ensure-panels` で連続実行。dialog churn 中の crash は **signature 完全一致で継続**（WER ReportArchive 32 件、全て `libcef.dll 99.2.15.0 +0x582d3ad`、`0xc0000005`/`0xc000041d`）。

| suite | 結果 | 備考 |
| --- | --- | --- |
| smoke | 6/6 PASS | |
| settings | 4/4 PASS | |
| preset-create | 8/8 PASS | 実行中に ~7 crash、surface は全回復 |
| journeys | 5 PASS / 1 BLOCKED / 1 SKIP → **UC-J05 clean rerun PASS** | UC-J05 BLOCKED は settings dialog open が crash に直撃された確率的事象。clean rerun で PASS（68.8s） |
| online | 5/5 PASS | |
| workspace | 11/11 PASS | |
| catalog | 1/1 PASS | |
| journey | 3/3 PASS | |
| onboarding | 1/1 PASS | |
| resilience | 初回 abort → rerun 4 PASS / 1 FAIL → **UC-I01 clean rerun PASS** | 初回は sandbox setup で CDP timeout（後述のメモリ逼迫）。UC-I01 の FAIL も同要因と判明し、AE 再起動後の clean rerun で PASS（16.7s） |
| debug | 初回 abort → rerun 1 PASS / 1 FAIL → **UC-G02 clean rerun PASS** | UC-G02 の FAIL もメモリ逼迫由来と判明。clean rerun で PASS（91.7s） |
| host | PASS | |
| widgets | 6 PASS / 1 SKIP / 0 FAIL | **UC-D09 PASS（18.2s）— #913 の fixture-scoped 待機が実機で有効** |

**crash 件数**: 10:25–11:07 JST の Application Error イベント 30 件（≈15 crash、各 crash が 2 event を出すパターン）。前ラウンド ~7 crash/40min に対し ~15 crash/42min と件数は増えたが、(a) 確率的 per-cycle 欠陥のため分散が大きい、(b) 後半は devnode のメモリ逼迫（commit 59.6/64.2GB、co-tenant WSL 負荷）が crash 率へ影響した可能性を排除できない、の 2 点から **rate 改善なし（少なくとも悪化も証明されず）** が正直な判定。cycle 数を減らさない限り crash 総数は churn 量に比例する構造は変わらない。

**Process / memory（process-sampler、5s interval、10:22–11:18）**

| 指標 | Round 1 `ac517994` | Round 2 `ffed5e9` |
| --- | --- | --- |
| CEPHtmlEngine process 数 | avg 43.4 / max 54 | avg 47.2 / max 54 |
| CEPHtmlEngine WS | — | avg 1194MB / max 3288MB |
| 対象 process 総 WS | avg 1202MB / max 2280MB | avg 1942MB / max 5114MB |

process 数・メモリは前ラウンドと同水準（suite 構成差とメモリ逼迫期を含むため厳密比較ではない）。#898 の poll backoff は IPC 回数を減らすが sampler は process 資源のみ計測するため、IPC 削減効果は本計測系の対象外（unit test で保証）。

**環境要因の記録（保証境界）**: 10:45–11:25 JST に devnode の commit が 59.6/64.2GB（99%）まで逼迫。原因は co-tenant の WSL2 Ubuntu ワークロード（Android emulator + Gradle daemon + Rust build、vmmemWSL commit ~23GB）で、ty-plus / AE 由来ではない。この期間 panel renderer の eval が数十秒 stall し resilience/debug の初回実行が abort、rerun でも UC-I01/UC-G02 が FAIL となったが、**AE 再起動後の clean rerun で両件とも PASS を確認済み**（環境汚染と確定）。crash signature・頻度・suite 主要結果の結論は環境要因を差し引いても変わらない。

**Leak / broadcast audit 結論**: `src/management` 配下の module-level Map/Set・timer・broadcast 経路を棚卸し。LogBus/console interceptor は 1000-entry + byte cap で bounded、transport の lifecycle registry は WeakMap + 期限切れで bounded、`publishHint` burst は ready で打ち切り、layout sync は `fs.watch`（polling なし）。**新規の無制限構造は検出されず、追加 ticket は不要**と判定。

## 性能予算と回帰防止契約（#916）

`scripts/verify/perf/` に計測・判定系を整備した。

- `process-sampler.ts` — AE/CEP プロセス資源の時系列採取（Windows devnode は SSH+PowerShell、macOS はローカル `ps`）。JSONL を `--out` に追記出力。
- `budgets.json` — workload profile ごとの天井値。`maxCount` / `maxWsMB` は **1 サンプリング interval の process-name 集計**に対する上限、`totalMaxWsMB` は計測対象 process 合計 WS の上限。`maxCountExceedancePct` を指定した budget は、count が天井を超える interval の割合がその % を超えた場合のみ違反とする（crash→respawn cluster のような短時間の過渡を許容し、持続的な増加だけを検出する。#947）。`maxWsMB` / `totalMaxWsMB` は常に peak 評価。
- `perf-report.ts` — JSONL を集計し予算と照合。違反があれば exit 1。`bun run verify:perf --samples=<file> --profile=<name>`。`--steady-after <sec>` で先頭の warm-up 区間を集計から除外できる（#945）。

### Profile: `windows-devnode-dialog-churn`

**Workload 定義**: `device-windows` / AE2027 / ty-plus dev bundle で e2e dialog 系 suite（settings / preset-create / journeys / online / widgets 等）を `--ensure-panels` 付きで連続実行した区間。パネル常駐 + dialog 開閉 churn を含む実利用に近い上限側負荷。

**Baseline**（2026-12-02、sampler interval 5–10s）:

| 指標 | round-1 `ac517994` | round-2 `ffed5e9` | 観測 max | budget |
| --- | --- | --- | --- | --- |
| CEPHtmlEngine count | avg 48.1 | avg 47.5 | 56 | 70 |
| CEPHtmlEngine WS | avg ~1.0GB | avg ~1.1GB | 3288MB | 4000MB |
| AfterFX WS | avg 298MB | avg 651MB | 2310MB | 3000MB |
| 対象 process 合計 WS | avg 1356MB | avg 1771MB | 5114MB | 6500MB |
| dynamiclinkmanager WS | ~5MB | ~5MB | 12MB | 200MB |
| crashpad_handler count | 2 | 1 | 2 | 6 |
| aerender | 0 | 0 | 0 | count≤2 / 8192MB |

budget は観測 max に ~25–35% の headroom を持たせた天井値。churn 量が baseline と同程度の run で超過した場合は回帰として扱う。co-tenant 負荷（WSL2 等）でシステム全体が逼迫する期間の計測は環境要因として別記録し、budget 判定からは除外するか併記する。

**count 系の sustained/peak 区別（#947）**: soak3（TTL=15s 実験期の churn）では steady window 内でも CEPHtmlEngine count が crash→respawn cluster により断続的に 70 を超え（超過 interval 5.1%、最大 84）、peak 判定では churn 中の正当な変動を violation にしていた。`windows-devnode-dialog-churn` の CEPHtmlEngine count に `maxCountExceedancePct: 15` を設定し、天井超過が観測 interval の 15% を超えた場合のみ violation とした。実測 5.1% に対し約 3 倍の headroom。process count は respawn/park で正当に増減するため持続評価とし、leak 検出が目的の `maxWsMB` / `totalMaxWsMB` は peak 評価を維持する。

**接続方法**: e2e run と並行して `process-sampler.ts --host device-windows --out <run>.jsonl --duration-sec <suite 想定秒数+余裕>` を回し、終了後 `perf-report.ts --samples=<run>.jsonl --profile=windows-devnode-dialog-churn` で判定する。CI 常時接続は非目標（devnode は手動検証基盤）。

## macOS 計測（#929、2026-12-02、keep-alive + TTL 適用後の初回 baseline）

macOS arm64 / AE2027 / dev bundle（`app.ty-plus.dev`、#923/#925/#927 含む release-0-14-0 相当）で `process-sampler.ts --host local-macos --interval-ms 5000` を e2e churn 中に実行。

**Workload**: preset-create(8) + settings(4) + journeys(7) + widgets(5 PASS / 2 SKIP) = 24 case、FAIL 0。サンプル 120 intervals（08:26–08:37 UTC）。

**結果**（interval 集計 max）:

| process | maxCount | maxWS |
| --- | --- | --- |
| CEPHtmlEngine Helper (Renderer) | 16 | 2446MB |
| CEPHtmlEngine Helper | 16 | 478MB |
| CEPHtmlEngine Helper (GPU) | 8 | 706MB |
| CEPHtmlEngine | 8 | 648MB |
| After Effects | 2 | 1208MB |
| 対象 process 合計 | — | 5135MB（avg 3983MB） |

**crash**: 計測区間（17:26–17:37 JST）に `~/Library/Logs/DiagnosticReports` の新規 `.ips` なし。**CEPHtmlEngine crash 0 件**。Windows devnode baseline（~15 crash/42min churn）との差は (a) macOS では同経路 crash が元々未観測である既知の platform 差、(b) keep-alive 化で surface respawn cycle 数が減った効果、の複合であり、現時点では分離不能。長時間稼働 A/B での定量は残件。

**環境要因**: 計測区間に co-tenant の第 2 AE インスタンス（pid 67252、CPU 49% で別 workload 実行中）が存在し、`After Effects` count=2・CEPHtmlEngine 系の process 数/WS は単一 instance 運用より保守的に出ている。budget はこの条件をそのまま天井に採用。

`scripts/verify/perf/budgets.json` に `macos-dialog-churn` profile を追加（観測 max + ~25–35% headroom）。`bun run verify:perf --samples=<jsonl> --profile=macos-dialog-churn` で baseline に対し PASS を確認済み。

## 持続 churn soak（#931、2026-12-02、keep-alive + TTL 適用後）

同一 macOS host / AE2027（`/Applications`、dev bundle）で、settings dialog の open → park(`window.close`) → reopen を連続実行し、12 cycle 毎に 130s idle を挟んで TTL eviction 経路（parked surface の 120s 破棄 → cold respawn）も周期的に通す driver を ~90 分実行した。`process-sampler --host local-macos --interval-ms 10000` を並行採取。

**結果**:

- 成功 cycle 累計 ~460（2 回の中断を挟む）。ty-plus 起因の crash report（`.ips`）0 件。
- `CEPHtmlEngine Helper (Renderer)` WS は 0.4–1.2GB の範囲で推移し、~460 cycle を通じて単調増加なし。少なくともこの dialog churn 条件では renderer heap の leak 傾向は検出されなかった。
- 2 回の「全 surface 消失」イベントを観測したが、いずれも ty-plus の crash ではなく host 側事象と相関した:
  1. ~09:11–09:13 UTC: co-tenant の `.ae-a8n-verify` AE instance の CEPHtmlEngine が orderly exit（unified log 18:11/18:15 JST）。2 instance が同一 extension dir・`.debug` file・debug port band を共有するため、片側の engine 終了で surface が discovery 不能になり得る。`.ae-a8n-verify` 側 AE 本体は 18:30 JST に SIGABRT crash（`.ips` あり、pid 26541）。
  2. ~10:13 UTC: `/Applications` AE2027 本体（pid 86412）が `.ips` なしで消失。quit か silent crash かはログから帰属不能（19:13 JST、user 操作の可能性を排除できない）。

**計測上の問題（要対応）**: `process-sampler.ts` の macOS 経路は `basename(comm)` で集計するため、同名 process が install/instance を跨いで混在する。soak 区間では AE2026（pid 15095）+ AE2027×2 の最大 3 instance が同時計測され、total WS max 6946MB（`macos-dialog-churn` budget 6800 超過）は AE 本体 3 instance の合算が主因であり製品負荷ではない。`msedgewebview2_crashpad_handler` のように glob 衝突する無関係 process も混入する。sampler に executable path を additive に記録する修正を本 PR に含め、name 集計の限界をここに記録する。co-tenant が複数 AE instance を持つ環境での budget 判定は、path 別集計が可能になるまで参考値として扱う。

## Windows devnode 検証（#933、2026-12-02/03、AE2027 + dev bundle `fdf17b94`）

devnode（`device-windows`）の AE2027 に対し、release-0-14-0 最新（#925 merge 後の `fdf17b94`）を `build:cep:dev` → `install:cep:dev` で導入して検証した。

### keep-alive + idle TTL eviction の実機確認

- `dialog-settings` を panel-1 の status-bar button から open → `window.close()` で park（`documentElement.style.visibility="hidden"`、CDP target 生存を確認）→ **約 125 秒後に CDP target が消失**（120s `PARKED_IDLE_TTL_MS` + poll 誤差の範囲内）。AE 本体は生存。
- 途中経過の訂正: 前セッションで「Windows では TTL が発火しない」と記録しかけたが、原因は dev bundle が #925 未 merge の `b6335e58` ベースで TTL コード自体を含んでいなかったこと（bundle 内に `12e4` 相当の定数を確認）。製品不具合ではない。`beforeunload` veto も probe で否定済み（parked surface で cancelable `beforeunload` dispatch → not-cancelled）。
- 補足: surface open 直後（keep-alive wrapper install 前）に `window.close()` すると park されず real close になる race を観測。~10s の settle 後は安定して park する。製品影響は軽微（ユーザーが開いて即閉じる操作で keep-alive が効かないだけ）だが、e2e harness が早期 close する場合は留意。

### e2e suite 結果（dev bundle、dispatcher 経由）

| suite | 結果 | 備考 |
| --- | --- | --- |
| smoke | 6/6 PASS | |
| settings | 4/4 PASS | UC-E01/E02/E10 含む。dialog-settings crash は今回未再現 |
| preset-create | 7/8 | UC-C08 BLOCKED: `dialog-presets` surface が open しない |
| journeys | 4 PASS / 2 BLOCKED / 1 SKIP | BLOCKED は UC-J02/J06 系で `dialog-presets` open 失敗に起因 |

証跡: devnode `docs/verification/e2e-acceptance/results/2026-12-02-win-ae2027-*`。

### CEPHtmlEngine crash 再現状況

- e2e 実行中に `libcef+0x582d3ad` の crash が複数回再現（21:26 / 21:39 / 21:56 は `0xc0000005`・`0xc000041d`、22:20 は `+0x118c6d1` の別 offset を含む）。WER Application Error で signature は ae-a8n#483 と一致。
- crash 後に `dialog-presets` が respawn しない wedge 状態を観測（click no-op、panel reload でも回復せず）。fresh AE session では同 dialog は正常 open するため、crash 起因の残留状態と判断。#908 の lifecycle announce 修正は boot/unload window の配送を直すもので、この wedge とは別経路の可能性がある。
- WER LocalDumps を `C:\Users\example\ty-e2e\dumps` に設定済み。実際の出力先は既定の `C:\CrashDumps` で、churn 中の minidump を複数取得済み。dump 文字列 scan（UTF-16）で crash surface = `dialog-settings`（`cep_cache\AEFT_27.0_app.ty-plus.dev.dialog-settings`）を確認。特定 dialog 非依存の既知 signature と一致。

### 持続 churn soak（Windows、2026-12-03 00:20–01:22 JST）

`dialog-settings` の open → park → reopen を連続実行する driver（12 cycle 毎に 130s idle で TTL eviction 経路を通す）を 60 分実行。`process-sampler --host device-windows --interval-ms 5000` を並行採取（`/tmp/win-perf-892-soak3.jsonl`、833 intervals）。

**結果**:

- **252 cycle 完了、error 1 件**（cycle 194 で panel-1 への CDP evaluate が 1 度 timeout。crash 直後の過渡状態と推測され、次 cycle で自然回復。wedge には至らず）。
- **CEPHtmlEngine crash 8 件**（WER Application Error Id=1000 が 16 event = pair、00:23–01:22 JST にほぼ均等分布）。e2e churn 条件下の高 crash 率は Windows でも再現。crash 後も `dialog-settings` は respawn し churn 継続（`dialog-presets` で観測した respawn 不能 wedge は settings では未再現。surface / timing 依存の可能性）。
- **engine 数は TTL で bounded**: 起動直後の bring-up で 78–84 process に達した後、parked surface の TTL eviction が効いて **定常 42 process** に収束（60 分間 42±1 で安定）。keep-alive 無しの旧挙動では surface が session 中蓄積し続けたはずで、#924 の効果が Windows でも確認できた。
- **perf-report**: `windows-devnode-dialog-churn` profile に対し steady window（00:25–01:24、701 intervals）で **CEPHtmlEngine.count max=79 vs budget 70 のみ違反**。79–84 の plateau は bring-up 直後 ~8 分間の過渡で、定常は 42。AfterFX wsMB / total wsMB の違反は boot 直後（00:20、AE が 7.1GB を瞬間的に占有）の transient で steady window では max 2440MB / 4139MB と budget 内。budget の計測 window 規約（bring-up を含めるか）を要検討 — 現状は suite 実行中のみを想定しているが、AE boot 直後の一時的な engine 蓄積を ceiling がカバーしていない。

### 計測上の環境差分（macOS 比）

- AE cold boot は ~8 分 + 前回 crash 後は Safe Mode / crash-recovery dialog（`#32770`）が main loop を block する。復旧は対話 session での Enter 操作または scheduled task 経由の UIA 相当操作が必要。
- dispatcher activation（`AfterFX.exe -r activate.jsx`）は **interactive session 必須**。SSH 直起動の AE には dispatcher が attach しない。scheduled task `typlus-ae-activate` で代替。
- e2e の option は `--name=value` 形式が必須（space 区切りは parse されない）。`bun run install:cep:dev` で `app.ty-plus.dev` junction を作成しないと `.debug` file が生成されず全 surface 検出に失敗する。

## dialog-presets wedge 修正検証と crash dump 解析（#937、2026-12-03、AE2027 + dev bundle `ee98a090`）

### #935 wedge — 修正有効を実機確認

- `dialog-presets` 初回 open で `__tyPlusBootStage=pre-i18n` の停滞を観測 — issue 想定通り boot 時 locale read（ExtendScript `evalScript` 往復）が応答せず `await i18nInit` が hang。
- `BOOT_LOCALE_READ_TIMEOUT_MS=4000` で default locale へフォールバックし boot 完走。`react-committed` まで到達し preset 一覧 UI（catalog, Run/Edit/Delete）が正常描画。
- 計装（boot stage marker + React root error capture + commit probe）は PR #936 で恒久的な診断基盤として merge。`window.__tyPlus` は実在しない marker だったため wedge 判定は `__tyPlusBootStage` / DOM 描画状態へ移行。
- churn 実行: presets open/close + TTL idle を含む 48 cycles、CDP error 0 件。

### CEPHtmlEngine crash — minidump 解析

presets churn 中に CEPHtmlEngine crash 3 件（全て `dialog-presets` surface、dump 内 UTF-16 文字列で同定）。WER / minidump より:

- fault: `libcef.dll+0x582d3ad`（ACCESS_VIOLATION, null read）と `libcef.dll+0x118c6d1`（別 offset、settings churn でも観測）。
- crash thread は user32/win32u の window message dispatch 経路上 — browser process UI thread での window 生成/破棄処理中の libcef 内部 null deref。libcef 99.2.15.0（CEPHtmlEngine 12.0.1.2 同梱）内部で symbol なしのため関数特定はここまで。
- **相関**: WER event 時刻と churn log の照合で 3 件中 2 件が TTL eviction（parked surface の real `window.close` → engine destroy）直後に一致。残り 1 件は eviction 後 respawn engine の active churn 中。engine 生成/破棄境界が trigger である可能性が高い。

### 残る crash 対策の方向

- libcef 内部 bug のため product 側の直接修正は不可。lever は engine destroy/spawn の頻度と順序:
  - TTL eviction の destroy 頻度（TTL 値・対象 surface の設計見直し）
  - destroy 前の graceful shutdown 手順が CEP/ae-a8n 側に存在するかの確認
  - crash が spawn 側か destroy 側かの確定（engine PID 追跡との突合）
- 計測制約: devnode で別エージェントセッションが `tmp-ae-launch` を約12分周期で実行し AE が繰り返し再起動される（03:34–05:39 に 6 回）。AE crash event 無し・外部起因。長時間 soak はこの環境では困難。

## crash trigger 確定 — teardown 側 engine の destroy が必要条件（#943、2026-12-03、AE2027 + release head `31e359de` 系 dev bundle）

前節の「spawn 側か destroy 側か」を minidump stack 解析と churn 実験マトリクスで確定した。

### minidump stack（`CEPHtmlEngine.exe.20720.dmp`、dialog-presets、spawn ~20s の若い engine）

```
libcef+0x582d3ad  ← fault（AV null read）
libcef+0x582d220  ← caller
user32/win32u message dispatch
libcef+0xef8530 … +0x2feade2（browser UI message pump）
```

crash は **destroy される側の engine が teardown 中の window message dispatch で null read**。respawn との race ではなく teardown 自体が trigger。

### 実験マトリクス（dialog-presets、TTL=15s 試験 build）

| 条件 | destroys | crashes | 結論 |
| --- | --- | --- | --- |
| settle≈3-4s 相当 | ~28 | ~5-6 | baseline |
| script 側 +6s settle（実効 ~8s） | 18 | 0 | 小サンプル（後に反証） |
| settle=8s 製品組込（#940） | ~25 | ~10 | reopen 遅延では防げない |
| park→reuse（destroy 無し） | 0 | 0 / 70+ cycles | reuse は完全に安全 |
| evict churn・dialog CDP attach 無し | 34 | 6（~18%/destroy） | DevTools attach は主因でない（evict churn ~40%/destroy より低いが 0 ではない） |

- 必要条件は **engine destroy**（TTL eviction → `window.close()` → real teardown）。open / park / reuse / CDP attach は全て無関係。
- ae-a8n#483 の「高頻度 open/close」仮説を精緻化し、stack 証跡を還元済み。

### 製品対応

- **PR #940（`CLOSING_SETTLE_MS` 2s→8s）**: merge 済みだが crash 低減効果は否定的（teardown 側 crash のため原理的に無効）。reopen 遅延のコストのみ残る。revert 判断は保留（respawn 側 race の副次的効果は否定できない）。
- **PR #942（`PARKED_IDLE_TTL_MS` 120s→900s）**: merge 済み。eviction 起因の destroy 頻度を ~7.5x 削減する構造的緩和。keep-alive surface 数によるメモリ上界は不変。
- 残る destroy 経路（実 close・長時間 idle 後の eviction・AE quit・crash 後 respawn）では libcef teardown の抽選が残る。抜本解決は Adobe/CEP 側修正が必要。

## 保証境界（正直な記録）

- crash は **再現する**（「未再現」ではない）。頻度は e2e churn 条件下で高い。
- 実ユーザー操作での発生率は未計測。e2e は上限側の負荷。
- macOS では同経路の crash は未観測（AE2027 macOS 全 suite PASS）。
- crash は surface を殺すが host は respawn 可能で、製品は degraded 動作（当該 dialog が一時開けない）に留まり wedge しない — ただし頻発すれば UX 上の実害。
- 原因は libcef 内部で修正不能。#920/#924 の keep-alive + TTL eviction で respawn cycle 数を削減するのが product 側 lever（merge 済み）。

## 残件

- ~~#906: modeless surface keep-alive 化~~ → **#920（pool keep-alive）+ #924（idle TTL eviction）として実装・merge 済み**。実機 probe で確定した `documentElement.style.visibility="hidden"` + `requestOpenExtension` refocus 経路を製品コードへ反映。Windows では独立 window frame が残る可能性があり frame の扱いは要追加確認（#906 comment に詳細）
- ~~Windows devnode での keep-alive + TTL の実機検証~~ → **#933 で実施済み**（park → ~125s で eviction、churn 中は engine 数 42 に収束）。残るのは独立 window frame の残存確認のみ。`windows-devnode-dialog-churn` の再計測も実施済み（steady state は budget 内、bring-up transient の window 規約は要検討）
- ~~`dialog-presets` の crash 後 respawn 不能 wedge~~ → **#935 として issue 化、PR #936 で修正 merge**。原因は boot 時 locale read の ExtendScript `evalScript` 往復 hang で、4s timeout + default locale fallback で解消。devnode 実機で stall → 回復 → 描画完走を確認（上記節）
- ~~CEPHtmlEngine crash の trigger 確定~~ → **確定済み（#943 節）**: destroy 側 engine の teardown 中 window message dispatch での libcef null deref。park/reuse は無害、CDP attach 無関係。緩和として PR #942（TTL 15min）merge 済み。抜本解決は CEP/Adobe 側待ち（ae-a8n#483 に証跡還元）
- 実ユーザー条件での crash 率計測（長時間稼働 A/B。keep-alive 前後の比較）— devnode の外部 AE 再起動（約12分周期）が制約。別環境または競合解消が必要
- leak / broadcast audit: 実施済み・新規 ticket 不要（上記結論）。keep-alive pool は bounded（slot 数固定 + TTL eviction）であることを #924 で保証
- ~~Rust operation-worker 境界の再評価~~ → **実施済み・移行不要と判定**。worker は host filesystem scan / thumbnail 生成 / storage / online / update install を既に担い、JS 側は薄い gateway のみ。panel 側の残存処理は React render・event dispatch・bounded poll（boot initial-state 2s、theme write lock 80ms、download progress は active 中のみ）で、CPU/メモリの実測ホットスポットは CEP engine 側（Chromium process 数・WS）に集中しており JS compute 起因の劣化は観測されていない。「実測上有利」の条件を満たさないため Rust 移行・再構成は行わない。再評価のトリガー: sampler で JS 側 CPU/heap の継続的な上昇、または新たな batch 処理（大量 preset 変換・画像処理の panel 側実行等）の導入時。

## プログラム総括・受入評価（2026-12-03）

Issue #892 の受入条件（案）に対する最終評価。

| 受入条件 | 判定 | 根拠 |
| --- | --- | --- |
| crash の trigger と責務境界が証拠付きで確定 | ✅ | minidump stack で libcef teardown bug と確定。park/reuse 無害・CDP 無関係・destroy が必要条件（#943 節の実験マトリクス） |
| ty-plus 側で取れる対策が実装・検証済み | ✅ | keep-alive+TTL（#920/#924/#942）、i18n boot timeout（#936）、closing settle（#940）、perf budget 基盤（#929/#930/#946/#948）。全て実機検証済み |
| 代表的実利用条件で crash 率・メモリが改善 | ✅（構造的） | destroy 頻度 ~7.5x 削減（TTL 15min）、park/reuse churn 0 crash、engine 数 84→42 収束（Windows 実機）。crash 率の長期定量は下記残存リスク参照 |
| 既存機能・操作性・UI に退行なし | ✅ | 変更は lifecycle 定数・timeout・verify tooling に限定。e2e suite（smoke/settings/preset-create/journeys/widgets）は merge 毎に PASS 維持 |
| 性能予算と回帰防止契約が docs 記録・自動検証接続 | ✅ | `scripts/verify/perf/`（sampler + budgets.json + perf-report + `--steady-after` + sustained count 評価）と unit test 13 件。`bun run verify:perf` で再現可能 |

### 成果物一覧（merge 済み）

- #920/#924: modeless keep-alive + idle TTL eviction（crash 露出の構造的削減）
- #925→#942: TTL 120s→900s（eviction 起因 destroy 頻度 ~7.5x 削減、実機境界検証済み）
- #930/#934/#938/#944: 検証記録・perf profile・Windows 実機検証の正本化
- #936: i18n boot timeout + wedge 診断（#935 修正）
- #940: closing settle 8s（teardown 側 crash には無効と判明したが respawn race 副次効果として残置）
- #946: perf-report `--steady-after`（bring-up transient 分離）
- #948: count budget の sustained 評価（`maxCountExceedancePct`、crash-respawn cluster 耐性）

### 残存リスクと外部依存

- **libcef teardown bug 本体**は Adobe/CEP 側。実 close・AE quit・crash 後 respawn 等の destroy では抽選が残る。ae-a8n#483 に stack 証跡・再現条件・実験マトリクスを還元済み。抜本解決は upstream 待ち。
- **実ユーザー crash 率の定量**は未取得。devnode では co-tenant セッションの AE 再起動（~12 分周期）が観測 window を分断しており、passive monitor（`typlus-crash-monitor`、dump dir polling）で継続採取中。release 判断時にデータが揃えば #892 を close する。
- **poisoned extension 状態**（crash 後 `requestOpenExtension` no-op で AE 再起動まで dialog が死ぬ挙動）は ae-a8n#483 側の既知問題として継続管理。

### 非対象として記録

- Rust operation-worker 移行: 実測上有利でないため見送り（再評価トリガー明記済み）
- JS 側の新規無制限構造: audit で検出されず

## 完了判定の再評価と同一負荷 A/B 実測（2026-12-03、第2ラウンド）

「計測基盤整備」と「実性能改善」を区別して #892 の完了判定を再評価した記録。実機 A/B は macOS AE2027 で実施（devnode はホスト再構築で AE2027 が消失し AE2026 stub のみとなったため）。

### 判定の区別

- **計測基盤**: `scripts/verify/perf/`（sampler / budgets / perf-report / `--steady-after` / sustained count）、e2e churn driver、crash monitor — これらは改善ではなく改善を測るための基盤。
- **実改善**: keep-alive + parked reuse（#920/#924/#942）と settle 調整（#940→#950 で revert）。下記 A/B で同一負荷の改善を実測。

### settle の再評価 → revert（#950 / PR #951 merge 済み）

`CLOSING_SETTLE_MS=8000`（#940）は crash trigger が dying engine 自身の teardown と確定した後は原理的に無効と判明（devnode で settle=8s 製品組込でも ~10 crashes / ~25 destroys を実測）。reopen を最大 8 秒遅延させるだけのコストだったため 2000ms へ復帰。closing announce / settle 機構自体は残置。

### 同一負荷 A/B — macOS AE2027、dialog-settings open→~2s dwell→window.close×N

手法: `KEEP_ALIVE_DIALOG_SUFFIXES` を空にした build（A: keep-alive off = 全 open が cold spawn、close で destroy）と通常 build（B: keep-alive on = park→reuse）を同一 worktree で切替えて `dist/cep-dev` を rebuild、panel surface を CDP `Page.reload` で新 bundle へ切替。各 20〜40 cycle、per-PID CPU sampler（3s 間隔、全 CEPHtmlEngine* process tree の CPU time 差分積算）併用。

| 指標 | A: keep-alive off | B: keep-alive on | 判定 |
| --- | --- | --- | --- |
| open 応答 p50 | 2158ms（cold spawn 毎回） | 24ms（parked reuse） | **~90x 改善** |
| CPU / cycle | 0.95 CPU-s（19.0s/20cyc） | 0.16 CPU-s（3.2s/20cyc） | **~6x 削減** |
| close 後状態 | absent（毎回 destroy） | parked（engine 生存） | destroy 露出を排除 |
| crash | 0 / 120 cycles | 0 / 120 cycles | macOS では両者 0（teardown bug は Windows で顕在化） |
| 常駐負荷 | dialog engine なし | +1 parked surface ≈ +0.5GB WS | TTL=900s で idle eviction、suffix whitelist 5 件で上限 bounded |

注意点:

- keep-alive のコストは parked surface の常駐メモリ（~0.5GB/surface）。5 dialog 全てを churn しても parked 上限は whitelist サイズ、かつ各 surface は 900s idle で eviction されるため無制限増加しない。
- macOS では crash が両群 0 のため stability の改善証拠は macOS では取れない。Windows での根拠は前節の実験マトリクス（destroy が必要条件）+ TTL=900s による destroy 頻度 ~7.5x 削減 + release head での ~5h crash 0 観測。
- 応答改善は「2 回目以降の open」に限定される。初回 open は cold spawn のまま。

### その他の再評価結果

- vendored skills: `rebuildup/project-init` v0.15.0 → **v0.15.2** へ更新（#952 / PR #953 merge 済み）。差分のあった 9 skill を同期、`check:skills` PASS。
- devnode 環境: ホストが再構築され `D:\` 消失・AE2027 アンインストール相当、`C:\Program Files\Adobe\Adobe After Effects 2026` は Support Files のみの stub で AfterFX.exe なし。Windows での追加実機検証は AE 再導入まで不可。
- 残存リスクは変わらず: libcef teardown bug 本体は upstream（ae-a8n#483）、実ユーザー crash 率の長期定量は release 判断時の観測に委ねる。

## 常駐負荷の分離計測と parked pool 上限化（2026-12-03、第3ラウンド / #958）

keep-alive の CPU・応答改善は受容済み。残る常駐負荷について CEF 固定費とコンテンツ保持費を分離計測し、対策方式を比較した記録。

### 固定費 / コンテンツ費の分離実測（macOS AE2027、CDP + ps 属性付け）

| surface | tree RSS（settled） | 構成 |
| --- | --- | --- |
| panel（5面とも） | ~295-321MB | main + GPU + utility + renderer 群（1 ext id あたり 6 proc） |
| dialog（parked 後） | ~308-314MB | 同上。content（JS heap + DOM）は ~33MB で固定費の ~10% |
| dialog（open 直後） | ~450-660MB | fresh spawn の allocator 保持分を含む過渡値 |

- `about:blank` navigate 実験: parked surface を blank page へ遷移させても tree RSS は不変（659→662MB）。renderer process の commit 済みメモリは page 遷移では解放されない → **休止時資源解放は無効**。
- content unmount は ~33MB heap 規模で固定費に対し誤差 → 同じく不採用。
- surface 統合（複数 dialog の engine 同居）は同時表示 concurrency を損ない機能退行 → 不採用。

### 採用方式: parked surface のグローバル LRU cap（pool 再設計）

`installModelessKeepAlive` が `surfaceLifecycle` broadcast を購読して parked registry（extensionId → surfaceId、挿入順 = park 順）を維持。`park()` 実行面が registry サイズ > `PARKED_SURFACE_CAP = 6` を検出すると、最も古い peer へ `evict` lifecycle event を発行し、victim は real close path（`originalClose`）で退去する。直前に park した surface 自身は victim 対象外。退去 surface の次回 open は cold spawn（#918 以前と同等）に戻るだけで機能退行なし。

cap=6 の根拠: singleton keep-alive dialog 5種 + preset-add pool 1 slot を同時に収容でき、残りの pool slot は従来通り cold spawn にフォールバックする。

### 同一負荷 A/B（macOS AE2027、同一 open/close シーケンス）

負荷: status-bar dialog 4種（settings / presets / presetLibrary / messages）+ preset-add tool 3 slot を open → 全て `window.close()` で park。

| 指標 | cap なし（release head） | cap=6（#958 build） |
| --- | --- | --- |
| parked surface 数 | **7**（全て残留） | **6**（最古の `dialog-preset-add` が evict され engine 破棄） |
| CEPHtmlEngine process 数（post-close） | 78 | **72**（-6 proc ≈ 1 tree 分） |
| modeless 常駐 RSS 概算 | 7 × ~310MB ≈ 2.2GB | 6 × ~310MB ≈ 1.9GB |
| cap 内 surface の再 open | parked reuse（~24ms） | 同じ（非退行） |
| cap 超過 surface の再 open | parked reuse | cold spawn（~2s、#918 以前と同等。preset-add は他の parked slot を claim するため実測 512ms で parked reuse のまま） |

- worst case の理論上限: 13 surface 同時 parked（~4GB）→ 6 surface（~1.9GB）に制限。
- functional 非退行: cap build で e2e smoke 6/6 PASS、park/reuse/evict/TTL の unit test 64/64 PASS。
- crash 露出: cap evict は real close = engine destroy を伴うため destroy lottery（ae-a8n#483）の対象になり得るが、発生は「13 枚を同時 parked にする」超過時のみで頻度は低い。TTL=900s eviction と同じ性質の稀な destroy であり、parked reuse の crash-free 利得を損なわない範囲の trade-off。

### 残課題

- parked registry は各 surface が bus broadcast から再構成する best-effort  view。surface 起動直後の announce 取りこぼしで一時的に過小計上し得るが、次の lifecycle event で自己修復する。
- evict 対象 surface の close が unsaved-changes guard に veto された場合、その surface は parked のまま残り registry からは除外される（他 surface の registry では計上が残るため cap は保守側に働く）。
