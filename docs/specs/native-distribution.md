# ネイティブ版の更新と診断

[#1100](https://github.com/ido-bata/ty-plus/issues/1100) は開発診断、配布物の検証、配布物と保存データを一組にした世代の切り替えと復帰を扱う。以下は更新処理を呼び出す側の実装手順。[#1125](https://github.com/ido-bata/ty-plus/issues/1125) で設定画面からの更新開始、worker による取得、次回起動時にパネルと worker が使う配布先・保存先の選択を接続する。試験専用の `.ty-plus-test-copy` を旧 CEP 原本に置かない。

## 起動中の予約

製品パネルは `Running::attach` で確定済みの世代を開き、共有ロックを保つ。[更新の確認と予約](../../native/delivery/update.md) は保存処理のスレッドで行う。`Review::check` が `Download` を返したら、利用者の承認後にだけ再照合と取得を行う。`Quarantine` を返した場合は、無効な予約の隔離を利用者に確認する。いずれの操作も、表示中の世代や購読先が変わったら拒否する。通信断で延期中の正常な予約は隔離しない。

## 停止後の適用と初回導入

起動中に予約した候補を適用するには、以下の手順で排他ロックを取得し、`Store::resume_reserved` へ停止確認、配布元、一覧取得、試行起動の検査を渡す。予約の記録が欠落・破損していれば候補を隔離して停止する。停止の判定と隔離した初回起動の接続は [#1145](https://github.com/ido-bata/ty-plus/issues/1145) で扱う。

初回導入など予約を経由しない場合は次の手順を使う。

1. 専用ルートと実行環境の `Target` を指定して `Store::open` を呼ぶ。移行元には旧 CEP 原本の絶対パスと版を渡す。CEP のない環境では `Store::fresh` を使う。起動時も同じ方法で開くと、中断した試行の印があれば直前の確定版を選び直す。
2. 通信前に `Store::subscription()` を呼ぶ。現在の保存先の `settings/app.json` から `ui.updateChannel` を読み、指定がなければ導入版のチャンネルを使う。初回導入の既定は Stable。設定が読めない、形式が壊れている、未知のチャンネルが指定されている場合は理由を表示して取得を止める。
3. 公式 GitHub Releases の一覧を `Store::check_updates(&releases)` に渡す。対象 OS・CPU と購読先に合う最新の公開版を選ぶ。CEP 用の ZIP と ZXP は対象外。`Ok(None)` なら更新はない。`Ok(Some(update))` なら `update.candidate()` の版、対象、URL と SHA-256 を確認し、利用者が選んだ候補だけを worker 側（#1096）で取得する。受信は 256 MiB 以下に制限する。通信断なら起動中の版を維持する。配布物にトークンを置かない。
4. 呼び出し元で AE、worker と他の書き込み元の停止を確認する。確認できなければ適用を延期し、無断で終了させない。`Store::update(&update, bytes, publisher, check)` に確認済みの候補、ZIP のバイト列、信頼済み配布元の証明書 SHA-256、隔離した起動確認の関数を渡す。証明書の値を ZIP から取得してはならない。保存先、導入中の版、購読先が変われば再確認を求める。内容、OS 署名の検査が通るまでデータ移行に進まない。
5. 起動確認には新しい配布先と [移行コピー](../../native/workspace.md) の組だけを使う。起動できなかった場合はエラーを返す。成功後に `activation.json` を置き換え、`current()` が新しい組を返す。切替後に問題が判明したら AE と worker を止め、`rollback()` で直前の組に戻す。移行直後なら `distribution` は `None` になり、CEP 原本を再び使用する。更新後にコピーだけに加えた変更は旧版に書き戻さない。

[停止後の試行と復旧](../../native/delivery/update.md)では、パネルが保持する共有ロック、更新プログラムの排他ロック、旧保存先の書き込みロックを使い分ける。AE、レンダラーや worker の停止を確認できない場合は適用を延期する。署名済み worker の隔離試行と次回のパネル起動は別々に確認する。試行に失敗した場合は確定前の組を維持し、中断した世代のファイルを自動削除しない。システム電源断、外部からの同時改変、AE の走行中に MediaCore を置き換える動作は保証しない。

## 仮の配布形式

[配布名](../../scripts/package/release/version.ts) と [購読先](../../src/management/online/update/channel.ts) を Bun で照合し、Rust の更新処理は同梱した `policy.json` を読む。製品の更新処理に Bun や CEP は不要。単一ボリュームの ZIP には以下の通常ファイルだけを格納し、ディレクトリ項目、コメント、同名ファイルを含めない。

| 対象 | ファイルと判定 |
| --- | --- |
| 共通 | `LICENSE`、`THIRD-PARTY-NOTICES.md`、`native.json`。形式 `ty-plus.native/1`、`releaseVersion`、`platform`、`profile=release`、`e2e=false` と `plugin`・`worker` の SHA-256 を検査する。 |
| macOS | `TyPlus.bundle/Contents` に `Info.plist`、`PkgInfo`、`MacOS/TyPlus`、`Resources/TyPlus.rsrc`、`_CodeSignature/CodeResources`。本体と worker に arm64 と x86_64 の両スライスを要求する。両方で厳格な署名検証、Developer ID Application、公証済みの Gatekeeper 判定を要求する。 |
| Windows | `TyPlus.aex` と worker を x64 の DLL・実行ファイルとして区別する。仮の判定では両方に有効な Authenticode を要求する。旧 CEP 版の未署名 worker の扱いを引き継がない。 |
| worker | macOS は `Contents/Resources`、Windows は ZIP 直下を基準に `worker/manifest.json` と `worker/versions/<sha256>/<platform>/operation-worker[.exe]` を照合する。 |

worker の manifest は 128 KiB 以下で、対象 OS 一つの署名と `trust.mode=release` を必要とする。`trust.signature` があれば同じ署名方式と証明書を照合する。`productVersion` と `extensionVersion` は更新先の数値版に一致させる。例として `0.15.0-beta.3` のときは両方が `0.15.0` になる。`protocolVersion` と `capabilities` は[生成済み仕様](../../rust/crates/protocol/generated/wire.schema.json)の版と識別子の集合に一致させる。順序は問わず、欠落や重複、通信メソッド名の混入は拒否する。Windows では読み込んだモジュールを基準に保存先と worker を選ぶ。AE へのパネル登録と署名済み配布物の動作は実機で確認する。

## 観測と開発診断を照合する

[隔離した試験セッション](native-observation.md) で `e2e` を有効にした場合に限り、以下の定型入力を使う。実機での先行確認は [#1120](https://github.com/ido-bata/ty-plus/issues/1120) の認定を待つ。

1. パネルを開いて `invoke diagnostics "all"` で AE の版、CPU、OS を読む（UC-H01）。版の取得に失敗した場合はエラーとして記録される。
2. 引数なしの `invoke observe` で [#1097](https://github.com/ido-bata/ty-plus/issues/1097) の観測結果を取得する。`session` と配列の `layers` が同じ階層にあり、コンポやフレームレートが残ることを確認する。診断処理は成功した応答を加工せず、履歴にも取り込まない。
3. `invoke observe {}` で読み取り前の拒否を確認する。`invoke diagnostics "errors"` で発生元 `observe`、ソースファイル名と行番号を確認する（UC-G04）。エラー本文、プロジェクト名、入力値は履歴に残さない。任意の式を受け付ける入口は設けない。
4. `invoke diagnostics "all"` でパネルの処理開始・終了とエラーを連番で照合する。パネルを開き直しても同じ AE セッションの直近 128 件まで再表示できる。`invoke diagnostics "clear"` で履歴だけを消し、観測結果が変わらないことを確かめる（UC-G01、G02）。

## 通常の PR と実機で確認する範囲

`native/check.sh` は模擬 ZIP の対象違い・余分なファイル・改変・試験機能・署名要件、専用フォルダーでの新規導入・移行・中断・再起動・復帰を検査する。実行できない模擬バイナリと試験用の署名・起動応答を使う。検査の対象は配布物を受理または拒否する判断と、失敗後に選び直した世代の内容まで。

通常ビルドについては [機能設定と命令の登録箇所](../../native/delivery/policy.test.ts) を照合する。`probe` は `e2e` のときだけ組み込み、通常ビルドでは aepic の試験通信を有効にしない。[配布検査](../../native/delivery/src/package_tests.rs) は、模擬バイナリに試験用識別子を混ぜて SHA-256 を計算し直した場合にも拒否する。ソースと既知の識別子の検査だけでは実配布物のロード可否、未知の機密情報や試験機能の不在は保証できない。

実配布物での署名・公証と隔離属性を保った初回ロードは [aepic #6](https://github.com/ido-bata/aepic/issues/6)、Windows 版のロードと SmartScreen・Smart App Control の挙動は [aepic #7](https://github.com/ido-bata/aepic/issues/7) に依存する。候補確定後は [#1101 の配布・復旧の判定手順](../verification/native-rollout.md) に従い、UC-H07〜H09、配布版での命令受付の不在、開発版の診断表示を両 OS で確認する。
