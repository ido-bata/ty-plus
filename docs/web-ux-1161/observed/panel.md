# 制作パネルの設計と実装資料

Pen の **Panel** ページは CEP と CPUI で使う設計です。実装資料は [ty-plus v0.14.0 のソース](https://github.com/ido-bata/ty-plus/tree/46b1a91b951d7d30a9679e6dddbab15ae80f0605/src)と、その Storybook の画像です。画像は英語の Chromium を 1440 × 900、倍率 1 で表示したもので、After Effects 内の収録ではありません。

各行の比較画像は左が実装、右が [Pen](../ty-plus.pen) の書き出しです。左は「起点」の座標から実装の画面部分を切り出しました。表の幅と高さは右側の設計画像の寸法です。実装の通知スタックは 296 × 208 px、通知センターは 480 × 360 px の範囲を載せています。中央の 16 px は比較用の余白です。どちらも拡大・縮小していません。

## 作業面は同じグリッドを使う

[既定配置のソース](../../../src/management/workspace/layout/document/default.ts)は 48 px のマスと 4 px の間隔を使います。Pen の `jBRxY` は、Quick Actions、ロック、メニュー、Easing、Align、Anchor Point、Info を同じ順序と占有マスで置いた **308 × 464 px** の作業面です。[既定配置 `ZIBMp`](../screens/panel/workspace/default.webp)、[プリセット配置 `Sgz1e`](../screens/panel/workspace/selected.webp)、[CPUI の幅別配置](../screens/dock/workspace.webp)から同じ部品を参照します。

既定配置を含む同条件のキャプチャはありません。部品単体の実装は [Easing](widgets/easing.webp)、[Align](widgets/align.webp)、[Loop](widgets/loop.webp)、[Directory](widgets/directory.webp)、[Fonts](widgets/fonts.webp) で確認できます。

## 一覧と通知の読み方

[オンライン一覧](../screens/panel/library/list.webp)は 65 px の行に、48 px 四方のサムネイル、名前と ID、カテゴリ、ダウンロード操作を並べます。最初の 4 行を途中で切らずに表示し、残りは一覧内でスクロールします。[通知センター](../screens/panel/notifications/center.webp)では説明を省かず、時刻と既読・未読を右にそろえています。

## 入力部品を見る手順

設定の [Component Preview](../screens/comparison/settings/preview.webp) を下にスクロールすると、[数値入力、スライダー、エラー、検索、パス、複数行入力](../screens/comparison/settings/fields.webp)が並びます。どちらも `setting-settingsdialog--data-component-preview` の同じ画面です。左メニューの [Inputs](../screens/comparison/settings/inputs.webp) は別の Story（`setting-settingsdialog--data-inputs`）で、アンカーと整列のジェスチャーを切り替えます。

Pen は編集できる静止画です。設定や一覧の配色・間隔・図記号は実装と異なります。スクロールやキー入力の動作は、静止画から確認できません。[ほかの部品と撮影条件](cep.md)も参照できます。

## 実寸で見比べる

| 左右比較 | キャンバス全体 | Pen ID・単体画像 | 幅 × 高さ | 起点 x, y |
| --- | --- | --- | ---: | ---: |
| [settings/appearance](../screens/comparison/settings/appearance.webp) | [実装](cep/appearance.webp) | [`kmSCn`](../screens/panel/settings/appearance.webp) | 880 × 640 | 8, 8 |
| [settings/language](../screens/comparison/settings/language.webp) | [実装](cep/settings.webp) | [`yDaDy`](../screens/panel/settings/language.webp) | 880 × 640 | 8, 8 |
| [settings/inputs](../screens/comparison/settings/inputs.webp) | [実装](settings/inputs.webp) | [`by8fx`](../screens/panel/settings/inputs.webp) | 880 × 640 | 8, 8 |
| [settings/preview](../screens/comparison/settings/preview.webp) | [実装](settings/preview.webp) | [`DNnoR`](../screens/panel/settings/preview.webp) | 880 × 640 | 8, 8 |
| [settings/fields](../screens/comparison/settings/fields.webp) | [実装](settings/fields.webp) | [`zsCjx`](../screens/panel/settings/fields.webp) | 880 × 640 | 8, 8 |
| [library/list](../screens/comparison/library/list.webp) | [実装](library/list.webp) | [`uOGty`](../screens/panel/library/list.webp) | 720 × 480 | 24, 24 |
| [library/cards](../screens/comparison/library/cards.webp) | [実装](library/cards.webp) | [`m3ldkR`](../screens/panel/library/cards.webp) | 720 × 480 | 24, 24 |
| [library/gallery](../screens/comparison/library/gallery.webp) | [実装](library/gallery.webp) | [`jvmIr`](../screens/panel/library/gallery.webp) | 720 × 480 | 24, 24 |
| [library/query](../screens/comparison/library/query.webp) | [実装](library/query.webp) | [`prhHC`](../screens/panel/library/query.webp) | 720 × 480 | 24, 24 |
| [library/zoom](../screens/comparison/library/zoom.webp) | [実装](library/zoom.webp) | [`ABPSr`](../screens/panel/library/zoom.webp) | 720 × 480 | 24, 24 |
| [library/empty](../screens/comparison/library/empty.webp) | [実装](library/noresults.webp) | [`gUKiO`](../screens/panel/library/empty.webp) | 720 × 480 | 24, 24 |
| [library/offline](../screens/comparison/library/offline.webp) | [実装](library/offline.webp) | [`YkisF`](../screens/panel/library/offline.webp) | 720 × 480 | 24, 24 |
| [library/packages](../screens/comparison/library/packages.webp) | [実装](library/packages.webp) | [`oiyCy`](../screens/panel/library/packages.webp) | 720 × 480 | 24, 24 |
| [notifications/stack](../screens/comparison/notifications/stack.webp) | [実装](notices/stack.webp) | [`sfmbG`](../screens/panel/notifications/stack.webp) | 296 × 92 | 1144, 0 |
| [notifications/center](../screens/comparison/notifications/center.webp) | [実装](notices/inbox.webp) | [`WMTVo`](../screens/panel/notifications/center.webp) | 480 × 250 | 24, 24 |
