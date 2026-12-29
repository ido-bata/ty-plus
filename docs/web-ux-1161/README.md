# ty-plus の Web・CEP デザイン

[ty-plus.pen](ty-plus.pen) は、After Effects のパネルを入手する人、追加ツールを探す人、自作ツールを公開する人のための画面設計です。まず「目的から画面を選ぶ」と[利用の流れ](flows.md)を確認してください。画面や部品を編集する場合は、以下のレイアウトとトークンの規則を参照します。

## 目的から画面を選ぶ

[Home](screens/viewport/home.webp) では After Effects 上のパネルを実写で見せ、繰り返し使うツール検索を主な入口にします。閲覧、検索、公開済みツールのダウンロードにはサインインが不要です。

| Home の入口 | 行き先 |
| --- | --- |
| **Explore tools** | [Tools](screens/viewport/tools.webp)。名前や説明で検索し、Presets、Scripts、Plugins、Footage で絞り込みます。[Plugins が 0 件](screens/viewport/toolsEmpty.webp)のときは件数とフィルター解除を表示し、[接続できないとき](screens/viewport/toolsOffline.webp)は再試行を案内します。 |
| **Publish a tool** | [Publish](screens/viewport/creator/publish.webp) へ進みます。未認証なら [Sign in](screens/viewport/creator/dashboardSignIn.webp) を経由し、認証後に Publish へ戻ります。Tools にも同じ入口を置きます。 |

公開済みのパッケージを管理するだけなら、公開フォームを開く必要はありません。[未認証の Home](screens/viewport/home.webp) ではヘッダーの **Sign in** を選び、Google または GitHub で認証して [Dashboard](screens/viewport/creator/dashboard.webp) へ進みます。[認証済みの Home](screens/viewport/creator/homeSignedIn.webp) では同じ位置に **Dashboard** が表示されます。フッターの **Manage packages** からも、認証状態に応じて同じ管理画面へ進めます。

初めてパネルを使う人には、Home のボタンの下に **Install the panel** をテキストリンクで置きます。[導入ページ](screens/viewport/getTyPlus.webp) で OS を選び、ZXP インストーラーまたは手動インストール用 ZIP を入手できます。導入のリンクは共通ナビゲーションには置かず、パネルを必要とする Ease Curve Pack の要件のそばにも置きます。サインインの有無で導入済みかどうかは判断しません。

[Tools](screens/viewport/tools.webp) の設計には 2 件を載せています。公式の [Work Area from Selection](screens/viewport/itemWorkArea.webp) は、パネルなしで実行できる `.jsx` です。[Ease Curve Pack](screens/viewport/itemEasePack.webp) は、パネルの Preset Library に取り込む ZIP を想定した掲載例です。実際に公開されているカタログの件数を示すものではありません。各カードの **View details** から、作者、種類、対応環境、入手方法を確認できます。

[Dashboard](screens/viewport/creator/dashboard.webp) にはパッケージ一覧、検索と状態フィルター、選択項目の詳細を置きます。Dashboard と [Manage](screens/viewport/creator/manage.webp) の 4 件は、公開済み 2 件、下書き 1 件、公開取り消し 1 件を見せるための架空データです。選択中の Ease Curve Pack は版 `0.1.0`、リビジョン `1`。公開リンクをコピーでき、新版は同じ URL で公開されます。公開を取り消すとカタログから外れ、その URL からはダウンロードできなくなります。新規パッケージの入力と受け手向けプレビューは Publish が担当します。[Docs](screens/viewport/docs.webp) は操作手順、[Support](screens/viewport/support.webp) は症状からの復旧手順を示します。

## 参考画面から採り入れた判断

#1161 の設計で参照した 10 画面と、Pencil の対応フレームです。参照元の名前からブラウザーで撮影した画像を開けます。

