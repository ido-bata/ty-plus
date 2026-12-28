# 公開サイト抜本 UI/UX 改善・第2ラウンド（#1161 監督再判定対応）

第1ラウンド（PR #1162、merge `73a7e60c`）は局所欠陥の修正として受理されたが、製品 Web の抜本改善は未達と再判定された。本書は再判定の受入条件に対応する評価軸・方法・結果を記録する。対象ペルソナは #1062 を正本とする: 主役は AE で映像を制作する非開発者の利用者。副ペルソナは共有したい制作者、第三は GitHub で開発するツール作者。

## 評価軸（実装前に確定）

各ルートを PC(1440×900) / tablet(834×1112) / mobile(390×844) で以下の軸に照らして before/after を比較する。

| 軸 | 問い |
| --- | --- |
| A1 見出しの可読性 | h1 が第一画面で判読でき、見出し階層が内容を予告するか |
| A2 主要行動の視認 | 消費者の主要行動（価値判断→DL、機能理解→DL/Docs、発見→詳細→取得）が迷いなく視認できるか |
| A3 実画面・制作結果の識別 | 実機キャプチャ・実動作デモが「何の画面か」を識別可能に示すか。同一画像のページ内/ページ間重複がないか |
| A4 情報の重複 | home と features で同じデモ・同じ構図を繰り返していないか。各ページが固有の役割を持つか |
| A5 操作の回数・遷移・迷い | 主要導線が実クリックで完了し、行き止まり・誤誘導がないか |
| A6 導入情報の事前取得 | DL 前に対象 OS/AE・配布形式・費用・導入手順・ライセンスが分かるか |
| A7 ペルソナ経路 | 「何ができるか→探す→無料で入手→AE で使う」が途切れず、開発者導線が消費者導線と分離されているか |

## 証跡方法

- **静止画**: `web/scripts/capture-screens.ts`（route 直接訪問 + menu 開閉検査）で全 12 ルート×3 viewport。before は merge 済み main `73a7e60c`、after は最終候補 SHA。`--require-clean` で未コミット差分なしを保証し、`capture-meta.json` に SHA・viewport・待機条件を記録する。
- **実操作**: `web/scripts/verify-journeys.ts`（本ラウンドで新設）が Playwright の実クリックで主要導線を踏み、各 step の遷移先・href・表示状態を JSONL に記録する。route 直接訪問の静止画をユーザージャーニーの証拠とは称さない。
- **環境**: ローカル `vite build --mode development` + `vite preview`。catalog/publisher は `TY_PLUS_PUBLISHER_ORIGIN` 経由で preview publisher Worker（本番相当の公開データ、現行公式 entry は `work-area` 1件）を参照する。`503` は障害として扱わず、正常系・空・失敗・復帰を区別して記録する。
- **判定の区別**: 機械検査（overflow/見出し/画像/console）、実画面の目視評価、未観測の製品体験（AE 実機での動作）を分けて記述する。捏造した UI 状態・未検証機能は掲載しない（`web/DESIGN-BRIEF.md` の imagery rules）。

## 変更内容（before `73a7e60c` → after）

| ルート | before の問題 | after の変更 |
| --- | --- | --- |
| `/` | hero 右側を背の高い対話デモが占め、tablet でコピー列が痩せ、features と同じデモを繰り返していた | hero は実ワークスペースキャプチャ（`workspace-widgets.webp`、初期表示・LCP 想定で eager）に置き換え。対話デモは `/features` 専有に。モザイク帯は `preset-grid.webp`（プリセットタイル実写）に差し替え |
| `/features` | home と同一の PresetStage と同一画像 3 点を再利用し、ページ固有の情報が薄かった | PresetStage は flagship として残し（サイト唯一の対話デモ）、surfaces 節は実画面で既に証明済みの内容をテキスト 2 行（widgets / appearance）に整理。同一ページ内の画像重複ゼロ |
| `/download` | DL 前に費用・形式・対応環境が文章から読み取る必要があった | 「At a glance」スペック一覧（Cost / Format / Host app / Platforms / Updates）を lead 直下に追加。10 ロケール対応 |
| `/docs` | 6 セクションが平坦なリストで、初見の読み順が不明瞭 | 「Get started」（user guide + installation）と「Reference」（main screen / presets / widgets / settings）の 2 グループに再編 |
| `/catalog` | 公開者向けリンクが消費者向け導入文の中に混在。詳細の戻るリンクが 14px でタッチターゲット未達 | publishLink を結果一覧の後の独立行へ移動。back リンクを bare（14px）から secondary sm ボタンへ変更し 24px 以上のターゲットに |
| header（全ルート） | モバイルメニューがクライアント遷移後も開いたまま残り、遷移先の上に被さった | `SiteHeader` が pathname 変化で popover を閉じる（journey J4 で before FAIL → after PASS を実測） |

