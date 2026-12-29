# 公式WebサイトのCloudflare Workersデプロイ

`web`（TanStack Start）の **Cloudflare CLI (`cf`)** による Workers + Static Assets デプロイの正本。方針は [ADR-0007](../../adr/ADR-0007.md)、費用は [cost-gate.md](../process/cost-gate.md)、秘密値は [secrets.md](secrets.md) に従う。

## 構成

| 項目 | 契約 |
| --- | --- |
| Framework | TanStack Start（`@tanstack/react-start`） |
| Build | Vite 8 + `@cloudflare/vite-plugin` v2 RC（`viteEnvironment.name = "ssr"`） |
| Deployment CLI | Cloudflare `cf` 1.0 RC。Wrangler deploy は使用しない |
| Worker config | `web/cloudflare.config.ts`。entrypoint は `@tanstack/react-start/server-entry` |
| Build Output | `web/.cloudflare/output/v1/`（`cf build` で生成） |
| Static assets | Vite client build + prerendered HTML。assets directory を config に手動指定しない |
| Origin | 本番は `https://ty-plus.cc`。preview は従来の `workers.dev` を使う |
| v0.14.0 の配備先 | production: `https://ty-plus-web.ty-plus-catalog.workers.dev` / preview: `https://ty-plus-web-preview.ty-plus-catalog.workers.dev`。[Web 配備設定](../../../web/deployment.json) |
| Cloudflare account | 本番は ty-plus.cc のゾーン所有アカウント。web-production の `CLOUDFLARE_ACCOUNT_ID` と別管理のリポジトリ変数 `TY_PLUS_CC_ACCOUNT_ID` に同じ ID を設定する。preview は Catalog Free に維持する |
| Publisher relay | 本番 Web は `TY_PLUS_PUBLISHER_ORIGIN` 経由の HTTPS、preview は `PUBLISHER` service binding を使う |
| Release permissions | previewは独立Worker。production初回公開・変更は明示的な承認が必要 |

`cf` は **Node.jsランタイム** で実行する。Bunは依存関係導入・Viteビルド用として利用できるが、`bun --bun cf` のようにCLI本体をBunで実行しない。repository内のバージョンを使うため `npm exec --no -- cf ...` とする。

## 本番ドメインの切替（#1172）

[配備設定](../../../web/deployment.json) の production.origin を正規 URL、サイトマップ、配備後の検査に使う。旧 URL は https://ty-plus-web.ty-plus-catalog.workers.dev 。v0.14.0 の記録は当時の配備先を示す。

1. 切替までは新ドメインから旧サイトへ GET / HEAD だけを 302 で案内する。認証パスとクエリは転送しない。旧サイトから逆方向の転送を設定しない。
2. ゾーン所有側に `ty-plus-web-cc` を新設する。既存の両アカウントの Worker は上書きしない。初回のみ承認済み main の同一出力を下記の手動配備経路で先行配備し、workers.dev で配備版と HTTPS 経由の Publisher を検証し、仮 DNS を本番 Worker の Custom Domain に置き換える。一時転送を解除し、www は正規ホストへ転送する。切替後は通常の workflow で同一 SHA を配備して実 URL を検証する。
3. [認証の配備手順](../catalog/deploy.md) に沿って Google と GitHub の callback と Publisher の設定を同時に切り替える。旧ホストのセッションは移さず、再ログインを案内する。
4. 本番切替後はトップ、カタログ、静的画像、404、canonical、sitemap、未認証時の /auth/v1/me（401）、/catalog/v1/contents（200）、両プロバイダーのログインとログアウトを確認する。失敗時は Web と Publisher の直前の版、両プロバイダーの旧 callback を復元してから一時転送を戻す。

## 環境

| 対象 | モード | Worker name | 公開 |
| --- | --- | --- | --- |
| local | `development` | `ty-plus-web` | Vite/workerdのみ |
| preview | `preview` | `ty-plus-web-preview` | 別 `workers.dev` Worker |
| production | `production` | `ty-plus-web-cc` | `https://ty-plus.cc` |

`cf` の `--mode` は旧 Wrangler の `--env` と異なる。`cloudflare.config.ts` はモードごとに独立した完全設定を返す。既存Worker名・互換日付・`nodejs_compat` を変更する際は別Issueで判断する。

## ローカル再現（認証不要）

repository root で、Node.js のサポート対象LTS版と Bun 1.3.10 を用意する。

```bash
bun install --frozen-lockfile --ignore-scripts
bunx panda codegen --silent
bunx panda cssgen --silent
bunx panda codegen --config panda.config.ts --cwd web --silent
bunx panda cssgen --config panda.config.ts --cwd web --silent
cd web
npm exec --no -- vite build --mode production
npm exec --no -- cf deploy --prebuilt --mode production --dry-run
npm exec --no -- vite build --mode preview
npm exec --no -- cf deploy --prebuilt --mode preview --dry-run
bun run preview
```

