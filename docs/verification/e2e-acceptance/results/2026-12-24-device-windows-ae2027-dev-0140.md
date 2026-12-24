# 2026-12-24 device-windows AE2027 dev-0140 受入 suite 実行記録（#1061 修正群の実機検証）

> **証跡ライフサイクル注記（#1049）**: 生の実行 artifact（`run.json` 等）は devnode `C:\Users\rebui\work\ty-plus\.tmp\e2e\<UTC timestamp>\` に ephemeral 保存。判定と観測値の正本は本書の記述である。参照した run ディレクトリ: `2026-12-24T01-11-02-240Z`（journeys）、`2026-12-24T01-54-52-128Z`（online）。

## 実行条件

- Host: device-windows（devnode `uuu-win`、ssh は `uuu-win-1` + `~/.ssh/id_ed25519_devices` で疎通。`uuu-win` 名の tailnet entry は offline 表示だが同一実機）
- AE: After Effects 2027 `27.0`（`D:\4_apps\adobe\Adobe After Effects 2027\`）
- Build: dev bundle、checkout `release-0-14-0` branch `1061` @ `4e6c7ae3`（#1061 NO-GO 5項目の修正 + UC-F01 live leg case を含む）。`bun run build:cep:dev`（Rust release、約11分）→ `app.ty-plus.dev` junction → `dist/cep-dev`
- Extension dir: `C:\Users\rebui\AppData\Roaming\Adobe\CEP\extensions\app.ty-plus.dev`
- 実行日時: 2026-12-24 09:00–11:00 JST 頃（run.json `capturedAt` 00:22–01:56Z）

## 結果（最終判定）

| Suite | 結果 | 備考 |
| --- | --- | --- |
| journeys | PASS×6 / FAIL×1 | UC-J03–J08 全 PASS。UC-J02 のみ FAIL（下記「UC-J02 FAIL の分析」） |
| online | PASS×5 | UC-F01 browse chrome / UC-F02 / UC-F04 / UC-F05 / UC-E07。UC-F01 の download→install→AE実行 leg は本 run 時点で未収録（case は `3fd9b059` で追加、devnode 更新は run 後） |
| widgets / preset-create / settings / smoke batch | NOT_RUN | `session.launch` で `HostUnavailableError`（in-AE dispatcher 無応答、fresh state.json なし）。製品判定ではなく実行環境の未整備。trace: `.tmp/e2e/2026-12-24T01-39-29-845Z` / `01-51-39-597Z` の `ae-session/trace.jsonl` |

## 今回の修正に対応する実機結果

- **UC-D08（font-viewer widget 未登録）**: 原因は `font-viewer/descriptor.ts` が registry glob `./utility/*/{index,descriptor}.ts` から外れていたこと（commit `2a6e76ac` の移動で脱落）。`611178db` で復帰。単体テスト 47/47 PASS。widgets suite の実機再確認は dispatcher 未起動で NOT_RUN のまま。
- **sandbox accent probe 失敗**: 原因は reload 後の ExtendScript backlog が theme-reconcile の retry 地平（3回/累計20s）を超え、app.json→theme.css 投影が永久 skip されていたこと。`484f2e2c` で retry を 5回/累計約110s に拡大し per-attempt 記録を追加。journeys run で sandbox activation が PASS（accent probe 解消）を実機確認。
- **modeless realm の cloud gateway 未初期化（#1061 本体）**: `7899b681` で modeless surface に panel 同等の gateway boot を適用（preset-tool pool slot と update-bus responder の二重初期化も同時修正）。online suite 5/5 PASS が gateway 起動を実機で裏付け。
- **online install の誤ルーティング**: catalog の content type と配布形態の混同により、official loose-file entry（`work-area` の `.jsx`）が ADR-0009 package pipeline に流れ `PackageError::Archive` → 「catalog server rejected」と誤報していた。`5afa6fcb` で `creatorId` provenance を Rust→IPC→TS end-to-end 化し `.zip`/content-type 推測を撤去、`d6e07ab6` で `Archive` を `invalid_package` stable error に分離。preview catalog への実測で download→sha256→local 登録の経路を確認済み。AE 上での install→Scripts menu 実行は UC-F01 live leg case（`3fd9b059`/`4e6c7ae3`）が担当し、GUI session 障害で未実施。
- **evalScript transport 計測（#1061 item3）**: `e6e084ee` で queued/active/waitMs の stats、timeout 500ms→2s、theme-lock poll backoff、journey per-attempt 記録、`no-rescue-retries` check を追加。journeys run.json の各 case に attempt 記録が出ていることを確認。

## UC-J02 FAIL の分析（host confirm gate）

- 症状: preset 削除時の ExtendScript `confirm()` に対する host modal（Win32 `#32770` "Script Alert"）が 120s poll 内に出現せず FAIL。preset は retained（= JS 側 gate は動作）。
- 計測結果（`62c94dd2` の probe）: poll 中の dialog-presets / dialog-preset-library 両 surface で evalScript bridge は健全（`1+1` が +20s/+70s で応答）。JS thread 凍結・engine wedge は否定。
- 対照実験: 同一 API で手動 `confirm()` を発火すると `#32770` は正常出現・dismiss 可能。機構自体は健全。
- 結論: 自動 run 中に限り modal が render されない間欠事象。`docs/verification/release-candidate-0-14-0.md` 記載の pooled `dialog-*` surface の CEPHtmlEngine/libcef 間欠クラッシュ（ae-a8n#483 系）と同族。製品コードの欠陥とは断定しないが、host modal の render 信頼性は未解決の既知リスクとして残る。
- harness 側の対応: `host-dialog.ts` は run identity（pid suffix の task/dir）・AE instance 特定（CDP port→AfterFX pid、複数候補は refuse）・dialog 標的化（#32770 + script-title 優先 + ボタン label 一致）・teardown cleanup・request path の run dir 限定・ExecutionPolicy Bypass 撤去（RemoteSigned で不要）・task ExecutionTimeLimit 45s を実装済み（`67f1a639`, `cce3d51f`）。

## ホスト環境メモ

- 13:00 JST 頃から session 1 で GUI window を作成できない障害が発生（AfterFX/notepad とも `MainWindowHandle=0`、system 全体で可視 window 0 件、session-1 プロセスは生存・CPU 前進）。原因未特定。devnode は dedicated test box のため GUI session の復旧が live 検証の前提。
- `uuu-win` の tailnet 表示は offline だが `uuu-win-1`（100.68.136.127）経由で ssh 到達可能。既定 identity は拒否され `id_ed25519_devices` が必要。
- devnode checkout は `5d424277 → 4e6c7ae3` に fast-forward 済み。`scripts/cep/operationWorkerUpdate.ts` の未 commit local patch（dev worker を preview catalog へ向ける `deployment.preview.origin` 引数）は温存。
- ae-a8n dispatcher の Startup entry（`a8n-dispatcher.jsx`、AE 2027 per-user Startup folder）を再 install 済み。

## 補足: macOS AE2027 での ae-a8n dispatcher 不通（同日調査）

macOS lane（内蔵 AE 27.0x78）で dispatcher heartbeat（`~/.ae-a8n/dispatcher/state.json`）が 12/13 以降停止している件を切り分けた。判明事項:

- **`Pref_SCRIPTING_FILE_NETWORK_SECURITY` が `"0"`** の間、 unattended script context（Scripts/Startup folder、`app.scheduleTask` callback）では `File.write()` が `ReferenceError`（description 空）を投げ、`File.open("w")`/`close()` は成功する。DoScript 同期 context では書き込み可能。環境設定 txt の直接編集は AE2027 に無視され（終了時に `"0"` へ巻き戻る）、**Preferences > スクリプトとエクスプレッション > 「スクリプトによるファイルへの書き込みとネットワークへのアクセスを許可」を UI で ON にする必要がある**。UI 設定後は txt に `"1"` が正しく書き戻され、Startup context の write も回復することを marker file で確認済み。
- ただし pref=1 復旧後も **`app.scheduleTask` の scheduled task が発火しない**（DoScript/Startup いずずれの context から schedule しても callback が走らず、dispatcher の tick が一度も回らない）。state.json は activation 時の 1 回だけ更新され `lastTick` が凍結する。`ae-a8n@0.6.0`/`0.7.0` いずれも `app.scheduleTask` 方式のため、AE2027 での scheduleTask 非動作は **ae-a8n upstream の対応が必要な互換性問題**と判断。macOS lane の E2E（evalScript 経路）はこれが解消されるまで BLOCKED。
- AE2027 は quit 時に環境設定 txt を in-memory 値で上書きするため、txt 直編集は必ず巻き戻る。disk cache 警告（dialog）は「表示しない」を選択して抑止済み（`Max Size 3`=1GB も設定済みだが `Minimum Volume Free Space`=10GB 未満のため根本解消にはならない）。

## 続報: re-audit 対応（comment-8024202802）— `f9915b49` / `36d1ead5` / `7018278d`

- **creatorId wire-boundary（`f9915b49`）**: catalog detail の `creatorId` を raw JSON 段階で検査し、absent と present-invalid（null / 非文字列 / 空 / 非 slug）を区別して拒否。community entry は `creatorId` 存在時に `{contentId}-r{revision}.zip` 単一 archive を必須化。反例テスト 7 件追加（`cargo test -p ty-plus-online` 33 件 PASS）。TS 側 `isCatalogPackageEntry` も `typeof string` + slug pattern で fail-closed 化。
- **host-dialog harness 境界（`36d1ead5`）**: stale task sweep を owner pid 生存判定に変更（live runner の task を unregister しない）。request script/out の包含判定を `GetFullPath` canonical 化 + parent==run dir 完全一致に強化（sibling prefix・`..` traversal を拒否）。request を呼出毎の `request-<pid>-<seq>.json` に分離し atomic claim、task を `-MultipleInstances Parallel` + drain loop 化。`.done` marker に child exit code を載せ非 0 を error 化。run dir sweep も owner pid 生存判定へ（長時間 idle の live suite が dir を失う潜在 bug を同時解消）。局所テスト 6 件追加。
- **UC-F01 exact contract（`7018278d`）**: 「任意の script row」選択を廃止し contentId=`work-area`（= `services/catalog/contents/work-area/entry.json` rev 1）に pin。snapshot 内で既存 `sourceCatalogId=work-area` row を purge して fresh Download を必須化（Already-downloaded fallback 撤去）。download 済み bytes を size=2541 / sha256=`00bc0603…a9e98`（実 asset と照合済み）で検証。不正 download → `upsertLocalPreset` 非呼出・alert 非表示の corruption→未登録契約テストを `operations.test.ts` に追加（17 件 PASS）。
- **devnode worker origin patch の再現可能な記録**: `scripts/cep/operationWorkerUpdate.ts` の未 commit local patch（dev worker を preview catalog origin へ向ける引数追加）。`git diff` 出力をそのまま再現可能:

```diff
 export async function buildDevelopmentWorker(
 	distRoot = path.resolve("dist", CEP_DEV_DIR),
 ): Promise<DevelopmentWorkerBuildResult> {
-	return buildWorker(distRoot, () => ({
-		mode: "development-unsigned",
-		buildProfile: "development",
-	}));
+	return buildWorker(
+		distRoot,
+		() => ({
+			mode: "development-unsigned",
+			buildProfile: "development",
+		}),
+		undefined,
+		deployment.preview.origin,
+	);
 }
```

  適用方法: devnode checkout で `git apply`（上記 diff）→ `bun run build:cep:dev`。恒久化するなら `buildWorker` の引数を option 化して origin を明示注入する形が筋（現状は positional `undefined` 渡し）。
- **残件**: UC-F01 live leg の実機実行（GUI session 復旧待ち）、UC-F01 の local→Run 分離 case（snapshot-restore 設計上、別 case は自前 registration が必要。download leg 実機 PASS 後に実施判断）、独立修正の ticket PR 分離判断、#1025/#888 の freeze 後受入集約。
