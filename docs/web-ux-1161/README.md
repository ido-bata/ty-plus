# ty-plus 公開 Web UX/IA 設計 v3（#1161）

この文書は、公開サイト `web/` の UX / IA / 視覚設計を、Issue #1161 本文冒頭の「役割別設計方針・参考サイト・受入条件」に従って再構築した結果の正本である。編集可能な設計正本は同ディレクトリの `ty-plus.pen`、レンダリング画像は `screens/` に置く。実装は設計承認後の別工程。

v2（commit `a3ea9c69`）は役割別方針の確定前の稿であり、本稿が後継。v2 は Git 履歴に比較用として残る。

## 1. 前提と役割モデル

Web は 2 つの場である: ①本体の価値と導入を判断する場、②制作者が小さな道具を公開し、受け手が 1 つの URL から使い始められる配布の場。AE パネルは、手元の資産と見つけた道具を制作環境に組み込む場。この循環（発見 → 取得 → AE で使用 → 公開 → 共有 → 再利用）が ty-plus の価値であり、Web から利用者を毎回検索に戻さない。単体で使える作品にパネル導入を強制しない。

確定した 6 役割（Issue 本文の表をそのまま設計単位とする）:

| # | 役割 | 利用者の問い | 担当画面 |
|---|------|------------|---------|
| R1 | 製品理解 | 手元の制作がどう変わる？ | Home |
| R2 | 本体と配布の関係 | ほかの人の道具をどう使う？ | Home（実例 1 回）+ Tools |
| R3 | 共有リンクの着地 | 何が変わり、今どう使える？ | Item（`/tools/work-area`） |
| R4 | 入手と初回成功 | 何を入れ、どこまでできればよい？ | Get ty-plus |
| R5 | 再利用・復旧 | いまの作業に戻れる？ | Docs（学習）+ Support（recover） |
| R6 | 公開と管理 | 相手に何が届き、後でどう直せる？ | Publish + Manage（dashboard） |

## 2. 検証済み事実

- カタログ公式エントリは **1 件のみ**: `work-area` / "Work Area from Selection"（`services/catalog/contents/work-area/entry.json`、type=script、`fit-selection.jsx` 2,541B、MIT、publishedAt 2026-12-13、revision 1、author=ty-plus）。
- スクリプト実挙動（ソース確認済み）: comp 未オープン・レイヤー未選択・選択が comp と非重複のいずれかで alert を出して停止。選択レイヤーの範囲に work area をフィット（comp 内にクランプ・フレーム境界スナップ・単一 undo）。
- 実行経路は 2 つ: ①単体 `.jsx` を AE の File → Scripts → Run Script File から実行、②ty-plus パネル導入済みなら Preset Library → オンラインカタログ → ワークスペースに追加して実行。
- GitHub Latest Release = **v0.14.0**（2026-12-28 確認）。配布物は OS 別に `zxp` + `zip`（macos / windows 各 1 系統 + manifest.json）。v2 が参照した v0.10.3 は snapshot 値であり、本稿では v0.14.0 に更新した。
- 公開サイトは 10 ロケール（en/ja/de/es/fr/it/ko/pt/ru/zh）を持ち、ダークテーマの共有 `--ty-*` トークン系。設計は英語コピーで代表させ、i18n は実装工程の論点とする。
- ダッシュボード（`/dashboard`）は公開・管理用に実在し、Google/GitHub ログインを持つ。ZIP アップロードで manifest が自動生成される。

## 3. 参考サイト調査ログ（実ブラウザ観察 → 設計判断）

観察方法と限界: aescripts.com はヘッドレス Chrome で Cloudflare チャレンジに阻まれたため、実 Chrome（macOS アプリ）のアクセシビリティツリーで DOM 構造・見出し順・リンク/ボタンを観察した。その他 8 ページはヘッドレス Chrome の `--dump-dom` で同等の構造を取得した。**画素レベルの視覚評価（色・余白・実際の視線誘導）は未観測**であり、構造・文言・操作要素の順序に基づく判断である。この限界は §9 に記す。

