# ネイティブ版への切替判定（#1089）

**切替不可。** #1087、#1088、#1090 の統合前で、候補 SHA と配布物は未確定。両 OS の導入・復旧、[利用シナリオ](e2e-acceptance/use-case-matrix.md)、性能比較は未実施。#892 の障害原因は未確定で、改善の実測値はない。Mac 単独の実証でこの判定は変えない。

## 配布に必要な機能

[現行候補](release-candidate-0-14-0-4b8b697a.md) の worker と同じ CPU を対象に、[aepic v0.2.0](https://github.com/ido-bata/aepic/tree/v0.2.0) と照合した。

|環境|必要な成果物・検査|上流の状況|
|---|---|---|
|macOS arm64|MediaCore 用 .bundle、ドック、変換中の Enter で実行しないこと|開発ビルドが先行対象。[日本語 IME](https://github.com/ido-bata/aepic/issues/5) は未解決|
|macOS arm64 と x86_64|Universal Binary の両スライス、worker と本体の Developer ID 署名、公証、Gatekeeper の検査|[Universal Binary と署名・公証](https://github.com/ido-bata/aepic/issues/6) は未解決。開発用の ad hoc 署名では配布を承認しない|
|Windows x64|.aex、HWND での表示・文字入力、worker と本体の Authenticode 検証と SmartScreen の結果|[Windows 対応](https://github.com/ido-bata/aepic/issues/7) は未解決。未署名なら制約と採否を明記する|

[配布契約](../architecture/distribution.md) と [更新規則](../adr/ADR-0004.md) に従い、Stable、Beta、Insider ごとに version から対象を決める。ZXP とプラグインの配布物を分ける。更新元、対象 OS、CPU、署名、SHA-256 を照合してから置き換える。展開した一覧を許可リストと照合し、SDK、秘密値、テスト用入口がないことを確認する。ビルド時の feature と実行時の検査で e2e が無効であることも確認する。

## 隔離環境での手順

1. 先行機能の統合後に SHA を固定し、同じ候補から作った配布 ZIP の SHA-256、worker の検査結果と環境を記録する。各 CPU で空の環境へ通常導入し、CEP と Node なしで初回起動とドックを確認する。
2. 別の隔離環境で Stable と v0.14 系の ZXP それぞれに同じ fixture を復元する。旧版を閉じ、worker 終了と保存先の排他を確認する。原本のハッシュ一覧を残し、コピー先の参照、設定、画像、配置を照合してから切り替える。再起動後の変更の保存先はコピーに限定する。
3. 通信断、破損した更新、書込失敗を再現する。部分更新が残らず直前の版が起動することを確認する。AE と worker を停止し、プラグインを隔離して旧 ZXP と原本に戻し、ハッシュと再読込結果を照合する。
4. 各 UC の結果を環境別に記録する。クラッシュ、操作不能、データ欠落、主要 UC の失敗は切替不可。未実施と環境制約も区別する。公開、main 統合、CEP 廃止にはそれぞれ明示承認が必要。

## 比較方法

同一端末、OS、AE、データ、検索語、キャッシュ条件で CEP と候補を交互に測る。パネルを開いてから最初の入力が反映されるまで、検索入力から結果描画までをミリ秒で記録する。一定回数の開閉後に AE と関連プロセスの常駐メモリ合計を MiB で記録する。試行ごとの失敗数も含め、反復数、中央値、最大値を比較する。途中失敗を標本から黙って除外しない。悪化した指標には原因と採否を記録する。
