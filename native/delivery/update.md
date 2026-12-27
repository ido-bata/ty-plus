# ネイティブ版の更新予約と起動世代の検証

導入済みの保存先を開く際に、プラグインと worker の世代、署名、版、実行形式とマニフェストの能力を調べる。照合後のコピーだけを `--native-release describe` で起動する。製品版、プロトコル版、OS、CPU、対応操作が一致し、正常終了したときだけ保存先を開く。この確認は一覧の取得や CEP の保留中の更新処理を呼ばない。応答が一致しても異常終了なら拒否する。

[#1125](https://github.com/ido-bata/ty-plus/issues/1125) では、利用者が承認した版だけを予約し、更新に失敗しても直前の配布物と保存データを一緒に開けることを確認する。世代とは、同じフォルダーに置いた配布物 `distribution` と保存データ `ty-plus` の組を指す。

## パネルで予約しても稼働中の版は変わらない

1. 製品版の設定画面で Stable、Beta、Insider のいずれかを保存し、**Check now** を押す。設定の破損や未対応の版を検出した場合は、通信を始めずに理由を表示する。
2. 署名を照合した同梱 worker が公開リリースを最大 100 件ずつ 5 ページまで取得する。購読先、導入版、OS、CPU に合う最新のネイティブ ZIP を選ぶ。先頭ページが Insider 版だけでも次のページを調べる。CEP 用 ZIP と ZXP は候補から外す。
3. 版、購読先、対象、URL、SHA-256 を確認する。**Cancel update** で取り消すと ZIP の取得は始まらない。**Download and reserve** を押すと一覧を再取得する。候補が変わったら承認を取り直す。
4. worker は 256 MiB を超える ZIP を拒否する。パネル側は子プロセスの正常終了、受信内容と書き戻したファイルの SHA-256、保存先と購読先を照合する。予約が成立すると、導入先の `pending-update` に `archive.zip` と `reservation.json` がそろう。この時点で `activation.json` の選択は変わらない。

## 停止後にだけ適用する

製品版は読み込んだプラグインの位置から `Running::attach` を呼ぶ。確定済みの世代を選び、AE セッション中は `update.lock` の共有ロックを保つ。別の世代や試行中の世代、開発用の `.ty-plus-test-copy` がある保存先は拒否する。CEP 原本にこの印を付けない。

適用側は、AE、worker、ほかの書き込み処理がすべて停止したことを確認し、排他ロックを持つ `Store` から `resume_reserved` を呼ぶ。パネルが閉じたことやロックの取得だけでは停止を証明できない。停止を確認できなければ予約を維持する。プロセスを強制終了しない。

| 条件 | 確認する結果 |
| --- | --- |
| 承認前の取消、取得中にパネルを閉じた場合、受信内容の不一致 | 新しい予約を作らず、現在の世代を維持する |
| 停止確認の失敗、適用前の一覧再取得で通信断 | 予約を残し、次の試行で停止状態と候補を再確認する |
| 保存先・導入版・購読先・候補の変更、予約済み ZIP の改変 | 切り替えを拒否する。同じ承認で別の配布物を適用できない |
| 署名の不一致、初回起動の失敗、試行途中の中断 | 確定前の組を維持し、次に `Store` を開くと直前の組を選ぶ |
| 更新成功後の `rollback()` | 配布物とデータをそろえて戻す。旧 CEP 原本への書き戻しも同じ予約の再実行もない |

適用側は予約を `attempt-*` の下に移してから配布物の検査と試行に進む。診断用に残したファイルを手で予約先に戻さない。発行元の証明書は導入済み製品の信頼情報から取得する。ダウンロードした ZIP や一覧にあるハッシュだけでは発行元を確認できない。

## 一時領域で個別に試す

リポジトリのルートで、Bun、Rust stable と依存パッケージが準備済みの環境を使う。試験は模擬 ZIP、署名応答、Bun の子プロセスで再現する。AE の起動や実際の更新サーバーへの接続は不要。各コマンドの出力で対象のテストが 1 件以上走ったことを確認する。

```sh
export TMPDIR="$PWD/.tmp/runs/1125"
export TMP="$TMPDIR" TEMP="$TMPDIR"
mkdir -p "$TMPDIR"
bun test ./native/panel/tests/installation.test.ts
cargo +stable test --offline --locked --manifest-path native/workspace/Cargo.toml --lib generation::
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --features installed --test installed
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --lib updates::
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --lib worker::
cargo +stable test --offline --locked --manifest-path native/delivery/Cargo.toml --lib store::
cargo +stable test --offline --locked --manifest-path rust/Cargo.toml -p ty-plus-operation-worker --bin ty-plus-operation-worker native_release::
```

[製品入力の試験](../tiles/src/updates.rs) では、一覧の取得、承認後の再取得、ZIP 取得の順と呼び出し回数を検査する。[予約と復旧の試験](src/store/reservation_tests.rs) では、停止前の拒否、通信復旧後の再試行、試行中断後の保存先とファイル内容を照合する。

## 同梱した実行ファイルの応答を確かめる

Windows と macOS の CI では、開発用の配布物に同梱した未署名の worker に対しても [起動試験](../../rust/apps/operation-worker/tests/executable_process.rs) を行う。マニフェストのハッシュを渡して `--native-release describe` で起動し、通信せずに製品版、プロトコル版、OS、CPU、対象の操作を返して正常終了することを照合する。ハッシュが違う場合は標準出力と標準エラーの両方が空で、終了コードが 0 以外になることを確認する。

この試験は worker 自身の応答を検査する。製品のパネルが未署名の実行ファイルを起動することは許可しない。パネル側では起動前に署名と発行元を照合する。

## 実環境での確認が残る範囲

停止を確認して更新処理を呼び出す外部ランチャー、隔離した初回起動、再起動時に AE が新しいプラグインを読み込む経路、復旧結果の画面表示は未接続。予約完了の表示だけで適用成功とは判定できない。

[配布検査の仕様](../../docs/specs/native-distribution.md) に沿った macOS の署名・公証、Windows の Authenticode、実際の通信と両 OS での worker 起動・終了は、[候補版の受入手順](../../docs/verification/native-rollout.md) で検証する。試験用の署名応答や模擬バイナリの結果で代用しない。
