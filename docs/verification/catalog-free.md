# Catalog 専用 Cloudflare Free の検証

2026-12-13 · [#993](https://github.com/ido-bata/ty-plus/issues/993) · [#984](https://github.com/ido-bata/ty-plus/issues/984)

R1 の Catalog は既存の公式 Web と別の Cloudflare アカウントで運用する。Workers と Static Assets を維持して、Catalog の配信を既存の有料契約や他の Worker の使用量から分離する。配信先の正本は [deployment.json](../../services/catalog/deployment.json)。

## アカウントと契約

- 専用アカウント `ty-plus Catalog` を Cloudflare のアカウント作成画面から追加した。作成直後の Workers 画面はプロジェクト0件、リクエスト 0 / 100,000 件・可観測性イベント 0 / 200,000 件を表示した。日次の使用量は 00:00 UTC にリセットされる。
- 全配信ルートは `runWorkerFirst` のため、asset 取得も Worker の枠を消費する。[Free の仕様](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) では使用量上限に達すると 429 を返し、静的ファイルを直接返す経路には切り替わらない。意図的な上限枯渇試験は行わない。
- 旧 Paid の配信・取得・撤回・復旧は [0.14.0 の実証記録](catalog-preview-0-14-0.md) を参照する。

## 受入状況

| 条件 | 結果 |
| --- | --- |
| 配信先の分離 | Build Output と Cloudflare 設定は Git 上の Worker 名を参照し、CI は同じファイルからアカウント ID と origin を取得する。release-trust の CEP パッケージは、Rust worker に同じ production origin を渡す。公式 Web は同梱データを使用する。 |
| 契約・枠 | Free アカウントの新設と日次枠を管理画面で確認。CPU・配信ファイル数・単体ファイルサイズの上限と、超過時の挙動は [配信手順](../architecture/catalog/deploy.md) に記載。 |
| 認証・期限 | [Infisical の分離構成](../architecture/cloud/secrets.md#cloudflare-catalog-deploy984) を整備。Free の初回作成用トークンと Worker 単位の運用トークンは発行承認待ち。 |
| 実 preview | 未実施。Free での version ID、実ファイルの SHA-256、撤回・rollback・停止・Analytics の実測は認証成立後に記録する。 |
| 正式公開 | NO-GO。Free 環境の実証および正式候補の統合検証が残る。 |

CEP のカタログパネルは検索結果から表示し、取得時は Rust で descriptor とバイトを検証する。既存 `resolvePreset` はローカル検索失敗時の別の経路で、カタログの取得操作では使用しない。AE 実機の最終候補確認はリリースゲートで実施する。
