# Secrets Management

本repoのsecret方針は `docs/architecture/process/cost-gate.md` のsecret排除契約に従う。クライアント・公開成果物にsecretを含めない。

## 現状（2026-11-11時点）

- 旧repoのInfisical binding（`.infisical.json`）は移植対象から除外された。`scripts/infisical/` のwrapper scriptは残存するが、binding fileがないため `bun run secrets:doctor` / `secrets:run` は動作しない。必要になった時点でbindingを再構築する。
- Supabase / Notion 関連のsecret（`NOTION_TOKEN` / `SYNC_TOKEN` / `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SERVICE_ROLE_KEY`）は本repoには該当する実装が存在しない（[supabase.md](supabase.md)）。再移植時にschemaへ追加する。

## 現在必要なsecret

| Name | 種別 | 必須 | 用途 / consumer |
| --- | --- | --- | --- |
| `ZXP_CERT_PASSWORD` | Secret | Optional (#32のみ) | ZXP証明書の署名。`sign-zxp.ts`。Infisical等のsecret managerで管理し、クライアントに配信しない |
| `GITHUB_TOKEN` | CI managed | workflow内のみ | CIの `contents: read` に最小化済み（`docs/architecture/process/cost-gate.md`） |
| `CLOUDFLARE_API_TOKEN` | Secret | Web / catalog deploy時 | catalog では対象 Worker 専用トークンを実行時に注入する。Web では GitHub Environment `web-preview` / `web-production` のSecret。Workers Scripts編集に限定したAPI token。正本はInfisical |
| `CLOUDFLARE_ACCOUNT_ID` | 非secret識別子 | Web / catalog / publisher deploy時 | Cloudflare アカウント ID。直接 preview のコマンドまたは GitHub Environment の Variable で渡す |
| `ASSET_S3_ENDPOINT` / `ASSET_S3_REGION` / `ASSET_S3_BUCKET` | 非secret識別子 | Publisher deploy時（`assetBackend: "s3"`） | Backblaze B2 の S3互換 endpoint・region・bucket名。Build Output の `text` binding として焼き込む |
| `ASSET_S3_ACCESS_KEY_ID` / `ASSET_S3_SECRET_ACCESS_KEY` | Secret | Publisher deploy時（`assetBackend: "s3"`） | B2 key pair。Worker の `secret` binding として `cf deploy --secrets-file` / `cf workers secrets update` で注入。Infisical `dev:/catalog-free-preview`（preview）等の対象pathに登録 |

## Cloudflare Web deploy（#358）

- GitHub Actions `.github/workflows/web-deploy.yml` の `deploy` job は `workflow_dispatch` かつ `refs/heads/main` のみ。`pull_request` / `release-*` pushにはsecretを渡さない。
- GitHub Environment `web-preview`（保護なし）/ `web-production`（required reviewer = repo運用者）を使用する。Environment変数・secretの値はリポジトリに置かない。
- Infisical正本: project `ty-plus`（project ID `4a42939b-5be2-47e7-8a23-f8931dfe2b1d`、self-hosted `https://secrets.rebuildup.dev`）。現行projectは `dev` environmentのみを持ち、`CLOUDFLARE_API_TOKEN` は `dev`・`/` pathへ登録済み（2026-11-21）。GitHub Environment `web-preview` / `web-production` のsecretへ同期済み。`CLOUDFLARE_ACCOUNT_ID` は非secretのためGitHub Environment variableへ直接設定済み。
- `dev` environmentに残存する `NOTION_TOKEN` / `SYNC_TOKEN` は旧repo由来の孤立secretであり、本repoにconsumerが存在しない。削除は別途本人判断とする。

## Cloudflare catalog deploy（#984）

Cloudflare の認証情報は self-hosted Infisical の既存プロジェクト `ty-plus` で管理する。プロジェクト ID は `4a42939b-5be2-47e7-8a23-f8931dfe2b1d`、サイトは `https://secrets.rebuildup.dev`。

| 対象 | Infisical | Cloudflare 権限 |
| --- | --- | --- |
| Catalog Free preview | `dev:/catalog-free-preview` の `CLOUDFLARE_API_TOKEN` | 専用 Free アカウントの `ty-plus-catalog-preview` に対する Individual Workers Editor |
| Catalog Free production | `dev:/catalog-free-production` の `CLOUDFLARE_API_TOKEN` | 同アカウントの `ty-plus-catalog` に対する Individual Workers Editor |

直接 preview は認証済みの Infisical CLI から対象パスの値を `cf` の子プロセスにだけ注入する。GitHub Environment の同期は default branch への workflow 登録後に行う。枠の初回作成には Free アカウント内の短期 Workers Admin を使用し、アカウントの通常のデプロイから分離する。Paid 実証用の `dev:/catalog-preview` は旧アカウントの Worker 専用で、Free では使用しない。Worker 枠の作成では公開ルートを無効にする。コマンドと検証手順は [Catalog デプロイ](../catalog/deploy.md) を参照する。

初回作成用トークンを `dev:/catalog-free-bootstrap` に置いた場合は、個別トークンで Worker の権限を検証した後に Cloudflare 側で失効させ、同じ注入経路の verify が拒否されることを確認する。[Free 環境での検証結果](../../verification/catalog-free.md#認証権限)

Free の preview / production トークンは発行から7日で失効する。デプロイ前に、Infisical から値を注入して Cloudflare の [Account Token Verify API](https://developers.cloudflare.com/api/accounts/tokens/methods/verify/) で `active` と失効日時を確認する。次回作業が失効日を越える場合は、同じ対象 Worker とロールで更新し、Infisical の該当環境のキーを差し替える。新しい値で対象 Worker の照会と、別環境の Worker および旧 Paid アカウントの拒否を確認してから古い値を失効させる。公開停止後も rollback に備えて次の作業日と失効日を照合する。

## 排除契約

- `.env` はdocumentation-onlyで実値を持たない（#5でschema縮小済み）。
- 公開成果物への混入検査は `docs/decisions/rights-inventory.md` のシークレットスキャンをリリース前に再実行する（#32のrelease flowへの自動組み込みが作業項目）。
- 管理トークンをCIへ渡す場合は最小権限に限定し、`pull_request` workflowにsecretを渡さない。

## Setup

`bun run setup` は `bun install --frozen-lockfile --ignore-scripts` とgit hooks導入、およびInfisical系の `secrets:setup` を呼ぶ。binding fileが無い現状ではInfisical部分は失敗する。installだけ必要な場合は `bun install --frozen-lockfile --ignore-scripts` を直接実行すること。
