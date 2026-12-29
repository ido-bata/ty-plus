# Web の画面と操作後の表示

[台帳](README.md) ｜ [役割ごとの比較](decisions.md) ｜ [利用の流れ](../flows.md)

## 画面と部品の行き先

一覧の件数が少ないときはページ送りを表示しません。件数の多い設計例では、フィルターを保ったまま次のページに進みます。Home の PresetStage はブラウザーで AE に適用できるように見せず、同じ素材の適用前後を見比べる図に置き換えています。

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

公開前プレビューは公開詳細 `lQYzr` の参照 `cxqZG` に、編集へ戻る操作と公開操作を別枠で付けたものです。公開するまでは受け手の URL に下書きを出しません。公開済みの ZIP は版を上げて同じ URL のまま更新します。GitHub Release は公開を伴うため、ZIP の下書きとは分けます。

[公開の契約](../../../docs/adr/ADR-0009.md)に沿って、存在しない項目、下書き、撤回後の公開 URL には同じ案内を出します。撤回後のアーカイブ削除が終わっていなければ、管理側だけに再試行を示します。

## 認証と通信の失敗を区別する

[アカウントと一覧の復旧例 `EFXEp`](../screens/flows/account.webp)は、画面内で変わる部分を実寸で並べたものです。

| 操作と Pen ID | 表示の判断 |
| --- | --- |
| 認証の確認 `YyVOZ` → 失敗 `DRH1o` | 本人を確認するまで非公開の一覧を出しません。 |
| 初回の一覧 `quOMG` | 読み込みに成功して 0 件なら、新規投稿へ案内します。 |
| 一覧の更新失敗 `WoAG5` → 再試行 `lmSRN` | 認証が有効なら直前の結果を残します。期限切れ `r21MxU` なら一覧を隠して再認証に進みます。 |
| サインアウト中 `XwAiY` → 失敗 `n3ojW` | サインアウト済みと誤認しないよう、アカウント名と再試行の操作を残します。 |
| 匿名の閲覧 `d45Ht` / `JPx9M` | 一時障害なら再読み込み、該当なしなら一覧に戻る操作を優先します。 |

## 先頭表示と全長

先頭は 1440 × 900 px、寸法欄は Pen のフレーム全体です。下段の部分図、ドック、動線には、それぞれを収めたボードを示します。利用条件や法務文面の承認、保存・認証・配布の動作検証を示すものではありません。

