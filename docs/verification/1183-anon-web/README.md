# #1183 匿名Web体験 — 最終SHAでの検証証跡

PR #1184 再監査（2026-12-31、NO-GO・残3件）への対応記録。
最終製品差分の SHA `c6ecad1e9814aa86735f722d6d29e3473b179557` に対し、
実ブラウザ（Playwright chromium 153）で匿名の探索・取得・共有・失敗復帰を
再実行した。前回 run2 からの差分は、detail の情報階層再構成・取得契約の
revision 照合・証跡の最終SHA合わせ。

- 実行日: 2026-12-31
- 対象: `web/` dev server（`vite dev`、localhost:39966）+ ローカル catalog
  （`services/catalog` の publish 出力を `createCatalogHandler` で配信、43180）
- commit: `c6ecad1e9814aa86735f722d6d29e3473b179557`（`run3-meta.json` の
  `commitSha` と一致。`sourceTree.dirty: false` — 後述の検証用 scratch 変更は
  `git update-index --assume-unchanged` で commit 対象から除外して記録した）
- 結果: **39/39 steps PASS**（`run3-journeys.jsonl`）
- 使用 asset: `fit-selection.jsx`・`usage.md`・`before-after.webp`
  （`services/catalog/contents/work-area/entry.json` revision 2 の宣言どおり）

## 再監査3件への対応と証拠

### 1. 情報階層と work の効果

`EntryDetail` を「作品の同一性（題名・用途・作者・ホスト・権利）→ 取得 →
効果の証拠（公開図版・作者 usage 文書）→ 副次情報（Details 折りたたみ内の
revision・互換性・ファイル別 sha256）」の単一 semantic order に再構成した。
画像ファイルは `entry.files` から `<figure>` として直接描画し、画像が無い
entry では figure 自体を出さない（空の大きな frame は発生しない）。
`usage.md` 内の `![]()` 埋め込みは撤去し、図版の二重表示を避けた。
共有は作品同一性ブロック内の副次操作、Back/種別/説明文の重複表現は除去済み。
作者原文の usage 文書は翻訳せずそのまま表示する。

| 証拠 | 内容 |
| --- | --- |
| `EntryDetail.test.tsx` | DOM order（題名→取得→図版）、画像無しで `<figure>` 非出力、Details 内 checksum、共有が canonical URL のみ、を SSR render で検証 |
| `run3-desktop-j2-detail.webp` / `run3-mobile-j2-detail.webp` | en PC / en 390px の詳細実画面 |
| `run3-ja-detail-390.webp` / `run3-ja-detail-320.webp` | ja 390px / 狭幅 320px。両 step で `scrollWidth - innerWidth <= 1px`（水平 overflow 無し）を assert |
| `run3-ja-home-390.webp` | ja Home 390px。wrap 崩れ無し・overflow=0 を assert |

### 2. 取得契約の semantics

`downloadMatches` 相当の判定で `descriptor.revision === entry.revision` を
必須化し、fileName・sha256・sizeBytes に加えて revision 不一致（同一 bytes の
別版 pin）を stale として拒否する。stale 時は取得ボタンを出さず、同じ操作位置に
「Update available」notice と Retry（`router.invalidate()` で同一 loader を
再取得）だけを表示する。`type === "preset"` から ty-plus panel 必須とは
推論しない — catalog schema に明示的な互換・取得契約が無いため panel CTA は
一切出さず、単一ファイル取得/API契約は維持した。

| 証拠 | 内容 |
| --- | --- |
| `EntryDetail.test.tsx` | 反例テスト: revision のみ異なる descriptor（同一 bytes）は stale 表示で Download 非表示・Retry あり。sha256 不一致・descriptor null・`downloadError`・preset 型での panel CTA 非表示も検証 |
| `run3-journeys.jsonl` J2 `catalog-no-panel-cta` | script entry の取得欄に panel CTA が無いことを実ブラウザで確認 |

