# 共通 UI と画像部品

[台帳](README.md) ｜ [製品ソース](sources.md) ｜ [操作](#controls) / [入力](#fields) / [状態表示と記号](#feedback) / [面と重ね合わせ](#layout) / [ファイル画像](#files) / [素材画像](#presets) / [画像付き一覧と背景](#library)

ブラウザー撮影と対応する Pen の状態です。撮影画像は[設計書](../README.md)から開けます。

## controls

[操作](../screens/states/controls.webp)

### Shared/Controls/Button

[packages/ui/src/controls/Button.stories.tsx](../../../packages/ui/src/controls/Button.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-controls-button--default` | 基本 | [`jHbDJ`](../screens/states/controls.webp) |
| `shared-controls-button--disabled` | 基本 | [`FL67q`](../screens/states/controls.webp) |
| `shared-controls-button--disabled-primary` | 基本 | [`R2vQ3L`](../screens/states/controls.webp) |
| `shared-controls-button--hovered` | 基本 | [`Z0KGHK`](../screens/states/controls.webp) |
| `shared-controls-button--focused` | 基本 | [`QNtP8`](../screens/states/controls.webp) |
| `shared-controls-button--long-label` | 基本 | [`FAmbW`](../screens/states/controls.webp) |
| `shared-controls-button--all-variants` | 基本 | [`IUhn3`](../screens/states/controls.webp) |
| `shared-controls-button--all-sizes` | 基本 | [`DwbRp`](../screens/states/controls.webp) |

### Shared/Controls/IconButton

[packages/ui/src/controls/IconButton.stories.tsx](../../../packages/ui/src/controls/IconButton.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-controls-iconbutton--default` | 基本 | [`lEbVe`](../screens/states/controls.webp) |
| `shared-controls-iconbutton--disabled` | 基本 | [`XISnm`](../screens/states/controls.webp) |
| `shared-controls-iconbutton--variants-and-sizes` | 基本 | [`e32xGJ`](../screens/states/controls.webp) |
| `shared-controls-iconbutton--active` | 基本 | [`or2Ag`](../screens/states/controls.webp) |
| `shared-controls-iconbutton--hovered` | 基本 | [`m2ssu`](../screens/states/controls.webp) |
| `shared-controls-iconbutton--focused` | 基本 | [`OFQUp`](../screens/states/controls.webp) |
| `shared-controls-iconbutton--all-sizes` | 基本 | [`heoTy`](../screens/states/controls.webp) |

### Shared/Controls/SegmentedControl

[packages/ui/src/controls/SegmentedControl.stories.tsx](../../../packages/ui/src/controls/SegmentedControl.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-controls-segmentedcontrol--default` | 基本 | [`Wb4r0`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--active-selected` | 基本 | [`gMQNT`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--custom-labels` | 基本 | [`gkTkl`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--custom-colors` | 基本 | [`W5aj7`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--hovered-segment` | 基本 | [`n4HZ6K`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--adaptive-labels` | 基本 | [`JVpxy`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--overflow-scrolls-horizontally` | 基本 | [`cvy8a`](../screens/states/controls.webp) |
| `shared-controls-segmentedcontrol--selected-on-click` | 基本 | [`oo5vA`](../screens/states/controls.webp) |

### Shared/Controls/ViewModeToggle

[packages/ui/src/controls/ViewModeToggle.stories.tsx](../../../packages/ui/src/controls/ViewModeToggle.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-controls-viewmodetoggle--icon-view` | 基本 | [`T1NOk`](../screens/states/controls.webp) |
| `shared-controls-viewmodetoggle--list-view` | 基本 | [`yTGOf`](../screens/states/controls.webp) |

## fields

[入力](../screens/states/fields.webp)

### Shared/Fields/Checkbox

[packages/ui/src/fields/choice/Checkbox.stories.tsx](../../../packages/ui/src/fields/choice/Checkbox.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-checkbox--default` | 基本 | [`MJF6u`](../screens/states/fields.webp) |
| `shared-fields-checkbox--unchecked` | 基本 | [`FRiGa`](../screens/states/fields.webp) |
| `shared-fields-checkbox--indeterminate` | 基本 | [`Vt5mO`](../screens/states/fields.webp) |
| `shared-fields-checkbox--without-label` | 基本 | [`rJ4pc`](../screens/states/fields.webp) |
| `shared-fields-checkbox--disabled` | 基本 | [`F2RsI`](../screens/states/fields.webp) |
| `shared-fields-checkbox--small-size` | 基本 | [`a4oQdc`](../screens/states/fields.webp) |
| `shared-fields-checkbox--interactive` | 基本 | [`Tcn5I`](../screens/states/fields.webp) |

### Shared/Fields/ColorField

[packages/ui/src/fields/color/Field.stories.tsx](../../../packages/ui/src/fields/color/Field.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-colorfield--default` | 基本 | [`vMf77`](../screens/states/fields.webp) |
| `shared-fields-colorfield--without-label` | 基本 | [`DxiC3`](../screens/states/fields.webp) |
| `shared-fields-colorfield--with-long-path` | 基本 | [`T2v9i8`](../screens/states/fields.webp) |
| `shared-fields-colorfield--focused` | 基本 | [`JFBTm`](../screens/states/fields.webp) |

### Shared/Fields/ColorSwatch

[packages/ui/src/fields/color/Swatch.stories.tsx](../../../packages/ui/src/fields/color/Swatch.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-colorswatch--default` | 基本 | [`pinXn`](../screens/states/fields.webp) |
| `shared-fields-colorswatch--disabled` | 基本 | [`ekzzA`](../screens/states/fields.webp) |
| `shared-fields-colorswatch--interactive` | 基本 | [`UvDHx`](../screens/states/fields.webp) |

### Shared/Fields/Input

[packages/ui/src/fields/text/Input.stories.tsx](../../../packages/ui/src/fields/text/Input.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-input--default` | 基本 | [`nDa7I`](../screens/states/fields.webp) |
| `shared-fields-input--with-error` | 基本 | [`HuK2H`](../screens/states/fields.webp) |
| `shared-fields-input--large-size` | 基本 | [`QWpyr`](../screens/states/fields.webp) |
| `shared-fields-input--disabled` | 基本 | [`o1tly8`](../screens/states/fields.webp) |
| `shared-fields-input--number-input` | 基本 | [`jjqQl`](../screens/states/fields.webp) |
| `shared-fields-input--focused` | 基本 | [`pC9rN`](../screens/states/fields.webp) |

### Shared/Fields/ListSelect

[packages/ui/src/fields/choice/ListSelect.stories.tsx](../../../packages/ui/src/fields/choice/ListSelect.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-listselect--default` | 基本 | [`FhMAX`](../screens/states/fields.webp) |
| `shared-fields-listselect--small-size` | 基本 | [`Z7BDAw`](../screens/states/fields.webp) |
| `shared-fields-listselect--disabled` | 基本 | [`IRMyY`](../screens/states/fields.webp) |
| `shared-fields-listselect--with-state` | 基本 | [`xYFIL`](../screens/states/fields.webp) |
| `shared-fields-listselect--open-and-select` | 基本 | [`w79qM`](../screens/states/fields.webp) |

### Shared/Fields/NumberField

[packages/ui/src/fields/choice/NumberField.stories.tsx](../../../packages/ui/src/fields/choice/NumberField.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-numberfield--default` | 基本 | [`ogWNX`](../screens/states/fields.webp) |
| `shared-fields-numberfield--with-bounded-range` | 基本 | [`C2q2y`](../screens/states/fields.webp) |
| `shared-fields-numberfield--disabled` | 基本 | [`E3kXT`](../screens/states/fields.webp) |
| `shared-fields-numberfield--interactive` | 基本 | [`JbftD`](../screens/states/fields.webp) |
| `shared-fields-numberfield--focused` | 基本 | [`xcntX`](../screens/states/fields.webp) |

### Shared/Fields/PathField

[packages/ui/src/fields/text/PathField.stories.tsx](../../../packages/ui/src/fields/text/PathField.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-pathfield--default` | 基本 | [`B6mdU`](../screens/states/fields.webp) |
| `shared-fields-pathfield--without-browse` | 基本 | [`EKiFg`](../screens/states/fields.webp) |
| `shared-fields-pathfield--disabled` | 基本 | [`j8rE2`](../screens/states/fields.webp) |
| `shared-fields-pathfield--interactive` | 基本 | [`qS670`](../screens/states/fields.webp) |
| `shared-fields-pathfield--focused` | 基本 | [`JTmTD`](../screens/states/fields.webp) |

### Shared/Fields/RangeField

[packages/ui/src/fields/choice/RangeField.stories.tsx](../../../packages/ui/src/fields/choice/RangeField.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-rangefield--default` | 基本 | [`JteSJ`](../screens/states/fields.webp) |
| `shared-fields-rangefield--fine-step` | 基本 | [`B05dXy`](../screens/states/fields.webp) |
| `shared-fields-rangefield--no-label` | 基本 | [`fCohv`](../screens/states/fields.webp) |
| `shared-fields-rangefield--interactive` | 基本 | [`b7G71`](../screens/states/fields.webp) |
| `shared-fields-rangefield--extreme-values` | 基本 | [`dxb3g`](../screens/states/fields.webp) |
| `shared-fields-rangefield--focused` | 基本 | [`Ey18m`](../screens/states/fields.webp) |
| `shared-fields-rangefield--keyboard-adjust` | 基本 | [`TlREt`](../screens/states/fields.webp) |

### Shared/Fields/RegexEditor

[packages/ui/src/fields/text/RegexEditor.stories.tsx](../../../packages/ui/src/fields/text/RegexEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-regexeditor--default` | 基本 | [`Z7pukW`](../screens/states/fields.webp) |
| `shared-fields-regexeditor--plain-source-only` | 基本 | [`qC3AJ`](../screens/states/fields.webp) |
| `shared-fields-regexeditor--invalid-pattern` | 基本 | [`A26XG5`](../screens/states/fields.webp) |
| `shared-fields-regexeditor--disabled` | 基本 | [`U8M2Yv`](../screens/states/fields.webp) |
| `shared-fields-regexeditor--interactive` | 基本 | [`Q3Lpx`](../screens/states/fields.webp) |

### Shared/Fields/SearchField

[packages/ui/src/fields/text/SearchField.stories.tsx](../../../packages/ui/src/fields/text/SearchField.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-searchfield--default` | 基本 | [`QmOx4`](../screens/states/fields.webp) |
| `shared-fields-searchfield--with-clear` | 基本 | [`F4fafo`](../screens/states/fields.webp) |
| `shared-fields-searchfield--with-inline-trailing` | 基本 | [`q4pLg`](../screens/states/fields.webp) |
| `shared-fields-searchfield--disabled` | 基本 | [`H0DSVN`](../screens/states/fields.webp) |
| `shared-fields-searchfield--focus-visible` | 基本 | [`b5Vy5M`](../screens/states/fields.webp) |
| `shared-fields-searchfield--tracks-container-width` | 基本 | [`Mxx5D`](../screens/states/fields.webp) |
| `shared-fields-searchfield--controlled` | 基本 | [`pQSUs`](../screens/states/fields.webp) |

### Shared/Fields/Textarea

[packages/ui/src/fields/text/Textarea.stories.tsx](../../../packages/ui/src/fields/text/Textarea.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-fields-textarea--default` | 基本 | [`rJ8hF`](../screens/states/fields.webp) |
| `shared-fields-textarea--large-size` | 基本 | [`feUf9`](../screens/states/fields.webp) |
| `shared-fields-textarea--disabled` | 基本 | [`h5rBv`](../screens/states/fields.webp) |
| `shared-fields-textarea--controlled` | 基本 | [`U1OWLQ`](../screens/states/fields.webp) |
| `shared-fields-textarea--focused` | 基本 | [`K7g3o`](../screens/states/fields.webp) |

## feedback

[状態表示と記号](../screens/states/feedback.webp)

### Shared/Feedback/Badge

[packages/ui/src/feedback/Badge.stories.tsx](../../../packages/ui/src/feedback/Badge.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-feedback-badge--playground` | 基本 | [`DCerj`](../screens/states/feedback.webp) |
| `shared-feedback-badge--tones` | 基本 | [`Mob9O`](../screens/states/feedback.webp) |

### Shared/Feedback/LoadingSpinner

[packages/ui/src/feedback/LoadingSpinner.stories.tsx](../../../packages/ui/src/feedback/LoadingSpinner.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-feedback-loadingspinner--default` | 基本 | [`v6ui31`](../screens/states/feedback.webp) |
| `shared-feedback-loadingspinner--sizes` | 基本 | [`c9oKih`](../screens/states/feedback.webp) |
| `shared-feedback-loadingspinner--custom-label` | 基本 | [`ctx4u`](../screens/states/feedback.webp) |

### Shared/Feedback/Notice

[packages/ui/src/feedback/Notice.stories.tsx](../../../packages/ui/src/feedback/Notice.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-feedback-notice--playground` | 基本 | [`xt1kj`](../screens/states/feedback.webp) |
| `shared-feedback-notice--tones` | 基本 | [`eoA0A`](../screens/states/feedback.webp) |
| `shared-feedback-notice--rich-content` | 基本 | [`V74d6`](../screens/states/feedback.webp) |

### Shared/Icons/BrandMark

[packages/ui/src/BrandMark.stories.tsx](../../../packages/ui/src/BrandMark.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-icons-brandmark--default` | 基本 | [`ODKtR`](../screens/states/feedback.webp) |

### Shared/Icons/Icon

[packages/ui/src/Icon.stories.tsx](../../../packages/ui/src/Icon.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-icons-icon--default` | 基本 | [`X0Jnk`](../screens/states/feedback.webp) |
| `shared-icons-icon--size-12` | 基本 | [`IHjqu`](../screens/states/feedback.webp) |
| `shared-icons-icon--size-24` | 基本 | [`LPjU8`](../screens/states/feedback.webp) |
| `shared-icons-icon--keeps-aspect-ratio` | 基本 | [`VzTya`](../screens/states/feedback.webp) |

## layout

[面と重ね合わせ](../screens/states/layout.webp)

### Shared/Interaction/AnchoredPopover

[packages/ui/src/interaction/AnchoredPopover.stories.tsx](../../../packages/ui/src/interaction/AnchoredPopover.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-interaction-anchoredpopover--open` | 基本 | [`HLFPS`](../screens/states/layout.webp) |
| `shared-interaction-anchoredpopover--end-aligned` | 基本 | [`RQf2q`](../screens/states/layout.webp) |
| `shared-interaction-anchoredpopover--match-anchor-width` | 基本 | [`BiaKy`](../screens/states/layout.webp) |
| `shared-interaction-anchoredpopover--closed` | 基本 | [`UYmgh`](../screens/states/layout.webp) |
| `shared-interaction-anchoredpopover--toggle-opens` | 基本 | [`n2DnN`](../screens/states/layout.webp) |

### Shared/Layout/MediaFrame

[packages/ui/src/layout/MediaFrame.stories.tsx](../../../packages/ui/src/layout/MediaFrame.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-layout-mediaframe--default` | 基本 | [`cjmUI`](../screens/states/layout.webp) |

### Shared/Layout/ScrollArea

[packages/ui/src/layout/ScrollArea.stories.tsx](../../../packages/ui/src/layout/ScrollArea.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-layout-scrollarea--default` | 基本 | [`T3x8o`](../screens/states/layout.webp) |
| `shared-layout-scrollarea--no-gutter` | 基本 | [`dMheF`](../screens/states/layout.webp) |

### Shared/Layout/Surface

[packages/ui/src/layout/Surface.stories.tsx](../../../packages/ui/src/layout/Surface.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-layout-surface--playground` | 基本 | [`M37EfC`](../screens/states/layout.webp) |
| `shared-layout-surface--variants` | 基本 | [`URW9S`](../screens/states/layout.webp) |
| `shared-layout-surface--paddings` | 基本 | [`j6VOr`](../screens/states/layout.webp) |

### Shared/Shell/DialogBody

[packages/ui/src/shell/DialogBody.stories.tsx](../../../packages/ui/src/shell/DialogBody.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `shared-shell-dialogbody--default` | 基本 | [`J6Syq`](../screens/states/layout.webp) |
| `shared-shell-dialogbody--overflow` | 基本 | [`UqQoW`](../screens/states/layout.webp) |

## files

[ファイル画像](../screens/states/files.webp)

### DirectoryBrowser/EntryThumb

[src/function/widget/utility/directory-browser/entries/EntryThumb.stories.tsx](../../../src/function/widget/utility/directory-browser/entries/EntryThumb.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `directorybrowser-entrythumb--default` | 複合 | [`I0JPsK`](../screens/states/files.webp) |
| `directorybrowser-entrythumb--folder` | 複合 | [`l24r9I`](../screens/states/files.webp) |
| `directorybrowser-entrythumb--parent-up` | 複合 | [`gn9jN`](../screens/states/files.webp) |
| `directorybrowser-entrythumb--video` | 複合 | [`V2qRa`](../screens/states/files.webp) |
| `directorybrowser-entrythumb--small-glyph` | 複合 | [`M9nN2`](../screens/states/files.webp) |

### FileEntryList/ThumbnailTile

[src/management/storage/thumbnail/Tile.stories.tsx](../../../src/management/storage/thumbnail/Tile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `fileentrylist-thumbnailtile--default` | 複合 | [`V1XKBx`](../screens/states/files.webp) |
| `fileentrylist-thumbnailtile--loading` | 複合 | [`pnaZA`](../screens/states/files.webp) |
| `fileentrylist-thumbnailtile--wide-aspect` | 複合 | [`xXspu`](../screens/states/files.webp) |
| `fileentrylist-thumbnailtile--offscreen-intersection` | 複合 | [`Xm1Zm`](../screens/states/files.webp) |

### Storage/FileEntry/FileEntryCard

[src/management/storage/entries/FileEntryCard.stories.tsx](../../../src/management/storage/entries/FileEntryCard.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `storage-fileentry-fileentrycard--default` | 複合 | [`idTb4`](../screens/states/files.webp) |
| `storage-fileentry-fileentrycard--selected` | 複合 | [`X8fFGL`](../screens/states/files.webp) |
| `storage-fileentry-fileentrycard--folder` | 複合 | [`kakCC`](../screens/states/files.webp) |
| `storage-fileentry-fileentrycard--image-with-preview` | 複合 | [`TI5n2`](../screens/states/files.webp) |
| `storage-fileentry-fileentrycard--no-checkbox` | 複合 | [`baD7F`](../screens/states/files.webp) |
| `storage-fileentry-fileentrycard--hover-unselected` | 複合 | [`kQg7t`](../screens/states/files.webp) |
| `storage-fileentry-fileentrycard--hover-selected` | 複合 | [`QgaKl`](../screens/states/files.webp) |

### Storage/FileEntry/FileEntryGlyph

[src/management/storage/entries/FileEntryGlyph.stories.tsx](../../../src/management/storage/entries/FileEntryGlyph.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `storage-fileentry-fileentryglyph--default` | 複合 | [`UgPq7`](../screens/states/files.webp) |
| `storage-fileentry-fileentryglyph--folder` | 複合 | [`Ny7xu`](../screens/states/files.webp) |
| `storage-fileentry-fileentryglyph--image-preview` | 複合 | [`ika4G`](../screens/states/files.webp) |
| `storage-fileentry-fileentryglyph--preset-icon-text` | 複合 | [`GRexD`](../screens/states/files.webp) |
| `storage-fileentry-fileentryglyph--sibling-match` | 複合 | [`Wjg5I`](../screens/states/files.webp) |
| `storage-fileentry-fileentryglyph--media-card-image` | 複合 | [`fhfDt`](../screens/states/files.webp) |

## presets

[素材画像](../screens/states/presets.webp)

### Preset/CatalogAdd/ArchiveDetailsSection

[src/management/preset/catalog-add/archive-browser/DetailsSection.stories.tsx](../../../src/management/preset/catalog-add/archive-browser/DetailsSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-archivedetailssection--default` | 複合 | [`K0esx`](../screens/states/presets.webp) |
| `preset-catalogadd-archivedetailssection--with-content` | 複合 | [`i2JK8`](../screens/states/presets.webp) |

### Preset/CatalogAdd/Picker/IconSection

[src/management/preset/catalog-add/path-dialog/IconSection.stories.tsx](../../../src/management/preset/catalog-add/path-dialog/IconSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-catalogadd-picker-iconsection--image` | 複合 | [`RAryp`](../screens/states/presets.webp) |

### Preset/Components/PresetIconTile

[src/management/preset/components/PresetIconTile.stories.tsx](../../../src/management/preset/components/PresetIconTile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-components-preseticontile--default` | 複合 | [`HITZK`](../screens/states/presets.webp) |
| `preset-components-preseticontile--wide` | 複合 | [`a4VnW`](../screens/states/presets.webp) |
| `preset-components-preseticontile--script-preset` | 複合 | [`eIlOa`](../screens/states/presets.webp) |
| `preset-components-preseticontile--long-title` | 複合 | [`YEAxo`](../screens/states/presets.webp) |
| `preset-components-preseticontile--hover` | 複合 | [`Nw2YB`](../screens/states/presets.webp) |

### Preset/Icon/Editor

[src/management/preset/icon/Editor.stories.tsx](../../../src/management/preset/icon/Editor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-icon-editor--default` | 複合 | [`P3JTJ`](../screens/states/presets.webp) |
| `preset-icon-editor--emoji` | 複合 | [`Mc06v`](../screens/states/presets.webp) |
| `preset-icon-editor--image` | 複合 | [`u7ZgBu`](../screens/states/presets.webp) |
| `preset-icon-editor--narrow-container` | 複合 | [`f3pYQ`](../screens/states/presets.webp) |
| `preset-icon-editor--wide-container` | 複合 | [`qa2jT`](../screens/states/presets.webp) |
| `preset-icon-editor--unframed` | 複合 | [`ozPeR`](../screens/states/presets.webp) |
| `preset-icon-editor--with-preset-preview` | 複合 | [`i1WKrr`](../screens/states/presets.webp) |

### Preset/ToolShell/Dialog/IconSection

[src/management/preset/tool-shell/dialog/sections/IconSection.stories.tsx](../../../src/management/preset/tool-shell/dialog/sections/IconSection.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-toolshell-dialog-iconsection--image` | 複合 | [`IzrAD`](../screens/states/presets.webp) |

### Preset/Workspace/Glyph

[src/management/preset/workspace/glyph/preset/Tile.stories.tsx](../../../src/management/preset/workspace/glyph/preset/Tile.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-workspace-glyph--default` | 複合 | [`blb6p`](../screens/states/presets.webp) |
| `preset-workspace-glyph--emoji` | 複合 | [`XxJUc`](../screens/states/presets.webp) |
| `preset-workspace-glyph--long-text` | 複合 | [`XAzU8`](../screens/states/presets.webp) |
| `preset-workspace-glyph--kind-badge` | 複合 | [`LYT7w`](../screens/states/presets.webp) |
| `preset-workspace-glyph--canvas` | 複合 | [`s8xjoh`](../screens/states/presets.webp) |
| `preset-workspace-glyph--image-path` | 複合 | [`nRsSI`](../screens/states/presets.webp) |
| `preset-workspace-glyph--missing` | 複合 | [`XsQqI`](../screens/states/presets.webp) |

### Preset/Workspace/GlyphCachedImage

[src/management/preset/workspace/glyph/preset/CachedImage.stories.tsx](../../../src/management/preset/workspace/glyph/preset/CachedImage.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `preset-workspace-glyphcachedimage--default` | 複合 | [`XwJRw`](../screens/states/presets.webp) |
| `preset-workspace-glyphcachedimage--empty-path` | 複合 | [`wDH2P`](../screens/states/presets.webp) |
| `preset-workspace-glyphcachedimage--local-path` | 複合 | [`wRPGS`](../screens/states/presets.webp) |

## library

[画像付き一覧と背景](../screens/states/library.webp)

### Background/BackgroundPreview

[src/management/workspace/background/components/Preview.stories.tsx](../../../src/management/workspace/background/components/Preview.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-backgroundpreview--default` | 複合 | [`X899R`](../screens/states/library.webp) |

### Background/ImageLayerEditor

[src/management/workspace/background/layers/ImageLayerEditor.stories.tsx](../../../src/management/workspace/background/layers/ImageLayerEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-imagelayereditor--default` | 複合 | [`L1XIFc`](../screens/states/library.webp) |
| `background-imagelayereditor--auto-fit` | 複合 | [`XZhM1`](../screens/states/library.webp) |
| `background-imagelayereditor--repeated` | 複合 | [`SMYg4`](../screens/states/library.webp) |

### Background/LayerEditor

[src/management/workspace/background/layers/LayerEditor.stories.tsx](../../../src/management/workspace/background/layers/LayerEditor.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `background-layereditor--image` | 複合 | [`R11Hx`](../screens/states/library.webp) |

### Catalog/Dialog

[src/management/online/catalog/components/Dialog.stories.tsx](../../../src/management/online/catalog/components/Dialog.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `catalog-dialog--default` | 画面 | [`Xc2P6`](../screens/states/library.webp) |
| `catalog-dialog--list-view` | 画面 | [`K2xyG`](../screens/states/library.webp) |
| `catalog-dialog--cards-view` | 画面 | [`j4hEk`](../screens/states/library.webp) |
| `catalog-dialog--gallery-zoomed-in` | 画面 | [`S3Pxn`](../screens/states/library.webp) |
| `catalog-dialog--package-rows` | 画面 | [`bORJg`](../screens/states/library.webp) |

### Info/PresetInfo

[src/function/widget/utility/info/preset.stories.tsx](../../../src/function/widget/utility/info/preset.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `info-presetinfo--default` | 複合 | [`o6Nwyg`](../screens/states/library.webp) |
| `info-presetinfo--empty` | 複合 | [`jCNr6`](../screens/states/library.webp) |

### Notification/Center

[src/management/online/notification/Center.stories.tsx](../../../src/management/online/notification/Center.stories.tsx)

| Story ID | 分類 | Pen ID・実寸画像、または理由 |
| --- | --- | --- |
| `notification-center--detail-view` | 画面 | [`k2GkK`](../screens/states/library.webp) |
| `notification-center--detail-loading` | 画面 | [`GO5oJ`](../screens/states/library.webp) |
