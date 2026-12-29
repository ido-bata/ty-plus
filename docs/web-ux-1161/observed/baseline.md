# 配布 CEP の実装と Pen の再現

基準は [ty-plus v0.14.0 のソース](https://github.com/ido-bata/ty-plus/tree/46b1a91b951d7d30a9679e6dddbab15ae80f0605/src)です。英語の Storybook を Chromium で 1440 × 900、倍率 1 で表示しました。After Effects 内の配布 ZXP を撮った画像ではありません。

各行の比較画像は左が実装、右が [Pen](../ty-plus.pen) の書き出しです。左は「起点」の座標から右と同じ範囲を切り出しました。中央の 16px は比較用の余白です。どちらも拡大・縮小していません。

## 実装で決まる寸法

- **設定**：[シェルの既定値](https://github.com/ido-bata/ty-plus/blob/46b1a91b951d7d30a9679e6dddbab15ae80f0605/packages/ui/src/tokens/designDefaults.ts#L434-L479)は文字 12px、補助 11px、見出し 14px、余白 8px、角丸 3・4・6px です。入力枠とダイアログの区切りは別の色です。Appearance のアクセント設定と選択行を含め、実装で色が付くところはそのまま比較します。
- **オンライン一覧**：[ListTableView](https://github.com/ido-bata/ty-plus/blob/46b1a91b951d7d30a9679e6dddbab15ae80f0605/src/management/online/catalog/components/Dialog.tsx#L1234-L1335) は名前の下に ID を置きます。720 × 480 の画面では左の 224px が検索条件です。48px の画像と上下の余白、区切り線を合わせると、次の行まで 65px になります。12 件は総数で、一度に見える件数ではありません。
- **作業面**：配置用の 48px のタイルは 4px 間隔です。[設定のグリッド見本と作業面の既定値](https://github.com/ido-bata/ty-plus/blob/46b1a91b951d7d30a9679e6dddbab15ae80f0605/packages/ui/src/tokens/designDefaults.ts#L473-L481)を区別し、Native のタイル寸法は使いません。

## 入力部品を見る手順

設定の [Component Preview](../screens/comparison/settings/preview.webp) を下にスクロールすると、[数値入力、スライダー、エラー、検索、パス、複数行入力](../screens/comparison/settings/fields.webp)が並びます。どちらも `setting-settingsdialog--data-component-preview` の同じ画面です。左メニューの [Inputs](../screens/comparison/settings/inputs.webp) は別の Story（`setting-settingsdialog--data-inputs`）で、アンカーと整列のジェスチャーを切り替えます。

Pen は編集できる静止画です。ブラウザーのシステムフォントを Inter で近似したため、字形や折り返しに差があります。アイコンの輪郭や影も完全には一致しません。スクロールやキー入力を Pen 上で再現したものではありません。[変更案との対応](cep.md)は別表です。

## 実寸で見比べる

| 左右比較 | キャンバス全体 | Pen ID・単体画像 | 幅 × 高さ | 起点 x, y |
| --- | --- | --- | ---: | ---: |
| [settings/appearance](../screens/comparison/settings/appearance.webp) | [実装](cep/appearance.webp) | [`kmSCn`](../screens/baseline/settings/appearance.webp) | 880 × 640 | 8, 8 |
| [settings/language](../screens/comparison/settings/language.webp) | [実装](cep/settings.webp) | [`yDaDy`](../screens/baseline/settings/language.webp) | 880 × 640 | 8, 8 |
| [settings/inputs](../screens/comparison/settings/inputs.webp) | [実装](settings/inputs.webp) | [`by8fx`](../screens/baseline/settings/inputs.webp) | 880 × 640 | 8, 8 |
| [settings/preview](../screens/comparison/settings/preview.webp) | [実装](settings/preview.webp) | [`DNnoR`](../screens/baseline/settings/preview.webp) | 880 × 640 | 8, 8 |
| [settings/fields](../screens/comparison/settings/fields.webp) | [実装](settings/fields.webp) | [`zsCjx`](../screens/baseline/settings/fields.webp) | 880 × 640 | 8, 8 |
| [library/list](../screens/comparison/library/list.webp) | [実装](library/list.webp) | [`uOGty`](../screens/baseline/library/list.webp) | 720 × 480 | 24, 24 |
| [library/cards](../screens/comparison/library/cards.webp) | [実装](library/cards.webp) | [`m3ldkR`](../screens/baseline/library/cards.webp) | 720 × 480 | 24, 24 |
| [library/gallery](../screens/comparison/library/gallery.webp) | [実装](library/gallery.webp) | [`jvmIr`](../screens/baseline/library/gallery.webp) | 720 × 480 | 24, 24 |
| [library/query](../screens/comparison/library/query.webp) | [実装](library/query.webp) | [`prhHC`](../screens/baseline/library/query.webp) | 720 × 480 | 24, 24 |
| [library/zoom](../screens/comparison/library/zoom.webp) | [実装](library/zoom.webp) | [`ABPSr`](../screens/baseline/library/zoom.webp) | 720 × 480 | 24, 24 |
| [library/empty](../screens/comparison/library/empty.webp) | [実装](library/noresults.webp) | [`gUKiO`](../screens/baseline/library/empty.webp) | 720 × 480 | 24, 24 |
| [library/offline](../screens/comparison/library/offline.webp) | [実装](library/offline.webp) | [`YkisF`](../screens/baseline/library/offline.webp) | 720 × 480 | 24, 24 |
| [library/packages](../screens/comparison/library/packages.webp) | [実装](library/packages.webp) | [`oiyCy`](../screens/baseline/library/packages.webp) | 720 × 480 | 24, 24 |
| [workspace/mixed](../screens/comparison/workspace/mixed.webp) | [実装](cep/workspace.webp) | [`ZIBMp`](../screens/baseline/workspace/mixed.webp) | 352 × 240 | 8, 8 |
| [workspace/selected](../screens/comparison/workspace/selected.webp) | [実装](cep/selected.webp) | [`Sgz1e`](../screens/baseline/workspace/selected.webp) | 352 × 240 | 8, 8 |
| [notifications/stack](../screens/comparison/notifications/stack.webp) | [実装](notices/stack.webp) | [`sfmbG`](../screens/baseline/notifications/stack.webp) | 296 × 208 | 1144, 0 |
| [notifications/center](../screens/comparison/notifications/center.webp) | [実装](notices/inbox.webp) | [`WMTVo`](../screens/baseline/notifications/center.webp) | 480 × 360 | 24, 24 |
