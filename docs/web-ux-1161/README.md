# ty-plus の Web と制作パネル

[現物と設計を比べる](observed/README.md) ｜ [編集用 Pen](ty-plus.pen) ｜ [操作の流れ](flows.md) ｜ [ソースと Story の対応](ledger/README.md)

普段の作業は、手持ちの素材をもう一度使うことです。素材を探す、入手する、置く、実行する操作を分け、配置済みの素材を使うたびに一覧へ戻らずに済むようにします。

| 調べたいこと | 実装の画面と操作後 | 設計の全体 |
| --- | --- | --- |
| 本体を入手する、作品を比較する、公開する | [公開サイトと release](observed/web.md) | [Web の先頭と全長](ledger/web.md) |
| 配布済みのパネルで制作する | [CEP のダイアログと部品](observed/cep.md) | [作業面](ledger/cep.md)・[作成と設定](ledger/dialogs.md) |
| 次期ドックで素材を配置し、選択に適用する | [本番 PanelApp の幅別描画](observed/native.md) | [操作別のドック](ledger/native.md) |
| 通信や保存に失敗したときの戻り先 | [処理結果と配信記事の違い](observed/routing.md) | [復旧の流れ](screens/flows/jRecover.webp) |
| 入力、画像、選択、フォーカスの違い | [共有 UI](ledger/shared.md) | [部品](screens/pages/system/components.webp)・[トークン](screens/pages/system/tokens.webp)・[ロゴ](screens/pages/system/brand.webp) |

**実装の画像と設計例の見分け方**：`observed/` は製品の描画、`storybook/` は部品の撮影、`screens/` は Pen の提案です。配布中の CEP と Native は同じインストーラーから開けるものではありません。現物の撮影条件と未観測の範囲は[比較の条件](observed/README.md)、指定サイトのどこを採用したかは[画面ごとの判断](ledger/decisions.md)に記載しています。

## 目的から画面を選ぶ

[Home](screens/viewport/home.webp) から [本体の導入](screens/viewport/getTyPlus.webp)、[ツールの検索](screens/viewport/tools.webp)、[投稿](screens/viewport/creator/publish.webp)へ進めます。既存の投稿を管理する場合は、[サインイン](screens/viewport/creator/dashboardSignIn.webp)から [Dashboard](screens/viewport/creator/dashboard.webp) へ進みます。[認証後](screens/viewport/creator/homeSignedIn.webp)は同じ位置から直接開けます。認証だけでは本体がインストール済みかどうかは分かりません。

[Publish](screens/viewport/creator/publish.webp) では、ZIP の入力情報からマニフェストを生成します。**Save ZIP draft** は非公開のまま保存し、**Preview public page** は [公開詳細](screens/viewport/itemEasePack.webp) と同じ部品で [公開前の見え方](screens/viewport/review/preview.webp)を確認します。[GitHub Release](screens/viewport/review/github.webp) は別経路で、下書き保存のボタンはありません。公開操作でサーバーが ZIP を取得・検証し、そのまま公開します。

[Manage](screens/viewport/creator/manage.webp) は公開済み・下書き・撤回済みを所有者に表示します。[ZIP 更新](screens/viewport/owner/version-conflict.webp)では版を増やす必要があり、[0.1.1 の公開後](screens/viewport/owner/update-published.webp)も URL は変わりません。[パッケージ全体を撤回](screens/viewport/review/revoke.webp)すると、公開リンクは存在しない項目や下書きと同じ[汎用の 404](screens/viewport/review/unavailable.webp)になります。撤回理由やパッケージ情報は公開ページに出しません。保管ファイルの[削除を再試行](screens/viewport/owner/cleanup-incomplete.webp)しても撤回済みのままです。

[Features](screens/viewport/utility/features.webp) はパネルの使いどころ、[Changelog](screens/viewport/utility/changelog.webp) は更新履歴の入口です。[Docs](screens/viewport/docs.webp) と [Support](screens/viewport/support.webp) では手順や復旧方法を探せます。[利用規約](screens/viewport/utility/terms.webp)、[プライバシーポリシー](screens/viewport/utility/privacy.webp)、[投稿ポリシー](screens/viewport/utility/submission.webp) は製品の英語文言を使い、相互に移動できるようにします。

## 読む幅と操作する幅

[Layout](screens/pages/system/layout.webp) の寸法は CSS px 相当の設計値です。左右に広がる背景と、操作部品を置く領域を分けます。外側の余白は片側 32 px 以上、幅 768 px 未満では 16 px。列の最小幅と間隔が収まらなくなったら、文字を縮小せずに列を畳みます。

