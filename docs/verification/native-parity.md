# AE クライアント移行の受入表

[現行の検証記録](e2e-acceptance/use-case-matrix.md) にある 91 件を、#1086 の監査起点 a34cf4ab と #1113・#1116・#1117・#1118・#1115 の変更に対応付けた。#1121〜#1125・#1143 の作業分はこのブランチで確認できる範囲を記載した。現行結果は CEP 版の記録で、右端はネイティブ版の macOS と Windows の実測を示す。#1120 の Mac 先行実証、#1101 の両 OS での受入、公開判断はそれぞれ別に行う。

担当欄は残る確認または開発を引き継ぐ Issue。接続欄の「接続」は記載した実装範囲でパネルから利用可能、「一部」は操作の一部だけが利用可能、「タブ」は 1 ドック内の論理面、「開発」は試験ビルド限定、「未接」は検査処理や基礎機能まで、「なし」はその目的への経路が未実装。局所欄は下記の試験群を参照し、「未」はその操作を検査していない。製品上の不足と実機に残る確認を区別する。

| UC | 利用者の操作 | 現行結果 | 担当 | 実装範囲 | 接続 | 局所 | 残る実装・確認 | 実機 |
|---|---|---|---|---|---|---|---|---|
| UC-A01 | 初回起動 → onboarding 10 ステップ完了 → workspace 表示 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1121 | 新規コピー作成と保存先の選択 | 一部 | 保存 | 旧版の初回案内で選べた項目と最初の操作までを照合 | 未実施 |
| UC-A02 | 既存データでの起動 → layout/settings/theme 復元 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1121・#1123 | 旧版を閉じた状態で移行し、配置と操作設定を再読込 | 一部 | 移行 | テーマ、全設定、原本の不変を再起動後に照合 | 未実施 |
| UC-A03 | panel-1〜5 の開閉と独立性 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1121 | 5 つの論理パネルで検索・配置履歴を分離 | タブ | 配置 | AE の実ドック開閉と再生成後の独立性を確認 | 未実施 |
| UC-A04 | AE 再起動をまたぐ host bundle 常駐/self-heal | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1121 | 通常操作のホスト接続に aepic を使用 | なし | 未 | 旧版の常駐処理が受け持つ復旧を再起動後に確認 | 未実施 |
| UC-A05 | パネルを閉じて再度開く（10 回連続） | 未実施 | #1121 | 非表示を検出した時点で要求を失効。表示世代の切替で旧要求を退役させることを display::tests で検査。検出前の再表示は未保証 | 未接 | 要求 | 10 回連続開閉時の重複実行、応答とメモリを測定 | 未実施 |
| UC-B01 | preset を tile として配置（toolbar/catalog/drag） | mac:自動PASS(AE2027 dev-0140@6ac4db15。作成dialog経路のみ。catalog/drag は未カバー) / win:未実施 | #1121 | 登録から配置先を選択し、複数のパネルに配置 | 一部 | 入力 | 従来の入力経路からも同じ結果に到達できるか確認 | 未実施 |
| UC-B02 | widget を Add Widget dialog から追加 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1121 | ボードの配置編集中にウィジェットを選んで追加し、配置を保存 | 接続 | 入力 | AE の実ドックで追加後のフォーカスを確認 | 未実施 |
| UC-B03 | tile 移動・リサイズ・削除・複製 | mac:自動PASS(AE2027 dev-0140@6ac4db15。移動+リサイズ。削除・複製は未カバー) / win:未実施 | #1121 | 配置別の移動・サイズ変更・複製と確認後の単体取り外し | 接続 | 配置 | 旧位置・別の複製・登録を取り違えないことを実ドックで確認 | 未実施 |
| UC-B04 | grid 設定（cell/gap/radius）変更 → live 反映 → reload 後維持 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1121 | workspace.grid の一辺・間隔・角丸を読み直し、描画と押下に共用 | 一部 | 配置 | 設定画面からの保存と即時反映を接続 | 未実施 |
| UC-B05 | レイアウトスナップショット保存→変更→復元→削除 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1121 | 各面に位置を一つ保存・削除・復元。構成変更後は旧世代を拒否 | 一部 | 配置 | 複数保存と管理を確認 | 未実施 |
| UC-B06 | Undo/Redo | mac:自動PASS(AE2027 dev-0140@6ac4db15。widget tile move の undo/redo) / win:未実施 | #1121 | 配置の Undo と Redo を AE の Undo から分離 | 接続 | 配置 | 実ドックの再読込、編集ロックと同時の挙動を確認 | 未実施 |
| UC-B07 | 複数パネル間の preset 配置移動 | 未実施 | #1121 | 同一 ID の複製を区別し、移動先を確保してから元の配置を外す | 一部 | 配置 | 途中終了時に両面に残る配置の回復と移動の取り消し | 未実施 |
| UC-B08 | 背景エディタで color/pattern/image レイヤー編集 | 未実施 | #1121 | 保存済み背景文書を読み、color/pattern/image レイヤーを device pixel で合成して盤面背面へ描画。画像は管理ファイル検査つきの全解像度デコードで、URL・欠落・破損は層を飛ばす。盤面タブの「背景」からレイヤーの追加・並べ替え・削除・色/パターン/画像の編集を行い、読み込み時の文書を照合して原子的に保存する。編集中の下書きはエディタ内の合成プレビューへ即時反映され、盤面背面への反映は保存後になる | 一部 | 入力・保存 | 実ドックで画像の合成、欠落時の代替表示、再起動後の復元を確認 | 未実施 |
| UC-B09 | ControlPanel collapse/向き/位置変更 → reload 後維持 | mac:自動PASS(AE2027 dev-0140@6ac4db15。collapse state) / win:未実施 | #1121 | ボードごとに折り畳み・向き・位置を保存。ツールバーは浮かせず、ボード内の上・中・下段に表示 | 一部 | 未 | 7 条件で配置と操作を再確認。AE の実ドックでの表示は未確認 | 未実施 |
| UC-B10 | Layout Lock widget で編集ロック | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1121 | 編集を許可したパネルだけで配置を変更 | 一部 | 配置 | ウィジェットからの切替と再起動後の状態を確認 | 未実施 |
| UC-B11 | 破損 workspace-N.json で起動・編集 | mac:自動PASS(AE2027 dev-0140@6ac4db15。起動側のみ。編集 gesture は未カバー) / win:未実施 | #1121 | 未知形式や不正座標の上書きを拒否 | 一部 | 配置 | 原本を保全した復旧から再編集まで確認 | 未実施 |
| UC-C01 | Local preset 作成（path 指定）→ presets.json + tile | mac:自動PASS(AE2027 dev-0140@6ac4db15。missing asset 拒否・footage 推論・duplicate path → distinct record) / win:未実施 | #1124 | 管理下の既存ファイルを検証し、種別と参照を登録 | 一部 | 登録 | 種類別の作成・実行可否と実機への反映を確認 | 未実施 |
| UC-C02 | Group preset 作成（folder 走査・icon rules） | mac:自動PASS(AE2027 dev-0140@6ac4db15。folder scan→presets.json+groups.json+group tile+catalog 展開) / win:未実施 | #1124 | 管理下のフォルダーを走査してグループを作り、構成を展開 | 一部 | 登録 | 既存の階層・アイコン規則の全設定と大量走査を照合 | 未実施 |
| UC-C03 | Animation preset 作成（`.ffx` + AE save dialog） | mac:自動PASS(AE2027 dev-0140@6ac4db15。.ffx 未検出時の Create 拒否 + host no-selection guard) / win:未実施 | #1124 | 既存の .ffx を登録し、選択対象を照合 | なし | 未 | AE の保存ダイアログから新規作成を確認 | 未実施 |
| UC-C04 | Code preset 作成（Script/Expression） | mac:自動PASS(AE2027 dev-0140@6ac4db15。panel 作成 script→.jsx on disk+catalog record) / win:未実施 | #1124 | 既存 JS・JSX の内容と実行先を毎回確認 | なし | 未 | スクリプトと式の新規作成、保存先と信頼確認を検証 | 未実施 |
| UC-C05 | Layer/Comp preset 作成 | mac:自動PASS(AE2027 dev-0140@6ac4db15。AE-state 整合 outcome・失敗時 ghost record 非残留) / win:未実施 | #1124 | 記憶は既存レイヤーの選択のみ。構成の作成は未実装 | なし | 未 | レイヤーやコンポ自体の作成・復元を検証 | 未実施 |
| UC-C06 | Footage/Import preset 作成・実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。両 dialog で record 生成、footage は AE へ import) / win:未実施 | #1124 | 保存データの原本保持 | なし | 未 | Footage と Import の作成・取込・実行を検証 | 未実施 |
| UC-C07 | Easing preset 作成（カーブ→`.jsx`） | mac:自動PASS(AE2027 dev-0140@6ac4db15。cubic-bezier→.jsx under scriptRoot+data.easing record) / win:未実施 | #1124 | 曲線を再編集可能な設定として保存 | 一部 | 制作 | 既存の JSX 形式と相互利用できる範囲を確認 | 未実施 |
| UC-C08 | preset 編集（名前/説明/icon/メンバー） | mac:自動PASS(AE2027 dev-0140@6ac4db15。group edit: member list/Run/rename + preset edit rename round-trip) / win:未実施 | #1124 | 名前・説明・画像・メンバー・再指定を別々に保存 | 一部 | 登録 | 実際の編集と旧版での読込、表示を確認 | 未実施 |
| UC-C09 | preset 複製・削除 | 未実施（部分: journeys UC-J02 delete-attempt は host confirm gate まで確認） | #1124 | 複製、取消、登録解除時の参照失効。元ファイルは保持 | 接続 | 登録 | 各形式で登録解除前後の保存状態を実測 | 未実施 |
| UC-C10 | `.ffx` preset を選択レイヤーへ実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1124 | ホスト呼出の直前に選択、配置、ファイルを再解決 | 接続 | 適用 | 2 層への適用、非対象不変、再表示、1 回の Undo を実測 | 未実施 |
| UC-C11 | `.jsx` script preset 実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1124 | 単体 UTF-8 の JS と JSX を毎回承認。JSXBIN は配置不可 | 接続 | 承認 | 認定済みの試験用スクリプトで実行を確認。JSXBIN と外部依存は別途対応 | 未実施 |
| UC-C12 | footage preset 実行（PNG sequence 含む） | mac:自動PASS(AE2027 dev-0140@6ac4db15。dialog 作成→実行→AE import) / win:未実施 | #1124 | 既存レコードを保持 | なし | 未 | 静止画・連番等の取込と既存項目との衝突を確認 | 未実施 |
| UC-C13 | `.aex` plugin preset 実行 | 未実施 | #1124 | 既存レコードを保持 | なし | 未 | 対象形式と OS でプラグイン実行を確認 | 未実施 |
| UC-C14 | 実行失敗時の構造化エラー（alert 非モーダル） | mac:自動PASS(AE2027 dev-0140@6ac4db15。asset 欠落 preset の run 失敗が modal なく通知) / win:未実施 | #1124 | 無変更・一部変更・結果不明を分離 | 一部 | 要求 | 実際のエラーとパネル表示・再開手順を照合 | 未実施 |
| UC-C15 | preset asset 欠落時の検出 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1124 | 素材欠落を検出し再指定を検査 | 一部 | 適用 | 同じセッションで復旧から再実行を確認 | 未実施 |
| UC-C16 | 破損 presets.json で起動・編集 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1124 | 破損と未知形式は上書きせず中止 | 一部 | 登録 | 保全したデータからの復旧・編集を確認 | 未実施 |
| UC-C17 | preset catalog browser（list/icon・検索・group 展開・hover actions） | 未実施（部分: journeys UC-J08 で grouped catalog・member 展開・実行を確認。検索・hover actions は未カバー） | #1124 | 一覧・検索・構成・先頭 256 件の画像確認と名前の代替表示 | 一部 | 登録 | 長い説明・大量素材・全操作への到達を確認 | 未実施 |
| UC-D01 | Add Widget dialog：検索・カテゴリ・view 切替・追加 | 未実施（部分: workspace UC-B02 で Add Widget dialog からの tile 追加を確認。検索・カテゴリ・view 切替は未カバー） | #1121 | ウィジェット専用の選択画面で検索・絞り込み・表示切替を行い、ボードに追加 | 接続 | 入力 | AE の実ドックで日本語検索を確認 | 未実施 |
| UC-D02 | easing：カーブ編集 → AE 選択キーフレームへ apply | mac:自動PASS(AE2027 dev-0140@6ac4db15。空選択 notice 経路) / win:未実施 | #1122 | 独立スカラーの隣接 2 キーの曲線を採取し、ハンドルを編集・反転 | 一部 | 制作 | 実際の読戻し、区間外不変と Undo を確認 | 未実施 |
| UC-D03 | easing：loop mode・複数セグメント・label colors | 未実施 | #1122 | 連続する各区間に同じカーブを適用し、共有キーは1回だけ変更。カーブと一緒にラベル色を保存し、適用後に色を照合 | 一部 | 制作 | ループの作成・解除を実装。実機で複数区間の速度、両端の補間、ラベルを確認 | 未実施 |
| UC-D04 | easing：clipboard（copy/paste keyframe values） | 未実施 | #1122 | 1次元の数値プロパティから全キー値をコピー。貼り付け先の時刻と変更前後の値を確認し、先頭から共通する件数だけ置換 | 一部 | 制作・入力 | 実機で対象変更時の中止、範囲外の値の保持と Undo を確認 | 未実施 |
| UC-D05 | align：選択レイヤー整列/分布 | mac:自動PASS(AE2027 dev-0140@6ac4db15。align-left) / win:未実施 | #1122 | 時間 5 操作と独立した静的 2D 層の位置整列 6 方向・分布 2 軸 | 一部 | 制作 | 変形の制約、実座標、時間変更後の相対キー位置を実測 | 未実施 |
| UC-D06 | anchor-point：9 方向 + apply all/comp | mac:自動PASS(AE2027 dev-0140@6ac4db15。top-left) / win:未実施 | #1122 | 独立した静的 2D 層の選択に対して 9 方向と位置補正 | 一部 | 制作 | 全体・コンポ基準、変形、実機の表示位置と Undo を確認 | 未実施 |
| UC-D07 | info widget：comp/project 情報表示 | mac:未実施(AE2027 dev-0140@6ac4db15 で SKIP: info widget が panel-1 に未 mount。fixture seed が必要) / win:未実施 | #1122 | Quick でコンポと選択層の情報を表示 | 接続 | 読取 | 選択・コンポ切替時の表示内容を実測 | 未実施 |
| UC-D08 | font-viewer：フォント一覧・選択テキストへ適用 | mac:自動PASS(AE2027 dev-0140@6ac4db15。一覧+search filter。テキスト適用は未カバー) / win:未実施 | #1122 | 既存設定を保持 | なし | 未 | フォント検索、対象テキスト、適用後の書体を確認 | 未実施 |
| UC-D09 | directory-browser：遷移・filter・選択・preset 実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。open/search/遷移/選択。preset 実行は未カバー) / win:未実施 | #1122 | 登録済み素材をフォルダー別に表示。`assets/workspace` 内の FFX は絞り込んで選び、確認後に登録できる。プリセットはボードで明示的に適用する | 一部 | 未 | 管理範囲外の閲覧と閲覧位置の保存は未対応。管理フォルダーの新しい入力試験と実ドックでの動作を確認 | 未実施 |
| UC-D10 | menu/quick-actions：クイック実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1122 | Quick とタイルが名前付き Fade・Easing を再計算し、再確認から適用 | 一部 | 要求 | 他のクイック操作、実機での対象切替と連続実行を確認 | 未実施 |
| UC-D11 | widget state 永続化（widgets/state/*.json） | mac:自動PASS(AE2026, 2026-11-15) / mac(AE2027 dev-0140@6ac4db15):未実施(SKIP: easing widget が panel-1 に未 mount。fixture seed が必要) / win:自動PASS | #1121・#1122 | 設定の保存とパネルごとの履歴 | 一部 | 配置 | 既存の各ウィジェット状態を保存し再読込 | 未実施 |
| UC-D12 | 破損 widgets.json で起動・編集 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1121 | 未知の定義を持つ素材を保護 | 一部 | 移行 | 破損した定義の検出から復旧・編集まで確認 | 未実施 |
| UC-E01 | 言語切替 → 全 surface 反映 → reload 後維持 | mac:自動PASS(AE2027 dev-0140@6ac4db15。app.json 経路 + Settings ListSelect UI 経路) / win:自動PASS（#121 修正・#122 merge 後の build で確認） | #1123・#1143 | 設定、ナビゲーション、整列・アンカーの確認と無効理由を日英で往復し、名称と選択を保持 | 一部 | 設定 | 未翻訳の画面と実ドックでのフォーカス復帰、再起動後の表示を確認 | 未実施 |
| UC-E02 | 外観色変更（accent/text/widget/panel）→ live → reload 維持 | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15。smoke app.json 経路 + Settings ColorField/RangeField UI 経路) | #1123・#1143 | 色と背景の不透明度をプレビューし、言語を戻しても設定を維持 | 一部 | 設定 | 実ドックの配色、文字と背景の視認性を確認 | 未実施 |
| UC-E03 | theme tokens 編集（Apply/Export/Import/reset） | 未実施 | #1123・#1143 | 色と設定の JSON を出力・取込・初期化。旧 CSS の対応色もプレビュー可能 | 一部 | 設定 | 全トークンと既存テーマの往復を照合 | 未実施 |
| UC-E04 | support root 変更 → relocation/copy/delete → 全パネル reload | 未実施 | #1123・#1143 | 管理下のコピーと保存先を切替。設定、承認、旧配置を失効し、再読込で復帰 | 一部 | 設定 | 配布版の世代切替と全画面の反映。原本削除は実行しない | 未実施 |
| UC-E05 | preset/script/plugin root 変更 | 未実施 | #1143 | 移行と復元で管理下の保存先を変更。外部パスは記録のみ保持 | 一部 | 設定 | 個別の外部フォルダー選択とプラグインの扱いを確認 | 未実施 |
| UC-E06 | workspace backup export → 別状態で import | 未実施 | #1143 | バックアップを作成し、別コピーに復元。5 面の配置、画像、グループ、名前付き操作を再読込 | 一部 | 設定 | 配布世代と新形式の配置 ID での確認、実素材の再接続 | 未実施 |
| UC-E07 | update channel 変更 + check now | mac:自動PASS(AE2027 dev-0140@6ac4db15。channel 変更の app.json 永続化 + Updates surface の feed check 終端状態) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1125・#1145 | 購読先の確認、再承認、取得、適用予約、破損予約の隔離と再予約を接続 | 一部 | 配布 | 停止後の起動と結果表示を接続し、実通信・実署名で確認 | 未実施 |
| UC-E08 | feedback 送信 | 未実施 | #1123・#1143 | 下書きの検証と模擬応答を表示。外部送信なし | 一部 | 設定 | 既存の送信契約と拒否・通信失敗の表示を確認 | 未実施 |
| UC-E09 | inputs toggle（anchor/alignment gesture） | 未実施 | #1122・#1123・#1143 | 位置とアンカーのドラッグを個別に切替。無効時は通常ボタン、確定前は書き込みなし | 一部 | 設定 | 実ドックでスクロールとジェスチャーの競合、確定と Undo を確認 | 未実施 |
| UC-E10 | settings 保存失敗 → dialog alert 表示・データ非破壊 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1123・#1143 | 無変更、退避だけ完了、本体だけ変更、結果不明を区別。再読込後に復元を再試行 | 一部 | 設定 | 実 OS の書き込み失敗表示と復帰を確認 | 未実施 |
| UC-E11 | theme.css surface 間同時書込の直列化 | 未実施 | #1123・#1143 | コピーを排他し、同じ項目の競合を拒否。無関係な変更は維持 | 一部 | 設定 | 既存 theme.css の同時編集と競合回復を照合 | 未実施 |
| UC-F01 | preset library：検索・view 切替・download → local catalog | mac:部分PASS(AE2027 dev-0140@6ac4db15。browse chrome/検索 field/view 切替/degraded empty state。download→catalog leg は live gateway 要) / win:部分PASS(AE2027 dev-0140@4e6c7ae3・online suite で browse chrome PASS。download→install→AE実行 leg は case 自動化済み・GUI session 障害で未実施) | #1096・#1098・#1142 | 単体の旧 ID 照合、旧パッケージの退避・新版登録・削除前確認 | 一部 | 取得 | 署名済み worker で実通信と表示形式を確認 | 未実施 |
| UC-F02 | notification center：list/detail/既読/sync | mac:自動PASS(AE2027 dev-0140@6ac4db15。seeded list→detail auto-mark read→toggle 永続化) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1096・#1098 | 通知の一覧、詳細、既読保存と再読込 | 接続 | 通知 | 実際のフィード更新と既読状態を照合 | 未実施 |
| UC-F03 | offline/degraded → core 機能継続 | 未実施 | #1096・#1098・#1142 | 取得失敗時にファイルと通知を保持。退避版を再取得せず復元 | 一部 | 取得 | 実際の通信断・通信中にローカル操作を繰り返す | 未実施 |
| UC-F04 | update feed 確認 | mac:自動PASS(AE2027 dev-0140@6ac4db15。feed check が終端 status に到達) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1096・#1125・#1142 | パッケージの更新と復元、製品の配布候補を別に検査 | 一部 | 配布 | 製品の取得と切替までを接続 | 未実施 |
| UC-F05 | notification feed 確認 | mac:自動PASS(AE2027 dev-0140@6ac4db15。empty cache → remote sync → items or empty に settle) / win:PASS(AE2027 dev-0140@4e6c7ae3・online suite) | #1096・#1098 | 通知応答の検証とキャッシュ | 接続 | 通知 | 実フィードと破損応答からの復旧を確認 | 未実施 |
| UC-G01 | debug console：ログ集約・filter・eval・clear | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1100・#1125 | 検証ビルドに限定した診断と固定入力 | 開発 | 診断 | 任意評価を開放せず、ログとエラーの表示・消去を実測 | 未実施 |
| UC-G02 | console reopen で replay | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1100・#1125 | 同一セッションの診断履歴を保持 | 開発 | 診断 | パネル再表示後の連番と履歴を実測 | 未実施 |
| UC-G03 | operation worker verify（spawn→accept→result→exit） | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1096・#1125・#1145 | 署名・版・能力を照合。試行応答と通常起動時の確認を分離 | 一部 | 通信 | 両 OS で実署名のパネルから起動と終了を実測 | 未実施 |
| UC-G04 | panel surface の unhandled error が console に出る | 未実施 | #1100・#1125 | 診断イベントと絞り込み | 開発 | 診断 | 実際の未処理エラーと出所の表示を照合 | 未実施 |
| UC-H01 | host context 取得（getHostContext/ping） | win:自動PASS / mac:自動PASS(AE2027 dev-0140@6ac4db15) | #1125 | 試験ビルドのホスト識別と OS・CPU 情報 | 開発 | 診断 | 認定したホストと観測結果を比較 | 未実施 |
| UC-H02 | 複数機能連続操作（preset 作成→配置→実行→保存→reload→再実行） | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:未実施 | #1124 | 取得から再読込・適用・登録解除までの局所試験 | 一部 | 取得 | 作成から再実行までを同じ環境で連続測定 | 未実施 |
| UC-H03 | 日本語 IME ON/OFF でのテキスト入力 | 未実施 | #1098 | CPUI の変換中、文字確定、Enter で誤実行ゼロ | 一部 | 入力 | 各 OS の IME と実際のキーボードで確認 | 未実施 |
| UC-H04 | 日本語・空白・記号・長いパスでの preset/設定 | 未実施 | #1123・#1124・#1143 | 長い日本語名と管理下のファイル参照 | 一部 | 移行 | 各 OS で空白・記号・長いパスを含む実素材を確認 | 未実施 |
| UC-H05 | 表示倍率 100/125/150%・4K でのレイアウト | 未実施 | #1121 | 240・360・600 論理 px の 1 倍と 2 倍。全画面や 4K は未検査 | 一部 | 入力 | 100・125・150 % と 4K の実際のドックで測定 | 未実施 |
| UC-H06 | AE 2026 / 1 世代前での smoke | 未実施 | #1101 | aepic v0.2.0 の SDK 型検査 | 未接 | 未 | 各対応世代の AE で実行 | 未実施 |
| UC-H07 | 未署名 worker の Windows SmartScreen/SAC 観察 | 未実施 | #1125・#1145 | Windows の配置、署名元、形式を照合。未署名なら起動しない | 一部 | 配布 | 実環境の Authenticode と SmartScreen・SAC を確認 | 未実施 |
| UC-H08 | ZXP インストール → 起動 | 未実施 | #1125・#1145 | ZXP と ZIP を区別。新規・旧版移行の両方で起動先を模擬確認 | 未接 | 配布 | 両 OS の導入、旧版からの移行、初回のパネル起動を実測 | 未実施 |
| UC-H09 | 更新上書き → ユーザーデータ保持 → 旧版復旧 | 未実施 | #1125・#1145 | 書込中は延期。候補を隔離して試行し、応答不一致・中断・初回起動失敗で復旧 | 一部 | 配布 | 署名済み更新プログラムと実際のパネルで切替・復旧を確認 | 未実施 |
| UC-H10 | 30 分/2 時間の耐久（メモリ・CPU・ログ） | 未実施 | #1101 | 未測定 | なし | 未 | 隔離環境で 30 分・2 時間の CPU・メモリ・ログを記録 | 未実施 |
| UC-I01 | 破損 workspace-N.json 起動（D-09） | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1121 | 不正な配置の上書きを防止 | 一部 | 配置 | 隔離コピーから復旧し起動確認 | 未実施 |
| UC-I02 | 破損 widgets.json 起動・編集（D-10） | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1121 | 定義の型・参照の検査 | 一部 | 移行 | 破損通知と復旧後の再編集を確認 | 未実施 |
| UC-I03 | 権限不足ディレクトリでの保存（D-12） | 未実施 | #1123・#1143 | 読み取り専用の本体と既存の退避版を保護 | 一部 | 設定 | 各 OS でディレクトリ書き込み拒否時の表示とファイルを照合 | 未実施 |
| UC-I04 | theme.css 破損で起動 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1143 | 旧 CSS の対応色を検証。破損時はパネル設定で表示し、修正後に再読込とプレビュー | 一部 | 設定 | 既存の全トークンと実ドックの初期表示を確認 | 未実施 |
| UC-I05 | settings/app.json 破損で起動 | mac:自動PASS(AE2027 dev-0140@6ac4db15) / win:自動PASS | #1123・#1143 | 破損したバイト列の別名退避と復旧の再試行。正常な設定の復元中断後も直前版を保持 | 接続 | 設定 | 製品の配布世代と実機で復旧を確認 | 未実施 |
| UC-I06 | surface teardown/reload 連続（10 回） | 未実施 | #1121 | 観測できた閉鎖で発行済み要求を失効し、再表示で再照合 | 一部 | 要求 | 観測の合間の閉鎖と再表示は aepic #72。実ドックの再生成を 10 回確認 | 未実施 |
| UC-I07 | AE 強制終了後の再起動 → 状態復元 | 未実施 | #1121・#1123・#1143・#1145 | 設定の本体置換失敗と模擬配布更新の中断を再現。強制終了は未実施 | 未接 | 配布 | 認定された異常終了試験で保存状態と復帰を確認 | 未実施 |
| UC-I08 | preset scan timeout/大量ファイル | 未実施 | #1123・#1143 | バックアップで 256 素材、時間制限、待機中の取消を検査 | 一部 | 設定 | ライブラリの走査期限、上限付近の大量ファイルと OS の応答を確認 | 未実施 |
| UC-J01 | 初めて使う：インストール→起動→onboarding→preset 取込→最初の preset 実行 | 未実施（部分: UC-A01 onboarding PASS、UC-J08 実 pack 実行 PASS。通しの単一ジャーニーとしては未実施） | #1121・#1125・#1142・#1145 | 導入版の選択世代と保存先を照合し、開発用コピーを拒否。新規と移行済みの両方で配布物とデータの組、起動結果を照合。保存先作成、単体と新版パッケージの登録・配置・再読込を個別に照合 | 一部 | 配布 | 初回導入・移行後の実起動から最初の適用までを確認 | 未実施 |
| UC-J02 | preset を作って使う：作成→配置→実行→編集→削除 | mac:自動PASS(AE2027 dev-0140@6ac4db15。create→place→run→edit→delete-attempt) / win:FAIL(AE2027 dev-0140@4e6c7ae3。journey本体はPASS、delete の host confirm modal(#32770)が間欠的に未出現。evalScript bridge健全を計測済み、ae-a8n#483系のhost modal render flakeとして記録) | #1099・#1124 | 取得、2 面 3 配置、適用、解除、保留要求の失効を隔離コピーで照合 | 一部 | 取得 | 各形式で作成から編集・登録解除までを通し、#1095 の再発がないことを確認 | 未実施 |
| UC-J03 | レイアウトを作る：widget 追加→tile 配置→背景→snapshot→reload 復元 | mac:自動PASS(AE2027 dev-0140@6ac4db15。widget+tile+snapshot→reload→restore。背景エディタ B08 は未カバー) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) | #1121 | 配置と位置スナップショット、Undo と Redo | 一部 | 配置 | ウィジェット追加・背景設定と再読込を通して確認 | 未実施 |
| UC-J04 | 外観を整える：Style/Tokens/Grid/言語変更→live 反映→reload 維持 | mac:自動PASS(AE2027 dev-0140@6ac4db15。accent/grid/locale→live→reload) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) | #1123・#1143 | 言語・色・テーマのプレビュー、保存と再読込 | 一部 | 設定 | グリッド変更と全画面での連続操作を確認 | 未実施 |
| UC-J05 | トラブルから復旧：破損検知→backup import→動作確認 | mac:自動PASS(AE2027 dev-0140@6ac4db15。backup export→corrupt→boot fallback→import restore) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) | #1123・#1143 | 設定の破損を検出し、別コピーへ復元。別試験で復元した操作を模擬ホストに適用 | 一部 | 設定 | 配布版で復元から最初の適用までを連続して実測 | 未実施 |
| UC-J06 | preset を渡す/受け取る：export→別環境 import→実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。export bundle→catalog wipe→import→AE 実行) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) | #1124 | 管理下の素材・参照を別コピーへ出力・取込。元の ID と複製を照合 | 一部 | 移行 | 別環境で実行結果を照合。依存ファイルと全種別が残る | 未実施 |
| UC-J07 | 日常業務：quick-actions/menu から preset 連続実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。script→ffx 連続実行) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) | #1122 | 選択の呼び戻しを同じ操作定義で共有 | 一部 | 要求 | クイック操作・メニューから連続実行して誤対象を検査 | 未実施 |
| UC-J08 | 実プリセットpack：階層group・サムネイル・.ffx実行 | mac:自動PASS(AE2027 dev-0140@6ac4db15。69 presets/22 groups seed、grouped catalog・sibling thumbnails・.ffx 実行) / win:PASS(AE2027 dev-0140@4e6c7ae3・journeys suite) | #1124 | グループ参照・画像・複数配置の移送と欠落した参照の修復 | 一部 | 登録 | 既存の実パックの階層と .ffx の適用・Undo を実測 | 未実施 |

## 局所試験の読み方

リポジトリのルートで `bash native/check.sh` を実行する。AE に接続せず、隔離コピーと制御した応答を使う。入力した結果とファイルの状態、ホストの代役に渡した変更を照合する。実アプリの入力、OS の保護機能、実署名、性能の判定は含まない。

| 局所欄 | 対象と証拠 |
|---|---|
| 制作・要求・読取 | [Quick とタイル](../../native/operations/quick-actions.md)、[位置・分布・アンカー](../../native/operations/spatial.md) |
| 配布・通信 | [世代の選択・更新予約・復旧](../../native/delivery/update.md) |
| 設定 | [言語・配色・ジェスチャー・作業環境の復旧](../../native/workspace/preferences.md) |
| 登録・移行 | [フォルダー・画像・パック移送](../../native/workspace/packs.md) |
| 移行・保存・配置 | [保存と移行](../../native/workspace/tests)、[開発用コピー](../../native/tiles/tests/workspace/main.rs)、[導入版の保存先](../../native/tiles/tests/workspace/installed.rs)、[設定の競合](../../native/tiles/src/settings.rs) |
| 登録・承認・適用 | [複数配置、別面の再読込、解除、スクリプト承認](../../native/tiles/tests/activation.rs)、[.ffx の時刻と対象](../../native/panel/tests/bridge.test.ts) |
| 制作・要求・読取 | [Quick とタイル](../../native/operations/quick-actions.md)、[位置・分布・アンカー](../../native/operations/spatial.md)、[操作定義](../../native/operations)、[確認と失効](../../native/commands)、[読み取りと変更の代役](../../native/panel/tests) |
| 入力 | [画面外の操作と再利用](../../native/tiles/tests/fade_panel.rs)、[検索と変換確定](../../native/panel/src/ui/navigation.rs)、[取得から解除](../../native/tiles/src/catalog/controls.rs) |
| 取得・通信・通知 | [取得・登録・削除の反例](../../native/tiles/src/catalog/tests.rs)、[worker](../../native/tiles/src/worker/tests.rs)、[既読と再読込](../../native/tiles/src/notifications.rs)。削除直前の反例は [worker の本番呼出経路](../../rust/apps/operation-worker/src/runtime/executor.rs) と #1118 の両 OS ジョブで照合 |
| 配布・診断 | [確定世代での設定復旧・画像差替え・Quick とタイルの再利用](../../native/delivery/update.md) は #1125。停止後の起動と切替は #1145、実配布物の確認は #1101 |

## AE の新しい制作操作

| 担当・実装 | 入力とつながっている入口 | 局所検査で照合する結果 | 残る確認 | Mac 実機 #1120 | 両 OS #1101 |
|---|---|---|---|---|---|
| #1102 選択を記憶・呼び戻し | Quick と固定 Window メニューで同じコンポとレイヤー ID を使う | 改名・並べ替え後の集合、削除・別コンポ・失効後の呼出ゼロ | 実際の表示・閉鎖、同名コンポ | 未実施 | 未実施 |
| #1104 時間差フェード | 30 fps、IN 10 f の字幕 3 層、間隔 2 f、長さ 6 f を Fade から調整 | 開始 10・12・14 f、終了 16・18・20 f。0 から元の 100・60・80 % への線形キーを計画 | 実キー、非対象、Undo 1 回 | 未実施 | 未実施 |
| #1103 イーズの採取・転写 | 連続する独立スカラー 2 キーを Easing から採取し、9〜13 秒、90 → 80 へ転写 | 相対傾き 0.6 と 0.3 を速度 −1.5 と −0.75 に変換。区間内 3 点と指定外の補間を照合 | 次元分離、選択と編集前後の実値 | 未実施 | 未実施 |
| #1098 名前付き設定 | Library で複製・配置し、Presets から別の選択で再確認 | [30 fps から 24 fps の別試行](../../native/acceptance/journey/reuse.test.ts) で再入力・二重実行・別ビルドを拒否。実際の引数は新しい対象で再計算 | #1122 のクイック操作と実際の手数 | 未実施 | 未実施 |
| #1098 時間整列 | Align の Time から IN、OUT、各端の等間隔、最短尺を選ぶ | 移動量と変更後の区間を表示し、トリムと移動を区別。非整数フレームや時間伸縮を拒否 | 実際の相対キー位置と Undo。空間整列は別操作 | 未実施 | 未実施 |
| #1122 Quick から再利用 | タイルと共通の設定・ID を現在の選択で確認 | コンポ 7 から別の 12 で、再入力・再選択 0 回、確定後の呼出 1 回 | 実際の操作数と結果を実測 | 未実施 | 未実施 |
| #1122 位置整列・分布 | Align の Position とウィジェット | 左揃えで X 260→120、分布で X 60→110。対象外は不変 | 変換の制約と Undo | 未実施 | 未実施 |
| #1122 アンカー移動 | Align の Anchor とウィジェット | 左上へ移して位置を補正。素材の四隅が一致 | 実際の素材と映像・Undo | 未実施 | 未実施 |

[観測手順](../specs/native-observation.md) と [両 OS の判定条件](native-rollout.md) に従う。#1097 の照合器が返す REVIEW は証拠の確認待ちを示す。#892 の原因と性能は未判定。切替、公開、CEP の停止には別途判断が必要。
