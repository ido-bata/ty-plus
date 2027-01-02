# Catalog API contract（v1）

公開カタログAPIのwire契約。schema（`schema/`）とfixture（`fixtures/`）が機械可読な正本であり、本文書は規約と判定表を定義する。

## バージョン管理

- ベースパスは `/catalog/v1`。破壊的変更は v2 を新設し、移行期間中は旧versionを並行提供する。
- v1内での追加（optionalフィールド・新しいquery parameter）は破壊的変更としない。クライアントは未知のフィールド・parameterを無視してよい。
- `GET /health` はversionを持たない死活確認用path。Rust側の既存connectivity probe（`{api_base}/health`）と整合する。

## エンドポイント

| Method | Path | 応答 |
| --- | --- | --- |
| GET | `/health` | `200` `{"ok":true}` |
| GET | `/catalog/v1/contents` | 検索結果（ページング付き一覧） |
| GET | `/catalog/v1/contents/{contentId}` | エントリ詳細 |
| GET | `/catalog/v1/contents/{contentId}/download` | 配布descriptor |
| GET | `/assets/{contentId}/r{revision}/{fileName}` | 配布ファイル本体 |

- `download` が返す `url` はasset本体のURLである。クライアントはdescriptorの `sha256` / `sizeBytes` で検証する。URLの構造に依存しない。
- asset本体はimmutable revision単位のURLを持ち、`Cache-Control: public, max-age=31536000, immutable` で長期キャッシュしてよい。ただし応答可能なのはmanifestの **現在revision** のみであり、旧revision・未来revisionのURLは同じ `404 content_not_found` となる。応答bytesはmanifestが宣言する `sha256` と照合し、一致しなければfail-closedで `500 internal_error` とする。撤回済みrevisionは配信面から削除されるため404となる。エラー応答（400/404/405/429/5xx）は `Cache-Control: no-store` を返す。

## 提供面

同一のwire契約は2つのoriginで提供される。**正本の公開集合はpublisher Workerの統合 `/catalog/v1`**（公式 + コミュニティ、Issue #1023）であり、Web・公開API・CEPはこれを参照する。静的catalog Workerの `/catalog/v1` は公式planeのみを返す後方互換面として存続する。いずれの面でも filter・sort・pagination・total・asset URL・sha256検証の契約は同一であり、draft/revoked/未知の `contentId` は区別せず `404`、backend障害は `503 service_unavailable` で明示する。

統合面のreadは、公式planeの公開投影を **毎回全件走査** してコミュニティ投影とマージする（上限: 100ページ×100件=10,000件）。走査がこの上限内に完了しない場合、pagination形状・`total` が不正または途中で変化した場合、entryが不正・contentIdが重複した場合、公式planeへの到達不能・非2xx・契約envelopeでない404の場合は、部分結果を返さず `503 service_unavailable` でfail-closedする。publish の `contentId` 予約確認も同じ判定に従い、予約の有無を確認できない場合は publish を 503 で拒否する（「予約なし」として進めない）。

## 公開判定

検索・詳細・配布は同一の判定に従う。manifestに存在するエントリのみが全endpointで応答し、manifestに存在しない `contentId` は未知・draft・撤回を区別せず `404` を返す。存在の推測を防ぐため、公開APIは状態の差を漏らさない。

例えば `search-response.published.json` fixture にある `vintage-film-look` は、manifestに載っている間だけ検索・詳細・配布のどのendpointでも同じ応答契約で取得できる。manifestから削除された後は、同じ `contentId` への3endpointはすべて `404 content_not_found` になる。

## query parameter（`GET /catalog/v1/contents`）