| 画面・状態 | Pen ID | 幅 × 高さ | 実寸画像 |
| --- | --- | ---: | --- |
| web-home | `lRgMg` | 1440 × 1904 | [先頭](../screens/viewport/home.webp) / [全長](../screens/pages/home.webp) |
| web-install-macos | `r0LAEe` | 1440 × 1126 | [先頭](../screens/viewport/getTyPlus.webp) / [全長](../screens/pages/getTyPlus.webp) |
| web-tools | `aE4Ct` | 1440 × 1225 | [先頭](../screens/viewport/tools.webp) / [全長](../screens/pages/tools.webp) |
| web-item-work-area | `ndNHn` | 1440 × 1490 | [先頭](../screens/viewport/itemWorkArea.webp) / [全長](../screens/pages/itemWorkArea.webp) |
| web-item-ease-pack | `lQYzr` | 1440 × 1568 | [先頭](../screens/viewport/itemEasePack.webp) / [全長](../screens/pages/itemEasePack.webp) |
| web-docs | `E3BOW` | 1440 × 1447 | [先頭](../screens/viewport/docs.webp) / [全長](../screens/pages/docs.webp) |
| web-support | `QbOz7` | 1440 × 1380 | [先頭](../screens/viewport/support.webp) / [全長](../screens/pages/support.webp) |
| web-tools-empty | `tEFll` | 1440 × 1043 | [先頭](../screens/viewport/states/toolsEmpty.webp) / [全長](../screens/pages/states/toolsEmpty.webp) |
| web-tools-offline | `YUwNL` | 1440 × 1069 | [先頭](../screens/viewport/states/toolsOffline.webp) / [全長](../screens/pages/states/toolsOffline.webp) |
| web-home-signed-in | `NHDuc` | 1440 × 1904 | [先頭](../screens/viewport/creator/homeSignedIn.webp) / [全長](../screens/pages/states/homeSignedIn.webp) |
| creator-publish | `GKQ1Z` | 1440 × 1243 | [先頭](../screens/viewport/creator/publish.webp) / [全長](../screens/pages/publish.webp) |
| creator-manage | `RY5qp` | 1440 × 1007 | [先頭](../screens/viewport/creator/manage.webp) / [全長](../screens/pages/manage.webp) |
| creator-dashboard | `b8hvaj` | 1440 × 900 | [先頭](../screens/viewport/creator/dashboard.webp) / [全長](../screens/pages/system/dashboard.webp) |
| creator-sign-in | `KVHUO` | 1440 × 900 | [先頭](../screens/viewport/creator/dashboardSignIn.webp) / [全長](../screens/pages/system/dashboardSignIn.webp) |
| creator-archive-error | `SneIF` | 1440 × 1290 | [先頭](../screens/viewport/review/archive-error.webp) / [全長](../screens/pages/creator/archive-error.webp) |
| creator-archive-fixed | `O9tTN` | 1440 × 1321 | [先頭](../screens/viewport/review/archive-fixed.webp) / [全長](../screens/pages/creator/archive-fixed.webp) |
| creator-github | `ju6gt` | 1440 × 1319 | [先頭](../screens/viewport/review/github.webp) / [全長](../screens/pages/creator/github.webp) |
| creator-preview | `K0SBm7` | 1440 × 1644 | [先頭](../screens/viewport/review/preview.webp) / [全長](../screens/pages/creator/preview.webp) |
| creator-published | `YZVM2` | 1440 × 900 | [先頭](../screens/viewport/review/published.webp) / [全長](../screens/pages/creator/published.webp) |
| creator-copied | `S6xhp` | 1440 × 979 | [先頭](../screens/viewport/review/copied.webp) / [全長](../screens/pages/creator/copied.webp) |
| creator-revoke | `fviYh` | 1440 × 900 | [先頭](../screens/viewport/review/revoke.webp) / [全長](../screens/pages/creator/revoke.webp) |
| public-item-unavailable | `z5CiaK` | 1440 × 900 | [先頭](../screens/viewport/review/unavailable.webp) / [全長](../screens/pages/creator/unavailable.webp) |
| creator-sign-in-failed | `md9Ji` | 1440 × 900 | [先頭](../screens/viewport/review/signin-failed.webp) / [全長](../screens/pages/creator/signin-failed.webp) |
| web-features | `WJJmC` | 1440 × 1121 | [先頭](../screens/viewport/utility/features.webp) / [全長](../screens/pages/utility/features.webp) |
| web-changelog | `Uvv04` | 1440 × 999 | [先頭](../screens/viewport/utility/changelog.webp) / [全長](../screens/pages/utility/changelog.webp) |
| web-privacy | `i0xsLN` | 1440 × 1278 | [先頭](../screens/viewport/utility/privacy.webp) / [全長](../screens/pages/utility/privacy.webp) |
| web-terms | `Q1cMV` | 1440 × 1337 | [先頭](../screens/viewport/utility/terms.webp) / [全長](../screens/pages/utility/terms.webp) |
| web-submission | `vbn4F` | 1440 × 1278 | [先頭](../screens/viewport/utility/submission.webp) / [全長](../screens/pages/utility/submission.webp) |
| web-install-windows | `KjM1t` | 1440 × 1126 | [先頭](../screens/viewport/utility/windows.webp) / [全長](../screens/pages/utility/windows.webp) |
| web-not-found | `yiLwQ` | 1440 × 900 | [先頭](../screens/viewport/utility/not-found.webp) / [全長](../screens/pages/utility/not-found.webp) |
| web-tools-restored | `Pv1Gz` | 1440 × 969 | [先頭](../screens/viewport/utility/restored.webp) / [全長](../screens/pages/utility/restored.webp) |
| web-docs-search | `OOMGq` | 1440 × 951 | [先頭](../screens/viewport/utility/docs-search.webp) / [全長](../screens/pages/utility/docs-search.webp) |
| web-support-next | `Ks1JX` | 1440 × 991 | [先頭](../screens/viewport/utility/support-next.webp) / [全長](../screens/pages/utility/support-next.webp) |
| owner-zip-version-conflict | `d1e5q` | 1440 × 900 | [先頭](../screens/viewport/owner/version-conflict.webp) / [全長](../screens/pages/owner/version-conflict.webp) |
| owner-zip-update-published | `mC7K6` | 1440 × 900 | [先頭](../screens/viewport/owner/update-published.webp) / [全長](../screens/pages/owner/update-published.webp) |
| owner-github-sync-error | `HiT3m` | 1440 × 900 | [先頭](../screens/viewport/owner/sync-error.webp) / [全長](../screens/pages/owner/sync-error.webp) |
| owner-zip-draft-saved | `fxxH8` | 1440 × 900 | [先頭](../screens/viewport/owner/draft-saved.webp) / [全長](../screens/pages/owner/draft-saved.webp) |
| owner-zip-draft-retry | `ZHlgd` | 1440 × 900 | [先頭](../screens/viewport/owner/draft-retry.webp) / [全長](../screens/pages/owner/draft-retry.webp) |
| owner-revoked-cleanup-incomplete | `BoviL` | 1440 × 900 | [先頭](../screens/viewport/owner/cleanup-incomplete.webp) / [全長](../screens/pages/owner/cleanup-incomplete.webp) |
| owner-revoked-cleanup-complete | `xIWRF` | 1440 × 900 | [先頭](../screens/viewport/owner/cleanup-complete.webp) / [全長](../screens/pages/owner/cleanup-complete.webp) |
| tools-dense-results | `a0zQt` | 1440 × 900 | [先頭](../screens/viewport/browse/dense-results.webp) / [全長](../screens/pages/browse/dense-results.webp) |
| tools-filtered-page | `SotkV` | 1440 × 900 | [先頭](../screens/viewport/browse/filtered-page.webp) / [全長](../screens/pages/browse/filtered-page.webp) |
| tools-loading | `Tdt5f` | 1440 × 900 | [先頭](../screens/viewport/browse/loading.webp) / [全長](../screens/pages/browse/loading.webp) |
| tools-error | `POlct` | 1440 × 900 | [先頭](../screens/viewport/browse/error.webp) / [全長](../screens/pages/browse/error.webp) |
| tools-skip-focus | `UFqA9` | 1440 × 900 | [先頭](../screens/viewport/browse/skip-focus.webp) / [全長](../screens/pages/browse/skip-focus.webp) |
| share-local-import | `y9Pxzi` | 360 × 520 | [ボード](../screens/flows/jShare.webp) |
| share-local-place | `neFzB` | 360 × 520 | [ボード](../screens/flows/jShare.webp) |
| share-local-use | `inOHP` | 360 × 520 | [ボード](../screens/flows/jShare.webp) |
| focus-neutral | `PYDSl` | 1344 × 793 | [ボード](../screens/pages/system/tokens.webp) |
| cep-package-install | `c4bouu` | 548 × 318 | [ボード](../screens/flows/jShare.webp) |
| cep-package-installed | `S1iJN` | 548 × 318 | [ボード](../screens/flows/jShare.webp) |
| recover-cep-panel | `gQRMk` | 1336 × 741 | [ボード](../screens/flows/jRecover.webp) |
| recover-standalone-selection | `DiOke` | 1336 × 378 | [ボード](../screens/flows/jRecover.webp) |
| native-package-download-review | `gVftX` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-install-review | `r8Y9Gl` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-installed-list | `K51rxH` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-receipt-missing | `VwmBg` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-receipt-changed | `soacL` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-migration-review | `n97P2` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-removal-review | `uB46S` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-removal-complete | `FhuoE` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| native-package-execution-review | `JBsvS` | 360 × 390 | [ボード](../screens/flows/packages.webp) |
| flow-first | `tii8F` | 1440 × 3319 | [ボード](../screens/flows/jFirst.webp) |
| flow-share | `q9oxsR` | 1440 × 2556 | [ボード](../screens/flows/jShare.webp) |
| flow-recover | `T1VsL` | 1440 × 2185 | [ボード](../screens/flows/jRecover.webp) |
| flow-packages | `gYcCR` | 1440 × 1765 | [ボード](../screens/flows/packages.webp) |
| flow-overview | `G6wTlG` | 1440 × 641 | [ボード](../screens/flows-all.webp) |
