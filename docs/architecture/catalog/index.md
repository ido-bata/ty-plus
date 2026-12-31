# Online Catalog 契約

R1で提供する公開カタログの設計正本。公開APIの形状・公開判定・権限をここに集約し、実装（#982）とクライアント接続（#983）はこの契約に従う。

## 構成

```text
catalog/
├─ index.md              — 本文書: 公開判定規則と責任境界
├─ api-contract.md       — API surface・エラー契約・ページング
├─ schema/               — machine-readable schema（JSON Schema）
└─ fixtures/             — 契約fixture（有効例 / 無効例）
```

## 責任境界

| 層 | 責任 | 非責任 |
| --- | --- | --- |
| 公開manifest + assets（Git） | コンテンツの発行・更新・撤回の正本。revision・ライセンス・sha256を確定する | 配信・認証・検索実行 |
| Workers配信面 | manifest / assetの静的提供。`/catalog/v1/…` の応答 | 状態変更・secret保持・課金判断 |
| クライアント（CEP / Web / 外部） | manifest取得・検索・詳細表示・ダウンロード実行 | 公開判定の再実装（API応答を正とする） |

ローカルコア（workspace・プリセット実行）は本契約に依存しない。ネットワーク不通でもローカル機能は完結する（`offline-core.md`）。

## 公開状態

コンテンツの公開状態は、manifestに載っているかどうかで表現する。中間状態は持たない。

| 状態 | 意味 | manifest上の表現 | API から見えるか |
| --- | --- | --- | --- |
| draft | 作成中。公開準備が未完了 | エントリなし | 見えない |
| published | 公開中 | manifestに存在 | 検索・詳細・配布とも可能 |
| revoked | 取り消し済み | manifestから削除 | 見えない（404） |

- 未来公開（`publishedFrom`が未来）のエントリは、時刻が到達するまでmanifestに載せない。API側に時刻依存の可否判定を持たせない。
- 欠損ファイル（sha256/sizeが検証できないasset）は公開しない。manifest生成時に検証し、検証を通らなかったエントリは配信面へ出さない。
- 公開可否の判定はmanifest生成時に完了するため、検索・詳細・配布で規則がずれる余地がない。

## 拡張（コミュニティ公開・ADR-0009）

R3のクリエイター投稿に伴い、[ADR-0009](../../adr/ADR-0009.md) で動的化・認証・投稿・モデレーションの契約を固定した。`/catalog/v1` の読み取り契約は後方互換を維持し、`catalog-entry` への optional `creatorId` 追加のみを行う。パッケージ宣言（`ty-plus.manifest.json`）、`/auth/v1`、`/publisher/v1`・`/webhooks/github` のwire契約は `schema/` のJSON Schemaと `fixtures/` が正本であり、storage portは `services/catalog/src/ports.ts` を参照する。

#1023 で公開読み取り面は **publisher Worker の統合 `/catalog/v1`**（公式 Git管理エントリ + コミュニティ D1 published投影のマージ）に一本化した。Web・公開API・CEPは同一の公開集合・判定・download契約を共有する。静的 `services/catalog` Worker は公式planeの正本として存続し、旧static-originクライアントの後方互換を担う。統合規則・binding・deployは [deploy.md](deploy.md) のPublisher Worker節を参照。

## エントリ契約

1コンテンツ（preset / script / plugin / footage）につき1エントリ。フィールドの完全定義は `schema/catalog-entry.schema.json`。主要フィールド:

- `contentId` — 公開単位の安定識別子（slug）。
- `revision` — 公開ごとに増加する整数。同一revisionの内容は不変。
- `type` — `preset` / `script` / `plugin` / `footage`。
- `title` / `description` / `tags` / `category` — 表示用メタデータ。
- `platforms` — 対応ホストの配列（例: `"after-effects"`）。旧APIの単一 `platform` と置き換わる。
- `compatibility` — 任意。`minAppVersion` / `maxAppVersion`。
- `author` / `license` — 作者表示とライセンス（SPDX識別子または個別条項URL）。必須。
- `files` — `name` / `size` / `sha256`（64hex、小文字）。配布単位。外部正規リスティング（Issue #1188）では空配列となり、代わりに optional `listing` を持つ。
- `listing` — 任意。外部正規リスティングの公開投影（`relation`・`canonicalUrl`・`targets` 等）。ty-plus は配布物をホストせず正規URLへ誘導するのみ。詳細は `api-contract.md` と ADR-0009 §4 追補。
- `publishedAt` — ISO 8601。

## エラーとページング

エラー応答・ページング規約は `api-contract.md` を参照する。クライアントはHTTP statusと `error.code` のみに依存し、メッセージ文言に依存しない。
