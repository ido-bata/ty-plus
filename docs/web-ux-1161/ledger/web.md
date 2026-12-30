# Web の画面と操作後の表示

[台帳](README.md) ｜ [役割ごとの比較](decisions.md) ｜ [利用の流れ](../flows.md)

## 画面と部品の行き先

検索結果は、正方形の作例と、その下の作品名・作者・種類・版で比較します。[デスクトップの一覧](../screens/pages/browse/dense-results.webp)は 5 列、[390 px の一覧](../screens/pages/mobile/catalog-grid.webp)は 2 列です。件数が少なければページ送りは表示しません。Home では検索と作品棚を先に置き、AE での適用例はその下に示します。

| web/src 以下 | 分類 | 利用画面・Pen ID または除外理由 |
| --- | --- | --- |
| [components/CatalogCard.tsx](../../../web/src/components/CatalogCard.tsx) | 複合 | [web-tools · `aE4Ct`](../screens/pages/tools.webp) / [tools-dense-results · `a0zQt`](../screens/pages/browse/dense-results.webp) |
| [components/CatalogEntryDetail.tsx](../../../web/src/components/CatalogEntryDetail.tsx) | 複合 | [web-item-work-area · `ndNHn`](../screens/pages/itemWorkArea.webp) / [web-item-ease-pack · `lQYzr`](../screens/pages/itemEasePack.webp) / [public-item-unavailable · `z5CiaK`](../screens/pages/creator/unavailable.webp) |
| [components/CatalogFilters.tsx](../../../web/src/components/CatalogFilters.tsx) | 複合 | [web-tools-empty · `tEFll`](../screens/pages/states/toolsEmpty.webp) / [web-tools-offline · `YUwNL`](../screens/pages/states/toolsOffline.webp) / [web-tools-restored · `Pv1Gz`](../screens/pages/utility/restored.webp) |
| [components/CatalogPagination.tsx](../../../web/src/components/CatalogPagination.tsx) | 複合 | [tools-dense-results · `a0zQt`](../screens/pages/browse/dense-results.webp) / [tools-filtered-page · `SotkV`](../screens/pages/browse/filtered-page.webp) |
| [components/PresetStage.tsx](../../../web/src/components/PresetStage.tsx) | 複合 | [web-home · `lRgMg`](../screens/pages/home.webp) / [web-features · `WJJmC`](../screens/pages/utility/features.webp) |
| [components/SiteFooter.tsx](../../../web/src/components/SiteFooter.tsx) | 複合 | [web-home · `lRgMg`](../screens/pages/home.webp) |
| [components/SiteHeader.tsx](../../../web/src/components/SiteHeader.tsx) | 複合 | [web-home · `lRgMg`](../screens/pages/home.webp) / [web-home-signed-in · `NHDuc`](../screens/pages/states/homeSignedIn.webp) |
| [components/SiteMark.tsx](../../../web/src/components/SiteMark.tsx) | 複合 | [web-home · `lRgMg`](../screens/pages/home.webp) |
| [components/legal/PolicyPage.tsx](../../../web/src/components/legal/PolicyPage.tsx) | 画面 | [web-privacy · `i0xsLN`](../screens/pages/utility/privacy.webp) / [web-terms · `Q1cMV`](../screens/pages/utility/terms.webp) / [web-submission · `vbn4F`](../screens/pages/utility/submission.webp) |
| [components/publisher/AccountBar.tsx](../../../web/src/components/publisher/AccountBar.tsx) | 複合 | [creator-sign-in · `KVHUO`](../screens/pages/system/dashboardSignIn.webp) / [creator-dashboard · `b8hvaj`](../screens/pages/system/dashboard.webp) |
| [components/publisher/Dashboard.tsx](../../../web/src/components/publisher/Dashboard.tsx) | 画面 | [creator-sign-in-failed · `md9Ji`](../screens/pages/creator/signin-failed.webp) / [creator-dashboard · `b8hvaj`](../screens/pages/system/dashboard.webp) / [creator-manage · `RY5qp`](../screens/pages/manage.webp) |
| [components/publisher/PackageActions.tsx](../../../web/src/components/publisher/PackageActions.tsx) | 複合 | [owner-zip-version-conflict · `d1e5q`](../screens/pages/owner/version-conflict.webp) / [owner-github-sync-error · `HiT3m`](../screens/pages/owner/sync-error.webp) / [creator-revoke · `fviYh`](../screens/pages/creator/revoke.webp) / [owner-revoked-cleanup-incomplete · `BoviL`](../screens/pages/owner/cleanup-incomplete.webp) |
| [components/publisher/PackageList.tsx](../../../web/src/components/publisher/PackageList.tsx) | 複合 | [creator-dashboard · `b8hvaj`](../screens/pages/system/dashboard.webp) / [creator-manage · `RY5qp`](../screens/pages/manage.webp) |
| [components/publisher/PublishForm.tsx](../../../web/src/components/publisher/PublishForm.tsx) | 複合 | [creator-publish · `GKQ1Z`](../screens/pages/publish.webp) / [creator-github · `ju6gt`](../screens/pages/creator/github.webp) / [creator-archive-error · `SneIF`](../screens/pages/creator/archive-error.webp) / [creator-preview · `K0SBm7`](../screens/pages/creator/preview.webp) |
| [router.tsx](../../../web/src/router.tsx) | 除外 | マウントと経路の制御。表示は遷移先に集約。 |
| [routes/(legal)/privacy.tsx](../../../web/src/routes/(legal)/privacy.tsx) | 画面 | [web-privacy · `i0xsLN`](../screens/pages/utility/privacy.webp) |
| [routes/(legal)/submission.tsx](../../../web/src/routes/(legal)/submission.tsx) | 画面 | [web-submission · `vbn4F`](../screens/pages/utility/submission.webp) |
| [routes/(legal)/terms.tsx](../../../web/src/routes/(legal)/terms.tsx) | 画面 | [web-terms · `Q1cMV`](../screens/pages/utility/terms.webp) |
| [routes/(marketing)/changelog.tsx](../../../web/src/routes/(marketing)/changelog.tsx) | 画面 | [web-changelog · `Uvv04`](../screens/pages/utility/changelog.webp) |
| [routes/(marketing)/docs.tsx](../../../web/src/routes/(marketing)/docs.tsx) | 画面 | [web-docs · `E3BOW`](../screens/pages/docs.webp) / [web-docs-search · `OOMGq`](../screens/pages/utility/docs-search.webp) |
| [routes/(marketing)/download.tsx](../../../web/src/routes/(marketing)/download.tsx) | 画面 | [web-install-macos · `r0LAEe`](../screens/pages/getTyPlus.webp) / [web-install-windows · `KjM1t`](../screens/pages/utility/windows.webp) |
| [routes/(marketing)/features.tsx](../../../web/src/routes/(marketing)/features.tsx) | 画面 | [web-features · `WJJmC`](../screens/pages/utility/features.webp) |
| [routes/(marketing)/support.tsx](../../../web/src/routes/(marketing)/support.tsx) | 画面 | [web-support · `QbOz7`](../screens/pages/support.webp) / [web-support-next · `Ks1JX`](../screens/pages/utility/support-next.webp) |
| [routes/__root.tsx](../../../web/src/routes/__root.tsx) | 画面 | [tools-skip-focus · `UFqA9`](../screens/pages/browse/skip-focus.webp) / [web-not-found · `yiLwQ`](../screens/pages/utility/not-found.webp) |
| [routes/catalog/$contentId.tsx](../../../web/src/routes/catalog/$contentId.tsx) | 画面 | [web-item-work-area · `ndNHn`](../screens/pages/itemWorkArea.webp) / [web-item-ease-pack · `lQYzr`](../screens/pages/itemEasePack.webp) / [public-item-unavailable · `z5CiaK`](../screens/pages/creator/unavailable.webp) |
| [routes/catalog/index.tsx](../../../web/src/routes/catalog/index.tsx) | 画面 | [web-tools · `aE4Ct`](../screens/pages/tools.webp) / [tools-loading · `Tdt5f`](../screens/pages/browse/loading.webp) / [tools-error · `POlct`](../screens/pages/browse/error.webp) / [tools-filtered-page · `SotkV`](../screens/pages/browse/filtered-page.webp) |
| [routes/dashboard.tsx](../../../web/src/routes/dashboard.tsx) | 画面 | [creator-sign-in · `KVHUO`](../screens/pages/system/dashboardSignIn.webp) / [creator-dashboard · `b8hvaj`](../screens/pages/system/dashboard.webp) / [creator-publish · `GKQ1Z`](../screens/pages/publish.webp) |
| [routes/index.tsx](../../../web/src/routes/index.tsx) | 画面 | [web-home · `lRgMg`](../screens/pages/home.webp) / [web-home-signed-in · `NHDuc`](../screens/pages/states/homeSignedIn.webp) |
| [routes/assets.$.ts](../../../web/src/routes/assets.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/auth.v1.$.ts](../../../web/src/routes/auth.v1.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/catalog.v1.$.ts](../../../web/src/routes/catalog.v1.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/catalog/v1.ts](../../../web/src/routes/catalog/v1.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/publisher.v1.$.ts](../../../web/src/routes/publisher.v1.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |

## 公開状態と受け手の表示

投稿者用のナビゲーションには Packages、公開ツール、Docs、Help、アカウントを置きます。一覧から新規投稿を始める操作は、見出し右の **+ New submission** にまとめます。一覧の検索欄はパッケージ名と ID を対象とします。

公開中のカードには URL とコピー操作を置き、配布元に応じて ZIP 更新または GitHub Release 同期へ進みます。[状態メニューで下書きだけを表示](../screens/pages/workbench/drafts.webp)しても、カードの構成は同じです。[作品メニュー](../screens/pages/workbench/actions.webp)の **Manage package** から個別管理を開けます。公開停止を選ぶと、[同じ一覧の上で対象と影響を確認](../screens/pages/workbench/stop-publishing.webp)してから確定します。

公開前プレビューは公開詳細 `lQYzr` を参照し、編集へ戻る操作と公開操作を別枠で付けます。公開するまでは受け手の URL に下書きを出しません。公開済みの ZIP は版を上げて同じ URL のまま更新します。GitHub Release は公開を伴うため、ZIP の下書きとは分けます。

[公開の契約](../../../docs/adr/ADR-0009.md)に沿って、存在しない項目、下書き、撤回後の公開 URL には同じ案内を出します。撤回後のアーカイブ削除が終わっていなければ、管理側だけに再試行を示します。

[管理画面の比較](../screens/comparison/dashboard.webp)と一覧の復旧例には試験データ 2 件を使います。通常の一覧の 5 件と公開ツールの作品棚は設計用の例です。状態フィルターや操作の配置は静止画で、通信や保存の動作を示すものではありません。

## 認証と通信の失敗を区別する

[アカウントと一覧の復旧例 `EFXEp`](../screens/flows/account.webp)は、各状態を並べたものです。個別の表示は下の表から開けます。

| 操作と Pen ID | 表示の判断 |
| --- | --- |
| 認証の確認 `YyVOZ` → 失敗 `DRH1o` | 本人を確認するまで非公開の一覧を出しません。 |
| 初回の一覧 `quOMG` | 読み込みに成功して 0 件なら、新規投稿へ案内します。 |
| 一覧の更新失敗 `WoAG5` → 再試行 `lmSRN` | 認証が有効なら直前の結果を残します。期限切れ `r21MxU` なら一覧を隠して再認証に進みます。 |
| サインアウト中 `XwAiY` → 失敗 `n3ojW` | サインアウト済みと誤認しないよう、アカウント名と再試行の操作を残します。 |
| 匿名の閲覧 `d45Ht` / `JPx9M` | 一時障害なら再読み込み、該当なしなら一覧に戻る操作を優先します。 |

## 先頭表示と全長

先頭は通常 1440 × 900 px、モバイルは 390 × 844 px、寸法欄は Pen のフレーム全体です。下段の部分図、ドック、動線には、それぞれを収めたボードを示します。利用条件や法務文面の承認、保存・認証・配布の動作検証を示すものではありません。

| 画面・状態 | Pen ID | 幅 × 高さ | 実寸画像 |
| --- | --- | ---: | --- |
| web-home | `lRgMg` | 1440 × 1490 | [先頭](../screens/viewport/home.webp) / [全長](../screens/pages/home.webp) |
| web-install-macos | `r0LAEe` | 1440 × 1190 | [先頭](../screens/viewport/getTyPlus.webp) / [全長](../screens/pages/getTyPlus.webp) |
| web-tools | `aE4Ct` | 1440 × 1040 | [先頭](../screens/viewport/tools.webp) / [全長](../screens/pages/tools.webp) |
| web-item-work-area | `ndNHn` | 1440 × 1116 | [先頭](../screens/viewport/itemWorkArea.webp) / [全長](../screens/pages/itemWorkArea.webp) |
| web-item-ease-pack | `lQYzr` | 1440 × 1320 | [先頭](../screens/viewport/itemEasePack.webp) / [全長](../screens/pages/itemEasePack.webp) |
| web-docs | `E3BOW` | 1440 × 1300 | [先頭](../screens/viewport/docs.webp) / [全長](../screens/pages/docs.webp) |
| web-support | `QbOz7` | 1440 × 1190 | [先頭](../screens/viewport/support.webp) / [全長](../screens/pages/support.webp) |
| web-tools-empty | `tEFll` | 1440 × 1040 | [先頭](../screens/viewport/states/toolsEmpty.webp) / [全長](../screens/pages/states/toolsEmpty.webp) |
| web-tools-offline | `YUwNL` | 1440 × 1040 | [先頭](../screens/viewport/states/toolsOffline.webp) / [全長](../screens/pages/states/toolsOffline.webp) |
| web-home-signed-in | `NHDuc` | 1440 × 1490 | [先頭](../screens/viewport/creator/homeSignedIn.webp) / [全長](../screens/pages/states/homeSignedIn.webp) |
| creator-publish | `GKQ1Z` | 1440 × 1190 | [先頭](../screens/viewport/creator/publish.webp) / [全長](../screens/pages/publish.webp) |
| creator-manage | `RY5qp` | 1440 × 1120 | [先頭](../screens/viewport/creator/manage.webp) / [全長](../screens/pages/manage.webp) |
| creator-dashboard | `b8hvaj` | 1440 × 1132 | [先頭](../screens/viewport/creator/dashboard.webp) / [全長](../screens/pages/system/dashboard.webp) |
| creator-sign-in | `KVHUO` | 1440 × 900 | [先頭](../screens/viewport/creator/dashboardSignIn.webp) / [全長](../screens/pages/system/dashboardSignIn.webp) |
| creator-archive-error | `SneIF` | 1440 × 1190 | [先頭](../screens/viewport/review/archive-error.webp) / [全長](../screens/pages/creator/archive-error.webp) |
| creator-archive-fixed | `O9tTN` | 1440 × 1190 | [先頭](../screens/viewport/review/archive-fixed.webp) / [全長](../screens/pages/creator/archive-fixed.webp) |
| creator-github | `ju6gt` | 1440 × 1190 | [先頭](../screens/viewport/review/github.webp) / [全長](../screens/pages/creator/github.webp) |
| creator-preview | `K0SBm7` | 1440 × 1384 | [先頭](../screens/viewport/review/preview.webp) / [全長](../screens/pages/creator/preview.webp) |
| creator-published | `YZVM2` | 1440 × 900 | [先頭](../screens/viewport/review/published.webp) / [全長](../screens/pages/creator/published.webp) |
| creator-copied | `S6xhp` | 1440 × 900 | [先頭](../screens/viewport/review/copied.webp) / [全長](../screens/pages/creator/copied.webp) |
| creator-revoke | `fviYh` | 1440 × 1120 | [先頭](../screens/viewport/review/revoke.webp) / [全長](../screens/pages/creator/revoke.webp) |
| public-item-unavailable | `z5CiaK` | 1440 × 900 | [先頭](../screens/viewport/review/unavailable.webp) / [全長](../screens/pages/creator/unavailable.webp) |
| creator-sign-in-failed | `md9Ji` | 1440 × 900 | [先頭](../screens/viewport/review/signin-failed.webp) / [全長](../screens/pages/creator/signin-failed.webp) |
| web-features | `WJJmC` | 1440 × 1240 | [先頭](../screens/viewport/utility/features.webp) / [全長](../screens/pages/utility/features.webp) |
| web-changelog | `Uvv04` | 1440 × 1160 | [先頭](../screens/viewport/utility/changelog.webp) / [全長](../screens/pages/utility/changelog.webp) |
| web-privacy | `i0xsLN` | 1440 × 1310 | [先頭](../screens/viewport/utility/privacy.webp) / [全長](../screens/pages/utility/privacy.webp) |
| web-terms | `Q1cMV` | 1440 × 1374 | [先頭](../screens/viewport/utility/terms.webp) / [全長](../screens/pages/utility/terms.webp) |
| web-submission | `vbn4F` | 1440 × 1333 | [先頭](../screens/viewport/utility/submission.webp) / [全長](../screens/pages/utility/submission.webp) |
| web-install-windows | `KjM1t` | 1440 × 1190 | [先頭](../screens/viewport/utility/windows.webp) / [全長](../screens/pages/utility/windows.webp) |
| web-not-found | `yiLwQ` | 1440 × 900 | [先頭](../screens/viewport/utility/not-found.webp) / [全長](../screens/pages/utility/not-found.webp) |
| web-tools-restored | `Pv1Gz` | 1440 × 1040 | [先頭](../screens/viewport/utility/restored.webp) / [全長](../screens/pages/utility/restored.webp) |
| web-docs-search | `OOMGq` | 1440 × 950 | [先頭](../screens/viewport/utility/docs-search.webp) / [全長](../screens/pages/utility/docs-search.webp) |
| web-support-next | `Ks1JX` | 1440 × 1100 | [先頭](../screens/viewport/utility/support-next.webp) / [全長](../screens/pages/utility/support-next.webp) |
| owner-zip-version-conflict | `d1e5q` | 1440 × 1120 | [先頭](../screens/viewport/owner/version-conflict.webp) / [全長](../screens/pages/owner/version-conflict.webp) |
| owner-zip-update-published | `mC7K6` | 1440 × 1120 | [先頭](../screens/viewport/owner/update-published.webp) / [全長](../screens/pages/owner/update-published.webp) |
| owner-github-sync-error | `HiT3m` | 1440 × 1120 | [先頭](../screens/viewport/owner/sync-error.webp) / [全長](../screens/pages/owner/sync-error.webp) |
| owner-zip-draft-saved | `fxxH8` | 1440 × 1120 | [先頭](../screens/viewport/owner/draft-saved.webp) / [全長](../screens/pages/owner/draft-saved.webp) |
| owner-zip-draft-retry | `ZHlgd` | 1440 × 1120 | [先頭](../screens/viewport/owner/draft-retry.webp) / [全長](../screens/pages/owner/draft-retry.webp) |
| owner-revoked-cleanup-incomplete | `BoviL` | 1440 × 1120 | [先頭](../screens/viewport/owner/cleanup-incomplete.webp) / [全長](../screens/pages/owner/cleanup-incomplete.webp) |
| owner-revoked-cleanup-complete | `xIWRF` | 1440 × 1120 | [先頭](../screens/viewport/owner/cleanup-complete.webp) / [全長](../screens/pages/owner/cleanup-complete.webp) |
| tools-dense-results | `a0zQt` | 1440 × 1800 | [先頭](../screens/viewport/browse/dense-results.webp) / [全長](../screens/pages/browse/dense-results.webp) |
| tools-filtered-page | `SotkV` | 1440 × 1010 | [先頭](../screens/viewport/browse/filtered-page.webp) / [全長](../screens/pages/browse/filtered-page.webp) |
| tools-loading | `Tdt5f` | 1440 × 1040 | [先頭](../screens/viewport/browse/loading.webp) / [全長](../screens/pages/browse/loading.webp) |
| tools-error | `POlct` | 1440 × 1040 | [先頭](../screens/viewport/browse/error.webp) / [全長](../screens/pages/browse/error.webp) |
| tools-skip-focus | `UFqA9` | 1440 × 1040 | [先頭](../screens/viewport/browse/skip-focus.webp) / [全長](../screens/pages/browse/skip-focus.webp) |
| tools-work | `FRZMM` | 1440 × 1040 | [先頭](../screens/viewport/browse/search.webp) / [全長](../screens/pages/browse/search.webp) |
| owner-confirm | `f4Nhyq` | 1440 × 1120 | [先頭](../screens/viewport/change/confirm.webp) / [全長](../screens/pages/change/confirm.webp) |
| owner-sync-choice | `uEIos` | 1440 × 1120 | [先頭](../screens/viewport/change/sync.webp) / [全長](../screens/pages/change/sync.webp) |
| dashboard-notification | `wD5fv` | 1440 × 1132 | [先頭](../screens/viewport/change/published.webp) / [全長](../screens/pages/change/published.webp) |
| dashboard-refresh-hover | `fFx5Q` | 1440 × 1132 | [先頭](../screens/viewport/change/refresh.webp) / [全長](../screens/pages/change/refresh.webp) |
| account-session-pending | `YyVOZ` | 1440 × 900 | [先頭](../screens/viewport/account/pending.webp) / [全長](../screens/pages/account/pending.webp) |
| account-session-error | `DRH1o` | 1440 × 900 | [先頭](../screens/viewport/account/session-error.webp) / [全長](../screens/pages/account/session-error.webp) |
| account-first-empty | `quOMG` | 1440 × 900 | [先頭](../screens/viewport/account/empty.webp) / [全長](../screens/pages/account/empty.webp) |
| account-list-refresh-error | `WoAG5` | 1440 × 900 | [先頭](../screens/viewport/account/list-error.webp) / [全長](../screens/pages/account/list-error.webp) |
| account-list-refresh-retry | `lmSRN` | 1440 × 900 | [先頭](../screens/viewport/account/retry.webp) / [全長](../screens/pages/account/retry.webp) |
| account-session-expired | `r21MxU` | 1440 × 900 | [先頭](../screens/viewport/account/expired.webp) / [全長](../screens/pages/account/expired.webp) |
| account-signout-pending | `XwAiY` | 1440 × 1132 | [先頭](../screens/viewport/account/signout-pending.webp) / [全長](../screens/pages/account/signout-pending.webp) |
| account-signout-error | `n3ojW` | 1440 × 1132 | [先頭](../screens/viewport/account/signout-error.webp) / [全長](../screens/pages/account/signout-error.webp) |
| account-item-transient-error | `d45Ht` | 1440 × 900 | [先頭](../screens/viewport/account/item-error.webp) / [全長](../screens/pages/account/item-error.webp) |
| account-item-unavailable | `JPx9M` | 1440 × 900 | [先頭](../screens/viewport/account/unavailable.webp) / [全長](../screens/pages/account/unavailable.webp) |
| home-ja | `IdFwd` | 390 × 1090 | [先頭](../screens/viewport/mobile/home-ja.webp) / [全長](../screens/pages/mobile/home-ja.webp) |
| docs-ja | `RZNDp` | 390 × 1420 | [先頭](../screens/viewport/mobile/docs-ja.webp) / [全長](../screens/pages/mobile/docs-ja.webp) |
| tools-narrow | `mRG0s` | 390 × 844 | [先頭](../screens/viewport/mobile/tools.webp) / [全長](../screens/pages/mobile/tools.webp) |
| item-narrow | `N0DrnH` | 390 × 1190 | [先頭](../screens/viewport/mobile/workarea.webp) / [全長](../screens/pages/mobile/workarea.webp) |
| dashboard-narrow | `lsI5J` | 390 × 1440 | [先頭](../screens/viewport/mobile/dashboard.webp) / [全長](../screens/pages/mobile/dashboard.webp) |
| dashboard-selected-narrow | `vsLb7` | 390 × 1010 | [先頭](../screens/viewport/mobile/selection.webp) / [全長](../screens/pages/mobile/selection.webp) |
| dashboard-ja-notices | `Fspen` | 390 × 1010 | [先頭](../screens/viewport/mobile/notices-ja.webp) / [全長](../screens/pages/mobile/notices-ja.webp) |
| account-board | `EFXEp` | 2976 × 5164 | [全体](../screens/flows/account.webp) |
| system-tokens | `GIkgy` | 1440 × 1910 | [全体](../screens/pages/system/tokens.webp) |
| system-layout | `Kz1zD` | 1440 × 1850 | [全体](../screens/pages/system/layout.webp) |
| system-brand | `AkHhb` | 1440 × 1060 | [全体](../screens/pages/system/brand.webp) |
| system-components | `G4ZsqC` | 1440 × 2392 | [全体](../screens/pages/system/components.webp) |
| Panel 設定・Appearance | `kmSCn` | 880 × 640 | [単体](../screens/pages/system/cep-preview.webp) / [配布版との比較](../observed/panel.md) |
| shared-controls | `S5EAw` | 1440 × 1723 | [全体](../screens/states/controls.webp) |
| shared-fields | `chHHd` | 1440 × 4999 | [全体](../screens/states/fields.webp) |
| shared-feedback | `Q2d4to` | 1440 × 1199 | [全体](../screens/states/feedback.webp) |
| shared-layout | `YoAtc` | 1440 × 1909 | [全体](../screens/states/layout.webp) |
| shared-media | `y0a96` | 1440 × 1521 | [全体](../screens/states/media.webp) |
| shared-files | `TmUQt` | 1440 × 1184 | [全体](../screens/states/files.webp) |
| shared-presets | `NHGHf` | 1440 × 1565 | [全体](../screens/states/presets.webp) |
| shared-library | `n7OaA` | 1584 × 4655 | [全体](../screens/states/library.webp) |
| share-local-import | `y9Pxzi` | 704 × 252 | [ボード](../screens/flows/jShare.webp) |
| share-local-place | `neFzB` | 704 × 286 | [ボード](../screens/flows/jShare.webp) |
| share-local-use | `inOHP` | 704 × 286 | [ボード](../screens/flows/jShare.webp) |
| focus-neutral | `PYDSl` | 1370 × 628 | [ボード](../screens/pages/system/tokens.webp) |
| cep-package-install | `c4bouu` | 704 × 242 | [ボード](../screens/flows/jShare.webp) |
| cep-package-installed | `S1iJN` | 704 × 252 | [ボード](../screens/flows/jShare.webp) |
| recover-cep-panel | `gQRMk` | 704 × 310 | [ボード](../screens/flows/jRecover.webp) |
| recover-standalone-selection | `DiOke` | 704 × 310 | [ボード](../screens/flows/jRecover.webp) |
| native-package-download-review | `gVftX` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-install-review | `r8Y9Gl` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-installed-list | `K51rxH` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-receipt-missing | `VwmBg` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-receipt-changed | `soacL` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-migration-review | `n97P2` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-removal-review | `uB46S` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-removal-complete | `FhuoE` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| native-package-execution-review | `JBsvS` | 464 × 427 | [ボード](../screens/flows/packages.webp) |
| flow-first | `tii8F` | 1500 × 2120 | [ボード](../screens/flows/jFirst.webp) |
| flow-share | `q9oxsR` | 1500 × 2226 | [ボード](../screens/flows/jShare.webp) |
| flow-recover | `T1VsL` | 1500 × 1451 | [ボード](../screens/flows/jRecover.webp) |
| flow-packages | `gYcCR` | 1500 × 1790 | [ボード](../screens/flows/packages.webp) |
| flow-overview | `G6wTlG` | 1500 × 1110 | [ボード](../screens/flows-all.webp) |
