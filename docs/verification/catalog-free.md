# Catalog 専用 Cloudflare Free の検証

2026-12-13 · [#993](https://github.com/ido-bata/ty-plus/issues/993) · [#984](https://github.com/ido-bata/ty-plus/issues/984) · [PR #996](https://github.com/ido-bata/ty-plus/pull/996)

**公開候補の readiness は GO。** 専用 Free 環境で正式配信原本の取得・撤回・復旧を確認した。正式公開の実行には本人承認と、リリースゲートでの署名済み候補の AE 実機確認が必要。

## 配信先と無料運用

- ADR-0008 の Workers + Static Assets を Catalog 専用アカウント `ty-plus Catalog` に配置した。ID、Worker 名、workers.dev origin の正本は [deployment.json](../../services/catalog/deployment.json)。旧 Paid preview の `/health` は試験後も 404。旧環境での配信検証は [0.14.0 の実証記録](catalog-preview-0-14-0.md) に残す。
- 専用アカウントの請求画面で Workers Free がアクティブで、支払い方法の登録がないことを確認した。新設時の使用量はリクエスト 0 / 100,000 件、可観測性イベント 0 / 200,000 件。試験後の初回確認は 17 / 100,000 件と 0 / 200,000 件だった。日次枠は 00:00 UTC にリセットされる。
- 全ルートを `runWorkerFirst` とし、アセット取得も Worker のリクエスト枠に含まれる。Free の上限は CPU 10 ms / リクエスト、静的ファイルは 20,000 個 / version、25 MiB / ファイル。ビルド時に manifest を含むファイル数と各ファイルサイズを検査する。静的ファイルの転送量は無料。リクエスト枠の超過時は 429 となり、Worker の公開判定を迂回する直接配信には切り替わらない。超過時の根拠は [Cloudflare の Static Assets 仕様](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) で、枯渇試験は省略した。

## Free preview の実測

[実配信 origin](https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev) へ、Git SHA [`5372f6594cc643d2e7d67469de8d601a18d06386`](https://github.com/ido-bata/ty-plus/commit/5372f6594cc643d2e7d67469de8d601a18d06386) から生成した Build Output v1 を `cf 1.0.0-rc.1` の `cf deploy --prebuilt --mode preview` で配信した。原本は #994 / #995 で権利確認済みの MIT スクリプト `work-area` revision 1 の [fit-selection.jsx](../../services/catalog/contents/work-area/assets/fit-selection.jsx)。試験は 20:55〜20:57 JST に実施した。

| 操作 | Worker version | Deployment ID | HTTP と照合結果 |
| --- | --- | --- | --- |
| 公開 | `12ea9c5b-1ae1-4b44-b4e2-bfe6ec2c6b32` | `ab1c3824-f970-48f3-987f-dfd2b0fd918d` | health、検索、詳細、download descriptor、実ファイルが 200。manifest と詳細は一致。旧 revision、未登録 ID、未知ルート、raw manifest とその迂回パスは 404。 |
| 撤回 | `32c5e161-a4bb-46e0-8c5c-ed221dcdf4c3` | `ecd8ed00-0b75-44af-b6e4-e24e29f5263b` | アセットを含まない成果物をデプロイ。検索は 200 で 0 件。詳細、descriptor、旧ファイル URL は 404。旧ファイルは `content_not_found` と `Cache-Control: no-store` を返し、raw manifest も 404。 |
| 復旧 | `12ea9c5b-1ae1-4b44-b4e2-bfe6ec2c6b32` | `5d047c5f-1bd6-4704-8712-8ae92857a0d0` | Deployments API で公開版に 100% を割り当て、同じ検索・詳細・取得および反例を再検証。復旧後のバイトは初回の取得結果と一致。 |
| 再撤回・停止 | `32c5e161-a4bb-46e0-8c5c-ed221dcdf4c3` | `2af7c4a7-f240-441a-8952-66fcdcc41380` | 撤回版に 100% を割り当て、再び検索 0 件と旧ファイルの 404 を確認。workers.dev と version preview URL の無効化を API で再取得し、停止後は `/health` が 404。 |

[取得 URL](https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev/assets/work-area/r1/fit-selection.jsx) の応答は **2,541 bytes**。取得バイト、Git 原本、公開 manifest、download descriptor の SHA-256 はすべて `00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98`。遠隔 smoke に加えて、別の GET と `shasum -a 256`、`cmp` で原本との一致を確認した。

## 認証・権限

- `ty-plus` の `dev:/catalog-free-preview` と `dev:/catalog-free-production` で、各 Worker だけを対象とする Individual Workers Editor を分離した。Infisical から対象パスの値を実行時に取得し、Account Token Verify API が両方とも `active` を返した。失効は **2026-12-20 23:59:59 JST**。両トークンで対象 Worker は 200、相手の Worker と旧 Paid アカウントは 403。
- 初回に Workers Admin で両 Worker の公開ルートを無効にした状態で枠を作成した。設定後に Cloudflare から初回トークンを削除し、同じ Infisical 注入経路で verify が HTTP 401（code 1000）になることを確認した。production トークンでは設定と version 0 件を読み取り、workers.dev と version preview URL が無効であることを確認した。
- PR から配信 secret にアクセスする経路はなく、production GitHub Environment には required reviewer がある。CI 配信用の同期は workflow の default branch 登録後に行う。期限をまたぐ場合は同じ Worker とロールで更新し、正負の権限確認後に旧値を失効させる。[Infisical の運用手順](../architecture/cloud/secrets.md#cloudflare-catalog-deploy984)

## 監視と公開候補の受入

Cloudflare Worker の過去24時間の計測画面で、呼び出し 43 件、エラー 0 件、CPU 時間の中央値 975 µs、P99 4.33 ms、CPU 上限超過 0 件を確認した。局所検証では CEP・Gateway・release-trust 設定の 34 件、Rust online crate の 87 件が通過した。

| 条件 | 判定と根拠 |
| --- | --- |
| 配信の再現性 | 単一の Git 設定から Build Output、Cloudflare 設定、CI 対象、release-trust の Rust origin を解決する。preview では Infisical を実行時に注入し、同じ CLI 経路で公開・撤回を再現した。 |
| API・Rust・CEP | CEP のカタログ検索は IPC の `CatalogSearchMethod`、インストールは `DownloadMethod` を呼び、Rust が descriptor、取得先、サイズと取得バイトの SHA-256 を検証する。旧 `provider: "supabase"` は互換用の識別子として残る。未実装の `resolvePreset` はローカルプリセットを ID で解決する別のフォールバックで、カタログ一覧・取得の呼び出しには含まれない。 |
| 公式 Web・ローカル独立性 | 公式 Web デモは同梱データを使用する。開発時は Catalog origin が未設定でもローカル機能を利用できる。release-trust は専用アカウントの production origin を埋め込む。 |
| 権利・費用・監視 | MIT 原本の SHA-256、Free 契約、実リクエスト、停止と復旧を照合済み。Cloudflare の使用量と Worker の指標、`/health`、遠隔 smoke で監視する。継続する 429・5xx やハッシュ不一致を検知した場合は停止または正常版へ戻す。[配信手順](../architecture/catalog/deploy.md) |
| リリース時の確認 | 署名済み候補の AE 実機、承認後の production workflow と公開先での smoke はリリースゲートで実施する。ローカル全 coverage の過去の失敗は GitHub CI の合格と区別し、最終候補で照合する。既存の Guard 指摘は [#980](https://github.com/ido-bata/ty-plus/issues/980) で追跡する。 |
