# ty-plus の Web・パネルデザイン

[ty-plus.pen](ty-plus.pen) は Web、CEP、次期 AE ドックの編集用デザインです。[利用の流れ](flows.md)では、手持ちの素材を別のカットでも使う人、作品を公開する人と受け取る人、途中で作業が止まった人の操作を追えます。公開中の ZXP は CEP 版です。ドックの設計案は含まれていません。

| 確認したいこと | 設計と根拠 |
| --- | --- |
| あるソースや Story がどこに反映されたか | [全 UI の対応台帳](ledger/README.md) |
| 制作中に配置を変えずに使えるか | [通常の作業面](screens/dock/workspace.webp)と[配置編集](screens/dock/layout.webp)。幅 240、360、600 px で同じタイルを比較できます。 |
| 前のカットの設定を使い回せるか | [フェード](screens/dock/fade.webp)、[カーブ転写](screens/dock/easing.webp)、[整列](screens/dock/align.webp)、[選択の記憶](screens/dock/quick.webp)。変更前に現在の対象を確かめます。 |
| 素材を取り込むと何が変わるか | [ローカル](screens/dock/local.webp)、[オンライン](screens/dock/online.webp)、[インストールの確認](screens/flows/packages.webp)。取得、登録、配置、実行を分けます。 |
| 設定や更新をやり直せるか | [設定](screens/dock/settings.webp)と[復元・移行・更新](screens/dock/recovery.webp)。保存前の試用と、保存に失敗した場合の復帰先を示します。 |
| 最初に見える範囲と操作後の違い | [Web の先頭表示と全長](ledger/web.md)、[採用案と棄却理由](ledger/decisions.md) |

## 目的から画面を選ぶ

[Home](screens/viewport/home.webp) では、手持ちの `Title Rise.ffx` を Opening と Credits の両方で使う場面をイラストで示します。初回導入とツール探しの入口を並べます。旧版の実写は、After Effects 内でのパネルの位置を示す参考として紹介の下に置きます。

| Home の入口 | 行き先 |
| --- | --- |
| **Install the panel** | [導入ページ](screens/viewport/getTyPlus.webp) で公式 CEP 拡張の macOS 版か [Windows 版](screens/viewport/utility/windows.webp)を選びます。native Dock はこの ZXP に含まれません。 |
| **Explore tools** | [Tools](screens/viewport/tools.webp) で検索と種類の絞り込みを行います。[0 件](screens/viewport/states/toolsEmpty.webp)ならフィルターを解除し、[接続できない](screens/viewport/states/toolsOffline.webp)ときは再試行できます。 |
| **Publish a tool** | [Publish](screens/viewport/creator/publish.webp) へ進みます。未認証なら [Sign in](screens/viewport/creator/dashboardSignIn.webp) を経由し、認証後に Publish へ戻ります。Tools にも同じ入口を置きます。 |

公開済みのパッケージを管理するだけなら、公開フォームを開く必要はありません。[未認証の Home](screens/viewport/home.webp) ではヘッダーの **Sign in** を選び、Google または GitHub で認証して [Dashboard](screens/viewport/creator/dashboard.webp) へ進みます。[認証済みの Home](screens/viewport/creator/homeSignedIn.webp) では同じ位置に **Dashboard** が表示されます。フッターの **Manage packages** からも、認証状態に応じて同じ管理画面へ進めます。

導入リンクは共通ナビゲーションに置きません。パネルが必要な Ease Curve Pack では要件のそばにも置きます。サインインの有無で導入済みかどうかは判断しません。ツールの閲覧・検索・ダウンロードは匿名で利用できます。

[Tools](screens/viewport/tools.webp) の少数結果は 2 件で、ページ送りを表示しません。公式の [Work Area from Selection](screens/viewport/itemWorkArea.webp) はパネルなしで実行できる `.jsx`、[Ease Curve Pack](screens/viewport/itemEasePack.webp) は架空のパッケージです。[24 件ずつの一覧](screens/viewport/browse/dense-results.webp)と[絞り込みを保った 2 ページ目](screens/viewport/browse/filtered-page.webp)では、別のサンプルデータを使っています。実際のカタログ件数を示すものではありません。