| Parameter | 型 | 既定 | 制約 |
| --- | --- | --- | --- |
| `q` | string | なし | `title` / `description` / `tags` の大文字小文字を区別しない部分一致 |
| `category` | string | なし | エントリの `category` と完全一致 |
| `tag` | string | なし | エントリの `tags` のいずれかと完全一致 |
| `platform` | string | なし | エントリの `platforms` のいずれかと完全一致 |
| `limit` | integer | 50 | 1〜100。範囲外は `400 invalid_parameter` |
| `offset` | integer | 0 | 0以上。範囲外は `400 invalid_parameter` |
| `include` | string | なし | カンマ区切りtoken。`external-listings` を含むと外部正規リスティングentry（`files: []` + `listing`）を検索・詳細の対象に含める。省略時はそれらを除外し、詳細は未知contentと区別しない404を返す。詳細endpoint（`GET /catalog/v1/contents/{contentId}`）も同じtokenを受理する |

- 定義外のquery parameterは無視する（v1内の前方互換のため）。
- 順序は `publishedAt` の降順。同値は `contentId` の昇順で固定する。
- `total` は返却されるitemsの件数と一致する。外部リスティングを除外した応答では、除外分を `total` にも含めない。
- 応答は `{ "items": CatalogEntry[], "total": number, "limit": number, "offset": number }`。

## archive ライフサイクル（publisher面、Issue #1030 / #1036）

publisher Worker が管理する archive object の所有と回収条件。wire契約としては `POST /publisher/v1/packages/{id}/publish` と `POST /publisher/v1/packages/{id}/revoke`（およびadmin強制revoke、`/source/github` 同期）の応答に `archiveCleanup: "complete" | "incomplete"` が追加される。`"incomplete"` は物理削除が一部失敗したことを示し、再実行（同じ操作のretry）で回収を再試行できる。PackageRecord 自体のフィールドは変わらない。

| 状態 | object key | 所有者 | 回収条件 |
| --- | --- | --- | --- |
| staging | `staging/packages/{packageId}/archive.zip` | ingest（`PUT .../archive`、GitHub release同期） | publish commit 成功時、revoke 時、公開中bytesと同一の再ingest時に削除。packageId ごとに1つで上書き |
| active | `assets/{contentId}/r{revision}/{fileName}` | commit 済み published row の `assetKey` | 次revisionのcommit後に best-effort 削除（superseded）。revoke時は全revision分を sweep |
| superseded / orphan | 同上の旧revision key、または commit 未確定の新revision key | どのrowからも参照されない残骸 | publish commit後の best-effort削除失敗・D1 commit失敗・revoke sweep で回収。revisionはcontentIdごとの単調sequenceで採番され、失敗したpublishも番号を消費するため一意だが連続とは限らない |

- 公開判定の撤回と物理削除は分離される。`revoked` へのstatus遷移（D1 commit）が公開アクセスを即時遮断し、object削除はその後の best-effort である。削除失敗は `archiveCleanup: "incomplete"` と `console.warn`（object key入り）で報告し、正常完了とは報告しない。
- B2 は `ListObjectVersions` の `prefix` に回収対象 key を指定する。完全一致する key のデータ版と削除マーカーを `versionId` 付きで削除する。公開 URL や B2 の `HEAD` が 404 でも、データ版が残っている場合がある。
- 再revokeはstatus遷移をskipして物理削除だけを再試行する（冪等）。これが削除失敗時のretry経路であり、無制限retryや専用sweep基盤は持たない。
- 公開済みコンテンツの複製（利用者が取得済みのbytes、browser cache）は回収対象外。
- publish の順序不変条件: 全前提条件（staged bytesの再検査・contentId一意性・公式予約・SemVer単調性）を検証してから新objectをputし、D1 rowを `state_version` を条件とするUPDATEでcommitする。commitまでは旧revisionが公開投影であり続け、失敗時は旧版を保持して未確定revisionを公開しない。

### 並行性の不変条件（Issue #1036）

publish / revoke / ingest が重なっても archive object の所有境界と公開判定が壊れないことを、アプリ側の事前確認ではなくD1の制約と条件付きUPDATEで保証する。wire応答は変わらず、競合の敗者は `409 conflict` を受け取る。

