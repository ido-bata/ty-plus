import {
	Button,
	borderedListClass,
	centeredIconClass,
	cx,
	emptyStateClass,
	Icon,
	IconButton,
	isIMEComposing,
	rowTitleClass,
	widgetSurfaceClass,
} from "@ty-plus/ui";
import {
	ArrowLeft,
	ChevronDown,
	ChevronRight,
	Folder,
	Pencil,
	Play,
	Trash2,
} from "lucide-react";
import {
	type CSSProperties,
	type JSX,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useReducer,
	useRef,
	useState,
} from "react";
import { detectCepHostCode } from "@/management/ae/cep/runtime";
import { readGroupJson } from "@/management/catalog/json-files";
import { DialogShell } from "@/management/dialog";
import type { CepMenuPayload } from "@/management/dialog/popup/context-menu";
import { registerCepJsonContextMenuSurface } from "@/management/dialog/popup/context-menu";
import type { ShellProps } from "@/management/dialog/shell/Layout";
import { useDialogClose } from "@/management/dialog/useClose";
import { i18n } from "@/management/i18n/index";
import { useGatewayHealth } from "@/management/online/runtimeGatewayHealth";
import {
	ICON_CELL_BASE_REM,
	ICON_GRID_CLASS,
	ICON_GRID_SCALE_LS_KEY,
	ICON_TILE_ASPECT_LS_KEY,
	type IconTileAspect,
	iconTileMediaClass,
	LIST_ROW_GRID,
} from "@/management/preset/catalog-browser/layout";
import { PresetsDialogHeader } from "@/management/preset/catalog-browser/PresetsDialogHeader";
import { CatalogBrowserShell } from "@/management/preset/catalog-browser/shell";
import { buildPlacementHints } from "@/management/preset/catalog-browser/workspacePlacementHints";
import type { Preset } from "@/management/preset/contract";
import { traceExecute } from "@/management/preset/execution/lifecycle-trace";
import type { GroupEntry } from "@/management/preset/group/catalog";
import {
	parseGroupFromText,
	removeGroupEntry,
} from "@/management/preset/group/catalog";
import { tryParsePresetIconValue } from "@/management/preset/icon/normalize";
import type { SiblingListingEntry } from "@/management/preset/images/sibling-thumbnail";
import {
	getPreset,
	listPresets,
	removeLocalPreset,
} from "@/management/preset/operations";
import { usePresetDeleteConfirm } from "@/management/preset/requests/delete-confirm";
import {
	glyphBoxCompactClass,
	glyphBoxCompactPadClass,
	glyphBoxFlushClass,
	glyphEmojiProminentClass,
} from "@/management/preset/workspace/glyph/canvas/classes";
import { PresetGlyphById } from "@/management/preset/workspace/glyph/preset/by-id";
import { stripKnownIdPrefixes } from "@/management/storage/ids";
import { createSiblingThumbnailLister } from "@/management/storage/services/fileBrowserService";
import { readSettings } from "@/management/storage/workspace/store";
import { executeWorkspacePresetForWindow } from "@/management/workspace/core/runtime";
import { openPresetEditSurface } from "@/management/workspace/hooks/preset/surfaces";
import { openPresetToolSurface } from "@/management/workspace/hooks/surfaces/dialogs";
import { notifyPanelsAfterPresetSave } from "@/management/workspace/placement/disk/notifyPanelsAfterPresetSave";
import { useCatalogViewMode } from "@/shared/util/catalogViewMode";
import { useIconGridScale } from "@/shared/util/iconGridScale";
import { useTileAspect } from "@/shared/util/tile-aspect";
import { css } from "@/styled-system/css";

// Sibling thumbnail lookup for preset rows: same-stem images next to the
// preset file (e.g. pack-shipped .gif previews). Resolved lazily because
// the CEP node fs bridge only exists inside the panel runtime.
type SiblingThumbnailLister = (
	dirPath: string,
) => Promise<readonly SiblingListingEntry[]>;
let siblingLister: SiblingThumbnailLister | null | undefined;
const siblingThumbnailListDirectory = ():
	| SiblingThumbnailLister
	| undefined => {
	if (siblingLister === undefined) {
		siblingLister =
			typeof window === "undefined"
				? null
				: (createSiblingThumbnailLister(window) ?? null);
	}
	return siblingLister ?? undefined;
};

const folderGlyphClass = css({
	display: "flex",
	height: "7",
	width: "7",
	flexShrink: "0",
	alignItems: "center",
	justifyContent: "center",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget",
	color: "text.muted",
});

const folderIconClass = css({
	height: "3.5",
	width: "3.5",
});

const actionsRowClass = css({
	display: "flex",
	// The actions column is a fixed width (LIST_ROW_GRID) shared by group
	// rows (2 buttons) and preset rows (3 buttons); right-aligning keeps
	// the row metadata's right edge on the same x for every row.
	justifyContent: "flex-end",
	flexShrink: "0",
	alignItems: "center",
	gap: "0.5",
});

const presetRowClass = css({
	backgroundColor: "surface.dialog",
	paddingInline: "2",
	paddingBlock: "1.5",
	_hover: {
		backgroundColor: "interactive.hover",
	},
});

const presetRowSpacerClass = css({
	minHeight: "px",
});

const presetRowCenterClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
});

const presetRowMetaClass = css({
	display: "flex",
	minWidth: "0",
	gap: "2",
	fontSize: "xs",
	color: "text.muted",
	whiteSpace: "nowrap",
});

const presetRowSourceClass = css({
	minWidth: "0",
	flex: "1",
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
});

const presetRowWorkspaceClass = css({
	flexShrink: "0",
	maxWidth: "50%",
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
});

const presetRowTitleMinWidthClass = css({
	minWidth: "0",
});

const groupRowClass = css({
	backgroundColor: "surface.dialog",
});

const groupRowTopClass = css({
	paddingInline: "2",
	paddingBlock: "1.5",
	_hover: {
		backgroundColor: "interactive.hover",
	},
});

const groupToggleIconClass = css({
	transitionProperty: "transform",
});

const groupRowCenterClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
});

const groupTitleButtonClass = css({
	minWidth: "0",
	flexDirection: "column",
	alignItems: "stretch",
	justifyContent: "flex-start",
	textAlign: "left",
});

const groupMembersListClass = css({
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget/15",
});

const treeListClass = cx(
	borderedListClass,
	css({
		"& > li + li": {
			borderTopWidth: "hairline",
			borderTopStyle: "solid",
			borderColor: "border.default",
		},
	}),
);

const iconNavigateUpCardClass = css({
	display: "flex",
	position: "relative",
	width: "full",
	minWidth: "0",
	flexDirection: "column",
	alignItems: "stretch",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "dashed",
	borderColor: "border.default",
	backgroundColor: "surface.dialog",
	padding: "1",
	textAlign: "left",
	_hover: {
		backgroundColor: "interactive.hover",
	},
});

/**
 * The click target overlaid on a tile surface. The surface div owns the
 * chrome (border, fill, hover); this bare Button only provides semantics,
 * the shared focus ring and the disabled treatment.
 */
const tileHitAreaClass = css({
	position: "absolute",
	inset: "0",
	_focusVisible: {
		boxShadow: "var(--color-focus-ring)",
	},
});

const iconNavigateUpMediaClass = css({
	overflow: "hidden",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget/70",
});

const iconNavigateUpTitleClass = css({
	marginTop: "0.5",
	minWidth: "0",
	paddingInline: "0.5",
	// Match the preset tile title row (`min-h-7` + centered text in
	// PresetIconTile): without the same band the "All presets" label sat
	// ~7px above the member tiles' labels in the drilldown grid
	// (jobs6 remnant).
	display: "flex",
	minHeight: "7",
	alignItems: "center",
});

const iconNavigateUpTitleTextClass = css({
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
	textAlign: "left",
	fontSize: "shell-text-sm",
	fontWeight: "medium",
	lineHeight: "tight",
	color: "text.primary",
});

