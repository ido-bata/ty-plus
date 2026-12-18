# ADR-0009: コミュニティ公開・認証・モデレーションの共通契約

- Status: Accepted（契約固定。実装は後続の並列Issue）
- Date: 2026-12-19
- Epic: #266（R3 Creator Upload 横断: #264 #265 #267）
- 関連: #1001（本ADRの適用対象）、#11（コストゲート）、ADR-0007、ADR-0008

## 状況

ADR-0008で固定した `/catalog/v1` 読み取り面は Git管理manifest + Workers静的配信で運用中であり、R1の要件を満たす。一方でR3（第三者によるコンテンツ投稿）では、一般開発者が ZIP 直接アップロードまたは GitHub Release 連携でパッケージを公開し、Web と ty-plus（CEP）から同一契約で利用できる必要がある。

本ADRはそのための **動的化・認証・投稿・モデレーションの最小契約** を固定する。課金・有料販売は対象外とし、既存 offline core と `/catalog/v1` の読み取り契約は変更しない。

前提:

- 公開判定は「manifest/DBに存在するか」で表現し、検索・詳細・配布で同一規則とする（`catalog/index.md`）。
- コストゲート（#11）により、定期課金なし・クライアントへのsecret配布なし・無料枠優先が必須。
- 実装Issueが推測なしに並列着手できるよう、wire契約は `docs/architecture/catalog/schema/*.json` と `fixtures/` を機械可読な正本とし、共有型・バリデータ・storage portは `services/catalog`（`@ty-plus/catalog`）に置く。

## 決定

### 1. パッケージ宣言 `ty-plus.manifest.json`

アップロードZIP内の `ty-plus.manifest.json` がパッケージの宣言正本。schema は `schema/ty-plus-manifest.schema.json`。

- 必須: `manifestVersion`(=1), `contentId`, `version`(SemVer 2.0), `type`(`preset|script|plugin|footage`), `title`, `description`, `platforms`, `license`, `install`。
- 任意: `category`, `tags`, `compatibility`(`minAppVersion`/`maxAppVersion`)。
- `author` は manifest に **持たない**。公開時に認証済み `CreatorPrincipal` から導出する（なりすまし防止・表示の一貫性）。
- `install.rootPath` はZIP内でインストール対象ペイロードとなるディレクトリ。省略時はZIPルート。相対パスのみ許可し、`..`・先頭 `/`・バックスラッシュ・空セグメントを拒否する（`PACKAGE_INSTALL_ROOT_PATH_PATTERN`）。
- サイズ・件数の上限: ZIP圧縮後 ≤ 50 MiB、展開後 ≤ 200 MiB、エントリ ≤ 1000、シンボリックリンク・暗号化ZIP・パストラバーサルを含むZIPは拒否。カタログエントリの `files` は原則アップロードZIP 1件を指す。

### 2. Read API `/catalog/v1/*`（後方互換維持）

- 既存schema・endpoint・エラー契約・ページングを **変更しない**。破壊的変更は行わない。
- 唯一の拡張: `catalog-entry` に optional `creatorId` を追加（コミュニティ公開エントリの発行者識別子）。公式エントリは省略する。optional追加はv1内の前方互換変更として許容する（`api-contract.md` のversioning規約）。
- 公開状態機械は不変: `draft → published → revoked`。APIからは存在/不存在のみが見え、draft・未来公開・撤回済みは同一の `404 content_not_found`。
- コミュニティエントリも同一 `/catalog/v1` 面に投影する。`CatalogRepository` portのcomposite実装（静的manifest + D1）が両者を統合して返す。クライアントは発行経路を区別しない。

### 3. Auth `/auth/v1/*`

GitHub OAuth によるセッション認証。stateはCSRF対策の一回限り値、セッションはopaque tokenをHttpOnly cookieで保持する。

