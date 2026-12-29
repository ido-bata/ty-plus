# ty-plus 公開 Web UX/IA + デザインシステム設計 v5（#1161）

この文書は、公開サイト `web/` の UX / IA / 視覚設計を、Issue #1161 本文冒頭の「役割別設計方針・参考サイト・受入条件」と、2026-12-28 再監査（v3 NO-GO）の具体反例に従って再構築した結果の正本である。v5 ではさらに「web/CEP 共通デザインシステムとしての完成度」指摘（コンポーネント網羅・アイコン一覧・トークン変数化・アプリアイコン・レイアウト設計・Dashboard 機能）へ対応し、`.pen` を Screens だけでなく Tokens / Components / Brand / Layout の設計システム層へ拡張した。編集可能な設計正本は同ディレクトリの `ty-plus.pen`、レンダリング画像は `screens/` に置く。実装は設計承認後の別工程。

v3（commit `88aaa2ce`）は監査で NO-GO となった稿であり、`compare-v3/` に監査が引用した実レンダリングを保存して同一条件比較の証拠とする。v2 は Git 履歴に残る。

## 1. 前提と役割モデル

Web は 2 つの場である: ①本体の価値と導入を判断する場、②制作者が小さな道具を公開し、受け手が 1 つの URL から使い始められる配布の場。AE パネルは、手元の資産と見つけた道具を制作環境に組み込む場。この循環（発見 → 取得 → AE で使用 → 公開 → 共有 → 再利用）が ty-plus の価値であり、Web から利用者を毎回検索に戻さない。単体で使える作品にパネル導入を強制しない。

確定した 6 役割（Issue 本文の表をそのまま設計単位とする）:

| # | 役割 | 利用者の問い | 担当画面 |
|---|------|------------|---------|
| R1 | 製品理解 | 手元の制作がどう変わる？ | Home |
| R2 | 本体と配布の関係 | ほかの人の道具をどう使う？ | Home（実例）+ Tools |
| R3 | 共有リンクの着地 | 何が変わり、今どう使える？ | Item（公式 script / community package の 2 型） |
| R4 | 入手と初回成功 | 何を入れ、どこまでできればよい？ | Get ty-plus |
| R5 | 再利用・復旧 | いまの作業に戻れる？ | Docs（学習）+ Support（recover） |
| R6 | 公開と管理 | 相手に何が届き、後でどう直せる？ | Publish + Manage（dashboard） |

v4 での役割別構成の原則（監査指摘「役割ごとに構図を分ける」への対応）:

- **intro（Home）= 実演**: 製品が AE の中で動いている実キャプチャを主役にし、OS 入手を同一 viewport に置く。機能説明文で代用しない。
- **catalog（Tools）= 比較・探索**: 検索・種類フィルタ・件数を一覧の上部に集約し、各項目は「ビジュアル結果 + 効果の一文 + 作者/ライセンス」で見比べられる単位にする。
- **detail（Item）= 効果 + 取得**: 「何が変わるか」の図と Get 導線を第一 viewport に置き、永続レールで scroll 中も取得可能にする。公式 script と community package で別フレームを持つ。
- **docs（Docs）= 読書 + 復帰**: サイドバー TOC + 本文 measure column + Prev/Next で「読み物として完結し、次へ戻れる」構造にする。
- **manage（Publish/Manage）= 状態 + 操作**: 公開者の文脈（サインイン・role）を常駐させ、フォームと「受け手に実際に見える構造」の preview、公開後の状態一覧と操作を主役にする。

## 2. 検証済み事実

- カタログ公式エントリは **1 件のみ**: `work-area` / "Work Area from Selection"（`services/catalog/contents/work-area/entry.json`、type=script、`fit-selection.jsx` 2,541B、MIT、publishedAt 2026-12-13、revision 1、author=ty-plus）。
- スクリプト実挙動（ソース確認済み）: comp 未オープン・レイヤー未選択・選択が comp と非重複のいずれかで alert を出して停止。選択レイヤーの範囲に work area をフィット（comp 内にクランプ・フレーム境界スナップ・単一 undo）。
- 実行経路は 2 つ: ①単体 `.jsx` を AE の File → Scripts → Run Script File から実行、②ty-plus パネル導入済みなら Preset Library → オンラインカタログ → ワークスペースに追加して実行。community package（preset/script/plugin/footage の ZIP + manifest）は Preset Library への import → ワークスペース tile → クリック実行という第 3 の経路を取る。
- GitHub Latest Release = **v0.14.0**（2026-12-28 確認）。配布物は OS 別に `zxp` + `zip`（macos / windows 各 1 系統 + manifest.json）。
- 公開サイトは 10 ロケール（en/ja/de/es/fr/it/ko/pt/ru/zh）を持ち、ダークテーマの共有 `--ty-*` トークン系。設計は英語コピーで代表させ、i18n は実装工程の論点とする。
- ダッシュボード（`/dashboard`）は公開・管理用に実在し、GitHub/Google ログイン、role=creator|admin を持つ。ZIP アップロードと GitHub Release 追跡の 2 つの publish source がある。
- 実プロダクトの画面キャプチャが `docs/user-guide/screenshots/` に検証済みで存在する（preset-create / groups / workspace / preset-applied / library / onboarding 等）。v4 の Home ループ・Docs・J-first/J-share ボードはこれら実キャプチャをそのまま使う。

