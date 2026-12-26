# ty-plus v0.14.0 候補 7a01dc55 の受入記録

2026-12-25 JST。対象は Stable v0.14.0 の先行候補 [`7a01dc55b009446617dbccfdf85a688eb81d5141`](https://github.com/ido-bata/ty-plus/commit/7a01dc55b009446617dbccfdf85a688eb81d5141)。[現行候補の受入記録](release-candidate-0-14-0-e3ca84d0.md)

**公開判定は保留。** 認証後の投稿・撤回、両 OS での AE 実機操作、無料運用条件の確認が残る。[公開判定 #1057](https://github.com/ido-bata/ty-plus/issues/1057#issuecomment-8062863518) · [Web 受入 #1025](https://github.com/ido-bata/ty-plus/issues/1025) · [AE 受入 #888](https://github.com/ido-bata/ty-plus/issues/888) · [公開用 Draft PR #1070](https://github.com/ido-bata/ty-plus/pull/1070)

## 配布物と署名

両 OS の manifest は同じ source SHA、`releaseVersion=0.14.0`、`channel=stable`、`trustMode=release` を記録している。ZXP の署名と ZIP の整合性、同梱 worker と manifest の SHA-256 の一致を確認した。

| 配布ファイル | バイト数 | SHA-256 |
| --- | ---: | --- |
| `ty-plus-v0.14.0-windows.zxp` | 11,868,756 | `03b02f3cebe99dcbc069a1b55cc5d166ebe870f64cb5762c553a9eee40fb1d68` |
| `ty-plus-v0.14.0-windows.zip` | 11,855,845 | `98bd0c0498020895d3278219880b20e080a1f7b40dba63a54510e547a558aab7` |
| `ty-plus-v0.14.0-windows-release-manifest.json` | 597 | `022d9d010f89f17e568fbf7a01ce8a091d92e7011e2b58b28f681c46cb4949d1` |
| `ty-plus-v0.14.0-macos.zxp` | 15,114,954 | `7befdcad89b40bc08c0336e701b1d761d1e0c0f3ddc361e570f62182aaa49b29` |
| `ty-plus-v0.14.0-macos.zip` | 15,105,939 | `5a8edcfae59fee092d485d4fdeaa6dcfc74a29068121bddae41f73e86ddcd0ba` |
| `ty-plus-v0.14.0-macos-release-manifest.json` | 593 | `d6d0b4355b072b9ad47119fc490f2986f005500d61430fca7df441851f2e22af` |

- **PASS**。ZXP は両 OS とも継続配布用の自己署名証明書で署名済み。macOS の arm64・x86_64 worker は Developer ID 署名の厳密検証に合格した。Gatekeeper の直接評価は `Unnotarized Developer ID`。Windows x64 worker は Authenticode 未署名。利用者に影響する制約は [リリースノート](../operations/release-notes/0.14.0.md) と [署名方針](../adr/ADR-0003.md) に記載している。
- **PASS**。候補 SHA のブランチ CI と Draft PR の CI は成功。本記録の native OS の結果は別途実測。候補 SHA のローカル対象テストは 125/125、#1071 の native online テストは 20/20。[ブランチ CI](https://github.com/ido-bata/ty-plus/actions/runs/51770905275) · [Draft PR CI](https://github.com/ido-bata/ty-plus/actions/runs/51770916086)

## Web とカタログの受入

| 面 | preview の稼働中 version ID（各 100%） | 本番の現況 |
| --- | --- | --- |
| [Web](https://ty-plus-web-preview.rebuild-up-up.workers.dev/) | `09a2f881-f650-4569-98cc-cdb742680af9` | `9122d9a2-046b-422b-adbd-e6548cfa99d5`、source `af6cf1dc90449b42e048feb20db926d97e85919e`。[稼働中の本番 Web](https://ty-plus-web.rebuild-up-up.workers.dev/) |
| [Publisher](https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev/health) | `090954a7-b847-4fcb-a714-172cd073fbee` | `e25ff8e5-12e4-44fa-a531-46a151176807` |
| [公式カタログ](https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev/health) | `cd543441-599f-46a6-a3b6-7ea8e27d45fd` | 稼働中の version 0 件、[本番 health](https://ty-plus-catalog.ty-plus-catalog.workers.dev/health) は 404 |

preview の 3 Worker は候補 SHA に対応する。公式カタログと Publisher は先行ビルドとソース入力・bundle digest が一致した。Web の source SHA は配備時に生成した公開ファイルから照合した。[preview のソース証明](https://ty-plus-web-preview.rebuild-up-up.workers.dev/deploy-info.json)

| 確認項目 | 結果 |
| --- | --- |
| D1 マイグレーション | **PASS**。preview でバックアップ用の Time Travel 復元点を取得してから `0004_provider_identities.sql` を適用した。適用後も既存の GitHub 作者 2、プロフィール 2、セッション 2、投稿 5、通報 0。所有者のいないプロフィール、セッション、投稿はいずれも 0。ローカルで既存行の保持と復元を試験し、cf CLI のローカル D1 では `0001`〜`0004` の適用を確認した。 |
| 匿名閲覧・公式ファイルの取得 | **PASS**。実ブラウザで contentId `work-area` の公式詳細を開き、revision 1 の `fit-selection.jsx` を同一オリジンから保存した。2,541 バイト、SHA-256 `00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98` が descriptor と原本に一致した。存在しない revision と raw manifest は 404。[公式コンテンツ](https://ty-plus-web-preview.rebuild-up-up.workers.dev/catalog/work-area) |
| GitHub 認証 | **一部 PASS**。実ブラウザで `ty-plus (preview)` のプロフィール読み取り権限の同意画面に到達した。認証開始時の一時 cookie は `__Host-`、`Secure`、`HttpOnly`、`SameSite=Lax`、`Path=/`。認証済み callback、セッション cookie と principal、ログアウト後の 401 は **NOT RUN**。 |
| Google 認証 | **NOT RUN**。本番用クライアントと callback を登録し、デプロイ CLI で設定を取得できることと Publisher の dry-run 成功を確認した。Google を設定した環境は本番のみ。 |
| 反例 | **一部 PASS**。preview HTTP で state が欠落した callback の `invalid_state` と匿名の `/auth/v1/me` の 401 を確認した。他者権限、不正 ZIP、不正 webhook の証跡は自動テスト。候補の実ブラウザでの認可確認は **NOT RUN**。 |
| 投稿・更新・撤回 | **NOT RUN**。通常 ZIP と GitHub Release 同期のいずれも、候補の認証済みダッシュボードでの操作は未実施。候補で新規投稿した試験 contentId と B2 回収結果は未取得。[旧候補の実 API 記録](catalog-publishing-preview-0-14-0.md) |
| 費用 | **一部確認**。Catalog 専用アカウントは Workers Free で支払い方法の登録なし。Web の共有アカウントは既存 Workers Paid。B2 の日次 $0 Data Cap の現在値は **BLOCKED**。preview は既存 Worker へ `--provision=false` で配備した。Catalog の preview・production API トークンの失効は 2026-12-27 23:59:59 JST。 |

## AE 実機の受入

| 確認項目 | 結果 |
| --- | --- |
| 配布 worker の起動 | **PASS**。署名済み候補と同じ manifest の ZIP から取り出した worker を両 OS で実行。隔離ディレクトリのインストール用ロックを取得・解放し、終了コード 0 を確認した。 |
| 保留中の更新の再開 | **PASS**。両 OS の隔離環境で、公開済み v0.13.1 の worker 起動時に、事前に ZIP から展開した候補の配備が完了した。保留情報が消え、旧版バックアップと旧 worker が残り、試験用プリセット・設定・ワークスペースの3ファイルの内容を維持した。切り替え後の候補 worker のロック取得・解放も確認した。 |
| AE による操作 | **BLOCKED**。macOS の Cua Driver は共有デーモンで、AE と付随プロセスの専用経路を確認できなかった。Windows 検証機では AE 2027 `27.0.1` の実行ファイルを確認した。認定 GUI ドライバは確認できなかった。 |
| 通常導入・通常更新・ユーザーデータの読み戻し・匿名取得と実行 | **NOT RUN**。署名済み候補の AE パネル、UC-J02・UC-F01、既存版のダウンロードを含む通常更新は未実施。署名済み候補は本番 Publisher を参照するため、配布構成での匿名オンライン操作には本番公式カタログの到達性が必要。 |

## 正式公開と復旧

1. Web・AE の残りの受入、B2 Cap と Web の費用条件を確認する。正式切り替え直前にトークンの権限と期限を確認し、本人承認の対象 SHA を記録する。
2. 承認後、release PR を `main` へマージし、候補と統合後のツリーを比較する。タグが指すマージ SHA から両 OS の配布物を再生成し、署名と manifest・SHA-256 を照合する。[配布手順](../operations/release-runbook.md)
3. 本番の書き込みを停止し、D1 Time Travel の復元点と既存 Worker version を記録する。公式カタログ → D1 `0003`・`0004` → Publisher → Web の順に切り替え、本番で承認済みの検証を行う。[配備・復旧手順](../architecture/catalog/deploy.md)
4. 障害時は書き込みを停止し、同じスキーマと互換性のある Web・Publisher・D1 の組に戻す。切り替え後に書き込みがある場合はデータを保全して前進修正を優先する。D1 を復元した場合は B2 のファイルと digest を別途照合する。本番の公式カタログは初回配備に失敗した場合、配信ルートを停止する。
5. 正式配布後は GitHub Release から添付物を再取得して照合する。公開物に問題があれば更新対象から外し、修正版を別バージョンで配布する。[稼働中の Stable v0.13.1](https://github.com/ido-bata/ty-plus/releases/tag/v0.13.1)
