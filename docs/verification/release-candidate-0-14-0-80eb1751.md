# ty-plus v0.14.0 候補 80eb1751 の受入記録

2026-12-26 JST。候補は `release-0-14-0` の `80eb17512c12c1a979d3c3f8ecc6da4c9afca297`。Catalog Free への Web 切り替えと、カタログのサーバー描画を Publisher の service binding に接続する修正を統合した。[正本 #1057](https://github.com/ido-bata/ty-plus/issues/1057#issuecomment-8067220563) · [Free Web #1074](https://github.com/ido-bata/ty-plus/pull/1074) · [描画修正 #1075](https://github.com/ido-bata/ty-plus/pull/1075) · [候補 CI](https://github.com/ido-bata/ty-plus/actions/runs/51805891735)

**公開判定は保留。** Google 認証後の Web 投稿、B2 の費用条件、AE パネルでの通常導入・更新・代表操作が残る。[Web #1025](https://github.com/ido-bata/ty-plus/issues/1025) · [AE #888](https://github.com/ido-bata/ty-plus/issues/888) · [公開用 Draft PR #1070](https://github.com/ido-bata/ty-plus/pull/1070)

候補と公開用 Draft PR の CI は成功した。両 OS の native worker ジョブはスキップされ、端末での確認結果は下記に記録した。[公開用 PR の CI](https://github.com/ido-bata/ty-plus/actions/runs/51805902599)

## 配布物

両 OS の manifest は同一の source SHA、`releaseVersion=0.14.0`、`channel=stable`、`trustMode=release` を記録している。両 ZXP の署名、ZIP の整合性、同梱 worker と6ファイルの SHA-256 を照合した。macOS は arm64・x86_64 の Developer ID 署名に合格し、Gatekeeper は `Unnotarized Developer ID` と判定。Windows の worker は Authenticode 未署名。[署名方針](../adr/ADR-0003.md)

| ファイル | SHA-256 |
| --- | --- |
| `ty-plus-v0.14.0-windows-release-manifest.json` | `042a4a6442c193f7f278a37574829c7857784edd462b7ba929d80d62f43b182c` |
| `ty-plus-v0.14.0-windows.zip` | `212301ee36864037a72ebde16cf32fc9e4499696aa4997bdc0f11f1579e05ec5` |
| `ty-plus-v0.14.0-windows.zxp` | `6cea2c0f34a9f3c72e2b018586a53913b8395649effe535983739ff2989d3b89` |
| `ty-plus-v0.14.0-macos-release-manifest.json` | `1a71a987e9ef8804a2f984f75825a5382261783f4cbe73432666b60bdad60dfb` |
| `ty-plus-v0.14.0-macos.zip` | `81b90d40bb9c3b497f98b9f565c29d4369d027ea229b6d71fb51918f71b6bdee` |
| `ty-plus-v0.14.0-macos.zxp` | `7b23b488f36d1a7d75a51b9202d71f0623dd6e019405ac6b61e8dcfd04d1b285` |

## 無料運用と稼働版

Cloudflare の Catalog 専用アカウントの請求画面で **Workers Free がアクティブ、支払い方法の登録なし** を確認した。既存 Web preview・本番の Worker を cf で確認し、preview は既存 Worker に `--provision=false` で配備した。

| 面 | preview 稼働版（100%） | 本番切り替え先の現況 |
| --- | --- | --- |
| [Web](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/) | `b4d512f1-b042-431f-87e1-29a767107a45`、候補 SHA | [既存 Free Web](https://ty-plus-web.ty-plus-catalog.workers.dev/) `f4467c10-6b68-457e-aae4-b3bfbb824a91` |
| [Publisher](https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev/health) | `9fa138d0-05cf-4995-b4d3-6867b019a28d`、候補 SHA | `e25ff8e5-12e4-44fa-a531-46a151176807` |
| [公式カタログ](https://ty-plus-catalog-preview.ty-plus-catalog.workers.dev/health) | `9862b6e0-7a54-4714-b151-2b0011039e8e`、候補 SHA と権利確認済みの配信原本 | [本番 health](https://ty-plus-catalog.ty-plus-catalog.workers.dev/health) は 404 |

- Web は GitHub Environment `web-preview` の接続先とトークンを Free に更新し、Actions から同じ候補を配備した。公開ファイルで source SHA を照合した。旧共有アカウントの Web と本番 Worker の稼働版は保持した。[Web 配備 CI](https://github.com/ido-bata/ty-plus/actions/runs/51807692551) · [preview のソース証明](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/deploy-info.json)
- preview 用に Worker ごとに別の Individual Workers Editor トークンを発行し、Infisical に格納した。期限は 2027-01-02 JST。各トークンで対象 Worker の照会と配備が通り、試験した別 Worker・本番の同種 Worker・共有 Paid アカウントの照会は拒否された。旧資格情報の 2026-12-27 23:59:59 JST の失効は、本番用トークンと D1 管理権限の準備に引き続き影響する。本番用 Worker の配備権限は個別に発行し、D1 の操作権限は切り分ける。
- B2 のカード未登録と、日次の適用対象 cap がすべて $0 であることは管理画面での確認待ち。試験用 ZIP や GitHub Release fixture の投稿は未実施。
- 公式カタログの初回配備では、preview build の既定の試験データで `work-area` が 404 になった。旧版 `cd543441-599f-46a6-a3b6-7ea8e27d45fd` に戻して復旧を確認した。その後 `--mode preview --contents-dir services/catalog/contents` 相当の絶対パス指定で公式原本を明示し、配備前に manifest の `work-area` revision 1 と同梱 JSX の原本一致を確認した。配備後に同一オリジンの公式詳細・配布 descriptor・取得ファイルの SHA-256 を再照合した。

## Web の実受入

- **PASS**。Free preview の一覧と公式詳細が HTML に表示された。実ブラウザで `work-area` revision 1 の `fit-selection.jsx` を同一オリジンから匿名で保存。2,541 バイト、SHA-256 `00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98` が descriptor と一致した。未認証 `/auth/v1/me` は 401。[公式詳細](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/catalog/work-area)
- **認証開始 PASS**。Google は Free preview 専用クライアントと callback を登録し、Infisical に格納した。Google の公開ステータスは「本番環境」、対象は「外部」。GitHub の既存 preview アプリに Free callback を追加し、旧 callback も保持した。両 provider とも開始応答は Free callback を示し、ブラウザ結合 cookie を返した。Google の PKCE S256 と OIDC nonce も確認した。
- **NOT RUN**。認証済み callback、通常 ZIP の投稿・匿名取得・更新・撤回とログアウト、GitHub Release 同期、B2 回収。既存の権利確認済みの ZIP と試験リポジトリを使用する。

## AE の実受入

- **PASS（保留中の更新）**。両 OS の v0.13.1 worker を隔離領域で起動し、展開済みの候補に切り替えた。旧版と旧 worker は保持され、試験用設定・プリセット・ワークスペースの SHA-256 は前後で一致した。候補 worker はインストール用ロックを取得・解放できた。
- **BLOCKED（GUI）**。macOS の WindowServer と Cua Driver 0.73.7 の権限、Windows の SSH とユーザーセッションの DWM・Explorer を確認した。macOS は共有 Cua Driver 環境で AE の補助プロセスまで期限付きで隔離できる経路を確認できず、Windows は認定済みの GUI ドライバを確認できなかった。署名済み ZXP の通常導入、AE パネルでの更新・読み戻し、UC-J02 と UC-F01 の実操作は未実施。[先行候補の実測](release-candidate-0-14-0-e3ca84d0.md)

### 実機受入の操作と判定

両 OS とも検証専用の AE セッションと新規プロジェクトを使う。OS と AE のバージョン、候補 manifest の source SHA、同梱 worker の版を控える。

1. CEP 対応のインストーラから署名済み ZXP を導入する。AE を開いて `ウィンドウ → エクステンション → ty-plus` に進み、パネルが起動して基本操作ができることを確認する。[インストールガイド](../user-guide/installation.md)
2. 更新試験は v0.13.1 で作った試験用設定・プリセット・ワークスペースを使う。公開前は、署名済み候補の隔離領域での保留更新を適用し、再起動後のパネルで候補の版と3件の試験用データを確認する。公開後は v0.13.1 の Settings → Updates から、GitHub Releases に公開した候補の検出・取得・適用を確認する。[配布手順](../operations/release-runbook.md)
3. **UC-J02**。試験用のローカルプリセットを作成・配置し、AE 側で実行結果を見る。名前を変更してパネル再起動後も残ること、削除の確認画面が開き、試験用の項目が消えることを確認する。確認画面が出ない場合は時刻と直前の操作を記録する。[ユースケース表](e2e-acceptance/use-case-matrix.md)
4. **UC-F01**。パネルで `work-area` を検索し、新規取得した `fit-selection.jsx` がローカルプリセットに加わることを確認する。新規の10秒コンポジションで、2秒から5秒までのレイヤーを選択してパネルから実行する。ワークエリアの両端が2秒・5秒になれば成功。署名済み候補の配信先は本番なので、この確認は本番切り替え後、Release 公開前に行う。[公式スクリプトの使い方](../../services/catalog/contents/work-area/assets/usage.md)

## 切り替えと復旧

1. 候補 SHA で、公式カタログ・Publisher・Web の本番用 build と `--provision=false --dry-run` が通った。dry-run の Publisher には予定の Free callback を指定した。実際の本番 OAuth クライアントと Infisical の切り替えは本番操作の承認後に行う。[配備手順](../architecture/catalog/deploy.md)
2. preview の認証済み投稿、B2 の費用条件、両 OS の AE 通常導入・ローカル操作を確認して公開承認を求める。承認後に `main` に統合し、候補とのツリー照合、配布物の再生成と署名監査を行う。[配布手順](../operations/release-runbook.md)
3. 本番書き込みを停止して、D1 の Time Travel bookmark と各 Worker の稼働版を記録する。公式カタログ、D1 `0003`・`0004`、Publisher、Web の順に切り替え、本番 Google 認証と UC-F01 を実測してから Release を公開する。公開した配布物を再取得して SHA-256 を照合する。[D1 の先行確認](release-candidate-0-14-0-e3ca84d0.md)
4. 障害時は書き込みを停止する。旧 schema へ戻す場合は互換 Worker version と D1 の復元点をセットで使う。新 schema で書き込みを受けた場合は前進修正を優先する。D1 復元後は B2 の実ファイルと digest を照合する。
