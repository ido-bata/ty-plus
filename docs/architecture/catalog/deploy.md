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
| Static assets | publish pipeline（`bun run services/catalog/scripts/publish.ts --contents services/catalog/preview-contents --out services/catalog/dist/deploy`）の出力: `catalog-manifest.json` + `assets/<contentId>/r<revision>/<fileName>` のasset tree。Build Output v1 の `workers/default/assets/` に配置され、同じデプロイに含まれる。Build Output の `assets.runWorkerFirst: true` により全リクエストが Worker を経由し、raw asset URL でも公開判定が働く |
| 配信先 | Catalog 専用の Cloudflare Workers Free アカウント。ID と確定した workers.dev origin、対象 Worker は [deployment.json](../../../services/catalog/deployment.json) を参照 |
| Release permissions | preview は独立 Worker。version preview URL は無効にする。production初回公開・変更は **本人の明示的な承認** が必要 |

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
   cd services/catalog
   env -u CLOUDFLARE_API_TOKEN infisical run --domain=https://secrets.rebuildup.dev \
       --projectId=4a42939b-5be2-47e7-8a23-f8931dfe2b1d \
       --env=dev --path=/catalog-free-preview --include-imports=false \
       --secret-overriding=false --expand=false -- \
       sh -ec 'test -n "$CLOUDFLARE_API_TOKEN"; export CLOUDFLARE_ACCOUNT_ID="$(node -p "require(\"./deployment.json\").accountId")"; exec npm exec --no -- cf deploy --prebuilt --mode preview'
   ```

   `.github/workflows/catalog-deploy.yml` の `workflow_dispatch` は、workflow fileが **default branch（main）に存在する場合のみ** dispatch可能である（release-0-14-0のみでは `workflow not found on the default branch` で404となることを確認済み）。mainへの統合はrelease trainでのみ行うため、main登録前のpreviewデプロイは上記の認証済みCLI経路を使う。
3. **Remote smoke**: `bun run services/catalog/scripts/remote-smoke.ts --origin <preview origin> --manifest services/catalog/.cloudflare/output/v1/workers/default/assets/catalog-manifest.json` — manifest-derived期待値で実URLの検索/詳細/descriptor/実bytes sha256/旧revision拒否/raw manifest URL迂回を検証する。
4. **撤回の証跡** — publish 原本からエントリを外して Build Output を再生成し、同じ preview Worker にデプロイする。撤回後の manifest を渡して `remote-smoke.ts --expect-revoked <contentId>` を実行し、一覧からの消失と詳細・download descriptor の 404 を確認する。公開時に控えた asset URL にも直接 GET し、404 と `Cache-Control: no-store` を確認する。取得済みの複製やブラウザーに保存された応答は回収できない。
5. **Production deploy**: 承認を確認してから、productionのBuild Outputを同じく `cf deploy --prebuilt --mode production` でデプロイする。
6. **Smoke**: production URLに対して同じチェックリストを再実行する。

**GitHub Actions** `.github/workflows/catalog-deploy.yml` の `workflow_dispatch` から `target`（preview / production）を明示指定する。アカウント ID と smoke の origin は同じ `deployment.json` から取得する。workflowは publish + bundle + ローカルsmoke + dry-run → 承認 / 環境認証 → **同一artifact**（`--prebuilt`、再buildなし）の `cf deploy` → 実URLのHTTP smoke の順。preview deployはdispatch対象のtrusted refから実行でき、productionは `main` 由来のみ許す。**`pull_request` では実行されず、Cloudflare secret をPRへ渡さない。**

**GitHub Environment** `catalog-preview` と `catalog-production` は作成済み。default branch への workflow 登録後、CI 配信に使う環境ごとに次を設定する。初回の直接 preview デプロイでは GitHub Environment への同期は不要。

- Secret `CLOUDFLARE_API_TOKEN` — Infisical にある対象 Worker 専用トークンを使用する。preview と production の認証情報は別々に管理する。
- `catalog-production` は required reviewer の承認を経てデプロイする。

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
| `GET /catalog-manifest.json` | 公開中も撤回後も `404`。raw manifest URL から配信状態を迂回できない |

デプロイ直後に期待する応答が返らない場合は、Cloudflare の active deployment と version ID を照合してから再試行する。preview では権利確認済みの自作 asset を使い、URL、source SHA、Worker version ID、取得 bytes の SHA-256、撤回後の応答を記録する。

## クライアントの配信先

署名付き候補と Windows の release-trust パッケージは、`deployment.json` の production origin を Rust worker のビルド時に渡す。CEP は検索・取得を IPC に委譲し、配信用トークンを持たない。開発ビルドで配信先を明示しない場合はローカル機能を利用できる。公式 Web の製品デモは同梱データを使い、Catalog の配信先や認証情報を持たない。

## 費用・停止条件

- Workers Free のアカウント枠は 1 日 100,000 リクエストで、00:00 UTC にリセットされる。CPU は 1 リクエスト 10 ms。静的ファイルは 1 version あたり 20,000 件、1 ファイル 25 MiB まで。ビルド時に配信ファイルと manifest を数え、上限を超える成果物の生成を中止する。配信の転送量に追加料金はない。全ルートで Worker を先に実行するため、asset へのリクエストも Worker の枠を消費する。公開を続ける前に、対象アカウントのサブスクリプションで Workers Free を確認する。枠を超えると 429 となり、静的ファイルの直接配信には切り替わらない。[Workers Limits](https://developers.cloudflare.com/workers/platform/limits/) / [Static Assets の課金と上限](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) / [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- 読み取り専用ルート、検索件数の上限とリクエスト入力の検証で処理量を抑える。account 全体の利用量と、catalog Worker のリクエスト・実行エラー・CPU を手動で確認する。配信確認には `/health` と remote smoke を併用する。継続する 429 や 5xx、整合性不一致を検知したら対象 Worker の公開を停止するか、直前の正常 version に戻す。利用者はカタログ障害時もローカル機能を使用できる。[Workers Metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) / [費用ゲート](../cost-gate.md)
- 公開バンドルと Worker bindings に管理トークンを置かない。本番公開・独自ドメイン利用・有料プランへの切り替えには本人の明示承認が必要。

## Rollback / 撤回

- コンテンツ撤回: manifestからエントリを削除するcommit + deployで行う。撤回済みassetのURLは404となる（ADR-0008の公開状態規則）。
- 緊急 rollback — Cloudflare Deployments API または `cf workers deployments` で対象 Worker の正常な既存 version に 100% のトラフィックを割り当てる。反映後に active version と remote smoke を照合する。撤回したコンテンツを含む version に戻すと再公開されるため、version の manifest を先に確認する。[Cloudflare Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)
- 停止するには対象 Worker の [Subdomain API](https://developers.cloudflare.com/api/workers/legacy/scripts/subdomain/methods/create/) で workers.dev と version preview URL を無効にする。設定の再取得と health の 404 で停止を確認する。
- deploy job が失敗した場合は active deployment の version と実 URL の応答を照合し、必要なら直前の正常 version へ戻す。

## 実装・受入状況

- Build Output v1 生成（`build-output.ts`: publish → bundle → 組立て）とローカルsmoke（`smoke-worker.ts`、fail-closed反例込み）は実行済み。`cf deploy --prebuilt --mode preview/production --dry-run` が実Build Output treeを検証することを確認済み（#989）。
- 正式候補の判定と専用 Free 環境での配信・撤回・rollback は [Free の検証記録](../../verification/catalog-free.md) を参照する。旧 Paid 環境の結果は [0.14.0 の検証記録](../../verification/catalog-preview-0-14-0.md) に保持する。