## 結果

### 証跡の同一性

- **before**: merge 済み main `73a7e60c` の production build（`vite build --mode development` + `vite preview`、port 43123）。`capture-meta.json` の `dirtyPaths` は撮影時点の working tree 差分を示すが、配信 build は当該差分より前に作成されたもので、round-2 のソース変更を含まない。catalog/publisher は preview publisher Worker 経由で本番公開データ（`work-area` entry）を表示。
- **after**: `d681fcf8`、`--require-clean` で未コミット差分なしを機械保証（`dirty: false`）。その後の review 対応 commit `f941de4f` は SiteHeader の遷移時 menu 閉鎖条件（query のみの遷移・reopen フラグ）と journey script の件数検査強化のみで、静止画の描画には影響しない。
- 静止画: 12 ルート × 3 viewport（desktop 1440×900 / tablet 834×1112 / mobile 390×844）× before/after = 309 枚の PNG + `capture-meta.json`（menu 開閉・アンカー位置の全 assertion 記録）。PR 閲覧用に変更のあった 6 ルート × 3 viewport の top shot 36 枚を `docs/assets/web_ux_1161_r2/{before,after}/{desktop,tablet,mobile}/` へ webp で commit。

### 実操作 journey（`web/scripts/verify-journeys.ts`、Playwright 実クリック）

| journey | before | after |
| --- | --- | --- |
| J1 消費者導線（home→DL CTA→OS asset→Docs） | 7/8。`nav-docs` は script の strict-mode 違反（修正済み、製品不具合ではない） | PASS |
| J2 catalog 正常系（一覧→検索 `work`→`work-area` 詳細→asset DL→install CTA） | 8/10。load/search/detail/install-cta は実データ `work-area` で PASS。`catalog-download` の href 検査 ×2 viewport は script 側の想定違い（修正済み） | PASS |
| J3 docs→installation 導線 | PASS | PASS |
| J4 mobile menu→Features 遷移 | **FAIL**: `menu still open after navigation`（実バグ） | **PASS**: 遷移で menu が閉じることを実測 |

before は 18/22、after は **22/22 PASS**。J4 の失敗は製品側の実バグで、`SiteHeader` の遷移監視で修正した。`f941de4f` で件数検査を「表示が可視で数値を含む」ことを必須とする形に強化した後、最終 build で再実行して 22/22 PASS（`q=work Showing 1–1 of 1` の実データ件数を確認）。

### 機械監査（`.tmp/audit.ts`、36 条件）

- overflow-x / 見出しスキップ / h1 数 / 画像 alt・破損 / 小ターゲット: after 全ルート FAIL 0。
- before→after で解消した指摘: catalog 詳細の back リンク 94×14px（ターゲット高 24px 未満）→ secondary sm ボタン化で解消（共有コンポーネントの className override は web-design ルールで禁止のため variant 側で解決）。

### 評価軸ごとの判定

- **A1/A2**: hero が実ワークスペースキャプチャになり「実際の制作結果」が第一画面で識別可能に。DL/spec/docs の主要行動は before 同様に明確で、download は spec 一覧で判断材料を前置き。
- **A3**: home と features の PresetStage 重複を解消（features 専有）。home mosaic は preset-grid の実写に。ページ内画像重複ゼロ。
- **A4**: ページ役割の分離 — home=価値証明+導線、features=対話デモ+機能詳細、download=入手、docs=学習導線。
- **A5**: J1–J4 の実クリックで遷移・href・状態を記録。行き止まりは J4 の menu 残存のみで修正済み。
- **A6**: download spec（Cost/Format/Host/OS/Updates）が lead 直下に追加され、DL 前の判断材料が揃う。
- **A7**: 消費者導線（home→download→docs）と catalog の publish 導線を分離（publishLink を結果の後段へ）。

### 未検証・残課題

- AE 実機でのインストール・動作は対象外（サイトの情報設計のみが本 Issue の範囲）。
- 画像の最終的な美的評価は第三者レビュー待ち。構造・重複・導線は機械検査と実操作で担保。
- before 静止画は build 時点で clean だが `capture-meta.json` の `dirty` フラグは working tree 基準のため true と記録される（上記「証跡の同一性」参照）。