現行 `cf` RC の `cf build --mode` が Vite 8 のモード対応を誤判定する環境があるため、モード指定で Vite build を実行して Build Output v1 を生成し、`cf deploy --prebuilt` で Cloudflare CLI に渡す。生成先 `.cloudflare/output/v1/` と SSR Worker、static assets、6ページのprerenderを確認すること。dry-run はリモートへアップロードせず、公開成功の証拠ではない。旧 `web/wrangler.jsonc` は cf v2 移行で削除済み。設定の正本は `cloudflare.config.ts` のみ。

## Deploy（認証・承認が必要）

GitHub Actions `.github/workflows/web-deploy.yml` の `workflow_dispatch` から `preview` または `production` を明示選択する。productionは `main` 由来の承認済みコミットのみ許す。`pull_request` はビルドとdry-runに限定し、Cloudflare秘密値を渡さない。

**GitHub Environment** `web-preview` / `web-production` を事前に設定する。`web-production` は必要な承認者を指定する。各Environmentに以下を設定する。

- Secret `CLOUDFLARE_API_TOKEN`: 対象アカウントのWorkerデプロイに限定したAPI token（Infisical正本から同期）
- Variable `CLOUDFLARE_ACCOUNT_ID`: 対象CloudflareアカウントID
- Workflow input `site_origin`: [Web 配備設定](../../../web/deployment.json) の対象環境の `origin` と一致させる

Vite は build mode に対応する配備設定の `origin` を `SITE.url`、canonical、sitemap、OG metadata に使う。同じ origin の `/auth/v1/{google,github}/callback` を各環境の OAuth クライアントと Publisher に登録する。

Workflow は `vite build --mode <target>`、`cf deploy --prebuilt --mode <target> --provision=false --dry-run`、承認・環境認証、同一出力の配備、実 URL の HTTP smoke の順。配備時も `--provision=false` を指定する。障害時は `cf workers deployments` で直前の version ID と配信比率を確認して戻す。

手動時は同じ`cf`を使用できる。`cf auth login` は対話端末用であり、CIでは使わない。CIからは`CLOUDFLARE_API_TOKEN`と`CLOUDFLARE_ACCOUNT_ID`のみを注入する。

## 費用・秘密値・観測

- 本番の切替前に共有アカウントの費用条件を確認する。Workerの実行時間・リクエストと配信コストは [cost-gate.md](../process/cost-gate.md) の停止条件を正本とし、課金プラン変更を自動で行わない。
- GitHub Releases APIは匿名GET。取得失敗時はbundled snapshotへfallbackする。実公開後のChangelogを`live` / fallback両経路で確認する。
- Cloudflare認証値はGitHub Repository、Issue、PR、ログ、生成物に出さず、Infisicalを正本にする。プレビュー・PRには本番tokenを渡さない。
- 公開後はsource SHA、Worker Version、対象 URL、6 route・sitemap・静的画像・404応答を証跡として残す。

## 実装・受入状況

- 旧Wrangler経路の `build`/`preview`/`deploy --dry-run` は #261 で確認されたが、**実公開は確認されていない**。
- `cf` 移行のbuild / dry-run / 実deploy / origin smokeは Issue #358 で追跡する。CI・実結果で判定し、未実施なら明示する。

### 公開実績（2026-11-21、#358）

- 初回公開先は共有アカウントの `ty-plus-web.rebuild-up-up.workers.dev` と `ty-plus-web-preview.rebuild-up-up.workers.dev`。
- `main` merge commit `af6cf1dc` から `workflow_dispatch` で preview → production の順に実deploy。両job成功。
- preview: run `44925674425`、production: run `44926155992`（`web-production` Environmentのrequired reviewer承認後にdeploy job実行）。
- 実URL検証: 両Workerで `/` `/features` `/download` `/docs` `/changelog` `/support` `/sitemap.xml` がHTTP 200（nested routeは末尾`/`へ307 redirect後200）、未知routeは404、`/images/preset-grid.png` 200、`/deploy-info.json` が `sourceSha=af6cf1dc…` `target=<mode>` を返す。canonical / `og:url` / sitemap `<loc>` は各Workerのoriginと一致。
- ChangelogはGitHub Releases live経路で v0.12.0 まで表示を確認。
- デプロイ直後のasset伝播で一時的に404が返ることがあるため、smokeは明示retry loop（5回・5秒間隔）で吸収する。

### Rollback / 更新

- 通常更新: `release-*` から `web-deploy.yml` の `preview` を実行して受入する。本番の承認後に `main` に統合し、`production` を実行する。各配備には対象環境の確定 URL を指定する。
- 緊急rollback: `cf workers deployments`（または Cloudflare dashboard）で対象Workerの旧versionへtrafficを戻す。version IDと配分を確認してから操作する。Worker script自体の削除は旧version復元ではないため行わない。
- deploy job失敗時は公開成功と記録しない。前versionのDeploymentがそのまま配信を継続する。
- 旧共有アカウントには旧 Wrangler 時代の休眠 Worker `ty-plus` が残存する。Cloudflare Workers Builds の連携で、この旧 Worker の build check が失敗することがある。
