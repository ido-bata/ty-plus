# CEP の作業面

[台帳](README.md) ｜ [製品ソース](sources.md) ｜ [初回案内・取り込み](#welcome) / [作業面と配置](#grid) / [情報・位置・アンカー](#geometry) / [カーブとループ](#curves) / [メニューとクイック操作](#commands) / [ファイルとフォルダー](#directory) / [フォントの確認と適用](#fonts) / [ダイアログと診断](#shell) / [取得と通知](#online)

Story の定義と対応する設計状態です。同じ ID の行は、一つの画面内で状態を比較できるか、同じ操作に統合したものです。各図は実装の撮影画像ではありません。

## welcome

[初回案内・取り込み](../screens/cep/welcome.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| intro | [`rG6JT`](../screens/cep/welcome.webp) |
| fullscreen | [`OX4Ss`](../screens/cep/welcome.webp) |
| setup | [`epuNr`](../screens/cep/welcome.webp) |
| files | [`Y4hlgw`](../screens/cep/welcome.webp) |
| empty-files | [`dhTYk`](../screens/cep/welcome.webp) |
| setup-tall | [`CthVg`](../screens/cep/welcome.webp) |
| workspace | [`PhUuP`](../screens/cep/welcome.webp) |
| tour | [`I6KSEc`](../screens/cep/welcome.webp) |
| tour-seen | [`mmpQb`](../screens/cep/welcome.webp) |

### Management/Tutorial/Layer

[src/management/tutorial/Layer.stories.tsx](../../../src/management/tutorial/Layer.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-tutorial-layer--auto-tour-opens` | 画面 | [`I6KSEc`](../screens/cep/welcome.webp) |
| `management-tutorial-layer--no-tutorial` | 画面 | [`mmpQb`](../screens/cep/welcome.webp) |

### Management/Tutorial/Tour

[src/management/tutorial/Tour.stories.tsx](../../../src/management/tutorial/Tour.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-tutorial-tour--anchored-steps` | 画面 | [`I6KSEc`](../screens/cep/welcome.webp) |

### Onboarding/Animation

[src/function/onboarding/ui/Animation.stories.tsx](../../../src/function/onboarding/ui/Animation.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `onboarding-animation--default` | 画面 | [`rG6JT`](../screens/cep/welcome.webp) |
| `onboarding-animation--workspace` | 画面 | [`PhUuP`](../screens/cep/welcome.webp) |

### Onboarding/SetupRequired

[src/function/onboarding/ui/SetupRequired.stories.tsx](../../../src/function/onboarding/ui/SetupRequired.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `onboarding-setuprequired--default` | 画面 | [`epuNr`](../screens/cep/welcome.webp) |
| `onboarding-setuprequired--tall-viewport` | 画面 | [`CthVg`](../screens/cep/welcome.webp) |

### Onboarding/View

[src/function/onboarding/View.stories.tsx](../../../src/function/onboarding/View.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `onboarding-view--default` | 画面 | [`rG6JT`](../screens/cep/welcome.webp) |
| `onboarding-view--production-size` | 画面 | [`rG6JT`](../screens/cep/welcome.webp) |
| `onboarding-view--fullscreen` | 画面 | [`OX4Ss`](../screens/cep/welcome.webp) |

## grid

[作業面と配置](../screens/cep/grid.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| grid-main | [`nQKYP`](../screens/cep/grid.webp) |
| grid-selected | [`TZ2F9`](../screens/cep/grid.webp) |
| grid-menu | [`XbLx0`](../screens/cep/grid.webp) |
| grid-missing | [`BaitV`](../screens/cep/grid.webp) |
| grid-empty | [`c269pQ`](../screens/cep/grid.webp) |
| picker-main | [`Ow8Dj`](../screens/cep/grid.webp) |
| picker-filter | [`pCtcG`](../screens/cep/grid.webp) |
| picker-empty | [`qKfBG`](../screens/cep/grid.webp) |
| restore-corrupt | [`P7Rdv`](../screens/cep/grid.webp) |
| restore-io | [`HRiBg`](../screens/cep/grid.webp) |
| snapshots | [`EZvo2`](../screens/cep/grid.webp) |
| toolbar | [`qMsdG`](../screens/cep/grid.webp) |
| tile-rendering | [`KJr7e`](../screens/cep/grid.webp) |
| grid-production-shell | [`ePMFX`](../screens/cep/grid.webp) |
| grid-error-boundary | [`s9VlW`](../screens/cep/grid.webp) |

### Management/Panel/ControlToolbar

[src/management/panel/control/Toolbar.stories.tsx](../../../src/management/panel/control/Toolbar.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-panel-controltoolbar--expanded` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `management-panel-controltoolbar--vertical` | 複合 | [`qMsdG`](../screens/cep/grid.webp) |
| `management-panel-controltoolbar--collapsed` | 複合 | [`qMsdG`](../screens/cep/grid.webp) |

### Management/Panel/LayoutRestoreBanner

[src/management/panel/LayoutRestoreBanner.stories.tsx](../../../src/management/panel/LayoutRestoreBanner.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-panel-layoutrestorebanner--corrupt` | 複合 | [`P7Rdv`](../screens/cep/grid.webp) |
| `management-panel-layoutrestorebanner--read-failure` | 複合 | [`HRiBg`](../screens/cep/grid.webp) |

### Management/Panel/StatusBar

[src/management/panel/control/status-bar/Main.stories.tsx](../../../src/management/panel/control/status-bar/Main.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-panel-statusbar--live` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `management-panel-statusbar--narrow-panel` | 複合 | [`EZvo2`](../screens/cep/grid.webp) |
| `management-panel-statusbar--snapshots-open` | 複合 | [`EZvo2`](../screens/cep/grid.webp) |

### Management/Widget/AddWidgetCatalogPanel

[src/management/widget/catalog.stories.tsx](../../../src/management/widget/catalog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-widget-addwidgetcatalogpanel--default` | 複合 | [`Ow8Dj`](../screens/cep/grid.webp) |
| `management-widget-addwidgetcatalogpanel--filtered` | 複合 | [`pCtcG`](../screens/cep/grid.webp) |
| `management-widget-addwidgetcatalogpanel--empty-results` | 複合 | [`qKfBG`](../screens/cep/grid.webp) |
| `management-widget-addwidgetcatalogpanel--select-on-click` | 複合 | [`Ow8Dj`](../screens/cep/grid.webp) |

### Management/Widget/AddWidgetDialog

[src/management/widget/dialogs/add-dialog.stories.tsx](../../../src/management/widget/dialogs/add-dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-widget-addwidgetdialog--default` | 画面 | [`Ow8Dj`](../screens/cep/grid.webp) |

### Management/Widget/AddWidgetPickerOverlay

[src/management/widget/dialogs/picker-overlay.stories.tsx](../../../src/management/widget/dialogs/picker-overlay.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-widget-addwidgetpickeroverlay--default` | 複合 | [`pCtcG`](../screens/cep/grid.webp) |

### Management/Widget/TileContent

[src/management/widget/workspace/TileContent.stories.tsx](../../../src/management/widget/workspace/TileContent.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `management-widget-tilecontent--menu-widget` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `management-widget-tilecontent--align-widget` | 複合 | [`Gh1MK`](../screens/cep/geometry.webp) |
| `management-widget-tilecontent--unknown-widget-type` | 複合 | [`BaitV`](../screens/cep/grid.webp) |

### Preset/Workspace/GridCatalogTile

[src/management/preset/workspace/tiles/GridCatalogTile.stories.tsx](../../../src/management/preset/workspace/tiles/GridCatalogTile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-workspace-gridcatalogtile--default` | 複合 | [`KJr7e`](../screens/cep/grid.webp) |
| `preset-workspace-gridcatalogtile--empty` | 複合 | [`c269pQ`](../screens/cep/grid.webp) |

### Preset/Workspace/PresetGlyphById

[src/management/preset/workspace/glyph/preset/by-id.stories.tsx](../../../src/management/preset/workspace/glyph/preset/by-id.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-workspace-presetglyphbyid--catalog` | 複合 | [`KJr7e`](../screens/cep/grid.webp) |
| `preset-workspace-presetglyphbyid--framed` | 複合 | [`KJr7e`](../screens/cep/grid.webp) |

### Preset/Workspace/Tile

[src/management/preset/workspace/Tile.stories.tsx](../../../src/management/preset/workspace/Tile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-workspace-tile--default` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `preset-workspace-tile--missing` | 複合 | [`BaitV`](../screens/cep/grid.webp) |
| `preset-workspace-tile--long-label` | 複合 | [`NHGHf`](../screens/states/presets.webp) |

### WidgetCore/LayoutLock

[src/function/widget/core/layout-lock/Component.stories.tsx](../../../src/function/widget/core/layout-lock/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetcore-layoutlock--unlocked` | 複合 | [`qMsdG`](../screens/cep/grid.webp) |
| `widgetcore-layoutlock--locked` | 複合 | [`qMsdG`](../screens/cep/grid.webp) |

### Workspace/GridCatalogTileContext

[src/management/workspace/surface/canvas/gridCatalogTileContext.stories.tsx](../../../src/management/workspace/surface/canvas/gridCatalogTileContext.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `workspace-gridcatalogtilecontext--custom-renderer` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `workspace-gridcatalogtilecontext--fallback-renderer` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |

### Workspace/Surface/Grid

[src/management/workspace/surface/canvas/Grid.stories.tsx](../../../src/management/workspace/surface/canvas/Grid.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `workspace-surface-grid--mixed-tiles` | 画面 | [`nQKYP`](../screens/cep/grid.webp) |
| `workspace-surface-grid--selected-tiles` | 画面 | [`TZ2F9`](../screens/cep/grid.webp) |
| `workspace-surface-grid--empty-grid` | 画面 | [`c269pQ`](../screens/cep/grid.webp) |

### Workspace/Surface/GridTile

[src/management/workspace/surface/tiles/GridTile.stories.tsx](../../../src/management/workspace/surface/tiles/GridTile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `workspace-surface-gridtile--preset-tile` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--widget-missing` | 複合 | [`BaitV`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--menu-widget-tile` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--align-widget-tile` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--widget-tile-selected` | 複合 | [`TZ2F9`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--menu-widget-tile-menu-open` | 複合 | [`XbLx0`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--menu-widget-tile-hovered` | 複合 | [`XbLx0`](../screens/cep/grid.webp) |
| `workspace-surface-gridtile--selected` | 複合 | [`TZ2F9`](../screens/cep/grid.webp) |

### Workspace/Surface/TileFrame

[src/management/workspace/surface/tiles/TileFrame.stories.tsx](../../../src/management/workspace/surface/tiles/TileFrame.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `workspace-surface-tileframe--default` | 複合 | [`nQKYP`](../screens/cep/grid.webp) |
| `workspace-surface-tileframe--selected` | 複合 | [`TZ2F9`](../screens/cep/grid.webp) |

### Workspace/WidgetGridIcons

[src/management/workspace/surface/tiles/widgetGridIcons.stories.tsx](../../../src/management/workspace/surface/tiles/widgetGridIcons.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `workspace-widgetgridicons--default` | 複合 | [`Ow8Dj`](../screens/cep/grid.webp) |
| `workspace-widgetgridicons--large` | 複合 | [`zBI4D`](../screens/cep/geometry.webp) |
| `workspace-widgetgridicons--targets` | 複合 | [`Gh1MK`](../screens/cep/geometry.webp) |

## geometry

[情報・位置・アンカー](../screens/cep/geometry.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| align-main | [`Gh1MK`](../screens/cep/geometry.webp) |
| align-narrow | [`hky50`](../screens/cep/geometry.webp) |
| align-hover | [`szAVP`](../screens/cep/geometry.webp) |
| align-time | [`eenQZ`](../screens/cep/geometry.webp) |
| comp-info | [`bRHO5`](../screens/cep/geometry.webp) |
| comp-df | [`J1W6B9`](../screens/cep/geometry.webp) |
| anchor-main | [`XG1k7`](../screens/cep/geometry.webp) |
| anchor-large | [`zBI4D`](../screens/cep/geometry.webp) |
| anchor-gesture | [`IzGq1`](../screens/cep/geometry.webp) |
| anchor-top-left | [`ZiCFi`](../screens/cep/geometry.webp) |
| preset-info-single | [`cwJf0`](../screens/cep/geometry.webp) |
| preset-info-empty | [`eXYZq`](../screens/cep/geometry.webp) |
| preset-info-multiple | [`g0fuU`](../screens/cep/geometry.webp) |
| align-result | [`VDkzf`](../screens/cep/geometry.webp) |

### Info/CompSections

[src/function/widget/utility/info/comp-sections.stories.tsx](../../../src/function/widget/utility/info/comp-sections.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `info-compsections--default` | 複合 | [`bRHO5`](../screens/cep/geometry.webp) |
| `info-compsections--drop-frame` | 複合 | [`J1W6B9`](../screens/cep/geometry.webp) |
| `info-compsections--no-background` | 複合 | [`J1W6B9`](../screens/cep/geometry.webp) |
| `info-compsections--many-selected` | 複合 | [`J1W6B9`](../screens/cep/geometry.webp) |

### Info/PresetInfo

[src/function/widget/utility/info/preset.stories.tsx](../../../src/function/widget/utility/info/preset.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `info-presetinfo--bug-trigger-single` | 複合 | [`cwJf0`](../screens/cep/geometry.webp) |
| `info-presetinfo--healthy-empty` | 複合 | [`eXYZq`](../screens/cep/geometry.webp) |
| `info-presetinfo--multi` | 複合 | [`g0fuU`](../screens/cep/geometry.webp) |

### WidgetCore/Align

[src/function/widget/core/align/Component.stories.tsx](../../../src/function/widget/core/align/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetcore-align--default` | 複合 | [`Gh1MK`](../screens/cep/geometry.webp) |
| `widgetcore-align--compact` | 複合 | [`hky50`](../screens/cep/geometry.webp) |
| `widgetcore-align--hover-target` | 複合 | [`szAVP`](../screens/cep/geometry.webp) |
| `widgetcore-align--select-time-target` | 複合 | [`eenQZ`](../screens/cep/geometry.webp) |

### WidgetCore/AnchorPoint

[src/function/widget/core/anchor-point/Component.stories.tsx](../../../src/function/widget/core/anchor-point/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetcore-anchorpoint--default` | 複合 | [`XG1k7`](../screens/cep/geometry.webp) |
| `widgetcore-anchorpoint--large` | 複合 | [`zBI4D`](../screens/cep/geometry.webp) |
| `widgetcore-anchorpoint--gesture-preview` | 複合 | [`IzGq1`](../screens/cep/geometry.webp) |
| `widgetcore-anchorpoint--drag-to-top-left` | 複合 | [`ZiCFi`](../screens/cep/geometry.webp) |
| `widgetcore-anchorpoint--hover-feedback` | 複合 | [`IzGq1`](../screens/cep/geometry.webp) |

## curves

[カーブとループ](../screens/cep/curves.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| easing-glyphs | [`Uffoo`](../screens/cep/curves.webp) |
| easing-main | [`ahICw`](../screens/cep/curves.webp) |
| easing-narrow | [`c31qu`](../screens/cep/curves.webp) |
| easing-clipboard | [`HJdla`](../screens/cep/curves.webp) |
| easing-mouse | [`A3Wic`](../screens/cep/curves.webp) |
| easing-pan | [`NZxWU`](../screens/cep/curves.webp) |
| loop-main | [`mjtfZ`](../screens/cep/curves.webp) |
| loop-applied | [`QyFwo`](../screens/cep/curves.webp) |
| loop-narrow | [`rhQg2`](../screens/cep/curves.webp) |
| loop-damped | [`W8IiLR`](../screens/cep/curves.webp) |
| loop-biased | [`iINxW`](../screens/cep/curves.webp) |
| loop-one-way | [`oeApt`](../screens/cep/curves.webp) |
| loop-frequency | [`Pi4Wp`](../screens/cep/curves.webp) |
| easing-label-swatches | [`x8pw1`](../screens/cep/curves.webp) |
| easing-clipboard-captured | [`umA2K`](../screens/cep/curves.webp) |
| easing-apply-save | [`uCVNx`](../screens/cep/curves.webp) |

### Preset/Workspace/CanvasEasingIcon

[src/management/preset/workspace/CanvasEasingIcon.stories.tsx](../../../src/management/preset/workspace/CanvasEasingIcon.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-workspace-canvaseasingicon--default` | 複合 | [`Uffoo`](../screens/cep/curves.webp) |
| `preset-workspace-canvaseasingicon--overshoot` | 複合 | [`Uffoo`](../screens/cep/curves.webp) |
| `preset-workspace-canvaseasingicon--ease-in-out` | 複合 | [`Uffoo`](../screens/cep/curves.webp) |
| `preset-workspace-canvaseasingicon--ease-in` | 複合 | [`Uffoo`](../screens/cep/curves.webp) |
| `preset-workspace-canvaseasingicon--linear` | 複合 | [`Uffoo`](../screens/cep/curves.webp) |
| `preset-workspace-canvaseasingicon--multi-segment` | 複合 | [`Uffoo`](../screens/cep/curves.webp) |

### WidgetCore/Easing

[src/function/widget/core/easing/Component.stories.tsx](../../../src/function/widget/core/easing/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetcore-easing--default` | 複合 | [`ahICw`](../screens/cep/curves.webp) |
| `widgetcore-easing--compact` | 複合 | [`c31qu`](../screens/cep/curves.webp) |
| `widgetcore-easing--mouse-only-drag` | 複合 | [`A3Wic`](../screens/cep/curves.webp) |
| `widgetcore-easing--space-pan-drag` | 複合 | [`NZxWU`](../screens/cep/curves.webp) |

### WidgetCore/Loop

[src/function/widget/core/loop/Component.stories.tsx](../../../src/function/widget/core/loop/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetcore-loop--default` | 複合 | [`mjtfZ`](../screens/cep/curves.webp) |
| `widgetcore-loop--damped` | 複合 | [`W8IiLR`](../screens/cep/curves.webp) |
| `widgetcore-loop--biased` | 複合 | [`iINxW`](../screens/cep/curves.webp) |
| `widgetcore-loop--one-way` | 複合 | [`oeApt`](../screens/cep/curves.webp) |
| `widgetcore-loop--high-frequency` | 複合 | [`Pi4Wp`](../screens/cep/curves.webp) |
| `widgetcore-loop--narrow` | 複合 | [`rhQg2`](../screens/cep/curves.webp) |
| `widgetcore-loop--applied` | 複合 | [`QyFwo`](../screens/cep/curves.webp) |

## commands

[メニューとクイック操作](../screens/cep/commands.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| commands-open | [`n0x5mS`](../screens/cep/commands.webp) |
| commands-query | [`M3ZsjP`](../screens/cep/commands.webp) |
| commands-hover | [`ZtHio`](../screens/cep/commands.webp) |
| commands-empty | [`jpd2m`](../screens/cep/commands.webp) |
| commands-closed | [`RyH2P`](../screens/cep/commands.webp) |
| commands-placeholder | [`UjNLC`](../screens/cep/commands.webp) |
| menu-main | [`eoHUv`](../screens/cep/commands.webp) |
| menu-nested | [`LFnva`](../screens/cep/commands.webp) |
| menu-hover | [`yUjGO`](../screens/cep/commands.webp) |
| menu-locked | [`iA7LL`](../screens/cep/commands.webp) |
| menu-multi | [`XHxpv`](../screens/cep/commands.webp) |
| quick-applied | [`OSL3t`](../screens/cep/commands.webp) |

### QuickActions/ActionList

[src/function/widget/utility/quick-actions/Widget.stories.tsx](../../../src/function/widget/utility/quick-actions/Widget.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `quickactions-actionlist--closed` | 複合 | [`RyH2P`](../screens/cep/commands.webp) |
| `quickactions-actionlist--open` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-actionlist--search-field-tracks-widget-width` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-actionlist--empty-results` | 複合 | [`jpd2m`](../screens/cep/commands.webp) |
| `quickactions-actionlist--row-hover-selects` | 複合 | [`ZtHio`](../screens/cep/commands.webp) |
| `quickactions-actionlist--with-query` | 複合 | [`M3ZsjP`](../screens/cep/commands.webp) |

### QuickActions/PaletteDropdown

[src/function/widget/utility/quick-actions/palette/dropdown.stories.tsx](../../../src/function/widget/utility/quick-actions/palette/dropdown.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `quickactions-palettedropdown--default` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-palettedropdown--closed` | 複合 | [`RyH2P`](../screens/cep/commands.webp) |
| `quickactions-palettedropdown--empty` | 複合 | [`jpd2m`](../screens/cep/commands.webp) |

### QuickActions/PaletteSearch

[src/function/widget/utility/quick-actions/palette/search.stories.tsx](../../../src/function/widget/utility/quick-actions/palette/search.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `quickactions-palettesearch--default` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-palettesearch--with-query` | 複合 | [`M3ZsjP`](../screens/cep/commands.webp) |
| `quickactions-palettesearch--custom-placeholder` | 複合 | [`UjNLC`](../screens/cep/commands.webp) |

### QuickActions/RowComponents

[src/function/widget/utility/quick-actions/rows/row-components.stories.tsx](../../../src/function/widget/utility/quick-actions/rows/row-components.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `quickactions-rowcomponents--effect` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-rowcomponents--root-file` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-rowcomponents--preset` | 複合 | [`n0x5mS`](../screens/cep/commands.webp) |
| `quickactions-rowcomponents--selected` | 複合 | [`M3ZsjP`](../screens/cep/commands.webp) |

### WidgetCore/Menu

[src/function/widget/core/menu/Component.stories.tsx](../../../src/function/widget/core/menu/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetcore-menu--default` | 複合 | [`eoHUv`](../screens/cep/commands.webp) |
| `widgetcore-menu--layout-locked` | 複合 | [`iA7LL`](../screens/cep/commands.webp) |
| `widgetcore-menu--multi-selection` | 複合 | [`XHxpv`](../screens/cep/commands.webp) |
| `widgetcore-menu--top-level` | 複合 | [`eoHUv`](../screens/cep/commands.webp) |
| `widgetcore-menu--nested` | 複合 | [`LFnva`](../screens/cep/commands.webp) |
| `widgetcore-menu--hovered-item` | 複合 | [`yUjGO`](../screens/cep/commands.webp) |

## directory

[ファイルとフォルダー](../screens/cep/directory.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| directory-main | [`PH0Y6`](../screens/cep/directory.webp) |
| directory-presets | [`aA8ve`](../screens/cep/directory.webp) |
| directory-filters | [`FC2jd`](../screens/cep/directory.webp) |
| directory-groups | [`kfRan`](../screens/cep/directory.webp) |
| directory-icons | [`OT6my`](../screens/cep/directory.webp) |
| directory-active | [`S0iig`](../screens/cep/directory.webp) |

### DirectoryBrowser/CollapsibleGroupHeader

[src/function/widget/utility/directory-browser/entries/CollapsibleGroupHeader.stories.tsx](../../../src/function/widget/utility/directory-browser/entries/CollapsibleGroupHeader.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `directorybrowser-collapsiblegroupheader--default` | 複合 | [`kfRan`](../screens/cep/directory.webp) |
| `directorybrowser-collapsiblegroupheader--closed` | 複合 | [`kfRan`](../screens/cep/directory.webp) |
| `directorybrowser-collapsiblegroupheader--many-items` | 複合 | [`kfRan`](../screens/cep/directory.webp) |
| `directorybrowser-collapsiblegroupheader--zero-count` | 複合 | [`kfRan`](../screens/cep/directory.webp) |
| `directorybrowser-collapsiblegroupheader--with-toggle-handler` | 複合 | [`kfRan`](../screens/cep/directory.webp) |
| `directorybrowser-collapsiblegroupheader--toggle-on-click` | 複合 | [`kfRan`](../screens/cep/directory.webp) |

### DirectoryBrowser/FilterPanel

[src/function/widget/utility/directory-browser/sidebar/FilterPanel.stories.tsx](../../../src/function/widget/utility/directory-browser/sidebar/FilterPanel.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `directorybrowser-filterpanel--default` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |
| `directorybrowser-filterpanel--preset-catalog` | 複合 | [`aA8ve`](../screens/cep/directory.webp) |
| `directorybrowser-filterpanel--chip-toggle-on-click` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |
| `directorybrowser-filterpanel--recursive-toggle` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |

### DirectoryBrowser/Toolbar

[src/function/widget/utility/directory-browser/sidebar/Toolbar.stories.tsx](../../../src/function/widget/utility/directory-browser/sidebar/Toolbar.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `directorybrowser-toolbar--default` | 複合 | [`PH0Y6`](../screens/cep/directory.webp) |
| `directorybrowser-toolbar--filters-expanded` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |
| `directorybrowser-toolbar--toggle-filters-on-click` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |
| `directorybrowser-toolbar--go-up-disabled` | 複合 | [`PH0Y6`](../screens/cep/directory.webp) |

### Storage/FileEntry/FileEntryList

[src/management/storage/entries/FileEntryList.stories.tsx](../../../src/management/storage/entries/FileEntryList.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `storage-fileentry-fileentrylist--list-view` | 複合 | [`PH0Y6`](../screens/cep/directory.webp) |
| `storage-fileentry-fileentrylist--icons-view` | 複合 | [`OT6my`](../screens/cep/directory.webp) |
| `storage-fileentry-fileentrylist--active-only` | 複合 | [`S0iig`](../screens/cep/directory.webp) |
| `storage-fileentry-fileentrylist--selected-only` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |
| `storage-fileentry-fileentrylist--active-and-selected` | 複合 | [`aA8ve`](../screens/cep/directory.webp) |
| `storage-fileentry-fileentrylist--long-file-names` | 複合 | [`PH0Y6`](../screens/cep/directory.webp) |

### WidgetUtility/DirectoryBrowser

[src/function/widget/utility/directory-browser/Component.stories.tsx](../../../src/function/widget/utility/directory-browser/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetutility-directorybrowser--default` | 複合 | [`PH0Y6`](../screens/cep/directory.webp) |
| `widgetutility-directorybrowser--with-presets` | 複合 | [`aA8ve`](../screens/cep/directory.webp) |
| `widgetutility-directorybrowser--filters-expanded` | 複合 | [`FC2jd`](../screens/cep/directory.webp) |

## fonts

[フォントの確認と適用](../screens/cep/fonts.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| fonts-main | [`gpEYr`](../screens/cep/fonts.webp) |
| fonts-narrow | [`gmnIm`](../screens/cep/fonts.webp) |
| font-errors | [`nkcHp`](../screens/cep/fonts.webp) |
| font-status | [`xWmBr`](../screens/cep/fonts.webp) |
| fonts-variants | [`o45lW`](../screens/cep/fonts.webp) |
| fonts-load-local | [`rhySG`](../screens/cep/fonts.webp) |

### FontViewer/Banners

[src/function/widget/utility/font-viewer/rows/Banners.stories.tsx](../../../src/function/widget/utility/font-viewer/rows/Banners.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `fontviewer-banners--default` | 複合 | [`nkcHp`](../screens/cep/fonts.webp) |
| `fontviewer-banners--all-banners` | 複合 | [`nkcHp`](../screens/cep/fonts.webp) |

### FontViewer/SampleRow

[src/function/widget/utility/font-viewer/rows/SampleRow.stories.tsx](../../../src/function/widget/utility/font-viewer/rows/SampleRow.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `fontviewer-samplerow--default` | 複合 | [`gpEYr`](../screens/cep/fonts.webp) |
| `fontviewer-samplerow--cjk` | 複合 | [`gpEYr`](../screens/cep/fonts.webp) |
| `fontviewer-samplerow--custom` | 複合 | [`gpEYr`](../screens/cep/fonts.webp) |

### FontViewer/StatusLine

[src/function/widget/utility/font-viewer/rows/StatusLine.stories.tsx](../../../src/function/widget/utility/font-viewer/rows/StatusLine.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `fontviewer-statusline--default` | 複合 | [`gpEYr`](../screens/cep/fonts.webp) |
| `fontviewer-statusline--loading` | 複合 | [`xWmBr`](../screens/cep/fonts.webp) |
| `fontviewer-statusline--empty` | 複合 | [`xWmBr`](../screens/cep/fonts.webp) |
| `fontviewer-statusline--local-api` | 複合 | [`xWmBr`](../screens/cep/fonts.webp) |

### WidgetUtility/FontViewer

[src/function/widget/utility/font-viewer/Component.stories.tsx](../../../src/function/widget/utility/font-viewer/Component.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `widgetutility-fontviewer--default` | 複合 | [`gpEYr`](../screens/cep/fonts.webp) |
| `widgetutility-fontviewer--compact` | 複合 | [`gmnIm`](../screens/cep/fonts.webp) |

## shell

[ダイアログと診断](../screens/cep/shell.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| shell-debug | [`fNzXL`](../screens/cep/shell.webp) |
| shell-debug-filter | [`NXF48`](../screens/cep/shell.webp) |
| shell-debug-empty | [`C8awX`](../screens/cep/shell.webp) |
| shell-scroll | [`URIkH`](../screens/cep/shell.webp) |
| shell-min | [`Qei6C`](../screens/cep/shell.webp) |
| shell-recovery | [`kEBLK`](../screens/cep/shell.webp) |
| shell-status | [`IXC4D`](../screens/cep/shell.webp) |

### Debug/Console/DebugDialogRoot

[src/management/debug/console/ui/overlays/dialog-root.stories.tsx](../../../src/management/debug/console/ui/overlays/dialog-root.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `debug-console-debugdialogroot--default` | 画面 | [`fNzXL`](../screens/cep/shell.webp) |
| `debug-console-debugdialogroot--cep-mode` | 画面 | [`fNzXL`](../screens/cep/shell.webp) |

### Debug/Console/Panel

[src/management/debug/console/ui/Panel.stories.tsx](../../../src/management/debug/console/ui/Panel.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `debug-console-panel--default` | 複合 | [`fNzXL`](../screens/cep/shell.webp) |
| `debug-console-panel--errors-only` | 複合 | [`NXF48`](../screens/cep/shell.webp) |
| `debug-console-panel--empty` | 複合 | [`C8awX`](../screens/cep/shell.webp) |
| `debug-console-panel--autoscroll-off` | 複合 | [`NXF48`](../screens/cep/shell.webp) |

### Dialog/Shell/Content

[src/management/dialog/shell/Content.stories.tsx](../../../src/management/dialog/shell/Content.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `dialog-shell-content--default` | 複合 | [`URIkH`](../screens/cep/shell.webp) |
| `dialog-shell-content--minimal` | 複合 | [`Qei6C`](../screens/cep/shell.webp) |
| `dialog-shell-content--scrollable` | 複合 | [`URIkH`](../screens/cep/shell.webp) |

### Dialog/Shell/Footer

[src/management/dialog/shell/statusbar/Footer.stories.tsx](../../../src/management/dialog/shell/statusbar/Footer.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `dialog-shell-footer--single-action` | 複合 | [`IXC4D`](../screens/cep/shell.webp) |
| `dialog-shell-footer--cancel-and-primary` | 複合 | [`kEBLK`](../screens/cep/shell.webp) |
| `dialog-shell-footer--secondary-cancel-primary` | 複合 | [`URIkH`](../screens/cep/shell.webp) |

### Dialog/Shell/Header

[src/management/dialog/shell/titlebar/Header.stories.tsx](../../../src/management/dialog/shell/titlebar/Header.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `dialog-shell-header--default` | 複合 | [`URIkH`](../screens/cep/shell.webp) |
| `dialog-shell-header--with-meta` | 複合 | [`URIkH`](../screens/cep/shell.webp) |
| `dialog-shell-header--long-title` | 複合 | [`kEBLK`](../screens/cep/shell.webp) |
| `dialog-shell-header--no-meta` | 複合 | [`Qei6C`](../screens/cep/shell.webp) |

### Dialog/Shell/Layout

[src/management/dialog/shell/Layout.stories.tsx](../../../src/management/dialog/shell/Layout.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `dialog-shell-layout--default` | 複合 | [`Qei6C`](../screens/cep/shell.webp) |
| `dialog-shell-layout--with-footer` | 複合 | [`URIkH`](../screens/cep/shell.webp) |
| `dialog-shell-layout--with-meta` | 複合 | [`URIkH`](../screens/cep/shell.webp) |
| `dialog-shell-layout--with-modifier` | 複合 | [`kEBLK`](../screens/cep/shell.webp) |
| `dialog-shell-layout--computed-style-shell` | 複合 | [`Qei6C`](../screens/cep/shell.webp) |
| `dialog-shell-layout--computed-style-shell-with-footer` | 複合 | [`URIkH`](../screens/cep/shell.webp) |

## online

[取得と通知](../screens/cep/online.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| online-query | [`k8OWsI`](../screens/cep/online.webp) |
| online-hidden | [`Jsuzn`](../screens/cep/online.webp) |
| online-zoom | [`wnXo8`](../screens/cep/online.webp) |
| online-no-catalog | [`U0LdS`](../screens/cep/online.webp) |
| online-no-matches | [`fcXTa`](../screens/cep/online.webp) |
| online-loading | [`e2GICf`](../screens/cep/online.webp) |
| online-progress | [`bOH8E`](../screens/cep/online.webp) |
| notifications-items | [`aR5PS`](../screens/cep/online.webp) |
| notifications-empty | [`ZOTS0`](../screens/cep/online.webp) |
| notifications-wait | [`y5TAnB`](../screens/cep/online.webp) |
| notifications-long | [`hDHFs`](../screens/cep/online.webp) |
| notifications-fixture | [`N40cz`](../screens/cep/online.webp) |
| notification-stack | [`P6PCq`](../screens/cep/online.webp) |
| notification-mark-read | [`bJdDu`](../screens/cep/online.webp) |
| notification-mark-unread | [`e889u`](../screens/cep/online.webp) |
| package-offline-revoked | [`BxZlU`](../screens/cep/online.webp) |
| catalog-timeout | [`i0YfT`](../screens/cep/online.webp) |

### Catalog/Dialog

[src/management/online/catalog/components/Dialog.stories.tsx](../../../src/management/online/catalog/components/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `catalog-dialog--side-panel-hidden` | 画面 | [`Jsuzn`](../screens/cep/online.webp) |
| `catalog-dialog--with-query` | 画面 | [`k8OWsI`](../screens/cep/online.webp) |
| `catalog-dialog--no-catalog` | 画面 | [`U0LdS`](../screens/cep/online.webp) |
| `catalog-dialog--no-matches` | 画面 | [`fcXTa`](../screens/cep/online.webp) |
| `catalog-dialog--gallery-zoomed-out` | 画面 | [`wnXo8`](../screens/cep/online.webp) |

### Catalog/DownloadProgressIconButton

[src/management/online/catalog/components/DownloadProgressIconButton.stories.tsx](../../../src/management/online/catalog/components/DownloadProgressIconButton.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `catalog-downloadprogressiconbutton--default` | 複合 | [`bOH8E`](../screens/cep/online.webp) |
| `catalog-downloadprogressiconbutton--fetching` | 複合 | [`bOH8E`](../screens/cep/online.webp) |
| `catalog-downloadprogressiconbutton--downloading` | 複合 | [`bOH8E`](../screens/cep/online.webp) |
| `catalog-downloadprogressiconbutton--writing` | 複合 | [`bOH8E`](../screens/cep/online.webp) |
| `catalog-downloadprogressiconbutton--complete` | 複合 | [`bOH8E`](../screens/cep/online.webp) |
| `catalog-downloadprogressiconbutton--in-error` | 複合 | [`bOH8E`](../screens/cep/online.webp) |
| `catalog-downloadprogressiconbutton--already-downloaded` | 複合 | [`bOH8E`](../screens/cep/online.webp) |

### Catalog/PresetLibraryEmptyState

[src/management/online/catalog/components/PresetLibraryEmptyState.stories.tsx](../../../src/management/online/catalog/components/PresetLibraryEmptyState.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `catalog-presetlibraryemptystate--default` | 複合 | [`U0LdS`](../screens/cep/online.webp) |
| `catalog-presetlibraryemptystate--loading` | 複合 | [`e2GICf`](../screens/cep/online.webp) |
| `catalog-presetlibraryemptystate--no-matches` | 複合 | [`fcXTa`](../screens/cep/online.webp) |
| `catalog-presetlibraryemptystate--with-results` | 複合 | [`k8OWsI`](../screens/cep/online.webp) |

### Notification/Center

[src/management/online/notification/Center.stories.tsx](../../../src/management/online/notification/Center.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `notification-center--default` | 画面 | [`ZOTS0`](../screens/cep/online.webp) |
| `notification-center--loading` | 画面 | [`y5TAnB`](../screens/cep/online.webp) |
| `notification-center--with-items` | 画面 | [`aR5PS`](../screens/cep/online.webp) |
| `notification-center--long-list` | 画面 | [`hDHFs`](../screens/cep/online.webp) |
| `notification-center--fixture-mode` | 画面 | [`N40cz`](../screens/cep/online.webp) |

### Notification/Container

[src/management/online/notification/Container.stories.tsx](../../../src/management/online/notification/Container.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `notification-container--default` | 複合 | [`P6PCq`](../screens/cep/online.webp) |
| `notification-container--with-items` | 複合 | [`P6PCq`](../screens/cep/online.webp) |
| `notification-container--long-list` | 複合 | [`P6PCq`](../screens/cep/online.webp) |
| `notification-container--non-dismissible` | 複合 | [`P6PCq`](../screens/cep/online.webp) |

## 検査専用の出力

### Onboarding/CompletionInput

[src/function/onboarding/data/completion-input.stories.tsx](../../../src/function/onboarding/data/completion-input.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `onboarding-completioninput--default` | 検査 | 候補パス生成のデータ検査用出力。利用者の選択は初回登録画面に統合。 |
| `onboarding-completioninput--folder-selection` | 検査 | 候補パス生成のデータ検査用出力。利用者の選択は初回登録画面に統合。 |
| `onboarding-completioninput--all-files-with-scan` | 検査 | 候補パス生成のデータ検査用出力。利用者の選択は初回登録画面に統合。 |
| `onboarding-completioninput--empty` | 検査 | 候補パス生成のデータ検査用出力。利用者の選択は初回登録画面に統合。 |

### Quality/LayoutContract

[src/storybook/quality/contract.stories.tsx](../../../src/storybook/quality/contract.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `quality-layoutcontract--healthy-card` | 検査 | レイアウト検査の正負対照。故意の重なり・欠け等は製品の状態ではない。 |
| `quality-layoutcontract--clipped-overflow` | 検査 | レイアウト検査の正負対照。故意の重なり・欠け等は製品の状態ではない。 |
| `quality-layoutcontract--scrolled-body-inside-clipped-shell` | 検査 | レイアウト検査の正負対照。故意の重なり・欠け等は製品の状態ではない。 |
| `quality-layoutcontract--viewport-escape` | 検査 | レイアウト検査の正負対照。故意の重なり・欠け等は製品の状態ではない。 |
| `quality-layoutcontract--overlapping-controls` | 検査 | レイアウト検査の正負対照。故意の重なり・欠け等は製品の状態ではない。 |
| `quality-layoutcontract--interactive-states` | 検査 | レイアウト検査の正負対照。故意の重なり・欠け等は製品の状態ではない。 |

### Sanity/DecoratorChain

[src/storybook/Sanity.stories.tsx](../../../src/storybook/Sanity.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `sanity-decoratorchain--default` | 検査 | Storybook の Provider 接続検査。製品に操作面を持たない。 |
