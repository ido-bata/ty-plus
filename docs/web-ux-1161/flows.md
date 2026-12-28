# 動線（flows）— v4

Issue #1161 の受入条件に対応する 2 本の主要体験 + 復旧動線。各ボードは `.pen` の `Flows` ページ、レンダリングは `screens/flows/`。v4 では各 step に実寸アンカー（1440×900 viewport 切り出し `screens/viewport/`、または検証済み実キャプチャ `assets/`）を添え、「ボードを読むだけで各画面の第一 viewport が分かる」構成にした。

## J-first — 手持ち資産を持つ初見利用者

価値判断 → 導入 → 資産の再利用までを 1 本で。監査指摘「手持ち資産を使わない」への対応として、gather→place→run を `docs/user-guide/screenshots/` の実キャプチャで構成する。

`Home`（AE+パネル複合キャプチャと OS download が第一 viewport）→ `Get ty-plus`（OS 選択 → v0.14.0 ZXP/ZIP）→ AE で install/restart → panel open → preset 作成（実キャプチャ preset-create）→ library で整理（groups）→ workspace に配置（workspace）→ 選択レイヤーで実行（preset-applied）→ work area 変化を確認（⌘Z で復帰）→ 次のカットは配置から再開

- 画面: `screens/pages/home.webp`, `getTyPlus.webp`
- ボード: `screens/flows/jFirst.webp`
- 「どこまでできればよいか」の終端 = work-area が選択レイヤー範囲をカバーし、Space でその範囲だけプレビューできること。

## J-share — 投稿者が公開し、未ログインの受け手が AE で確かめる

1 つの例 package（**Ease Curve Pack**, type=preset）を publish→manage→recipient landing→2 分岐まで一貫して使う。監査指摘「公式 .jsx と community package の混在」「受け手 landing が浅い」への対応。

`Publish`（manifest フィールド → ZIP → visibility → 受け手 preview = 実 Item 構造 → publish）→ `Manage`（status/revision/share URL/copy・new version・revoke）→ 受け手が未ログインで URL を直接開く → `Item Ease Pack`（何が変わるか・要件・作者・license・Get カードが第一 viewport）→ 分岐:

- **Branch A（未導入）**: `Get ty-plus` → install → Preset Library import → workspace tile → run
- **Branch B（導入済み）**: Preset Library（実キャプチャ library.webp）→ tile 配置 → クリック実行

- 画面: `screens/pages/publish.webp`, `manage.webp`, `itemEasePack.webp`, `getTyPlus.webp`
- ボード: `screens/flows/jShare.webp`

## J-recover — いまの作業に戻る

入口は Item の trouble リンク / Docs / `Support` の 3 箇所。「パネルが開かない」（導入系）と「実行したが範囲が変わらない」（実行系）を分離。

症状選択（左 340px）→ detail pane（約 900px）で check（検証可能な前提条件）→ fix（番号付き）→ **同じ操作を再試行** → judge（成功判定）→ 未解決時のみ GitHub 報告（ページ URL・失敗 step・OS+AE version を要求、認証情報は求めない）。catalog 未到達は `Tools — offline` の別状態として「ローカル機能は無影響」を明示。

- 画面: `screens/pages/support.webp`, `states/toolsOffline.webp`
- ボード: `screens/flows/jRecover.webp`

## 状態画面

- `Tools — empty`: 0 件を正直に表示 + リセット導線（`screens/pages/states/toolsEmpty.webp`）
- `Tools — offline`: catalog 未到達。パネルのローカル機能は無影響と明記 + Retry（`screens/pages/states/toolsOffline.webp`）
- 公開後撤回: `Manage` の状態行で影響を確認してから revoke（`screens/pages/manage.webp`）