// The PandaCSS `_groupHover` recipe compiles to `.group:is(:hover, [data-hover]) .<child>`.
// The Tailwind-era `IconCatalogGroupCard` outer `<div>` carried the literal `group` class;
// the PandaCSS migration dropped it, which left Edit/Delete actions permanently hidden
// (`opacity: 0` + `pointer-events: none`). Re-add the marker so the descendant rules fire.
const iconGroupCardClass = cx(
	"group",
	css({
		display: "flex",
		width: "full",
		minWidth: "0",
		flexDirection: "column",
		alignItems: "stretch",
		borderRadius: "shell-sm",
		borderWidth: "hairline",
		borderStyle: "solid",
		borderColor: "border.default",
		backgroundColor: "surface.dialog",
		padding: "1",
		outline: "none",
		_hover: {
			backgroundColor: "interactive.hover",
		},
	}),
);

const iconGroupMediaWrapperClass = css({
	position: "relative",
	width: "full",
});

const iconGroupTileClass = css({
	position: "relative",
	overflow: "hidden",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget",
});

const iconGroupButtonInnerClass = css({
	display: "flex",
	height: "full",
	width: "full",
	alignItems: "center",
	justifyContent: "center",
	transform: "scale(1.1)",
});

const iconGroupBadgeClass = css({
	pointerEvents: "none",
	position: "absolute",
	top: "0.5",
	right: "0.5",
	zIndex: "var(--ty-z-chrome)",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.dialog/95",
	paddingInline: "1",
	paddingBlock: "px",
	// jobs6 (#792): `2xs` + muted read as decoration, not a count. `xs` at
	// primary weight keeps the numeral legible at tile scale.
	fontSize: "xs",
	lineHeight: "1",
	fontWeight: "medium",
	fontVariantNumeric: "tabular-nums",
	color: "text.primary",
	boxShadow: "sm",
});

// jobs6 (#792): the hover/focus action row is 28px tall (24px `xs` button
// + 4px plate padding) but the title line is ~18px, so the floating
// buttons used to protrude below the tile's bottom border and squeeze the
// title into a faint sliver. Reserve the action row's height and center
// the title inside it — the overlay stays put, nothing spills.
const iconGroupTitleWrapperClass = css({
	position: "relative",
	display: "flex",
	minHeight: "7",
	alignItems: "center",
	marginTop: "0.5",
	paddingInline: "0.5",
});

const iconGroupTitleClass = css({
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
	textAlign: "left",
	fontSize: "shell-text-sm",
	fontWeight: "medium",
	lineHeight: "tight",
	color: "text.primary",
	// Reserve the floating action row's width while it is visible so the
	// title ellipsizes before reaching the buttons instead of being
	// overprinted by them.
	_groupHover: { paddingRight: "14" },
	_groupFocusWithin: { paddingRight: "14" },
});

const iconGroupActionsClass = css({
	pointerEvents: "none",
	position: "absolute",
	insetX: "0",
	top: "0",
	display: "flex",
	justifyContent: "flex-end",
	gap: "0.5",
	opacity: "0",
	// Plate behind the floating actions: without it the control borders
	// collide with the title text they overlay, and keyboard focus could
	// land on an invisible (opacity:0) button — `_groupFocusWithin`
	// reveals them for the tab path too.
	borderRadius: "shell-sm",
	backgroundColor: "surface.dialog/95",
	padding: "0.5",
	transitionProperty: "opacity",
	_groupHover: {
		pointerEvents: "auto",
		opacity: "1",
	},
	_groupFocusWithin: {
		pointerEvents: "auto",
		opacity: "1",
	},
});

// Same `group` marker requirement as `iconGroupCardClass` — the Tailwind-era
// `IconPresetCard` outer `<div>` carried `className="group …"`, and the PandaCSS
// migration dropped it, leaving Edit/Delete unreachable on hover.
const iconPresetCardClass = cx(
	"group",
	css({
		display: "flex",
		width: "full",
		minWidth: "0",
		flexDirection: "column",
		alignItems: "stretch",
		borderRadius: "shell-sm",
		borderWidth: "hairline",
		borderStyle: "solid",
		borderColor: "border.default",
		backgroundColor: "surface.dialog",
		padding: "1",
		outline: "none",
		_hover: {
			backgroundColor: "interactive.hover",
		},
	}),
);

const iconPresetButtonInnerClass = css({
	display: "flex",
	height: "full",
	width: "full",
	alignItems: "center",
	justifyContent: "center",
	padding: "0.5",
});

// Same reservation as `iconGroupTitleWrapperClass` — see the comment there.
const iconPresetTitleWrapperClass = css({
	position: "relative",
	display: "flex",
	minHeight: "7",
	alignItems: "center",
	marginTop: "0.5",
	paddingInline: "0.5",
});

const iconPresetTitleClass = css({
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
	textAlign: "left",
	fontSize: "shell-text-sm",
	fontWeight: "medium",
	lineHeight: "tight",
	color: "text.primary",
	// Same reservation as `iconGroupTitleClass` — see the comment there.
	_groupHover: { paddingRight: "14" },
	_groupFocusWithin: { paddingRight: "14" },
});

const noticeSeparatorClass = css({
	flexShrink: "0",
	color: "border.default",
});

/**
 * Cloud status note. Deliberately a sibling of the catalog body, never a
 * substitute for it: the local catalog renders its own rows (or its own empty
 * state, or its own load error) regardless of what this says.
 */
const cloudNoticeClass = css({
	display: "flex",
	minWidth: "0",
	flexShrink: "0",
	alignItems: "baseline",
	gap: "1.5",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.widget/40",
	paddingBlock: "1",
	paddingInline: "2",
	fontSize: "xs",
	color: "text.muted",
});

/**
 * Load-failure body. Must never read like the empty state — "the catalog could
 * not be read" and "the catalog has no rows" are different facts.
 */
const errorStateClass = css({
	display: "flex",
	// Fills the remaining body height (the shell's outer pad is
	// min-height:100%) so the failure block centers vertically.
	flexGrow: "1",
	minHeight: "0",
	flexDirection: "column",
	alignItems: "center",
	justifyContent: "center",
	gap: "2",
	paddingBlock: "8",
	paddingInline: "4",
	textAlign: "center",
});

const errorTitleClass = css({
	fontSize: "shell-text-sm",
	fontWeight: "medium",
	color: "red.400",
});

const errorDetailClass = css({
	maxWidth: "70ch",
	fontSize: "xs",
	color: "text.muted",
	overflowWrap: "anywhere",
});

const emptyCatalogTitleClass = css({
	// jobs6 (#792): the shared `emptyStateClass` is a muted `sm` paragraph
	// with `paddingBlock: 8` — as the heading it rendered smaller and
	// dimmer than its own supporting sentence, and the padding opened a
	// ~55px hole between heading and hint. The heading needs primary
	// weight at heading size with normal rhythm.
	fontSize: "sm",
	fontWeight: "medium",
	lineHeight: "tight",
	color: "text.primary",
});

const emptyCatalogClass = css({
	display: "flex",
	// Same vertical centering as `errorStateClass`.
	flexGrow: "1",
	minHeight: "0",
	flexDirection: "column",
	alignItems: "center",
	justifyContent: "center",
	gap: "2",
});

const emptyBodyFillClass = css({
	display: "flex",
	flexGrow: "1",
	minHeight: "0",
	alignItems: "center",
	justifyContent: "center",
});

const errorDetailsClass = css({
	fontSize: "xs",
	color: "text.muted",
});

const errorDetailsSummaryClass = css({
	cursor: "pointer",
});

const emptyCatalogHintClass = css({
	maxWidth: "52ch",
	fontSize: "xs",
	color: "text.muted",
	textAlign: "center",
});

const iconViewPortClass = css({
	minWidth: "0",
});

const contentClass = css({
	display: "flex",
	minHeight: "0",
	minWidth: "0",
	flexDirection: "column",
	overflow: "hidden",
	backgroundColor: "surface.dialog",
	padding: "0",
});

const PRESETS_DIALOG_SURFACE_ID = "dialog-presets" as const;