| 用途 | 最大幅と列の配分 | 幅が足りないとき |
| --- | --- | --- |
| 紹介と実演 | 1200。見出しと説明は 470、実演 680、間隔 50。段落間 16、区画間 64 | 本文 340、実演 440 を下限に、入手先の下に実演を置く。 |
| ツール検索 | 1120。絞り込み 224、間隔 32、結果 864。行間は線で区切り、上下 16 | 結果が 520 未満になる前に条件を開閉式にする。作者と版はタイトルの下へ移す。 |
| 作品詳細 | 1080。本文 704、間隔 32、取得欄 344。見出し間 32 | 本文 480、取得欄 288 を下限に、取得欄を概要の直後へ移す。 |
| 投稿管理 | 1200。対象一覧と選択中の詳細。区画間 24 | 一覧 480、詳細 360 を下限に、詳細を別面で開く。戻ると選択行を復元する。 |
| Docs と規約 | 本文 720 まで。目次 224、間隔 48。章間 40、段落間 16 | 本文 440 を下回る前に目次を上へ移す。比較表だけは横にスクロールできる。 |

AE は読み物の余白を持ち込みません。幅 240、360、600、高さ 320 の条件では、対象名、選択、操作を先に確保します。広幅では選択中の項目の隣に編集面を並べ、狭幅は同じ項目の下で開きます。

## 入力を変えると、部品を通じて Web と CEP に反映される

[Tokens](screens/pages/system/tokens.webp) は、入力値から用途と操作状態を定め、[Components](screens/pages/system/components.webp) の共通部品を経由して Web と [CEP](screens/pages/system/cep-preview.webp) に反映する規則を示します。検索欄、カード、フィルター、ボタンはそれぞれ部品の参照を使います。特定の画面だけのトークンは作りません。

| 基本入力 | 既定値 |
| --- | --- |
| `bg` / `surface` | `#1B1B1B` / `#282828` |
| `text` | `#F2F2F2` |
| `gap` / `body` / `radius` | `8` / `13` / `4` px |
| `line` / `hover` | `1` px / `0.08` |

Web の見出しは Home の冒頭が 48px（行高 54px）、各ページとモバイルの冒頭が 28px（行高 34〜36px）です。幅の違いによる配置は[ドックの実寸比較](screens/flows/matched.webp)で確認できます。

`tight` はアイコンとラベル、`gap` は操作部品、`group` は関連するまとまり、`section` は画面内の区画を離す間隔です。角は内側の入力枠やバッジに `inset`、一般の操作部品に `radius`、カードなど外側の枠に `outer` を使います。文字は補足に `caption`、通常のラベルに `body`、グループ見出しに `title` を割り当てます。表示用の大見出しやロゴの寸法はこの尺度とは別です。

共通部品の見本では、ボタンと単行の入力欄の高さを小 28px、中 32px、大 36px とします。左右の余白はそれぞれ `gap`（8px）、`fieldX`（10px）、`fieldXL`（12px）です。単行の入力値は上下中央にそろえ、複数行の `Textarea` は上寄せで、上下を `gap`、左右を `fieldX` だけ空けます。ラベルと入力欄の間は `tight`、入力欄どうしの間は既定で 12px です。ドックの短い行や Web の主要操作は用途別の寸法を使います。

画面の地に `bg`、パネルに `surface`、入力欄や操作部品の内側に `control`（`#303030`）を使います。通常の枠は `edge`（`#0D0D0D`）、枠付きボタンや編集時の区切りなどには `neutralEdge`（`#434343`）を使います。キーボードフォーカスだけは `focusEdge`（`#9C9C9C`）です。枠は既定の 1px のまま、光彩やアクセント色を足しません。

ホバーと押下では `control` に `text` をそれぞれ `hover`、`pressed` の強さで重ねます。主ボタンは明るい無彩色の面と暗い文字で示します。無効な主ボタンは通常の面と枠を不透明度 `0.5` で表示します。

**選択にアクセントカラーは使いません。** 選んだ行やタイルは周囲との明度差と短い印、複数選択できる項目はチェックで示します。ポインターが離れても選択の印は残り、別の項目にフォーカスを移しても選択は変わりません。作品画像や色見本の色は操作状態とは無関係です。

[Tokens](screens/pages/system/tokens.webp) には、検索欄、選択済みの絞り込み、Dock のタイル、主ボタンの間を Tab で移る順を実寸で示します。既定の `focusEdge` と `control` の輝度コントラスト比は 4.81:1 です。静止画では実際のキー操作やアクセシビリティへの適合は確認できません。

### 正方形の操作部品と説明