| Method | Path | 応答 |
| --- | --- | --- |
| GET | `/auth/v1/github/start?returnTo=<path>` | `302` GitHub authorize URLへ。`returnTo` は同一originの相対pathのみ許可 |
| GET | `/auth/v1/github/callback?code&state` | セッション確立後 `302` で `returnTo` へ。`Set-Cookie: ty_plus_session=<opaque>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`（30日） |
| GET | `/auth/v1/session` | `200` `{"principal": CreatorPrincipal}` / 未認証は `401` auth error envelope |
| POST | `/auth/v1/logout` | セッション破棄。`204` |

- `CreatorPrincipal`: `{ creatorId, githubUserId, handle, role }`。`creatorId` は `github-<githubUserId>` を正規化したslug。`role` は `creator | admin`。`admin` はサーバ側の許可リストでのみ付与し、クライアント入力を信用しない。
- OAuth client secret・セッション署名鍵・GitHub webhook secretはサーバ側secret（Infisical管理）のみ。クライアント・公開bundleに置かない。
- エラーは `schema/auth-error.schema.json` のenvelope。code: `invalid_state`, `unauthenticated`, `forbidden`, `rate_limited`, `internal_error`, `service_unavailable`。

### 4. Publisher `/publisher/v1/*` と `/webhooks/github`

全publisher endpointは `/auth/v1/session` の `CreatorPrincipal` を要求する（未認証は `401 unauthenticated`）。所有者は `creatorId` 一致、または `role=admin`。

| Method | Path | 概要 |
| --- | --- | --- |
| POST | `/publisher/v1/packages` | パッケージ作成（draft）。bodyは `package-create-request.schema.json`。`201` PackageRecord |
| GET | `/publisher/v1/packages?limit&offset` | 自分のパッケージ一覧。`200` package-list response |
| GET | `/publisher/v1/packages/{packageId}` | 詳細。`200` / `404 content_not_found` |
| PUT | `/publisher/v1/packages/{packageId}/archive` | ZIPアップロード確定（bodyは `application/zip` 生bytes）。manifest検証・上限検査を行い、合格時にarchiveを `CatalogAssetStore` へ保存。`200` PackageRecord / `422 invalid_package` |
| POST | `/publisher/v1/packages/{packageId}/publish` | draft→published。manifestとarchiveの一致・semverが現行publishedより大きいことを検証し、catalog投影（`CatalogEntry` + `revision` 採番）を作成。`200` / `409 conflict`（semver非増加・contentId競合） |
| POST | `/publisher/v1/packages/{packageId}/revoke` | published→revoked（終端）。所有者またはadmin。`200`。catalog投影から除去し `/catalog/v1` は `404` になる |
| POST | `/publisher/v1/packages/{packageId}/source/github` | GitHub Release同期の登録。body `{repo: "owner/name", tag?: string}`。`200` PackageRecord |
| POST | `/publisher/v1/reports` | 通報。bodyは `report-create-request.schema.json`（`contentId`, `reason`, `detail?`）。reporterはprincipalから導出。`201` ReportRecord |
| GET | `/publisher/v1/moderation/reports?status&limit&offset` | adminのみ。通報一覧 |
| GET | `/publisher/v1/moderation/packages?status&limit&offset` | adminのみ。全パッケージ一覧 |
| POST | `/publisher/v1/moderation/packages/{packageId}/revoke` | adminのみ。強制 `revoked`（通報対応） |
| POST | `/webhooks/github` | GitHub webhook。`X-Hub-Signature-256` のHMAC-SHA256をserver secretで検証し、不一致は `401 invalid_signature`。`release` の `published`/`released` イベントで登録済みsourceと `repository.full_name` が一致するものだけを同期対象とし、release assetをdownloadしてZIPアップロードと同一の検証・publish経路へ流す。他eventは `204` で無視 |

- `contentId` は全クリエイター間で一意。既に他者が使用中なら `409 conflict`。
- 公開は **事前審査なしの即時公開** とする。モデレーションは事後型: 自動検証（schema・サイズ・整合性）→ 公開 → 通報 → admin強制撤回。将来の審査キュー導入は `status` 拡張で対応可能な設計とし、本契約では `pending_review` 等の中間状態を持たない。
- 撤回は終端。`revoked` の `packageId`/`contentId` は再利用不可（同名contentIdの再公開は新規packageIdで可能だが、revoked履歴は保持する）。
- publisher/authのエラーは `schema/publisher-error.schema.json` / `auth-error.schema.json` のenvelope。クライアントはHTTP statusと `error.code` のみに依存する。