| 参考画面 | 対応フレーム | 採り入れた判断 |
| --- | --- | --- |
| [KBar3](references/kbar3.webp) | `Home` | 機能一覧より前に利用場面を見せる。After Effects 上の実写のそばに、ツールを探すボタン、公開するボタン、初回導入のテキストリンクを置く。 |
| [Animation Composer](references/anim-composer.webp) | `Get ty-plus`、`Item Work Area` | 導入時に OS をすぐ選べるようにし、ツール詳細では用途と結果を具体例で伝える。 |
| [Raycast Home](references/raycast-home.webp) | `Home`、`Tools` | Home では追加できるツールを実例一つで伝え、探す作業は Tools に集約する。 |
| [Raycast Store](references/raycast-store.webp) | `Tools` | 名前・効果・作者を一つの結果にまとめ、種類で絞り込む。実データ 1 件のため、ページ送りや人気順は設けない。 |
| [Raycast Kaomoji](references/kaomoji.webp) | `Item Work Area`、`Item Ease Pack` | 共有リンクの着地だけで前提、作者、ライセンス、入手方法を確認できるようにする。 |
| [Flow](references/flow.webp) | `Item Work Area` | 適用前後の図で、作業範囲が選択レイヤーの長さに揃うことを示す。 |
| [OBS Download](references/obs-download.webp) | `Get ty-plus` | OS 選択の隣に、その OS の ZXP と ZIP、注意事項、配布元へのリンクをまとめる。 |
| [OBS Quick Start](references/obs-quickstart.webp) | `Get ty-plus` | インストール後にパネルを開き、ワークスペースを確認するところまで案内する。 |
| [OBS Troubleshooting](references/obs-troubleshoot.webp) | `Support` | 症状を選び、確認と対処のあとに、失敗した操作をもう一度試す。 |
| [itch.io Dashboard](references/itch-page.webp) | `Publish`、`Dashboard`、`Manage` | 公開前に受け手の表示を確かめ、公開後は状態・リビジョン・共有リンクを管理する。 |

## 作業画面は広く使い、読む幅には上限を設ける

Dashboard と Tools は、左右の余白を除いた利用可能な幅を使います。Dashboard では左のナビゲーションと右の詳細欄を確保し、残りを中央の一覧に割り当てます。一方、Home の紹介帯は最大 `90rem`、Item と Get ty-plus は最大 `72rem`、Docs の記事は最大 `48rem` で中央に配置します。[Layout](screens/pages/system/layout.webp) で両者の違いと、12 列グリッドの `7:5`、`4:4:4` の組み方を確認できます。

## 入力を変えると、部品を通じて Web と CEP に反映される

[Tokens](screens/pages/system/tokens.webp) は、入力値から用途と操作状態を定め、[Components](screens/pages/system/components.webp) の共通部品を経由して Web と [CEP](screens/pages/system/cep-preview.webp) に反映する規則を示します。検索欄、カード、フィルター、ボタンはそれぞれ部品の参照を使います。特定の画面だけのトークンは作りません。

| 基本入力 | 既定値 |
| --- | --- |
| `bg` / `surface` | `#1D1D1D` / `#252525` |
| `text` / `accent` | `#F2F2F2` / `#69B5FF` |
| `gap` / `body` / `radius` | `8` / `14` / `6` px |
| `line` / `hover` | `1` px / `0.08` |

`tight` はアイコンとラベル、`gap` は操作部品、`group` は関連するまとまり、`section` は画面内の区画を離す間隔です。角は内側の入力枠やバッジに `inset`、一般の操作部品に `radius`、カードなど外側の枠に `outer` を使います。文字は補足に `caption`、通常のラベルに `body`、グループ見出しに `title` を割り当てます。表示用の大見出しやロゴの寸法はこの尺度とは別です。

ボタンと単行の入力欄は、高さを小 28px、中 32px、大 36px とします。左右の余白はそれぞれ `gap`（8px）、`fieldX`（10px）、`fieldXL`（12px）です。Home の主要ボタンや Tools の検索など、Web の入口で強調する部品には同じ部品の大きなインスタンスを使います。単行の入力値は上下中央にそろえ、複数行の `Textarea` は上寄せで、上下を `gap`、左右を `fieldX` だけ空けます。ラベルと入力欄の間は `tight`、入力欄どうしの間は既定で 12px です。Settings、公開フォーム、検索欄で共通の部品を使います。

画面の地に `bg`、パネルに `surface`、パネル内の入力欄・操作部品・カードに `control`（`#2D2D2D`）を使います。内側はパネルより少し明るくし、影で盛り上がりやくぼみを付けません。通常の枠は `edge`（`#0E0E0E`）。フォーカス時は `focusEdge`（`#454545`）に色だけを変え、枠の太さは `line` のままにします。

ホバーと押下では `control` に `text` をそれぞれ `hover`、`pressed` の強さで重ねます。主ボタンのホバーでは `accent` に `bg` を重ねます。無効な主ボタンはアクセント色を外し、通常の面と枠を不透明度 `0.5` で表示します。

