# 公開サイト全ページの UI/UX 見直し（#1161）

公開サイト 12 ルートを desktop 1440×900 / tablet 834×1112 / mobile 390×844 の同一条件で監査し、見つかった欠陥を修正した。視覚デザイン自体は `web/DESIGN-BRIEF.md`（Precision Instrument）と既存の構図ルールに既に沿っており、抜本的な見た目の作り替えが必要な箇所は確認できなかった。今回の変更は、アクセシビリティ・レイアウト堅牢性・状態伝達の欠陥修正が中心で、変更があった画面だけを実画面で比較する。

## 対象と方法

- ルート: `/` `/features` `/download` `/docs` `/changelog` `/support` `/catalog` `/catalog/work-area` `/privacy` `/terms` `/submission` `/dashboard`
- 計測: Playwright で全ルート×3 viewport を巡回し、横スクロール overflow・見出し構造（h1 有無とレベル順）・画像の読み込み・小さすぎるタップ対象・console error を機械的に検査（`.tmp/audit.ts`、worktree ローカル）
- 目視レビュー: 全ページコンポーネントと `packages/ui` プリミティブ、10 ロケールの i18n キー網羅性を独立レビュー
- 証跡: `web/scripts/capture-screens.ts` で before（`9ac96829`）/ after（`6544c0c9`）を同一条件で全ページ撮影。after は commit `6544c0c9`・clean tree・全 84 assertion pass

## 修正した欠陥

### レイアウト / 表示

| 欠陥 | 修正 |
| --- | --- |
| tablet 幅でヘッダーが広いレイアウトを誤選択し CTA が画面外へはみ出す（全ページ） | 計測パスの `data-site-menu` が `is-wide` と異なり `align-items`/`gap` を再現しておらず、実際より約 10px 狭く見積もっていた。計測ルールを `is-wide` と同一に揃えた（`SiteHeader.tsx`） |
| `/catalog/<id>` の not-found / unavailable 状態に h1 がなく見出し構造が空 | 両状態に `h1` を追加（`catalog/$contentId.tsx`） |
| `/catalog` のカード見出しが h1 直下の h3 でレベル飛び | 結果領域に sr-only の h2「Results」を追加し、10 ロケールへ翻訳を追加 |
| changelog の本文・箇条書きで長い URL/ハッシュが横にはみ出し得る | `overflow-wrap: anywhere` を追加（`changelog.tsx`, `site.ts`） |
| `defRow` の `1fr` トラックが `minmax(0,1fr)` でなく、分割不能な文字列で overflow し得た | `minmax(0, 1fr)` に修正（`site.ts`） |
| カタログカードの長いタイトル/説明がカードからはみ出し得る | `overflow-wrap: break-word` を追加（`CatalogCard.tsx`） |

### 操作 / 状態

| 欠陥 | 修正 |
| --- | --- |
| スキップリンクが `#main`（ヘッダーごと包む div）を指し、実質機能していなかった | `#main` をヘッダー直後の `<Outlet>` ラッパーへ移し `tabindex=-1` を付与（`__root.tsx`） |
| カタログ絞り込み入力が `defaultValue` のため、ページネーション/Back/Reset 後に URL と表示がずれる | `<form>` を検索パラメータの `key` で再マウント（`CatalogFilters.tsx`） |
| モバイルメニューのボタンが 32px でタッチ目安 44px 未満 | `size="lg"`（36px）へ（`SiteHeader.tsx`） |
| `/catalog/<id>` 配下でナビの Catalog に current 表示が出ない | `aria-current` を前方一致に拡張（`SiteHeader.tsx`） |
| カタログの error/warning/empty Notice が支援技術に通知されない | `role="alert"` / `role="status"` を付与 |
| `role="search"` のフォームにアクセシブル名がない | `aria-label` を付与 |
| ポリシーページの `aria-labelledby` が i18n キー文字列を DOM id に露出 | 連番の安定 id に変更（`PolicyPage.tsx`） |
| `/dashboard`（認証内の開発者向け画面）に noindex がない | `robots: noindex` を追加 |
| changelog の日付が生 ISO `YYYY-MM-DD` で、カタログのローカライズ済み日付と不統一 | `formatPublishedDate` を再利用 |
| パッケージ一覧が種類を生の enum（`preset` 等）で表示 | `dashboard.form.types.*` でローカライズ（`PackageList.tsx`） |
| catalog 系ページに og:title / og:url がない | head に追加 |

