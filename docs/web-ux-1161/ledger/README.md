# 製品 UI の対応台帳

[現物との比較](../observed/README.md) ｜ [編集用 Pen](../ty-plus.pen) ｜ [利用の流れ](../flows.md) ｜ [参考画面と判断](decisions.md)

## 何を誰が変えるか

[最初の公開候補](../README.md#ログインせずに使う)では、作品を見つけてファイルを保存するか、作品のリンクを渡せば終わりです。下表の掲載拡張・案件照合・アプリ間の引き渡しは、その条件に含めません。

| 対象と保存単位 | 情報を決める人と根拠 | 操作を完了する場所・中断した場合 |
| --- | --- | --- |
| 作品ごとの名前・効果・原作者 | 作者の原典を参照。紹介者は自分の紹介文だけを書く。作者不明なら未確認のまま | 一覧は効果と対応先を比較し、作品詳細で使い方を読む。検索失敗は条件を保持。共有するのは作品 URL だけで、版や絞り込みを含めない |
| 掲載ごとの公開範囲・管理者 | 認証した投稿者が公開表示を選ぶ。匿名にしても原作者と必要な表示は残す | 投稿で本人か第三者かを選び、第三者は原典の重複を確認。既存なら共有・訂正、未掲載なら原典紹介。申立ては対象を引き継ぎ、運営が証拠と保留範囲を判断。非公開の受付記録から経過を確認 |
| 配布版ごとの内容と条件 | ファイルと manifest が版・対応先・同梱物の根拠。条件は権利者が決める。紹介者には変更させない | 投稿と更新は同じ取込欄を使う。不一致なら元の選択へ戻す。版の確定まで公開中のファイルを維持。掲載停止と旧版だけの停止案を区別し、端末のコピーは消さない |
| 版ごとの取得元と形式 | 原典リンク、預かったファイル、外部リリースからの取込を区別。GitHub の ZIP もファイルを預かるなら許諾が必要 | 詳細で原典へ移動するか、対象ファイルを保存する。通信失敗は同じ対象で再試行。停止時は別の版に替えない。取得だけでは導入しない |
| 端末・利用者・ホストごとの導入記録 | 管理元が実際に配置した版・所有ファイル・検証結果を記録。手動配置を所有しない | CEP は独立した Preset Library、Native はドック内の Online で差分確認と導入。導入済みなら終了。失敗時は元の版を確認し、管理外には書き込まない |
| 案件ごとの要件 | 制作者が必要な作品・版・取得元・検証値・ホストを選ぶ。端末のパスや実体は含めない | 定義を渡すか、別の PC で照合して終了。導入を選んだ差分だけ管理面へ渡し、衝突時は保留できる |
| 制作中の選択と配置 | 選択は AE のコンポ、配置は利用者の作業面が保持。導入履歴と分ける | CEP の手持ち素材は Presets で登録し、空きがなければ登録を残して配置を見送る。適用時に選択を再確認。Work Area の変更は AE の取り消しで戻す |

対象名から詳細へ進み、短い訂正はその行で開きます。長い編集は専用画面で行い、戻る操作では変更を確定しません。Esc は最前面の選択を閉じて起点にフォーカスを戻します。未保存の破棄は別の確認、通信中に表示を閉じても処理取消にはなりません。処理の失敗は[担当面の通知](../observed/routing.md)から同じ対象に戻します。

## ソースや操作から探す

- [共有 UI・CEP](sources.md)：製品の TSX と、メニューや起動面を組み立てる TS・HTML から、代表状態と部品を引けます。
- [Web](web.md)：各ルートと部品、管理側だけに見える状態、先頭 1440 × 900 と全長の対応です。第三者紹介・権利・環境・タブレットの追加状態と、追加案からの対応表もここに集約しています。
- [native](native.md)：パネルの Rust ソース、[受入表](../../verification/native-parity.md)の 91 件、論理幅別のドックを照合できます。AE 連携の実機受入は [#1129](https://github.com/ido-bata/ty-plus/issues/1129) で別に扱います。

## Story ID から探す

[基本と画像](shared.md)、[CEP の作業面](cep.md)、[制作・設定](dialogs.md)の表で ID を検索してください。リンク先は見本を含む実寸のボードです。Pen ID は編集用ファイルのノードを指します。最後の列は主な利用場面で、同じ部品を異なるホストに同じ寸法で置くという意味ではありません。

| 設計ボード | Story 対応表 | 主な利用場面 |
| --- | ---: | --- |
| [初回案内・取り込み](../screens/cep/welcome.webp) | [10 件](cep.md#welcome) | [CEP の初回設定](../screens/cep/welcome.webp) |
| [作業面と配置](../screens/cep/grid.webp) | [44 件](cep.md#grid) | [CEP の配置面](../screens/cep/grid.webp) |
| [情報・位置・アンカー](../screens/cep/geometry.webp) | [16 件](cep.md#geometry) | [作業面と配置](../screens/cep/grid.webp) |
| [カーブとループ](../screens/cep/curves.webp) | [17 件](cep.md#curves) | [CEP の編集](../screens/cep/curves.webp) |
| [メニューとクイック操作](../screens/cep/commands.webp) | [22 件](cep.md#commands) | [作業面と配置](../screens/cep/grid.webp) |
| [ファイルとフォルダー](../screens/cep/directory.webp) | [23 件](cep.md#directory) | [登録済み素材の検索](../screens/dialogs/browser.webp) |
| [フォントの確認と適用](../screens/cep/fonts.webp) | [11 件](cep.md#fonts) | [フォントの確認と適用](../screens/cep/fonts.webp) |
| [ダイアログと診断](../screens/cep/shell.webp) | [22 件](cep.md#shell) | [作成・編集・解除](../screens/dialogs/author.webp) |
| [取得と通知](../screens/cep/online.webp) | [25 件](cep.md#online) | [CEP のカタログと通知](../observed/cep.md) |
| [作成・編集・解除](../screens/dialogs/author.webp) | [12 件](dialogs.md#author) | [登録済み素材の検索](../screens/dialogs/browser.webp) |
| [登録済み素材の検索](../screens/dialogs/browser.webp) | [20 件](dialogs.md#browser) | [作業面と配置](../screens/cep/grid.webp) |
| [ファイルの登録](../screens/dialogs/picker.webp) | [16 件](dialogs.md#picker) | [登録済み素材の検索](../screens/dialogs/browser.webp) |
| [グループと条件](../screens/dialogs/groups.webp) | [23 件](dialogs.md#groups) | [登録済み素材の検索](../screens/dialogs/browser.webp) |
| [アイコン・説明・コード](../screens/dialogs/editor.webp) | [25 件](dialogs.md#editor) | [作成・編集・解除](../screens/dialogs/author.webp) |
| [設定の変更と復帰](../screens/dialogs/preferences.webp) | [32 件](dialogs.md#preferences) | [CEP の設定](../screens/dialogs/preferences.webp) |
| [値とレイアウトの調整](../screens/dialogs/tokens.webp) | [10 件](dialogs.md#tokens) | [設定の変更と復帰](../screens/dialogs/preferences.webp) |
| [背景の合成](../screens/dialogs/background.webp) | [16 件](dialogs.md#background) | [設定の変更と復帰](../screens/dialogs/preferences.webp) |
| [操作](../screens/states/controls.webp) | [25 件](shared.md#controls) | [公開](../screens/pages/publish.webp) |
| [入力](../screens/states/fields.webp) | [59 件](shared.md#fields) | [入力と修正](../screens/pages/creator/archive-error.webp) |
| [状態表示と記号](../screens/states/feedback.webp) | [13 件](shared.md#feedback) | [接続失敗](../screens/pages/states/toolsOffline.webp) |
| [面と重ね合わせ](../screens/states/layout.webp) | [13 件](shared.md#layout) | [撤回確認](../screens/pages/creator/revoke.webp) |
| [ファイル画像](../screens/states/files.webp) | [22 件](shared.md#files) | [ファイルとフォルダー](../screens/cep/directory.webp) |
| [素材画像](../screens/states/presets.webp) | [26 件](shared.md#presets) | [ファイルの登録](../screens/dialogs/picker.webp) |
| [画像付き一覧と背景](../screens/states/library.webp) | [14 件](shared.md#library) | [取得と通知](../screens/cep/online.webp) |
| [検査用の出力](cep.md#検査専用の出力) | 11 件 | 検査データや故意の破綻を製品には持ち込みません。 |

## 集計の基準と限界

Story の分類基準は [`709e223e`](https://github.com/ido-bata/ty-plus/tree/709e223e4f4854dc549683b694cc1748cfbe7bb9) です。Storybook の実 index の `type=story` を ID で一意に数え、151 ファイルを Git の一覧と照合しました。[配布 CEP v0.14.0](https://github.com/ido-bata/ty-plus/tree/46b1a91b951d7d30a9679e6dddbab15ae80f0605) の index は 526 件です。差は `shared-icons-brandmark--default` の 1 件で、配布版にはこの Story がありません。ID が同じでも、初回設定やタイトルバーなどの描画まで同じとは限りません。

| 分類 | Story 数 | 判定の単位 |
| --- | ---: | --- |
| 基本 | 110 | 共通の入力、操作、面、表示。色やサイズの違いは同じ部品の状態。 |
| 複合 | 331 | 特定の素材・操作・ホストに合わせて部品を組み合わせるもの。 |
| 画面 | 75 | 作業の開始点、ダイアログ、操作後の画面状態。 |
| 検査 | 11 | 製品の独立した UI ではない出力。除外理由は ID ごとに記載。 |
| 合計 | 527 | 対応先と除外理由がどちらもない Story は 0 件。 |

共有 UI と画像部品の撮影記録は 172 件です。残る 355 件はまず定義から対応付けました。配布版の [CEP の再撮影](../observed/cep.md)は対象と条件を独立して示します。描画や操作テストを 527 件実行したという意味ではありません。製品側は `packages/ui/src`、`src/function`、`src/management`、`web/src` のテスト・Story を除く TSX 223 ファイル、Web の非表示ルート、CEP の追加の表示経路、`native/panel/src` を対象にしています。ブラウザー外の OS ダイアログ、AE 本体、外部認証画面、開発用の単独エディターは設計対象外です。

共通にするのはブランド、状態の意味、余白の段階、入力と表示の規則です。CEP のウィジェットと native の操作が一対一で存在するとは限りません。例えば native のイーズ転写は隣接 2 キー、CEP は複数区間の編集も扱います。入力設定の対象はアンカーと整列のジェスチャーです。任意のショートカット再割り当ては製品設定として示していません。
