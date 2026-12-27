# ネイティブパネルのカタログと通知

[#1096](https://github.com/ido-bata/ty-plus/issues/1096) のカタログは、移行済みの試験コピーを開いて使う。検索結果から配布元、ライセンス、リビジョン、ファイル名、容量、SHA-256、保存先を確認する。取得した内容が承認画面と一致しない場合は、既存の資産を置き換えずに止める。

## 取得と再試行

- 単体ファイルと受領記録 `.ty-plus-receipt.json` を同じディレクトリにまとめて配置する。例えば `fade` の第4版にある `a.ffx` は `downloads/fade-r4/a.ffx` に保存する。確認済みの単体ファイルだけを [ライブラリ](https://github.com/ido-bata/ty-plus/issues/1099) に登録する。FFX の配置やスクリプトの実行には別の操作が必要になる。
- 登録中に書き込みに失敗した場合や、結果を受け取る前にパネルを閉じた場合は、「Saved downloads」から該当ファイルを開く。保存した内容を再確認して登録する。この経路では再取得しない。同じキー、パス、種類、SHA-256 が登録済みなら元の ID を使う。利用者が登録を解除した後に登録し直すと新しい ID になる。
- CEP で取得した単体ファイルは `data.sourceCatalogId` を基に探す。管理下の保存先で版とファイル名を確認し、種類、サイズ、SHA-256 まで一致すれば、再取得や受領記録の追加をせずに、元の ID と全配置を使い続ける。複数の登録が該当した場合や、版や内容が異なる場合は取得を止める。登録も受領記録もないファイルは、検索から再取得を承認して照合する。保管中のファイルは置き換えない。
- 配布元の `creatorId` がある項目はパッケージとして扱う。worker が隔離先でアーカイブを検証、展開し、`installed.json` と `archive.json` を作る。アーカイブの受領記録と展開後の全ファイルを確認してから `packages` 内に配置する。旧版のパッケージで `archive.json` がない場合は、「Search」で同じ版の取得を承認する。隔離先で再取得した内容が元の記録と実ファイルの両方に一致した場合だけ、実際の受領記録を追加する。
- 「Notices」では既存の `cache/notifications.json` を読む。明示的な更新で[公式フィード](../docs/architecture/feeds.md)を取得し、通信断や不正な応答ではキャッシュを使う。既読日時は `readAtById` に保存する。「Packages」で確認できる更新情報はインストール済みパッケージが対象。

## パッケージの削除

「Packages」で対象の版、アーカイブの名前・サイズ・SHA-256 と展開先を確認する。削除には別途承認が必要になる。一覧を開いた時点の `installed.json`、`installed.rev.json`、`archive.json` の SHA-256 を版とともに worker へ送り、[削除処理](../rust/apps/operation-worker/src/installer/package_removal.rs)で保存先の排他ロックを保持したまま照合する。再インストールや内容の変化、ファイルの追加・欠損、リンクを検出した場合は削除を始めない。確認済みのファイルを個別に削除し、単体ファイルの原本は対象に含めない。

削除要求を受け取れない旧 worker には、CEP 用の `contentId` だけの要求を再送しない。応答が届かなかった場合は保存先を再確認する。残っている場合や確認できない場合は「Reload installed packages」から開き直す。途中で書き込みに失敗した場合の自動復元は行わない。

## パネルと配布候補の接続

[`catalog::Editor`](panel/src/catalog.rs) の `ui` に確定済みのコピーと `ty_plus_tiles::library::register_download` を渡す。別の表示に移った後も `poll` を呼ぶ。変更が返ったらライブラリを読み直し、`busy` の間は保存先を固定する。パネル終了時に Editor を破棄すると、未確定の処理に中断を要求する。

worker の `ExplicitShared` は常に親の下に `ty-plus` を補う。コピー名が `ty-plus` 以外の場合、パッケージと検索キャッシュはコピー内の `.ty-plus-online/ty-plus` に置き、コピーの隣にある別のデータを開かない。取得・展開は同一ボリュームの一時領域で行う。ネイティブのパッケージ取得だけが `--package-receipt` を付ける。受領記録に一時 URL を残さず、既存の通信形式と通常のインストール形式を維持する。

macOS の [配布候補](https://github.com/ido-bata/ty-plus/issues/1100) では `Contents/Resources/worker/manifest.json` に製品版、拡張版、`trust.mode=release`、対象 OS の署名情報と SHA-256 を含める。`protocolVersion` と `capabilities` は[生成済み仕様](../rust/crates/protocol/generated/wire.schema.json)に合わせる。能力一覧には `online_catalog_search` などの識別子を使い、通信には `online.catalog.search` などのメソッド名を使う。

worker は起動時に書き込み可能なロックを必要とする。署名されたバンドルを保つため、隔離先に複写した実行ファイルについて形式、ハッシュ、署名とバンドル側の署名元との一致を確認してから起動する。Windows のパネルからは Authenticode を検証できるまで起動を拒否する。

通常の CI では [隔離コピー](tiles/src/catalog/tests.rs)、[短命な模擬プロセス](tiles/src/worker/tests.rs)、[通知の保存と再読込](tiles/src/notifications.rs) を検査する。模擬プロセス用の Bun は試験だけで使う。配布候補での OS 署名、実通信、実際の AE 入力と結果は最終受入で別途確認する。
