# 既存clientとの差分台帳

現行コード（`rust/crates/online` / `src/management/online`）から catalog v1 契約へ移行する際の差分一覧。実装ticket（#982 / #983）は、この表の項目を解消する形で進める。

| 項目 | 現行 | catalog v1 | 移行方針 |
| --- | --- | --- | --- |
| 検索応答 | `{ items }`（ページング契約なし） | `items` + `total` / `limit` / `offset` | mapperでラップ。`total`未使用のclientは互換動作 |
| `platform` | 単一値 `Option<String>` | `platforms` 配列 | clientは配列先頭への依存をやめ、配列として解釈する |
| ダウンロードdescriptor | `{ url, sha256, expires_in }` | `{ url, sha256, sizeBytes, fileName, revision, expiresAt? }` | descriptor構造をv1に統一。`expires_in`秒指定は廃止 |
| ダウンロード検証 | Rust内でhash/length確認 | 同一 + `sizeBytes`を明示契約に | 検証規則は変わらない。descriptor契約のみ更新 |
| `notion_page_url` | 検索itemに存在 | 廃止 | catalog契約からNotion依存を除去。メタデータはエントリフィールドのみ |
| 設定 | `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` | catalog service base URL 1つ | `SupabaseConfig`を撤去し、基底URLのみの設定へ |
| provider識別 | `"supabase"` literal | catalog契約としての識別子 | gateway型からprovider literalを除去 |
| fixture | gateway単位の空応答 | 契約fixture（`fixtures/v1`） | テスト環境に限定し、production設定では読み込まない |
| エラー | crate固有のenum | HTTP status + `error.code` | Rust側はstatus/codeをdomain errorへ写像 |
| 公開判定 | client側に規則なし | manifest配信面で確定 | clientは判定を再実装しない |

- `SyncStatus` / `getPublicLink` 等の既存surfaceは本契約の対象外。後続ticketで整理する。
- 旧API（Notion同期・`platform`単一値・sha256省略）との後方互換は提供しない。
