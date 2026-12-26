# ネイティブ版の更新と診断

[#1100](https://github.com/ido-bata/ty-plus/issues/1100) の対象は配布物の選別、検証、データのコピーと復帰。配布先の登録、実際の署名・公証、公開、AE での起動判定は [配布・復旧の判定手順](../../docs/verification/native-rollout.md) に従って別に確認する。

## 更新を確認する

1. 専用ルートと実行環境の `Target` を指定して `Store::open` を呼ぶ。移行元には旧 CEP 原本の絶対パスと版を渡す。CEP のない環境では `Store::fresh` を使う。起動時も同じ方法で開くと、中断した試行の印があれば直前の確定版を選び直す。
2. 設定画面（#1098）からの確認時は、通信前に `Store::subscription()` を呼ぶ。現在の保存先の `settings/app.json` から `ui.updateChannel` を読み、指定がなければ導入版のチャンネルを使う。初回導入の既定は Stable。設定が読めない、形式が壊れている、未知のチャンネルが指定されている場合は理由を表示して取得を止める。
3. 公式 GitHub Releases の一覧を `Store::check_updates(&releases)` に渡す。対象 OS・CPU と購読先に合う最新の公開版を選ぶ。CEP 用の ZIP と ZXP は対象外。`Ok(None)` なら更新はない。`Ok(Some(update))` なら `update.candidate()` の版、対象、URL と SHA-256 を確認し、利用者が選んだ候補だけを worker 側（#1096）で取得する。受信は 256 MiB 以下に制限する。通信断なら起動中の版を維持する。配布物にトークンを置かない。
4. AE と書き込み元を停止し、`Store::update(&update, bytes, publisher, check)` に確認済みの候補、ZIP のバイト列、信頼済み配布元の証明書 SHA-256、隔離した起動確認の関数を渡す。証明書の値を ZIP から取得してはならない。保存先、導入中の版、購読先が変われば再確認を求める。内容、OS 署名の検査が通るまでデータ移行に進まない。
5. 起動確認には新しい配布先と [移行コピー](../workspace.md) の組だけを使う。起動できなかった場合はエラーを返す。成功後に `activation.json` を置き換え、`current()` が新しい組を返す。切替後に問題が判明したら AE と worker を止め、`rollback()` で直前の組に戻す。移行直後なら `distribution` は `None` になり、CEP 原本を再び使用する。更新後にコピーだけに加えた変更は旧版に書き戻さない。

排他対象は同じ専用ルートを使う更新処理。検査中の保存先は他の書き込み元から隔離する。中断した世代のファイルを自動削除しない。システム電源断、外部からの同時改変、AE の走行中に MediaCore を置き換える動作は保証しない。

## 仮の配布形式

[配布名](../../scripts/package/release/version.ts) と [購読先](../../src/management/online/update/channel.ts) を Bun で照合し、Rust の更新処理は同梱した `policy.json` を読む。製品の更新処理に Bun や CEP は不要。単一ボリュームの ZIP には以下の通常ファイルだけを格納し、ディレクトリ項目、コメント、同名ファイルを含めない。

| 対象 | ファイルと判定 |
| --- | --- |
| 共通 | `LICENSE`、`THIRD-PARTY-NOTICES.md`、`native.json`。形式 `ty-plus.native/1`、`releaseVersion`、`platform`、`profile=release`、`e2e=false` と `plugin`・`worker` の SHA-256 を検査する。 |
| macOS | `TyPlus.bundle/Contents` に `Info.plist`、`PkgInfo`、`MacOS/TyPlus`、`Resources/TyPlus.rsrc`、`_CodeSignature/CodeResources`。本体と worker に arm64 と x86_64 の両スライスを要求する。両方で厳格な署名検証、Developer ID Application、公証済みの Gatekeeper 判定を要求する。 |
| Windows | `TyPlus.aex` と worker を x64 の DLL・実行ファイルとして区別する。仮の判定では両方に有効な Authenticode を要求する。旧 CEP 版の未署名 worker の扱いを引き継がない。 |
| worker | macOS は `Contents/Resources`、Windows は ZIP 直下を基準に `worker/manifest.json` と `worker/versions/<sha256>/<platform>/operation-worker[.exe]` を照合する。 |

worker の manifest は 128 KiB 以下で、対象 OS 一つの署名と `trust.mode=release` を必要とする。`trust.signature` があれば同じ署名方式と証明書を照合する。`productVersion` と `extensionVersion` は更新先の数値版に一致させる。例として `0.15.0-beta.3` のときは両方が `0.15.0` になる。`protocolVersion` と `capabilities` は[生成済み仕様](../../rust/crates/protocol/generated/wire.schema.json)の版と識別子の集合に一致させる。順序は問わず、欠落や重複、通信メソッド名の混入は拒否する。Windows のパネルでの worker 起動は #1096 の対応待ち。

## 通常の PR と実機で確認する範囲

`native/check.sh` は模擬 ZIP の対象違い・余分なファイル・改変・試験機能・署名要件、専用フォルダーでの新規導入・移行・中断・再起動・復帰を検査する。署名判定の代役は Rust の試験用コードだけで使う。ヘッダーと既知の識別子の検査ではロード可否や未知の機密情報の不在は保証できない。

開発診断は [隔離した e2e ビルド](../panel/tests/README.md) に限る。UC-H01 はパネルを開いたときの固定入力 `app.version` と CPU・OS、UC-G01 は `diagnostics` の `"all"` と `"errors"`、`"clear"` で確認する。任意式の評価に代えて、決められた入力への応答と、それ以外の入力が拒否されることを検査する。UC-G02 はパネルを開き直して履歴の連番が維持されること、UC-G04 は観測失敗時に発生元と行番号が記録されることで確認する。履歴は同じ AE セッションの直近 128 件に限る。

実配布物での署名・公証と隔離属性を保った初回ロードは [aepic #6](https://github.com/ido-bata/aepic/issues/6)、Windows 版のロードと SmartScreen・Smart App Control の挙動は [aepic #7](https://github.com/ido-bata/aepic/issues/7) に依存する。候補確定後に UC-H07〜H09、配布版での命令受付の不在、実際の診断表示を両 OS で確認する。通常の PR の結果ではこれらを合格にしない。
