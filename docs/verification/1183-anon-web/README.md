# #1183 匿名Web体験 — 監査指摘への検証証跡

PR #1184 の監査（`.tmp/audit-1184.md`、NO-GO）指摘4「Proofが報告と一致しない」への対応記録。
実ブラウザ（Playwright chromium 153）で匿名の探索・取得・共有・失敗復帰を実行し、
保存物の sha256 照合と日英の実寸画像を同一実装で提示する。

- 実行日: 2026-12-31
- 対象: `web/` dev server（`vite dev`、localhost:39966）+ ローカル catalog
  （`services/catalog` の publish 出力 `catalog-dist` を `createCatalogHandler` で配信、43180）
- commit: 本ディレクトリを含む commit の HEAD（`run2-meta.json` の `commitSha` は
  検証時点の起点 `56fa17bd`、作業ツリーは dirty — 差分は本 PR の未 commit 変更全体）
- 結果: **37/37 steps PASS**（`run2-journeys.jsonl`）

## 受入項目ごとの証拠

| 監査要求 | 証拠 |
| --- | --- |
| 実際に保存されたファイルの hash | J2 `catalog-download`: ボタン押下 → fetch → sha256/size 検証 → blob 保存まで実行し、保存ファイル `fit-selection.jsx` の sha256 が `00bc0603c9d473cb…`（entry.json 宣言値と一致）であることを照合。`run2-saved-fit-selection.jsx` が保存物そのもの |
| 失敗復帰 | J2 `catalog-download-retry`: asset fetch を一度失敗させ error phase → 単一 Retry → 再取得成功を確認（`run2-desktop-j2-download-retry.webp`） |
| copy 拒否 | J2 `catalog-share-manual`: clipboard を deny した状態で Copy link → 手動 URL が開示され、別コンテキスト（別セッション相当）で `/catalog/work-area` へ直着することを確認 |
| 0件 | J2 `catalog-empty`: 不一致 query で empty state 表示 |
| 絞り込み submit | J2 `catalog-filter-submit`: tag 欄に `timeline` を入力して submit → `tag=timeline` でカード表示（非列挙値も facetOptions 経由で保持） |
| 日本語 390px | J5 `ja-catalog` / `ja-detail` / `ja-share-url`: ja-JP locale・390×844 で catalog/detail/share が日本語 UI で描画されることを確認 |
| usage 文書の実表示 | J2 `catalog-usage-doc`: usage 節の見出しと before/after 画像（`usage.md` 内 `![]()` を relay 経由で描画、`naturalWidth` ポーリングで load 完了を確認） |
| preset 以外に panel CTA を出さない | J2 `catalog-no-panel-cta`: script entry の取得欄に ty-plus panel CTA が無いことを確認 |

## 実寸画像（実ブラウザのスクリーンショット）

英語（desktop 1440px / mobile 390px）と日本語（390px）の実画面。

| ファイル | 内容 |
| --- | --- |
| `run2-desktop-j2-catalog.webp` | `/catalog` 一覧（en, desktop） |
| `run2-desktop-j2-detail.webp` | `/catalog/work-area` 詳細（en, desktop） |
| `run2-desktop-j2-usage.webp` | usage 節 + before/after 図（en, desktop） |
| `run2-desktop-j2-download-retry.webp` | 取得失敗 → Retry の error phase（en, desktop） |
| `run2-desktop-j2-share.webp` | 共有パネル（clipboard deny → 手動 URL、en, desktop） |
| `run2-mobile-j2-detail.webp` | 詳細（en, 390px） |
| `run2-mobile-j2-download.webp` | 取得ボタン（en, 390px） |
| `run2-ja-catalog-390.webp` | `/catalog`（ja, 390px） |
| `run2-ja-detail-390.webp` | 詳細 usage 節（ja, 390px） |
| `run2-ja-share-390.webp` | 共有パネル（ja, 390px） |

`run2-journeys.jsonl`（スクリーンショット名はキャプチャ時の `.png` 表記。commit 物は guard の media rule に合わせ `.webp` へ変換）は全 step の action/expected/actual、`run2-meta.json` は
実行環境（baseUrl・commit・browser version）を記録した機械可読ログ。

## 検証環境の前提

- catalog は本番 R2 ではなく publish pipeline 出力をローカル HTTP で配信
  （descriptor 契約が https URL を要求するため、serve script が request の
  protocol を https に正規化。browser 側は同一オリジン `/assets/` relay を優先するため
  TLS tunnel (`app.lhr.life`) 経由の catalog origin で SSR fetch を実行）。
- `services/publisher/deployment.json` の origin をローカル catalog に向ける
  一時変更を検証中のみ適用し、commit には含めない。
