# Runtime Stability / Performance Program (#892) — 調査・検証記録

- Program Issue: #892
- 最終評価 SHA: `ac517994`（`release-0-14-0` HEAD、#894/#896/#898/#899/#901/#905 統合済み）
- 計測環境: `devnode-win-uuu-recreated` / After Effects 2027 / CEP 12.0.1.2 / libcef 99.2.15.0
- 関連 Issue: ae-a8n#483（同一 crash signature の既知事象）、#893/#895/#897/#900/#902/#904（本 program の ticket）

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
| #903 | #902 | `scripts/verify/perf/process-sampler.ts` | AE/CEP プロセス資源の時系列計測 harness |

## A/B 計測（devnode、同一 harness）

### E2E（dialog 重点 5 suite、`ac517994` dev bundle）

| suite | 結果 |
| --- | --- |
| settings | 4/4 PASS |
| preset-create | 8/8 PASS |
| journeys | 6 PASS / 1 SKIP / 0 FAIL |
| online | 5/5 PASS（前回 UC-E07 `surface opened: not live` FAIL 解消） |
| widgets | 6 PASS / 1 SKIP / 0 FAIL（UC-D09 は前回 FAIL → 今回 PASS、環境依存 flake と判定） |

前ラウンド（`3a78ec1`）比: surface-not-live FAIL 2 件 → 0 件。crash 件数は suite 時間あたり同等（確率的 cycle 欠陥のため）。

### Process / memory（process-sampler、10s interval）

| 指標 | 前ラウンド `3a78ec1`（~40min 全 suite） | 今回 `ac517994`（~12min dialog suite） |
| --- | --- | --- |
| CEPHtmlEngine process 数 | avg 48.1 / max 56 | avg 43.4 / max 54 |
| 総 WS | avg 1356MB / max 4062MB | avg 1202MB / max 2280MB |
| idle baseline | — | 42 proc / ~744MB |

suite 構成が異なるため厳密な比較ではないが、dialog surface 1 面 ≈ CEP 6 プロセス、churn で +12 process / +~1.5GB のスパイクを確認。`dialog-preset-add` は 8 slot round-robin pool のため連続 open/close でも毎回 cold spawn になる構造的問題を特定。

## 保証境界（正直な記録）

- crash は **再現する**（「未再現」ではない）。頻度は e2e churn 条件下で高い。
- 実ユーザー操作での発生率は未計測。e2e は上限側の負荷。
- macOS では同経路の crash は未観測（AE2027 macOS 全 suite PASS）。
- crash は surface を殺すが host は respawn 可能で、製品は degraded 動作（当該 dialog が一時開けない）に留まり wedge しない — ただし頻発すれば UX 上の実害。
- 原因は libcef 内部で修正不能。#906 の keep-alive 化で cycle 数を減らすのが残る product 側 lever。

## 残件

- #906: modeless surface keep-alive 化（hide 手段の CEP 実効性が要実機検証）
- leak / broadcast audit の ticket 化
- 実ユーザー条件での crash 率計測（長時間稼働 A/B）
