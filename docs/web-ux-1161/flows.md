# 動線（flows）— v3

Issue #1161 の受入条件に対応する 2 本の主要体験 + 復旧動線。各ボードは `.pen` の `Flows` ページ、レンダリングは `screens/flows/`。

## J-first — 手持ち資産を持つ初見利用者

価値判断 → 導入 → 再利用までを 1 本で。

`Home`（実素材で導入価値を判断）→ `Get ty-plus`（OS 選択 → v0.14.0 ZXP）→ AE で install/restart → panel open → catalog から Work Area 追加 → 選択レイヤーで実行 → work area が選択範囲に変わることを確認（⌘Z で復帰）

- 画面: `screens/pages/home.webp`, `getTyPlus.webp`, `itemWorkArea.webp`
- ボード: `screens/flows/jFirst.webp`
- 「どこまでできればよいか」の終端 = work-area バーが選択レイヤー範囲をカバーし、Space でその範囲だけプレビューできること。

## J-share — 投稿者が公開し、未ログインの受け手が AE で確かめる

`Publish`（ZIP → 詳細 → recipient preview → publish）→ `Manage`（share URL をコピーして送る）→ 受け手が未ログインで URL を直接開く → `Item — work-area`（何が変わるか・前提・作者・license・2 経路が単独で完結）→ 分岐:

- **Branch A（未導入）**: `.jsx` ダウンロード → AE File → Scripts → Run Script File
- **Branch B（導入済み）**: パネルの catalog → workspace に追加 → 実行

どちらも AE で実行 → 結果確認 → 必要なら `Get ty-plus` へ。

- 画面: `screens/pages/publish.webp`, `manage.webp`, `itemWorkArea.webp`, `getTyPlus.webp`
- ボード: `screens/flows/jShare.webp`

## J-recover — いまの作業に戻る

入口は Item の trouble リンク / Docs / `Support — recover` の 3 箇所。「パネルが開かない」（導入系）と「実行したが範囲が変わらない」（実行系）を分離。

症状選択 → check（comp/選択/重なり）→ fix → **同じ操作を再試行** → judge（work area が選択範囲か）→ 未解決時のみ GitHub 報告（ページ URL・失敗 step・OS+AE version を要求）。

- 画面: `screens/pages/support.webp`, `itemWorkArea.webp`
- ボード: `screens/flows/jRecover.webp`

## 状態画面

- `Tools — empty`: 0 件を正直に表示 + リセット導線（`screens/pages/toolsEmpty.webp`）
- `Tools — offline`: catalog 未到達。パネルのローカル機能は無影響と明記 + Retry（`screens/pages/toolsOffline.webp`）
- 公開後撤回: `Manage` の影響説明つき確認ダイアログ（`screens/pages/manage.webp`）
