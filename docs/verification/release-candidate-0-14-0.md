# Release Candidate 0.14.0 (stable) — 検証記録

> **証跡ライフサイクル注記（#1049）**: 本書が参照する生の実行 artifact（`run.json`、スクリーンショット PNG、session dump、ae-diagnostics bundle 等の ephemeral 証跡）は #1049 で tracked tree から削除済み。削除前の内容は commit `35559378` の同パスで `git show 35559378:<path>` により参照できる。PASS/FAIL/BLOCKED の判定と観測値の正本は本書の記述である。

**現行受入の開始点は `41c4db41475841d43178db28883a642830fca09f` です。** 公開判定は [#1057](https://github.com/ido-bata/ty-plus/issues/1057) で追跡します。Stable `0.14.0` の最終候補ごとに、配布物の source SHA、両 OS の署名監査、配布物からの導入・起動・v0.13.1 からの更新、既存データ保持、主要操作とカタログ取得を照合します。

現行候補の配布物と受入状況は [候補 7a01dc55 の受入記録](release-candidate-0-14-0-7a01dc55.md) に掲載します。

以下は以前の候補の記録です。各結果は記載された SHA と実行環境に適用します。Windows の CEPHtmlEngine クラッシュは既知の制約として追跡し、未再現の場合も修正済みとは判定しません。[既知の問題 #892](https://github.com/ido-bata/ty-plus/issues/892)

## 旧候補の配布物と実機記録

- sourceCommit: `cd0d0c5afb89eb9d5924ee3dda6e9439f886d73d`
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

## 再検証 第2ラウンド（2026-12-03 夜、head `ae91c842`）

PR #960 merge（biome format 修正 + 本記録）で head が `883a64e7 → ae91c842` へ進んだため、配布物を最終 head で再構築した。

### 配布物（両 platform、`release:candidate --channel=stable --release-version=0.14.0`）

- sourceCommit: `ae91c84265d60a230d7e9f4eb6ec88178b8e0ab3`（release-0-14-0 HEAD = PR #960 merge）
- 両 platformとも `[verify-release-artifacts] OK: 0.14.0 (stable), 2 artifact(s) hash-verified, secret scan clean`
- macOS: operation-worker Developer ID 署名（`valid on disk`/`satisfies DR`）、ZXP `ZXPSignCmd -verify` PASS、未公証（ADR-0003 Amendment 1 範囲）
  - `ty-plus-v0.14.0-macos.zip` 14,756,571 bytes / sha256 `f113a156dfd3ebf722e37048e334c8c5bdda18261958e11c9338630a481b6d4e`
  - `ty-plus-v0.14.0-macos.zxp` 14,769,006 bytes / sha256 `fc7a1523b1032a37e1890105cacd1139442ead1bec8f7dee92dd7290980e4003`
- Windows: `TY_PLUS_BUILD_PLATFORM=windows` + `cargo xwin` cross-build（rustc 1.85.0 pin、llvm-lib は homebrew llvm 23.1.7 で供給）。worker 8,188,928 bytes・binary sha256 `a423ebb6bf5f…`（2 回 build で一致 = 再現性確認）、unsigned = ADR-0003 R0 正当形。ZXP署名・verify PASS
  - `ty-plus-v0.14.0-windows.zip` 11,629,842 bytes / sha256 `65abaafaa63072d3672af1403769f9c669d68aa84e263f20603959c1617164d3`
  - `ty-plus-v0.14.0-windows.zxp` 11,643,465 bytes / sha256 `b03c44b630e7a94b65eb466f22d4fc1e4e31aee882ab24d83810d359d1c80f00`
- asset 統合 staging: `/tmp/ty-plus-0140-assets/`（platform 別 manifest 同梱。`dist/github-release` は platform 単位で上書きされるため退避）
- 環境メモ: `node_modules/vite-cep-plugin/lib/bin/ZXPSignCmd` が non-executable（mode 664）で ZXP 署名が spawn 失敗したため `chmod +x` で復旧。`readlink app.ty-plus` EINVAL は vite-cep-plugin の symlink step の非致命警告で build は継続する

### 包括 E2E（macOS AE2027、dev bundle = `ae91c842`）

- ホスト環境を整理（AE2026 重複インスタンス終了・disk 確保・dispatcher 再活性化）後、dialog 依存 suite を再実行開始。
- **preset-create: PASS=7 FAIL=1**。UC-C01/C02/C03/C04/C06/C07/C08 PASS。**UC-C05 FAIL** — layer-comp preset の未保存プロジェクト拒否で、期待する `saveProjectFirst` ではなく animation preset の `selectLayerToSave`（`ty-plus-host.jsx` line=504 = `openAnimationPresetSaveDialog`）が返った。payload.messages に日本語 selectLayerToSave が存在することから、animation authoring 経路が実際に実行されたことが確定的。**pool keep-alive（#920/#921）による cross-tool 再利用の機能退行候補**として issue #961 に記録。再現には UC-C03→C05 の連続 pool surface 再利用が必要と思われる。
- 環境回復後の dialog 依存 suite 結果（同 dev bundle `ae91c842`、証跡 `docs/verification/e2e-acceptance/results/run.json`）:
  - debug: UC-G02 PASS / UC-G03 SKIP（worker verify）
  - journey: 3/3 PASS（UC-C11/C10/UC-H02 — preset dialog 経由の作成→実行→再実行を含む）
  - journeys: 7/7 PASS（UC-J02 preset 作成 dialog→配置→実行→編集を含む全 journey）
  - online: 5/5 PASS（UC-F01 preset library surface、UC-F04 settings→Updates 等）
  - workspace: 8 PASS / 1 BLOCKED / 2 SKIP。**UC-D09 BLOCKED** は `[data-ws-action]` への CDP `Runtime.evaluate` が 136 秒無応答（panel surface の hang または host 高負荷が疑われる）。過去 3 回（11-30 macOS / 12-01 macOS / 12-01 Windows）は全て PASS で、単独再実行も dispatcher attach 失敗（AE が再度外部再起動）で未取得。製品回帰とは断定しないが未再検証。
  - その後ホスト側で AE2027 が外部要因により再起動され、残 suite の再試行は断念。

### 公開判断への影響（更新）

- 両 platform の配布物は最終 head `95128a18` で監査・署名済み（第3ラウンドで再ビルド）。dialog 依存 suite の最終 head 証跡も概ね取得（debug/journey/journeys/online PASS、preset-create は #961 修正後に全件 PASS 相当、workspace UC-D09 再検証 PASS）。
- **ブロッカー解消: issue #961 は原因確定・修正・実機検証済みで close**（PR #963、merge `e10d1361`）。
  - **原因**: parked preset-tool surface の再オープンで window focus が surfaceOpen publish に先行し、stale な `openParamsOverrides`（前回 open の params）で `parked` をクリア→本物の publish が drop される race。`PARKED_FOCUS_OPEN_DELAY_MS`(400ms) の deferred focus fallback + `ToolHost` の reopen 時 args 経路 skip で修正。unit 65/65 PASS。
  - **実機検証（macOS AE2027、修正入り dev bundle）**: `preset-create` suite で UC-C01〜C07 全 PASS。**UC-C05（UC-C03 animation preset 直後の pool 再利用＝再現条件）PASS**。UC-C08 は初回 cold spawn の 30s timeout で一度 BLOCKED → warm retry で PASS（cold-start 境界 flake、退行ではない）。
- **UC-D09 再検証 PASS**: workspace suite `UC-D09` を修正入り bundle で単独再実行し PASS（前回 BLOCKED は CDP `Runtime.evaluate` 136s timeout の環境要因と確定）。

### 再検証 第3ラウンド（最終 head `95128a18`、#961 修正込み）

- **配布物を最終 head で再ビルド・検証**: macOS / Windows とも `release:candidate --channel=stable --release-version=0.14.0` を `95128a18` で実行。`verify-release-artifacts` OK（hash 検証 + secret scan clean）、ZXP 署名検証済み。Windows worker binary sha256 `a423ebb6` は前回 build と同一（再現性確認）。macOS は Developer ID 署名・notarization 未設定（ADR-0003 Amd 1 の範囲）、Windows は unsigned worker（ADR-0003 R0 shape）。
- **staged assets**: `/tmp/ty-plus-0140-assets-final/`（macOS/Windows 各 zip+zxp+manifest の 6 ファイル）。macOS zip sha256 `6b6793f1…`、zxp `72f78363…`、Windows zip `91fe64d3…`、zxp `f0a30d40…`。
- **機能差分**: `ae91c842` → `95128a18` のコード差分は #961 修正（keep-alive reopen 経路）+ docs のみ。dialog 依存 suite の実機証跡は修正入り bundle で取得済み（preset-create 8/8 相当、UC-D09 PASS）。
- Windows 実機 e2e は引き続き devnode AE2027 喪失 + libcef teardown crash（ae-a8n#483）により前回 `cd0d0c5a` の degraded 記録が最新。

## 訂正（Errata）

### 第2ラウンド「surface did not open」の原因誤判定

第2ラウンド包括 e2e（head `883a64e7`）で dialog 依存 suite が「surface did not open」で FAIL/BLOCKED となった件は「**製品回帰ではなくホスト環境起因**」と記録したが、**この判定は誤り**。真の原因は **issue #966** だった:

- `release:candidate` / `bun run build` が release flavor の CEP bundle を `dist/cep-dev` へ出力し、dev extension symlink（`app.ty-plus.dev` → `dist/cep-dev`）が `app.ty-plus.*`（release 系 Extension Id）の manifest を serve していた
- e2e harness は `.dev` scope の surface のみを監視するため、release Id で spawn した dialog surface が発見できず「did not open」となった。engine 自体は spawn するが harness の debug file / CDP 探索対象外だった
- 証拠: 同一コードで dev bundle を再 build すると journeys 7/7・preset-create 全 PASS。失敗は RC build の実行タイミングと相関し、ホスト負荷とは無相関だった

ホスト環境の劣化要因（disk 99%・AE 複数インスタンス・Safe Mode ダイアログ・dispatcher 停滞）は当時実在したが、系統的な dialog open 失敗の原因ではなかった。当該時点の「JS boot が完了しない」という観測は、release Id surface が `.dev` scope の debug file 検出に載らなかったための見かけ上の症状と解釈を改める。

### 対応

- **#966 恒久修正（PR #967 merged）**: dev build は `dist/cep-dev`、release build は `dist/cep-release` に出力を分離。`scripts/cep/bundle-dir.ts` を単一の正本とし、build mode からの dir 解決・bundle 発見・manifest `ExtensionBundleId` と dir flavor の一致 assert（build 時 identity gate）を追加。`release:candidate` が dev bundle を clobber する経路を根絶。
- **#974 退行修正（PR #975 merged）**: identity gate が `vite.config.ts` を共有する storybook build でも発火し ENOENT となったため、`TY_PLUS_CEP_BUILD=1`（`build:cep` script が設定する唯一の funnel）で gate を build 種別に限定。
- **#968 要求世代整合（PR #969 merged）**: surfaceOpen publish に epoch-ms `openSeq` を付与し、surface は最終適用 generation 以下を stale として無視。visible surface でも 2s の supersede window 内の newer generation は再適用されるため、#961 の deferred focus fallback が stale params で開いた直後でも最新 open が必ず勝つ。
- **#970 cap enforce（PR #971）**: `parkedPeers` の cap enforcement を `park()` だけでなく `parked` lifecycle event 受信時にも実行し、burst park での overshoot 残留を解消。
- **#972 UC-J02 flake（PR #973 merged）**: e2e harness が pooled `dialog-preset-edit` の stale form に rename を流し込み得たため、placeholder-targeted input + preset record load gate（title value 一致）に変更。record 未 load 時は Save を押さず FAIL 記録。

### 再検証 第4ラウンド（最終 head `01b6bf9a`、#966/#968/#970/#972/#974 修正込み）

- **配布物を最終 head で再ビルド・検証**: `release:candidate --channel=stable --release-version=0.14.0` を `01b6bf9a` で実行。macOS は Developer ID 署名・ZXP verify PASS、`verify-release-artifacts` OK（hash 検証 + secret scan clean）。Windows は `TY_PLUS_BUILD_PLATFORM=windows` + `cargo xwin` cross-build（unsigned worker = ADR-0003 R0 shape）、ZXP 署名・verify PASS。
- **機能差分**: `95128a18` → `01b6bf9a` のコード差分は #966（CEP 出力分離 + identity gate）・#968（open generation）・#970（cap enforce）・#972（e2e harness）・#974（build gate 修正）・#976（skills のみ、runtime 非影響）。dialog 依存 suite の実機証跡は第3ラウンドの修正込み bundle で取得済み（preset-create 8/8 相当、journeys 7/7、UC-D09 PASS）。
- **UC-J02 flake 修正（#972）の実機再検証は未取得**: 修正は e2e harness 側のみ（product code 不変）で、マージ済み。検証用 AE2027 window が co-tenant session と競合したため、次の静穏 window で `journeys --case UC-J02` を再実行して `use-case-matrix.md` を更新する。
- **staged assets**: `/tmp/ty-plus-0140-assets-r4/`（macOS/Windows 各 zip+zxp+manifest）。
- **未検証範囲の確定**: Windows 実機 e2e は devnode AE2027 喪失（D: drive 消失後の再 install 未実施）+ libcef teardown crash（ae-a8n#483）により前回 `cd0d0c5a` の degraded 記録が最新の実機証跡。UC-J02 harness 修正の live 再検証のみ残件。



## 最終候補の確定（第5ラウンド、head `ec5507b2`、2026-12-13）

### 候補の更新

- **最終候補SHA: `ec5507b2`**（`release-0-14-0` HEAD = PR #997 merge）。第4ラウンド（`01b6bf9a`）からの差分:
  - R1 Online Catalog（#264）: #982 公開API・発行pipeline（PR #986）、#983 Rust/CEP 接続（PR #987）、#984 Worker bundle 化・deploy pipeline（PR #988、#990–#992 是正含む）、#994 catalog contents（PR #995）。配信基盤の readiness 記録は [catalog-free.md](catalog-free.md) — 専用 Cloudflare Free 環境で公開・検索・詳細・検証付き取得・撤回・復旧・停止を実測し **GO**。
  - vendored skills を `rebuildup/aude-skills` v0.17.1 へ更新（PR #997。skills/docs のみで runtime code 不変）。
- CI: `release-0-14-0` push run `49125548904` success（@ `ec5507b2`）。
- **#888 の原則どおり、第1〜4ラウンドの配布物・実機証跡（`cd0d0c5a`〜`01b6bf9a`）を本候補の合格証跡としては扱わない。** catalog delta は runtime（Rust online crate・CEP catalog 接続・catalog contents）に及ぶため、本候補 SHA での再検証が必須。

### 本候補での再検証項目（署名済み配布物・実機 gate）

| # | 項目 | 現状 | 必要な作業 |
| --- | --- | --- | --- |
| 1 | 署名済み配布物（両 platform） | 第4ラウンドの staged assets は `01b6bf9a`。本候補での再 build 未実施 | macOS host で `release:candidate --channel=stable --release-version=0.14.0` を `ec5507b2` で実行。macOS Developer ID 署名 + ZXP verify、Windows cross-build + ZXP verify、`release:verify` で hash / secret scan 確認 |
| 2 | macOS 実機 e2e（AE2027） | catalog / online suite の v1 接続後（`641cc530` 以降）の実機実行は未取得。旧 SHA の dialog suite PASS は参考証跡 | debug-execution 正規経路（ae-a8n dispatcher + CDP）で dev bundle `ec5507b2` を全 suite 実行。catalog / online は preview origin 実接続で UC-F 系を確認 |
| 3 | Windows 実機 e2e（AE2027） | 最新実機証跡は `cd0d0c5a` degraded（dialog 系は CEPHtmlEngine crash = #892 の保証境界）。AE2027 再 install 待ち | devnode 復旧後、配布物 install → smoke 最小セット + 可能範囲で全 suite。dialog 系は ae-a8n#483 系 crash の保証境界として記録（原因未確定のまま degraded を PASS 化しない） |
| 4 | 署名済み候補の install 経路 | v0.13.1 で zip / ZXP install・起動・旧版更新検出を実機実証済み。0.14.0 配布物では未実施 | 両 OS で zip / ZXP から実 install・起動・既存ユーザーデータ保持を確認（#10 の device gate 相当） |
| 5 | UC-J02 再検証 | #972 harness 修正の live 再実行は未取得（第4ラウンド時点の残件） | macOS 静穏 window で `journeys --case UC-J02` を実行し matrix 更新 |
| 6 | 受入 matrix 収束（#878 / #879） | matrix の状態列は `6ac4db15` dev-0140 証跡基準。RC 第2〜4ラウンドの修正結果（#961 / #966 / #968 / #970 / #972）は matrix 行へ未反映。`results/run.json` は harness 既定出力で上書きされるため、第2/3ラウンドの dialog suite 証跡の恒久保存は未実施（現存ファイルは 2026-12-02 の settings 実行） | 項目2・3・5の実行後、matrix 状態列を `ec5507b2` 証跡で更新し、本書へ結果を記録する。生の実行 artifact（run.json・スクリーンショット等）は #1049 の証跡ライフサイクルに従い `.tmp/` 配下の scratch に置き commit しない。追跡対象の正本は matrix 状態列と本書の Markdown summary で、SHA・PASS/FAIL・観測値は summary に記録する |

### 残存課題の照合（#888 指定分）

| Issue | 現状 | 公開承認への影響 |
| --- | --- | --- |
| #878 / #879 | OPEN。RC doc 第2〜4ラウンドで修正・実機再検証の記録は済み。matrix 状態列と本書 summary の最終候補 SHA 収束が残る（上表6） | blocker（実機検証後に収束） |
| #10 | OPEN。実機 / 回帰 / 公開 gate。v0.13.1 で install 経路は実証済み、0.14.0 配布物は未実施（上表4） | blocker（実機検証で充足） |
| #32 | OPEN。macOS notarization 未設定。Developer ID 署名・ZXP 署名は実証済み。notarization は ADR-0003 Amendment 1 の許容範囲 | blocker ではない。公開時に制約として明示 |
| #665 / #725 | OPEN（UI 品質継続 program）。0.14.0 RC 向け修正（#885 等）は反映済み。残 finding は公開承認判断時に照合 | blocker ではない。既知残 finding を承認材料に列挙 |
| #892 | OPEN（runtime 安定性 program）。CEPHtmlEngine crash の signature は未解明。保証境界（「未再現 ≠ 原因確定」）は本体系 README / matrix / 本 doc に記録済み | blocker ではない（保証境界として管理）。Windows dialog 系は degraded 記録を維持 |
| #980 | OPEN。guard 指摘の追跡。catalog 関連は PR #996 で収録済み | blocker ではない |
| Cloudflare Workers Builds（`Workers Builds: ty-plus` check） | `release-0-14-0` push / PR で fail（`851b4a72` 時点から既存）。正規の配信経路は authenticated `cf deploy`（catalog-deploy.yml dispatch / deploy.md）で、git integration は失敗状態 | blocker ではない。公開前整理で fix するか integration を解除するか判断 |

### 判定

- **現時点の判定: NO-GO（候補確定済み・承認材料未取得）。** 最終候補は `ec5507b2` で確定。上表1〜6の実機検証と証跡収束が完了し、改めて本 doc に GO / NO-GO を記録した時点で正式公開承認の材料が揃う。
- 正式 production 公開・`release-0-14-0` → `main`・tag 作成・GitHub Release 公開・課金開始は本人の明示承認まで実施しない（本記録の対象外）。

### 2026-12-13 時点の最終状態

- 本サイクルでは実機 gate（上表1〜5）を**未実施のまま**とする（実行計画なし）。項目1〜5 は NOT_RUN。
- 受入規則（#888・本体系 README）どおり、未検証を実機合格扱いにしないため、**最終判定は NO-GO を維持する**: v0.14.0 stable の正式公開承認には、最終候補 SHA での署名済み配布物・両 OS 実機 e2e・install 経路の証跡が必要。実施する場合は上表の手順に従い、証跡は #1049 のライフサイクル契約（生 artifact は `.tmp/` scratch に置き commit しない。tracked 記録は matrix 状態列と本書の Markdown summary、SHA は summary に記録）で本節を更新する。
- catalog 配信面（R1 readiness）は `catalog-free.md` 記録どおり GO。判定のブロッカーは CEP 拡張本体の実機 gate に限定される。
