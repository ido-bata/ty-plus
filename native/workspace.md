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

## 検証手順

リポジトリのルートで実行する。

```sh
bun test ./native/workspace/tests/compatibility.test.ts
bunx --no-install tsc -p native/workspace/tsconfig.json
cd native/workspace
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
```

[共通の匿名データ](workspace/tests/compatibility.json) を CEP と Rust の両方で読み書きする。Stable v0.13.1 の `grid-document.ts` と v0.14 系の `gridModel.ts` は同じ内容で、両版のプリセット JSON 処理の差はコメントのみ。テストではこの形式を使い、移行後に旧ルートを外してから複製タイルの参照先を照合する。

実データでの動作、Windows 上の再解析ポイントと排他制御、コピー中に非協調のプロセスがファイルを差し替える状況は未確認。パネル接続は [#1087](https://github.com/ido-bata/ty-plus/issues/1087)、実機での移行と復帰は [#1101](https://github.com/ido-bata/ty-plus/issues/1101) で扱う。
