# Web の画面と操作後の表示

[台帳](README.md) ｜ [役割ごとの比較](decisions.md) ｜ [利用の流れ](../flows.md) ｜ [変更前の基準](https://github.com/ido-bata/ty-plus/tree/5ac0b9a3fed903f7f6654b9a6380c663a54c20f8/docs/web-ux-1161)

## 画面と部品の行き先

検索結果は、正方形の作例と、その下の作品名・作者・種類・版で比較します。[デスクトップの一覧](../screens/pages/browse/dense-results.webp)は 5 列、[390 px の一覧](../screens/pages/mobile/catalog-grid.webp)は 2 列です。件数が少なければページ送りは表示しません。Home では検索と作品棚を先に置きます。AE の製品紹介は [Features](../screens/pages/utility/features.webp) 側にまとめます。

| web/src 以下 | 分類 | 利用画面・Pen ID または除外理由 |
| --- | --- | --- |
| [components/CatalogCard.tsx](../../../web/src/components/CatalogCard.tsx) | 複合 | [web-tools · `aE4Ct`](../screens/pages/tools.webp) / [tools-dense-results · `a0zQt`](../screens/pages/browse/dense-results.webp) |
| [components/CatalogEntryDetail.tsx](../../../web/src/components/CatalogEntryDetail.tsx) | 複合 | [web-item-work-area · `ndNHn`](../screens/pages/itemWorkArea.webp) / [web-item-ease-pack · `lQYzr`](../screens/pages/itemEasePack.webp) / [public-item-unavailable · `z5CiaK`](../screens/pages/creator/unavailable.webp) |
| [components/CatalogFilters.tsx](../../../web/src/components/CatalogFilters.tsx) | 複合 | [web-tools-empty · `tEFll`](../screens/pages/states/toolsEmpty.webp) / [web-tools-offline · `YUwNL`](../screens/pages/states/toolsOffline.webp) / [web-tools-restored · `Pv1Gz`](../screens/pages/utility/restored.webp) |
| [components/CatalogPagination.tsx](../../../web/src/components/CatalogPagination.tsx) | 複合 | [tools-dense-results · `a0zQt`](../screens/pages/browse/dense-results.webp) / [tools-filtered-page · `SotkV`](../screens/pages/browse/filtered-page.webp) |
| [components/PresetStage.tsx](../../../web/src/components/PresetStage.tsx) | 複合 | [web-features · `WJJmC`](../screens/pages/utility/features.webp) |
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
| [routes/catalog/index.tsx](../../../web/src/routes/catalog/index.tsx) | 画面 | [web-tools · `aE4Ct`](../screens/pages/tools.webp) / [tools-loading · `Tdt5f`](../screens/pages/browse/loading.webp) / [web-tools-offline · `YUwNL`](../screens/pages/states/toolsOffline.webp) / [tools-filtered-page · `SotkV`](../screens/pages/browse/filtered-page.webp) |
| [routes/dashboard.tsx](../../../web/src/routes/dashboard.tsx) | 画面 | [creator-sign-in · `KVHUO`](../screens/pages/system/dashboardSignIn.webp) / [creator-dashboard · `b8hvaj`](../screens/pages/system/dashboard.webp) / [creator-publish · `GKQ1Z`](../screens/pages/publish.webp) |
| [routes/index.tsx](../../../web/src/routes/index.tsx) | 画面 | [web-home · `lRgMg`](../screens/pages/home.webp) / [web-home-signed-in · `NHDuc`](../screens/pages/states/homeSignedIn.webp) |
| [routes/assets.$.ts](../../../web/src/routes/assets.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/auth.v1.$.ts](../../../web/src/routes/auth.v1.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/catalog.v1.$.ts](../../../web/src/routes/catalog.v1.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/catalog/v1.ts](../../../web/src/routes/catalog/v1.ts) | 除外 | HTTP の中継。画面を描画しない。 |
| [routes/publisher.v1.$.ts](../../../web/src/routes/publisher.v1.$.ts) | 除外 | HTTP の中継。画面を描画しない。 |

## 窓と操作の担当

[CEP の窓定義](../../../cep.config.ts)と[表示先の分岐](../../../src/management/dialog/Root.tsx)に合わせ、メインパネルから導入確認を外しました。[初期寸法](../../../src/management/panel/geometry.ts)の 880 × 760 で示す `u0kv97` を [CEP 内の検索](../screens/panel/cepLibrary.webp)、[Web からの要求](../screens/flows/panel-handoff.webp)、[共有後の任意操作](../screens/flows/jShare.webp)で参照します。要求が届かなければ Web に再試行を残し、独立窓を確定前に閉じても導入済みとは扱いません。確定後は同じ版の記録を照合してから再試行します。

旧 `y9Pxzi` と `neFzB` の縮小図は、導入済みなら `vIMZN`、配置なら `j4eg6M` を参照する [Presets の通常表示と空き不足](../screens/panel/localFfx.webp)に置き換えました。Native の `gVftX` は [Online から Local への登録](../screens/flows/packages.webp)だけを担当します。申立て `bSQQ6` の訂正は `qrgUb`、管理申請は `Wwuoz` で必要な欄だけ切り替えます。

## 公開状態と受け手の表示

投稿者用のナビゲーションには Packages、公開ツール、Docs、Help、アカウントを置きます。一覧から新規投稿を始める操作は、見出し右の **+ New submission** にまとめます。一覧の検索欄はパッケージ名と ID を対象とします。

一覧では作品名か画像を選んで開きます。[状態の切り替え](../screens/pages/workbench/drafts.webp)で下書きだけに絞っても、列の並びは変わりません。リンクの[コピー結果](../screens/pages/workbench/actions.webp)は対象行に表示します。

公開前プレビューは公開詳細 `lQYzr` を参照します。下書きは公開 URL に出さず、プレビューからインストールは始まりません。公開済みの版は置き換えず、[版の履歴](../screens/pages/manage.webp)から[次の版](../screens/pages/workbench/new-version.webp)を作ります。[旧版の提供停止](../screens/pages/workbench/retire-version.webp)と掲載全体の停止は別々に確認します。

[投稿フォーム](../../../web/src/components/publisher/PublishForm.tsx)はローカル ZIP のルートにある manifest を入力値で置き換えます。設計案では置き換える前に差を見せ、作品が違う場合や旧版と同じ番号なら確定させません。外部のタグは取得元の指定で、配布版は中の manifest から読みます。ライセンス名や URL だけでは再配布の根拠になりません。

候補を絞っても、[API](../../../services/publisher/src/validation.ts)で必須値・SemVer・ホスト配列を、[manifest](../../../services/publisher/src/ingest/manifest.ts)で重複ホストや ZIP 内の相対位置を検証します。[取込と公開](../../../services/publisher/src/handler.ts)では管理権限、作品 ID、対象ファイル、現行版との順序を確認します。利用条件の参照 URL は [GitHub の取得先](../../../services/publisher/src/ingest/github.ts)には使いません。

現行の公開済み作品では次のアーカイブを一時保存しても公開版を維持します。別の公開版と永続的な下書きを同時に持つとは限りません。履歴からの旧版取得、版別停止、一時保留、匿名紹介は提案です。現行の掲載撤回は取り消せません。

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

[管理一覧の絞り込みとコピー、版の更新、CEP への引き渡し、OS 別の導入ガイド](../observed/screens.md#web-の投稿管理と公開ツール)は操作別の索引から開けます。

先頭は通常 1440 × 900 px、モバイルは 390 × 844 px、寸法欄は Pen のフレーム全体です。下段の部分図、ドック、動線には、それぞれを収めたボードを示します。利用条件や法務文面の承認、保存・認証・配布の動作検証を示すものではありません。

| 画面・状態 | Pen ID | 幅 × 高さ | 実寸画像 |
| --- | --- | ---: | --- |
| web-home | `lRgMg` | 1440 × 1220 | [先頭](../screens/viewport/home.webp) / [全長](../screens/pages/home.webp) |
| web-install-macos | `r0LAEe` | 1440 × 870 | [実寸](../screens/pages/getTyPlus.webp) |
| web-tools | `aE4Ct` | 1440 × 1040 | [先頭](../screens/viewport/tools.webp) / [全長](../screens/pages/tools.webp) |
| web-item-work-area | `ndNHn` | 1440 × 1116 | [先頭](../screens/viewport/itemWorkArea.webp) / [全長](../screens/pages/itemWorkArea.webp) |
| web-item-ease-pack | `lQYzr` | 1440 × 1040 | [先頭](../screens/viewport/itemEasePack.webp) / [全長](../screens/pages/itemEasePack.webp) |
| web-docs | `E3BOW` | 1440 × 1300 | [先頭](../screens/viewport/docs.webp) / [全長](../screens/pages/docs.webp) |
| web-support | `QbOz7` | 1440 × 1190 | [先頭](../screens/viewport/support.webp) / [全長](../screens/pages/support.webp) |
| web-tools-empty | `tEFll` | 1440 × 1040 | [先頭](../screens/viewport/states/toolsEmpty.webp) / [全長](../screens/pages/states/toolsEmpty.webp) |
| web-tools-offline | `YUwNL` | 1440 × 1040 | [先頭](../screens/viewport/states/toolsOffline.webp) / [全長](../screens/pages/states/toolsOffline.webp) |
| web-home-signed-in | `NHDuc` | 1440 × 1220 | [先頭](../screens/viewport/creator/homeSignedIn.webp) / [全長](../screens/pages/states/homeSignedIn.webp) |
| creator-publish | `GKQ1Z` | 1440 × 1190 | [先頭](../screens/viewport/creator/publish.webp) / [全長](../screens/pages/publish.webp) |
| creator-manage | `RY5qp` | 1440 × 1120 | [先頭](../screens/viewport/creator/manage.webp) / [全長](../screens/pages/manage.webp) |
| creator-dashboard | `b8hvaj` | 1440 × 900 | [実寸](../screens/pages/system/dashboard.webp) |
| creator-sign-in | `KVHUO` | 1440 × 900 | [実寸](../screens/pages/system/dashboardSignIn.webp) |
| creator-archive-error | `SneIF` | 1440 × 1190 | [先頭](../screens/viewport/review/archive-error.webp) / [全長](../screens/pages/creator/archive-error.webp) |
| creator-archive-fixed | `O9tTN` | 1440 × 1190 | [先頭](../screens/viewport/review/archive-fixed.webp) / [全長](../screens/pages/creator/archive-fixed.webp) |
| creator-github | `ju6gt` | 1440 × 1190 | [先頭](../screens/viewport/review/github.webp) / [全長](../screens/pages/creator/github.webp) |
| creator-preview | `K0SBm7` | 1440 × 1104 | [先頭](../screens/viewport/review/preview.webp) / [全長](../screens/pages/creator/preview.webp) |
| creator-published | `YZVM2` | 1440 × 900 | [実寸](../screens/pages/creator/published.webp) |
| creator-copied | `S6xhp` | 1440 × 900 | [実寸](../screens/pages/creator/copied.webp) |
| creator-revoke | `fviYh` | 1440 × 1120 | [先頭](../screens/viewport/review/revoke.webp) / [全長](../screens/pages/creator/revoke.webp) |
| public-item-unavailable | `z5CiaK` | 1440 × 900 | [実寸](../screens/pages/creator/unavailable.webp) |
| creator-sign-in-failed | `md9Ji` | 1440 × 900 | [実寸](../screens/pages/creator/signin-failed.webp) |
| web-features | `WJJmC` | 1440 × 1240 | [先頭](../screens/viewport/utility/features.webp) / [全長](../screens/pages/utility/features.webp) |
| web-changelog | `Uvv04` | 1440 × 1160 | [先頭](../screens/viewport/utility/changelog.webp) / [全長](../screens/pages/utility/changelog.webp) |
| web-privacy | `i0xsLN` | 1440 × 1310 | [先頭](../screens/viewport/utility/privacy.webp) / [全長](../screens/pages/utility/privacy.webp) |
| web-terms | `Q1cMV` | 1440 × 1374 | [先頭](../screens/viewport/utility/terms.webp) / [全長](../screens/pages/utility/terms.webp) |
| web-submission | `vbn4F` | 1440 × 1333 | [先頭](../screens/viewport/utility/submission.webp) / [全長](../screens/pages/utility/submission.webp) |
| web-install-windows | `KjM1t` | 1440 × 870 | [実寸](../screens/pages/utility/windows.webp) |
| web-not-found | `yiLwQ` | 1440 × 900 | [実寸](../screens/pages/utility/not-found.webp) |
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
| tools-skip-focus | `UFqA9` | 1440 × 1040 | [先頭](../screens/viewport/browse/skip-focus.webp) / [全長](../screens/pages/browse/skip-focus.webp) |
| tools-work | `FRZMM` | 1440 × 1040 | [先頭](../screens/viewport/browse/search.webp) / [全長](../screens/pages/browse/search.webp) |
| owner-confirm | `f4Nhyq` | 1440 × 1120 | [先頭](../screens/viewport/change/confirm.webp) / [全長](../screens/pages/change/confirm.webp) |
| owner-sync-choice | `uEIos` | 1440 × 1120 | [先頭](../screens/viewport/change/sync.webp) / [全長](../screens/pages/change/sync.webp) |
| dashboard-notification | `wD5fv` | 1440 × 900 | [実寸](../screens/pages/change/published.webp) |
| dashboard-refresh-hover | `fFx5Q` | 1440 × 900 | [実寸](../screens/pages/change/refresh.webp) |
| account-session-pending | `YyVOZ` | 1440 × 900 | [実寸](../screens/pages/account/pending.webp) |
| account-session-error | `DRH1o` | 1440 × 900 | [実寸](../screens/pages/account/session-error.webp) |
| account-first-empty | `quOMG` | 1440 × 900 | [実寸](../screens/pages/account/empty.webp) |
| account-list-refresh-error | `WoAG5` | 1440 × 900 | [実寸](../screens/pages/account/list-error.webp) |
| account-list-refresh-retry | `lmSRN` | 1440 × 900 | [実寸](../screens/pages/account/retry.webp) |
| account-session-expired | `r21MxU` | 1440 × 900 | [実寸](../screens/pages/account/expired.webp) |
| account-signout-pending | `XwAiY` | 1440 × 900 | [実寸](../screens/pages/account/signout-pending.webp) |
| account-signout-error | `n3ojW` | 1440 × 900 | [実寸](../screens/pages/account/signout-error.webp) |
| account-item-transient-error | `d45Ht` | 1440 × 900 | [実寸](../screens/pages/account/item-error.webp) |
| home-ja | `IdFwd` | 390 × 890 | [先頭](../screens/viewport/mobile/home-ja.webp) / [全長](../screens/pages/mobile/home-ja.webp) |
| docs-ja | `RZNDp` | 390 × 1420 | [先頭](../screens/viewport/mobile/docs-ja.webp) / [全長](../screens/pages/mobile/docs-ja.webp) |
| tools-narrow | `mRG0s` | 390 × 844 | [実寸](../screens/pages/mobile/tools.webp) |
| item-narrow | `N0DrnH` | 390 × 1190 | [先頭](../screens/viewport/mobile/workarea.webp) / [全長](../screens/pages/mobile/workarea.webp) |
| dashboard-narrow | `lsI5J` | 390 × 945 | [先頭](../screens/viewport/mobile/dashboard.webp) / [全長](../screens/pages/mobile/dashboard.webp) |
| dashboard-selected-narrow | `vsLb7` | 390 × 844 | [実寸](../screens/pages/mobile/selection.webp) |
| dashboard-ja-notices | `Fspen` | 390 × 835 | [実寸](../screens/viewport/mobile/notices-ja.webp) |
| account-board | `EFXEp` | 2976 × 5164 | [全体](../screens/flows/account.webp) |
| system-tokens | `GIkgy` | 1440 × 1910 | [全体](../screens/pages/system/tokens.webp) |
| system-layout | `Kz1zD` | 1440 × 1850 | [全体](../screens/pages/system/layout.webp) |
| system-brand | `AkHhb` | 1440 × 1060 | [全体](../screens/pages/system/brand.webp) |
| system-components | `G4ZsqC` | 1440 × 2392 | [全体](../screens/pages/system/components.webp) |
| shared-controls | `S5EAw` | 1440 × 1723 | [全体](../screens/states/controls.webp) |
| shared-fields | `chHHd` | 1440 × 4999 | [全体](../screens/states/fields.webp) |
| shared-feedback | `Q2d4to` | 1440 × 1199 | [全体](../screens/states/feedback.webp) |
| shared-layout | `YoAtc` | 1440 × 1909 | [全体](../screens/states/layout.webp) |
| shared-media | `y0a96` | 1440 × 1521 | [全体](../screens/states/media.webp) |
| shared-files | `TmUQt` | 1440 × 1184 | [全体](../screens/states/files.webp) |
| shared-presets | `NHGHf` | 1440 × 1565 | [全体](../screens/states/presets.webp) |
| shared-library | `n7OaA` | 1584 × 4421 | [全体](../screens/states/library.webp) |
| share-local-use | `inOHP` | 360 × 480 | [ボード](../screens/flows/jShare.webp) |
| focus-neutral | `PYDSl` | 1370 × 628 | [ボード](../screens/pages/system/tokens.webp) |
| cep-package-install | `c4bouu` | 880 × 760 | [ボード](../screens/flows/jShare.webp) |
| cep-package-installed (上部抜粋) | `S1iJN` | 880 × 350 | [ボード](../screens/flows/jShare.webp) |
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
| flow-first | `tii8F` | 1500 × 2121 | [ボード](../screens/flows/jFirst.webp) |
| flow-share | `q9oxsR` | 1500 × 2481 | [ボード](../screens/flows/jShare.webp) |
| flow-recover | `T1VsL` | 1500 × 1451 | [ボード](../screens/flows/jRecover.webp) |
| flow-packages | `gYcCR` | 1500 × 1790 | [ボード](../screens/flows/packages.webp) |
| flow-overview | `G6wTlG` | 1500 × 1110 | [ボード](../screens/flows-all.webp) |
| item-hl-blobox | `R0sdH` | 1440 × 1116 | [実寸](../screens/pages/browse/itemBlobox.webp) |
| item-download-retry | `cLDrd` | 1440 × 1116 | [実寸](../screens/pages/states/downloadRetry.webp) |
| item-download-started | `V7Teez` | 1440 × 1116 | [実寸](../screens/pages/states/downloadStarted.webp) |
| tools-filter-software | `ZjINw` | 1440 × 900 | [実寸](../screens/pages/browse/filterBySoftware.webp) |
| tools-author-search | `tsolc` | 1440 × 900 | [実寸](../screens/pages/browse/searchByAuthor.webp) |
| item-compat-vs-unavailable | `bcwQU` | 1440 × 900 | [実寸](../screens/pages/browse/compatibilityStates.webp) |
| shared-link-unfiltered | `q7kq6` | 1440 × 1116 | [実寸](../screens/pages/browse/sharedLink.webp) |
| share-copied-mobile | `C8gBq` | 390 × 844 | [実寸](../screens/pages/mobile/shareCopied.webp) |
| share-copy-fallback-mobile | `jrjSw` | 390 × 844 | [実寸](../screens/pages/mobile/shareCopyFallback.webp) |
| tablet-item | `nCqyl` | 834 × 1000 | [実寸](../screens/pages/tablet/item.webp) |
| tablet-home | `oCCtu` | 834 × 1112 | [実寸](../screens/pages/tablet/home.webp) |
| introduction-duplicate | `OsfLK` | 1440 × 1100 | [実寸](../screens/pages/submission/introductionDuplicate.webp) |
| introduction-new | `joZY0` | 1440 × 1040 | [実寸](../screens/pages/submission/introductionNew.webp) |
| introduction-link-only | `NfX5r` | 1440 × 900 | [実寸](../screens/pages/submission/introduction.webp) |
| redistribution-permission | `A3zn5` | 1440 × 1100 | [実寸](../screens/pages/submission/redistribution.webp) |
| version-evidence | `jcOOD` | 1440 × 900 | [実寸](../screens/pages/submission/versionEvidence.webp) |
| distribution-preview | `j7TgA` | 1440 × 1000 | [実寸](../screens/pages/submission/distribution.webp) |
| audit-receipt | `X4G71N` | 1440 × 900 | [実寸](../screens/pages/submission/auditReceipt.webp) |
| rights-entry | `RkESg` | 1440 × 900 | [実寸](../screens/pages/rights/entry.webp) |
| rights-claim | `bSQQ6` | 1440 × 1000 | [実寸](../screens/pages/rights/claim.webp) |
| rights-claim-receipt | `fU9Uf` | 1440 × 900 | [実寸](../screens/pages/rights/claimReceipt.webp) |
| rights-hold | `Me2IY` | 1440 × 900 | [実寸](../screens/pages/rights/hold.webp) |
| rights-outcome | `eroa2` | 1440 × 900 | [実寸](../screens/pages/rights/outcome.webp) |
| rights-history | `LOUmY` | 1440 × 900 | [実寸](../screens/pages/rights/history.webp) |
| env-installed | `yJpYM` | 1440 × 900 | [実寸](../screens/pages/env/installed.webp) |
| env-update | `jhBNH` | 1440 × 900 | [実寸](../screens/pages/env/installUpdate.webp) |
| env-export-definition | `YiHwx` | 1440 × 900 | [実寸](../screens/pages/env/exportDefinition.webp) |
| env-second-pc-compare | `TlMKV` | 1440 × 1000 | [実寸](../screens/pages/env/compare.webp) |
| env-install-preview | `rmEdV` | 1440 × 1000 | [実寸](../screens/pages/env/installPreview.webp) |
| env-project-conflict | `SQwxy` | 1440 × 1000 | [実寸](../screens/pages/env/projectConflict.webp) |
| env-external-installer | `Em3NA` | 1440 × 900 | [実寸](../screens/pages/env/installer.webp) |
| panel-offline-fade | `p8GXdQ` | 1440 × 1100 | [実寸](../screens/panel/offlineFade.webp) |
| panel-local-ffx | `cAzWF` | 2820 × 960 | [実寸](../screens/panel/localFfx.webp) |
| panel-cep-library | `H0lOQQ` | 2820 × 1820 | [実寸](../screens/panel/cepLibrary.webp) |
| spec-capability | `wyzfj` | 1440 × 1100 | [ボード](../screens/flows/spec/capability.webp) |
| spec-definitions | `N0bD9` | 1440 × 1100 | [ボード](../screens/flows/spec/definitions.webp) |
| spec-legal | `j2SNhw` | 1440 × 960 | [ボード](../screens/flows/spec/legal.webp) |
| spec-notifications | `Q9TPy` | 1440 × 980 | [ボード](../screens/flows/spec/notifications.webp) |
| flow-discover | `kiqgc` | 8100 × 2540 | [ボード](../screens/flows/sharing/discover.webp) |
| flow-submission | `E4prO9` | 6400 × 3780 | [ボード](../screens/flows/sharing/submission.webp) |
| flow-rights | `IMbaU` | 4800 × 3710 | [ボード](../screens/flows/sharing/rights.webp) |
| flow-environment | `qI2Ye` | 6400 × 2520 | [ボード](../screens/flows/sharing/env.webp) |

## 追加案（W/P/R/E/A/S）から現在の画面への対応

編集するのは [ty-plus.pen](../ty-plus.pen) だけです。既存画面と役割が同じ場合は既存 ID を残し、試作だけにあった操作は独立した状態として移しました。左列は統合前の識別子です。

| 追加案 | 現在の ID | 状態 |
| --- | --- | --- |
| W-01 `B1fwD` 検索と作品棚 | `lRgMg`, `NHDuc` | 既存 Home を直接改修。目的・作者・ソフト・原典で探す検索と実作品 1 件（Work Area）の棚に差し替え。HL_Blobox は掲載せず設計例の詳細のみ。AE の製品紹介は `WJJmC` に集約 |
| W-02 検索と絞り込み | `FRZMM`, `aE4Ct` | 既存ツール画面に統合。目的・作品名・作者・原典で検索し、ソフトは任意条件 |
| W-03 `ZjINw` ソフトで絞る | `ZjINw` | 移設。AviUtl2 を選んだ状態の一覧 |
| W-04 `tsolc` 作者で探す | `tsolc` | 移設。作者名で探して作者ページへ進む状態 |
| W-05 `nRqP0` 空・オフライン・復帰 | `tEFll`, `YUwNL`, `Pv1Gz` | 既存の 3 状態画面に統合。入力条件を保持したまま復帰する |
| W-06 `UM4PI` 作品詳細 | `ndNHn` | 既存詳細を改修。訂正・管理申請・無断転載の申立てを追加 |
| W-07 `A0G8Xg` HL_Blobox 詳細 | `R0sdH` | `ndNHn` から派生した新規画面。原典リンクのみ・未掲載・未検証の設計例 |
| W-08 `q7kq6` 共有 URL | `q7kq6` | 移設。共有リンクは閲覧側の絞り込みを持たない |
| W-09 `bcwQU` 互換性 vs 提供停止 | `bcwQU` | 移設。未確認と提供停止を別の表示に分ける |
| W-10/11 モバイル | `IdFwd`, `mRG0s`, `N0DrnH` | 既存の 390 px 画面を改修。共有コピー成否は `C8gBq`, `jrjSw` |
| W-12 共有コピー成否 | `C8gBq`, `jrjSw` | 移設。`N0DrnH` と同じ 390 px 構成 |
| W-13/14 タブレット | `nCqyl`, `oCCtu` | 移設。834 px 幅の詳細とホーム |
| W-15〜18 規約・ドキュメント・404 | `E3BOW`, `QbOz7`, `yiLwQ`, `i0xsLN`, `Q1cMV`, `vbn4F` | 既存画面を使用。Docs・Support・404・規約類はそのまま |
| P-01/01a/01b 投稿者認証 | `KVHUO`, `md9Ji` | 既存画面に統合。認証は投稿者のみ |
| P-02 ZIP / GitHub Release | `GKQ1Z`, `ju6gt`, `SneIF` | 既存画面に統合。自分の作品・第三者紹介・再配布の入口は `GKQ1Z` |
| P-02b `wjDC7` 公開前プレビュー | `K0SBm7` | 廃止。`K0SBm7` が `lQYzr` を参照する既存構成を正とする |
| P-03a/b/c 第三者紹介 | `OsfLK`, `joZY0`, `NfX5r` | 移設。匿名・原典 URL 起点。`NfX5r` は本体を含まないリンクのみの紹介 |
| P-04 再配布の許諾 | `A3zn5` | 移設。架空例 Frame Trace 1.0.2 は同梱物・クレジット・無改変の許諾あり、1.0.3 は証拠なしでリンクのみ |
| P-05 版ごとの証拠 | `jcOOD` | 移設。許諾は版をまたいで継承しない |
| P-06 公開=ログアウト一致 | `j7TgA` | 移設。プレビューと公開詳細は `M4ief` を共有 |
| P-07 監査レシート | `X4G71N` | 移設。投稿者だけが見る非公開の受付 |
| P-08/09 復旧・管理 | `b8hvaj`, `nOUHj`, `RY5qp`, `fviYh` | 既存画面に統合。保留状態は `nOUHj` の行に追加、一覧 `S76p9` は廃止 |
| R-01〜06 権利者の窓口 | `RkESg`, `bSQQ6`, `fU9Uf`, `Me2IY`, `eroa2`, `LOUmY` | 移設。申立て→受付→保留→復帰/撤回→履歴 |
| E-01〜07 制作環境 | `yJpYM`, `jhBNH`, `YiHwx`, `TlMKV`, `rmEdV`, `SQwxy`, `Em3NA` | 移設。環境管理は独立した任意の機能 |
| A-01/02 AE LP・導入 | `WJJmC`, `r0LAEe` | 既存の AE 製品ページを使用 |
| A-03/04/05 パネル内の操作 | `p8GXdQ`, `cAzWF`, `H0lOQQ` | Panel ページに移設 |
| A-06 `Q2u6L` パネル幅比較 | `jBRxY` | [240・360・600 px のドック](native.md)は共通の作業面を参照するため、比較専用の作業面は廃止 |
| S-01 `O9Lxel` ジャーニー | `G6wTlG` | 廃止。名前つきの完了状態は `G6wTlG` に統合 |
| S-02〜04,06 仕様 | `wyzfj`, `N0bD9`, `j2SNhw`, `Q9TPy` | Flows ページに移設 |
| S-05 `fVbqx` 寸法 | `Kz1zD` | 廃止。有効な寸法は `Kz1zD` に統合 |
| S-07 `bgQhU` 索引 | [画面と部品の行き先](#画面と部品の行き先) | Pen 内の別索引を廃止し、この台帳に統合 |

### 共通部品の編集先

| 変更するもの | Pen で編集する場所 | 反映先 |
| --- | --- | --- |
| パンくず | `SZ5Eq`（Web / Breadcrumb）。親ページと現在のページを `/` で区切る | 作品詳細、パッケージ管理、版の編集とモバイル版で共有。下書きでは作品名だけを差し替える。ページ末尾の戻るリンクは対象外 |
| ナビゲーションと検索欄 | `XdJFi` 内の `pXIVP`。検索欄の案内は `Wfujx` | 日本語版 `ucEEN` は文言を上書き。メニューに畳む幅では `MubER` |
| 作品カード | `RYe5w`。図は Work Area が `H0ebk`、HL_Blobox が `m9MenX` | トップと一覧。作品ごとに作者、版、入手先を切り替える |
| 申立てとリンク共有 | `ndNHn` 内の権利者向け操作 `t7U1kB` と共有 `v5HbR7` | `R0sdH` でも同じ部品を参照。取得先は各作品の詳細で指定 |
| 作品の取得・版情報 | `xgfW8`（Work Area · facts）。ファイル名・取得ボタン・作者・公開・版・条件・対応ソフトを一括で編集 | `ndNHn` は既定値、`R0sdH` は原典リンクのみの値で参照。ダウンロード状態 `cLDrd`・`V7Teez` は `ndNHn` の参照に状態オーバーレイを重ねる |
| フォーム | ボタン `IG8G0`、入力 `G3gEX` | ラベルと値は各フォームで指定し、証拠と連絡先は公開詳細に渡さない |
| 掲載の入力 | 関係 `Cx45K`、取得元 `ZFQXg`、manifest 読み取り `jrQCk`、掲載条件 `ZJIfm`、版履歴 `OG7Cc` | `GKQ1Z`・`O9tTN`・`SneIF`・`ju6gt`・`RY5qp` と参照する全画面。版履歴の版・日付・状態は `mC7K6`・`WD12T` で上書き |
| 版の編集画面 | `jW5CZ` が版履歴 `OG7Cc` と取得元 `ZFQXg` をそのまま使います。`OG7Cc` は `RY5qp` と `jW5CZ` で共有、`ZFQXg` は新規掲載と版の追加で共有。`d1e5q` は差が解けないため確認手前で止まり、公開操作を持ちません | `jW5CZ` を参照する `d1e5q`・`uEIos`・`HiT3m`・`f4Nhyq` |
| 公開前後の表示 | 本人投稿は `lQYzr`、第三者の再配布は `M4ief`、原典紹介は `M4ief` を参照する `Shci9` | `K0SBm7`、`j7TgA`、`NfX5r`。紹介だけの版にはダウンロードを出さない |

再オープン後、探索・掲載・申立て・環境の各ボードで、参照先と同じ幅・高さで画面が収まることを確認しました。ボード側で編集するのは順序と説明です。画面の内容は参照先で直します。

検索失敗は [YUwNL](../screens/pages/states/toolsOffline.webp) で編集します。一覧の `POlct` と復旧図の `cssSY` はこの画面を参照します。公開できない作品の表示は [z5CiaK](../screens/pages/creator/unavailable.webp) が編集先で、`JPx9M` は復旧図での表示箇所です。パネルの外観設定 `kmSCn` は[制作パネルの索引](../observed/panel.md)に集約しました。

## 先頭画像の集約

全体が初期表示に収まる画面は「実寸」から開けます。「先頭」と「全長」がある場合は、スクロール前に見える範囲と、その下の操作を比較できます。