選択の示し方は部品によって異なります。絞り込みには薄いアクセント色とチェック、セグメントの選択にはアクセント色の塗り、表示モードの切り替えには無彩色の明度差を使います。公開済み・下書き・公開取り消しは、ラベルとアイコンで区別します。

Tokens と Settings は静止した状態見本です。同じラベルの通常時とフォーカス時を並べていますが、実際の操作でキーボードフォーカスを見分けられるかは別途評価が必要です。この配色は設計上の指定であり、現行の製品コードを変更したものではありません。

### 入力を変更したら Pen Execute で派生値を更新する

基本入力を変更したら、以下を Pen Execute で実行して派生値を更新します。枠色は `bg`、操作部品の内側の色は `surface` から求めます。`accent` を変えても枠色は変わりません。`hoverPaint` と `pressedPaint` は、グラデーションに渡す百分率です。

`bg` と `surface` は `#RRGGBB` 形式の暗い無彩色にし、`surface` を `bg` より明るくします。`hover` は `0` 以上 `0.5` 以下、`gap`、`radius`、`line` は有限の正の値です。`body` は 14px 以上（`caption` は 12px 以上）を目安にし、Web と幅の狭い CEP の両方で文字や枠が収まることを確かめます。

```js
const { variables: v } = GetVariables();
const num = value => ({ type: 'number', value });
const g = v.gap.value, r = v.radius.value, b = v.body.value;
const w = v.line.value, h = v.hover.value;
const derived = {
  tight: g / 2, group: g * 2, section: g * 4,
  fieldX: g + g / 4, fieldXL: g * 2 - g / 2,
  inset: Math.max(0, r - w), outer: r + g / 2,
  pressed: Math.min(1, h * 2), caption: b - 2, title: b + 6,
  hoverPaint: 100 * h, pressedPaint: 100 * Math.min(1, h * 2),
};
SetVariables(Object.fromEntries(Object.entries(derived).map(([k, x]) => [k, num(x)])));
const gray = n => '#' + Math.min(255, Math.max(0, Math.round(n)))
  .toString(16).padStart(2, '0').repeat(3);
const level = parseInt(v.bg.value.slice(1, 3), 16);
const color = value => ({ type: 'color', value });
SetVariables({
  edge: color(gray(Math.floor(level / 2))),
  focusEdge: color(gray(level + 40)),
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

確認範囲は Storybook の 527 件のうち 172 件です。共通 UI の 110 件と、CEP の画像に関連する 17 種類・62 件を参照しています。残りの 355 件、および製品全体の操作はこの資料の確認範囲に含みません。

画像に関連するストーリーでは、13 件でブラウザーが画像を表示しました。12 件はストーリー用の画像、1 件は Archive Details の代替画像です。外部の画像は取得していません。CEP のカタログ例はサムネイルの代わりに頭文字を表示し、通知詳細は画像を含みません。ファイルの隣接画像の例は、ブラウザーでローカルファイルを開けず、種別アイコンを表示しました。Pencil の画像例には `ease.webp`、`glow.webp`、`ribbon.webp` のオリジナル作例を使っています。

CEP の追加分では、カードとプリセットタイルのホバー、カタログの一覧とカードへの切り替え、通知の詳細と読み込み中の計 7 件をブラウザー入力で再現しました。これらのストーリーは単独の iframe で Vitest Browser Mode を読み込めないため、操作後の見た目だけを記録しています。

## ロゴは文字と周囲の余白ごと再利用する

[Brand](screens/pages/system/brand.webp) の `BrandLockup` は、`web/public/ty-plus.svg` を元にした 24px 四方のマークと、IBM Plex Sans 700・16px の `ty-plus` を 8px 離して並べます。周囲 12px はロゴ専用の余白です。ロゴ内の 8px と周囲の 12px は固定で、`gap` を変えても連動しません。ヘッダー、フッター、Dashboard、CEP にはこの組み合わせを使い、Web ヘッダーの `for After Effects` は別のラベルとして置きます。

## プレビューの読み方

`screens/pages/` は画面全体と設計シート、`screens/viewport/` は画面上部の 1440×900、`screens/flows/` は利用手順のボードです。`assets/` にはパネル実写とその切り出し、サムネイル用のオリジナル作例が入っています。これらは画面設計の資料であり、公開機能の実装や動作確認の結果ではありません。
