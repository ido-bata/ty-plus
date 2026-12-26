# ty-plus v0.14.0 候補 9290238a の受入記録

2026-12-26 JST。配布物のソースは `9290238a05f5066cf09e3b33743b6695ad5bd86d`。実装差分は B2 のアーカイブ回収とそのテスト。修正 PR のソース `782bfd1e83510be23fc6509956cac7b07811e9be` と候補の Git tree は同一。[正本 #1057](https://github.com/ido-bata/ty-plus/issues/1057#issuecomment-8067220563) · [修正 #1079](https://github.com/ido-bata/ty-plus/pull/1079) · [候補 CI](https://github.com/ido-bata/ty-plus/actions/runs/51863290836)

**公開判定は保留。** 実ブラウザの GitHub 認証、GitHub 側の本番 callback 設定、AE パネルでの通常導入・更新と UC-J02・UC-F01 の操作が残る。[Web #1025](https://github.com/ido-bata/ty-plus/issues/1025) · [AE #888](https://github.com/ido-bata/ty-plus/issues/888) · [公開用 Draft #1070](https://github.com/ido-bata/ty-plus/pull/1070)

## 配布物と実機

両 OS の manifest に候補 SHA、`releaseVersion=0.14.0`、`channel=stable`、`trustMode=release` を記録した。ZXP の署名・同梱 worker の digest・ZIP の整合性を照合した。

| ファイル | SHA-256 |
| --- | --- |
| `ty-plus-v0.14.0-windows-release-manifest.json` | `fea3e39765a8dd7d462feeec3a323695041e849b6251580bb07289569ff39bde` |
| `ty-plus-v0.14.0-windows.zip` | `e545dfbad6cb09b5e6cddb7ba9f5d2a5183e5ee995c2287a02415012f31352a3` |
| `ty-plus-v0.14.0-windows.zxp` | `b3d735d65349e8aaa56527010c2d7eb8d899fb0d5d026d500a481d2672040c34` |
| `ty-plus-v0.14.0-macos-release-manifest.json` | `b9be754ba4f22be0f2ce8c578222eb194430cd3720cd72f9c0a91a2d65bbdc71` |
| `ty-plus-v0.14.0-macos.zip` | `019211cf333209fc3ebcc1a639b4124768a233410b6d8556a95216a484f5ef28` |
| `ty-plus-v0.14.0-macos.zxp` | `f9b511862b096724cdaab2c8f45bd29dd0e2638e618b11a7bdc72c88af3299da` |

- **macOS 保留更新 PASS。** 試験用の v0.13.1 を候補に更新し、旧版のバックアップ・旧 worker と設定、プリセット、ワークスペースの保持を確認した。x86_64・arm64 とも Developer ID の署名検証に合格。Gatekeeper の判定は `Unnotarized Developer ID`。
- **Windows 配布物 PASS。** 展開後の 50 ファイルが前候補と一致した。前候補と同一バイト列の Windows 実機で、保留更新・旧版・試験用データの保持を確認済み。[前候補の受入記録](release-candidate-0-14-0-34d62e12.md)
- **AE パネル操作は両 OS で未実施。** macOS は Cua Driver 0.73.7 の権限と共有デーモンを確認した。AE と補助プロセスを隔離して動かせる経路は確認できていない。Windows は当日の再接続がタイムアウトした。[操作項目と実機の観測](release-candidate-0-14-0-80eb1751.md#実機受入の操作と判定)

## Free preview の実環境

| 面 | 稼働中の Worker version（100%） |
| --- | --- |
| [Web](https://ty-plus-web-preview.ty-plus-catalog.workers.dev) | `19b2061a-c831-4d30-a060-e7db3dcc4593` |
| [Publisher](https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev/health) | `acec719a-e778-4e1b-8221-936dc8427b37` |
| [公式カタログ](https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev/health) | `9862b6e0-7a54-4714-b151-2b0011039e8e` |

Web は配備後の `deploy-info.json`、Publisher は配備時の SHA と稼働 version を照合した。B2 の修正前後で公式 `work-area` の公開詳細が取得できた。[Web 配備 CI](https://github.com/ido-bata/ty-plus/actions/runs/51863930098) · [Web のソース証明](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/deploy-info.json)

### Google 認証と通常 ZIP

08:06–08:21 JST。Google OAuth の実コールバックから開発者ダッシュボードに入り、D1 の有効な Google セッションが 1 件になった。試験コンテンツ `preview-1062-ordinary-zip` を通常 ZIP から下書きにし、ダッシュボードで公開・更新・撤回した。

| 版 | revision | bytes | 匿名取得した ZIP の SHA-256 |
| --- | --- | --- | --- |
| 1.0.0 | 1 | 860 | `693734df1f372d52d8afaefd3da9baef91321303313f634a7d023cfe2eee00e2` |
| 1.0.1 | 2 | 764 | `d2c7d5e03bd72b4dbc8a9ea276ea2fdff174e468192629fd91a078d923df36a0` |

- 匿名の一覧・検索・詳細に反映され、descriptor の revision・サイズ・digest が実バイトと一致した。ZIP 内の `payload/main.jsx` は各入力と同一。生成した manifest はバージョンだけが変わった。更新後に r1、撤回後は Web 詳細・API 詳細・descriptor・両 revision の直接 URL が 404。検索結果からも消えた。
- 旧版の撤回後は、公開用・staging 用の各範囲にデータ版 2 件、削除マーカー 3 件が残った。修正 PR の preview Publisher `87e12225-7f20-462a-97ab-4308a8dc68d3` で回収を再試行した。ブラウザの完了表示と B2 の版一覧で、両範囲のデータ版・削除マーカーが各 0 件になったことを確認した。D1 の監査行は撤回済みとして残った。
- 旧試験の `e2e-1025-plugin`、`e2e-1025-race`、`e2e-1025-update`、`e2e-1025-ghrelease` は D1 で撤回済みと照合した。合計 13 件のデータ版を修正版の adapter で回収し、各公開・staging 範囲でデータ版と削除マーカーが 0 件になった。
- ブラウザでサインアウトし、D1 で有効 0 件・失効済み 1 件、未認証の `/auth/v1/me` が 401 であることを確認した。セッション Cookie 属性は候補の自動契約テストで確認した。

### 公開 GitHub Release の同期

08:47–08:51 JST。候補 SHA `9290238a` の preview で Google セッションから試験リポジトリの Release を同期した。コンテンツ ID は `e2e-1025-ghrelease`。ダッシュボードのフォームから v0.1.0 を公開し、同じ投稿を v0.2.0 に更新した。[試験リポジトリ](https://github.com/ido-bata/ty-plus-e2e-fixture/releases)

| タグ | revision | bytes | 匿名取得した ZIP の SHA-256 |
| --- | --- | --- | --- |
| v0.1.0 | 3 | 592 | `158ef67286d7365a1a3148910a8c370671b461f3cade6f16ccacea7d42b8a567` |
| v0.2.0 | 4 | 591 | `0fa2953e44f81c541240ae27dcda289aafa5b646651c6f179106ff87d07f8167` |

- 匿名の一覧・タイトル検索・Web 詳細に反映され、取得した両 ZIP は Release の元アセットおよび descriptor とサイズ・digest が一致した。更新後、r3 の直接 URL は 404 で B2 のデータ版と削除マーカーも各 0 件。r4 は取得できた。
- ダッシュボードから撤回した後、検索結果に表示されず、Web 詳細・API 詳細・descriptor・r3/r4 の直接 URL が 404。公開用と staging 用の B2 データ版・削除マーカーは各 0 件。D1 の監査行は v0.2.0・revision 4 の撤回済みで残した。公式 `work-area` は 200。
- Google セッションから、旧試験用 GitHub 所有者の撤回済み投稿を取得すると `forbidden` になった。サインアウト後、同じブラウザの `/auth/v1/me` が `unauthenticated` になり、D1 の有効な Google セッションは 0 件。GitHub アカウントでの実コールバックは引き続き受入対象とする。

## 無料運用、切り替え、復旧

- Cloudflare の Catalog 専用アカウントは Workers Free・支払い方法の登録なし。B2 管理画面はカード未登録、日次の保存・ダウンロードとも $0.00。preview トークンの期限は 2027-01-02 JST。[無料運用の実測](release-candidate-0-14-0-34d62e12.md#無料運用) · [preview トークンの範囲](release-candidate-0-14-0-80eb1751.md#無料運用と稼働版)
- 本番の公式カタログ・Publisher・Web 用に `Individual Workers Editor` を個別発行した。期限は 2027-01-02 08:59:59 JST。対象 Worker の配備履歴は照会でき、対応する preview Worker・D1・旧アカウントの照会は拒否された。D1 移行用トークンは `D1 Write` のみで、期限は 2027-01-02 23:59:59 JST。本番 D1 の `0001`・`0002` 適用済みと Time Travel bookmark の取得可否を読み取りで確認し、Worker の照会は拒否された。それぞれ Infisical に格納し、`web-production` のアカウント変数と Web 専用トークンを Catalog Free に揃えた。GitHub Environment のレビュアー承認は有効。旧資格情報は 2026-12-27 23:59:59 JST まで有効。
- 候補 SHA で公式カタログ・Publisher・Web の本番用 build と `--provision=false --dry-run` に成功した。予定 URL は [本番 Web](https://ty-plus-web.ty-plus-catalog.workers.dev/)。最新の正式配布は [v0.13.1](https://github.com/ido-bata/ty-plus/releases/tag/v0.13.1)。
- 12月26日 08:37 JST の本番照会時点で、Publisher は `e25ff8e5-12e4-44fa-a531-46a151176807`、Web は `f4467c10-6b68-457e-aae4-b3bfbb824a91`。公式カタログの対象 Worker は既存で、配備履歴は 0 件だった。切り替え時は公式カタログの初回 version を配備し、到達性を確認してから Publisher と Web を切り替える。
- 本番の Google・GitHub callback の保存値を Infisical で Free Web に揃えた。Google Auth Platform の本番クライアントに Free の callback を追加し、旧 URL も保持されていることを開き直して確認した。公開ステータスは「本番環境」、対象は「外部」。GitHub 側の本番クライアントの登録は確認待ち。旧 callback を使っている OAuth App には Free 用のクライアントを用意して既存のサインインを維持する。[GitHub OAuth App の callback 仕様](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)
- 残りの受入と本人承認後に #1070 を `main` へ統合し、同じソースツリーを照合して署名済み配布物を生成する。本番の書き込み停止後に Worker version と D1 復元点を取得し、公式カタログ・D1・Publisher・Web の順で切り替える。本番 OAuth と UC-F01 の smoke に合格してから GitHub Release を公開する。異常時は公開を停止し、控えた version と D1 復元点を手順どおり使う。[配布手順](../operations/release-runbook.md) · [配備・復旧手順](../architecture/catalog/deploy.md)
