# 開発用パネル

aepic の公式 Git タグ v0.2.0 から core、panel、sys、build を取得する。aepic.toml が登録情報、src/ui.rs が入力と表示、src/host.rs がホスト境界、scripts/ae.ts が型付きスクリプトを担当する。src/generated は編集しない。

SDK のない環境ではプロジェクトルートで `mise run check:native` を使う。Apple Silicon Mac で SDK と aepic CLI v0.2.0 がある場合は `mise run check:native-panel` と、このディレクトリでの `RUSTUP_TOOLCHAIN=stable aepic build` で実装を確認する。ビルドによる検査は AE の実行を含まない。

TY_PLUS_NATIVE_ROOT は空の通常ファイル `.ty-plus-test-copy` を直下に置いた試験用の移行コピーの絶対パスに限定する。試験モードでは通常の保存先を探索しない。通常の開発版は Workspace で明示したコピーを使う。選んだパネルの配置順に読み、名前を画像の代わりに表示する。実機で使う前に #1097 の隔離と停止条件を満たすこと。
