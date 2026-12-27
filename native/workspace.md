# ワークスペースをコピーして使う

[#1088](https://github.com/ido-bata/ty-plus/issues/1088) の Rust ライブラリは、既存のタイルの位置と参照先を保ったまま、ネイティブ版専用のコピーを作る。パネルからは読み込みと実行直前の照合をストレージ用のスレッドに渡す。

## コピーを検証してから切り替える

1. 旧版の書き込みを停止する。`migration::migrate` には旧管理ルートと移行先のセッションディレクトリを渡す。どちらも絶対パスで指定し、互いに入れ子にしない。移行先は他のプロセスから変更されない専用の場所を使う。
2. 処理中は [ADR-0006](../docs/adr/ADR-0006.md) の `locks/persistence.lock` を取得する。既存の `control/operation.lock` がある場合は OS の排他ロックも取る。競合時は他者のロックを解除せずに中断する。ロック、書きかけの JSON、パネルの一時履歴をコピーから除く。
3. 各ファイルの内容、カタログの種別と参照、5 パネルの配置、管理下の素材を一時ディレクトリで照合する。成功時だけ同じ親の `ty-plus` に名前を変更し、そのパスを返す。既存の移行先は上書きしない。失敗時は旧ルートを使い続ける。強制終了で残った一時ディレクトリは再開時にも参照しない。

`downloads/`、`assets/workspace/`、`presets/assets/` 内にあるプリセットと画像の絶対参照は、コピー側で管理ルートからの相対パスに変換する。管理下の参照先が失われていれば、素材を戻してからやり直す。AE Support Files などの外部パスは記録だけを残し、自動コピーも実行もしない。

## 配置と素材を別々に照合する

`Layout::read(root, panel)` のパネル番号は 1〜5。旧配列、`items`、旧版の `version` 付き配置を読み取れる。ファイルが未作成または空白なら `None` を返す。設定にプリセットの参照があるのに配置ファイルがない場合、移行を中断する。壊れた配置や種別の合わない参照もエラーになる。

`presets::load_ffx(root, panel)` は、同一プリセットを指す配置をそれぞれ `FfxTile` として上から下、左から右の順に返す。表示には `placement_id` と `rect`、参照には `preset_id` を使う。実行できない場合は `unavailable` に理由が入る。

実行の直前には `presets::resolve_ffx(root, panel, &tile)` で同じ配置、カタログの内容、ファイルのバイト列を照合する。変更や削除を検出したら表示を更新し、利用者の次の入力を待つ。返したパスを永続的な許可として扱わない。AE の選択と実行要求の失効は呼び出し側が検査する。

## パネルごとに履歴を保持する

`Layout::place`、`undo`、`redo` は保存処理が成功したときだけ履歴を進める。呼び出し側が排他制御と原子的な保存を担当する。再起動時には保存済みの配置から読み直す。履歴はセッション内に限り、AE の Undo には触れない。

## 言語と外観を保存する

[#1123](https://github.com/ido-bata/ty-plus/issues/1123) の設定は Workspace で開く。日本語と英語を切り替えると、ナビゲーションやフェード、イーズ、時間整列の操作名が変わる。利用者が付けた名前はそのまま表示する。アクセント、文字、ウィジェット、パネルの色と背景の不透明度は保存前に確認できる。Save で設定を残し、Discard でプレビューを取り消す。

Export colors は色の設定を JSON 欄に書き出す。読み込むときはその欄に貼り付けて Import colors を押す。取り込めるのは `accent-r/g/b` と `text-r/g/b` の各3成分、`color-ty-accent`、`color-ty-widget-bg`、`color-ty-bg-app`。Reset colors は色とテーマを初期値に戻す。いずれも Save までファイルを書き換えない。CPUI は `settings/app.json` の色を使い、CEP の `theme.css` は変更しない。

フィードバックの確認は下書きの文字数を調べ、結果をその場で表示する。外部には送信しない。アンカーと整列のジェスチャーは設定を保存できる。このパネルではまだそのジェスチャーを使えないため、チェック欄の上に保存のみであることを表示する。実際のジェスチャー、全画面の翻訳、保存先別の移行とワークスペース全体の復元は [#1143](https://github.com/ido-bata/ty-plus/issues/1143) で扱う。

## 設定の競合と破損から復旧する

保存時に共有ロックを取得し、変更した項目だけを最新の設定に反映する。ほかの画面で同じ項目が異なる値に変わった場合は保存を止める。変更内容を控え、Discard と Reload で現在の値を読み直す。権限不足のときはコピー先への書き込み権限を確認する。

別のコピーを開く前に本体と退避版の両方を読み込む。切り替えの確定後に読込が止まった場合、前のコピーでは操作できない。Reload を押すと現在選ばれている保存先を再検証する。前のコピーでの入力を新しい保存先に書き込むことはない。

正常な設定で Restore previous settings を確定すると、言語、色、テーマ、ジェスチャーだけを戻し、配置と購読先を保持する。本体の置き換えが終わるまで `settings/app.previous.json` に復元元を残す。本体を更新できたら、それまで使っていた設定を次の退避版にする。退避版の更新だけに失敗したときは `settings/app-previous-*.json` を確認する。

現在のファイルが壊れて読めない場合は、確認後に元のバイト列を `settings/app-damaged-*.json` に残してから、直前のファイル全体を戻す。退避済みの設定がない場合は初期設定への復旧を選べる。未対応のバージョンや壊れた退避ファイルは上書きしない。途中で止まった場合は [復旧状態ごとの確認手順](workspace/preferences.md) に従って再読込する。

## 検証手順

リポジトリのルートで実行する。

```sh
bun test ./native/workspace/tests/compatibility.test.ts
bunx --no-install tsc -p native/workspace/tsconfig.json
cd native/workspace
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
cd ../tiles
cargo test --locked --test preferences
```

[共通の設定例](workspace/tests/preferences.json) で CEP と Rust の初期値と保存差分を照合する。[画面外の入力試験](tiles/tests/preferences.rs) では CPUI の実際の入力欄とボタンを使い、保存、再読込、破損からの復旧、フィードバックの模擬応答を検査する。

[共通の匿名データ](workspace/tests/compatibility.json) を CEP と Rust の両方で読み書きする。Stable v0.13.1 の `grid-document.ts` と v0.14 系の `gridModel.ts` は同じ内容で、両版のプリセット JSON 処理の差はコメントのみ。テストではこの形式を使い、移行後に旧ルートを外してから複製タイルの参照先を照合する。

実データでの動作、Windows 上の再解析ポイントと排他制御、コピー中に非協調のプロセスがファイルを差し替える状況は未確認。パネル接続は [#1087](https://github.com/ido-bata/ty-plus/issues/1087)、実機での移行と復帰は [#1101](https://github.com/ido-bata/ty-plus/issues/1101) で扱う。