const CTX = {
	run: "ty.ctx.preset-list.run:",
	edit: "ty.ctx.preset-list.edit:",
	del: "ty.ctx.preset-list.delete:",
	copy: "ty.ctx.preset-list.copy:",
	groupEdit: "ty.ctx.preset-list.group-edit:",
	groupDel: "ty.ctx.preset-list.group-delete:",
	headerClose: "ty.ctx.preset-list.header.close",
	bodyReload: "ty.ctx.preset-list.body.reload",
	searchClear: "ty.ctx.preset-list.search.clear",
	searchPaste: "ty.ctx.preset-list.search.paste",
	toolbarToggle: "ty.ctx.preset-list.toolbar.toggle",
	iconTileSquare: "ty.ctx.preset-list.icon-tile.square",
	iconTileWide: "ty.ctx.preset-list.icon-tile.wide",
} as const;

const CHUNK = 18;

function basenamePath(p: string): string {
	const t = p.replace(/\\/g, "/").replace(/\/+$/, "");
	const i = t.lastIndexOf("/");
	return i >= 0 ? t.slice(i + 1) : t || "—";
}

function matchesPresetQuery(preset: Preset, q: string): boolean {
	const t = q.trim().toLowerCase();
	if (!t) {
		return true;
	}
	return (
		preset.id.toLowerCase().includes(t) ||
		(preset.title ?? "").toLowerCase().includes(t) ||
		preset.type.toLowerCase().includes(t) ||
		preset.filePath.toLowerCase().includes(t)
	);
}

function presetWorkspaceSummary(
	preset: Preset,
	presetLoc: ReadonlyMap<string, readonly string[]>, // i18n-exempt: generic type parameter, not UI text
	groupLoc: ReadonlyMap<string, readonly string[]>, // i18n-exempt: generic type parameter, not UI text
	presetToGroupId: ReadonlyMap<string, string>, // i18n-exempt: generic type parameter, not UI text
	groupsById: ReadonlyMap<string, GroupEntry>, // i18n-exempt: generic type parameter, not UI text
): string {
	const own =
		presetLoc.get(preset.id) ??
		presetLoc.get(stripKnownIdPrefixes(String(preset.id ?? "").trim()));
	if (own?.length) {
		return i18n.t("presets:listDialog.workspacePlaced", {
			tags: own.join(", "),
		});
	}
	const gid =
		presetToGroupId.get(preset.id) ??
		presetToGroupId.get(stripKnownIdPrefixes(String(preset.id ?? "").trim()));
	if (gid) {
		const gTags =
			groupLoc.get(gid) ??
			groupLoc.get(stripKnownIdPrefixes(String(gid).trim()));
		if (gTags?.length) {
			const g = groupsById.get(gid);
			const label = g?.title?.trim() || gid;
			return i18n.t("presets:listDialog.workspaceGroupPlaced", {
				tags: gTags.join(", "),
				label,
			});
		}
	}
	return i18n.t("presets:listDialog.workspaceNotPlaced");
}

function groupWorkspaceSummary(
	group: GroupEntry,
	groupLoc: ReadonlyMap<string, readonly string[]>,
): string {
	const tags =
		groupLoc.get(group.id) ??
		groupLoc.get(stripKnownIdPrefixes(String(group.id ?? "").trim()));
	if (tags?.length) {
		return i18n.t("presets:listDialog.workspacePlaced", {
			tags: tags.join(", "),
		});
	}
	return i18n.t("presets:listDialog.workspaceNotPlaced");
}

function sourceLine(preset: Preset): string {
	return `${preset.type} · ${basenamePath(preset.filePath)}`;
}

function GroupHeaderGlyph(props: { group: GroupEntry }): JSX.Element {
	const { group } = props;
	const parsed = group.icon ? tryParsePresetIconValue(group.icon) : null;
	if (parsed) {
		const fake: Preset = {
			id: group.id,
			type: "preset",
			title: group.title ?? group.id,
			filePath: "",
			icon: parsed,
		};
		return (
			<PresetGlyphById
				presetId={group.id}
				preset={fake}
				surface="framed"
				boxClass={glyphBoxCompactClass}
			/>
		);
	}
	return (
		<span className={folderGlyphClass}>
			<Folder className={folderIconClass} aria-hidden />
		</span>
	);
}

function PresetRowActions(props: {
	presetId: string;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
}): JSX.Element {
	const { presetId, onRun, onEdit, onDelete } = props;
	return (
		<div className={actionsRowClass}>
			<IconButton
				variant="default"
				size="xs"
				aria-label={i18n.t("presets:listDialog.runPresetAria")}
				title={i18n.t("shared:actions.run")}
				onClick={() => onRun(presetId)}
			>
				<Icon icon={Play} size={12} />
			</IconButton>
			<IconButton
				variant="default"
				size="xs"
				aria-label={i18n.t("presets:listDialog.editPresetAria")}
				title={i18n.t("shared:actions.edit")}
				onClick={() => void onEdit(presetId)}
			>
				<Icon icon={Pencil} size={12} />
			</IconButton>
			<IconButton
				variant="default"
				size="xs"
				aria-label={i18n.t("presets:listDialog.deletePresetAria")}
				title={i18n.t("shared:actions.delete")}
				onClick={() => void onDelete(presetId)}
			>
				<Icon icon={Trash2} size={12} />
			</IconButton>
		</div>
	);
}

function GroupRowActions(props: {
	groupId: string;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
}): JSX.Element {
	const { groupId, onEdit, onDelete } = props;
	return (
		<div className={actionsRowClass}>
			<IconButton
				variant="default"
				size="xs"
				aria-label={i18n.t("presets:listDialog.editGroup")}
				title={i18n.t("presets:listDialog.editGroup")}
				onClick={() => onEdit(groupId)}
			>
				<Icon icon={Pencil} size={12} />
			</IconButton>
			<IconButton
				variant="default"
				size="xs"
				aria-label={i18n.t("presets:listDialog.deleteGroup")}
				title={i18n.t("presets:listDialog.deleteGroup")}
				onClick={() => onDelete(groupId)}
			>
				<Icon icon={Trash2} size={12} />
			</IconButton>
		</div>
	);
}

// ── Extracted sub-components ──────────────────────────────────────────────────

function PresetListTreeItem(props: {
	preset: Preset;
	summarizeWorkspace: (p: Preset) => string;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
}): JSX.Element {
	const { preset, summarizeWorkspace, onRun, onEdit, onDelete } = props;
	return (
		<li
			data-preset-id={preset.id}
			className={cx(LIST_ROW_GRID, presetRowClass)}
		>
			<div aria-hidden className={presetRowSpacerClass} />
			<div className={presetRowCenterClass}>
				<PresetGlyphById
					presetId={preset.id}
					preset={preset}
					surface="framed"
					boxClass={glyphBoxCompactPadClass}
					thumbnailListDirectory={siblingThumbnailListDirectory()}
				/>
			</div>
			<div className={presetRowTitleMinWidthClass}>
				<div className={rowTitleClass}>
					{preset.title || basenamePath(preset.filePath)}
				</div>
				<div className={presetRowMetaClass}>
					<span className={presetRowSourceClass}>{sourceLine(preset)}</span>
					<span className={presetRowWorkspaceClass}>
						{summarizeWorkspace(preset)}
					</span>
				</div>
			</div>
			<PresetRowActions
				presetId={preset.id}
				onRun={onRun}
				onEdit={onEdit}
				onDelete={onDelete}
			/>
		</li>
	);
}