| 参照先 | 観察した構成・挙動 | 解決する判断 | 採用/見送り | 対応 Pen フレーム |
|--------|------------------|------------|------------|------------------|
| KBar3 (aescripts.com/kbar) | 製品名→tagline→ヒーロー画像/動画→Add to Cart/Wish List→「What's in KBar3?」機能別節（Fun and colorful toolbars / Slick and easy to use / Shareable with others）→VERSION HISTORY→COMPATIBILITY→FAQ→SUPPORT→REVIEWS→COMMENTS→EULA→関連商品 | 製品ページは「何が変わるか」の実演を先に、機能列挙は後。購入導線はヒーロー直下に集約 | **採用**: Home ヒーローを実素材（パネル稼働キャプチャ）+ ループ説明に。機能羅列を主役にしない | `Screens/Home` |
| Animation Composer (misterhorse.com) | H1 製品名→「1,000,000 users」社会的証明→冒頭動画→OS 別 Download for Mac/Win→What's new→Animation Presets 等の用途別ギャラリー→無料ツール群→Quick Start Tutorial→Compatibility | 入手は OS 選択を冒頭に置き、用途別の実例（プリセット使用例）で価値を見せる | **採用**: Get ページの OS+パッケージ一体型決定エリア。Home/Item で「用途→結果」の具体例を優先 | `Screens/Get ty-plus`, `Screens/Item — work-area` |
| Raycast Home (raycast.com) | 「Your shortcut to everything」→カテゴリ別（Productivity/Engineering/Design/Writing）の拡張実例グリッド→「There's an extension for that」→Store への導線→AI/開発者向け節 | 本体説明の途中で拡張（外部追加）の存在を実例つきで一度だけ示し、発見は Store に集約する | **採用**: Home の「Tools other people publish」節は work-area 1 件の具体例のみ。検索・絞り込みは Tools に集約 | `Screens/Home`, `Screens/Tools` |
| Raycast Store (raycast.com/store) | Explore→Featured→Extensions 一覧（名前+1行説明+作者）→フィルタ（All/Recent/Popular）→ページネーション | 発見の場は「名前・何ができるか・作者」の比較単位。人気順等の並び替えは実データがある時だけ意味を持つ | **一部採用**: Tools は 1 件なので比較・ページネーション・人気順を作らず、行に「効果の一文+作者+ライセンス」を出す。増加時の比較方法は README に留保 | `Screens/Tools` |
| Raycast Kaomoji Search (拡張ページ) | タイトル+作者→Install Extension (raycast:// ディープリンク)→Share→概要→Dependencies→License→Commands→Versions 履歴→Local debugging→Report Bug/Feature | 共有リンクの着地は「対象・前提・結果・作者・利用条件・取得方法」を単独で判断できる構成。コマンド/バージョン/依存は分離した節 | **採用**: Item ページを「何が変わるか→前提→2 経路の取得/実行→確認/undo→share URL→症状リンク→メタ（license/author/rev/versions）」の判断完結型に | `Screens/Item — work-area` |
| Flow (aescripts.com/flow) | KBar3 と同テンプレート。冒頭動画 + 「What's Flow?」+ Flow Features（curve editor, presets, bezier copy/paste）で「カーブを適用する具体例」を図解 | 製品の価値は「適用前→適用後」の具体例で示す | **採用**: Item の BEFORE/AFTER 図を「選択レイヤー→work area が変わる」対応で描き、見出しを隠しても操作対象と変化が追えるようにした | `Screens/Item — work-area` |
| OBS Download (obsproject.com/download) | OS 選択→OS 別に Installer/Zip/Bittorrent をまとめて提示→注意事項（署名等）を各カード内に→Linux 等の代替導線 | 「何を入れるか」の決定（OS・形式・注意）を 1 画面の選択エリアに集約。開発用・代替経路は主経路から外す | **採用**: Get ページを OS カード（ファイル名・zip併記・署名注意・Docs リンク）+ Latest Stable に集約。Beta/Insider は脇リンク | `Screens/Get ty-plus` |
| OBS Quick Start Guide | 「Get Started in 5 Easy Steps」→各 Step が実際にテストする操作→「There is no Step 5!」で完了を明示 | 初回成功は「どこまでやればよいか」を手順の終端で定義する | **採用**: Get ページ下部の「Your first run」を install→panel open→run one tool→confirm work area の 4 段にし、成功判定（work-area バーが選択範囲）を明示 | `Screens/Get ty-plus` |
| OBS Encoding Performance Troubleshooting | 症状（FAQ 的問い）→原因を絞る Solutions（Quick Fix→個別設定→複合要因） | 復旧は「症状→確認→対処→同じ操作の再試行→成功判定」。未解決時だけ報告 | **採用**: Support を症状 index + 「チェック→修正→同じ操作を再試行→判定」のループとして設計。「パネルが開かない」と「実行したが範囲が変わらない」を分離 | `Screens/Support — recover` |
| itch.io Your first page | dashboard（全ページ・売上・分析の中央ハブ）→Basic information→Content→Tagging→Publishing→Updating→Extras | 公開は「受け手に何が見えるか」を公開前に確認し、公開後は URL を渡す。更新・撤回の影響を明示。販売・未実装区分は持ち込まない | **採用**: Publish に「Preview — recipient's view」段を追加。Manage は live share URL 一覧 + 撤回時の影響説明（既ダウンロード者は保持・URL は即停止）。販売 UI なし | `Screens/Publish`, `Screens/Manage` |

## 4. 画面設計（Screens ページ・全て 1440pt 実寸）

| フレーム | 役割 | 主役の視覚素材 | 次の一手 | 操作後の変化 |
|---------|------|--------------|---------|------------|
| `Home` | R1+R2 | 実キャプチャ `workspace-widgets.webp`（パネルが AE 内にある証拠）+ gather→place→run ループ図 | Get ty-plus / See what you can add | — |
| `Tools` | R2 発見の集約 | 検索 + job チップ + work-area 1 件の結果行（効果の一文・作者・license） | 行を開く → Item | — |
| `Tools — empty` | R2 状態 | 「glow trail」で 0 件。件数を正直に表示し、リセット導線 | Reset filters | 結果が戻る |
| `Tools — offline` | R2 状態 | catalog 未到達。パネルのローカル機能は無影響と明記 | Retry | 再取得 |
| `Item — work-area` | R3+R4+実行+復旧入口 | BEFORE/AFTER の work-area 図（選択レイヤー=accent 強調） | Download .jsx / Panel steps / Copy link | AE で work area が選択範囲に変わる・⌘Z で復帰 |
| `Get ty-plus` | R4 | OS カード（v0.14.0 zxp+zip・署名注意）+ first run 4 段 | OS 別 Download | パネルが AE に現れ最初の tool が動く |
| `Docs` | R5 学習側 | ガイド群 + common stumbles（各症状は Support のループへ） | Get started / symptom fix | — |
| `Support — recover` | R5 | 症状 index + 回復ループ 4 段（check→fix→retry→judge） | Open report form（ループ失敗時のみ） | 同じ操作の再試行で成功判定 |
| `Publish` | R6 | source→details→recipient preview→publish の段階 + 「受け手に見える詳細」の入力欄 | Publish | share URL が発行される |
| `Manage` | R6 | パッケージ表（live share URL・status・updated）+ 撤回確認ダイアログ | Withdraw / Keep it | 影響説明つきで公開停止 |

ナビゲーション（全公開画面共通）: `Home / Tools / Docs / Support` + 右端 `Get ty-plus`（primary）+ GitHub アイコン。サインインは Publish/Manage の dashboard 文脈に限定し、消費者ナビには置かない。フッターに Creators 列（Publish a tool / Manage packages / Dashboard sign-in）を設け、投稿導線を消費者導線から分離する。

## 5. 主要体験（実寸設計の 2 本 + 状態）

### J-first — 手持ち資産を持つ初見利用者

1. `Home`: ヒーローで「パネルが AE の中にある」実素材を見て、gather→place→run のループで導入価値を判断 → Get ty-plus
2. `Get ty-plus`: OS を選び v0.14.0 ZXP を取得 → install → restart → panel open → catalog から Work Area を追加 → 選択レイヤーで実行 → work area が変わることを確認（⌘Z で戻せる）

ボード: `screens/flows/jFirst.webp`

### J-share — 投稿者が公開し、未ログインの受け手が AE で確かめる

1. `Publish`: ZIP → 詳細入力 → recipient preview で「相手に何が見えるか」を確認 → publish → `Manage` で share URL をコピーして送る
2. 受け手（未ログイン）が URL を直接開く → `Item — work-area` が単独で完結: 何が変わるか・前提・作者・license・2 経路
3. 分岐: **未導入** → `.jsx` ダウンロード → AE のスクリプトメニュー / **導入済み** → パネル経路 → どちらも AE で実行 → 結果確認 → 必要なら Get ty-plus へ

ボード: `screens/flows/jShare.webp`

### J-recover — いまの作業に戻る

症状の入口は Item の trouble リンク・Docs・Support の 3 箇所。`Support — recover` は「パネルが開かない」と「実行したが範囲が変わらない」を分離し、check→fix→retry→judge のループを踏んでから、未解決時のみ GitHub 報告（URL・失敗 step・環境を要求）。

ボード: `screens/flows/jRecover.webp`

状態の扱い: empty（`Tools — empty`）・offline/failure（`Tools — offline`、install 失敗は Support 症状）・公開後撤回（`Manage` の影響説明つき確認）を実フレームで設計済み。

## 6. 視覚・密度の方針（責務別）

- **Home = 作業の実演**: 実キャプチャを主役に、コピーは判断材料に限定。抽象コピー・空の AE 画面・検索フォームの反復で代用しない。
- **Tools = 見比べ**: 発見の場に検索と絞り込みを集約。1 件ならその 1 件の効果を具体的に。空カテゴリ・架空の人気順・不要なページ送りを作らない（増加時の比較方法は実データが出てから設計）。
- **Item = 判断と実行**: 「何が変わるか」の図解、前提、2 経路、AE 手順、確認/undo を同一ページに近接配置。手順書を長くするだけの画面にしない。
- **Get = 状態と操作**: OS・形式・注意・最新版を 1 つの選択エリアに。初回成功の終端（work area が選択範囲になる）を明示。
- **Publish/Manage = 状態と操作**: 受け手に見えるもの・公開後の URL・更新/撤回の影響を画面面積の主役に。
- 操作アイコンはラベルと併用。手順は番号付きで「どこを見れば変化が分かるか」を各段に添える。

## 7. v2 → v3 比較（同一条件）

同じ利用条件（初見=手持ち資産あり / 投稿者→未ログイン受け手 / データ=work-area 1 件 + v0.14.0）で比較。

| 場面 | v2 | v3 | 利用者が不要になったもの |
|------|----|----|------------------------|
| 価値判断 | Home が Tools と同じ検索を持ち、機能リスト中心 | Home は実素材+ループで判断、検索は Tools のみ | Home での二重検索、「Catalog」等の内部語彙 |
| 発見 | Tools=Catalog、形式分類の匂い | Tools=目的語検索、1 件を具体的に | 形式分類の事前選択、ページ送り/人気順の空箱 |
| 共有着地 | Item は概ね良好だが share/復旧が弱い | share URL 常設・症状リンク・rev/license を分離 | サイト内を回る必要性（URL 単独で完結） |
| 入手・初回 | Download が版/チャンネル列挙で install まで | OS+package 一体決定 + first run 4 段（成功判定つき） | channel 選択・manifest 等の開発語彙 |
| 復旧 | 症状一覧+詳細1件+報告 | 症状分離 + check→fix→retry→judge、報告は最後 | 報告への近道（ループが先） |
| 公開管理 | Publish/Manage は存在 | recipient preview・live URL・撤回影響を主役化 | 「何が相手に届くか」の不明瞭さ |

失われた文脈の点検: v2 の Home 検索は intent を Item に運ばなかった。v3 では共有リンク着地が自己完結し、発見→詳細の文脈は URL が運ぶ。見出しと文章を隠しても、Item の BEFORE/AFTER 図・Get の OS カード・Support の番号付きループは操作対象と変化の対応が追える構成にした。

## 8. ファイル構成

- `ty-plus.pen`: 編集可能な設計正本。`Screens`（10 実寸フレーム: Home, Tools, Tools-empty, Tools-offline, Item, Get, Docs, Support, Publish, Manage）/ `Components`（共有コンポーネント）/ `Flows`（3 動線ボード）/ `Compare`（v2→v3 比較 + 利用者視点の変化）。
- `screens/pages/`: `home` / `tools` / `toolsEmpty` / `toolsOffline` / `itemWorkArea` / `getTyPlus` / `docs` / `support` / `publish` / `manage`（WebP・2x）。
- `screens/flows/`: `jFirst` / `jShare` / `jRecover`。
- `screens/compare-v2v3.webp`, `screens/compare-user.webp`: Compare ページのレンダリング。
- `workspace-widgets.webp`: `.pen` が参照する検証済み実キャプチャ（ty-plus パネルが AE ワークスペースにある状態）。`.pen` と同階層の相対パスで参照。

## 9. 観測限界と未解決事項

- 参考サイトの観察は DOM/AX 構造ベースであり、**画素・実際の視線誘導・ホバー/直後状態の動的挙動は未観測**。採用判断は構造と操作要素の順序に基づく。
- Home の主役素材は現状 `workspace-widgets.webp` 1 点のみ。「プリセット整理→次のカットで呼び出す」一連の流れを AE 内位置が分かる形で見せるには、追加キャプチャが望ましい: ①Preset Library を開いた状態、②ワークスペースにツールを配置した状態、③実行直後の work area 変化。実装前に `docs/user-guide` の imagery rules に従い検証済みキャプチャを用意するか、説明図と区別して設計する。
- Item の BEFORE/AFTER は実画面ではなく模式図。実キャプチャがあれば差し替える。
- v0.14.0 の配布物名・署名状態は GitHub Releases の asset 名から確認したが、インストール手順の詳細（Gatekeeper/署名の実挙動）は実機未検証。Get ページの注意書きは「Docs のガイド参照」に留め、断定的な回避手順は書いていない。
- `.pen` 内の画像参照は `workspace-widgets.webp`（`.pen` 同階層の相対パス）。保存後に再度開いてエクスポートまで確認済みだが、Pen 側でのパス解決が環境依存になる可能性は残る。
- i18n（10 ロケール）・モバイル/タブレット幅・フォーカス順・実際のクリック操作は設計対象外（Desktop 1440 基準）。実装工程で扱う。
