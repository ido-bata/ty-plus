# 制作と設定のダイアログ

[台帳](README.md) ｜ [製品ソース](sources.md) ｜ [作成・編集・解除](#author) / [登録済み素材の検索](#browser) / [ファイルの登録](#picker) / [グループと条件](#groups) / [アイコン・説明・コード](#editor) / [設定の変更と復帰](#preferences) / [値とレイアウトの調整](#tokens) / [背景の合成](#background)

Story の定義と対応する設計状態です。同じ ID の行は、一つの画面内で状態を比較できるか、同じ操作に統合したものです。各図は実装の撮影画像ではありません。

## author

[作成・編集・解除](../screens/dialogs/author.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| author-animation | [`NPaDg`](../screens/dialogs/author.webp) |
| author-script | [`k9ClM6`](../screens/dialogs/author.webp) |
| author-expression | [`LWI5R`](../screens/dialogs/author.webp) |
| author-create | [`dt6ST`](../screens/dialogs/author.webp) |
| author-easing | [`ro1Zo`](../screens/dialogs/author.webp) |
| author-footage | [`j9emS`](../screens/dialogs/author.webp) |
| author-composition | [`pgWcG`](../screens/dialogs/author.webp) |
| author-edit | [`i6EYxj`](../screens/dialogs/author.webp) |
| author-group | [`uBF4I`](../screens/dialogs/author.webp) |
| author-missing | [`wXTaW`](../screens/dialogs/author.webp) |
| author-import | [`Rpzsn`](../screens/dialogs/author.webp) |
| author-import-ready | [`ROfSs`](../screens/dialogs/author.webp) |
| author-delete | [`PRwzg`](../screens/dialogs/author.webp) |
| author-footage-applied | [`hN7l5`](../screens/dialogs/author.webp) |
| author-plugin-applied | [`S75ZB5`](../screens/dialogs/author.webp) |
| author-duplicated | [`k9jec`](../screens/dialogs/author.webp) |

### Preset/Dialog/Animation

[src/function/preset/animation/Dialog.stories.tsx](../../../src/function/preset/animation/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-animation--default` | 画面 | [`NPaDg`](../screens/dialogs/author.webp) |

### Preset/Dialog/Code

[src/function/preset/code/Dialog.stories.tsx](../../../src/function/preset/code/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-code--default` | 画面 | [`k9ClM6`](../screens/dialogs/author.webp) |
| `preset-dialog-code--expression-type` | 画面 | [`LWI5R`](../screens/dialogs/author.webp) |

### Preset/Dialog/Create

[src/management/preset/authoring/Dialog.stories.tsx](../../../src/management/preset/authoring/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-create--default` | 画面 | [`dt6ST`](../screens/dialogs/author.webp) |
| `preset-dialog-create--easing-template` | 画面 | [`ro1Zo`](../screens/dialogs/author.webp) |

### Preset/Dialog/Edit

[src/management/preset/edit/Dialog.stories.tsx](../../../src/management/preset/edit/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-edit--default` | 画面 | [`i6EYxj`](../screens/dialogs/author.webp) |
| `preset-dialog-edit--group-preset` | 画面 | [`uBF4I`](../screens/dialogs/author.webp) |
| `preset-dialog-edit--not-found` | 画面 | [`wXTaW`](../screens/dialogs/author.webp) |

### Preset/Dialog/Footage

[src/function/preset/footage/Dialog.stories.tsx](../../../src/function/preset/footage/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-footage--default` | 画面 | [`j9emS`](../screens/dialogs/author.webp) |

### Preset/Dialog/Import

[src/management/preset/import/Dialog.stories.tsx](../../../src/management/preset/import/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-import--default` | 画面 | [`Rpzsn`](../screens/dialogs/author.webp) |
| `preset-dialog-import--path-entered` | 画面 | [`ROfSs`](../screens/dialogs/author.webp) |

### Preset/Dialog/LayerComp

[src/function/preset/layer-comp/Dialog.stories.tsx](../../../src/function/preset/layer-comp/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-layercomp--default` | 画面 | [`pgWcG`](../screens/dialogs/author.webp) |

## browser

[登録済み素材の検索](../screens/dialogs/browser.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| browser-main | [`j4eg6M`](../screens/dialogs/browser.webp) |
| browser-tree | [`w2JDv`](../screens/dialogs/browser.webp) |
| browser-icons | [`t5VST`](../screens/dialogs/browser.webp) |
| browser-group | [`P3mAV`](../screens/dialogs/browser.webp) |
| browser-search | [`fr0Ra`](../screens/dialogs/browser.webp) |
| browser-no-matches | [`Yd30t`](../screens/dialogs/browser.webp) |
| browser-empty | [`wowD6`](../screens/dialogs/browser.webp) |
| browser-error | [`pN63p`](../screens/dialogs/browser.webp) |
| browser-stream | [`RjF7R`](../screens/dialogs/browser.webp) |
| browser-rows | [`moDeV`](../screens/dialogs/browser.webp) |

### Preset/CatalogBrowser/PresetsDialogHeader

[src/management/preset/catalog-browser/PresetsDialogHeader.stories.tsx](../../../src/management/preset/catalog-browser/PresetsDialogHeader.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogbrowser-presetsdialogheader--default` | 複合 | [`j4eg6M`](../screens/dialogs/browser.webp) |
| `preset-catalogbrowser-presetsdialogheader--loading` | 複合 | [`RjF7R`](../screens/dialogs/browser.webp) |
| `preset-catalogbrowser-presetsdialogheader--streaming` | 複合 | [`RjF7R`](../screens/dialogs/browser.webp) |
| `preset-catalogbrowser-presetsdialogheader--filtered` | 複合 | [`RjF7R`](../screens/dialogs/browser.webp) |
| `preset-catalogbrowser-presetsdialogheader--error-state` | 複合 | [`RjF7R`](../screens/dialogs/browser.webp) |

### Preset/CatalogBrowser/Shell

[src/management/preset/catalog-browser/shell.stories.tsx](../../../src/management/preset/catalog-browser/shell.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogbrowser-shell--preset-list` | 複合 | [`j4eg6M`](../screens/dialogs/browser.webp) |
| `preset-catalogbrowser-shell--directory-browser` | 複合 | [`w2JDv`](../screens/dialogs/browser.webp) |

### Preset/Components/PresetListRow

[src/management/preset/components/PresetListRow.stories.tsx](../../../src/management/preset/components/PresetListRow.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-components-presetlistrow--default` | 複合 | [`moDeV`](../screens/dialogs/browser.webp) |
| `preset-components-presetlistrow--script-preset` | 複合 | [`moDeV`](../screens/dialogs/browser.webp) |
| `preset-components-presetlistrow--plugin-preset` | 複合 | [`moDeV`](../screens/dialogs/browser.webp) |
| `preset-components-presetlistrow--long-title` | 複合 | [`moDeV`](../screens/dialogs/browser.webp) |
| `preset-components-presetlistrow--aligned-titles` | 複合 | [`moDeV`](../screens/dialogs/browser.webp) |

### Preset/Dialog/PresetsList

[src/management/preset/catalog-browser/ListDialog.stories.tsx](../../../src/management/preset/catalog-browser/ListDialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-presetslist--default` | 画面 | [`j4eg6M`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--empty-catalog` | 画面 | [`wowD6`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--load-error` | 画面 | [`pN63p`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--icons-view` | 画面 | [`t5VST`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--list-group-expand` | 画面 | [`j4eg6M`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--search-filter` | 画面 | [`fr0Ra`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--no-search-matches` | 画面 | [`Yd30t`](../screens/dialogs/browser.webp) |
| `preset-dialog-presetslist--icon-group-drilldown` | 画面 | [`P3mAV`](../screens/dialogs/browser.webp) |

## picker

[ファイルの登録](../screens/dialogs/picker.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| pick-main | [`D25BX4`](../screens/dialogs/picker.webp) |
| pick-scripts | [`e7D35J`](../screens/dialogs/picker.webp) |
| pick-no-root | [`j2mDZo`](../screens/dialogs/picker.webp) |
| pick-plugins | [`vR9vI`](../screens/dialogs/picker.webp) |
| pick-other | [`jBnIH`](../screens/dialogs/picker.webp) |
| pick-fields | [`HU4ym`](../screens/dialogs/picker.webp) |
| pick-footer | [`SBjSA`](../screens/dialogs/picker.webp) |

### Preset/CatalogAdd/FolderTabs

[src/management/preset/catalog-add/archive-browser/FolderTabs.stories.tsx](../../../src/management/preset/catalog-add/archive-browser/FolderTabs.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-foldertabs--default` | 複合 | [`D25BX4`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-foldertabs--scripts` | 複合 | [`e7D35J`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-foldertabs--plugins` | 複合 | [`vR9vI`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-foldertabs--other` | 複合 | [`jBnIH`](../screens/dialogs/picker.webp) |

### Preset/CatalogAdd/Picker/FieldRow

[src/management/preset/catalog-add/path-dialog/FieldRow.stories.tsx](../../../src/management/preset/catalog-add/path-dialog/FieldRow.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-picker-fieldrow--default` | 複合 | [`HU4ym`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-picker-fieldrow--with-value` | 複合 | [`D25BX4`](../screens/dialogs/picker.webp) |

### Preset/CatalogAdd/Picker/FooterActions

[src/management/preset/catalog-add/path-dialog/FooterActions.stories.tsx](../../../src/management/preset/catalog-add/path-dialog/FooterActions.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-picker-footeractions--default` | 複合 | [`D25BX4`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-picker-footeractions--disabled` | 複合 | [`SBjSA`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-picker-footeractions--busy` | 複合 | [`SBjSA`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-picker-footeractions--busy-width-stable` | 複合 | [`SBjSA`](../screens/dialogs/picker.webp) |

### Preset/CatalogAdd/Picker/IconSection

[src/management/preset/catalog-add/path-dialog/IconSection.stories.tsx](../../../src/management/preset/catalog-add/path-dialog/IconSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-picker-iconsection--default` | 複合 | [`D25BX4`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-picker-iconsection--emoji` | 複合 | [`e7D35J`](../screens/dialogs/picker.webp) |

### Preset/CatalogAdd/Picker/NameField

[src/management/preset/catalog-add/path-dialog/NameField.stories.tsx](../../../src/management/preset/catalog-add/path-dialog/NameField.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-picker-namefield--default` | 複合 | [`D25BX4`](../screens/dialogs/picker.webp) |
| `preset-catalogadd-picker-namefield--empty` | 複合 | [`HU4ym`](../screens/dialogs/picker.webp) |

### Preset/Dialog/AddPath

[src/management/preset/catalog-add/path-dialog/Picker.stories.tsx](../../../src/management/preset/catalog-add/path-dialog/Picker.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-addpath--default` | 画面 | [`D25BX4`](../screens/dialogs/picker.webp) |
| `preset-dialog-addpath--no-roots-configured` | 画面 | [`j2mDZo`](../screens/dialogs/picker.webp) |

## groups

[グループと条件](../screens/dialogs/groups.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| groups-main | [`HuSOF`](../screens/dialogs/groups.webp) |
| groups-scan | [`aJp3p`](../screens/dialogs/groups.webp) |
| groups-busy | [`UVHCR`](../screens/dialogs/groups.webp) |
| group-rule-types | [`DxD6S`](../screens/dialogs/groups.webp) |
| group-tile-counts | [`n8fOS`](../screens/dialogs/groups.webp) |
| groups-locked | [`H81COl`](../screens/dialogs/groups.webp) |

### Preset/Dialog/AddFolder

[src/management/preset/group/panel/Dialog.stories.tsx](../../../src/management/preset/group/panel/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-addfolder--default` | 画面 | [`HuSOF`](../screens/dialogs/groups.webp) |
| `preset-dialog-addfolder--detect-candidates` | 画面 | [`aJp3p`](../screens/dialogs/groups.webp) |

### Preset/Group/BaseIconCard

[src/management/preset/group/cards/BaseIconCard.stories.tsx](../../../src/management/preset/group/cards/BaseIconCard.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-baseiconcard--default` | 複合 | [`HuSOF`](../screens/dialogs/groups.webp) |
| `preset-group-baseiconcard--emoji` | 複合 | [`aJp3p`](../screens/dialogs/groups.webp) |

### Preset/Group/ConditionRuleCard

[src/management/preset/group/cards/ConditionRuleCard.stories.tsx](../../../src/management/preset/group/cards/ConditionRuleCard.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-conditionrulecard--default` | 複合 | [`DxD6S`](../screens/dialogs/groups.webp) |
| `preset-group-conditionrulecard--path-filter` | 複合 | [`DxD6S`](../screens/dialogs/groups.webp) |
| `preset-group-conditionrulecard--preset-filter` | 複合 | [`DxD6S`](../screens/dialogs/groups.webp) |
| `preset-group-conditionrulecard--preset-type-filter` | 複合 | [`DxD6S`](../screens/dialogs/groups.webp) |

### Preset/Group/ConditionRulesSection

[src/management/preset/group/sections/ConditionRulesSection.stories.tsx](../../../src/management/preset/group/sections/ConditionRulesSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-conditionrulessection--default` | 複合 | [`HuSOF`](../screens/dialogs/groups.webp) |
| `preset-group-conditionrulessection--busy` | 複合 | [`UVHCR`](../screens/dialogs/groups.webp) |

### Preset/Group/ContainerCatalogTile

[src/management/preset/group/cards/ContainerCatalogTile.stories.tsx](../../../src/management/preset/group/cards/ContainerCatalogTile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-containercatalogtile--default` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |
| `preset-group-containercatalogtile--many` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |
| `preset-group-containercatalogtile--overflow` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |
| `preset-group-containercatalogtile--empty` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |

### Preset/Group/FolderScanDepthSelector

[src/management/preset/group/sections/FolderScanDepthSelector.stories.tsx](../../../src/management/preset/group/sections/FolderScanDepthSelector.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-folderscandepthselector--direct` | 複合 | [`HuSOF`](../screens/dialogs/groups.webp) |
| `preset-group-folderscandepthselector--recursive` | 複合 | [`aJp3p`](../screens/dialogs/groups.webp) |

### Preset/Group/MembersSection

[src/management/preset/group/sections/MembersSection.stories.tsx](../../../src/management/preset/group/sections/MembersSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-memberssection--default` | 複合 | [`HuSOF`](../screens/dialogs/groups.webp) |
| `preset-group-memberssection--busy` | 複合 | [`UVHCR`](../screens/dialogs/groups.webp) |

### Preset/Group/NameField

[src/management/preset/group/sections/NameField.stories.tsx](../../../src/management/preset/group/sections/NameField.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-namefield--default` | 複合 | [`HuSOF`](../screens/dialogs/groups.webp) |
| `preset-group-namefield--busy` | 複合 | [`UVHCR`](../screens/dialogs/groups.webp) |

### Preset/Group/WorkspaceCatalogTileBody

[src/management/preset/group/cards/WorkspaceCatalogTileBody.stories.tsx](../../../src/management/preset/group/cards/WorkspaceCatalogTileBody.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-group-workspacecatalogtilebody--preset-tile` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |
| `preset-group-workspacecatalogtilebody--group-tile` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |
| `preset-group-workspacecatalogtilebody--unknown-tile` | 複合 | [`n8fOS`](../screens/dialogs/groups.webp) |

## editor

[アイコン・説明・コード](../screens/dialogs/editor.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| editor-main | [`JgPdN`](../screens/dialogs/editor.webp) |
| editor-interacted | [`p66N8c`](../screens/dialogs/editor.webp) |
| editor-markdown | [`gYDMj`](../screens/dialogs/editor.webp) |
| editor-saving | [`KAEMH`](../screens/dialogs/editor.webp) |
| editor-host-loading | [`gBK60`](../screens/dialogs/editor.webp) |
| editor-host-ready | [`V6p4m`](../screens/dialogs/editor.webp) |
| editor-icon-modes | [`GIa1S`](../screens/dialogs/editor.webp) |
| editor-script-source | [`xy18s`](../screens/dialogs/editor.webp) |
| editor-markdown-context | [`e6Sslx`](../screens/dialogs/editor.webp) |

### Preset/Dialog/Tool

[src/management/preset/tool-shell/dialog/frame/Tool.stories.tsx](../../../src/management/preset/tool-shell/dialog/frame/Tool.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-tool--default` | 画面 | [`JgPdN`](../screens/dialogs/editor.webp) |
| `preset-dialog-tool--field-interaction` | 画面 | [`p66N8c`](../screens/dialogs/editor.webp) |

### Preset/Dialog/ToolHost

[src/management/preset/modeless/ToolHost.stories.tsx](../../../src/management/preset/modeless/ToolHost.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-dialog-toolhost--booting` | 画面 | [`gBK60`](../screens/dialogs/editor.webp) |
| `preset-dialog-toolhost--resolved-to-path-dialog` | 画面 | [`V6p4m`](../screens/dialogs/editor.webp) |

### Preset/Markdown/EditorLines

[src/management/preset/markdown/compose/EditorLines.stories.tsx](../../../src/management/preset/markdown/compose/EditorLines.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-markdown-editorlines--default` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |
| `preset-markdown-editorlines--empty` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |
| `preset-markdown-editorlines--long-body` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |

### Preset/Markdown/LiveEditor

[src/management/preset/markdown/compose/LiveEditor.stories.tsx](../../../src/management/preset/markdown/compose/LiveEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-markdown-liveeditor--default` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |
| `preset-markdown-liveeditor--empty` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |

### Preset/Markdown/PlaceholderOverlay

[src/management/preset/markdown/compose/PlaceholderOverlay.stories.tsx](../../../src/management/preset/markdown/compose/PlaceholderOverlay.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-markdown-placeholderoverlay--default` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |
| `preset-markdown-placeholderoverlay--empty` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |
| `preset-markdown-placeholderoverlay--long-hint` | 複合 | [`gYDMj`](../screens/dialogs/editor.webp) |

### Preset/ToolShell/Dialog/DetailsSection

[src/management/preset/tool-shell/dialog/sections/DetailsSection.stories.tsx](../../../src/management/preset/tool-shell/dialog/sections/DetailsSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-toolshell-dialog-detailssection--default` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-detailssection--with-description` | 複合 | [`p66N8c`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-detailssection--with-image` | 複合 | [`p66N8c`](../screens/dialogs/editor.webp) |

### Preset/ToolShell/Dialog/Fields

[src/management/preset/tool-shell/dialog/sections/Fields.stories.tsx](../../../src/management/preset/tool-shell/dialog/sections/Fields.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-toolshell-dialog-fields--default` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-fields--busy` | 複合 | [`KAEMH`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-fields--labels-consistent` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-fields--field-rhythm` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |

### Preset/ToolShell/Dialog/Footer

[src/management/preset/tool-shell/dialog/frame/Footer.stories.tsx](../../../src/management/preset/tool-shell/dialog/frame/Footer.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-toolshell-dialog-footer--default` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-footer--saving` | 複合 | [`KAEMH`](../screens/dialogs/editor.webp) |

### Preset/ToolShell/Dialog/Form

[src/management/preset/tool-shell/dialog/frame/Form.stories.tsx](../../../src/management/preset/tool-shell/dialog/frame/Form.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-toolshell-dialog-form--default` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |

### Preset/ToolShell/Dialog/IconSection

[src/management/preset/tool-shell/dialog/sections/IconSection.stories.tsx](../../../src/management/preset/tool-shell/dialog/sections/IconSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-toolshell-dialog-iconsection--default` | 複合 | [`JgPdN`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-iconsection--emoji` | 複合 | [`GIa1S`](../screens/dialogs/editor.webp) |
| `preset-toolshell-dialog-iconsection--canvas` | 複合 | [`GIa1S`](../screens/dialogs/editor.webp) |

## preferences

[設定の変更と復帰](../screens/dialogs/preferences.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| pref-language | [`PcMxN`](../screens/dialogs/preferences.webp) |
| pref-appearance | [`d2yTkl`](../screens/dialogs/preferences.webp) |
| pref-background | [`RRCOe`](../screens/dialogs/preferences.webp) |
| pref-grid | [`CHLEz`](../screens/dialogs/preferences.webp) |
| pref-paths | [`b0qDI`](../screens/dialogs/preferences.webp) |
| pref-tokens | [`env0c`](../screens/dialogs/preferences.webp) |
| pref-low | [`bIKGq`](../screens/dialogs/preferences.webp) |
| pref-preview | [`HTOuR`](../screens/dialogs/preferences.webp) |
| pref-inputs | [`mUI1O`](../screens/dialogs/preferences.webp) |
| pref-bundle | [`v0bKHu`](../screens/dialogs/preferences.webp) |
| pref-feedback | [`d88oO`](../screens/dialogs/preferences.webp) |
| pref-updates | [`TDFCR`](../screens/dialogs/preferences.webp) |
| pref-copy | [`aZwz8`](../screens/dialogs/preferences.webp) |
| pref-original | [`DTSXv`](../screens/dialogs/preferences.webp) |
| pref-reload | [`sPeT5`](../screens/dialogs/preferences.webp) |
| update-channels | [`g8LmM6`](../screens/dialogs/preferences.webp) |
| update-checking | [`HBzWr`](../screens/dialogs/preferences.webp) |
| update-unavailable | [`KZTdy`](../screens/dialogs/preferences.webp) |

### Setting/BackgroundSection

[src/management/setting/dialog/sections/appearance/BackgroundSection.stories.tsx](../../../src/management/setting/dialog/sections/appearance/BackgroundSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-backgroundsection--default` | 複合 | [`RRCOe`](../screens/dialogs/preferences.webp) |

### Setting/FeedbackSection

[src/management/setting/dialog/sections/content/FeedbackSection.stories.tsx](../../../src/management/setting/dialog/sections/content/FeedbackSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-feedbacksection--default` | 複合 | [`d88oO`](../screens/dialogs/preferences.webp) |

### Setting/GridSection

[src/management/setting/dialog/sections/appearance/GridSection.stories.tsx](../../../src/management/setting/dialog/sections/appearance/GridSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-gridsection--default` | 複合 | [`CHLEz`](../screens/dialogs/preferences.webp) |

### Setting/InputsSection

[src/management/setting/dialog/sections/input/InputsSection.stories.tsx](../../../src/management/setting/dialog/sections/input/InputsSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-inputssection--default` | 複合 | [`mUI1O`](../screens/dialogs/preferences.webp) |
| `setting-inputssection--anchor-off` | 複合 | [`mUI1O`](../screens/dialogs/preferences.webp) |
| `setting-inputssection--alignment-off` | 複合 | [`mUI1O`](../screens/dialogs/preferences.webp) |
| `setting-inputssection--both-off` | 複合 | [`mUI1O`](../screens/dialogs/preferences.webp) |

### Setting/LanguageSection

[src/management/setting/dialog/sections/input/LanguageSection.stories.tsx](../../../src/management/setting/dialog/sections/input/LanguageSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-languagesection--default` | 複合 | [`PcMxN`](../screens/dialogs/preferences.webp) |

### Setting/PathsSection

[src/management/setting/dialog/sections/input/PathsSection.stories.tsx](../../../src/management/setting/dialog/sections/input/PathsSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-pathssection--default` | 複合 | [`b0qDI`](../screens/dialogs/preferences.webp) |

### Setting/SettingsDialog

[src/management/setting/dialog/preferences/Settings.stories.tsx](../../../src/management/setting/dialog/preferences/Settings.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-settingsdialog--display-language` | 画面 | [`PcMxN`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--display-appearance` | 画面 | [`d2yTkl`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--display-background` | 画面 | [`RRCOe`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--display-grid` | 画面 | [`CHLEz`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--data-paths` | 画面 | [`b0qDI`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--data-component-preview` | 画面 | [`HTOuR`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--data-design-tokens` | 画面 | [`env0c`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--data-inputs` | 画面 | [`mUI1O`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--workspace-bundle` | 画面 | [`v0bKHu`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--workspace-feedback` | 画面 | [`d88oO`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--low-resolution` | 画面 | [`bIKGq`](../screens/dialogs/preferences.webp) |
| `setting-settingsdialog--hash-routed` | 画面 | [`env0c`](../screens/dialogs/preferences.webp) |

### Setting/SettingsGrid

[src/management/setting/dialog/layout/SettingsGrid.stories.tsx](../../../src/management/setting/dialog/layout/SettingsGrid.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-settingsgrid--default` | 複合 | [`d2yTkl`](../screens/dialogs/preferences.webp) |
| `setting-settingsgrid--two-equal-columns` | 複合 | [`d2yTkl`](../screens/dialogs/preferences.webp) |
| `setting-settingsgrid--three-columns` | 複合 | [`CHLEz`](../screens/dialogs/preferences.webp) |

### Setting/SettingsSidebar

[src/management/setting/dialog/preferences/SettingsSidebar.stories.tsx](../../../src/management/setting/dialog/preferences/SettingsSidebar.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-settingssidebar--default` | 複合 | [`PcMxN`](../screens/dialogs/preferences.webp) |
| `setting-settingssidebar--keyboard-navigation` | 複合 | [`PcMxN`](../screens/dialogs/preferences.webp) |
| `setting-settingssidebar--hash-routed` | 複合 | [`env0c`](../screens/dialogs/preferences.webp) |

### Setting/StyleSection

[src/management/setting/dialog/sections/appearance/StyleSection.stories.tsx](../../../src/management/setting/dialog/sections/appearance/StyleSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-stylesection--default` | 複合 | [`d2yTkl`](../screens/dialogs/preferences.webp) |

### Setting/TipsSection

[src/management/setting/dialog/sections/content/TipsSection.stories.tsx](../../../src/management/setting/dialog/sections/content/TipsSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-tipssection--default` | 複合 | [`TDFCR`](../screens/dialogs/preferences.webp) |

### Setting/TokensSection

[src/management/setting/dialog/sections/appearance/TokensSection.stories.tsx](../../../src/management/setting/dialog/sections/appearance/TokensSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-tokenssection--default` | 複合 | [`env0c`](../screens/dialogs/preferences.webp) |

### Setting/UpdateSection

[src/management/setting/dialog/sections/content/UpdateSection.stories.tsx](../../../src/management/setting/dialog/sections/content/UpdateSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-updatesection--default` | 複合 | [`TDFCR`](../screens/dialogs/preferences.webp) |

### Setting/WorkspaceBundleSection

[src/management/setting/dialog/sections/content/WorkspaceBundleSection.stories.tsx](../../../src/management/setting/dialog/sections/content/WorkspaceBundleSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-workspacebundlesection--default` | 複合 | [`v0bKHu`](../screens/dialogs/preferences.webp) |

## tokens

[値とレイアウトの調整](../screens/dialogs/tokens.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| token-color | [`m8p9r`](../screens/dialogs/tokens.webp) |
| token-num | [`K5Tlfd`](../screens/dialogs/tokens.webp) |
| token-fields | [`GI7vz`](../screens/dialogs/tokens.webp) |
| token-grid | [`gG6Rx`](../screens/dialogs/tokens.webp) |
| token-menu | [`mU7qD`](../screens/dialogs/tokens.webp) |
| token-light-study | [`f8QI7`](../screens/dialogs/tokens.webp) |

### Setting/ColorTokenEditor

[src/management/setting/dialog/components/ColorTokenEditor.stories.tsx](../../../src/management/setting/dialog/components/ColorTokenEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-colortokeneditor--default` | 複合 | [`m8p9r`](../screens/dialogs/tokens.webp) |
| `setting-colortokeneditor--neutral` | 複合 | [`m8p9r`](../screens/dialogs/tokens.webp) |
| `setting-colortokeneditor--no-description` | 複合 | [`m8p9r`](../screens/dialogs/tokens.webp) |

### Setting/NumberTokenEditor

[src/management/setting/dialog/components/NumberTokenEditor.stories.tsx](../../../src/management/setting/dialog/components/NumberTokenEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-numbertokeneditor--default` | 複合 | [`K5Tlfd`](../screens/dialogs/tokens.webp) |
| `setting-numbertokeneditor--percent` | 複合 | [`K5Tlfd`](../screens/dialogs/tokens.webp) |
| `setting-numbertokeneditor--no-description` | 複合 | [`K5Tlfd`](../screens/dialogs/tokens.webp) |

### Setting/TokenEditor

[src/management/setting/dialog/components/TokenEditor.stories.tsx](../../../src/management/setting/dialog/components/TokenEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-tokeneditor--default` | 複合 | [`GI7vz`](../screens/dialogs/tokens.webp) |
| `setting-tokeneditor--long-value` | 複合 | [`GI7vz`](../screens/dialogs/tokens.webp) |
| `setting-tokeneditor--empty-description` | 複合 | [`GI7vz`](../screens/dialogs/tokens.webp) |

### Setting/WorkspaceGridPreview

[src/management/setting/dialog/components/WorkspaceGridPreview.stories.tsx](../../../src/management/setting/dialog/components/WorkspaceGridPreview.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `setting-workspacegridpreview--default` | 複合 | [`gG6Rx`](../screens/dialogs/tokens.webp) |

## background

[背景の合成](../screens/dialogs/background.webp)

| 画面内の状態 | Pen ID |
| --- | --- |
| background-dialog | [`wxV29`](../screens/dialogs/background.webp) |
| background-empty | [`bRDE2`](../screens/dialogs/background.webp) |
| background-not-selected | [`Qgqy2`](../screens/dialogs/background.webp) |
| background-color | [`w8OWA5`](../screens/dialogs/background.webp) |
| background-fields | [`iK8Do`](../screens/dialogs/background.webp) |
| background-dots | [`AAmot`](../screens/dialogs/background.webp) |
| background-grid | [`IXkG4`](../screens/dialogs/background.webp) |
| background-low | [`xJc1P`](../screens/dialogs/background.webp) |

### Background/BackgroundPreview

[src/management/workspace/background/components/Preview.stories.tsx](../../../src/management/workspace/background/components/Preview.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-backgroundpreview--solid-blue` | 複合 | [`w8OWA5`](../screens/dialogs/background.webp) |
| `background-backgroundpreview--dotted` | 複合 | [`AAmot`](../screens/dialogs/background.webp) |

### Background/Fields

[src/management/workspace/background/components/Fields.stories.tsx](../../../src/management/workspace/background/components/Fields.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-fields--default` | 複合 | [`w8OWA5`](../screens/dialogs/background.webp) |
| `background-fields--no-labels` | 複合 | [`iK8Do`](../screens/dialogs/background.webp) |
| `background-fields--transparent-color` | 複合 | [`iK8Do`](../screens/dialogs/background.webp) |

### Background/LayerEditor

[src/management/workspace/background/layers/LayerEditor.stories.tsx](../../../src/management/workspace/background/layers/LayerEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-layereditor--color` | 複合 | [`w8OWA5`](../screens/dialogs/background.webp) |
| `background-layereditor--pattern` | 複合 | [`AAmot`](../screens/dialogs/background.webp) |
| `background-layereditor--disabled` | 複合 | [`w8OWA5`](../screens/dialogs/background.webp) |

### Background/LayerListPanel

[src/management/workspace/background/layers/LayerListPanel.stories.tsx](../../../src/management/workspace/background/layers/LayerListPanel.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-layerlistpanel--default` | 複合 | [`wxV29`](../screens/dialogs/background.webp) |
| `background-layerlistpanel--no-selection` | 複合 | [`Qgqy2`](../screens/dialogs/background.webp) |
| `background-layerlistpanel--empty` | 複合 | [`bRDE2`](../screens/dialogs/background.webp) |

### Background/PatternLayerEditor

[src/management/workspace/background/layers/PatternLayerEditor.stories.tsx](../../../src/management/workspace/background/layers/PatternLayerEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-patternlayereditor--default` | 複合 | [`AAmot`](../screens/dialogs/background.webp) |
| `background-patternlayereditor--grid` | 複合 | [`IXkG4`](../screens/dialogs/background.webp) |
| `background-patternlayereditor--low-opacity` | 複合 | [`xJc1P`](../screens/dialogs/background.webp) |

### Workspace/Dialog/Background

[src/management/workspace/background/components/Dialog.stories.tsx](../../../src/management/workspace/background/components/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `workspace-dialog-background--empty` | 画面 | [`bRDE2`](../screens/dialogs/background.webp) |
| `workspace-dialog-background--with-layers` | 画面 | [`wxV29`](../screens/dialogs/background.webp) |
