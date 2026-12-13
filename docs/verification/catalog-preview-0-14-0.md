# カタログ preview と公開準備の検証

2026-12-13 · ty-plus 0.14.0 · [#984](https://github.com/ido-bata/ty-plus/issues/984)

**正式公開の判定は NO-GO。** 実 preview の公開、撤回、rollback と、Cloudflare アカウントの Workers Free 契約確認が残っている。production の配信用原本も未登録。

## 配信候補

- release の基準 SHA は `1a6d8bc475873c8a7062dd086ef02437ccd9129d`。[PR #990](https://github.com/ido-bata/ty-plus/pull/990) と [PR #991](https://github.com/ido-bata/ty-plus/pull/991) を含む。
- preview の検証対象は自作 MIT の `catalog-smoke-content` revision 1、`smoke-comp.jsx`。ローカルで 482 bytes、SHA-256 は `d71e8980efe19e6e504ed8cbf2d969ab140d7aff5c0e606f108ab3f2cd5d4213`。
- preview Worker の枠 `ty-plus-catalog-preview` を Cloudflare API で作成した。作成時の workers.dev ルートと version preview URL は無効。実配信の Worker version ID は未発行。
- Infisical `ty-plus` の `dev:/catalog-preview` を作成済み。Cloudflare の確認画面で対象 Worker と Individual Workers Editor の組み合わせを確認した。トークン発行・保存・実行時注入の検証は承認待ち。

## 受入確認

| 条件 | 観測結果 |
| --- | --- |
| 環境分離と再生成 | preview と production の Build Output が異なる Worker 名を指定し、固定版 `cf 1.0.0-rc.1` の両 dry-run に合格。公開 → 撤回 → production の連続ビルドで、撤回済み asset が後続の Build Output に残らないことを検証した。 |
| 管理権限 | GitHub の catalog 用 Environment 2件を確認。production は required reviewer 付き。catalog workflow は手動実行で、トークンを参照するのは deploy job のみ。初回は直接 CLI で実行する。preview 専用トークンの API 権限と公開応答は実配信時に検査する。 |
| 権利と実配信 | 自作 MIT の preview 原本とローカル SHA-256 を確認。公開 URL からの取得、旧 revision の拒否、撤回後の URL、rollback は未検証。 |
| 無料枠・監視・停止 | Cloudflare 公開仕様と [運用手順](../architecture/catalog/deploy.md#費用停止条件) を照合。既存資格情報で対象 Worker の GraphQL Analytics が HTTP 200 を返した。配信前のため集計は空。契約照会 API は HTTP 403 で、アカウントのプランと実運用の集計は未確認。 |
| API・Rust・CEP・Web | API の catalog テスト 24 件と bundle のローカル smoke に合格。改変 bytes は拒否され、binding 欠落は 503 だった。[R1 の統合記録](https://github.com/ido-bata/ty-plus/issues/264) にクライアント契約とオフライン回帰の証跡がある。新 preview に対するエンドツーエンド確認は未実施。 |
| 正式公開候補 | production 原本の検証と、default branch 登録後の配信 workflow 実行が残る。正式 production 公開と課金開始は承認対象。 |
