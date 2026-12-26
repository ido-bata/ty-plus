# AE クライアント移行の受入表

[現行の検証記録](e2e-acceptance/use-case-matrix.md) の OS・候補別結果を引き継ぐ。右端はネイティブ実機の状態。#1101 で全行を再判定する。

[プリセット](../user-guide/presets/index.md) の Local、Group、Animation、Code、Layer Comp、Footage、Import、Easing は順に C01〜C07（Footage と Import は C06）で作成し、C08〜C17 で管理・実行を確認する。Text Style は現行で非推奨。#1099 でデータ保持と再編集可否を確認する（未実施）。

| UC | 利用者の操作 | 現行結果 | 担当 | 新経路 | 実機 |
|---|---|---|---|---|---|
| UC-A01 | 初回起動 → onboarding 10 ステップ完了 → workspace 表示 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-A02 | 既存データでの起動 → layout/settings/theme 復元 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-A03 | panel-1〜5 の開閉と独立性 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-A04 | AE 再起動をまたぐ host bundle 常駐/self-heal | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1098 | 再起動後にメニューとパネルから実行 | 未実施 |
| UC-A05 | パネルを閉じて再度開く（10 回連続）| 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B01 | preset を tile として配置（toolbar/catalog/drag）| mac:自動PASS(AE2027 dev-0140@6ac4db15。作成dialog経路のみ。catalog/drag は未カバー) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B02 | widget を Add Widget dialog から追加 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B03 | tile 移動・リサイズ・削除・複製 | mac:自動PASS(AE2027 dev-0140@6ac4db15。移動+リサイズ。削除・複製は未カバー) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B04 | grid 設定（cell/gap/radius）変更 → live 反映 → reload 後維持 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B05 | レイアウトスナップショット保存→変更→復元→削除 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B06 | Undo/Redo | mac:自動PASS(AE2027 dev-0140@6ac4db15。widget tile move の undo/redo) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B07 | 複数パネル間の preset 配置移動 | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B08 | 背景エディタで color/pattern/image レイヤー編集 | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B09 | ControlPanel collapse/向き/位置変更 → reload 後維持 | mac:自動PASS(AE2027 dev-0140@6ac4db15。collapse state) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B10 | Layout Lock widget で編集ロック | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-B11 | 破損 workspace-N.json で起動・編集 | mac:自動PASS(AE2027 dev-0140@6ac4db15。起動側のみ。編集 gesture は未カバー) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-C01 | Local preset 作成（path 指定）→ presets.json + tile | mac:自動PASS(AE2027 dev-0140@6ac4db15。missing asset 拒否・footage 推論・duplicate path → distinct record) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C02 | Group preset 作成（folder 走査・icon rules） | mac:自動PASS(AE2027 dev-0140@6ac4db15。folder scan→presets.json+groups.json+group tile+catalog 展開) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C03 | Animation preset 作成（`.ffx` + AE save dialog） | mac:自動PASS(AE2027 dev-0140@6ac4db15。.ffx 未検出時の Create 拒否 + host no-selection guard) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C04 | Code preset 作成（Script/Expression） | mac:自動PASS(AE2027 dev-0140@6ac4db15。panel 作成 script→.jsx on disk+catalog record) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C05 | Layer/Comp preset 作成 | mac:自動PASS(AE2027 dev-0140@6ac4db15。AE-state 整合 outcome・失敗時 ghost record 非残留) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C06 | Footage/Import preset 作成・実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。両 dialog で record 生成、footage は AE へ import) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C07 | Easing preset 作成（カーブ→`.jsx`） | mac:自動PASS(AE2027 dev-0140@6ac4db15。cubic-bezier→.jsx under scriptRoot+data.easing record) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C08 | preset 編集（名前/説明/icon/メンバー） | mac:自動PASS(AE2027 dev-0140@6ac4db15。group edit: member list/Run/rename + preset edit rename round-trip) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C09 | preset 複製・削除 | 未実施（部分: journeys UC-J02 delete-attempt は host confirm gate まで確認） | #1099 | 登録、実行と削除 | 未実施 |
| UC-C10 | `.ffx` preset を選択レイヤーへ実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1087 | 移行コピーから選択層へ一度適用 | 未実施 |
| UC-C11 | `.jsx` script preset 実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C12 | footage preset 実行（PNG sequence 含む）| mac:自動PASS(AE2027 dev-0140@6ac4db15。dialog 作成→実行→AE import) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C13 | `.aex` plugin preset 実行 | 未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C14 | 実行失敗時の構造化エラー（alert 非モーダル）| mac:自動PASS(AE2027 dev-0140@6ac4db15。asset 欠落 preset の run 失敗が modal なく通知) / win:未実施 | #1099 | 登録、実行と削除 | 未実施 |
| UC-C15 | preset asset 欠落時の検出 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1099 | 登録、実行と削除 | 未実施 |
| UC-C16 | 破損 presets.json で起動・編集 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1099 | 登録、実行と削除 | 未実施 |
| UC-C17 | preset catalog browser（list/icon・検索・group 展開・hover actions）| 未実施（部分: journeys UC-J08 で grouped catalog・member 展開・実行を確認。検索・hover actions は未カバー） | #1099 | 登録、実行と削除 | 未実施 |
| UC-D01 | Add Widget dialog：検索・カテゴリ・view 切替・追加 | 未実施（部分: workspace UC-B02 で Add Widget dialog からの tile 追加を確認。検索・カテゴリ・view 切替は未カバー） | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D02 | easing：カーブ編集 → AE 選択キーフレームへ apply | mac:自動PASS(AE2027 dev-0140@6ac4db15。空選択 notice 経路) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D03 | easing：loop mode・複数セグメント・label colors | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D04 | easing：clipboard（copy/paste keyframe values）| 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D05 | align：選択レイヤー整列/分布 | mac:自動PASS(AE2027 dev-0140@6ac4db15。align-left) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D06 | anchor-point：9 方向 + apply all/comp | mac:自動PASS(AE2027 dev-0140@6ac4db15。top-left) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D07 | info widget：comp/project 情報表示 | mac:未実施(AE2027 dev-0140@6ac4db15 で SKIP: info widget が panel-1 に未 mount。fixture seed が必要) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D08 | font-viewer：フォント一覧・選択テキストへ適用 | mac:自動PASS(AE2027 dev-0140@6ac4db15。一覧+search filter。テキスト適用は未カバー) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D09 | directory-browser：遷移・filter・選択・preset 実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。open/search/遷移/選択。preset 実行は未カバー) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D10 | menu/quick-actions：クイック実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D11 | widget state 永続化（widgets/state/*.json）| mac:自動PASS(AE2026, 2026-11-15) / mac(AE2027 dev-0140@6ac4db15):未実施(SKIP: easing widget が panel-1 に未 mount。fixture seed が必要) / win:自動PASS | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-D12 | 破損 widgets.json で起動・編集 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E01 | 言語切替 → 全 surface 反映 → reload 後維持 | mac:自動PASS(AE2027 dev-0140@6ac4db15。app.json 経路 + Settings ListSelect UI 経路) / win:自動PASS（#121 修正・#122 merge 後の build で確認）| #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E02 | 外観色変更（accent/text/widget/panel）→ live → reload 維持 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15。smoke app.json 経路 + Settings ColorField/RangeField UI 経路) | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E03 | theme tokens 編集（Apply/Export/Import/reset）| 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E04 | support root 変更 → relocation/copy/delete → 全パネル reload | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E05 | preset/script/plugin root 変更 | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E06 | workspace backup export → 別状態で import | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E07 | update channel 変更 + check now | mac:自動PASS(AE2027 dev-0140@6ac4db15。channel 変更の app.json 永続化 + Updates surface の feed check 終端状態) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E08 | feedback 送信 | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E09 | inputs toggle（anchor/alignment gesture）| 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E10 | settings 保存失敗 → dialog alert 表示・データ非破壊 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-E11 | theme.css surface 間同時書込の直列化 | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-F01 | preset library：検索・view 切替・download → local catalog | mac:部分PASS(AE2027 dev-0140@6ac4db15。browse chrome/検索 field/view 切替/degraded empty state。download→catalog leg は live gateway 要) / win:部分PASS(AE2027 dev-0140@4e6c7ae3・online suite で browse chrome PASS。download→install→AE実行 leg は case 自動化済み・GUI session 障害で未実施) | #1096 | worker 経由の取得とオフライン復帰 | 未実施 |
| UC-F02 | notification center：list/detail/既読/sync | mac:自動PASS(AE2027 dev-0140@6ac4db15。seeded list→detail auto-mark read→toggle 永続化) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1096 | worker 経由の取得とオフライン復帰 | 未実施 |
| UC-F03 | offline/degraded → core 機能継続 | 未実施 | #1096 | worker 経由の取得とオフライン復帰 | 未実施 |
| UC-F04 | update feed 確認 | mac:自動PASS(AE2027 dev-0140@6ac4db15。feed check が終端 status に到達) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1096 | worker 経由の取得とオフライン復帰 | 未実施 |
| UC-F05 | notification feed 確認 | mac:自動PASS(AE2027 dev-0140@6ac4db15。empty cache → remote sync → items or empty に settle) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1096 | worker 経由の取得とオフライン復帰 | 未実施 |
| UC-G01 | debug console：ログ集約・filter・eval・clear | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1100 | 診断、導入、更新と復旧 | 未実施 |
| UC-G02 | console reopen で replay | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1100 | 診断、導入、更新と復旧 | 未実施 |
| UC-G03 | operation worker verify（spawn→accept→result→exit）| mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1096 | worker の起動、応答、終了 | 未実施 |
| UC-G04 | panel surface の unhandled error が console に出る | 未実施 | #1100 | 診断、導入、更新と復旧 | 未実施 |
| UC-H01 | host context 取得（getHostContext/ping）| win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1100 | 診断、導入、更新と復旧 | 未実施 |
| UC-H02 | 複数機能連続操作（preset 作成→配置→実行→保存→reload→再実行）| mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1101 | 両 OS で観測 | 未実施 |
| UC-H03 | 日本語 IME ON/OFF でのテキスト入力 | 未実施 | #1101 | 両 OS で観測 | 未実施 |
| UC-H04 | 日本語・空白・記号・長いパスでの preset/設定 | 未実施 | #1101 | 両 OS で観測 | 未実施 |
| UC-H05 | 表示倍率 100/125/150%・4K でのレイアウト | 未実施 | #1101 | 両 OS で観測 | 未実施 |
| UC-H06 | AE 2026 / 1 世代前での smoke | 未実施 | #1101 | 両 OS で観測 | 未実施 |
| UC-H07 | 未署名 worker の Windows SmartScreen/SAC 観察 | 未実施 | #1100 | 診断、導入、更新と復旧 | 未実施 |
| UC-H08 | ZXP インストール → 起動 | 未実施 | #1100 | ZXP と別の配布物で登録と起動を確認 | 未実施 |
| UC-H09 | 更新上書き → ユーザーデータ保持 → 旧版復旧 | 未実施 | #1100 | 診断、導入、更新と復旧 | 未実施 |
| UC-H10 | 30 分/2 時間の耐久（メモリ・CPU・ログ）| 未実施 | #1101 | 両 OS で観測 | 未実施 |
| UC-I01 | 破損 workspace-N.json 起動（D-09）| mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I02 | 破損 widgets.json 起動・編集（D-10）| mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I03 | 権限不足ディレクトリでの保存（D-12）| 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I04 | theme.css 破損で起動 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I05 | settings/app.json 破損で起動 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I06 | surface teardown/reload 連続（10 回）| 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I07 | AE 強制終了後の再起動 → 状態復元 | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-I08 | preset scan timeout/大量ファイル | 未実施 | #1098 | CPUI 入力と再読込 | 未実施 |
| UC-J01 | 初めて使う：インストール→起動→onboarding→preset 取込→最初の preset 実行 || #1096 | worker 経由の取得とオフライン復帰 | 未実施 |
| UC-J02 | preset を作って使う：作成→配置→実行→編集→削除 || #1099 | 削除後は複製からも実行不可（#1095） | 未実施 |
| UC-J03 | レイアウトを作る：widget 追加→tile 配置→背景→snapshot→reload 復元 || #1101 | 両 OS で観測 | 未実施 |
| UC-J04 | 外観を整える：Style/Tokens/Grid/言語変更→live 反映→reload 維持 || #1101 | 両 OS で観測 | 未実施 |
| UC-J05 | トラブルから復旧：破損検知→backup import→動作確認 || #1101 | 両 OS で観測 | 未実施 |
| UC-J06 | preset を渡す/受け取る：export→別環境 import→実行 || #1101 | 両 OS で観測 | 未実施 |
| UC-J07 | 日常業務：quick-actions/menu から preset 連続実行 || #1101 | 両 OS で観測 | 未実施 |
| UC-J08 | 実プリセットpack：階層group・サムネイル・.ffx実行 || #1101 | 両 OS で観測 | 未実施 |

## 判定の範囲

表の新経路は検査対象。現行版の合格をネイティブの合格には数えない。#1088 が原本保全と移行、#1090 が要求の失効、#1089 が欠測と比較条件を検査する。CEP の DOM、ホスト常駐、ZXP に依存する試験は現行版で継続する。ネイティブ版では CPUI で入力した結果、再起動後の AE 操作、配布物と復旧をそれぞれ実測する。

| 既存 UC と区別して確認する項目 | 実装とパネル接続 | 局所試験の観測対象 | Mac 実機 #1120 | 両 OS #1101 |
|---|---|---|---|---|
| 選択の記憶と呼び戻し | #1102 | 改名・並べ替え・消失・別プロジェクト・非表示 | 未実施 | 未実施 |
| IN 点基準のモーション | #1104 | 時刻・終値・順序・保存後の再計算 | 未実施 | 未実施 |
| 2 キー間のイーズ転写 | #1103 | 読取前後、相対曲線、指定外の不変性 | 未実施 | 未実施 |

実装と局所試験の進捗は各 PR の差分と対象テストで確認する。実機では実行前、実行後、Undo 後の AE 側の値と、手順・表示更新・再試行を記録する。