function PresetGroupListBlock(props: {
	group: GroupEntry;
	members: Preset[];
	open: boolean;
	expandedGroups: Set<string>;
	groupPlacement: ReadonlyMap<string, readonly string[]>;
	onToggle: (id: string) => void;
	summarizeWorkspace: (p: Preset) => string;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
}): JSX.Element {
	const {
		group,
		members,
		open,
		groupPlacement,
		onToggle,
		summarizeWorkspace,
		onRun,
		onEdit,
		onDelete,
	} = props;
	return (
		<li
			key={group.id}
			className={groupRowClass}
			data-preset-group-id={group.id}
		>
			<div className={cx(LIST_ROW_GRID, groupRowTopClass)}>
				<div className={groupRowCenterClass}>
					<IconButton
						size="xs"
						aria-expanded={open}
						aria-label={
							open
								? i18n.t("presets:listDialog.collapseGroup")
								: i18n.t("presets:listDialog.expandGroup")
						}
						onClick={() => onToggle(group.id)}
					>
						<Icon
							icon={open ? ChevronDown : ChevronRight}
							size={12}
							className={groupToggleIconClass}
							aria-hidden
						/>
					</IconButton>
				</div>
				<div className={groupRowCenterClass}>
					<GroupHeaderGlyph group={group} />
				</div>
				<Button
					variant="bare"
					uiSize="content"
					className={groupTitleButtonClass}
					onClick={() => onToggle(group.id)}
				>
					<div className={rowTitleClass}>{group.title?.trim() || group.id}</div>
					{/* Same meta layout as preset rows: description flexes,
					    workspace summary pins to the column's right edge so
					    every row's metadata ends at the same x. */}
					<div className={presetRowMetaClass}>
						<span className={presetRowSourceClass}>
							{i18n.t("presets:listDialog.groupItems", {
								count: members.length,
							})}
						</span>
						<span className={presetRowWorkspaceClass}>
							{groupWorkspaceSummary(group, groupPlacement)}
						</span>
					</div>
				</Button>
				<GroupRowActions
					groupId={group.id}
					onEdit={onEdit}
					onDelete={onDelete}
				/>
			</div>
			{open ? (
				<ul className={groupMembersListClass}>
					{members.map((p) => (
						<PresetListTreeItem
							key={p.id}
							preset={p}
							summarizeWorkspace={summarizeWorkspace}
							onRun={onRun}
							onEdit={onEdit}
							onDelete={onDelete}
						/>
					))}
				</ul>
			) : null}
		</li>
	);
}

function PresetListTree(props: {
	groupBlocks: { group: GroupEntry; members: Preset[] }[];
	ungroupedMembers: Preset[];
	expandedGroups: Set<string>;
	groupPlacement: ReadonlyMap<string, readonly string[]>;
	onToggleGroup: (id: string) => void;
	summarizeWorkspace: (p: Preset) => string;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
}): ReactNode {
	const {
		groupBlocks,
		ungroupedMembers,
		expandedGroups,
		groupPlacement,
		onToggleGroup,
		summarizeWorkspace,
		onRun,
		onEdit,
		onDelete,
	} = props;
	return (
		<ul className={treeListClass}>
			{groupBlocks.map(({ group, members }) => (
				<PresetGroupListBlock
					key={group.id}
					group={group}
					members={members}
					open={expandedGroups.has(group.id)}
					expandedGroups={expandedGroups}
					groupPlacement={groupPlacement}
					onToggle={onToggleGroup}
					summarizeWorkspace={summarizeWorkspace}
					onRun={onRun}
					onEdit={onEdit}
					onDelete={onDelete}
				/>
			))}
			{ungroupedMembers.map((p) => (
				<PresetListTreeItem
					key={p.id}
					preset={p}
					summarizeWorkspace={summarizeWorkspace}
					onRun={onRun}
					onEdit={onEdit}
					onDelete={onDelete}
				/>
			))}
		</ul>
	);
}

function IconNavigateUpCard(props: {
	tileAspect: IconTileAspect;
	onNavigateUp: () => void;
	contextLabel?: string;
}): JSX.Element {
	const { tileAspect, onNavigateUp, contextLabel } = props;
	return (
		<div className={iconNavigateUpCardClass}>
			<div
				className={cx(iconTileMediaClass(tileAspect), iconNavigateUpMediaClass)}
			>
				<div className={centeredIconClass}>
					<Icon icon={ArrowLeft} size={12} aria-hidden />
				</div>
			</div>
			<div className={iconNavigateUpTitleClass}>
				<div className={iconNavigateUpTitleTextClass}>
					{i18n.t("presets:listDialog.allPresets")}
				</div>
			</div>
			<Button
				variant="bare"
				uiSize="content"
				className={tileHitAreaClass}
				onClick={onNavigateUp}
				aria-label={i18n.t("presets:listDialog.returnToAllPresets")}
				title={
					contextLabel
						? i18n.t("presets:listDialog.leaveGroupTitle", {
								name: contextLabel,
							})
						: i18n.t("presets:listDialog.returnToListTitle")
				}
			/>
		</div>
	);
}

function IconCatalogGroupCard(props: {
	tileAspect: IconTileAspect;
	group: GroupEntry;
	memberCount: number;
	onOpen: () => void;
	onEdit: () => void;
	onDelete: () => void;
}): JSX.Element {
	const { tileAspect, group, memberCount, onOpen, onEdit, onDelete } = props;
	return (
		<div data-preset-group-id={group.id} className={iconGroupCardClass}>
			<div className={iconGroupMediaWrapperClass}>
				<div className={cx(iconTileMediaClass(tileAspect), iconGroupTileClass)}>
					<div className={iconGroupButtonInnerClass}>
						<GroupHeaderGlyph group={group} />
					</div>
					<Button
						variant="bare"
						uiSize="content"
						className={tileHitAreaClass}
						onDoubleClick={onOpen}
						onKeyDown={(ev) => {
							if (isIMEComposing(ev)) return;
							if (ev.key !== "Enter") return;
							ev.preventDefault();
							onOpen();
						}}
						aria-label={i18n.t("presets:listDialog.openGroupAria", {
							title: group.title ?? group.id,
							defaultValue: "Open group {{title}}",
						})}
						title={i18n.t("presets:listDialog.openGroupHint", {
							title: group.title?.trim() || group.id,
							defaultValue: "{{title}} (double-click to open)",
						})}
					/>
				</div>
				<span className={iconGroupBadgeClass} aria-hidden>
					{memberCount}
				</span>
			</div>
			<div
				className={iconGroupTitleWrapperClass}
				// Issue #753: the title ellipsizes in narrow cells — keep the
				// full name reachable on hover, same as the preset tile.
				title={`${group.title?.trim() || group.id} · ${memberCount}`}
			>
				<div className={iconGroupTitleClass}>
					{group.title?.trim() || group.id}
				</div>
				<div className={iconGroupActionsClass}>
					<IconButton
						variant="default"
						size="xs"
						aria-label={i18n.t("presets:listDialog.editGroup")}
						onClick={(e) => {
							e.stopPropagation();
							onEdit();
						}}
					>
						<Icon icon={Pencil} size={12} />
					</IconButton>
					<IconButton
						variant="default"
						size="xs"
						aria-label={i18n.t("presets:listDialog.deleteGroup")}
						onClick={(e) => {
							e.stopPropagation();
							onDelete();
						}}
					>
						<Icon icon={Trash2} size={12} />
					</IconButton>
				</div>
			</div>
		</div>
	);
}

function IconPresetCard(props: {
	tileAspect: IconTileAspect;
	preset: Preset;
	workspaceLine: string;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
}): JSX.Element {
	const { tileAspect, preset, workspaceLine, onRun, onEdit, onDelete } = props;
	return (
		<div data-preset-id={preset.id} className={iconPresetCardClass}>
			<div
				className={cx(
					iconTileMediaClass(tileAspect),
					widgetSurfaceClass,
					css({ position: "relative" }),
				)}
			>
				<div className={iconPresetButtonInnerClass}>
					<PresetGlyphById
						presetId={preset.id}
						preset={preset}
						boxClass={glyphBoxFlushClass}
						emojiClass={glyphEmojiProminentClass}
						thumbnailListDirectory={siblingThumbnailListDirectory()}
					/>
				</div>
				<Button
					variant="bare"
					uiSize="content"
					className={tileHitAreaClass}
					onClick={() => onRun(preset.id)}
					aria-label={i18n.t("presets:listDialog.runPresetNamed", {
						name: preset.title || preset.id,
					})}
				/>
			</div>
			<div
				className={iconPresetTitleWrapperClass}
				title={`${preset.title || basenamePath(preset.filePath)}\n${sourceLine(preset)}\n${workspaceLine}`}
			>
				<div className={iconPresetTitleClass}>
					{preset.title || basenamePath(preset.filePath)}
				</div>
				<div className={iconGroupActionsClass}>
					<IconButton
						variant="default"
						size="xs"
						aria-label={i18n.t("shared:actions.edit")}
						onClick={(e) => {
							e.stopPropagation();
							void onEdit(preset.id);
						}}
					>
						<Icon icon={Pencil} size={12} />
					</IconButton>
					<IconButton
						variant="default"
						size="xs"
						aria-label={i18n.t("shared:actions.delete")}
						onClick={(e) => {
							e.stopPropagation();
							void onDelete(preset.id);
						}}
					>
						<Icon icon={Trash2} size={12} />
					</IconButton>
				</div>
			</div>
		</div>
	);
}

