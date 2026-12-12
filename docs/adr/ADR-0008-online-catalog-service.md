# ADR-0008: Online Catalog のサービス契約と配信基盤

- Status: Accepted
- Date: 2026-12-12
- Epic: #264（R1 Online Catalog）
- 関連: #981（本ADRの適用対象）、#11（コストゲート）、ADR-0004、ADR-0007

## 状況

R1のオンラインカタログとして、運営者が権利確認したコンテンツの一覧・検索・詳細・配布・取り消しを提供する。既存ローカルコアは変更せず、CEP/Rust・Web・将来の外部クライアントから同一の公開API契約で利用できるようにする。

現状の前提は次の通り。

- 旧Supabase実装（Edge Function / `createSupabaseGateway`）は本repoに移植されておらず、復活は前提にしない。Rust online crateとTS gatewayは残るが、`SUPABASE_URL` を要求する旧契約のままである。
- 公式Web（ADR-0007）は Cloudflare Workers + Static Assets で運用されており、配信基盤の実績がある。
- コストゲート（#11）により、定期課金のない無料運用とsecret排除が必須である。
- AE実機確認を通常ticketの完了条件にできないため、契約検証はローカル実行可能であること。

## 決定

公開カタログは **Git管理の公開manifest + assets を、Cloudflare Workers 上の独立した静的配信面で提供する**。動的バックエンド（DB・object storage）は R1 では導入しない。

- コンテンツの発行・更新・撤回は、Git上のmanifest（`catalog-manifest.json`）とassetファイルのcommit + deployとして行う。実行時の管理APIは持たない。
- 公開APIは versioned な契約（`/catalog/v1/…`）として固定し、応答形状・エラー・ページングを machine-readable な schema で管理する。
- 公開判定（検索・詳細・配布で同一規則）は、manifest生成時に確定させる。draft・未来公開・欠損ファイルのエントリはmanifestへ載せず、撤回済みエントリはmanifestから削除する。
- 配信は静的応答のみで構成し、書き込み系API・認証session・secretをWorkers側に置かない。

### 採用理由

- 無料枠（Workers Free + Static Assets）で運用でき、転送量従課の課金リスクが小さい。秘密値・管理クレデンシャルをランタイムに置かない。
- 発行経路がGitのcommit履歴として残り、誰が・いつ・何を公開したかを権利監査付きで追跡できる。
- 動的バックエンドを排除することで、R1で解決すべき未確定事項（権利・課金・本番承認）を縮小できる。
- 旧APIの問題（`platform` 単一値、sha256欠落、Notion同期依存）を契約レベルで解消し、client側は versioned 契約にのみ依存する。

### 検討した選択肢

| 選択肢 | 判断 | 理由 |
| --- | --- | --- |
| Git管理manifest + Workers静的配信 | **採用** | 無料枠内・secret不要・発行履歴がGitに残る。R1の負荷（読み取り専用・低頻度更新）に十分 |
| Workers + DB/object storage（動的API） | 不採用（将来候補） | 検索条件の柔軟性・大規模化に有利だが、R1の要件に対して運用とsecret管理が過剰。将来の移行はcontract維持のまま可能 |
| 旧Supabase構成の再利用 | 不採用 | 旧repo依存・権利確認未了・`SUPABASE_URL` 要求が R1 のsecret方針と不整合 |
| GitHub Releases / Pages で配信 | 不採用 | 更新feed用途（ADR-0004）と役割が重複し、catalog一覧・詳細のmachine-readable契約・レート制御をgitコミット運用で表現しにくい |

## 影響と運用

- **発行フロー**: manifest + assets の変更をPRでreviewし、merge後にdeployする。preview環境（`ty-plus-catalog-preview`相当の独立Worker）で確認後、productionへ反映する。deploy自動化の詳細は実装ticket（#982/#984）で確定する。
- **撤回**: manifestからエントリを削除するcommit + deployで行う。撤回済みassetのURLは404となる。配信済みキャッシュの寿命はasset URLをimmutable revision単位とすることで、新revisionの配信に影響を与えない。
- **未解決事項**: 正式公開・課金開始の承認、独自ドメイン（`ty-plus.app`）の使用可否、preview URLの対外公開範囲。これらは本ADRの対象外であり、公開前に解決する。

## 後続ticketとの関係

- R1の実装（#982 #983 #984）は現行development trainである `release-0-14-0` へlanding済み（#985〜#988）。landing時点で0.14.0のrelease候補はfreezeされていない（release PR未作成・未publish）。0.14.0のrelease candidateへR1を含めるかは、freeze時にrelease gateの判定として本人が行う。本ADRの決定自体は `release-*` から `main` への統合を含まない。
- #982: 本契約に基づく公開API実装とfixture。manifest生成・検証scriptを含む。
- #983: Rust online transport / CEP gateway の接続。`SUPABASE_URL` 要求と旧`platform`契約の置き換えを含む。
- #984: preview環境の実運用・本番readiness。無料枠・停止条件の実環境確認を含む。