[操作の見本](screens/states/hints.webp)では、アイコンボタン、チェック欄、色見本、配置グリッドの 1 マスは外枠の幅と高さを同じ値にします。図記号自体は元の縦横比を保ちます。複数マスを使うタイルは、1 マスの辺長にマス数を掛け、間の余白だけを足します。文章を含むボタンや横長の作品画像はこの規則の対象外です。

名前と同じ説明を常時繰り返さず、アイコンにポインターを重ねたときやキーボードでフォーカスしたときに、何に対して何をするかを短く表示します。タッチ操作ではメニューから操作名を確認できます。削除の対象や上書きの影響は、実行前に必ず読める位置に残します。

### 入力を変更したら Pen Execute で派生値を更新する

基本入力を変更したら、以下を Pen Execute で実行して派生値を更新します。枠色は `bg`、操作部品の内側の色は `surface` から求めます。`hoverPaint` と `pressedPaint` は、グラデーションに渡す百分率です。

`bg` と `surface` は `#RRGGBB` 形式の暗い無彩色にし、`surface` を `bg` より明るくします。`hover` は `0` 以上 `0.5` 以下、`gap`、`radius`、`line` は有限の正の値です。`body` は 13px、`caption` は 11px が基準です。Web の本文は 14px、CEP と Native の操作ラベルは 11〜12px を目安にします。文字の大きさを変えてもアイコンの操作領域は縮めません。

```js
const { variables: v } = GetVariables();
const num = value => ({ type: 'number', value });
const g = v.gap.value, r = v.radius.value, b = v.body.value;
const w = v.line.value, h = v.hover.value;
const derived = {
  tight: g / 2, group: g * 2, section: g * 4,
  fieldX: g + g / 4, fieldXL: g * 2 - g / 2,
  inset: Math.max(0, r - w), outer: r + g / 2,
  pressed: Math.min(1, h * 2), caption: b - 2, title: b + 4,
  hoverPaint: 100 * h, pressedPaint: 100 * Math.min(1, h * 2),
};
SetVariables(Object.fromEntries(Object.entries(derived).map(([k, x]) => [k, num(x)])));
const gray = n => '#' + Math.min(255, Math.max(0, Math.round(n)))
  .toString(16).padStart(2, '0').repeat(3);
const level = parseInt(v.bg.value.slice(1, 3), 16);
const color = value => ({ type: 'color', value });
SetVariables({
  edge: color(gray(Math.floor(level / 2))),
  neutralEdge: color(gray(level + 40)),
  focusEdge: color(gray(level + 129)),
  control: color(gray(parseInt(v.surface.value.slice(1, 3), 16) + 8)),
  rangeTrack: color(gray(level + 90)),
  statusSuccess: color("#4ADE80"),
  statusWarning: color("#FBBF24"),
  statusError: color("#F87171"),
});
```

## 共通部品の状態は Storybook の ID で照合する

`packages/ui/src` の 25 種類・110 ストーリーに対応する見本を、Pencil の Components ページに置いています。各見本には Storybook の ID を付けました。設計を確認するときは中央の列、実装の見た目と照らし合わせるときは右の列を参照してください。Pencil の見本は編集できますが、操作はできません。値が変わる例は操作前後、ListSelect は 5 言語のメニューを開いた状態と Deutsch を選んで閉じた状態を並べています。

| 確認する部品 | Pencil の見本 | Storybook の実画面 |
| --- | --- | --- |
| ボタン・切り替え | [Controls](screens/states/controls.webp) | [Button](storybook/controls/button.webp) / [IconButton](storybook/controls/icon-button.webp) / [SegmentedControl・ViewModeToggle](storybook/controls/selection.webp) |
| 入力・選択 | [Fields](screens/states/fields.webp) | [Input・Textarea](storybook/fields/text.webp) / [SearchField](storybook/fields/search.webp) / [PathField・RegexEditor](storybook/fields/path-regex.webp) / [NumberField・RangeField](storybook/fields/numeric.webp) / [ColorField・ColorSwatch](storybook/fields/color.webp) / [Checkbox・ListSelect](storybook/fields/choice.webp) |
| 通知・アイコン | [Feedback, icons & brand](screens/states/feedback.webp) | [Notice・Badge・LoadingSpinner](storybook/display/feedback.webp) / [BrandMark・Icon](storybook/display/icons.webp) |
| 面・スクロール・ポップオーバー | [Layout & overlays](screens/states/layout.webp) | [Surface・MediaFrame・ScrollArea](storybook/display/layout.webp) / [DialogBody](storybook/display/dialog.webp) / [AnchoredPopover](storybook/display/popovers.webp) |

