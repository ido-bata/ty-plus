# Online CatalogのCloudflare Workersデプロイ

`services/catalog`（公開カタログ配信面、ADR-0008）の **Cloudflare CLI (`cf`)** による Workers + Static Assets デプロイの正本。方針は [ADR-0008](../../adr/ADR-0008-online-catalog-service.md)、API契約は [api-contract.md](api-contract.md)、費用は [cost-gate.md](../cost-gate.md)、秘密値は [secrets.md](../cloud/secrets.md) に従う。公式Webのデプロイ慣行との整合は [workers-site.md](../cloud/workers-site.md) を正本とする。

## 構成

| 項目 | 契約 |
| --- | --- |
| Delivery face | `services/catalog` の `createCatalogHandler`（読み取り専用・secretなし） |
| Build | `bun build`（`target: "browser"` / ESM・単一ファイル）。Viteは使わない |
| Build script | `services/catalog/scripts/build-worker.ts`。出力は `services/catalog/dist/worker.js` |
| Build Output | `services/catalog/scripts/build-output.ts`（`bun run build:catalog-output`）。publish → bundle をまとめて実行し、cf CLIの **Build Output v1**（`.cloudflare/output/v1/`）を生成する。Worker bundle + manifest + asset tree を含む完全なデプロイ単位 |
| Worker entry | `services/catalog/scripts/worker-entry.ts`。manifest + assets を Static Assets binding（`env.ASSETS`）から受け取り、`/health`・`/catalog/v1/…`・`/assets/…` を共有handlerへ委譲する |
| Deployment CLI | Cloudflare `cf` 1.0 RC。Wrangler deploy は使用しない |
| Worker config | `services/catalog/cloudflare.config.ts`。entrypoint は `./dist/worker.js`（build済みbundleを指す） |
| Static assets | publish pipeline（`bun run services/catalog/scripts/publish.ts --contents services/catalog/preview-contents --out services/catalog/dist/deploy`）の出力: `catalog-manifest.json` + `assets/<contentId>/r<revision>/<fileName>` のasset tree。Build Output v1 の `workers/default/assets/` に配置され、同じデプロイに含まれる。ルーティングは `cloudflare.config.ts` の `assets.runWorkerFirst: true` により全リクエストが先にWorkerを経由し、raw asset URLが公開判定を迂回しない |
| Origin | `workers.dev`（account subdomain `rebuild-up-up`）。独自ドメインなし |
| 公開URL（予定） | production: `https://ty-plus-catalog.rebuild-up-up.workers.dev` / preview: `https://ty-plus-catalog-preview.rebuild-up-up.workers.dev` |
| Cloudflare account | `c6ab6651a5d4d6d0d07686bbd3c3d56f`（非secret識別子。`CLOUDFLARE_ACCOUNT_ID` として GitHub Environment variable に設定する） |
| Release permissions | preview は独立Worker。production初回公開・変更は **本人の明示的な承認** が必要 |

`cf` は **Node.jsランタイム** で実行する。repository内のバージョンを使うため `npm exec --no -- cf ...` とする。Bunはbundle生成用にのみ使う。

## 環境

| 対象 | モード | Worker name | 公開 |
| --- | --- | --- | --- |
| preview | `preview` | `ty-plus-catalog-preview` | 別 `workers.dev` Worker |
| production | `production` | `ty-plus-catalog` | 正式な `workers.dev` Worker |

`cf` の `--mode` は旧 Wrangler の `--env` と異なる。`cloudflare.config.ts` はモードごとに独立した完全設定を返し、previewがproductionを誤って上書きしない。

## ローカル再現（認証不要）

repository root で、Bun 1.3.10 を用意する。

```bash
bun install --frozen-lockfile --ignore-scripts
bun run build:catalog-output
bun run smoke:catalog-worker
cd services/catalog
npm exec --no -- cf deploy --prebuilt --mode preview --dry-run
```

`build:catalog-output` は publish（`services/catalog/preview-contents/` の検証済みコンテンツ原本から manifest + assets を生成）→ bundle → Build Output v1 への組立てまでを行う。出力先は `services/catalog/.cloudflare/output/v1/`（`workers/default/bundle/index.js` + `workers/default/assets/`）。`smoke:catalog-worker` はbundleをimportし、stub の `ASSETS` bindingに対して `/health`・検索・詳細・download descriptor・asset bytes・未知route 404・旧revision拒否・digest不一致のfail-closed・欠損binding 503 を検証する。ネットワークアクセスはない。dry-runはBuild Outputの実treeを検証するが、アップロードはせず公開成功の証拠ではない。

## Deploy（認証・承認が必要）

**手順の順序**（`preview` を先に、検証後に `production`）:

1. **Build**: `bun run build:catalog-output` → Build Output v1（manifest + assets + bundle）を生成する。
2. **Preview deploy**: `services/catalog` で認証値を環境変数に置いて `npm exec --no -- cf deploy --prebuilt --mode preview` を実行する。**`cf previews deploy` は使わない** — それはCLIのversion-preview機構であり、独立preview Workerの実デプロイではない。previewビルドも `cf deploy` で全Workerデプロイする（Build Outputの `isPreview` は常にfalse）。

   ```bash
   # 認証済みCLIによる直接previewデプロイ（workflow_dispatch登録前の正規経路）。
   # tokenはInfisical正本から取得し、ログ・PR・Issueへ出力しない。
   cd services/catalog
   CLOUDFLARE_API_TOKEN=<Infisicalから同期> \
   CLOUDFLARE_ACCOUNT_ID=c6ab6651a5d4d6d0d07686bbd3c3d56f \
     npm exec --no -- cf deploy --prebuilt --mode preview
   ```

   `.github/workflows/catalog-deploy.yml` の `workflow_dispatch` は、workflow fileが **default branch（main）に存在する場合のみ** dispatch可能である（release-0-14-0のみでは `workflow not found on the default branch` で404となることを確認済み）。mainへの統合はrelease trainでのみ行うため、main登録前のpreviewデプロイは上記の認証済みCLI経路を使う。