function IconViewRoot(props: {
	iconRootEntries: Array<
		| { kind: "group"; group: GroupEntry; members: Preset[] }
		| { kind: "preset"; preset: Preset }
	>;
	iconTileAspect: IconTileAspect;
	onOpenGroup: (id: string) => void;
	onGroupEdit: (id: string) => void;
	onGroupDelete: (id: string) => void;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
	summarizeWorkspace: (p: Preset) => string;
}): ReactNode {
	const {
		iconRootEntries,
		iconTileAspect,
		onOpenGroup,
		onGroupEdit,
		onGroupDelete,
		onRun,
		onEdit,
		onDelete,
		summarizeWorkspace,
	} = props;
	if (iconRootEntries.length === 0) {
		return null;
	}
	return (
		<div className={ICON_GRID_CLASS}>
			{iconRootEntries.map((entry) =>
				entry.kind === "group" ? (
					<IconCatalogGroupCard
						key={entry.group.id}
						tileAspect={iconTileAspect}
						group={entry.group}
						memberCount={entry.members.length}
						onOpen={() => onOpenGroup(entry.group.id)}
						onEdit={() => onGroupEdit(entry.group.id)}
						onDelete={() => onGroupDelete(entry.group.id)}
					/>
				) : (
					<IconPresetCard
						key={entry.preset.id}
						tileAspect={iconTileAspect}
						preset={entry.preset}
						workspaceLine={summarizeWorkspace(entry.preset)}
						onRun={onRun}
						onEdit={onEdit}
						onDelete={onDelete}
					/>
				),
			)}
		</div>
	);
}

function IconViewGroup(props: {
	iconBrowseGroup: { group: GroupEntry; members: Preset[] } | undefined;
	iconTileAspect: IconTileAspect;
	onNavigateUp: () => void;
	onRun: (id: string) => void;
	onEdit: (id: string) => void;
	onDelete: (id: string) => void;
	summarizeWorkspace: (p: Preset) => string;
}): ReactNode {
	const {
		iconBrowseGroup,
		iconTileAspect,
		onNavigateUp,
		onRun,
		onEdit,
		onDelete,
		summarizeWorkspace,
	} = props;
	if (!iconBrowseGroup) {
		return null;
	}
	const { group, members } = iconBrowseGroup;
	return (
		<div className={ICON_GRID_CLASS}>
			<IconNavigateUpCard
				tileAspect={iconTileAspect}
				onNavigateUp={onNavigateUp}
				contextLabel={group.title?.trim() || group.id}
			/>
			{members.map((p) => (
				<IconPresetCard
					key={p.id}
					tileAspect={iconTileAspect}
					preset={p}
					workspaceLine={summarizeWorkspace(p)}
					onRun={onRun}
					onEdit={onEdit}
					onDelete={onDelete}
				/>
			))}
		</div>
	);
}

// ── Main component ────────────────────────────────────────────────────────────

/**
 * Load phase of the **local** catalog.
 *
 * `"loaded"` is a distinct terminal phase rather than a return to `"idle"`.
 * Before this change a successful load and a failed load both ended up in a
 * state where the body could render "No matching presets", which is how a
 * gateway failure ended up looking like an empty catalog. The successful
 * terminal state has to be nameable for the body to be able to tell the two
 * apart.
 */
type LoadPhase = "idle" | "reading" | "streaming" | "loaded" | "error";

/**
 * Message for an arbitrary rejection reason. `Promise.allSettled` hands back
 * `unknown`, so every consumer needs this to turn one into something a reader
 * can be shown.
 */
const describeReason = (reason: unknown): string =>
	reason instanceof Error ? reason.message : String(reason);

/** The message of a settled rejection, or `null` when it fulfilled. */
const rejectionMessage = (
	result: PromiseSettledResult<unknown>,
): string | null =>
	result.status === "rejected" ? describeReason(result.reason) : null;

type LoadState = {
	phase: LoadPhase;
	/**
	 * Local catalog read failure. Distinct from "the catalog has no rows":
	 * `null` with `phase === "loaded"` means an empty catalog, non-null means
	 * the rows could not be read at all.
	 */
	presetsError: string | null;
	/** Group catalog read failure. Does not invalidate the preset rows. */
	groupsError: string | null;
	presets: Preset[];
	streamTotal: number;
	groups: readonly GroupEntry[];
	placement: ReadonlyMap<string, readonly string[]>;
	groupPlacement: ReadonlyMap<string, readonly string[]>;
};

type LoadAction =
	| { type: "START_READING" }
	| {
			type: "DATA_LOADED";
			presets: Preset[];
			groups: readonly GroupEntry[];
			placement: ReadonlyMap<string, readonly string[]>;
			groupPlacement: ReadonlyMap<string, readonly string[]>;
			streamTotal: number;
			groupsError: string | null;
	  }
	| { type: "STREAM_APPEND"; presets: Preset[] }
	| { type: "STREAM_DONE" }
	| { type: "ENTRY_DELETED"; id: string }
	| { type: "SET_PRESETS_ERROR"; error: string };

function loadReducer(state: LoadState, action: LoadAction): LoadState {
	switch (action.type) {
		case "START_READING":
			return {
				...state,
				phase: "reading",
				presetsError: null,
				groupsError: null,
				presets: [],
				streamTotal: 0,
			};
		case "DATA_LOADED":
			return {
				...state,
				presets: [],
				groups: action.groups,
				placement: action.placement,
				groupPlacement: action.groupPlacement,
				streamTotal: action.streamTotal,
				groupsError: action.groupsError,
				phase: "streaming",
			};
		case "STREAM_APPEND":
			return { ...state, presets: [...state.presets, ...action.presets] };
		case "STREAM_DONE":
			return { ...state, phase: "loaded" };
		case "ENTRY_DELETED":
			return {
				...state,
				presets: state.presets.filter((preset) => preset.id !== action.id),
				groups: state.groups.filter((group) => group.id !== action.id),
			};
		case "SET_PRESETS_ERROR":
			return { ...state, phase: "error", presetsError: action.error };
	}
}

