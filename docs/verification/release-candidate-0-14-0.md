# Release Candidate 0.14.0 (stable) — 検証記録

- Status: 候補確定・配布物監査済み。**Windows実機E2Eのみ未検証**（devnode の Disk 1 消失、後述）。公開は未実施・本人承認待ち。
- sourceCommit: `cd0d0c5afb89eb9d5924ee3dda6e9439f886d73d`（`release-0-14-0` HEAD、package.json `0.14.0`）
- channel: `stable` / trustMode: `release`

## 配布物（`ty-plus.665/dist/github-release-all/` に両platform併置）

| asset | bytes | sha256 |
| --- | --- | --- |
| ty-plus-v0.14.0-macos.zip | 14,734,014 | `1e046d958e5f9947ac323196981e7170d2182c58d6ff7aafebd6b8406339d89c` |
| ty-plus-v0.14.0-macos.zxp | 14,747,100 | `fe228ad53bafbf9bf99c24bd15ff15917cd6aeb188e0ae3bcfe779d0fb5afce8` |
| ty-plus-v0.14.0-windows.zip | 11,610,941 | manifest記載（verify済み） |
| ty-plus-v0.14.0-windows.zxp | 11,625,581 | manifest記載（verify済み） |
| *-release-manifest.json ×2 | — | sourceCommit/version/channel一致 |

- macOS: `TY_PLUS_BUILD_PLATFORM=macos` で `release:candidate`。operation-worker Developer ID署名（`valid on disk`/`satisfies DR`）、ZXP `ZXPSignCmd -verify` PASS。
- Windows: `TY_PLUS_BUILD_PLATFORM=windows` + `cargo xwin` で macOS ホストから cross-build（unsigned worker = ADR-0003 の R0 正当形）。ZXP署名・verify PASS。
- `verify-release-artifacts`: 両platformとも OK（hash-verified、secret scan clean）。
- platform別stagingは `/tmp/ty-plus-0140-{macos,windows}-assets` に退避後、`dist/github-release-all/` に統合。上書きなし。

## 受入証跡の適用範囲

| 範囲 | SHA | 結果 |
| --- | --- | --- |
| macOS e2e 全suite | `f3aa027a` | PASS（docs/verification/e2e-acceptance/results/2026-12-01-*） |
| macOS e2e delta（#885 UI修正の影響面）: smoke/settings/workspace/catalog/preset-create/widgets | `9933f6b0` | PASS（`.tmp/e2e-9933/`、UC-D07/D11 は fixture-seed 起因の既知 SKIP で前回と同一） |
| jobs6 視覚レビュー | `9933f6b0` | 529 captures → 確認済み実不具合 ~10件を #885 で修正・DOM実測確認 |
| Windows e2e | — | **未実施**（下記ブロッカー） |

- `9933f6b0 → cd0d0c5a` の差分は package.json version `0.13.1→0.14.0` のみ（#887）。runtime code 不変だが、CEP `ExtensionBundleVersion`・panel bundle の注入 binding（`currentReleaseVersion`/`buildReleaseChannel`）・更新feedの version 識別は 0.14.0 へ更新される。e2e の動作証跡は version 文字列に依存しないため `9933f6b0` の結果を適用し、配布物側は `cd0d0c5a` で再監査済み。

## Windows 実機ブロッカー（未検証範囲の確定）

- `devnode-win-uuu-recreated`（100.118.123.62）の **Disk 1 が 2026-12-01 12:46 に消失**。`System` ログ `disk` event 157「ディスクが突然消えました」。同イベントは 11/22・11/23・11/24 にもあり **再発性**。Get-Disk は Samsung NVMe(C:) のみ。D: 配下の AE2027 他 Adobe 一式が全て不可視に。
- 同時刻に `CEPHtmlEngine.exe`/`dynamiclinkmanager.exe`(0xc0000006 in-page error)/`crashpad_handler.exe` がクラッシュ後 AfterFX 終了。ty-plus managed root 未生成のため ty-plus 起因とは断定できないが、ストレージ消失と時刻一致。**物理的な disk 取り外れ・接続不良が最有力だが未確定**。復旧には当該マシンへの物理操作（disk の再接続/電源再投入）が必要と判断。
- 代替経路の検討結果: SSH config の devnode は win-uuu / win-uuu-recreated のみで同一 host。他 Windows 環境・AE 別インストール経路は現時点で存在しない。GitHub hosted runner では AE 実機検証は不可。
- ディスパッチャ: `a8n-dispatcher.jsx` を Scripts/Startup に install 済みだが、クラッシュリペア dialog 通過後に `app.scheduleTask` heartbeat が停止（再起動後に再検証要）。

## 未実施項目

- Windows AE2027 での最終SHA E2E（D: 復旧待ち）
- GitHub Release 公開（draft 作成・upload・tag は本人承認後）
- 公開後検証（release URL・asset digest・旧版からの更新検出）
