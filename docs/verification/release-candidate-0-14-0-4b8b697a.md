# ty-plus v0.14.0 候補 4b8b697a の受入記録

2026-12-26 JST。署名済み配布物のソースは `4b8b697a8383513c47bef801d8901af5af6f26e2`。候補 9290238a のあと、AE のネイティブ確認ダイアログに依存していたカタログパッケージのアンインストールと保存先変更をパネル内の確認に切り替えた。release と公開用 Draft の CI に合格した。実機の native worker ジョブはスキップされた。[正本 #1057](https://github.com/ido-bata/ty-plus/issues/1057#issuecomment-8088807754) · [変更 #1082](https://github.com/ido-bata/ty-plus/pull/1082) · [release CI](https://github.com/ido-bata/ty-plus/actions/runs/51912562072) · [公開用 Draft #1070](https://github.com/ido-bata/ty-plus/pull/1070)

**公開判定は保留。** GitHub の本番側の OAuth 登録、AE パネルでの通常導入・更新、UC-J02・UC-F01 の実操作が残る。[Web 受入 #1025](https://github.com/ido-bata/ty-plus/issues/1025) · [AE 受入 #888](https://github.com/ido-bata/ty-plus/issues/888)

## 署名済み配布物

両 OS の manifest で `sourceCommit`、`releaseVersion=0.14.0`、`channel=stable`、`trustMode=release` を照合した。ZIP の整合性、ZXP の署名、配布物と同梱 worker の SHA-256 の検証に合格した。macOS の worker は arm64・x86_64 の Developer ID 検証に合格し、Gatekeeper の判定は `Unnotarized Developer ID`。Windows の worker は Authenticode 未署名。[署名と既知の制約](../operations/release-notes/0.14.0.md#署名と既知の制約)

| ファイル | SHA-256 |
| --- | --- |
| `ty-plus-v0.14.0-windows-release-manifest.json` | `d1b75ef3611cd06be06ee3b6ba0ab02c4cfc46888af176543fb90ee838302fc3` |
| `ty-plus-v0.14.0-windows.zip` | `79ab78b6c9fe93c79c2bcdd0bb066c2b82e62ac33322b445dcbf7cae28b798ce` |
| `ty-plus-v0.14.0-windows.zxp` | `63c24a1066141d351d92b52182ffefeb2b05a60f38c3003643040d64335cda4c` |
| `ty-plus-v0.14.0-macos-release-manifest.json` | `36bebc7c857adfb216d9b9a463c8344963eed89a9c916988f9992826f66eb692` |
| `ty-plus-v0.14.0-macos.zip` | `0efe1e55ebeff8619cf2a615ffd59cda4fb38974701823a1c53c7260cfc83147` |
| `ty-plus-v0.14.0-macos.zxp` | `8d8df0be183595ef38efd089638524e97f7c127a38cc80714ac1f0ae8fd93e8d` |

## 実機

- macOS 端末で、署名済み候補の隔離した保留更新に成功した。v0.13.1 からの移行後に旧版のバックアップ、旧 worker、試験用の設定・プリセット・ワークスペースが残り、新 worker のロック取得と解放を確認した。
- Windows 端末でも、同じ SHA の候補 ZIP に対して隔離した保留更新に成功した。保留マーカーが消え、v0.13.1 のバックアップと旧 worker、試験用の設定・プリセット・ワークスペースが残った。新 worker のロック取得と解放を確認した。
- Windows の SSH は復旧し、DWM と Explorer のセッションを確認した。AE は起動しておらず、認定された GUI 操作経路は確認できていない。macOS では共有 Cua Driver から AE と補助プロセスを隔離できる経路が確認できていない。両 OS の ZXP 通常導入と AE パネルの操作は未実施。[実機手順](release-candidate-0-14-0-80eb1751.md#実機受入の操作と判定)

## Web 受入と無料運用

9290238a から現候補への差分が CEP の実装・テストと文書に限られることを Git で照合した。Web、Publisher、公式カタログ、依存ロック、配備 workflow は同一。Free preview は Web で 9290238a を配備済みと返し、公式スクリプト `work-area` の詳細を取得できた。Google の実認証、通常 ZIP と公開 GitHub Release の投稿・更新・取得・撤回、B2 の物理削除の既済結果を適用する。[preview](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/) · [Web のソース証明](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/deploy-info.json) · [Web と無料運用の実測](release-candidate-0-14-0-9290238a.md#free-preview-の実環境)

12月26日 23:04–23:05 JST、Free preview の GitHub OAuth でセッションの発行、失効、再発行を D1 の読み取りで確認した。候補の実装では、ブラウザの結合 Cookie と OAuth の state を照合し、GitHub の認可コード交換とアカウント API の取得が成功した場合にセッションを発行する。最初のセッションは Cookie を受け取るログアウト経路で失効し、続くログインで有効なセッションが 1 件できた。Cookie の属性は契約テストの証跡を適用する。[Web 受入 #1025](https://github.com/ido-bata/ty-plus/issues/1025)

本番の GitHub OAuth App には `https://ty-plus-web.ty-plus-catalog.workers.dev/auth/v1/github/callback` を追加し、現在の callback も残す。GitHub の設定画面で複数登録を利用できる場合は、既存クライアントを継続する。設定画面が単一の callback だけを受け付ける場合は Free 本番用のクライアントを分ける。登録は受入待ち。[GitHub の OAuth App 設定](https://docs.github.com/en/apps/oauth-apps/maintaining-oauth-apps/modifying-an-oauth-app) · [callback の仕様](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

本番は承認後に公式カタログ、D1、Publisher、Web の順で切り替える。運用は Workers Free と B2 の日次 $0 上限、既存リソース、Worker ごとの資格情報を使用する。切り替え前に Worker version と D1 復元点を取得し、本番の OAuth と UC-F01 を確認してから Release を公開する。最新公開版は v0.13.1。[本番予定 URL](https://ty-plus-web.ty-plus-catalog.workers.dev/) · [配備・復旧手順](../architecture/catalog/deploy.md) · [配布手順](../operations/release-runbook.md)
