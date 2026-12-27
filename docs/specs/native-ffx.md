# 選択中のレイヤーへの .ffx の適用

[native/panel/scripts/ae.ts](../../native/panel/scripts/ae.ts) の適用処理を対象とする。

公開関数は aepic が Rust の呼び出し口を生成する。選択レイヤー全体に適用するため、先頭の一層だけで applyPreset を呼ぶ。例外後の自動再試行は行わない。
