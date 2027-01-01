# ty-plus の Web と制作パネル

[制作パネルの設計と実装資料](observed/panel.md) ｜ [編集用 Pen](ty-plus.pen) ｜ [操作の流れ](flows.md) ｜ [ソースと Story の対応](ledger/README.md)

映像制作で使うプラグイン、スクリプト、プリセットを無料で探し、作者や入手先をたどるための設計です。作品を使うだけでも、原典のリンクを渡すだけでも完結します。Creative Commons の共有の考え方を取り入れますが、利用条件は作品ごとに作者が定めます。

## ログインせずに使う

最初の公開候補では、作品を見つけてファイルを保存するか、作品のリンクを渡せば終わりです。[トップ](screens/pages/home.webp)（[サインイン済み](screens/pages/states/homeSignedIn.webp)）から[ツール一覧](screens/pages/tools.webp)へ進み、[ソフトを After Effects に絞る](screens/pages/browse/search.webp)・[作者で探す](screens/pages/browse/searchByAuthor.webp)・[作品名で検索](screens/pages/browse/search.webp)できます。掲載例は Work Area from Selection 1 件だけなので、一致があればページ送りなしで [1 件表示](screens/pages/tools.webp) になります。一致なしは[空の結果](screens/pages/states/toolsEmpty.webp)、通信失敗は[条件を保持した再試行](screens/pages/states/toolsOffline.webp)、戻ったときは[同じ条件の復帰](screens/pages/utility/restored.webp)です。

詳細の [Work Area from Selection](screens/pages/itemWorkArea.webp) から fit-selection.jsx を直接ダウンロードします。[送信](screens/pages/states/downloadStarted.webp)は保存の確定ではなく、失敗時は[同じ版で再試行](screens/pages/states/downloadRetry.webp)します。作品を渡すときは作品の URL だけを送り、[絞り込みを持たない詳細](screens/pages/browse/sharedLink.webp)が開きます。スマートフォンは[ホーム](screens/pages/mobile/home-ja.webp)・[一覧](screens/pages/mobile/tools.webp)・[詳細](screens/pages/mobile/workarea.webp)で、共有は[コピー成功](screens/pages/mobile/shareCopied.webp)か[URL 選択](screens/pages/mobile/shareCopyFallback.webp)で終わります。タブレットも[一覧](screens/pages/tablet/home.webp)・[詳細](screens/pages/tablet/item.webp)で同じ内容を見られます。ここまでサインインは不要です。

| 調べたいこと | 実装の画面と操作後 | 設計の全体 |
| --- | --- | --- |
| 本体を入手する、作品を比較する、公開する | [公開サイトと release](observed/web.md) | [Web の先頭と全長](ledger/web.md) |
| 配布済みのパネルで制作する | [CEP のダイアログと部品](observed/cep.md) | [作業面](ledger/cep.md)・[作成と設定](ledger/dialogs.md) |
| 次期ドックで素材を配置し、選択に適用する | [本番 PanelApp の幅別描画](observed/native.md) | [操作別のドック](ledger/native.md) |
| 通信や保存に失敗したときの戻り先 | [処理結果と配信記事の違い](observed/routing.md) | [復旧の流れ](screens/flows/jRecover.webp) |
| 入力、画像、選択、フォーカスの違い | [共有 UI](ledger/shared.md) | [部品](screens/pages/system/components.webp)・[トークン](screens/pages/system/tokens.webp)・[ロゴ](screens/pages/system/brand.webp) |

CEP と CPUI は、Pen の **Panel** ページで同じ作業面とウィジェットを使います。設計の単体画像は `screens/panel/`、配布版との比較は `screens/comparison/` にあります。`observed/` と `storybook/` は実装を確認する資料です。配布中の CEP と Native は同じインストーラーから開けるものではありません。[撮影条件](observed/README.md)も参照してください。

比較用の設計例として [HL_Blobox](screens/pages/browse/itemBlobox.webp) の詳細と [AviUtl2 で絞った一覧](screens/pages/browse/filterBySoftware.webp) を参考用に残しますが、最初の公開候補には含めず、掲載・動作検証済みでもありません。原典リリースへのリンクのみです。

## 目的から画面を選ぶ
**探す・渡す**　[トップ](screens/pages/home.webp)で目的を選び、[ソフト](screens/pages/browse/filterBySoftware.webp)や[作者](screens/pages/browse/searchByAuthor.webp)で絞り込めます。[Work Area from Selection](screens/pages/itemWorkArea.webp) は単体の JSX を取得できます。[HL_Blobox](screens/pages/browse/itemBlobox.webp) は作者の配布先を案内する設計例で、掲載や動作確認はしていません。[互換性が未確認の状態と提供停止](screens/pages/browse/compatibilityStates.webp)は区別します。