## 3. 参考サイト調査ログ（実ブラウザ視覚観察 → 設計判断）

観察方法: 全 10 ページを **1440×900 の実ブラウザ viewport で撮影**し `references/*.webp` に保存した。aescripts.com（Cloudflare 保護）は headless ではチャレンジに阻まれたため実 Chrome で取得、他は headless Chrome で取得。v3 の「DOM/AX 構造のみ」という限界を解消し、レイアウト・密度・視覚的主従を実画面で確認した。

| 参照先 | 観察した構成・挙動 | 解決する判断 | 採用/見送り | 対応 Pen フレーム |
|--------|------------------|------------|------------|------------------|
| KBar3 (aescripts.com/kbar) | 製品名→tagline→ヒーロー実写→購入導線→「What's in KBar3?」機能別節→VERSION HISTORY→FAQ。機能列挙は実演の後 | 製品ページは「何が変わるか」の実演を先に、機能列挙は後 | **採用**: Home ヒーローを AE+パネル複合の実キャプチャ + OS download に。機能羅列を主役にしない | `Screens/Home` |
| Animation Composer (misterhorse.com) | H1→社会的証明→冒頭動画→OS 別 Download→用途別ギャラリー。入手導線が冒頭にある | 入手は OS 選択を冒頭に置き、用途別実例で価値を見せる | **採用**: Get の OS 選択 + 成果物グループ。Home/Item で「用途→結果」の具体例を優先 | `Screens/Get ty-plus`, `Screens/Item Work Area` |
| Raycast Home (raycast.com) | タグライン→カテゴリ別拡張実例グリッド→Store 導線。外部追加の存在を実例つきで一度だけ示す | 本体説明の途中で拡張を実例 1 回だけ示し、発見は専用ページに集約 | **採用**: Home の community 言及は実例カード 1 枚のみ。検索・絞り込みは Tools に集約 | `Screens/Home`, `Screens/Tools` |
| Raycast Store (raycast.com/store) | Explore→Featured→一覧（名前+1行説明+作者）→フィルタ→ページネーション | 発見は「名前・何ができるか・作者」の比較単位 | **一部採用**: Tools は実データ 1 件なのでページネーション・人気順を作らず、項目にビジュアル結果ブロックを持たせて「効果」を比較可能にする | `Screens/Tools` |
| Raycast Kaomoji (拡張ページ) | タイトル+作者→Install→概要→Dependencies→License→Commands→Versions | 共有リンクの着地は対象・前提・結果・作者・条件・取得方法を単独で判断できる構成 | **採用**: Item を「効果図→要件→2 経路→share URL→メタ」の判断完結型に。Get を永続レール化 | `Screens/Item Work Area`, `Screens/Item Ease Pack` |
| Flow (aescripts.com/flow) | KBar3 同テンプレート。冒頭実写 + 「What's Flow?」+ 適用例の図解 | 価値は「適用前→適用後」の具体例で示す | **採用**: Item の BEFORE/AFTER work-area 図。見出しを隠しても操作対象と変化が追える構成 | `Screens/Item Work Area` |
| OBS Download | OS 選択→OS 別に Installer/Zip をまとめて提示→注意事項を各カード内に→代替導線 | 「何を入れるか」の決定を 1 画面の選択エリアに集約 | **採用**: Get を OS リスト + 選択 OS の成果物カード（zxp/zip・注意・GitHub assets 導線）に | `Screens/Get ty-plus` |
| OBS Quick Start | 「5 Easy Steps」→各 Step が実際にテストする操作→完了を明示 | 初回成功は「どこまでやればよいか」を手順の終端で定義 | **採用**: Get 下部の first run を install→panel→run→確認の段にし、成功判定を明示 | `Screens/Get ty-plus` |
| OBS Troubleshooting | 症状→原因を絞る Solutions（Quick Fix→個別→複合） | 復旧は「症状→確認→対処→同じ操作の再試行→成功判定」 | **採用**: Support を症状 index(340px) + 広い detail pane(~900px) の check→fix→retry→judge に。v3 の狭い段組み・語中改行を解消 | `Screens/Support` |
| itch.io dashboard | 全ページ・売上・分析の中央ハブ→Basic info→Content→Publishing→Updating | 公開は「受け手に何が見えるか」を公開前に確認、公開後は URL を渡す | **採用**: Publish に受け手 preview（実 Item ページ構造の再現）、Manage に状態・revision・share URL・revoke。販売 UI なし | `Screens/Publish`, `Screens/Manage` |

