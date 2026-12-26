# 開発用パネル

aepic v0.2.0 を使用する。設定は aepic.toml、型付きホスト操作は scripts/ae.ts、描画は src/ui.rs、データの読み取りは src/logic.rs に置く。src/generated はビルドで生成する。

Apple Silicon Mac でプロジェクトルートから `mise run check:native-panel` を実行する。パネルのディレクトリで `RUSTUP_TOOLCHAIN=stable aepic build` を実行すると開発用 bundle ができる。実機試験はプロジェクトの隔離手順に従う。

TY_PLUS_NATIVE_ROOT にテスト用コピーの絶対パスを設定する。プリセット一覧は presets/presets.json、配置は workspaces/workspace-1.json を使う。filePath はコピー内の絶対パスまたはコピーのルートからの相対パスに限る。参照先がコピーの外にある場合は実行しない。
