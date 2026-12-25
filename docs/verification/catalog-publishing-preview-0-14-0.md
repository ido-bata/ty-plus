# Catalog 投稿・統合カタログ・撤回の preview 実受入（Issue #1025）

2026-12-21 · [#1025](https://github.com/ido-bata/ty-plus/issues/1025) · 対象 release `release-0-14-0` HEAD [`886aaea3`](https://github.com/ido-bata/ty-plus/commit/886aaea3)

**旧候補の preview API 受入は条件付き GO。** ZIP と公開 GitHub Release の投稿・更新・撤回は実 API で確認済みです。GitHub OAuth の実 callback、Cookie 属性、ダッシュボードからの投稿操作は未完了です。現行候補の結果は [候補 34d62e12 の受入記録](release-candidate-0-14-0-34d62e12.md) に掲載し、公開は [#1057](https://github.com/ido-bata/ty-plus/issues/1057) で判定します。

## 対象環境と source 照合

| 面 | URL | Worker version | source |
| --- | --- | --- | --- |
| Web（同一オリジン中継） | https://ty-plus-web-preview.rebuild-up-up.workers.dev | `4872b404-c3b1-42ac-819a-22633d60c7dc` | `886aaea3` |
| Publisher（auth + publish + 統合 `/catalog/v1`） | https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev | `123a0129-a949-493d-94f3-a3b6ee9c35f1`（ZIP 試験）、`5328d87e-f130-4e33-9724-9a2ceaef45fd`（GitHub Release 再試験） | ZIP 試験は `a65d46b9`、GitHub Release 再試験は #1045 の修正取り込み後 |
| Catalog（公式 read face） | https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev | `2025af1d-3a79-4530-a75c-78c9a6883fd7` | `5e2a73e5` 系（catalog tree は HEAD と同一） |

- D1 preview `9a1ca7d9-a4d5-4338-94ed-cad2c915fa3d`: `0001_auth` / `0002_dynamic_catalog` / `0003_publish_concurrency` を `migrate.ts` で適用済み。適用前に published contentId 重複なしを確認。
- archive backend: Backblaze B2 `ty-plus-publisher-preview-archives`（S3 互換、$0 cap）。
- deploy 順序は deploy.md どおり official read face → D1 migration → publisher → web。web は #1041 により `TY_PLUS_PUBLISHER_ORIGIN` text binding（cross-account service binding 不可のため）。

## 受入結果

### 1. 認証・認可

| 項目 | 結果 | 証跡 |
| --- | --- | --- |
| OAuth start（実 redirect） | PASS | `GET /auth/v1/github/start?returnTo=/dashboard` → 302 `github.com/login/oauth/authorize`（client_id・`redirect_uri=https://ty-plus-web-preview.rebuild-up-up.workers.dev/auth/v1/github/callback`・scope `read:user`・state 付き） |
| OAuth 実 callback・session cookie 属性（HttpOnly/Secure/SameSite/Max-Age）・実ブラウザ `/dashboard` 導線 | **BLOCKED** | GitHub 実ログインを伴う対話操作が必要で、agent 実施範囲外。operator による 1 回のログインで確定可能 |
| logout / 失効後の 401 | PASS | D1 の `auth_sessions.revoked_at` 設定後 `/auth/v1/me` → 401 `unauthenticated` |
| principal | PASS | mint した session で `/auth/v1/me` → 200 `{"creatorId":"test-creator-1025",...}`（web origin 経由でも同一） |
| 他者権限の拒否 | PASS | creator B（`test-creator-1025-b`）の session で creator A の package read/revoke/publish → 全て 403 `forbidden`。自分の list は分離（total 0）。`/publisher/v1/moderation/*` → 403 `Admin role required.` |
| 無認証 read の維持 | PASS | `/catalog/v1/contents` は無認証 200。`/auth/v1/me`・`/publisher/v1/packages` は無認証 401 |

### 2. 投稿 → 公開 → 撤回（ZIP 直接投稿、実環境）

テスト contentId: `e2e-1025-plugin` / `e2e-1025-race` / `e2e-1025-update`（全て権利確認済みの自作 test ZIP、manifest `ty-plus.manifest.json` 同梱）。

| 操作 | 結果 | 証跡 |
| --- | --- | --- |
| draft 作成 → archive PUT → publish | PASS | `POST /publisher/v1/packages` 201 → `PUT …/archive` 200（manifest 検証済み）→ `POST …/publish` 200 `status:"published"` `archiveCleanup:"complete"` |
| 統合 catalog 反映 | PASS | `/catalog/v1/contents` に community entry が公式 `catalog-smoke-content` と併存（total 2）。詳細 200、manifest 由来の title/type/files が一致 |
| descriptor と bytes の一致 | PASS | `/catalog/v1/contents/{id}/download` → revision/size/SHA-256。`/assets/…/r1/….zip` GET 200、実 bytes の SHA-256 = `cefc1cd622deb622f5a3177ece37fb915640c6b3ae12a78ca5da1e65e969bb3e`（upload 時の値と一致） |
| 更新時の新旧 revision | PASS | `e2e-1025-update` を 1.0.0 publish（r1）→ 1.1.0 archive PUT + publish → revision 2。descriptor は r2 を指し sha256 `f9999d56…`。旧 r1 asset URL は即 404（superseded bytes は commit 後に物理削除） |
| 撤回 | PASS | `POST …/revoke` → `status:"revoked"` `archiveCleanup:"complete"`。一覧消失・詳細 404・descriptor 404・直接 asset URL 404。catalog は公式 1 件のみに復帰 |
| テスト bytes の物理削除 | PASS | B2 `head` で `assets/e2e-1025-{plugin,race,update}/r*/…` と `staging/packages/pkg-*/archive.zip` 計 7 key が全て GONE（S3 adapter 経由の実測） |
| 監査レコード | 契約どおり | `packages` row は revoked のまま残存（削除 API なしの永続監査レコード） |
| 並行 publish（#1036） | PASS | 同一 package への同時 2 publish → 片方 200・片方 409 `conflict` "Package changed concurrently; retry the publish."（`state_version` OCC が実環境で作動） |
| 公式コンテンツの保全 | PASS | community publish/revoke の前後で `catalog-smoke-content` の一覧・詳細・asset が不変 |

### 3. 安全な反例（実経路）

| 反例 | 結果 |
| --- | --- |
| 無認証 `/auth/v1/me`・`/publisher/v1/packages` | 401 `unauthenticated` |
| 不正 contentId（`INVALID_ID`）で package 作成 | 400 `invalid_parameter` |
| 未知 packageId の GET | 404 `content_not_found` |
| archive 未 staging で publish | 422 `invalid_package` "Package has no validated archive." |
| 非 ZIP bytes の PUT | 422 `invalid_package` |
| manifest contentId 不一致の ZIP | 422 `invalid_package` "Manifest contentId does not match the package." |
| 不正 webhook 署名 | 401 `invalid_signature` |
| 未知/改竄 OAuth state の callback | 400 `invalid_state` |

自動契約テスト側の証跡: #1036 の 6 件の deterministic interleaving test、#1030 の失敗注入 test、#1023 の upstream fail-closed test は各 PR の CI で green。

### 4. GitHub Release 同期・webhook 正常系

fixture: 公開 repo `ido-bata/ty-plus-e2e-fixture`、release `v0.1.0`（asset `ghrelease-0.1.0.zip`、592B、sha256 `158ef672…b8a567`、manifest `contentId: e2e-1025-ghrelease` v0.1.0）と `v0.2.0`（asset `ghrelease-0.2.0.zip`、591B、sha256 `0fa2953e…f8167`、同 contentId v0.2.0）。対象 package `pkg-9e6c5914dc1f7cde`。

| 項目 | 結果 | 証跡 |
| --- | --- | --- |
| webhook `published` v0.1.0 → publish | PASS | 署名付き `POST /webhooks/github` → 204。package `status:"published"`、catalog revision 1、descriptor sha256 = fixture と一致、`/assets/…/r1/….zip` 200・bytes sha256 一致 |
| webhook `released` v0.2.0 → 更新 publish | PASS | 204 → catalog revision 2・title が v0.2.0 manifest 由来に更新、descriptor/asset は r2 を指し sha256 `0fa2953e…` 一致。旧 r1 asset URL は 404（superseded 削除） |
| 手動 sync `POST /source/github`（tag 指定） | PASS | `{"repo":…,"tag":"v0.2.0"}` → 200、冪等（同 sha256・revision 増加なし） |
| 手動 sync `POST /source/github`（tag 省略 = latest） | PASS | 200、latest release（v0.2.0）へ同期・冪等 |
| webhook 負例 | PASS | 不正署名 → 401 `invalid_signature`。非 release event → 204。未登録 repo（署名正）→ 204 |
| revoke → 回収 | PASS | `POST …/revoke` → `status:"revoked"` `archiveCleanup:"complete"`。detail/descriptor/asset 全て 404 |

検証中に実 bug を 1 件検出・修正: `ingest/github.ts` が `deps.fetchImpl(...)` のメソッド呼び出し形式で workerd の `fetch` を起動し、deploy 環境では `TypeError: Illegal invocation` で全 GitHub Release 経路が 500 になっていた（#1045、PR #1046 で修正・merge `35559378`、preview version `5328d87e` で再検証）。ユニットテストの mock では再現できない runtime 差異のため、`this` を検査する fetchImpl を注入する regression test を追加済み。

残存リスク（記録）: 手動 sync の `api.github.com` 呼び出しは未認証のため、Cloudflare Workers の共有 egress IP では GitHub 側の rate limit / bot 判定で散発的に HTTP 403 → 502 `service_unavailable` になり得る（実測 1 回、再試行で回復）。恒常的には `githubApiGet` が既に受け付ける token 経路への配線（専用 secret）が望ましいが、webhook 経路は payload 駆動で API 非依存のため影響なし。

## 未実施・残件

- OAuth 実 callback・cookie 属性・`/dashboard` 実ブラウザ導線: **BLOCKED**（operator の GitHub ログイン 1 回で確定可能。start の 302・state 検証・失効 401 は確認済み）。
- GitHub Release 同期・webhook 正常系: **PASS**（§4。#1045 の Illegal invocation 修正を含む preview version `5328d87e` で実測）
- production deploy・release→main・正式公開: スコープ外・未実施。
- Cloudflare API token: 本受入の deploy/query は `dev:/catalog-free-preview` の token で全て成功。catalog-free.md 記載の 2026-12-20 失効予定を越えても動作しているため更新済みと見られるが、production 移行前に期限と権限範囲を再確認する。

## 判定

旧候補の preview API は **条件付き GO** です。認可、投稿・更新・撤回、アーカイブ回収、GitHub Release の webhook と手動同期を実環境で確認しました。現候補の判定には、実際の GitHub OAuth とダッシュボード操作を含む [#1025](https://github.com/ido-bata/ty-plus/issues/1025) の残項目を確認します。