[タブレットの一覧](screens/pages/tablet/home.webp)から[詳細](screens/pages/tablet/item.webp)へ進めます。[共有リンク](screens/pages/browse/sharedLink.webp)には検索条件を含めません。スマートフォンでは[コピー](screens/pages/mobile/shareCopied.webp)できなければ[URL を選択](screens/pages/mobile/shareCopyFallback.webp)できます。ここまでログインは不要です。

**掲載する**　[本人の投稿](screens/pages/publish.webp)では、作者との関係と掲載範囲を選んでから、配布する場合だけ[手元の ZIP](screens/pages/creator/archive-fixed.webp)か [GitHub Release の ZIP](screens/pages/creator/github.webp) を選び、対象の版、利用条件、[公開時の表示](screens/pages/creator/preview.webp)を確認します。第三者が紹介する場合は[原典 URL の重複](screens/pages/submission/introductionDuplicate.webp)を調べ、[自分の言葉で紹介](screens/pages/submission/introductionNew.webp)します。[リンクだけの紹介](screens/pages/submission/introduction.webp)では本体を預かりません。

第三者が本体を配布するには、その版と同梱物を対象とするライセンスか個別の許諾が必要です。[再配布の根拠](screens/pages/submission/redistribution.webp)は[版ごと](screens/pages/submission/versionEvidence.webp)に確認します。[匿名で掲載しても原作者を表示](screens/pages/submission/distribution.webp)し、[同意や許諾の記録](screens/pages/submission/auditReceipt.webp)は公開しません。

**権利を申し立てる**　[作品詳細の窓口](screens/pages/rights/entry.webp)からログインせずに[申立て](screens/pages/rights/claim.webp)を送り、[受付番号](screens/pages/rights/claimReceipt.webp)を受け取れます。運営は必要に応じて[対象の版を一時保留](screens/pages/rights/hold.webp)し、[復帰か撤回か](screens/pages/rights/outcome.webp)を判断して[結果を通知](screens/pages/rights/history.webp)します。

**制作環境を整える**　[導入済みの一覧](screens/pages/env/installed.webp)で[更新・保留・復旧](screens/pages/env/installUpdate.webp)を選びます。共同制作では[案件定義](screens/pages/env/exportDefinition.webp)を渡し、[別の PC と照合](screens/pages/env/compare.webp)して終えられます。[導入の確認](screens/pages/env/installPreview.webp)は別の操作です。[案件間で必要な版が違う場合](screens/pages/env/projectConflict.webp)も自動で切り替えず、[外部管理のファイル](screens/pages/env/installer.webp)には触れません。

**掲載を管理する**　[サインイン](screens/pages/system/dashboardSignIn.webp)後に [Packages](screens/pages/system/dashboard.webp) から作品を選びます。[実装との比較](screens/comparison/dashboard.webp)には同じ試験データ 2 件を使っています。

[個別管理](screens/pages/manage.webp)では公開履歴を比較し、既存の版を書き換えずに新しい版を作ります。[版番号が重複した場合](screens/viewport/owner/version-conflict.webp)は入力欄で対処し、公開前に作品名と版を確認します。[旧版の提供停止](screens/pages/workbench/retire-version.webp)では現在の版が残ります。[掲載全体の公開停止](screens/viewport/review/revoke.webp)は別の操作です。どちらも利用者の端末にあるコピーは消しません。

[プリセットの公開詳細](screens/viewport/itemEasePack.webp)で **Open in ty-plus** を選ぶと、詳細ページで[パネルの応答を待ちます](screens/pages/states/item-pending.webp)。[CEP で作者・版・導入先を確認](screens/flows/panel-handoff.webp)してからインストールし、Presets から配置します。配置しただけでは適用しません。パネルがなければ、[macOS](screens/pages/getTyPlus.webp)または [Windows](screens/pages/utility/windows.webp) の ZXP を導入して元の作品に戻ります。この引き渡し、固定 URL、版ごとの提供停止は提案です。

初めて導入する人は [macOS](screens/pages/utility/installation/macos.webp) または [Windows](screens/pages/utility/installation/windows.webp) の手順を展開できます。画面内の画像は、[配布ページ](observed/release/download.webp)、[After Effects の参照画像](assets/aeHero.webp)、[配布版の Preset Library](observed/library/list.webp)の一部を切り出したものです。ZXP インストーラー自体の画面は撮影していません。

[Features](screens/viewport/utility/features.webp) はパネルの使いどころ、[Changelog](screens/viewport/utility/changelog.webp) は更新履歴の入口です。[Docs](screens/viewport/docs.webp) と [Support](screens/viewport/support.webp) では手順や復旧方法を探せます。[利用規約](screens/viewport/utility/terms.webp)、[プライバシーポリシー](screens/viewport/utility/privacy.webp)、[投稿ポリシー](screens/viewport/utility/submission.webp) は製品の英語文言を使い、相互に移動できるようにします。

