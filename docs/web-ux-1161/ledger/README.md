# 製品 UI の対応台帳

[現物との比較](../observed/README.md) ｜ [編集用 Pen](../ty-plus.pen) ｜ [利用の流れ](../flows.md) ｜ [参考画面と判断](decisions.md)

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