[Publish](screens/viewport/creator/publish.webp) では、ZIP の入力情報からマニフェストを生成します。**Save ZIP draft** は非公開のまま保存し、**Preview public page** は [公開詳細](screens/viewport/itemEasePack.webp) と同じ部品で [公開前の見え方](screens/viewport/review/preview.webp)を確認します。[GitHub Release](screens/viewport/review/github.webp) は別経路で、下書き保存のボタンはありません。公開操作でサーバーが ZIP を取得・検証し、そのまま公開します。

[Manage](screens/viewport/creator/manage.webp) は公開済み・下書き・撤回済みを所有者に表示します。[ZIP 更新](screens/viewport/owner/version-conflict.webp)では版を増やす必要があり、[0.1.1 の公開後](screens/viewport/owner/update-published.webp)も URL は変わりません。[パッケージ全体を撤回](screens/viewport/review/revoke.webp)すると、公開リンクは存在しない項目や下書きと同じ[汎用の 404](screens/viewport/review/unavailable.webp)になります。撤回理由やパッケージ情報は公開ページに出しません。保管ファイルの[削除を再試行](screens/viewport/owner/cleanup-incomplete.webp)しても撤回済みのままです。

[Features](screens/viewport/utility/features.webp) はパネルの使いどころ、[Changelog](screens/viewport/utility/changelog.webp) は更新履歴の入口です。[Docs](screens/viewport/docs.webp) と [Support](screens/viewport/support.webp) では手順や復旧方法を探せます。[利用規約](screens/viewport/utility/terms.webp)、[プライバシーポリシー](screens/viewport/utility/privacy.webp)、[投稿ポリシー](screens/viewport/utility/submission.webp) は製品の英語文言を使い、相互に移動できるようにします。

## 参考画面から採り入れた判断

#1161 の設計で参照した 10 画面と、Pencil の対応フレームです。参照元の名前からブラウザーで撮影した画像を開けます。

| 参考画面 | 対応フレーム | 採り入れた判断 |
| --- | --- | --- |
| [KBar3](references/kbar3.webp) | `Home` | 機能一覧より前に利用場面を見せる。パネルの位置だけを示す実写では結果が伝わらないため、同じプリセットを使った制作の前後を図にする。 |
| [Animation Composer](references/anim-composer.webp) | `Get ty-plus`、`Item Work Area` | 導入時に OS をすぐ選べるようにし、ツール詳細では用途と結果を具体例で伝える。 |
| [Raycast Home](references/raycast-home.webp) | `Home`、`Tools` | Home では追加できるツールを実例一つで伝え、探す作業は Tools に集約する。 |
| [Raycast Store](references/raycast-store.webp) | `Tools` | 名前・効果・作者を一つの結果にまとめ、種類で絞り込む。[件数が多い場合](screens/viewport/browse/dense-results.webp)だけページ送りを表示する。 |
| [Raycast Kaomoji](references/kaomoji.webp) | `Item Work Area`、`Item Ease Pack` | 共有リンクの着地だけで前提、作者、ライセンス、入手方法を確認できるようにする。 |
| [Flow](references/flow.webp) | `Item Work Area` | 適用前後の図で、作業範囲が選択レイヤーの長さに揃うことを示す。 |
| [OBS Download](references/obs-download.webp) | `Get ty-plus` | OS 選択の隣に、その OS の ZXP と ZIP、注意事項、配布元へのリンクをまとめる。 |
| [OBS Quick Start](references/obs-quickstart.webp) | `Get ty-plus` | インストール後にパネルを開き、ワークスペースを確認するところまで案内する。 |
| [OBS Troubleshooting](references/obs-troubleshoot.webp) | `Support` | 症状を選び、確認と対処のあとに、失敗した操作をもう一度試す。 |
| [itch.io 公開ガイド](references/itch-page.webp) | `Publish`、`Dashboard`、`Manage` | 公開前に受け手の表示を確かめ、公開後は状態・リビジョン・共有リンクを管理する。 |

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

