# カタログ preview と公開準備の検証

2026-12-13 · ty-plus 0.14.0 · [#984](https://github.com/ido-bata/ty-plus/issues/984) · [PR #992](https://github.com/ido-bata/ty-plus/pull/992)

**実 preview の配信・撤回・rollback は合格。正式公開の判定は NO-GO。** 対象アカウントは Workers Paid で、無料運用の条件を満たさない。production 配信用の権利確認済み原本も未登録。

## 実 preview の証跡

- 対象は [ty-plus-catalog-preview](https://ty-plus-catalog-preview.rebuild-up-up.workers.dev/health)。配信ソース SHA は `97142754fc6fcc7ada2da614ff3a7d190fd44a09`、release 基準 SHA は `1a6d8bc475873c8a7062dd086ef02437ccd9129d`。macOS の CLI ホストから固定版 `cf 1.0.0-rc.1` でデプロイした。
- 自作 MIT の `catalog-smoke-content` revision 1 を使用。 [取得 URL](https://ty-plus-catalog-preview.rebuild-up-up.workers.dev/assets/catalog-smoke-content/r1/smoke-comp.jsx) の実バイトは 482 bytes。SHA-256 は `d71e8980efe19e6e504ed8cbf2d969ab140d7aff5c0e606f108ab3f2cd5d4213` で、原本と download descriptor に一致した。

| 15:51–15:54 JST | Cloudflare の証跡 | HTTP の観測 |
| --- | --- | --- |
| 配信 | version `88b96c74-c3e3-4bba-aabd-18302e3d027f` | health・一覧・詳細・descriptor・asset は 200。無効 revision、未掲載エントリ、raw manifest、未知ルートは 404。 |
| 撤回 | version `10f51ea3-4dc1-47d7-b817-1765004d64fe` | 一覧 200・0件。詳細、descriptor、保存しておいた元 asset URL、raw manifest は 404。元 asset と raw manifest は `content_not_found`、`Cache-Control: no-store`。 |
| Rollback | deployment `f7c81eab-64da-4ae3-9301-0eab25205254`。配信 version へ 100% | 反映後に実 URL の smoke が通過。asset の実バイトを再取得し、SHA-256 とサイズを再照合。 |
| 撤回状態の復元と停止 | deployment `db5a7d21-9691-4c91-bbba-7c2040017b1f`。撤回 version へ 100% | ルート停止前に一覧 0件・元 asset URL 404 を再確認。workers.dev と version preview URL を無効化し、反映後の health は 404。 |

公開時の Build Output digest 一覧の SHA-256 は `e7749f553f2ae46957e47c52341f7760f7ea12254538226c090da8fa523f8864`。撤回時は空の原本ディレクトリから同じソースで再生成し、元 asset が成果物から消えたことを確認した。撤回時の digest 一覧の SHA-256 は `da9261e024a73203712b479696cb77973ce269a2147a88c1458586debb25610a`。

## 公開候補の受入表

| 条件 | 結果 |
| --- | --- |
| 環境分離・再生成 | preview と production は別 Worker。公開、撤回、production の連続ビルドで古い asset が残らないことと、両環境の CLI dry-run を確認。CI 向け成果物は非隠しディレクトリ経由で渡し、復元後に digest を照合する。main 登録後の配信 workflow は未実行。 |
| secret 管理・権限 | Infisical の既存プロジェクト `ty-plus`、`dev:/catalog-preview` から CLI 実行時にキー1件を注入。Cloudflare のアカウント所有トークンは対象 Worker の Individual Workers Editor。verify と preview は HTTP 200、Web と production の照会は HTTP 403。Worker の runtime binding は静的 asset 用。GitHub の production Environment には required reviewer が設定済み。 |
| 認証期限 | Cloudflare verify API は `active`、失効は **2026-12-20 23:59:59 JST**。更新が必要な場合は [Secrets Management](../architecture/cloud/secrets.md#cloudflare-catalog-deploy984) の手順に従う。 |
| 権利 | preview 原本は自作 MIT。正式配信用の原本ディレクトリは空。 |
| 費用・上限・停止 | Cloudflare のサブスクリプションに **Workers Paid** と表示。試験時の月間使用量は約 26.43 万 / 1,000 万リクエスト、約 144.35 万 / 3,000 万 CPU ms。画面の従量費見積は $0.00 で、契約料は別。試験用のプラン変更や有料サービス追加は行わず、観測後に公開ルートを止めた。無料で提供できる環境が必要。上限・転送・濫用時の停止は [運用手順](../architecture/catalog/deploy.md#費用停止条件) を参照。 |
| 監視・復旧 | preview 専用トークンによる GraphQL Analytics は HTTP 200。15:51–15:55 JST の対象 Worker に 44 回の呼び出し、実行エラー 0 件を観測。HTTP smoke、撤回、rollback、ルート停止を実環境で確認。 |
| API・Rust・CEP・Web・ローカル独立性 | API 24 テストとローカル Worker smoke に合格。改変バイトを拒否し、asset binding 欠落には 503。クライアント契約とオフライン回帰の証跡は [#264](https://github.com/ido-bata/ty-plus/issues/264) に記録済み。今回の実 URL は HTTP クライアントで検証し、AE 実機での接続と本番の配信 workflow は未検証。 |

正式公開を再判定する条件は、無料運用できる配信先での実環境確認、権利確認済み production 原本の整備、正式候補の検証、本人の明示承認。