## 4. 画面設計（Screens ページ・全て 1440pt 実寸）

画面は 13 フレーム: Home, Tools, Tools-empty, Tools-offline, Item Work Area, Item Ease Pack, Get, Docs, Support, Publish, Manage, **Dashboard（signed-in）**, **Dashboard（signed-out）**。Dashboard は `web/src/components/publisher/Dashboard.tsx` の実構造（AccountBar → PackageList+PackageActions → PublishForm、未認証時は SignIn card）をそのまま設計したもので、統計ダッシュボードではなく「状態+操作」の面である。

| フレーム | 役割 | 主役の視覚素材 | 次の一手 | 操作後の変化 |
|---------|------|--------------|---------|------------|
| `Home` | R1+R2 | AE+パネル複合の実キャプチャ（hero）+ gather→place→run 3 枚の実キャプチャ | Download for macOS/Windows | Get ty-plus |
| `Tools` | R2 発見 | 検索+種類チップ行、work-area の結果カード（図解ビジュアル+効果文+作者+license+Get） | Open tool / Get file | Item へ |
| `Tools — empty` | R2 状態 | 0 件を正直に表示 + リセット導線 | Reset filters | 結果が戻る |
| `Tools — offline` | R2 状態 | catalog 未到達。ローカル機能は無影響と明記 | Retry | 再取得 |
| `Item Work Area` | R3+R4 | BEFORE/AFTER work-area 図 + 永続 Get レール（file/size/license/share link） | Download .jsx / Copy share link | AE で work area が選択範囲に変わる・⌘Z で復帰 |
| `Item Ease Pack` | R3+R4（community package 型） | 同一構造で preset package 版。Get カードに package import 手順 | Get package | Preset Library → workspace tile → run |
| `Get ty-plus` | R4 | OS リスト + 選択 OS の成果物カード + first run 段 | Download .zxp/.zip | パネルが AE に現れ最初の tool が動く |
| `Docs` | R5 学習 | 左 TOC + measure column の記事面 + 実キャプチャ + Prev/Next | ガイド遷移・症状は Support へ | — |
| `Support` | R5 | 症状リスト(340px) + 広い detail（CHECK/FIX/RETRY/STILL STUCK?） | 報告フォーム（ループ失敗時のみ） | 同じ操作の再試行で成功判定 |
| `Publish` | R6 | manifest フィールド + ZIP dropzone + visibility + 受け手 preview（実 Item 構造） | Publish / Save as draft | share URL が発行される |
| `Manage` | R6 | account bar + パッケージ状態行（status/revision/share URL/操作）+ GitHub Release sync | Copy link / New version / Revoke | 影響説明つきで公開停止・新版は新 revision |
| `Dashboard`（signed-in） | R6 状態+操作 | AccountBar（provider+sign out）→ PackageList（status badge+行操作）→ PublishForm（metadata/source/publishNow） | Publish package / Refresh | upsert で一覧に反映・publishNow で即公開 |
| `Dashboard`（sign-in） | R6 ゲート | SignIn card + policy note + Google/GitHub ボタン | Continue with … | returnTo=/dashboard で復帰 |

ナビゲーション（全公開画面共通）: `Home / Tools / Docs / Support` + 右端 `Get ty-plus`（primary）+ GitHub アイコン。サインインは Publish/Manage の dashboard 文脈に限定し、消費者ナビには置かない。フッターに Creators 列（Publish a tool / Manage packages / Dashboard sign-in）を設け、投稿導線を消費者導線から分離する。

## 5. 主要体験（実寸設計の 2 本 + 状態）