Pencil では、Storybook の青いフォーカスリングを使わず、同じ太さの無彩色の枠でフォーカスを示します。入力欄や操作部品の内側は周囲より明るくし、Surface の差は面の色と角で付けます。選択色とフォーカス色は別です。入力エラーはメッセージで示し、無効状態と区別します。通知とバッジの成功・警告・エラーの文字色は製品の既定値を使い、テーマ入力には加えません。ロゴと文字の組み合わせには、下記のブランド仕様を使います。

Storybook の画像はブラウザーで描画した記録で、テストの合格を示すものではありません。単独の iframe では 6 件の `play` が Vitest Browser Mode を必要としたため、Button・IconButton・SegmentedControl のホバー、SegmentedControl の選択、ListSelect の選択、RangeField のキー操作をブラウザー入力で再現しました。IconButton のホバーとフォーカスは記録元のストーリーにアイコンがなく、Pencil では同じ `+` を置いて通常時と見比べられるようにしています。

## 画像を差し替えても、操作や説明は残る

Web の `MediaFrame` は画像を枠内に収める `contain` と、枠いっぱいに切り抜く `cover` を選べます。カードは画像の読み込み中だけ表示領域を確保します。画像の情報がない、または読み込めない場合は、空欄を残さず説明と詳細リンクを表示します。Ease Curve Pack の一覧、詳細、公開時のプレビュー、CEP のタイルには同じ作例を使います。Work Area の図は適用結果を説明するために残しています。

| 確認する部品 | Pencil の見本 | Storybook の実画面 |
| --- | --- | --- |
| Web の画像枠・カタログ・詳細 | [Media](screens/states/media.webp) | 既存の [MediaFrame](storybook/display/layout.webp) を参照。画像と掲載状態は設計例です。 |
| ファイル・フォルダー・サムネイル | [Files](screens/states/files.webp) | [EntryThumb・ThumbnailTile](storybook/files/thumbnails.webp) / [FileEntryGlyph](storybook/files/glyphs.webp) / [FileEntryCard](storybook/files/cards.webp) |
| プリセットの画像・アイコン編集・説明画像 | [Presets](screens/states/presets.webp) | [Workspace Glyph](storybook/media/workspace.webp) / [Icon Editor](storybook/media/icon-editor.webp) / [PresetIconTile](storybook/media/preset-tiles.webp) / [詳細と画像の入力欄](storybook/media/icon-sections.webp) |
| CEP のカタログ・通知・背景 | [Library](screens/states/library.webp) | [ギャラリーと一覧](storybook/media/catalog.webp) / [カードとパッケージ](storybook/media/packages.webp) / [通知詳細](storybook/media/notifications.webp) / [プリセット情報](storybook/media/preset-info.webp) / [背景画像](storybook/media/background.webp) |

Storybook の 527 件について、[対応台帳](ledger/README.md)に設計先または除外理由を記載しています。部品シートで撮影した共通 UI 110 件と画像関連 62 件に加え、[配布版の親画面と部品](observed/cep.md)を別条件で撮影しました。重複があるため単純には合算できません。Pen の書き出し画像と、実装をブラウザーで撮影した画像は区別してください。

画像に関連するストーリーでは、13 件でブラウザーが画像を表示しました。12 件はストーリー用の画像、1 件は Archive Details の代替画像です。外部の画像は取得していません。CEP のカタログ例はサムネイルの代わりに頭文字を表示し、通知詳細は画像を含みません。ファイルの隣接画像の例は、ブラウザーでローカルファイルを開けず、種別アイコンを表示しました。Pencil の画像例には `ease.webp`、`glow.webp`、`ribbon.webp` のオリジナル作例を使っています。

CEP の追加分では、カードとプリセットタイルのホバー、カタログの一覧とカードへの切り替え、通知の詳細と読み込み中の計 7 件をブラウザー入力で再現しました。これらのストーリーは単独の iframe で Vitest Browser Mode を読み込めないため、操作後の見た目だけを記録しています。

## ロゴは文字と周囲の余白ごと再利用する

[Brand](screens/pages/system/brand.webp) の `BrandLockup` は、`web/public/ty-plus.svg` を元にした 24px 四方のマークと、IBM Plex Sans 700・16px の `ty-plus` を 8px 離して並べます。周囲 12px はロゴ専用の余白です。ロゴ内の 8px と周囲の 12px は固定で、`gap` を変えても連動しません。製品名を示す場合に使います。AE のタブに製品名があるときは、ドック内にロゴ専用の行を重ねません。

## プレビューの読み方

`screens/pages/` は画面全体と設計シート、`screens/viewport/` は画面上部の 1440×900、`screens/flows/` は利用手順のボードです。`assets/` にはパネル実写とその切り出し、サムネイル用のオリジナル作例が入っています。これらは画面設計の資料であり、公開機能の実装や動作確認の結果ではありません。
