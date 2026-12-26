# ty-plus v0.14.0 候補 e3ca84d0 の受入記録

2026-12-25 JST。Stable v0.14.0 の候補は `release-0-14-0` の `e3ca84d0b29bd8d917fd3080485a08403a470414`。通常 ZIP の更新が公開済みパッケージのマニフェストを引き継ぐように修正した。[候補コミット](https://github.com/ido-bata/ty-plus/commit/e3ca84d0b29bd8d917fd3080485a08403a470414) · [修正 #1073](https://github.com/ido-bata/ty-plus/pull/1073) · [候補の CI](https://github.com/ido-bata/ty-plus/actions/runs/51775203457)

**公開判定は保留。** 認証済みブラウザでの投稿操作、両 OS の AE 実機操作、費用条件の確認が残る。[公開判定 #1057](https://github.com/ido-bata/ty-plus/issues/1057#issuecomment-8062863518) · [Web 受入 #1025](https://github.com/ido-bata/ty-plus/issues/1025) · [AE 受入 #888](https://github.com/ido-bata/ty-plus/issues/888) · [公開用 Draft PR #1070](https://github.com/ido-bata/ty-plus/pull/1070)

## 署名済み配布物

両 OS の配布 manifest で `sourceCommit=e3ca84d0b29bd8d917fd3080485a08403a470414`、`releaseVersion=0.14.0`、`channel=stable`、`trustMode=release` を確認した。ZIP の整合性、ZXP の署名、同梱 worker の SHA-256 を検証した。

| 配布ファイル | バイト数 | SHA-256 |
| --- | ---: | --- |
| `ty-plus-v0.14.0-windows.zxp` | 11,868,752 | `a4ce14be8b2f06159f4eb442a5e1348d18f66be2c4993c9c460b77b2a70ceb17` |
| `ty-plus-v0.14.0-windows.zip` | 11,855,843 | `17964c2e330e2c9619967ee93b5d9c29b77c3a88e237245bcfeb7fc77eedb373` |
| `ty-plus-v0.14.0-windows-release-manifest.json` | 597 | `630ba47e875478b59dcd5a6e2454e6bd81eb1d7efec3c10a743b9209d012e3ad` |
| `ty-plus-v0.14.0-macos.zxp` | 15,114,968 | `4042e044aff696efad04c061888f2bb903645fb2c697cf36230b0eeb3839b9bd` |
| `ty-plus-v0.14.0-macos.zip` | 15,105,968 | `3730ebbb6cf30b1403a73f8bc0ee84adb225618bf298934048074008a688dfc7` |
| `ty-plus-v0.14.0-macos-release-manifest.json` | 593 | `65a9361fb016d369da5ac74e1b45509ee5fe6b2f3dbbd83f16b7f79b72a73397` |

ZXP は両 OS とも継続配布用の自己署名証明書で署名済み。macOS の arm64・x86_64 worker は Developer ID 署名の厳密検査に合格した。Gatekeeper は `Unnotarized Developer ID` と判定。Windows x64 worker は Authenticode 未署名。ホストの設定や隔離属性によって起動が拒否される場合がある。[署名方針](../adr/ADR-0003.md)

## #1025 の Web 受入

| 面 | preview の稼働中 version ID（各 100%） | 本番の現況 |
| --- | --- | --- |
| [Web](https://ty-plus-web-preview.rebuild-up-up.workers.dev/) | `7e6fd3ed-9084-4893-a57c-03e98006aaf7`、候補 SHA | [旧版](https://ty-plus-web.rebuild-up-up.workers.dev/) `9122d9a2-046b-422b-adbd-e6548cfa99d5`、source `af6cf1dc90449b42e048feb20db926d97e85919e` |
| [Publisher](https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev/health) | `cb146698-2b31-40c6-b6a2-eab5d6806fb1`、候補 SHA | `e25ff8e5-12e4-44fa-a531-46a151176807`、source 注釈なし |
| [公式カタログ](https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev/health) | `cd543441-599f-46a6-a3b6-7ea8e27d45fd`、先行候補で配備 | [本番 health](https://ty-plus-catalog.ty-plus-catalog.workers.dev/health) は 404、稼働中 version なし |

Web の source SHA は公開ファイルから照合した。公式カタログを候補 SHA から再ビルドし、稼働中の版に使った出力と比較した。manifest の生成時刻を除き、bundle・設定・配信ファイルは一致した。[preview のソース証明](https://ty-plus-web-preview.rebuild-up-up.workers.dev/deploy-info.json)

- **PASS**。実ブラウザで公式 `work-area` の詳細を開き、revision 1 の `fit-selection.jsx` を匿名で同一オリジンから保存した。2,541 バイト、SHA-256 `00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98` が配信 descriptor と原本に一致した。旧 revision と raw manifest は HTTP 404。[公式詳細](https://ty-plus-web-preview.rebuild-up-up.workers.dev/catalog/work-area)
- **PASS**。未認証の `/auth/v1/me` と ZIP 更新用 manifest の取得は HTTP 401。state のない GitHub callback は `invalid_state` へリダイレクトし、認証開始時の一時 cookie は `__Host-`、`Secure`、`HttpOnly`、`SameSite=Lax`、`Path=/`。通常 ZIP の更新、所有者・権限の確認と拒否、公開済み manifest の引き継ぎを含むローカルの対象テスト95件が成功した。preview D1 の `0004` を適用した際の行数比較と復元結果は先行候補の記録に掲載した。[修正の CI](https://github.com/ido-bata/ty-plus/actions/runs/51774532197) · [D1 の記録](release-candidate-0-14-0-7a01dc55.md)
- **BLOCKED**。GitHub の同意画面には到達済み。認証済み callback、セッションとログアウト、通常 ZIP と GitHub Release 同期の投稿・更新・撤回、B2 回収は未実施。候補で公開した試験 contentId はない。確認用 ZIP と既存の Release fixture は準備済み。[先行候補の実 API 記録](catalog-publishing-preview-0-14-0.md)
- **NOT RUN**。Google の実認証。本番用 OAuth クライアントと callback を登録し、Infisical からの取得と本番 Publisher の dry-run に合格した。Google の設定対象は本番。
- **一部確認**。Catalog 専用アカウントは Workers Free で支払い方法の登録なし。既存 Web の共有アカウントは Workers Paid。B2 の日次 $0 Data Cap の現在値は管理者ログイン待ち。preview は既存 Worker に `--provision=false` で配備した。Catalog の preview・production API トークンは 2026-12-27 23:59:59 JST に失効する。

## #888 の AE 実機受入

- **PASS（両 OS の保留中の更新）**。公開済み v0.13.1 の ZIP と当該候補の ZIP の SHA-256 を照合した。Windows 実機と macOS の隔離領域で、v0.13.1 worker 起動時に展開済みの v0.14.0 が有効になった。保留情報は消え、旧版のバックアップと旧 worker が残った。試験用の設定・プリセット・ワークスペースの3ファイルは更新前後で一致し、新しい worker はインストール用ロックを取得・解放できた。
- **PASS（両 OS の worker による取得と整合性検査）**。候補 ZIP と release-trust worker の SHA-256 を照合し、隔離領域から worker を起動した。公開 URL を直接指定して preview の公式 JSX を取得し、保存した 2,541 バイトの SHA-256 が配信 descriptor と一致した。期待 digest を変えた再取得は `internal_error` で拒否され、保存済みファイルは同一だった。試験した worker の SHA-256 は Windows `f959d09b680132179da2e1cbe7f24d24b9e36b7176a7efbab54cb1800d30d00b`、macOS `6c7a597f9624f9b034b5ac380b8334bc467bbb5fee0e8a3d4878c07ef903a612`。
- **本番の配信待ち**。両 OS の同じ worker で製品設定の本番カタログを検索した。検索リクエストは成功し、公式 `work-area` は結果に現れなかった。UC-F01 の検索から取得・実行までを確認できるのは、本番公式カタログの配信開始後。
- **BLOCKED（AE の GUI）**。macOS の Cua Driver は共有デーモンで、検証用 AE とその補助プロセスを期限付きの専用経路に収容できない。Windows の検証機では After Effects 2027 と SSH の疎通を確認した。使用できる認定済み GUI ドライバがない。
- **NOT RUN**。署名済み ZXP の通常導入、AE パネルからの更新とユーザーデータの読み戻し、UC-J02、UC-F01 の匿名取得・AE 上での実行。旧版の開発ビルドの結果は参考記録。候補の匿名オンライン操作には本番公式カタログの配信が必要。[先行候補の記録](release-candidate-0-14-0-7a01dc55.md)

## 正式公開と復旧

2026-12-25 20:28 JST の本番事前確認では、候補 SHA から公式カタログ、Publisher、Web の本番用 Build Output を生成し、3 件とも `cf deploy --prebuilt --mode production --provision=false --dry-run` に合格した。Publisher の GitHub・Google callback は本番 Web に揃っており、認証と B2 の秘密値は secret binding として宣言した。Web と Publisher の稼働中 version は上表のとおり。

本番 D1 は読み取り専用で確認した。適用済みは `0001_auth.sql` と `0002_dynamic_catalog.sql`。作者・プロフィール・セッション・投稿・通報は各 0 件。公開中の重複 contentId と所有者のいない行は 0 件。現行 schema に `github_user_id` があり、`0003` の `state_version` 列は未適用。Time Travel の現時点の復元点を取得できた。実際の切り替え時は書き込みを停止してから復元点を採り直す。

1. preview の GitHub 認証と投稿操作、B2 の費用上限、両 OS での AE 通常導入・更新とローカル操作を確認する。正式公開の承認を求める候補 SHA を固定し、Google 実認証と UC-F01 が本番切り替え直後の受入に残ることを明記する。作業直前に API トークンの権限・期限を確認する。
2. 承認後に #1070 を `main` にマージし、候補とマージ後のツリーを照合する。タグが指すマージ SHA から両 OS の配布物を生成し、署名と SHA-256 を再監査する。[配布手順](../operations/release-runbook.md)
3. 本番の書き込み停止後に既存 Worker version と D1 Time Travel の復元点を記録する。公式カタログ、D1 `0003`・`0004`、Publisher、Web の順に切り替える。本番の匿名閲覧、Google と GitHub のログイン、許可済みの投稿・更新・撤回、署名済み候補を使う UC-F01 を確認してから GitHub Release を公開する。公開後に配布物を再取得し、manifest と照合する。[配備・復旧手順](../architecture/catalog/deploy.md)
4. 障害時は書き込みを停止する。旧 schema の Publisher へ戻す場合は、記録した Web・Publisher の version と D1 の復元点をセットで使う。切り替え後の書き込みがあるときは前進修正を優先する。D1 の復元後に B2 の実ファイルと digest を照合する。公式カタログに復元先がない場合は公式ルートを停止する。配布開始後の不具合は当該版を更新対象から外し、修正版を別バージョンとして配布する。