### 5. Storage Port（差し替え境界）

`services/catalog/src/ports.ts` に共有portを定義する。wire契約はport実装に依存しない。

| Port | 責務 | 実装候補 |
| --- | --- | --- |
| `CatalogRepository` | 公開済み `CatalogEntry` の検索・取得（不可視状態を返さない） | 静的manifest実装（公式）/ D1実装（コミュニティ）。compositeで統合 |
| `CatalogAssetReader` | asset bytes/metadataの読み取り | Static Assets binding（公式）/ R2・GitHub Releases download（コミュニティ） |
| `CatalogAssetStore` | assetの書き込み・削除（readerの上位） | R2実装。静的面はこのportを実装しない（Git+deployのみで変更） |
| `PackageRepository` | package/reportレコードの永続化 | D1実装（正本）。テスト用in-memory実装 |

- 静的配信面（ADR-0008）は引き続き読み取り専用。動的面は `/auth/v1` `/publisher/v1` `/webhooks/github` と `/catalog/v1` のD1投影を担うWorkerとして実装し、配信面の分離・同居は実装Issueで決める（契約上は同一originでよい）。
- assetの公開URL規約（`/assets/{contentId}/r{revision}/{fileName}`、immutable cache）はread契約として維持し、動的実装も同じURL形状で応答する。

## コストゲート（#11）改定

`docs/architecture/cost-gate.md` に反映済み。要点:

- 追加リソース: Cloudflare D1（メタデータ）・R2（archive bytes）・GitHub OAuth（費用なし）・webhook secret（Infisical管理のserver secret）。いずれも無料枠前提で、超過時はpublisher面を `503 service_unavailable` / `429 rate_limited` でfail-softし、`/catalog/v1` 読み取りとローカル機能は無影響とする。
- 公開bundle・クライアントにsecretを置かない方針は不変。

## 検討した選択肢

| 選択肢 | 判断 | 理由 |
| --- | --- | --- |
| 読み取り契約のv2新設 | 不採用 | 既存 `/catalog/v1` で要件を満たせる。optional `creatorId` 追加のみで済み、クライアント移行コストを避ける |
| 事前審査キュー（pending_review） | 不採用（将来候補） | R3初期は量が小さく、post-hocの通報+強制撤回で足りる。中間状態は公開判定を複雑にする |
| GitHub Releases を全archiveの正本に | 不採用 | 任意リポジトリのRelease assetは我々のquota・削除・利用規約の外側にあり、撤回・digest保証が弱い。同期sourceとしては採用（コピーを我々のAssetStoreへ保存） |
| 独自セッション基盤（JWT等） | 不採用 | opaque token + server-side保存が最小で、失効・監査が容易。JWTは鍵管理と失効設計が過剰 |

## 影響と運用

- 後続の並列実装Issueは、本ADR・`schema/`・`fixtures/`・`ports.ts`・共有型（`types.ts`）を正本として着手できる。推測を要する未確定事項は「実装・受入状況」に列挙する。
- admin roleの付与手順・OAuth app登録・D1/R2のresource作成・deploy経路は実装Issue側で確定する（本ADRはwire契約とport境界のみを固定する）。
- 撤回済みコンテンツの配布済みbytesは回収できない（ADR-0008と同じ限界）。利用者側の取り消し導線はクライアント実装Issueの範囲。

## 未確定事項（実装Issueへ引き継ぐ）

- 動的面のWorker分割（catalog Worker同居か別Workerか）とdeploy workflow。
- D1スキーマ・migration手順、R2 bucket構成、GitHub OAuth appのredirect URI確定。
- セッションstore実装（D1 or KV）、有効期限の運用値見直し。
- packageId採番規則、1クリエイターあたりの公開数quotaの具体値。
- GitHub Release同期で扱うasset選択規則（複数asset時）とtag↔version対応の厳密化。
- Web/CEPクライアント側の投稿UI・認証導線（#265/#266配下の別Issue）。