画面の地に `bg`、パネルに `surface`、入力欄や操作部品の内側に `control`（`#2D2D2D`）を使います。通常の枠は `edge`（`#0E0E0E`）、枠付きボタンや編集時の区切りなどには `neutralEdge`（`#454545`）を使います。キーボードフォーカスだけは `focusEdge`（`#9E9E9E`）です。枠は既定の 1px のまま、光彩やアクセント色を足しません。

ホバーと押下では `control` に `text` をそれぞれ `hover`、`pressed` の強さで重ねます。主ボタンのホバーでは `accent` に `bg` を重ねます。無効な主ボタンはアクセント色を外し、通常の面と枠を不透明度 `0.5` で表示します。

選択の示し方は部品によって異なります。絞り込みには薄いアクセント色とチェック、セグメントの選択にはアクセント色の塗り、表示モードの切り替えには無彩色の明度差を使います。公開済み・下書き・公開取り消しは、ラベルとアイコンで区別します。

[Tokens](screens/pages/system/tokens.webp) には、検索欄、選択済みの絞り込み、Dock のタイル、主ボタンの間を Tab で移る順を実寸で示します。青い主ボタンには暗い内枠を挟み、明るいフォーカス枠が青い面に接しないようにします。既定の `focusEdge` と `control` の輝度コントラスト比は 5.14:1 です。この静止画は設計指定であり、実際のキーボード操作やアクセシビリティ適合を確認した結果ではありません。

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

Storybook の 527 件について、[対応台帳](ledger/README.md)に設計先または除外理由を記載しています。実ブラウザーで撮影したのは共通 UI の 110 件と CEP の画像に関連する 17 種類・62 件です。ほかの 355 件は Story とソースからの照合です。Pen の書き出し画像と、実装をブラウザーで撮影した画像は区別してください。

画像に関連するストーリーでは、13 件でブラウザーが画像を表示しました。12 件はストーリー用の画像、1 件は Archive Details の代替画像です。外部の画像は取得していません。CEP のカタログ例はサムネイルの代わりに頭文字を表示し、通知詳細は画像を含みません。ファイルの隣接画像の例は、ブラウザーでローカルファイルを開けず、種別アイコンを表示しました。Pencil の画像例には `ease.webp`、`glow.webp`、`ribbon.webp` のオリジナル作例を使っています。

CEP の追加分では、カードとプリセットタイルのホバー、カタログの一覧とカードへの切り替え、通知の詳細と読み込み中の計 7 件をブラウザー入力で再現しました。これらのストーリーは単独の iframe で Vitest Browser Mode を読み込めないため、操作後の見た目だけを記録しています。

## ロゴは文字と周囲の余白ごと再利用する

[Brand](screens/pages/system/brand.webp) の `BrandLockup` は、`web/public/ty-plus.svg` を元にした 24px 四方のマークと、IBM Plex Sans 700・16px の `ty-plus` を 8px 離して並べます。周囲 12px はロゴ専用の余白です。ロゴ内の 8px と周囲の 12px は固定で、`gap` を変えても連動しません。ヘッダー、フッター、Dashboard、CEP にはこの組み合わせを使い、Web ヘッダーの `for After Effects` は別のラベルとして置きます。

## プレビューの読み方

`screens/pages/` は画面全体と設計シート、`screens/viewport/` は画面上部の 1440×900、`screens/flows/` は利用手順のボードです。`assets/` にはパネル実写とその切り出し、サムネイル用のオリジナル作例が入っています。これらは画面設計の資料であり、公開機能の実装や動作確認の結果ではありません。