- `packages.state_version` は全ての状態書き込みで増分する楽観ロックカウンタ。publish・revoke・ingestのcommitは読み取り時のversionを条件とするUPDATEであり、間に別の書き込みが入った場合は0件更新となり `409 conflict` で失敗する。stale snapshotによる上書き（in-flight publishがrevokeを上書きする等）は起きない。
- `idx_packages_published_content` は `status='published'` のcontentIdに対する部分UNIQUE index。同一contentIdへの並行publishは高々1つだけcommitでき、敗者は制約違反で `409 conflict` となり、自分のoperationが確保したobjectだけを回収する。
- `content_sequences` はcontentIdごとの単調revision counter。`allocateRevision` は `INSERT ... ON CONFLICT DO UPDATE` でatomicに採番するため、並行publishは必ず異なるrevision keyを受け取り、互いの `assets/<contentId>/r{n}/` objectをput/deleteし合うことがない。
- `package_assets` はpackageが確保したpublished-asset object key（commit済みrevisionとin-flightのpending key）の所有registry。revoke sweepはこのregistryに登録されたkeyと、当該packageIdの決定的なstaging keyのみを削除対象とし、他packageのin-flight publish objectを決して回収しない。publish側はcommit失敗時に自分のclaimを解放する。

## 外部正規リスティング（Issue #1188）

外部正規リスティングは、ty-plus がファイルをホストせず、正規の HTTPS 配布 URL へ誘導するだけの公開エントリ。wire契約の詳細は ADR-0009 §4 追補と `schema/` の `defs/listing/`（create/update/versionUpdate/lookupResponse）/ `dispute-*` / `consent-record` が正本。

- catalog entry は optional `listing` を持ち、その場合 `files` は空配列。`files` と `listing` の同時存在・両方欠落は契約違反としてクライアントはentry全体を拒否してよい。
- 読み取り面は後方互換のため **opt-in** とする。`include=external-listings` を指定しない `/catalog/v1/contents`（検索）ではリスティングentryはitemsにも `total` にも含めず、`/contents/{contentId}`（詳細）は未知contentと区別しない `404 content_not_found` を返す。これにより `files` 非空を前提にする既存クライアント（Rust/CEPのcatalog client等）は従来どおりarchive entryだけを扱う。opt-inした詳細は `listing` を含むentryを返すが、`/download`・`/assets/*` は引き続き `404 content_not_found`（リスティングはbytesを持たない）。
- `listing` エントリでも `/download`・`/assets/*` は archive entry と同じく `404 content_not_found`。公開判定（draft/revoked/held/未知は区別しない404）は変更しない。`held`（admin保留）は公開投影から除外される一時状態であり、status は `published` のまま。
- 公開 `listing` は `relation`（`author|third-party` の申告値）・`presenter*`・`canonicalUrl`・`purpose`・`supportedVersions`・`targets[]`・`licenseScope` のみを含み、内部 subject・license全文・申立情報は含まない。
- 異議申立て（`POST /publisher/v1/disputes`、receipt照会 `GET /publisher/v1/disputes/{receiptNumber}`）は認証不要のpublisher面endpointであり、本 `/catalog/v1` 読み取り契約には含まれない。intakeはクライアントIPごとに直近24時間で既定5件まで（`cf-connecting-ip` → `x-forwarded-for` 先頭の順で判定、`PublisherConfig.disputeIntakeDailyLimitPerIp` で変更可）。上限超過は `429 rate_limited`。永続化するのは鍵付きhash（`ip_hash`列）のみで、生IPは保存しない。receipt応答は従来どおり最小形で、hashを含まない。

### 作品versionと掲載revision（Issue #1208）

外部リスティングの作品version（原典のSemVer）とcatalog revision（掲載の改訂marker）は別の系列。publisher面の操作契約は ADR-0009 §4 追補が正本で、要点は次のとおり。