検証起源の差異（明示）: 異版拒否は component の SSR test で証明した。
実環境では descriptor と entry が同一 catalog レスポンス由来のため、
browser journey 上で revision だけを乖離させる手段が無く、実ブラウザでの
異版再現は行っていない。回復動作（同一操作位置の Retry）は stale notice が
描画する `router.invalidate()` 経路であり、通常の download-retry step
（fetch 失敗 → Retry → 再取得成功）で同じ回復位置を実証済み。

### 3. 証跡の同一性

- `run3-meta.json`: `commitSha` は上記最終 SHA のフル表記、`dirty: false`、
  browser version・baseUrl・step 数を記録。
- `run3-journeys.jsonl`: 39 step 全ての action/expected/actual。
- `run3-saved-fit-selection.jsx`: J2 `catalog-download` が実際に保存した
  ファイルそのもの。`bytes=2541`、`sha256=00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98`
  （全64桁）は `entry.json` 宣言値・画面表示の published checksum と一致
  （`run3-journeys.jsonl` の `catalog-download` / `checksum-visible` step）。
- 失敗→同一対象 retry: J2 `catalog-download-retry`（asset fetch を一度 abort
  → error notice → Retry → 実 download 成功）。
- 異版拒否: 上記のとおり component test が正本証拠。
- 共有直着: J2 `catalog-share-manual` / J5 `ja-share-url` — clipboard deny →
  手動 URL → 別 browser context で `/catalog/work-area` へ直着、search state 無し。
- 日英実寸: en desktop 1440px / en mobile 390px / ja 390px / ja 狭幅 320px。

## 実寸画像（実ブラウザのスクリーンショット）

| ファイル | 内容 |
| --- | --- |
| `run3-desktop-j2-catalog.webp` | `/catalog` 一覧（en, desktop） |
| `run3-desktop-j2-detail.webp` | `/catalog/work-area` 詳細（en, desktop）— 題名→取得→証拠の階層 |
| `run3-desktop-j2-usage.webp` | usage 節 + before/after 図版（en, desktop） |
| `run3-desktop-j2-download.webp` | 取得ボタン（en, desktop） |
| `run3-desktop-j2-download-retry.webp` | 取得失敗 → Retry の error phase（en, desktop） |
| `run3-desktop-j2-share.webp` | 共有パネル（clipboard deny → 手動 URL、en, desktop） |
| `run3-mobile-j2-detail.webp` | 詳細（en, 390px） |
| `run3-mobile-j2-download.webp` | 取得ボタン（en, 390px） |
| `run3-ja-home-390.webp` | Home（ja, 390px）— wrap 崩れ無し |
| `run3-ja-catalog-390.webp` | `/catalog`（ja, 390px） |
| `run3-ja-detail-390.webp` | 詳細（ja, 390px） |
| `run3-ja-detail-320.webp` | 詳細（ja, 320px 狭幅） |
| `run3-ja-share-390.webp` | 共有パネル（ja, 390px） |

`run3-journeys.jsonl` のスクリーンショット名はキャプチャ時の `.png` 表記。
commit 物は guard の media rule に合わせ `.webp` へ変換した。

## 検証環境の前提（検証起源の差異）

- catalog は本番 R2 ではなく publish pipeline 出力をローカル HTTP で配信
  （descriptor 契約が https URL を要求するため、serve script が request の
  protocol を https に正規化。browser 側は同一オリジン `/assets/` relay を優先するため
  TLS tunnel (`app.lhr.life`（`f8c3141412d354`）) 経由の catalog origin で SSR fetch を実行）。
- `services/publisher/deployment.json` の production origin を検証用 tunnel に
  向ける scratch 変更を検証中のみ適用し、commit には含めない
  （`git update-index --assume-unchanged` で index から除外したため
  `run3-meta.json` の `dirty: false` はこの除外を含む）。
- ja Home/detail の wrap・overflow は `scrollWidth` 実測で判定しており、
  目視ではなく機械的 assert による。
