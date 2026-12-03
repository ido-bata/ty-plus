# Release Candidate 0.14.0 (stable) — 検証記録

- Status: 候補確定・配布物監査済み。両OSの実機E2E証跡あり。**Windows は dialog-* surface の CEPHtmlEngine クラッシュ（既知 ae-a8n#483 系）により degraded** — dialog 非依存ケースは全 PASS、dialog 依存ケースは FAIL/BLOCKED。公開は未実施・本人承認待ち。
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
| Windows e2e @ `cd0d0c5a`（dev bundle 0.14.0） | `cd0d0c5a` | **degraded**: 非dialog依存 45 PASS / 0 FAIL。dialog依存は CEPHtmlEngine クラッシュで FAIL/BLOCKED（`results/2026-12-01-device-windows-ae2027-dev-0140.md`） |

- `9933f6b0 → cd0d0c5a` の差分は package.json version `0.13.1→0.14.0` のみ（#887）。runtime code 不変だが、CEP `ExtensionBundleVersion`・panel bundle の注入 binding（`currentReleaseVersion`/`buildReleaseChannel`）・更新feedの version 識別は 0.14.0 へ更新される。e2e の動作証跡は version 文字列に依存しないため `9933f6b0` の結果を適用し、配布物側は `cd0d0c5a` で再監査済み。

## Windows 実機検証の状況（degraded、クラッシュ再現）

- `devnode-win-uuu-recreated` の Disk 1（D:）は 12:46 に消失後 ~15:00 に自発復帰（Micron CT1000X8SSD9、Event 157 の再発パターンと一致）。C: が一時 0 bytes まで枯渇したが recycle bin 清掃で復旧。AE2027・dev bundle 0.14.0（`cd0d0c5a`）を再 install し、e2e を実行した。
- 結果: dialog 非依存の全ケースが PASS（smoke 6 / workspace 11 / catalog 1 / resilience 5 / debug 2 / host 1 / journey 3 / onboarding 1 / widgets 6+SKIP1 / journeys の非dialog 3件 / online の非dialog 3件）。
- **dialog-* pooled surface（dialog-settings / dialog-preset-add* / dialog-*-preset / dialog-presets）の spawn が CEPHtmlEngine.exe → libcef.dll 99.2.15.0 で間欠クラッシュ**（0xc000041d/0xc0000005、fault offset `libcef+0x582d3ad`）。settings UC-E02・online UC-F04/E07・journeys UC-J02/J05/J06・preset-create UC-C01–C08 がこれに帰着。README「CEPHtmlEngine クラッシュ（ae-a8n#483 系）」の既知事象と同一シグネチャで、最終 SHA で**再現を確認**。原因未確定・環境起因とは断定しない。
- 影響範囲: 発生時は当該 dialog が開かない degraded 動作（panel 本体は継続）。macOS では同一 SHA で全 suite PASS・未再現。他 Windows 環境での発生率は不明。
- ホスト環境注意: 同一 devnode で他エージェントの provisioning/task が並走し、AE の外部 kill/再 launch が起こり得る。preset-create-rerun は途中で dispatcher 応答停止（AE 高負荷）が加わり更に劣化。

## 未実施項目

- dialog-* surface を要する Windows ケースのクリーン PASS（CEPHtmlEngine クラッシュのトリガー未同定のため現状不可）
- GitHub Release 公開（draft 作成・upload・tag は本人承認後）
- 公開後検証（release URL・asset digest・旧版からの更新検出）

## 最終 head での再検証（2026-12-03、#892 program 完了後）

`cd0d0c5a` 以降に #892 program（keep-alive/TTL/i18n boot timeout/settle revert/perf budgets/parked cap #959 等）が merge されたため、release head `883a64e7` で配布物と e2e を再検証した記録。

### 配布物（macOS、`release:candidate --channel=stable --release-version=0.14.0`）

- sourceCommit: `883a64e777bf4da3090b2e8bfd1263c636df264b`（release-0-14-0 HEAD = PR #959 merge）
- `[verify-release-artifacts] OK: 0.14.0 (stable), 2 artifact(s) hash-verified, secret scan clean`
- assets: `dist/github-release/ty-plus-v0.14.0-macos.{zip,zxp}` + release-manifest.json（sha256 は manifest 記載値を正本とする）
- 署名: operation-worker Developer ID 署名（`TY_PLUS_SIGN_IDENTITY` = 既存 identity）。notary profile 未設定のため未公証（ADR-0003 Amendment 1 の範囲、前回候補と同じ）
- ZXP: `ZXPSignCmd -verify` PASS（監査時に再実行）

### 包括 E2E（macOS AE2027、dev bundle = `883a64e7`）

- 実行: `/tmp/e2e-rc-0140/<suite>/run.json`（ローカル証跡。repo evidence への恒久保存は未実施）
- **環境障害により途中で劣化**: smoke 6/6・resilience 5/5・settings 4/4・widgets 5+SKIP2・catalog 1・host 1・onboarding 1 は PASS。debug UC-G02・journey/journeys/online/preset-create の dialog 依存ケースは「surface did not open」で FAIL/BLOCKED。
- 切り分け結果: **製品回帰ではなくホスト環境起因**。失敗時も dialog の CEPHtmlEngine tree は spawn するが JS boot が完了せず debug file / CDP に登録されない（entry script 実行前の段階）。同一コード（cap build と同一内容）は同日 20:52 の制御 A/B で dialog 7面の open/park/evict が正常動作することを実測済み。当該時間帯のホスト状態: データボリューム残容量 8.3GB（99% 使用）・AE インスタンス複数・Safe Mode ダイアログ・dispatcher heartbeat 断続的停滞が重なっていた。
- **要再検証項目**: ホストのディスク容量確保と AE 単一インスタンス安定化後に、debug/journey/journeys/online/preset-create/workspace の dialog 依存ケースを再実行する必要がある。

### Windows 配布物

- `TY_PLUS_BUILD_PLATFORM=windows` での cross-build を実行（結果は本節末尾に追記）
- Windows 実機 e2e は devnode の AE2027 喪失（前回記録）に加え、#892 program で判明した libcef teardown crash（ae-a8n#483）と相まって、現状は前回 `cd0d0c5a` の degraded 記録が最新の実機証跡。最終 head での Windows 実機再検証は AE2027 再導入待ち。

### 公開判断への影響

- macOS 配布物は最終 head で監査済み・署名済み。ただし dialog 依存 e2e の最終 head 証跡が環境要因で未取得のため、**公開判断前にホスト環境を整えて dialog 系 suite を再実行することが残課題**。
- Windows 配布物・実機証跡は前回候補の状態から前進なし（cross-build 結果のみ更新）。
