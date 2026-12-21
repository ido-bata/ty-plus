# Catalog 投稿・統合カタログ・撤回の preview 実受入（Issue #1025）

2026-12-21 · [#1025](https://github.com/ido-bata/ty-plus/issues/1025) · 対象 release `release-0-14-0` HEAD [`886aaea3`](https://github.com/ido-bata/ty-plus/commit/886aaea3)

**preview API 面の受入は GO。** OAuth の実 callback・cookie 属性・GitHub Release 同期の実 repo 経路は BLOCKED / NOT_RUN で、判定保留として明示する。production 変更・main 統合・正式公開は未実施。

## 対象環境と source 照合

| 面 | URL | Worker version | source |
| --- | --- | --- | --- |
| Web（同一オリジン中継） | https://ty-plus-web-preview.rebuild-up-up.workers.dev | `4872b404-c3b1-42ac-819a-22633d60c7dc` | `886aaea3` |
| Publisher（auth + publish + 統合 `/catalog/v1`） | https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev | `123a0129-a949-493d-94f3-a3b6ee9c35f1` | `a65d46b9`（publisher tree は `886aaea3` と同一） |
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

- **NOT_RUN**: `POST …/source/github` と `/webhooks/github` の正常系は、許可された test repo（release + manifest 同梱 ZIP asset を持つ公開 repo）が未提供のため実経路未実施。経路は PR #1031 の単体・契約テストで担保。実施には test repo の指定が必要。

## 未実施・残件

- OAuth 実 callback・cookie 属性・`/dashboard` 実ブラウザ導線: **BLOCKED**（operator の GitHub ログイン 1 回で確定可能。start の 302・state 検証・失効 401 は確認済み）。
- GitHub Release 同期・webhook 正常系: **NOT_RUN**（test repo 未提供）。
- production deploy・release→main・正式公開: スコープ外・未実施。
- Cloudflare API token: 本受入の deploy/query は `dev:/catalog-free-preview` の token で全て成功。catalog-free.md 記載の 2026-12-20 失効予定を越えても動作しているため更新済みと見られるが、production 移行前に期限と権限範囲を再確認する。

## 判定

preview の API・認可・ライフサイクル・撤回・物理削除・並行性は実環境で確認済み。OAuth 実ログインと GitHub Release 実同期を残して **条件付き GO**（残 2 件は operator/test repo 待ち）。production 公開判定には本記録の BLOCKED/NOT_RUN 解消と本人承認が必要。