### hydration 不整合（新規に発見・修正）

`formatPublishedDate` が実行環境のローカルタイムゾーンで整形していたため、workerd（UTC）で prerender/SSR した日付と、JST 等のクライアント初回レンダーで暦日がずれ、React error #418（hydration text mismatch）が全ページで発生し得た。`timeZone: "UTC"` を明示し、サーバーとクライアントで同一文字列になるよう修正（`lib/catalog/format.ts`）。これは従来から catalog 詳細にも潜在していた不具合で、changelog への適用で顕在化した。

## 検証結果

`.tmp/audit.ts`（Playwright、after build `6544c0c9`）の結果:

| viewport | 結果 |
| --- | --- |
| desktop 1440×900 | 12/12 ルート ok（overflow なし、h1 あり、画像正常、console error は catalog API のローカル 503 のみ） |
| tablet 834×1112 | 12/12 ルート ok（修正前は全ルートでヘッダー由来の OVERFLOW-X） |
| mobile 390×844 | 12/12 ルート ok |

- `/catalog/*` はローカル preview で catalog/publisher worker が未起動のため API が 503 を返し、設計どおりの unavailable 表示になる。今回の h1 追加でその状態にも見出しが出ることを確認した
- console error は上記 503 のみ。hydration の pageerror は解消を確認

## 画像証跡

リポジトリにあるのは `docs/assets/web_ux_1161/` の比較画像 16 枚です。検証時には before／after 各 153 枚を worktree の `.tmp/captures/` に出力し、`capture-meta.json` に対象コミット、表示幅、待機条件、メニューの検査結果を記録しました。この数は[後続の編集用デザイン](../web-ux-1161/README.md)の書き出しを含みません。

### tablet: ヘッダーの誤レイアウト修正（全ページ共通）

修正前は tablet 幅で広いレイアウトが選択され、右端の Download CTA が画面外に出ていた。修正後は collapsed メニューに正しく切り替わる。

| before | after |
| --- | --- |
| ![before tablet index top](../assets/web_ux_1161/before/tablet_index_top.webp) | ![after tablet index top](../assets/web_ux_1161/after/tablet_index_top.webp) |
| ![before tablet features top](../assets/web_ux_1161/before/tablet_features_top.webp) | ![after tablet features top](../assets/web_ux_1161/after/tablet_features_top.webp) |

### mobile: メニューボタンのサイズ（32px→36px）

| before | after |
| --- | --- |
| ![before mobile index menu open](../assets/web_ux_1161/before/mobile_index_menu_open.webp) | ![after mobile index menu open](../assets/web_ux_1161/after/mobile_index_menu_open.webp) |
| ![before mobile features menu open](../assets/web_ux_1161/before/mobile_features_menu_open.webp) | ![after mobile features menu open](../assets/web_ux_1161/after/mobile_features_menu_open.webp) |

### changelog: 日付のローカライズ

`2025-12-27` のような生 ISO 表示が、ロケールに応じた日付表記になる。

| before | after |
| --- | --- |
| ![before changelog](../assets/web_ux_1161/before/desktop_changelog_sec_1.webp) | ![after changelog](../assets/web_ux_1161/after/desktop_changelog_sec_1.webp) |

### catalog detail: unavailable 状態の h1

ローカルで catalog API が応答しないため unavailable 状態を撮影。before は見出しなし、after は `Catalog unavailable` の h1 が出る。

| before | after |
| --- | --- |
| ![before catalog work-area](../assets/web_ux_1161/before/desktop_catalog_work_area.webp) | ![after catalog work-area](../assets/web_ux_1161/after/desktop_catalog_work_area.webp) |
| ![before mobile catalog work-area](../assets/web_ux_1161/before/mobile_catalog_work_area.webp) | ![after mobile catalog work-area](../assets/web_ux_1161/after/mobile_catalog_work_area.webp) |

## 残課題・対象外

- catalog の platform/category/tag 絞り込みは自由入力のまま。既知値の候補提示（datalist 等）は API が値集合を公開してからが妥当
- `/catalog/<id>` の `r<revision>` 表記や `←` プレフィックスなど軽微な i18n/記号の残件は、対応ロケールに RTL がなく実害がないため据え置き
- OG image は DESIGN-BRIEF 記載の未解決事項のまま
- 実機ブラウザでの最終確認と、第三者による画面レビューは別途