export function PresetsDialog(): JSX.Element {
	const { requestDelete, deleteConfirmation } = usePresetDeleteConfirm();
	const hostCode = useMemo(() => detectCepHostCode(), []);
	const { close: closeWindow } = useDialogClose({});

	const [filter, setFilter] = useState("");
	const [loadState, dispatchLoad] = useReducer(loadReducer, {
		phase: "idle" as const,
		presetsError: null,
		groupsError: null,
		presets: [] as Preset[],
		streamTotal: 0,
		groups: [] as readonly GroupEntry[],
		placement: new Map() as ReadonlyMap<string, readonly string[]>,
		groupPlacement: new Map() as ReadonlyMap<string, readonly string[]>,
	});
	const {
		phase: loadPhase,
		presetsError: loadError,
		groupsError,
		presets,
		streamTotal,
		groups,
		placement,
		groupPlacement,
	} = loadState;
	// Cloud health is tracked separately from the local catalog state on
	// purpose (Issue #145): the gateway being down is a fact about the online
	// side and must not decide what the local list renders.
	const gatewayHealth = useGatewayHealth();
	const {
		viewMode,
		setViewMode,
		toggleView: toggleViewMode,
	} = useCatalogViewMode();
	const [iconBrowse, setIconBrowse] = useState<
		"root" | { kind: "group"; id: string }
	>("root");
	const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
		() => new Set(),
	);

	const { scale: iconGridScale, hostRef: iconGridHostRef } = useIconGridScale({
		storageKey: ICON_GRID_SCALE_LS_KEY,
		enabled: viewMode === "icons",
	});
	const { aspect: iconTileAspect, setAspect: setIconTileAspect } =
		useTileAspect({
			storageKey: ICON_TILE_ASPECT_LS_KEY,
		});

	const handlersRef = useRef({
		onRun: async (_id: string) => {},
		onEdit: async (_id: string) => {},
		onDelete: (_id: string) => {},
		reload: async () => {},
		clearSearch: () => {},
		pasteSearch: async () => {},
		toggleView: () => {},
		copyId: async (_id: string) => {},
		groupEdit: (_id: string) => {},
		groupDelete: (_id: string) => {},
		closeWindow,
	});

	const fullListRef = useRef<Preset[]>([]);
	const streamTimerRef = useRef<number | null>(null);

	const loadEverything = useCallback(async () => {
		dispatchLoad({ type: "START_READING" });
		fullListRef.current = [];
		// The group catalog and the settings read are settled independently of
		// the preset rows. They used to share one `Promise.all`, so a failure
		// in any of the three wiped the whole body — including the group
		// catalog, which is file-backed and never needed the cloud at all.
		const [presetsResult, groupResult, settingsResult] =
			await Promise.allSettled([
				listPresets(),
				readGroupJson(window),
				readSettings(window),
			]);

		if (presetsResult.status === "rejected") {
			dispatchLoad({
				type: "SET_PRESETS_ERROR",
				error: describeReason(presetsResult.reason),
			});
			return;
		}

		const all = presetsResult.value;
		// A group-catalog failure degrades grouping only; the rows still render.
		const groupFailure = rejectionMessage(groupResult);
		const parsedGroups =
			groupResult.status === "fulfilled"
				? parseGroupFromText(groupResult.value)
				: [];
		const settingsJson =
			settingsResult.status === "fulfilled" ? settingsResult.value : null;

		const { presetLocations, groupLocations } = await buildPlacementHints(
			window,
			settingsJson,
			all,
			parsedGroups,
		).catch((reason: unknown) => {
			// Placement hints are an annotation on each row ("Workspace: ...").
			// Losing them is a degraded read, not a failed catalog read — the
			// rows themselves are already in hand.
			console.warn(
				"preset-list: placement hints unavailable",
				reason instanceof Error ? reason.message : String(reason),
			);
			return {
				presetLocations: new Map<string, readonly string[]>(),
				groupLocations: new Map<string, readonly string[]>(),
			};
		});
		dispatchLoad({
			type: "DATA_LOADED",
			presets: all,
			groups: parsedGroups,
			placement: presetLocations,
			groupPlacement: groupLocations,
			streamTotal: all.length,
			groupsError: groupFailure,
		});
		fullListRef.current = all;
		let offset = 0;
		const step = (): void => {
			const slice = fullListRef.current.slice(offset, offset + CHUNK);
			offset += CHUNK;
			dispatchLoad({ type: "STREAM_APPEND", presets: slice });
			if (offset < fullListRef.current.length) {
				streamTimerRef.current = window.requestAnimationFrame(step);
			} else {
				dispatchLoad({ type: "STREAM_DONE" });
				streamTimerRef.current = null;
			}
		};
		streamTimerRef.current = window.requestAnimationFrame(step);
	}, []);

	useEffect(() => {
		void loadEverything();
		return () => {
			if (
				streamTimerRef.current !== null &&
				streamTimerRef.current !== undefined
			) {
				window.cancelAnimationFrame(streamTimerRef.current);
			}
		};
	}, [loadEverything]);

	const groupedIdSet = useMemo(() => {
		const s = new Set<string>();
		for (const g of groups) {
			for (const raw of g.presetIds) {
				const id = String(raw ?? "").trim();
				if (!id) {
					continue;
				}
				s.add(id);
				const bare = stripKnownIdPrefixes(id);
				if (bare && bare !== id) {
					s.add(bare);
				}
			}
		}
		return s;
	}, [groups]);

	const filteredPresets = useMemo(() => {
		const q = filter.trim();
		return presets.filter((p) => matchesPresetQuery(p, q));
	}, [filter, presets]);

	const filteredPresetMap = useMemo(
		() => new Map(filteredPresets.map((p) => [p.id, p])),
		[filteredPresets],
	);

	const { groupBlocks, ungroupedMembers } = useMemo(() => {
		const blocks: { group: GroupEntry; members: Preset[] }[] = [];
		for (const g of groups) {
			const members = g.presetIds
				.map((raw) => {
					const id = String(raw ?? "").trim();
					if (!id) {
						return undefined;
					}
					const bare = stripKnownIdPrefixes(id);
					return filteredPresetMap.get(id) ?? filteredPresetMap.get(bare);
				})
				.filter((p): p is Preset => Boolean(p));
			if (members.length === 0) {
				continue;
			}
			blocks.push({ group: g, members });
		}
		const ungrouped = filteredPresets.filter((p) => !groupedIdSet.has(p.id));
		return { groupBlocks: blocks, ungroupedMembers: ungrouped };
	}, [filteredPresetMap, filteredPresets, groupedIdSet, groups]);

	const presetParentGroupId = useMemo(() => {
		const m = new Map<string, string>();
		for (const g of groups) {
			for (const raw of g.presetIds) {
				const id = String(raw ?? "").trim();
				if (!id) {
					continue;
				}
				const bare = stripKnownIdPrefixes(id);
				m.set(id, g.id);
				if (bare && bare !== id) {
					m.set(bare, g.id);
				}
			}
		}
		return m;
	}, [groups]);

	const groupsById = useMemo(
		() => new Map(groups.map((g) => [g.id, g])),
		[groups],
	);

	const summarizePresetWorkspace = useCallback(
		(p: Preset) =>
			presetWorkspaceSummary(
				p,
				placement,
				groupPlacement,
				presetParentGroupId,
				groupsById,
			),
		[placement, groupPlacement, presetParentGroupId, groupsById],
	);

	useEffect(() => {
		if (viewMode !== "icons" || iconBrowse === "root") {
			return;
		}
		if (
			iconBrowse.kind === "group" &&
			!groupBlocks.some((b) => b.group.id === iconBrowse.id)
		) {
			setIconBrowse("root");
		}
	}, [viewMode, iconBrowse, groupBlocks]);

	const onRun = useCallback(
		async (id: string) => {
			try {
				const preset = await getPreset(id);
				if (!preset) return;
				await traceExecute(preset, "catalog-list", () =>
					executeWorkspacePresetForWindow(window, hostCode, preset),
				);
			} catch {
				/* status strip shows error via reload */
			}
		},
		[hostCode],
	);

	const onEdit = useCallback(
		async (id: string) => {
			try {
				const isGroup = groups.some((g) => g.id === id);
				if (isGroup) {
					await openPresetEditSurface(window, PRESETS_DIALOG_SURFACE_ID, id);
					return;
				}
				const preset = await getPreset(id);
				if (!preset) {
					return;
				}
				await openPresetEditSurface(window, PRESETS_DIALOG_SURFACE_ID, id);
			} catch (error) {
				console.warn(
					"preset-list: edit failed",
					error instanceof Error ? error.message : String(error),
				);
			}
		},
		[groups],
	);

	const onDelete = useCallback(
		(id: string) => {
			const preset = presets.find((p) => p.id === id);
			const group = groups.find((g) => g.id === id);
			if (!preset && !group) return;

			requestDelete(
				preset?.title ?? group?.title ?? "",
				Boolean(group),
				async () => {
					if (group) {
						await removeGroupEntry(window, id);
					} else {
						await removeLocalPreset(id);
					}
					dispatchLoad({ type: "ENTRY_DELETED", id });
					try {
						await notifyPanelsAfterPresetSave(window, {
							sourceSurfaceId: PRESETS_DIALOG_SURFACE_ID,
							catalogRefIds: [id],
							isDeletion: true,
						});
					} catch (error) {
						console.warn("preset-list: workspace refresh failed", error);
					}
					try {
						await loadEverything();
					} catch (error) {
						console.warn("preset-list: post-delete refresh failed", error);
					}
				},
			);
		},
		[groups, loadEverything, presets, requestDelete],
	);

	const clearSearch = useCallback(() => {
		setFilter("");
	}, []);

	const pasteSearch = useCallback(async () => {
		try {
			const t = await navigator.clipboard.readText();
			setFilter((prev) => `${prev}${t}`);
		} catch {
			/* ignore */
		}
	}, []);

	const copyId = useCallback(async (id: string) => {
		try {
			await navigator.clipboard.writeText(id);
		} catch {
			/* ignore */
		}
	}, []);

	const toggleView = useCallback(() => {
		toggleViewMode();
		setIconBrowse("root");
	}, [toggleViewMode]);

	const groupEdit = useCallback(
		(id: string) => {
			void onEdit(id);
		},
		[onEdit],
	);

	const groupDelete = useCallback(
		(id: string) => {
			void onDelete(id);
		},
		[onDelete],
	);

	useEffect(() => {
		handlersRef.current = {
			onRun,
			onEdit,
			onDelete,
			reload: loadEverything,
			clearSearch,
			pasteSearch,
			toggleView,
			copyId,
			groupEdit,
			groupDelete,
			closeWindow,
		};
	}, [
		onRun,
		onEdit,
		onDelete,
		loadEverything,
		clearSearch,
		pasteSearch,
		toggleView,
		copyId,
		groupEdit,
		groupDelete,
		closeWindow,
	]);

	useEffect(() => {
		const aspectMenu = (): CepMenuPayload["menu"] => {
			/** CEP JSON supports `checkable`/`checked`; keep current choice disabled so only the alternate switches. */
			const squareOn = iconTileAspect === "square";
			const wideOn = iconTileAspect === "wide";
			return [
				{
					id: CTX.iconTileSquare,
					label: i18n.t("contextMenu:presetList.tileShapeSquare"),
					checkable: true,
					checked: squareOn,
					enabled: !squareOn,
				},
				{
					id: CTX.iconTileWide,
					label: i18n.t("contextMenu:presetList.tileShapeWide"),
					checkable: true,
					checked: wideOn,
					enabled: !wideOn,
				},
			];
		};

		const defaultSurfaceMenu = (): CepMenuPayload => {
			const menu: CepMenuPayload["menu"] = [
				{
					id: CTX.bodyReload,
					label: i18n.t("contextMenu:presetList.reloadCatalog"),
				},
			];
			if (viewMode === "icons") {
				menu.push(...aspectMenu());
			}
			return { menu };
		};

		const buildPayload = (event: MouseEvent): CepMenuPayload | null => {
			const t = event.target as Element | null;
			if (!t?.closest?.(`[data-surface-id="${PRESETS_DIALOG_SURFACE_ID}"]`)) {
				return null;
			}
			const presetRow = t.closest?.("[data-preset-id]");
			if (presetRow) {
				const id = presetRow.getAttribute("data-preset-id")?.trim();
				if (!id) {
					return null;
				}
				const enc = encodeURIComponent(id);
				const menu: CepMenuPayload["menu"] = [
					{
						id: CTX.bodyReload,
						label: i18n.t("contextMenu:presetList.reloadList"),
					},
				];
				if (viewMode === "icons") {
					menu.push(...aspectMenu());
					menu.push({ label: "---" });
				}
				menu.push(
					{
						id: `${CTX.run}${enc}`,
						label: i18n.t("contextMenu:preset.run"),
					},
					{
						id: `${CTX.edit}${enc}`,
						label: i18n.t("contextMenu:preset.edit"),
					},
					{
						id: `${CTX.del}${enc}`,
						label: i18n.t("contextMenu:preset.delete"),
					},
					{ label: "---" },
					{
						id: `${CTX.copy}${enc}`,
						label: i18n.t("contextMenu:presetList.copyPresetId"),
					},
				);
				return { menu };
			}
			const groupRow = t.closest?.("[data-preset-group-id]");
			if (groupRow) {
				const gid = groupRow.getAttribute("data-preset-group-id")?.trim();
				if (!gid) {
					return null;
				}
				const enc = encodeURIComponent(gid);
				const menu: CepMenuPayload["menu"] = [
					{
						id: CTX.bodyReload,
						label: i18n.t("contextMenu:presetList.reloadList"),
					},
				];
				if (viewMode === "icons") {
					menu.push(...aspectMenu());
					menu.push({ label: "---" });
				}
				menu.push(
					{
						id: `${CTX.groupEdit}${enc}`,
						label: i18n.t("contextMenu:presetList.editGroup"),
					},
					{
						id: `${CTX.groupDel}${enc}`,
						label: i18n.t("contextMenu:presetList.deleteGroup"),
					},
				);
				return { menu };
			}
			if (viewMode === "icons" && t.closest?.("[data-preset-icon-view-port]")) {
				return {
					menu: [
						{
							id: CTX.bodyReload,
							label: i18n.t("contextMenu:presetList.reloadList"),
						},
						...aspectMenu(),
					],
				};
			}
			if (t.closest?.("[data-preset-list-search]")) {
				return {
					menu: [
						{
							id: CTX.bodyReload,
							label: i18n.t("contextMenu:presetList.reloadList"),
						},
						{ label: "---" },
						{
							id: CTX.searchClear,
							label: i18n.t("contextMenu:presetList.clearSearch"),
						},
						{
							id: CTX.searchPaste,
							label: i18n.t("contextMenu:presetList.pasteIntoSearch"),
						},
					],
				};
			}
			if (t.closest?.("[data-preset-list-toolbar]")) {
				return {
					menu: [
						{
							id: CTX.bodyReload,
							label: i18n.t("contextMenu:presetList.reloadList"),
						},
						{
							id: CTX.toolbarToggle,
							label: i18n.t("contextMenu:presetList.toggleView"),
						},
					],
				};
			}
			if (t.closest?.("header[data-preset-list-chrome]")) {
				return {
					menu: [
						{
							id: CTX.headerClose,
							label: i18n.t("contextMenu:presetList.closeWindow"),
						},
						{
							id: CTX.bodyReload,
							label: i18n.t("contextMenu:presetList.reloadCatalog"),
						},
					],
				};
			}
			return defaultSurfaceMenu();
		};

		const onMenuSelect = (menuId: string): void => {
			const h = handlersRef.current;
			if (menuId === CTX.headerClose) {
				h.closeWindow();
				return;
			}
			if (menuId === CTX.bodyReload) {
				void h.reload();
				return;
			}
			if (menuId === CTX.iconTileSquare) {
				setIconTileAspect("square");
				return;
			}
			if (menuId === CTX.iconTileWide) {
				setIconTileAspect("wide");
				return;
			}
			if (menuId === CTX.searchClear) {
				h.clearSearch();
				return;
			}
			if (menuId === CTX.searchPaste) {
				void h.pasteSearch();
				return;
			}
			if (menuId === CTX.toolbarToggle) {
				h.toggleView();
				return;
			}
			if (menuId.startsWith(CTX.run)) {
				void h.onRun(decodeURIComponent(menuId.slice(CTX.run.length)));
				return;
			}
			if (menuId.startsWith(CTX.edit)) {
				void h.onEdit(decodeURIComponent(menuId.slice(CTX.edit.length)));
				return;
			}
			if (menuId.startsWith(CTX.del)) {
				void h.onDelete(decodeURIComponent(menuId.slice(CTX.del.length)));
				return;
			}
			if (menuId.startsWith(CTX.copy)) {
				void h.copyId(decodeURIComponent(menuId.slice(CTX.copy.length)));
				return;
			}
			if (menuId.startsWith(CTX.groupEdit)) {
				h.groupEdit(decodeURIComponent(menuId.slice(CTX.groupEdit.length)));
				return;
			}
			if (menuId.startsWith(CTX.groupDel)) {
				h.groupDelete(decodeURIComponent(menuId.slice(CTX.groupDel.length)));
			}
		};

		return registerCepJsonContextMenuSurface(PRESETS_DIALOG_SURFACE_ID, {
			buildPayload,
			onMenuSelect,
		});
	}, [viewMode, iconTileAspect, setIconTileAspect]);

	const toggleGroup = useCallback((id: string) => {
		setExpandedGroups((prev) => {
			const n = new Set(prev);
			if (n.has(id)) {
				n.delete(id);
			} else {
				n.add(id);
			}
			return n;
		});
	}, []);

	const visibleCount = useMemo(() => {
		let n = ungroupedMembers.length;
		for (const b of groupBlocks) {
			n += b.members.length;
		}
		return n;
	}, [groupBlocks, ungroupedMembers]);

	const iconRootEntries = useMemo(() => {
		const entries: Array<
			| { kind: "group"; group: GroupEntry; members: Preset[] }
			| { kind: "preset"; preset: Preset }
		> = [];
		for (const b of groupBlocks) {
			entries.push({ kind: "group", group: b.group, members: b.members });
		}
		for (const p of ungroupedMembers) {
			entries.push({ kind: "preset", preset: p });
		}
		return entries;
	}, [groupBlocks, ungroupedMembers]);

	const iconBrowseGroup =
		iconBrowse !== "root" && iconBrowse.kind === "group"
			? groupBlocks.find((b) => b.group.id === iconBrowse.id)
			: undefined;

	/**
	 * Body for the case where no rows are visible.
	 *
	 * The three states a reader must be able to tell apart (Issue #145):
	 *
	 *   - **not read yet / reading** → still loading; no claim about the catalog.
	 *   - **load failed** (`presetsError`) → the catalog could not be read. Says
	 *     so, and offers a retry.
	 *   - **read succeeded, catalog has no rows** → an empty catalog. A
	 *     different sentence from the failure above.
	 *   - **read succeeded, filter matched nothing** → "No matching presets".
	 *     This sentence is reserved for exactly this case; it is never a
	 *     stand-in for "we could not read the catalog".
	 */
	const emptyBody = (): ReactNode => {
		if (loadPhase === "error") {
			return (
				<div className={errorStateClass} role="alert">
					<div className={errorTitleClass}>
						{i18n.t("presets:listDialog.loadFailedTitle")}
					</div>
					{/* Raw parser/storage messages stay available for
					    diagnosis but behind a disclosure — the headline
					    above already carries the user-facing explanation. */}
					<details className={errorDetailsClass}>
						<summary className={errorDetailsSummaryClass}>
							{i18n.t("presets:listDialog.errorDetails")}
						</summary>
						<div className={errorDetailClass}>{loadError}</div>
					</details>
					<Button uiSize="sm" onClick={() => void loadEverything()}>
						{i18n.t("presets:listDialog.tryAgain")}
					</Button>
				</div>
			);
		}
		if (loadPhase === "idle" || loadPhase === "reading") {
			return (
				<div className={emptyBodyFillClass}>
					<p className={emptyStateClass}>
						{i18n.t("presets:listDialog.loadingCatalog")}
					</p>
				</div>
			);
		}
		if (loadPhase !== "loaded") {
			return null;
		}
		if (presets.length === 0) {
			return (
				<div className={emptyCatalogClass}>
					<p className={emptyCatalogTitleClass}>
						{i18n.t("presets:listDialog.emptyCatalog")}
					</p>
					<p className={emptyCatalogHintClass}>
						{i18n.t("presets:listDialog.emptyCatalogHint")}
					</p>
					<Button
						uiSize="sm"
						onClick={() =>
							void openPresetToolSurface(
								window,
								PRESETS_DIALOG_SURFACE_ID,
								"dialog-preset-add",
							)
						}
					>
						{i18n.t("presets:listDialog.addPresets")}
					</Button>
				</div>
			);
		}
		return (
			<div className={emptyBodyFillClass}>
				<p className={emptyStateClass}>
					{i18n.t("presets:listDialog.noMatches")}
				</p>
			</div>
		);
	};

	const cloudNotice =
		// jobs6 (#792): the notice claims the panel is "showing the local
		// catalog" — when the local catalog itself failed to load
		// (`loadPhase === "error"`) that claim directly contradicts the
		// body error, so the strip is suppressed for that state only.
		gatewayHealth.state === "live" || loadPhase === "error" ? null : (
			<p className={cloudNoticeClass} data-preset-list-cloud-notice>
				<span className={css({ fontWeight: "medium", flexShrink: "0" })}>
					{i18n.t("presets:listDialog.cloudOffline")}
				</span>
				<span aria-hidden className={noticeSeparatorClass}>
					·
				</span>
				<span>
					{gatewayHealth.state === "degraded"
						? i18n.t("presets:listDialog.cloudDegradedDetail", {
								message: gatewayHealth.failure.message,
							})
						: i18n.t("presets:listDialog.cloudOfflineDetail")}
				</span>
			</p>
		);

	// A group-catalog read failure degrades grouping only. It is reported next
	// to the cloud note rather than replacing the body, because the preset rows
	// did load.
	const groupsNotice = groupsError ? (
		<p className={cloudNoticeClass} data-preset-list-groups-notice>
			<span className={css({ fontWeight: "medium", flexShrink: "0" })}>
				{i18n.t("presets:listDialog.groupsUnavailable")}
			</span>
			<span aria-hidden className={noticeSeparatorClass}>
				·
			</span>
			<span>
				{i18n.t("presets:listDialog.groupsErrorDetail", {
					error: groupsError,
				})}
			</span>
		</p>
	) : null;

	return (
		<DialogShell
			title={i18n.t("presets:listDialog.title")}
			surfaceId={PRESETS_DIALOG_SURFACE_ID}
			contentClassName={contentClass}
			headerChromeProps={
				{
					"data-preset-list-chrome": "header",
				} as ShellProps["headerChromeProps"]
			}
		>
			{deleteConfirmation}
			<CatalogBrowserShell
				domPrefix="preset-list"
				headerRow={
					<PresetsDialogHeader
						filter={filter}
						onFilterChange={setFilter}
						onReload={() => void loadEverything()}
						loadPhase={loadPhase}
						loadError={loadError}
						streamTotal={streamTotal}
						presetsLength={presets.length}
						visibleCount={visibleCount}
						viewMode={viewMode}
						onViewModeChange={setViewMode}
						onEnterIconView={() => {
							setIconBrowse("root");
						}}
					/>
				}
			>
				{cloudNotice}
				{groupsNotice}
				{viewMode === "list" ? (
					visibleCount === 0 && loadPhase !== "streaming" ? (
						emptyBody()
					) : (
						<PresetListTree
							groupBlocks={groupBlocks}
							ungroupedMembers={ungroupedMembers}
							expandedGroups={expandedGroups}
							groupPlacement={groupPlacement}
							onToggleGroup={toggleGroup}
							summarizeWorkspace={summarizePresetWorkspace}
							onRun={onRun}
							onEdit={onEdit}
							onDelete={onDelete}
						/>
					)
				) : (
					<div
						ref={iconGridHostRef}
						data-preset-icon-view-port
						className={iconViewPortClass}
						style={
							{
								"--preset-icon-cell": `${ICON_CELL_BASE_REM * iconGridScale}rem`,
							} as CSSProperties
						}
						title={i18n.t("presets:listDialog.gridResizeHint")}
					>
						{iconBrowse === "root" ? (
							visibleCount === 0 && loadPhase !== "streaming" ? (
								emptyBody()
							) : (
								<IconViewRoot
									iconRootEntries={iconRootEntries}
									iconTileAspect={iconTileAspect}
									onOpenGroup={(id) => setIconBrowse({ kind: "group", id })}
									onGroupEdit={groupEdit}
									onGroupDelete={groupDelete}
									onRun={onRun}
									onEdit={onEdit}
									onDelete={onDelete}
									summarizeWorkspace={summarizePresetWorkspace}
								/>
							)
						) : (
							<IconViewGroup
								iconBrowseGroup={iconBrowseGroup}
								iconTileAspect={iconTileAspect}
								onNavigateUp={() => setIconBrowse("root")}
								onRun={onRun}
								onEdit={onEdit}
								onDelete={onDelete}
								summarizeWorkspace={summarizePresetWorkspace}
							/>
						)}
					</div>
				)}
			</CatalogBrowserShell>
		</DialogShell>
	);
}
