# プリセット操作の確認

#1090 の Rust ライブラリ。CPUI、AE、worker への接続前なので、現時点では実際のプリセットを変更しない。

## 接続時の手順

1. パネルごとに Panel を持つ。表示時に set_visible(true)、閉じる時や隠れる時に set_visible(false) を呼ぶ。ask が返した Ticket はその確認ボタンだけに結び付ける。競合時には新しい要求を拒否する。
2. prompt の内容を表示し、明示的な承認に限って answer に true を渡す。登録解除と元ファイル削除は別々に確認する。後者は保存先と所有権の検証も必要になる。
3. ローカル操作では dispatch で ID から現在のレコードと AE の選択を再取得する。revision はファイルやグループの構成を含む。部分反映は Failed::Partial で返し、自動再試行しない。
4. カタログ検索結果の詳細から Selection::from_detail で取得対象を固定する。承認後の download は既存 worker 用の OnlineDownloadRequest を返す。検証済みの取得結果だけを登録する。実行には別の操作を求める。

## 現行との対応

[現行の保存形式](../docs/architecture/data/workspace-records/preset/types.md) と [UC 対応表](../docs/verification/e2e-acceptance/use-case-matrix.md) を参照。以下はネイティブ版で実機確認を残す範囲。

| 種類 | 現行での操作 | ネイティブ未接続箇所 |
|---|---|---|
| Local、Animation | ファイル登録と .ffx 適用 | #1087 との結合 |
| Group | 参照の保存と一括処理 | 部分反映の取得 |
| Code、Layer/Comp | JSX の保存と実行 | スクリプトの信頼確認と実行 |
| Footage、Import | 素材登録と読込 | AE への読込 |
| Easing | 曲線保存とキーへの適用 | 選択キーへの反映 |
| Plugin | 効果の適用 | 効果の解決 |
| Text Style | 非推奨 | 既存データの保持確認 |

全種別で作成、編集、複製、削除の永続化と、通信断・中断後の登録とファイルの整合性は未検証。ローカルテストは`native/commands` で `cargo test --locked` を実行する。
