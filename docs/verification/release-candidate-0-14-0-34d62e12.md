# ty-plus v0.14.0 候補 34d62e12 の受入記録

2026-12-26 JST。候補は `release-0-14-0` の `34d62e12807e2fd277555bc9bc5a6892fec59b5a`。前候補からの実装差分は `services/publisher/scripts/migrate.ts` のみ。分離インストールで Cloudflare CLI を呼び出せない問題を修正した。移行 SQL は同じ。[正本 #1057](https://github.com/ido-bata/ty-plus/issues/1057#issuecomment-8067220563) · [修正 #1076](https://github.com/ido-bata/ty-plus/pull/1076) · [先行候補の記録](release-candidate-0-14-0-80eb1751.md)

**公開判定は保留。** 認証済み Web 投稿と AE パネルでの通常導入・操作は受入待ち。[Web #1025](https://github.com/ido-bata/ty-plus/issues/1025) · [AE #888](https://github.com/ido-bata/ty-plus/issues/888) · [公開用 Draft PR #1070](https://github.com/ido-bata/ty-plus/pull/1070)

## 配布物と実機

両 OS の manifest で候補 SHA、`releaseVersion=0.14.0`、`channel=stable`、`trustMode=release` を照合した。両 ZXP の署名と ZIP の整合性、同梱 worker の digest を検証した。

| ファイル | SHA-256 |
| --- | --- |
| `ty-plus-v0.14.0-windows-release-manifest.json` | `99774a006ce796bf036178b687bd82cefac151cbcf18b9394525357cf7de27fe` |
| `ty-plus-v0.14.0-windows.zip` | `266108cdc9a7c3fa43ff7f169d7f91133a657c9b9f36d6d7a29aec28d0a433ae` |
| `ty-plus-v0.14.0-windows.zxp` | `67d51257caa4ac174e20e61a1430a7fba033ee7fe09443a3615911fc927bce1c` |
| `ty-plus-v0.14.0-macos-release-manifest.json` | `552fda2f65108f8e110ca58b2379a72bbfb816f648779bc321e869b3141fea70` |
| `ty-plus-v0.14.0-macos.zip` | `a084ec2c43587d461fb0b09335bdcb4c4f7e071fe8e5f27f0fc1dc6192d8096a` |
| `ty-plus-v0.14.0-macos.zxp` | `2310695a5e74258df5d18d05137efae2d6f8a8c34632ac96ce394605bb05795a` |

- macOS は arm64・x86_64 の Developer ID 署名を厳格に検証した。Gatekeeper は `Unnotarized Developer ID`。v0.13.1 の端末上で、候補への保留更新・旧版保持・試験用設定、プリセット、ワークスペースの保持を確認した。
- Windows は新旧候補の ZIP を展開し、全ファイルの SHA-256 が一致した。v0.13.1 からの保留更新の適用、旧版・3つの試験用データの保持は先行候補の Windows 実機で確認した。署名済みの通常導入、パネル内更新、UC-J02・UC-F01 は両 OS で未実施。[実機の観測と操作手順](release-candidate-0-14-0-80eb1751.md#実機受入の操作と判定)

## Free preview

- Web は GitHub Actions から候補 SHA を配備した。稼働版は `7ae71928-063a-4765-926c-82a85c9b5108`（100%）。[配備 CI](https://github.com/ido-bata/ty-plus/actions/runs/51810307418) · [preview のソース証明](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/deploy-info.json)
- Publisher `9fa138d0-05cf-4995-b4d3-6867b019a28d` と公式カタログ `9862b6e0-7a54-4714-b151-2b0011039e8e` は先行候補の稼働版を利用している。両 bundle と Worker 設定の SHA-256 が候補ビルドと一致した。公式 JSX は同じバイト列で、manifest の差分は生成時刻だった。
- 公式詳細から実ブラウザで `fit-selection.jsx` を匿名保存。2,541 バイト、SHA-256 `00bc0603c9d473cbd19e694f10be09c4c7d4341e76bac3b43167e71a762a9e98` が表示・descriptor と一致した。両 provider の認証開始と Free callback、未認証 `/auth/v1/me` の 401 を候補の Web で確認した。state のない callback と未認証の draft 作成は、同じ稼働中の Publisher が拒否した。[公式詳細](https://ty-plus-web-preview.ty-plus-catalog.workers.dev/catalog/work-area)
- Google の実ブラウザ試行ではダッシュボードへ戻り `invalid_state` が表示された。OAuth state の有効期間は10分で、失敗原因は特定できていない。新しい試行は Google のアカウント選択画面まで到達した。GitHub は既存の preview OAuth アプリの認可画面まで到達した。両 provider の認証済み callback と投稿は受入待ち。

## 無料運用

- Cloudflare の Catalog 専用アカウントは Workers Free がアクティブで、支払い方法の登録なし。preview の各 Worker 専用トークンは 2027-01-02 JST まで有効。[Cloudflare の実測](release-candidate-0-14-0-80eb1751.md#無料運用と稼働版)
- 2026-12-26 02:00 JST、Backblaze の実管理画面で `ty-plus-publisher-preview-archives` と `ty-plus-publisher-archives` が同じアカウントにあることを確認した。Billing は支払い方法の入力を案内し、登録済みカードは表示されなかった。見積もりは $0.00。[Billing](https://secure.backblaze.com/billing_card.htm)
- Caps & Alerts の日次上限は、保存 **$0.00（10 GB）**、ダウンロード帯域幅 **$0.00（1 GB）**。Class B と C は各2,500件/日と表示された。利用する S3 のオブジェクト操作は Class A・B・C の無料 API に該当する。Class D のイベント通知は配布処理で使用しない。[Caps & Alerts](https://secure.backblaze.com/b2_caps_alerts.htm) · [Backblaze の API 料金](https://www.backblaze.com/cloud-storage/transaction-pricing)

## 切り替えと復旧

- 公式カタログ、Publisher、Web の本番用 build と `--provision=false --dry-run` に合格した。Publisher の dry-run には予定の Free callback を指定し、Web で production の service binding と canonical origin を照合した。
- 移行時の停止用に、Publisher の本番用 Build Output の複製から全 binding を取り除いた。ローカルで同じ bundle にリクエストを送り、health・カタログ・両認証コールバック・投稿・アップロード・GitHub webhook が `503 service_unavailable` と `Cache-Control: no-store` を返すことを確認した。Cloudflare CLI の配備 dry-run も通過した。[Publisher の停止手順](../architecture/catalog/deploy.md#移行中の-publisher-停止)
- 本番 D1 は読み取りで `0001`・`0002` 適用済み、作者・プロフィール・セッション・投稿・通報が各0件と確認した。12月26日 02:14 JST の再確認でも、有効な OAuth state・セッション・投稿は各0件だった。隔離 D1 で `0003`・`0004` を適用し、試験用の旧 GitHub 作者・プロフィール・セッション・公開投稿を保持した。新規 D1 への4件の適用と、2回目に適用対象が0件になることも確認した。
- 受入と本人承認後、配布手順に従って `main` のソースを照合し、署名済み配布物を再生成する。本番の公式カタログ、D1、Publisher、Web の順に切り替え、本番ログインと署名済み候補の UC-F01 が通ってから GitHub Release を公開する。障害時の Worker version と D1 の復元点は切り替え直前に記録する。[配布手順](../operations/release-runbook.md) · [配備・復旧手順](../architecture/catalog/deploy.md)
