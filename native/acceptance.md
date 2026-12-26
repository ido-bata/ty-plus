# 両 OS の測定結果を照合する

[切替判定の手順](../docs/verification/native-rollout.md) に従って測定する。端末名には匿名 ID を使い、生の記録は試行ごとの `.tmp/runs/` 配下に置く。

## 判定ツールの確認

```sh
bun test native/acceptance
bun run tsc -p native/acceptance/tsconfig.json
bun native/acceptance/assess.ts --check-parity docs/verification/native-parity.md
```

最後のコマンドは #1087 の移行対応表と[現行 UC 表](../docs/verification/e2e-acceptance/use-case-matrix.md) を比較する。各行の先頭列にある `UC-A01` などの ID を読み、重複、欠落、未知の ID があれば終了コードを非ゼロにする。新規の AE 操作は #1097・#1101 で別に記録する。

## 測定記録の入力

[合成データの例](acceptance/assess.test.ts) に沿って次の JSON を用意する。

- `candidate` と `baseline` はネイティブ候補と比較元の CEP 版。配布記録にあるソース SHA（`commit`、40桁）と OS 別 ZIP の SHA-256（`macos`、`windows`、各64桁）を小文字の16進数で指定する。macOS は両 CPU で共通の配布物を使う。
- `runs` に `macos-arm64`、`macos-x64`、`windows-x64` の各 `target` を一度ずつ入れる。`evidence` は当該環境の実行記録への参照。
- 各環境の `cep` と `native` には、実際に導入した版の `commit` と ZIP の SHA-256（`artifact`）、条件 `env`、実測列 `samples` を記録する。導入記録が比較対象と一致しなければ性能を比較しない。
- `env` は `os`（macos または windows）、`cpu`（arm64 または x64）、`osVersion`、AE の版 `ae`、端末 `device`、検索語 `query`、キャッシュ条件 `cache`、データの SHA-256 `fixture`、開閉回数 `cycles`。両版で条件と反復数をそろえる。
- 各試行は `startupMs`、`searchMs`、`rssMiB`、`failures` を記録し、2回以上反復する。起動に失敗して実測できない値は補わない。
- `results` には [checks](acceptance/assess.ts) と対象 UC の各 ID に PASS、FAIL、BLOCKED、NOT_RUN のいずれかを記録する。Windows 専用の UC-H07 は macOS の結果から除く。未実施は NOT_RUN、環境上の制約がある場合は BLOCKED とし、理由を実行記録に残す。
- `regressions` は中央値、最大値、失敗総数のいずれかが増えた指標だけに原因 `cause` と判断 `decision`（accept または reject）を記録する。悪化がなければ空オブジェクトにする。

```sh
bun native/acceptance/assess.ts .tmp/runs/rollout/report.json
```

測定記録の集計時も UC 表を照合する。入力不備や NO_GO では非ゼロで終了する。REVIEW は既存機能の証跡を確認できる段階を表す。合成データでも REVIEW になるため、実機での達成、署名の真正性、新機能の受入、公開承認は別に確認する。