### J-first — 手持ち資産を持つ初見利用者（asset 保持者の連続動線）

監査の「J-first が手持ち資産を使わない」への対応として、gather→place→run を **検証済み実キャプチャ 3 枚**（preset-create / groups / workspace / preset-applied）で構成し、「作ったものが次のカットで呼び出せる」再利用までを 1 本にした。

1. `Home`: AE+パネル複合キャプチャと OS download が第一 viewport。gather→place→run の実キャプチャループで導入価値を判断
2. `Get ty-plus`: OS を選び v0.14.0 ZXP/ZIP を取得 → install → restart → panel open
3. AE で preset 作成（実キャプチャ）→ library で整理 → workspace に配置 → 選択レイヤーで実行 → work area 変化を確認（⌘Z で復帰）→ 次のカットでは step 5 から再開

ボード: `screens/flows/jFirst.webp`

### J-share — 投稿者が公開し、未ログインの受け手が AE で確かめる

監査の「J-share が公式 .jsx と community package を混在させる」「受け手 landing が浅い」への対応として、**1 つの例 package（Ease Curve Pack, preset）を publish→manage→recipient landing→2 分岐まで一貫して使う**。

1. `Publish`: manifest フィールド → ZIP upload → visibility → 受け手 preview（実 `/catalog/:contentId` の構造を再現したカード）→ publish
2. `Manage`: status/revision/share URL/copy・new version・revoke を状態行で管理
3. 受け手（未ログイン）が URL を直接開く → `Item Ease Pack` が単独で完結: 何が変わるか・要件・作者・license・Get カードが第一 viewport
4. 分岐: **未導入** → Get ty-plus → install → Preset Library import → workspace tile → run / **導入済み** → Preset Library → tile 配置 → クリック実行（実キャプチャ library.webp）

ボード: `screens/flows/jShare.webp`

### J-recover — いまの作業に戻る

症状の入口は Item の trouble リンク・Docs・Support の 3 箇所。`Support` は症状リストと detail pane を分け、detail は check→fix→retry→judge を全幅の縦 step で示す（v3 の狭い段組み・語中改行を解消）。catalog 未到達は `Tools — offline` として「ローカル機能は無影響」を明示する別状態。

ボード: `screens/flows/jRecover.webp`

状態の扱い: empty（`Tools — empty`）・offline/failure（`Tools — offline`）・公開後撤回（`Manage` の影響説明つき操作）を実フレームで設計済み。

## 6. 視覚・密度の方針（責務別）

- **Home = 作業の実演**: 実キャプチャのみを使い、抽象コピー・模式図・空の AE 画面で代用しない。図解が必要な箇所（Item の BEFORE/AFTER、Tools の結果ビジュアル）は「diagram — not a capture」と明記して実キャプチャと区別する。
- **Tools = 見比べ**: 検索・種類チップ・件数を一覧上部に集約。各項目はビジュアル + 効果文 + メタで比較可能な単位。実データが増えるまでページネーション・人気順は作らない。
- **Item = 判断と実行**: 効果図・要件・2 経路・確認/undo・share URL・メタを近接配置し、Get を右カラムの永続レールに置く。公式 script（.jsx 直実行）と community package（Preset Library import）の違いを手順で明示する。
- **Get = 状態と操作**: OS・形式・注意・最新版を 1 つの選択エリアに。初回成功の終端（work area が選択範囲になる）を明示。
- **Docs = 読書と復帰**: TOC・measure・Prev/Next で記事として完結させ、症状は Support へ逃がす。
- **Support = 回復ループ**: 症状選択→検証可能な check→番号付き fix→同じ操作の retry→成功判定。報告は最後。
- **Publish/Manage = 状態と操作**: 受け手に実際に見える構造・公開後の状態・revision/撤回の影響を主役に。
- 操作アイコンはラベルと併用。手順は番号付きで「どこを見れば変化が分かるか」を各段に添える。

## 6.5 デザインシステム層（v5 追加 — web/CEP 共通）

指摘「コンポーネントが web/CEP 共通なのに表示が足りない」「トークンが可変なのに変数化されていない」「アイコンを全て並べるべき」「アプリアイコンが古い」「レイアウト設計がなく Dashboard 機能を満たさない」への対応。全て `ty-plus.pen` 内の編集可能ノードで、値の正本は `packages/ui/src/tokens/designDefaults.ts`・`packages/ui/src/**`・`web/src/styles/layout.ts`・`web/src/components/publisher/`。