3. **Remote smoke**: `bun run services/catalog/scripts/remote-smoke.ts --origin <preview origin> --manifest services/catalog/.cloudflare/output/v1/workers/default/assets/catalog-manifest.json` — manifest-derived期待値で実URLの検索/詳細/descriptor/実bytes sha256/旧revision拒否/raw manifest URL迂回を検証する。
4. **撤回のproof**: manifestからエントリを削除して再publish → 再deploy → `remote-smoke.ts --expect-revoked <contentId>` で全routeが404になることを確認する。
5. **Production deploy**: 承認を確認してから、productionのBuild Outputを同じく `cf deploy --prebuilt --mode production` でデプロイする。
6. **Smoke**: production URLに対して同じチェックリストを再実行する。

**GitHub Actions** `.github/workflows/catalog-deploy.yml` の `workflow_dispatch` から `target`（preview / production）と `catalog_origin`（発行されるworkers.dev originそのもの）を明示指定する。workflowは publish + bundle + ローカルsmoke + dry-run → 承認 / 環境認証 → **同一artifact**（`--prebuilt`、再buildなし）の `cf deploy` → 実URLのHTTP smoke の順。preview deployはdispatch対象のtrusted refから実行でき、productionは `main` 由来のみ許す。**`pull_request` では実行されず、Cloudflare secret をPRへ渡さない。**

**GitHub Environment** `catalog-preview` / `catalog-production` は **未作成であり、オーナーが事前に作成する必要がある**（web用の `web-preview` / `web-production` tokenでは別Workerの作成権限が保証されないため、catalog専用のEnvironmentを新設する）。各Environmentに以下を設定する。

- Secret `CLOUDFLARE_API_TOKEN`: 対象アカウントの catalog 2 Worker（`ty-plus-catalog` / `ty-plus-catalog-preview`）のデプロイに限定したAPI token（Infisical正本から同期）
- Variable `CLOUDFLARE_ACCOUNT_ID`: 対象CloudflareアカウントID
- `catalog-production` は必要な承認者（本人）を required reviewer に指定する

### Smokeチェックリスト

| 項目 | 期待 |
| --- | --- |
| `GET /health` | `200` `{"ok":true}` |
| `GET /catalog/v1/contents?limit=1` | `200`、`items` / `total` / `limit` / `offset` を含む |
| `GET /catalog/v1/contents/{contentId}` | `200`、manifestのエントリと一致 |
| `GET /catalog/v1/contents/{contentId}/download` | `200`、`url` / `sha256` / `sizeBytes` / `fileName` / `revision` を含む |
| `GET /assets/{contentId}/r{revision}/{fileName}` | `200`、descriptorの `sha256` で得たdigestと取得bytesのsha256が一致、`sizeBytes` 一致 |
| 旧revision / 撤回済みrevision | `404` `content_not_found`（現在revisionのみ配布可） |
| manifest未掲載のfile名 | `404` `content_not_found` |
| 撤回後の `catalog-manifest.json` 自体 | `404`（manifestから削除済み）。API・raw asset URLとも公開判定を迂回しない |

デプロイ直後はasset伝播で一時的に404が返ることがあるため、smokeは明示retry（5回・5秒間隔）で吸収する。実preview公開時は、fixtureではなく権利確認済みの実assetで「公開→取得→sha256検証→撤回」までを証跡として残す。

## 費用・停止条件

- Workers Free を前提とする。リクエスト数・実行時間・転送量の上限と、超過時の挙動・停止条件は [cost-gate.md](../cost-gate.md) を正本とする。課金プラン変更・有料資源の作成を自動で行わない。
- 配信は読み取り専用の静的応答のみで、書き込み系API・secretをWorkers側に置かない。管理トークンはGitHub Environmentの `CLOUDFLARE_API_TOKEN` のみで、Infisicalを正本とする。公開bundle・ログ・API応答に管理情報を含めない。
- **正式本番公開・独自ドメイン使用・課金切替は本人の明示承認が必要**であり、承認前に実行しない。これが本ドキュメントとworkflow（`catalog-production` Environment の required reviewer）の両方に機械的に課されている。

## Rollback / 撤回

- コンテンツ撤回: manifestからエントリを削除するcommit + deployで行う。撤回済みassetのURLは404となる（ADR-0008の公開状態規則）。
- 緊急rollback: `cf workers deployments`（または Cloudflare dashboard）で対象Workerの旧versionへtrafficを戻す。version IDと配分を確認してから操作する。Worker script自体の削除は旧version復元ではないため行わない。
- deploy job失敗時は公開成功と記録しない。前versionのDeploymentがそのまま配信を継続する。

## 実装・受入状況

- Build Output v1 生成（`build-output.ts`: publish → bundle → 組立て）とローカルsmoke（`smoke-worker.ts`、fail-closed反例込み）は実行済み。`cf deploy --prebuilt --mode preview/production --dry-run` が実Build Output treeを検証することを確認済み（#989）。
- **実preview deployは未実施**（認証情報・Environment作成が未整備のため）。`cf deploy --prebuilt` の実経路・実URL smoke・rollback証跡は#984の実デプロイ時に確定させる。dry-runを公開成功として扱わないこと。
