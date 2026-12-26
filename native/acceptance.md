# 両 OS の測定結果を照合する

[切替判定の手順](../docs/verification/native-rollout.md) に従って測定し、下記の JSON を用意する。生の実測記録は隔離した試行用ディレクトリに置く。端末名には匿名 ID を使う。

```sh
bun test native/acceptance
bun native/acceptance/assess.ts .tmp/runs/rollout/report.json
```

入力例は [テスト](acceptance/assess.test.ts) の fixture を参照。テストの数値は架空である。

- candidate と baseline は候補と CEP の完全な commit SHA。runs に macos-arm64、macos-x64、windows-x64 の各 target を一度ずつ入れる。artifact は該当 ZIP の SHA-256、evidence は測定記録への参照。
- cep と native には同じ env（os、ae、device、検索語 query、キャッシュ条件 cache、データの SHA-256 fixture、開閉回数 cycles）と、それぞれの実測列 samples を入れる。各試行は startupMs、searchMs、rssMiB、failures を記録し、同じ回数だけ反復する。起動に失敗して実測できない場合は不完全な測定として記録し、値を補わない。
- results は [checks](acceptance/assess.ts) の各項目と現行 UC の ID ごとに PASS、FAIL、BLOCKED、NOT_RUN を記録する。Windows 専用 UC-H07 は Mac で対象外。主要 UC の見落としを避けるため、残りの UC はすべて照合する。CEP 固有の項目は製品の結果を比較し、代替検証の根拠を evidence に残す。
- regressions は指標名ごとに原因 cause と判断 decision（accept または reject）を記録する。悪化がなければ空オブジェクトにする。中央値、最大値、失敗総数のいずれかが増えたら判断が必要になる。

欠測や不正な入力では非ゼロで終了する。NO_GO は切替不可、REVIEW は証跡の照合待ちを表す。ツールは実機操作、配布物の真正性検証、承認を行わない。測定者の記録と SHA、digest、署名、各 UC の証跡を別途照合する。