- **Tokens ページ（`Tokens` + `Tokens (cont.)`）**: `DESIGN_TOKENS_DEFAULTS` を 13 ドメイン（rgb-channels / semantic / color-primitives / ink / quickactions-cat / opacity / spacing / radius / typography / motion / zindex / layout-metrics / shell-metrics）に分類し全 380 件を一覧化。各行は token 名 + shipped 値 + 色見本。可変層は Pen 変数 22 個（`$tyAccent` `$tyText` `$tyPanel` `$tyWidget` `$tyApp` `$tySurface` `$tyStatusOk/Warn/Err` `$tySpace*` `$tyRadius*` `$tyText*` `$tyFontSystem`）として `SetVariables` 済みで、settings.ui.* への対応を明記。残りは出荷固定値または Settings → Tokens のユーザー上書き。
- **Components ページ拡張**: v4 の共有シートに加え、`@ty-plus/ui` の実 inventory を 17 spec セルで網羅 — Button 8 variant×3 size、IconButton、SegmentedControl、ViewModeToggle、Badge 5 tone、Fields 系（Input/SearchField/Textarea/NumberField/PathField/Checkbox/ListSelect/RangeField/ColorField/Swatch）、Surface 4 variant、MediaFrame、ScrollArea、Notice 4 tone、LoadingSpinner、DialogBody、AnchoredPopover、Icon 12/16/20、BrandMark。さらに Settings → ComponentPreviewSection の全群（Dialog Editors Token/Number/Color、Surface colors、Interactive states、PreviewCard、PresetIconEditor、MarkdownLiveEditor、CodeEditor、DirectoryBrowser list/icons、InputsPreview error/results/disabled）を別 7 セルで再現。
- **アイコンカタログ**: `lucide-react` から実際に import されている 45 アイコン全てをグリッド表示（lucide id + PascalCase 名）。Icon.tsx の 12/16/20 制約とライブラリ限定を明記。
- **Brand ページ**: 確定済みブランドマークの正本仕様。t-glyph（`BrandMark.tsx` = `ty-plus.svg` = `favicon.svg` の同一 path、viewBox 512）と favicon タイル（#1A1A1A rx≈21%）の 2 形態をサイズランプで提示し、既存アセット 9 点（favicon / ty-plus.svg / BrandMark / panel dark・light 23px / web black・white 1024 / touch 180 / share 1200×630）の用途と同期ルール（currentColor 継承・タイルは favicon のみ・23px PNG は再生成が必要）を一覧化。新規マークは作らず既存資産の導出のみ。
- **Layout ページ**: `web/src/styles/layout.ts` の座標系を図解 — container narrow/content/wide（768/1152/1440px + gutter 20/32/40px）、section flow/band/prose/flush のリズム値、12 列 grid（gap 32px・span 例・cols 2/3/4・モバイル 1 列化）、stack/cluster プリミティブ。
- **Dashboard 画面**: signed-in（AccountBar・PackageList 4 状態・PublishForm metadata/source/publishNow）と signed-out（SignIn card + Google/GitHub）の 2 実寸フレームを Screens に追加。

## 7. v3 → v4 比較（監査反例への対応・同一条件）

同じ利用条件（初見=手持ち資産あり / 投稿者→未ログイン受け手 / データ=work-area 1 件+community package 例 + v0.14.0）で、監査が NO-GO とした反例ごとに比較する。`Compare` ページに v3 の実レンダリング（`compare-v3/`）と v4 の初期 viewport（`screens/viewport/`）を並べたボードがある。

| 監査の反例 | v3 | v4 |
|-----------|----|----|
| Home hero が curve 編集の切り抜き | 抽象的なクローズアップが主役 | AE+パネル複合の実キャプチャ + OS download、続けて実キャプチャ 3 枚の gather→place→run |
| Gather/Place/Run の段組みが異常に狭い | 3 等分の細カラムで図が潰れた | 各段を横長カード（図 410px + 見出し + 説明）に再構成 |
| Get/Support の step card が圧縮・Support に語中改行 | 狭いカードに step を押し込み | Get は OS+成果物の横並び選択、Support は症状 340px + detail ~900px の全幅 step |
| Tools/Item が文字だらけ、Item detail が 3317px で Get が埋没 | テキスト積層、Get が末尾 | Item は効果図+要件+経路+Get レールを第一 viewport に集約（全高 約1500px、v3 の約3300px から半減） |
| Publish の recipient preview がテキスト要約 | 数行の説明文 | 実 `/catalog/:contentId` 構造（badges/title/author/effect/Get）を再現した preview カード |
| J-share が公式 .jsx と community package を混在 | 公式 script のみで package 経路が曖昧 | Ease Curve Pack（preset package）1 例で publish→manage→landing→installed/未導入分岐まで一貫 |
| J-first が手持ち資産を使わない | 汎用の導入説明のみ | preset 作成→整理→配置→実行の実キャプチャで「次のカットで再利用」まで描く |
| 参考サイトが DOM 観察のみ | AX/DOM 構造ベース | 全 10 ページを 1440×900 実ブラウザで撮影（`references/`） |

