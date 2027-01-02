# Online CatalogのCloudflare Workersデプロイ

`services/catalog`（公開カタログ配信面、ADR-0008）の **Cloudflare CLI (`cf`)** による Workers + Static Assets デプロイの正本。方針は [ADR-0008](../../adr/ADR-0008.md)、API契約は [api-contract.md](api-contract.md)、費用は [cost-gate.md](../process/cost-gate.md)、秘密値は [secrets.md](../cloud/secrets.md) に従う。公式Webのデプロイ慣行との整合は [workers-site.md](../cloud/workers-site.md) を正本とする。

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

署名付き候補と Windows の release-trust パッケージは、`services/publisher/deployment.json` の production origin（統合カタログAPI、Issue #1023）を Rust worker のビルド時に渡す。CEP は検索・取得を IPC に委譲し、配信用トークンを持たない。開発ビルドで配信先を明示しない場合はローカル機能を利用できる。公式 Web の製品デモは同梱データを使い、Catalog の配信先や認証情報を持たない。

## 費用・停止条件

- Workers Free のアカウント枠は 1 日 100,000 リクエストで、00:00 UTC にリセットされる。CPU は 1 リクエスト 10 ms。静的ファイルは 1 version あたり 20,000 件、1 ファイル 25 MiB まで。ビルド時に配信ファイルと manifest を数え、上限を超える成果物の生成を中止する。配信の転送量に追加料金はない。全ルートで Worker を先に実行するため、asset へのリクエストも Worker の枠を消費する。公開を続ける前に、対象アカウントのサブスクリプションで Workers Free を確認する。枠を超えると 429 となり、静的ファイルの直接配信には切り替わらない。[Workers Limits](https://developers.cloudflare.com/workers/platform/limits/) / [Static Assets の課金と上限](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) / [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/)
- 読み取り専用ルート、検索件数の上限とリクエスト入力の検証で処理量を抑える。account 全体の利用量と、catalog Worker のリクエスト・実行エラー・CPU を手動で確認する。配信確認には `/health` と remote smoke を併用する。継続する 429 や 5xx、整合性不一致を検知したら対象 Worker の公開を停止するか、直前の正常 version に戻す。利用者はカタログ障害時もローカル機能を使用できる。[Workers Metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) / [費用ゲート](../process/cost-gate.md)
- 公開バンドルと Worker bindings に管理トークンを置かない。本番公開・独自ドメイン利用・有料プランへの切り替えには本人の明示承認が必要。

## Rollback / 撤回

- コンテンツ撤回: manifestからエントリを削除するcommit + deployで行う。撤回済みassetのURLは404となる（ADR-0008の公開状態規則）。
- 緊急 rollback — Cloudflare Deployments API または `cf workers deployments` で対象 Worker の正常な既存 version に 100% のトラフィックを割り当てる。反映後に active version と remote smoke を照合する。撤回したコンテンツを含む version に戻すと再公開されるため、version の manifest を先に確認する。[Cloudflare Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)
- 停止するには対象 Worker の [Subdomain API](https://developers.cloudflare.com/api/workers/legacy/scripts/subdomain/methods/create/) で workers.dev と version preview URL を無効にする。設定の再取得と health の 404 で停止を確認する。
- deploy job が失敗した場合は active deployment の version と実 URL の応答を照合し、必要なら直前の正常 version へ戻す。

## 実装・受入状況

- Build Output v1 生成（`build-output.ts`: publish → bundle → 組立て）とローカルsmoke（`smoke-worker.ts`、fail-closed反例込み）は実行済み。`cf deploy --prebuilt --mode preview/production --dry-run` が実Build Output treeを検証することを確認済み（#989）。
- 正式候補の判定と専用 Free 環境での配信・撤回・rollback は [Free の検証記録](../../verification/catalog-free.md) を参照する。旧 Paid 環境の結果は [0.14.0 の検証記録](../../verification/catalog-preview-0-14-0.md) に保持する。

## Publisher Worker（動的カタログ + 認証・投稿面、ADR-0009、#1013）

`services/publisher` は `/auth/v1`・`/publisher/v1`・`/webhooks/github`・`/catalog/v1` + `/assets/*` を1つのWorkerで担る。#1023（ADR-0009）で `/catalog/v1` は **公式（Git管理・ADR-0008）とコミュニティ（D1 published投影）を統合した唯一の公開カタログ面** となった。Web の catalog server function、同一オリジン中継、CEP product build はすべてこの統合面を読む。

統合の実装: publisher Worker は `OFFICIAL_CATALOG_ORIGIN`（同一環境の `services/catalog` Worker origin。正本は `services/catalog/deployment.json` で、`build-output.ts` / `cloudflare.config.ts` がmodeに応じて `text` bindingとして焼き込む）経由で公式面の `/catalog/v1` + `/assets/*` をHTTPで読む。公式 read face は publisher と同一アカウントの workers.dev origin のため、publisher Worker は `global_fetch_strictly_public` compatibility flag を必須とする（#1038。同一アカウント/zone内の Worker→Worker global fetch は既定で error 1042 に拒否される）。`services/publisher/src/official/catalog.ts` のadapterが `CatalogRepository` / `CatalogAssetReader` portを実装する。D1投影とマージした manifest を共有 `createCatalogHandler`（`services/catalog`）へ渡すため、filter・sort・pagination・total・revision-scoped asset URL・sha256 fail-closed 検証は両planeで literally 同一契約になる。

- 公式 `contentId` は予約語: publish は `409 conflict` で拒否し、万一の衝突では公式エントリを優先して配信する（公式コンテンツをコミュニティが上書きしない）。
- 公式面へ到達不能・応答異常の場合は `CatalogUnavailableError` → 契約envelopeの `503 service_unavailable`。空の結果セットを返すsilent fallbackはしない。
- asset bytesはentryの所属planeで解決する: 公式 `contentId` は upstream `/assets/*` から、コミュニティは `ARCHIVES`/`ASSET_S3_*` から取得し、配信前にmanifest宣言のsha256と照合する。
- 静的 `services/catalog` Worker は公式planeの正本として存続し、既に配布済みのstatic-originクライアント（旧CEP build等）の後方互換を維持する。新規クライアントは統合面のみを参照する。

### 構成

| 項目 | 契約 |
| --- | --- |
| Worker entry | `services/publisher/src/worker/entry.ts`。`createPublisherHandlerFromEnv` へbindingsを渡す薄いentry。D1と全archive backend（R2 binding または完全な `ASSET_S3_*` 一式）が無い場合は契約envelopeの `503 service_unavailable` でfail-closed |
| Build | `bun run services/publisher/scripts/build-worker.ts` → `services/publisher/dist/worker.js`（`target: "browser"` 単一ファイル） |
| Build Output | `bun run services/publisher/scripts/build-output.ts --mode <mode>`。bundle + `worker.config.json`（D1/archive backend/secret/text bindings）を `.cloudflare/output/v1/` に生成。`cf deploy --prebuilt` はこのtreeだけを読み、`cloudflare.config.ts` はdeploy時に参照されない |
| Worker config | `services/publisher/cloudflare.config.ts`。`cf dev`・型・意図の正本として Build Output と同じbindingsを宣言 |
| Deployment registry | `services/publisher/deployment.json`。preview/production別のWorker名・workers.dev origin・D1 database名・D1 database id・archive backend（`assetBackend`: `"s3"` / `"r2"`）・R2 bucket名（`assetBackend: "r2"` の時のみ使用） |
| Bindings | `DB` = D1（`auth_*` は `0001_auth.sql` + `0004_provider_identities.sql`、`packages`/`reports` は `0002_dynamic_catalog.sql`、並行publish/revokeのatomic性は `0003_publish_concurrency.sql`、外部リスティング・同意記録・異議申立て（IP別 intake 上限の `ip_hash` 列を含む）・hold は `0005_listings.sql`、作者SNSリンクは `0006_work_links.sql`、同意記録の `versionChange` audit列は `0007_consent_version_change.sql`）。archive bytesは `assetBackend` で選択: `"s3"` は `ASSET_S3_*`（Backblaze B2、#1019で採用）、`"r2"` は `ARCHIVES` = R2 binding（staging + published archive bytes）。Workerは `ARCHIVES` があればR2、無ければ `ASSET_S3_*` へフォールバックする。`OFFICIAL_CATALOG_ORIGIN` = 同一環境の公式catalog Worker origin（`services/catalog/deployment.json` 由来の `text` binding、#1023） |
| Secrets | `GITHUB_OAUTH_CLIENT_SECRET`・`GOOGLE_OAUTH_CLIENT_SECRET`・`GITHUB_WEBHOOK_SECRET`・`ASSET_S3_ACCESS_KEY_ID`・`ASSET_S3_SECRET_ACCESS_KEY`（`assetBackend: "s3"` 時）は `secret` bindingとして宣言し、値はBuild Outputに含めずsecret manager（Infisical）/ `cf` のsecret経路で注入。`GITHUB_OAUTH_CLIENT_ID`・`GITHUB_OAUTH_REDIRECT_URI`・`TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS`・`GOOGLE_OAUTH_CLIENT_ID`・`GOOGLE_OAUTH_REDIRECT_URI`・`TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS` は `TY_PLUS_PUBLISHER_*` のbuild時環境変数経由、`ASSET_S3_ENDPOINT`・`ASSET_S3_REGION`・`ASSET_S3_BUCKET`（非secret）は同名の環境変数経由で `text` bindingへ焼き込む（未設定なら対応route・asset backendがfail-soft / fail-closed） |
| D1 migration | `bun run services/publisher/scripts/migrate.ts --database <d1-database-id>`（`TY_PLUS_PUBLISHER_D1_DATABASE_ID` でも可）。`cf d1 migrations apply` の薄いwrapper。`--local` でworkerdローカルsim、`--dry-run` 対応。**新しいmigrationを使うWorker buildをdeployする前に適用する**（preview → production の順）。`0003_publish_concurrency.sql` は `status='published'` のcontentIdへの部分UNIQUE indexを追加するため、適用前に同一contentIdのpublished rowが重複していないことを確認する |

| 対象 | モード | Worker name | D1 database | Archive backend |
| --- | --- | --- | --- | --- |
| preview | `preview` | `ty-plus-publisher-preview` | `ty-plus-publisher-preview`（idは `deployment.json` 参照） | Backblaze B2（S3互換、`ASSET_S3_*`） |
| production | `production` | `ty-plus-publisher` | `ty-plus-publisher`（idは `deployment.json` 参照） | Backblaze B2（S3互換、`ASSET_S3_*`） |

### archive object の回収（Issue #1030）

archive bytes（staging + published revision）は B2 の無料枠を消費するため、publisher Worker は公開判定の遷移とは分離して物理削除を best-effort で行う。所有と回収条件の正本は [api-contract.md の archive ライフサイクル](api-contract.md)。

- publish は全前提条件の検証 → 新object put → D1 commit の順で、commitまでは旧revisionが配信され続ける。commit後に旧revision（superseded）と staging object を削除する。
- revoke は status 遷移で公開アクセスを即時遮断した後、`staging/packages/{packageId}/` と `assets/{contentId}/r{1..revision+1}/` を決定的に計算して削除する（bucket listing は使わない）。`revision+1` は commit 未確定の orphan を拾うため。
- 削除失敗は `archiveCleanup: "incomplete"` と Worker ログ（`publisher: archive cleanup failed for <key>`）で観測する。publish/revoke の再実行が同じ key を冪等に retry するため、追加の sweep Worker や retry 基盤は不要。B2 無料枠の日次上限に達した場合の delete 失敗も同じ経路で翌日 retry される。
- publish の asset put 成功後に D1 commit が失敗した場合、未 commit の object は次回 publish が同じ revision key で上書きする（revision は contentId ごとに密）。commit が成功するまで残る限り高々1 object/contentId で、revoke 時の sweep 範囲（`r{1..revision+1}`）にも含まれる。

### web 同一オリジン中継

`web` は `/auth/v1/*`・`/publisher/v1/*`・`/catalog/v1/*`・`/assets/*` を同一オリジンでpublisherへ中継する。実装は `web/src/server/publisher-relay.ts`（純粋な中継ロジック）+ `web/src/server/publisher.ts`（`cloudflare:workers` の `env` からupstreamを解決）+ `src/routes/` のsplat server route（`auth/v1/$`, `publisher/v1/$`, `catalog/v1/$`, `catalog/v1`, `assets/$`）。

- #1172 以降、本番 Web は ty-plus.cc のゾーン側から `TY_PLUS_PUBLISHER_ORIGIN` で既存の Publisher を HTTPS 経由で呼ぶ。preview は引き続き `PUBLISHER` service binding を使う。
- 中継は method・header（`Cookie`・`x-hub-signature-256` を含む）・status・error envelope・ZIP を透過する。service binding は受信 `Request` の Web origin を引き継ぎ、asset URL もその origin を指す。HTTPS 中継で origin から導出する asset URL は Publisher を指す。OAuth callback は `GITHUB_OAUTH_REDIRECT_URI` / `GOOGLE_OAUTH_REDIRECT_URI` で対象環境の Web に固定する。HTTPS 中継は `redirect: "manual"` で 3xx をブラウザに返す。
- `/catalog/v1`（末尾なし）も明示routeで中継し、`/catalog/$contentId` のHTML detail pageへの誤マッチを防ぐ。
- 一覧・詳細のサーバー描画も、本番では HTTPS、preview では service binding で Publisher を読む。ローカル開発や `VITE_TY_PLUS_CATALOG_ORIGIN` の明示指定では設定された HTTP origin を使う。

### ローカル再現・検証（認証不要）

```bash
bun install --frozen-lockfile --ignore-scripts
bun run build:publisher-output
bun run smoke:publisher-worker
cd services/publisher
npm exec --no -- cf deploy --prebuilt --mode preview --dry-run
npm exec --no -- cf deploy --prebuilt --mode production --dry-run
```

`smoke:publisher-worker` はbundleをimportし、`node:sqlite`/`bun:sqlite`でD1相当（両migration適用済み）+ in-memory R2をstubして `/health`・`/catalog/v1/contents`・`/auth/v1/me` 401・`/publisher/v1/packages` 401・未知route 404・binding欠落503を検証し、`ARCHIVES` 無し + 完全な `ASSET_S3_*` 一式でのS3 backend選択と部分設定のfail-closedも確認する（SigV4のwire検証は `services/catalog/src/adapters/s3.test.ts`）。web側の結合テスト `web/src/server/publisher-relay.test.ts` は実publisher handlerをupstreamに据え、`/auth/v1/me`・package作成→ZIP upload→GitHub release同期→`/catalog/v1/contents`→download descriptor→`/assets/*` bytes→revoke→404 までをrelay経路で検証する。

### 統合 read 面のリクエストあたりコスト（#1023 re-audit）

統合 `/catalog/v1`（およびそれを経由する `/assets/*`）は **1 read ごとに公式planeの公開投影を全件走査** する。`services/publisher/src/official/catalog.ts` は upstream の page cap（100件/ページ）で最大 100 ページ = 10,000 件まで逐次 fetch し、取得しきれない・pagination形状や `total` が不正・途中で変化・entry不正・contentId重複の場合は `CatalogUnavailableError` → 契約 `503 service_unavailable` でfail-closedする（部分結果は返さない）。

- **Subrequest 予算（Workers Free）**: 1 invocation あたり external subrequest は 50。read 1回 = 公式 page fetch（`ceil(公式公開数/100)`、最大100）+ D1 published scan（internal service 呼出で別枠）+ asset read 時はさらに upstream asset fetch 1回。**実効上限は約49ページ ≒ 4,900件** で、超過すると platform 側で fetch が失敗し 503 になる（fail-closedは維持される）。adapter の 10,000件上限は platform 上限より緩いため、実質的な天井は Free の subrequest 枠である。
- **CPU**: 最大10,000 entry の JSON parse + merge + sort が read ごとに走る。Workers Free の CPU 10ms/req を超え得るため、公式集合の増加に備え Workers Metrics（requests / errors / CPU time / subrequest 数）で実測する。確認経路は本書前半「費用・停止条件」と同じ手動確認に従う。
- **計測・判断**: 公式公開数が ~4,000 件に近づいた時点で read あたりの subrequest / CPU を実測し、cache・分割・paid plan などの対策を **本人承認のうえ** 検討する。新規の有料 infra は導入しない。503-on-anomaly の契約は維持する。

### Deploy（認証・承認が必要、実リソース作成は本人操作）

統合 `/catalog/v1`（#1023）は publisher が `OFFICIAL_CATALOG_ORIGIN` 経由で公式 read face（`services/catalog` Worker、`ty-plus-catalog[-preview]`）を読むため、**deploy 順序は official read face → D1/migration → publisher → web** に固定する。web の中継先（publisher）が存在する必要があるのに加え、publisher の `/catalog/v1` 全 read と publish の contentId 予約確認は公式 plane の到達性に依存する。

デプロイ前に、対象環境の公式 Worker の `/health` と `/catalog/v1/contents` を確認する。公式 read face の実デプロイ・remote smoke・撤回確認は [#1025](https://github.com/ido-bata/ty-plus/issues/1025) で扱う。公式 Worker が不在・停止・誤設定の場合は、統合 `/catalog/v1` と publish 時の content ID 予約確認が `503 service_unavailable` を返す。

Wranglerは使わず `cf` CLIのみで実行する。

1. **Official read face（前提）**: 本書前半の `services/catalog` deploy 手順で preview → production の順に公式 Worker を deploy し、remote smoke を通す。publisher の `OFFICIAL_CATALOG_ORIGIN`（`services/catalog/deployment.json` 由来の `text` binding）が解決できる状態にしてから次へ進む。
2. **Resource / secret（本人）**: preview/production の D1 `database_id` は作成済みで `deployment.json` へ反映済み（#1019）。archive backend は Backblaze B2（S3互換）: bucket と key pair を用意し、`ASSET_S3_ENDPOINT`・`ASSET_S3_REGION`・`ASSET_S3_BUCKET`・`ASSET_S3_ACCESS_KEY_ID`・`ASSET_S3_SECRET_ACCESS_KEY` を Infisical（`dev:/catalog-free-preview` 等の対象path）へ登録する。B2 は日次 $0 Data Cap で自動停止する前提（[cost-gate.md](../process/cost-gate.md)）。`assetBackend: "r2"` へ戻す場合のみ `cf r2 bucket create ty-plus-publisher[-preview]-archives` を実行する。認証は Google OIDC を標準・GitHub OAuth を副次とする（#1060、ADR-0009 §3）: Google Cloud Console で OAuth client（Web application）を作成し、承認済みredirect URIに `<web origin>/auth/v1/google/callback` を登録、`GOOGLE_OAUTH_CLIENT_ID`/`GOOGLE_OAUTH_CLIENT_SECRET` を Infisical へ。GitHub OAuth App・webhook secret・admin allowlist（`TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS` / `TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS`）は既存のsecret管理経路（Infisical）で用意する。
3. **Migration**: `bun run services/publisher/scripts/migrate.ts --database <id>`（preview/productionそれぞれのdatabaseに対して **preview → production の順** に実行。preview idは `deployment.json` の `preview.d1DatabaseId`）。`0003_publish_concurrency.sql` を含むmigrationは、それを使うWorker buildのdeployより先に適用する。既存DBへ `0003` を適用する前に、同一contentIdの `status='published'` rowが重複していないことを確認する（部分UNIQUE indexの作成が失敗する）。
4. **Build + dry-run**: Infisicalから `ASSET_S3_*` を環境へ注入した状態で `bun run build:publisher-output -- --mode <mode>` を実行する（endpoint/region/bucketが `text` bindingとしてBuild Outputへ焼き込まれる）。続けて `cd services/publisher && npm exec --no -- cf deploy --prebuilt --mode <mode> --dry-run` でBuild Outputを検証する。
5. **Deploy**: catalogと同じくInfisical経由で `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` を注入し `cf deploy --prebuilt --mode <mode>` を実行する。`secret` bindingの値（`GITHUB_OAUTH_CLIENT_SECRET`・`GOOGLE_OAUTH_CLIENT_SECRET`・`GITHUB_WEBHOOK_SECRET`・`ASSET_S3_ACCESS_KEY_ID`・`ASSET_S3_SECRET_ACCESS_KEY`）は `cf deploy --secrets-file <file>` または `cf workers secrets update` のsecret経路でWorkerへ注入する（Build Outputには含めない。secrets-fileは信頼できる一時fileへ生成し、値をlogへ出さない）。
6. **Web deploy**: 本番は HTTPS、preview は service binding で対象環境の Publisher に接続する。`web/deployment.json` の Web origin と、Google・GitHub の OAuth callback origin を照合する。GitHub Actions の Web 配備には `web-preview` または `web-production` のアカウント変数と、該当 Web Worker 専用の Editor トークンを使う。[Web 配備](../cloud/workers-site.md)
7. **Smoke**: web originの `/auth/v1/me`（未認証401）・`/catalog/v1/contents`・`/health` 相当の疎通を確認する。publisher originへ直接 `/health`・`/catalog/v1/contents`・`/auth/v1/me`（401）を確認してもよい。統合 `/catalog/v1/contents` が 200 で official + community の和集合を返すこと、公式 plane を止めた場合に `503 service_unavailable` へ退避し空集合を返さないことを確認する。GitHub OAuth / Google OIDCの実疎通は各clientのredirect URI（`<web origin>/auth/v1/{github,google}/callback`）登録後に行う（#1060）。

### v0.14.0 の認証移行と復旧

1. 対象環境の Google と GitHub の OAuth クライアントに `<web origin>/auth/v1/<provider>/callback` を登録する。Infisical の対象環境に同じ callback と、その環境の client ID・secret を設定する。Web origin は `web/deployment.json` から取得する。配備前に Build Output の callback と Web の Publisher 接続先を照合する。[Web の配備先](../../../web/deployment.json) · [Publisher のビルド入力](../../../services/publisher/scripts/build-output.ts)
2. Publisher と Web の稼働中 version ID を控え、[Publisher の停止手順](#移行中の-publisher-停止)で書き込みを止める。D1 の適用済み migration と Time Travel の bookmark を記録する。公式カタログの到達性を確認し、既存の作者・プロフィール・セッション・投稿の件数を控える。トークン、bookmark、認証コード、B2 のキーを公開ログや Issue に書かない。[D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
3. `0004_provider_identities.sql` を含む migration を適用し、publisher、Web の順に切り替える。既存 GitHub セッションでの `/auth/v1/me`、再サインイン後の投稿所有権、Google での新規サインインを preview で確認する。切り替え時に進行中だったサインインはダッシュボードからやり直す。GitHub と Google のアカウントはそれぞれのプロバイダーと subject で識別する。
4. `0004` 適用後は `github_user_id` 列を参照する旧 publisher と互換性がない。切り替え後に書き込みを受けていない場合は、書き込み停止中に D1 を直前の bookmark に復元し、そのスキーマと互換性のある publisher と Web の version に戻す。書き込みがある場合はスキーマを維持した前進修正を優先する。D1 を復元した場合は B2 のオブジェクトを別途照合し、復旧した版の ZIP が取得できることを確認する。[Worker のロールバック](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)
5. 復旧後は統合カタログ、既存投稿の取得、認証、投稿ダッシュボードを再確認してから書き込みを再開する。正式公開では Workers Free、B2 の日次 `$0` Data Cap、対象環境のトークン有効期限を作業直前に確認し、既存のリソースに対して `--provision=false` を指定する。[費用ゲート](../process/cost-gate.md)

本番の配備では Infisical の `/catalog-free-production` から対象 Worker の `CLOUDFLARE_CATALOG_DEPLOY_TOKEN`、`CLOUDFLARE_PUBLISHER_DEPLOY_TOKEN`、`CLOUDFLARE_WEB_DEPLOY_TOKEN` を使う。D1 の移行・復旧操作では、同じ環境の `CLOUDFLARE_D1_MIGRATION_TOKEN` を `CLOUDFLARE_API_TOKEN` に渡し、`services/publisher/deployment.json` の `production.d1DatabaseId` を指定する。Web の GitHub Actions は `web-production` のレビュアー承認を通す。

公開候補を preview で受け入れる際は、公式カタログのビルドに `--mode preview --contents-dir "$PWD/services/catalog/contents"` を指定する。リポジトリのルートから実行し、配備前に manifest の `work-area` revision 1 と同梱 JSX の原本一致を確認する。普段のスモークテストの preview build は試験用カタログを使う。production build は追跡済みの公式原本を参照する。[公式カタログの配備と復旧の実測](../../verification/release-candidate-0-14-0-80eb1751.md)

### 移行中の Publisher 停止

承認済みの切り替え時間帯に、既存の Publisher に D1・アーカイブ binding を持たない停止用 version を割り当てる。バックエンドに依存する認証・投稿・配信と GitHub webhook は `503 service_unavailable` を返す。統合カタログも切り替え中は利用できなくなる。

通常配備用の production Build Output を生成した後、リポジトリルートから停止用出力を作って検証する。

```bash
set -eu
repo_root="$PWD"
publisher_output="services/publisher/.cloudflare/output/v1"
mkdir -p "$repo_root/.tmp/runs"
maintenance_dir="$(mktemp -d "$repo_root/.tmp/runs/publisher-maintenance.XXXXXX")"
mkdir -p "$maintenance_dir/.cloudflare/output"
cp -R "$publisher_output" "$maintenance_dir/.cloudflare/output/"
worker_config="workers/default/worker.config.json"
maintenance_config="$maintenance_dir/.cloudflare/output/v1/$worker_config"
jq -e '.name == "ty-plus-publisher" and .env.DB.type == "d1"' "$publisher_output/$worker_config" >/dev/null
jq '.env = {}' "$publisher_output/$worker_config" > "$maintenance_config"
(
  cd "$maintenance_dir"
  "$repo_root/web/node_modules/.bin/cf" deploy --prebuilt --mode production --provision=false --dry-run
)
```

公開承認後は、対象 Worker 専用の資格情報と Catalog Free アカウントを確認し、同じ停止用出力を `--dry-run` を外して配備する。Publisher の直接 URL と Web 経由の統合カタログが `503` になったことを確かめる。旧 version で実行中の処理が終了し、管理側からの書き込みも止まった時点で D1 の復元点を取得する。移行後は通常配備用出力と対象環境の秘密値を使って Publisher を切り替える。旧 schema へ復旧するときは停止用 version を配備し直してから、D1 と互換 Worker を戻す。[停止用出力の検証結果](../../verification/release-candidate-0-14-0-34d62e12.md#切り替えと復旧)

### Rollback / 前提喪失時の振る舞い（publisher 統合面）

- **公式 read face の喪失**: `ty-plus-catalog[-preview]` Worker の停止・rollback・誤設定は、publisher の統合 `/catalog/v1` 全 read と publish の contentId 予約確認を `503 service_unavailable` にする。空の結果セットや「予約なし」確定として黙って進む経路は存在しない。復旧は公式 Worker の正常 version への rollback（前半「Rollback / 撤回」）で行い、publisher 側の再 deploy は不要。
- **publisher の rollback**: #1023 以前の version へ戻すと統合 `/catalog/v1` は消え、Web / 公開API / CEP の catalog read は契約不一致になる。catalog read を維持する必要がある場合は publisher を前進修正で戻し、安定 version が無い間は web の catalog route のみ fail-soft（503）に留める。
- **D1 / archive backend の喪失**: `worker-entry.ts` が binding 欠落を契約 `503` で fail-closed する（`smoke:publisher-worker` で検証済み）。