## 読む幅と操作する幅

[Layout](screens/pages/system/layout.webp) の寸法は CSS px 相当の設計値です。左右に広がる背景と、操作部品を置く領域を分けます。外側の余白は片側 32 px 以上、幅 768 px 未満では 16 px。列の最小幅と間隔が収まらなくなったら、文字を縮小せずに列を畳みます。

| 用途 | 最大幅と列の配分 | 幅が足りないとき |
| --- | --- | --- |
| Home | 1120。検索欄の直後に作品棚、本体の導入はその下 | 390 px では 2 列の作品棚。先頭表示から検索・公開へ進める。 |
| ツール検索 | 左に絞り込み、右に 192 px の作品画像を 5 列。列の間隔は 16 | 390 px では絞り込みを開閉し、174 px の作品画像を 2 列。 |
| 作品詳細 | 左に作例、右に作者・作品名・要件と取得欄。取得欄は 344 | 作例の下に要件と取得欄を積む。 |
| 投稿管理 | 中央 1120。状態・検索の下に、作品の情報と操作をまとめたカードを並べる | 390 px では同じ順序で情報を積む。URL と操作を横スクロールさせない。 |
| Docs と規約 | 本文 720 まで。目次 224、間隔 48。章間 40、段落間 16 | 本文 440 を下回る前に目次を上へ移す。比較表だけは横にスクロールできる。 |

作業面の既定配置は [配布 CEP のソース](observed/panel.md#作業面は同じグリッドを使う)に従い、1 マス 48 px、間隔 4 px、6 列 × 9 行です。幅 240 px では 4 列に折り返して縦にスクロールします。幅 360 px では 308 × 464 px の既定配置を中央に置き、幅 600 px の例では Directory と Loop を横に配置します。

## 共通部品と入力値

[Tokens](screens/pages/system/tokens.webp) と [Components](screens/pages/system/components.webp) は、Web と制作パネルの設計で使う部品を示します。

| 基本入力 | 既定値 |
| --- | --- |
| `bg` / `surface` | `#1B1B1B` / `#282828` |
| `text` | `#F2F2F2` |
| `gap` / `body` / `radius` | `8` / `13` / `4` px |
| `line` / `hover` | `1` px / `0.08` |

Web の管理画面はページ見出し 24 px、区画見出し 16〜20 px、ラベルと補足 12〜14 px を基本とします。作品の画像に色を使い、ナビゲーションと選択は無彩色にそろえます。

`tight` はアイコンとラベル、`gap` は操作部品、`group` は関連するまとまり、`section` は画面内の区画を離す間隔です。角は内側の入力枠やバッジに `inset`、一般の操作部品に `radius`、カードなど外側の枠に `outer` を使います。文字は補足に `caption`、通常のラベルに `body`、グループ見出しに `title` を割り当てます。表示用の大見出しやロゴの寸法はこの尺度とは別です。

共通部品の見本では、ボタンと単行の入力欄の高さを小 28px、中 32px、大 36px とします。左右の余白はそれぞれ `gap`（8px）、`fieldX`（10px）、`fieldXL`（12px）です。単行の入力値は上下中央にそろえ、複数行の `Textarea` は上寄せで、上下を `gap`、左右を `fieldX` だけ空けます。ラベルと入力欄の間は `tight`、入力欄どうしの間は既定で 12px です。ドックの短い行や Web の主要操作は用途別の寸法を使います。

画面の地に `bg`、パネルに `surface`、入力欄や操作部品の内側に `control`（`#303030`）を使います。通常の構造枠は `edge`（`#0E0E0E`）、キーボードフォーカスの枠は `focusEdge`（`#9C9C9C`）です。

ホバーと押下では `control` に `text` をそれぞれ `hover`、`pressed` の強さで重ねます。主ボタンは明るい無彩色の面と暗い文字で示します。無効な主ボタンは通常の面と枠を不透明度 `0.5` で表示します。

**選択は無彩色の面と文字・図記号の明度差で示します。** 選択用の線や縁取りは加えません。チェック欄では値に応じてチェックを表示します。別の項目にキーボードフォーカスを移しても、選択は変わりません。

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
  edge: color(gray(level / 2)),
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

`screens/pages/` は画面全体と設計シート、`screens/viewport/` は画面上部の 1440×900（頭と同じ高さの画面では全長へ統合）、`screens/flows/` は利用手順のボードです。`assets/` にはパネル実写とその切り出し、サムネイル用のオリジナル作例が入っています。これらは画面設計の資料であり、公開機能の実装や動作確認の結果ではありません。