失われた文脈の点検: v3 の Home 検索は intent を Item に運ばなかった。v4 でも共有リンク着地は URL 自体が文脈を運ぶ設計を維持し、Item は単独で判断完結する。見出しと文章を隠しても、Item の BEFORE/AFTER 図・Get の OS カード・Support の番号付きループ・Tools の結果ビジュアルは操作対象と変化の対応が追える構成にした。

## 8. ファイル構成

- `ty-plus.pen`: 編集可能な設計正本。8 ページ — `Screens`（13 実寸フレーム）/ `Components`（v4 共有シート + @ty-plus/ui 全 inventory 17 セル + Settings ComponentPreview 7 セル + アイコンカタログ 45 点）/ `Tokens` + `Tokens (cont.)`（--ty-* 全 380 件 + 変数 22）/ `Brand`（確定マーク正本仕様）/ `Layout`（座標系図解）/ `Flows`（3 動線ボード）/ `Compare`（v3→v4 比較）。Pen 変数は計 33（汎用 11 + 製品トークン 22）。
- `references/`: 参考サイト 10 ページの実ブラウザ viewport キャプチャ（1440×900 WebP）。aescripts は実 Chrome、他は headless Chrome で取得。
- `compare-v3/`: 監査が引用した v3 実レンダリング + `viewport/` の 1440×900 初期 viewport 切り出し。
- `screens/pages/`: 全画面・デザインシステムページのレンダリング（WebP・scale 1。tokens/components はページ高が大きく 2x では 8192px 上限に達するため scale 1 で出力）。新規: `system/tokens.webp` `system/tokens-b.webp` `system/brand.webp` `system/layout.webp` `system/components.webp` `system/dashboard.webp` `system/dashboardSignIn.webp`。
- `screens/viewport/`: 各画面の初期 1440×900 viewport 切り出し（`.pen` の Flows/Compare が参照）。
- `screens/flows/`: `jFirst` / `jShare` / `jRecover` ボードのレンダリング。`screens/flows-all.webp` は Flows ページ全体、`screens/compare-all.webp` は Compare ページ全体。
- `assets/`: `.pen` が参照する検証済み実キャプチャ（preset-create / groups / workspace / preset-applied / library / onboarding 等、`docs/user-guide/screenshots/` 由来）。

## 9. 観測限界と未解決事項

- 参考サイトのキャプチャは **初期 viewport（1440×900）のみ**。ページ後半・ホバー/直後状態・モバイル幅は未観測。採用判断は観察した viewport の構造・密度・視覚的主従に基づく。
- `.pen` 内の画像参照は `./assets/` `./screens/viewport/` `./compare-v3/viewport/` の `.pen` 相対パス。全参照先の存在を機械的に検証済み（22 URL・missing 0）。Pen で開き直した際のパス解決は環境依存の可能性が残る。
- Pen の bounds/problems レポートには系統的な ~50px オフセットによる誤検知がある（全画面の `Main: partially clipped`、画像ノードの `partially clipped` 等）。実レンダリングで確認できる範囲では v4 のレイアウト欠陥（テキストの実オーバーフロー・Actions 行の圧縮）は修正済みだが、Hero Visual 等の bounds 値はノイズを含むため、最終的な画素評価はレビュー時の目視に委ねる。
- Item の BEFORE/AFTER と Tools の結果ビジュアルは模式図（「diagram — not a capture」と明記）。実キャプチャが用意できれば差し替える。
- v0.14.0 の配布物名・署名状態は GitHub Releases の asset 名から確認したが、インストール手順の詳細（Gatekeeper/署名の実挙動）は実機未検証。Get ページの注意書きは「Docs のガイド参照」に留め、断定的な回避手順は書いていない。
- i18n（10 ロケール）・モバイル/タブレット幅・フォーカス順・実際のクリック操作は設計対象外（Desktop 1440 基準）。実装工程で扱う。