- `PUT /publisher/v1/packages/{packageId}/listing` は訂正経路。`version` は記録値と一致する場合のみ許容し、異なる値は `409 conflict`。`expectedRevision` が公開revisionと一致しない場合も `409 conflict`。同一内容の再送は revision・同意記録を増やさない no-op の `200` で、実変更時のみ revision を採番して同意記録を追記する。
- `PUT /publisher/v1/packages/{packageId}/version` が唯一の作品version変更経路。SemVer増加は通常update、後退・`null`（不明化）は `correction.reason` 必須の訂正。同意記録の `versionChange`（from/to/kind/reason）で通常の版後退と区別する。
- `version` 省略のリスティング作成は原典version不明を意味し、wireの `PackageRecord.version`・同意記録の `workVersion`・catalog投影のいずれにもplaceholderを出さない。

## 作者SNSリンク（Issue #1190）

catalog entry の optional `authorProfile`（1件）と `announcements`（配列）は、作者が登録したSNSリンクの公開射影。`provider`（`x | bluesky | github`）と正規化 https URL のみを含み、account・内部IDは含まない。`third-party` リスティングのentryには現れない。

- 管理はpublisher面の `PUT/GET /publisher/v1/packages/{packageId}/links`（package所有者またはadmin）と `PUT/GET /publisher/v1/contents/{contentId}/links`（公式作品、adminのみ）。いずれも `{links: [...]}` の全体置換で、`{links: []}` が作者の削除経路。応答は `workLinksResponse.schema.json` の保存レコード一覧。
- wire検証の正本は `services/catalog/src/contract/work-links.ts`。provider+kind ごとのURL allowlist、announcement↔profile のaccount一致、SemVer `version` tag、件数上限をserver側で強制する。JSON Schema（`defs/sns/workLinks*.schema.json`）はenvelopeのみを規定する。
- version付きannouncementは公開中の作品versionと一致する場合のみ投影し、公式作品（SemVerなし）ではversionなしannouncementのみ投影する。

## エラー契約

エラー応答は `{ "error": { "code": string, "message": string } }`。クライアントはstatusと `code` のみに依存する。

| 条件 | HTTP | code | クライアントの期待動作 |
| --- | --- | --- | --- |
| parameter検証失敗 | 400 | `invalid_parameter` | 入力を修正する（自動retryしない） |
| 未知 / 非公開 / 撤回の `contentId`、欠損asset | 404 | `content_not_found` | 一覧へ戻る。区別しない |
| GET以外のmethod | 405 | `method_not_allowed` | 発生しないはず。開発時のみ |
| 濫用制限発動 | 429 | `rate_limited` | 待機後retry。静的配信では原則発生しない |
| 内部エラー | 500 | `internal_error` | fail-soft表示 |
| 保守・障害 | 503 | `service_unavailable` | offline動作へ退避 |

- 通信失敗・timeoutはHTTP statusを持たないため、クライアントは `network_unavailable` として扱う（既存Rust契約と同様）。
- 5xx・`rate_limited` でもローカル機能には影響しない。

## fixture

`fixtures/v1/` 配下のJSONが契約の実行可能な検証対象である。有効例（正常検索応答・詳細・descriptor・エラー応答）はschemaに適合し、無効例は検証に失敗することをテストで固定する（`src/management/online/catalog/contract-fixtures.test.ts`）。

- fixtureはテスト用データであり、実データとしては配信しない。
- 無効例は `invalid-*` 接頭辞で置き、schema検証が拒否することを期待する。
- ADR-0009で追加された `/auth/v1`・`/publisher/v1`・パッケージ宣言のfixtureは `fixtures/auth-v1/`・`fixtures/publisher-v1/`・`fixtures/package/` に置く（契約詳細は ADR-0009 を参照）。

## 未確定事項

- Worker名・preview URLの確定（#984）。
- `rate_limited` の実適用（静的配信では実装しない。動的backend移行時の予約）。
- 有料化・本番公開の承認（本契約の範囲外）。
