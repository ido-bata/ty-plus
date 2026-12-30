# 公開ページと管理画面の比較

[比較の条件](README.md) ｜ [Web](web.md) ｜ [CEP](cep.md) ｜ [Native](native.md) ｜ [通知と復帰](routing.md)

公開列は ty-plus.cc から転送された本番環境、release 列はローカル描画です。英語、1440 × 900、倍率 1。全長は同じ幅で縦に延長しています。管理画面の本人情報と投稿はローカルの試験応答です。操作後のフォームはその位置までスクロールしています。

| 入口・状態 | 公開 | release | 提案・Pen ID | 操作と変更理由 |
| --- | --- | --- | --- | --- |
| `/` home | [先頭](../observed/web/home.webp) / [全長](../observed/web/home-full.webp) | [先頭](../observed/release/home.webp) / [全長](../observed/routes/home-full.webp) | [`lRgMg`](../screens/viewport/home.webp) / [全長](../screens/pages/home.webp) | 検索と作品棚を先頭に置く。本体の入手先と再利用の例はその下に残す。 |
| `/features` features | [先頭](../observed/web/features.webp) | [先頭](../observed/release/features.webp) | [`WJJmC`](../screens/viewport/utility/features.webp) / [全長](../screens/pages/utility/features.webp) | 統合：機能名を覚える前に、制作例から該当手順へ。 |
| `/download` download | [先頭](../observed/web/download.webp) / [全長](../observed/web/download-full.webp) | [先頭](../observed/release/download.webp) | [`r0LAEe`](../screens/viewport/getTyPlus.webp) / [全長](../screens/pages/getTyPlus.webp) | 移動：端末の選択から配布物と起動の確認へ。常設ナビの二重導線は廃止。 |
| `/changelog` changelog | [先頭](../observed/web/changelog.webp) | [先頭](../observed/release/changelog.webp) | [`Uvv04`](../screens/viewport/utility/changelog.webp) / [全長](../screens/pages/utility/changelog.webp) | 維持：変更点を確認してから導入判断に戻る。 |
| `/docs` docs | [先頭](../observed/web/docs.webp) / [全長](../observed/web/docs-full.webp) | [先頭](../observed/release/docs.webp) / [全長](../observed/routes/docs-full.webp) | [`E3BOW`](../screens/viewport/docs.webp) / [全長](../screens/pages/docs.webp) | 移動：読み物に行長の上限を設け、作業別に移動。 |
| `/support` support | [先頭](../observed/web/support.webp) / [全長](../observed/web/support-full.webp) | [先頭](../observed/release/support.webp) | [`QbOz7`](../screens/viewport/support.webp) / [全長](../screens/pages/support.webp) | 統合：症状を選び、同じ操作を再試行。失敗が続く場合だけ報告。 |
| `/catalog` catalog | [先頭](../observed/catalog/results.webp) | [先頭](../observed/release/catalog.webp) | [`aE4Ct`](../screens/viewport/tools.webp) / [全長](../screens/pages/tools.webp) | 維持：公開 1 件。名称から詳細へ。空の列や架空の人気順を作らない。 |
| `/catalog/work-area` workarea | [先頭](../observed/catalog/workarea.webp) / [全長](../observed/catalog/workarea-full.webp) | [先頭](../observed/release/workarea.webp) / [全長](../observed/routes/workarea-full.webp) | [`ndNHn`](../screens/viewport/itemWorkArea.webp) / [全長](../screens/pages/itemWorkArea.webp) | 移動：選択区間と取得先を並置。単体 JSX にパネル導入を求めない。 |
| `/privacy` privacy | [先頭](../observed/legal/privacy.webp) | [先頭](../observed/routes/privacy.webp) | [`i0xsLN`](../screens/viewport/utility/privacy.webp) / [全長](../screens/pages/utility/privacy.webp) | 維持：個人情報の扱いを確認して直前の画面に戻る。 |
| `/terms` terms | [先頭](../observed/legal/terms.webp) | [先頭](../observed/routes/terms.webp) | [`Q1cMV`](../screens/viewport/utility/terms.webp) / [全長](../screens/pages/utility/terms.webp) | 維持：認証前に利用条件を確認。 |
| `/submission` submission | [先頭](../observed/legal/submission.webp) | [先頭](../observed/routes/submission.webp) | [`vbn4F`](../screens/viewport/utility/submission.webp) / [全長](../screens/pages/utility/submission.webp) | 維持：権利を確認して投稿に戻る。 |
| `/catalog?q=work` search | [先頭](../observed/catalog/search.webp) | [先頭](../observed/routes/search.webp) | [`FRZMM`](../screens/pages/browse/search.webp) | 維持：work で 1 件。戻るときに検索語と位置を復元。 |
| `/catalog?q=zz-evidence-zz` noresults | [先頭](../observed/catalog/noresults.webp) | [先頭](../observed/routes/noresults.webp) | [`tEFll`](../screens/viewport/states/toolsEmpty.webp) / [全長](../screens/pages/states/toolsEmpty.webp) | 維持：通信成功で 0 件。条件を解除する。検索語は環境別。 |
| `/catalog/no-evidence-item` missing | [先頭](../observed/catalog/missing.webp) | [先頭](../observed/routes/missing.webp) | [`z5CiaK`](../screens/viewport/review/unavailable.webp) / [全長](../screens/pages/creator/unavailable.webp) | 統合：不存在、下書き、撤回を公開側で区別しない。 |
| `/catalog` catalog-error | — | [先頭](../observed/routes/catalog-error.webp) | [`YUwNL`](../screens/viewport/states/toolsOffline.webp) / [全長](../screens/pages/states/toolsOffline.webp) | 維持：未取得を 0 件と扱わず、同じ条件で再試行。 |
| `/dashboard` anonymous | [先頭](../observed/legal/dashboard.webp) | [先頭](../observed/account/anonymous.webp) | [`KVHUO`](../screens/viewport/creator/dashboardSignIn.webp) / [全長](../screens/pages/system/dashboardSignIn.webp) | 移動：認証は管理と投稿の入口だけ。公開情報の取得は匿名。 |
| `/dashboard` sessionwait | — | [先頭](../observed/account/sessionwait.webp) | [`YyVOZ`](../screens/pages/account/pending.webp) | 維持：認証確認中は管理対象を出さない。 |
| `/dashboard` sessionerror | — | [先頭](../observed/account/sessionerror.webp) | [`DRH1o`](../screens/pages/account/session-error.webp) | 移動：確認できないときは再試行。ログアウトとは判定しない。 |
| `/dashboard` expired | — | [先頭](../observed/account/expired.webp) | [`r21MxU`](../screens/pages/account/expired.webp) | 維持：期限切れで一覧を隠し、再認証する。 |
| `/dashboard` empty | — | [先頭](../observed/account/empty.webp) | [`quOMG`](../screens/pages/account/empty.webp) | 移動：初回だけ空の一覧から新規投稿へ。 |
| `/dashboard` listerror | — | [先頭](../observed/account/listerror.webp) | [`WoAG5`](../screens/pages/account/list-error.webp) | 提案：同一セッションで直前の成功結果がある場合だけ残す。取得前は再試行のみ。 |
| `/dashboard` signedin | — | [先頭](../observed/account/signedin.webp) / [全長](../observed/account/dashboard-full.webp) | [`KoELf` 比較](../screens/comparison/dashboard.webp) / [`b8hvaj` 5 件の設計例](../screens/pages/system/dashboard.webp) | 比較は左が実装、右が同じ試験用 2 件の設計。作品名・状態・版・更新日を一覧で比べる。 |
| `/dashboard` logout | — | [先頭](../observed/account/logout.webp) | [`n3ojW`](../screens/pages/account/signout-error.webp) | 移動：失敗しても本人表示を残し、サインアウトを再試行。 |
| `/dashboard` zip | — | [操作後](../observed/publisher/zip.webp) | [`GKQ1Z`](../screens/viewport/creator/publish.webp) / [全長](../screens/pages/publish.webp) | 移動：新規投稿を管理から分離。対応環境は選択式。作例は別データ。 |
| `/dashboard` github | — | [操作後](../observed/publisher/github.webp) | [`ju6gt`](../screens/viewport/review/github.webp) / [全長](../screens/pages/creator/github.webp) | 維持：公開元を選択し、リポジトリと任意のタグを確認。 |
| `/dashboard` change | — | [先頭](../observed/publisher/change.webp) | [`RY5qp`](../screens/viewport/creator/manage.webp) / [全長](../screens/pages/manage.webp) | 一覧で対象を開き、現在の版と公開リンクを確認する。新版の作成と旧版の提供停止は版の履歴から行う。 |
| `/dashboard` revoke | — | [先頭](../observed/publisher/revoke.webp) | [`fviYh`](../screens/viewport/review/revoke.webp) / [全長](../screens/pages/creator/revoke.webp) | 維持：選んだ作品への影響を確認し、取り消せば元の詳細へ。作例は別データ。 |

日本語・390 × 844 の設計：[home-ja](../screens/pages/mobile/home-ja.webp) / [docs-ja](../screens/pages/mobile/docs-ja.webp)。実装全長：[home-ja](../observed/release/home-ja.webp) / [docs-ja](../observed/release/docs-ja.webp)。

[提案の全長と操作後の索引](../ledger/web.md)。実装にない多数の作品、公開前プレビュー、競合後の再送などは設計例であり、実サービスの記録ではありません。
