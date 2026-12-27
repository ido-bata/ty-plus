# ネイティブ版の更新予約と起動世代の検証

導入済みの保存先を開く際に、プラグインと worker の世代、署名、版、実行形式とマニフェストの能力を調べる。照合後のコピーだけを `--native-release describe` で起動する。製品版、プロトコル版、OS、CPU、対応操作が一致し、正常終了したときだけ保存先を開く。この確認は一覧の取得や CEP の保留中の更新処理を呼ばない。応答が一致しても異常終了なら拒否する。

[#1125](https://github.com/ido-bata/ty-plus/issues/1125) では、利用者が承認した版だけを予約し、更新に失敗しても直前の配布物と保存データを一緒に開けることを確認する。世代とは、同じフォルダーに置いた配布物 `distribution` と保存データ `ty-plus` の組を指す。

## パネルで予約しても稼働中の版は変わらない

1. 製品版の設定画面で Stable、Beta、Insider のいずれかを保存し、**Check now** を押す。設定の破損や未対応の版を検出した場合は、通信を始めずに理由を表示する。
2. 署名を照合した同梱 worker が公開リリースを最大 100 件ずつ 5 ページまで取得する。購読先、導入版、OS、CPU に合う最新のネイティブ ZIP を選ぶ。先頭ページが Insider 版だけでも次のページを調べる。CEP 用 ZIP と ZXP は候補から外す。
3. 版、購読先、対象、URL、SHA-256 を確認する。**Cancel update** で取り消すと ZIP の取得は始まらない。**Download and reserve** を押すと一覧を再取得する。候補が変わったら承認を取り直す。
4. worker は 256 MiB を超える ZIP を拒否する。パネル側は子プロセスの正常終了、受信内容と書き戻したファイルの SHA-256、保存先と購読先を照合する。予約が成立すると、導入先の `pending-update` に `archive.zip` と `reservation.json` がそろう。この時点で `activation.json` の選択は変わらない。

## 更新が予約済みと表示されたら

**Check now** は通信の前に予約を調べる。正常な予約は残る。通信が切れた場合は接続が戻るまで、AE や書き込み処理が動いている場合は作業を保存して終了するまで、適用を延期する。

予約の記録がない、読み取った内容が壊れている、または導入版や購読先と一致しない場合は、パネルで次の操作を選べる。

- **Keep reservation** を押すと予約をそのまま残す。
- **Set aside reservation** を押すと、表示中の世代と予約をもう一度調べる。正常な予約に戻っていれば何も変更しない。無効なままなら、フォルダーごと `quarantine-*` の下へ移して診断用に残す。

隔離しただけでは取得も適用も始まらない。**Check now** で候補を確認し直し、**Download and reserve** で再予約する。隔離先の識別子を使って、別のパネルで隔離前に開いた候補や確認も失効させる。診断用のフォルダーは移動せずに残す。

## 設定ファイルが開けないとき

[導入版の保存先](../tiles/src/workspace/mod.rs) は、初回の照合が済んだプラグインと同じ世代に限る。再読込と書き込みの前にも、選択中の世代、配布情報、保存先、試験用の印の有無を調べる。異なるプラグインの場所や開発時の設定からは開けない。

`settings/app.json` が壊れているときは、配置や操作を読み込む前に Workspace で復旧を選べる。確認後、壊れたファイルを保存してから前回の設定を戻す。復旧した保存先を開き直し、初めてタイルや Quick を使えるようにする。新しい版の設定が残っている場合は復旧で上書きしない。

## 停止後にだけ適用する

製品版は読み込んだプラグインの位置から `Running::open_panel` を呼ぶ。`Running::attach` と同じ条件で確定済みの世代を選び、AE セッション中は `update.lock` の共有ロックを保つ。別の世代や試行中の世代、開発用の `.ty-plus-test-copy` がある保存先は拒否する。CEP 原本にこの印を付けない。

[#1145](https://github.com/ido-bata/ty-plus/issues/1145) の[更新プログラム](src/store/updater_cli.rs)は AE を終了した利用者が明示的に起動する。新規導入では `ty-plus-updater STORE`、移行済みなら `ty-plus-updater STORE ORIGINAL_CEP_DIRECTORY ORIGINAL_VERSION` で導入元と版を照合する。パスは絶対パスを使う。候補のパスや発行元のハッシュは引数に取らない。署名済みの更新プログラム自身から発行元を確認し、現行版の署名済み worker から候補を取り直す。

適用前には AE、レンダラー、worker の稼働を確認する。プロセスの一覧を取得できなければ開始しない。パネルが閉じたことや `update.lock` の取得だけでは停止を証明できないため、保存処理と worker のロックも確認する。確認前にほかのプロセスを終了させない。処理中なら予約を残す。新しい版の確定直前には旧世代への書き込みを排除した状態でもう一度稼働状況を確認する。

| 条件 | 確認する結果 |
| --- | --- |
| 承認前の取消、取得中にパネルを閉じた場合、受信内容の不一致 | 新しい予約を作らず、現在の世代を維持する |
| 停止確認の失敗、適用前の一覧再取得で通信断 | 予約を残し、次の試行で停止状態と候補を再確認する |
| 停止後の初回確認や、候補を取得した後の再確認で `reservation.json` が欠落・破損 | 予約を隔離し、試行を開始しない。パネルから再予約できる |
| 保存先・導入版・購読先・候補の変更、予約済み ZIP の改変 | 切り替えを拒否する。同じ承認で別の配布物を適用できない |
| 署名の不一致、初回起動の失敗、試行途中の中断 | 確定前の組を維持し、次に `Store` を開くと直前の組を選ぶ |
| 更新成功後の `rollback()` | 配布物とデータをそろえて戻す。旧 CEP 原本への書き戻しも同じ予約の再実行もない |

適用側は予約を `attempt-*` の下に移してから配布物の検査と試行に進む。診断用に残したファイルを手で予約先に戻さない。発行元の証明書は導入済み製品の信頼情報から取得する。ダウンロードした ZIP や一覧にあるハッシュだけでは発行元を確認できない。

## 試行と通常起動の境界

1. [試行時](src/store/launch.rs)には、対象 OS と CPU、プラグインと worker の形式・署名元・SHA-256、版・プロトコル・能力を確かめる。保存データは移行済みのコピーを検証する。通常のパネルも別の更新処理も、試行中の世代を開けない。
2. 選んだ配布物から複写した worker だけを一時領域で `--native-release trial` により起動する。引数はスロット、配布物・データ全体の照合結果、試行ごとに異なる一時領域を結び付けた値 1 件。パスや URL を渡さない。worker は通信、保存先の読書き、AE 起動、CEP 更新を行わず、照合値と自身のハッシュ、版、OS、CPU、プロトコル、対応操作を返す。応答が 4 KiB を超えた場合、10 秒を過ぎた場合、異常終了した場合、いずれかの値が一致しない場合は確定しない。
3. [切替処理](src/store/activation.rs)は、新旧の配布物とデータのパス、ファイル集合、サイズと内容を比較する。更新対象の選択を仮に書き換え、読んだ結果を再確認するまで `trial` と直前の選択を保持する。中断後に更新プログラムを開くと、前の配布物とデータへ一緒に戻る。試行が済む前に処理が止まった候補を再実行しない。
4. **初回の通常起動**ではパネルが読み込んだプラグインの位置から同じ世代の worker を検証し、通常の `describe` 応答と終了状態、保存先を照合する。署名済み worker の試行だけではパネル起動を確認したことにならない。試行に成功した後、パネルの初回起動が途中で止まった場合は繰り返し起動を拒否する。AE を閉じ、更新プログラムを再実行すると、直前の組を復元する。旧版がない新規導入では未選択へ戻す。
5. [起動結果](../workspace/src/generation/startup.rs)は選択中の世代についてだけ表示する。通信断・書込中なら原因を解消して更新プログラムを再実行する。切替失敗や中断後は「Check now」から承認を取り直す。表示用ファイルが読めなくても通常の制作は続けられる。

[プラグインの探索](../panel/src/installation/mod.rs)は macOS のバンドルと Windows x64 の `TyPlus.aex` を区別する。Windows では読み込んだモジュールの位置を取得し、配布先直下を基準に worker と Authenticode の発行元を照合する。Windows 版の AE への登録、ドックへの埋め込みは [aepic #6](https://github.com/ido-bata/aepic/issues/6)・[aepic #7](https://github.com/ido-bata/aepic/issues/7) の対応を要する。現時点では Windows 版を実際にロードできるとは判定していない。

## 一時領域で個別に試す

リポジトリのルートで、Bun、Rust stable と依存パッケージが準備済みの環境を使う。試験は模擬 ZIP、署名応答、Bun の子プロセスで再現する。AE の起動や実際の更新サーバーへの接続は不要。各コマンドの出力で対象のテストが 1 件以上走ったことを確認する。

```sh
export TMPDIR="$PWD/.tmp/runs/1145"
export TMP="$TMPDIR" TEMP="$TMPDIR"
mkdir -p "$TMPDIR"
bun test ./native/panel/tests/installation.test.ts
cargo +stable test --offline --locked --manifest-path native/workspace/Cargo.toml --lib generation::
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --features installed --test installed
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --features installed --test components an_unidentified_plugin_cannot_open_a_workspace_in_the_dock -- --exact
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --features installed --lib workspace::installed::
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --lib updates::
cargo +stable test --offline --locked --manifest-path native/tiles/Cargo.toml --lib worker::
cargo +stable test --offline --locked --manifest-path native/delivery/Cargo.toml --all-targets
# Run the worker tests on macOS or Windows.
cargo +stable test --offline --locked --manifest-path rust/Cargo.toml -p ty-plus-operation-worker --bin ty-plus-operation-worker native_release::
cargo +stable test --offline --locked --manifest-path rust/Cargo.toml -p ty-plus-operation-worker --test executable_process isolated_trial_identifies_the_verified_worker_and_only_the_requested_attempt
```

[製品入力の試験](../tiles/src/updates.rs) は、初回と再予約のそれぞれで、一覧の取得、承認後の再取得、ZIP 取得の順と回数を調べる。破損の確認、取消、隔離で通信が増えないことも確かめる。

[予約と復旧の試験](src/store/reservation_tests.rs) では `missing_receipt_requires_new_approval` と `truncated_receipt_requires_new_approval` が、予約ファイルの欠落と途中で切れた JSON を再現する。隔離した ZIP の内容、旧版の実行ファイル、利用者設定、選択中の世代を比較し、新たに承認して予約できることを検査する。停止前の拒否、通信復旧後の再試行、試行中断後の保存先とファイル内容も照合する。

### 移行した設定と画像を同じ世代で再利用する

[製品構成の試験](../tiles/src/workspace/installed.rs) では、模擬配布物と移行コピーを用意する。製品の入口は同梱 worker を検証できない模擬配布物を拒否する。その後、単体試験内だけで `Running::attach` が返した確定世代の共有ロックを登録し、次を調べる。

| 経路 | 入力と結果 |
| --- | --- |
| [Workspace の保存と復旧](../tiles/src/workspace/controls.rs) | CPUI で日本語と `#3366ff` を選び、保存して再読込する。英語に変えて再保存し、設定を破損させる。確認前は元のバイト列が残り、確認後に日本語と配色、編集対象外の値まで戻る。 |
| [Library の画像](../tiles/src/preview.rs) | 開発用コピーの印を要求していたため、製品の画像読込が失敗していた。修正後は同名 PNG の縮小画像を読み、別の PNG に差し替えて再読込する。64 × 32 px で赤成分が 25 から 75 に変わり、元画像は変わらない。 |
| 保存枠・Quick・5 面目のタイル | 各 CPUI 部品を押して別のコンポで同じフェードを再利用する。制御した選択は 24 fps、IN 点 1 秒、不透明度 75%。6 フレームのフェードは 1 秒から 1.25 秒までとなる。世代失効後は、表示済みの 3 操作からの追加呼出がすべて 0 件。 |
| [原本・試験印だけのコピー・失効した世代](../tiles/src/workspace/controls.rs) | 保存先、画像の読込と差し替え、タイルの読込を拒否する。下位の保存処理で取り出した有効な `.ffx` タイルを渡すと、修正前は原本で配送要求が 1 件発生した。修正後は 3 条件とも 0 件。原本と製品データに開発用の印は付かない。 |

この試験で確認するのは CPUI 部品の入力、保存先の照合、ファイルの変化、操作内容と配送回数まで。AE でのキー生成、署名済み worker の起動、Windows のパネル起動は含まない。上記の worker 本体の検査は Windows または macOS で行う。

[起動試験](src/store/launch_tests.rs)では新規・移行の両方について署名応答と配布物を制御し、別プロセスから返された試行結果、次回の通常応答、選択した保存先とバイト列、元の世代への復帰を照合する。[障害試験](src/trial.rs)は旧世代を使用中の 2 プロセス、仮選択直後の中断と初回パネル起動の失敗を扱う。診断用の固定入力や任意評価を製品版に加えない。UC-G01・G02・G04 と H01 の開発用診断は従来の検査を使う。

## 同梱した実行ファイルの応答を確かめる

Windows と macOS の CI では、開発用の配布物に同梱した未署名の worker に対しても [起動試験](../../rust/apps/operation-worker/tests/executable_process.rs) を行う。マニフェストのハッシュを渡して `--native-release describe` で起動し、通信せずに製品版、プロトコル版、OS、CPU、対象の操作を返して正常終了することを照合する。ハッシュが違う場合は標準出力と標準エラーの両方が空で、終了コードが 0 以外になることを確認する。

この試験は worker 自身の応答を検査する。製品のパネルが未署名の実行ファイルを起動することは許可しない。パネル側では起動前に署名と発行元を照合する。

## 実環境での確認が残る範囲

停止を確認して更新処理を呼び出す外部ランチャー、隔離した初回起動、再起動時に AE が新しいプラグインを読み込む経路、復旧結果の画面表示は [#1145](https://github.com/ido-bata/ty-plus/issues/1145) で接続する。予約完了の表示だけで適用成功とは判定できない。

[配布検査の仕様](../../docs/specs/native-distribution.md) に沿った macOS の署名・公証、Windows の Authenticode、実際の通信と両 OS での worker 起動・終了は、[候補版の受入手順](../../docs/verification/native-rollout.md) で検証する。試験用の署名応答や模擬バイナリの結果で代用しない。
