# 操作した場所で結果を確認する

[実寸比較](README.md) ｜ [操作の流れ](../flows.md)

以下は Web・CEP・Native に共通の設計です。入力欄、パッケージの行、適用ボタンなど、操作した場所で結果を確認できます。通知センターは配信記事と、作業対象に結び付かないまれな非同期のお知らせに使います。

| 操作 | 結果と対処を示す場所 |
| --- | --- |
| [公開リンクをコピー](../screens/pages/workbench/actions.webp) | ボタンの横に完了を表示します。クリップボードを使えないときは、同じ作品のアドレスを選択してコピーできます。 |
| [一覧を更新](../screens/flows/account.webp) | 成功するまで直前の結果を保ち、一覧の中に再試行を置きます。認証の期限が切れた場合は、非公開の行を隠してサインインへ戻ります。 |
| [サインイン](../screens/viewport/review/signin-failed.webp)・[版を入力](../screens/viewport/owner/version-conflict.webp)・[Release を確認](../screens/pages/owner/sync-error.webp) | 失敗した認証サービスや入力欄のそばで、何を直せばよいか伝えます。既知のエラーコードがある場合は参照できます。 |
| [パネルで取得する](../screens/flows/panel-handoff.webp) | 作品と版を固定して、該当画面で待機、確認、失敗を表示します。応答がないことを成功とは扱いません。 |
| [適用・配置](../screens/dock/fade.webp) | 適用ボタンの反応とコンポジションの変化で確認します。一部だけ失敗した場合は対象のそばに残し、再実行する前に影響を確認します。 |
| [配信記事](notices/inbox.webp) | 記事を閉じたら同じ行に戻ります。既読状態を変えても別の通知は出しません。 |

失敗の理由と再試行は解消するまで見られるようにします。公開結果が不明なら再送前に対象の版を照合します。公開停止、版の提供停止、ファイル削除、スクリプト実行には、それぞれ対象を示した確認が必要です。

アイコンだけの操作には、読み上げと同じ名前をホバーとキーボードフォーカスの両方で表示します。例えばリンクのアイコンなら **Copy public link** です。確認やメニューを閉じたら、呼び出した操作へフォーカスを戻します。

配布版の [CEP 通知](../../../src/management/online/notification/Container.tsx) は右上の最大 280 px、[既定の表示時間](../../../src/management/online/notification/service.ts)は 5 秒です。[Center](../../../src/management/online/notification/Center.tsx) は配信記事と既読を扱います。配布版のキャプチャは設計例と分けて保存しています。
