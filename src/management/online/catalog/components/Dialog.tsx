import {
	Button,
	Checkbox,
	cx,
	heading3Class,
	Icon,
	IconButton,
	Notice,
	SearchField,
} from "@ty-plus/ui";
import {
	FilterX,
	Grid3x3,
	LayoutGrid,
	List,
	LoaderCircle,
	PanelLeftClose,
	PanelLeftOpen,
	RefreshCw,
	Search,
	X,
} from "lucide-react";
import {
	type JSX,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import {
	type CepMenuPayload,
	registerCepJsonContextMenuSurface,
} from "@/management/dialog/popup/context-menu";
import { i18n } from "@/management/i18n/index";
import { DownloadProgressIconButton } from "@/management/online/catalog/components/DownloadProgressIconButton";
import {
	PackageActions,
	PackageStatusNote,
} from "@/management/online/catalog/components/PackageActions";
import { gatewayRetryAffordance } from "@/management/online/catalog/download/gateway-retry";
import type { DownloadProgress } from "@/management/online/catalog/operations";
import {
	CatalogDownloadOutcomeUnknownError,
	downloadAndInstallPreset,
	searchCatalog,
	syncCatalog,
} from "@/management/online/catalog/operations";
import { sanitizeOnlineErrorMessage } from "@/management/online/catalog/sanitize-error";
import {
	type CatalogPackageController,
	isCatalogPackageEntry,
	useCatalogPackages,
} from "@/management/online/catalog/usePackages";
import type { PresetSearchItem } from "@/management/online/contract";
import {
	readGatewayHealth,
	subscribeGatewayHealth,
} from "@/management/online/runtimeGatewayHealth";
import type { GatewayBootFailureReason } from "@/management/panel/startup/cloudGatewayBoot";
import { tryGetDataServices } from "@/management/workspace/core/services";
import { notifyPanelsAfterPresetSave } from "@/management/workspace/placement/disk/notifyPanelsAfterPresetSave";
import { css } from "@/styled-system/css";

const CATALOG_LIMIT = 50;

// Thumb
const thumbWrapperBaseClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	overflow: "hidden",
	backgroundColor: "surface.widget",
});
const thumbSizeGalleryClass = css({
	width: "full",
	aspectRatio: "square",
});
const thumbSizeListClass = css({
	width: "12",
	height: "12",
	flexShrink: 0,
});
const thumbSizeCardClass = css({
	width: "full",
	height: "full",
});
const thumbImageClass = css({
	width: "full",
	height: "full",
	objectFit: "cover",
});
const thumbInitialsClass = css({
	fontSize: "sm",
	fontWeight: "medium",
	textTransform: "uppercase",
	letterSpacing: "wider",
	color: "text.muted",
});

// Category badge
const categoryBadgeClass = css({
	display: "inline-block",
	paddingInline: "1.5",
	paddingBlock: "0.5",
	fontSize: "xs",
	borderRadius: "sm",
	backgroundColor: "surface.panel",
	color: "text.muted",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
});

// Gallery card
const galleryCardClass = css({
	display: "flex",
	flexDirection: "column",
	borderRadius: "sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.panel",
	overflow: "hidden",
	transitionProperty: "color, background-color, border-color",
	_hover: { backgroundColor: "surface.overlay" },
});
const galleryThumbWrapClass = css({
	position: "relative",
	width: "full",
	aspectRatio: "square",
	flexShrink: 0,
});
const galleryInfoClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "1",
	minWidth: 0,
	minHeight: 0,
	paddingInline: "2",
	paddingBlock: "1.5",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
});
const galleryInfoHeaderClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
	gap: "1",
	minWidth: 0,
});
const galleryTitleClass = css({
	fontSize: "xs",
	fontWeight: "semibold",
	color: "text.primary",
	lineHeight: "tight",
	// Issue #767: a single-line `truncate` clipped card titles to
	// "Glow Esse..." because the download/notion actions own the rest of
	// the header row. Two clamped lines keep the full title readable at
	// every gallery zoom level.
	lineClamp: 2,
	// jobs6 (#792): reserve the two-line box even when the title fits on
	// one line, so every card's description starts at the same offset —
	// a wrapped title no longer drops its description below the
	// neighbors' baseline. xs(12px) × tight(1.25) × 2 lines = 30px.
	minHeight: "7.5",
	flex: "1",
	minWidth: 0,
});
const galleryDescriptionClass = css({
	// jobs6 (#792): `2xs` resolves to 0.5rem (8px) — below the legibility
	// floor for secondary copy. `xs` (12px) keeps the description
	// subordinate to the title without going unreadable at gallery zoom.
	fontSize: "xs",
	color: "text.muted",
	lineHeight: "relaxed",
	lineClamp: 2,
});
const galleryActionsClass = css({
	display: "flex",
	alignItems: "center",
	gap: "0.5",
});
const iconSquareSmallClass = css({
	height: "6",
	width: "6",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
});

// Card item
const itemCardClass = css({
	display: "flex",
	borderRadius: "sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.panel",
	overflow: "hidden",
	transitionProperty: "color, background-color, border-color",
	_hover: { backgroundColor: "surface.overlay" },
});
const itemThumbClass = css({
	// jobs6 (#792): the 96px (24) thumb forced every card row to ~100px
	// for ~50px of text, leaving most of the results area empty. 64px
	// (16) still reads as a preview and lets ~40% more rows fit.
	width: "16",
	height: "16",
	flexShrink: 0,
});
const itemBodyClass = css({
	display: "flex",
	flexDirection: "column",
	flex: "1",
	minWidth: 0,
	padding: "2",
	gap: "1",
});
const itemHeaderClass = css({
	display: "flex",
	alignItems: "flex-start",
	justifyContent: "space-between",
	gap: "2",
	minWidth: 0,
	// jobs6 (#792): `flex: 1` let this row absorb the card's spare height,
	// pinning the description row to the card bottom and leaving a large
	// dead gap under the title. The body now packs top-down; the thumb
	// owns the row height.
});
const itemTitleClass = css({
	fontSize: "sm",
	fontWeight: "semibold",
	color: "text.primary",
	lineHeight: "tight",
	truncate: true,
	flex: "1",
});
const itemDescriptionRowClass = css({
	display: "flex",
	alignItems: "flex-start",
	gap: "2",
	flex: "1",
	minHeight: 0,
});
const itemDescriptionClass = css({
	fontSize: "xs",
	color: "text.muted",
	lineHeight: "relaxed",
	lineClamp: 2,
	flex: "1",
});
const itemActionsClass = css({
	display: "flex",
	alignItems: "center",
	flexShrink: 0,
	gap: "1",
});
const borderedButtonClass = css({
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
});

// Empty state
const emptyStateClass = css({
	display: "flex",
	flexDirection: "column",
	alignItems: "center",
	justifyContent: "center",
	flex: "1",
	padding: "8",
	gap: "3",
});
const emptyStateTextClass = css({
	fontSize: "sm",
	color: "text.muted",
});

// View mode toggle
const viewModeFieldsetClass = css({
	margin: "0",
	display: "flex",
	height: "7",
	flexShrink: 0,
	overflow: "hidden",
	borderRadius: "shell-sm",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.default",
	backgroundColor: "surface.panel",
	padding: "px",
});
const viewModeBtnBaseClass = css({
	height: "full",
	minHeight: 0,
	width: "7",
	flexShrink: 0,
	borderRadius: "none",
	borderWidth: 0,
	padding: "0",
});
const viewModeDividerClass = css({
	width: "px",
	flexShrink: 0,
	alignSelf: "stretch",
	backgroundColor: "border.default",
});

// Side panel
const sidePanelClass = css({
	width: "56",
	flexShrink: 0,
	borderRightWidth: "hairline",
	borderRightStyle: "solid",
	borderRightColor: "border.default",
	display: "flex",
	flexDirection: "column",
	overflow: "hidden",
});
const sidePanelHeaderRowClass = css({
	display: "flex",
	alignItems: "center",
	gap: "2",
	paddingInline: "3",
	paddingBlock: "2",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
});
const sidePanelSectionClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "1",
	paddingInline: "3",
	paddingBlock: "2",
});
const sidePanelSectionHeaderClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
});
const sidePanelSectionTitleClass = css({
	fontSize: "sm",
	color: "text.muted",
	textTransform: "uppercase",
	letterSpacing: "wider",
});
const sidePanelCategoryListClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5",
});
const sidePanelCategoryBtnBaseClass = css({
	position: "relative",
	textAlign: "left",
	fontSize: "sm",
	paddingInline: "2",
	paddingBlock: "1",
	borderRadius: "sm",
	transitionProperty: "color, background-color, border-color",
});
const sidePanelCategoryBtnActiveClass = css({
	backgroundColor: "surface.widget",
	color: "text.primary",
});
const sidePanelCategoryBtnInactiveClass = css({
	color: "text.muted",
	_hover: {
		backgroundColor: "surface.overlay",
		color: "text.primary",
	},
});
const sidePanelCategoryBtnTruncateClass = css({ truncate: true });
/**
 * Full-row click target overlaid on a category filter surface. The row div
 * owns the active/inactive treatment; this bare Button only provides
 * semantics, the shared focus ring and the disabled treatment.
 */
const sidePanelCategoryHitAreaClass = css({
	position: "absolute",
	inset: "0",
	_focusVisible: {
		boxShadow: "var(--color-focus-ring)",
	},
});

const sidePanelTagSectionClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "1",
	paddingInline: "3",
	paddingBlock: "2",
	// jobs6 (#792): the last visible tag row sat flush against the
	// clear-filters divider; a deeper bottom inset restores breathing room.
	paddingBottom: "3",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.default",
	flex: "1",
	minHeight: 0,
	overflow: "auto",
});
const sidePanelTagHeaderClass = css({
	display: "flex",
	gap: "2",
});
const sidePanelTagListClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5",
});
const sidePanelTagLabelBaseClass = css({
	display: "flex",
	alignItems: "center",
	gap: "2",
	fontSize: "sm",
	paddingInline: "2",
	paddingBlock: "1",
	borderRadius: "sm",
	transitionProperty: "color, background-color, border-color",
	cursor: "pointer",
});
const sidePanelTagLabelActiveClass = css({
	backgroundColor: "surface.widget",
	color: "text.primary",
});
const sidePanelTagLabelInactiveClass = css({
	color: "text.muted",
	_hover: { backgroundColor: "surface.overlay" },
});
const sidePanelTagTextClass = css({ truncate: true });
const sidePanelClearRowClass = css({
	paddingInline: "3",
	paddingBlock: "2",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.default",
});
const sidePanelClearBtnFullClass = css({ width: "full" });
const sidePanelClearLabelClass = css({
	marginLeft: "1",
	fontSize: "xs",
});

// List table
const listTableWrapperClass = css({
	display: "flex",
	flexDirection: "column",
	minHeight: 0,
	flex: "1",
	overflow: "auto",
});
const listTableClass = css({
	width: "full",
	borderCollapse: "collapse",
});
const listTableHeaderClass = css({
	position: "sticky",
	top: 0,
	zIndex: "var(--ty-z-overlay)",
	backgroundColor: "surface.panel",
});
const listTableHeaderCellClass = css({
	paddingInline: "2",
	paddingBlock: "2",
	textAlign: "left",
	fontSize: "xs",
	textTransform: "uppercase",
	letterSpacing: "wider",
	color: "text.muted",
	fontWeight: "medium",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
});
const listTableThumbHeaderClass = css({
	width: "12",
	paddingInline: "2",
	paddingBlock: "2",
	textAlign: "left",
	fontSize: "xs",
	textTransform: "uppercase",
	letterSpacing: "wider",
	color: "text.muted",
	fontWeight: "medium",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
});
const listTableActionsHeaderClass = css({
	width: "32",
	paddingInline: "2",
	paddingBlock: "2",
	textAlign: "right",
	fontSize: "xs",
	textTransform: "uppercase",
	letterSpacing: "wider",
	color: "text.muted",
	fontWeight: "medium",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
});
const listTableRowClass = css({
	_hover: { backgroundColor: "surface.overlay" },
});
const listTableCellClass = css({
	paddingInline: "2",
	paddingBlock: "2",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
	verticalAlign: "middle",
});
const listTableInfoColumnClass = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5",
	minWidth: 0,
});
const listTablePrimaryTextClass = css({
	fontSize: "sm",
	color: "text.primary",
	truncate: true,
});
const listTableSecondaryTextClass = css({
	fontSize: "xs",
	color: "text.muted",
	truncate: true,
});
const listTableMutedClass = css({ color: "text.muted" });
const listTableActionsClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "flex-end",
	gap: "1",
});

// Footer
const footerClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
	gap: "2",
	paddingInline: "4",
	paddingBlock: "1.5",
	flexShrink: 0,
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.default",
});
const footerTextClass = css({
	fontSize: "xs",
	color: "text.muted",
});
const footerZoomTextClass = css({
	// jobs6 (#792): `2xs` is 8px — below the legibility floor; match the
	// counter's `xs`.
	fontSize: "xs",
	color: "text.muted",
});

// Main preset library
const presetLibraryClass = css({
	display: "flex",
	flexDirection: "row",
	height: "full",
	minHeight: 0,
	backgroundColor: "surface.dialog",
});
const mainContentClass = css({
	display: "flex",
	flexDirection: "column",
	flex: "1",
	minWidth: 0,
	minHeight: 0,
});
const headerRowClass = css({
	display: "flex",
	alignItems: "center",
	gap: "2",
	paddingInline: "4",
	paddingBlock: "2",
	flexShrink: 0,
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
});
const headerSpacerClass = css({
	marginLeft: "auto",
	display: "flex",
	alignItems: "center",
	gap: "1",
});
const spinningClass = css({ animation: "spin" });
const searchRowClass = css({
	display: "flex",
	alignItems: "center",
	gap: "2",
	paddingInline: "4",
	paddingBlock: "2",
	flexShrink: 0,
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.default",
});
const searchRowInputWrapperClass = css({
	flex: "1",
	minWidth: 0,
	height: "7",
});
const searchFieldFullClass = css({
	width: "full",
	height: "full",
});
const searchInputLgClass = css({ fontSize: "sm" });
const resultsAreaClass = css({
	display: "flex",
	flexDirection: "column",
	minHeight: 0,
	flex: "1",
	overflow: "auto",
	paddingInline: "4",
	paddingBlock: "3",
	gap: "2",
});
const gridGalleryClass = css({ display: "grid", gap: "2" });
const gridCardsClass = css({ display: "grid", gap: "2" });

function categoryBtnClass(active: boolean, truncate = false): string {
	return cx(
		sidePanelCategoryBtnBaseClass,
		active
			? sidePanelCategoryBtnActiveClass
			: sidePanelCategoryBtnInactiveClass,
		truncate && sidePanelCategoryBtnTruncateClass,
	);
}

function tagLabelClass(active: boolean): string {
	return cx(
		sidePanelTagLabelBaseClass,
		active ? sidePanelTagLabelActiveClass : sidePanelTagLabelInactiveClass,
	);
}

function thumbSizeClass(size: "gallery" | "list" | "card"): string {
	if (size === "gallery") return thumbSizeGalleryClass;
	if (size === "list") return thumbSizeListClass;
	return thumbSizeCardClass;
}

type ViewMode = "gallery" | "list" | "cards";

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

const CTX = {
	headerClose: "ty.ctx.online-preset-library.header.close",
	bodyReload: "ty.ctx.online-preset-library.body.reload",
	sidePanelToggle: "ty.ctx.online-preset-library.sidepanel.toggle",
	viewGallery: "ty.ctx.online-preset-library.view.gallery",
	viewCards: "ty.ctx.online-preset-library.view.cards",
	viewList: "ty.ctx.online-preset-library.view.list",
	tagClearAll: "ty.ctx.online-preset-library.tag.clear-all",
	categoryClear: "ty.ctx.online-preset-library.category.clear",
	searchClear: "ty.ctx.online-preset-library.search.clear",
	clearAllFilters: "ty.ctx.online-preset-library.clear-all",
	itemDownload: "ty.ctx.online-preset-library.item.download",
	itemImport: "ty.ctx.online-preset-library.item.import",
} as const;

function initialsFromName(name: string): string {
	const t = name.trim();
	if (!t) {
		return "?";
	}
	const parts = t.split(/\s+/).filter(Boolean);
	if (parts.length >= 2) {
		const a = parts[0]?.[0] ?? "";
		const b = parts[1]?.[0] ?? "";
		return `${a}${b}`.toUpperCase().slice(0, 2);
	}
	return t.slice(0, 2).toUpperCase();
}

function PresetMarketThumb(props: {
	item: PresetSearchItem;
	size: "gallery" | "list" | "card";
}) {
	const { item, size } = props;
	const src = item.thumbnailUrl?.trim();
	const [imgFailed, setImgFailed] = useState(false);
	const safeSrc = (() => {
		if (!src) return undefined;
		try {
			return new URL(src).protocol === "https:" ? src : undefined;
		} catch {
			return undefined;
		}
	})();
	const showImg = Boolean(safeSrc) && !imgFailed;

	return (
		<div
			className={cx(thumbWrapperBaseClass, thumbSizeClass(size))}
			data-ws-preset-thumb={item.presetId}
			aria-hidden
		>
			{showImg ? (
				<img
					className={thumbImageClass}
					src={safeSrc}
					alt=""
					loading="lazy"
					decoding="async"
					referrerPolicy="no-referrer"
					onError={() => setImgFailed(true)}
				/>
			) : (
				<span className={thumbInitialsClass}>
					{initialsFromName(item.name)}
				</span>
			)}
		</div>
	);
}

function CategoryBadge(props: { category: string }) {
	return <span className={categoryBadgeClass}>{props.category}</span>;
}

/**
 * Issue #1014: row actions for one catalog item. ADR-0009 package rows
 * (`script` / `plugin` / `footage`) get install-state badge +
 * install/update/uninstall controls backed by `online.package.*`; every
 * other row keeps the legacy preset download button.
 */
function CatalogItemActions(props: {
	item: PresetSearchItem;
	packageController: CatalogPackageController;
	downloadingId: string | null;
	downloadState: {
		stage: DownloadProgress["stage"];
		bytesLoaded?: number;
		bytesTotal?: number;
	} | null;
	completedId: string | null;
	isDownloaded?: boolean;
	iconSize: number;
	buttonClassName?: string;
	onDownload: () => void;
}): JSX.Element {
	const {
		item,
		packageController,
		downloadingId,
		downloadState,
		completedId,
		isDownloaded,
		iconSize,
		buttonClassName,
		onDownload,
	} = props;
	if (isCatalogPackageEntry(item)) {
		return (
			<PackageActions
				item={item}
				controller={packageController}
				iconSize={iconSize}
				className={buttonClassName}
			/>
		);
	}
	const isDownloading =
		downloadingId === item.presetId && downloadState !== null;
	return (
		<DownloadProgressIconButton
			iconSize={iconSize}
			onClick={onDownload}
			isDownloaded={isDownloaded}
			isComplete={completedId === item.presetId}
			stage={isDownloading ? downloadState?.stage : undefined}
			bytesLoaded={isDownloading ? downloadState?.bytesLoaded : undefined}
			bytesTotal={isDownloading ? downloadState?.bytesTotal : undefined}
			className={buttonClassName}
		/>
	);
}

function GalleryCard(props: {
	item: PresetSearchItem;
	packageController: CatalogPackageController;
	downloadingId: string | null;
	downloadState: {
		stage: DownloadProgress["stage"];
		bytesLoaded?: number;
		bytesTotal?: number;
	} | null;
	completedId: string | null;
	onDownload: () => void;
	isDownloaded?: boolean;
	onMouseEnter?: () => void;
	onMouseLeave?: () => void;
}) {
	const {
		item,
		packageController,
		downloadingId,
		downloadState,
		completedId,
		onDownload,
		isDownloaded,
	} = props;
	const hasDescription = Boolean(item.description);
	return (
		<article
			className={galleryCardClass}
			data-ws-preset-card={item.presetId}
			onMouseEnter={props.onMouseEnter}
			onMouseLeave={props.onMouseLeave}
		>
			{/* Thumbnail — fully visible; metadata lives in the in-flow
			    footer below so the artwork is never occluded. */}
			<div className={galleryThumbWrapClass}>
				<PresetMarketThumb item={item} size="gallery" />
			</div>
			<div className={galleryInfoClass}>
				<div className={galleryInfoHeaderClass}>
					<h3 className={galleryTitleClass}>{item.name}</h3>
					<div className={galleryActionsClass}>
						{/* jobs6 (#792): the download action is pinned rightmost
						    so its slot does not shift left on neighboring cards. */}
						<CatalogItemActions
							item={item}
							packageController={packageController}
							downloadingId={downloadingId}
							downloadState={downloadState}
							completedId={completedId}
							isDownloaded={isDownloaded}
							iconSize={9}
							buttonClassName={iconSquareSmallClass}
							onDownload={onDownload}
						/>
					</div>
				</div>
				{hasDescription ? (
					<p className={galleryDescriptionClass}>{item.description}</p>
				) : null}
				<PackageStatusNote item={item} controller={packageController} />
			</div>
		</article>
	);
}

function CardItem(props: {
	item: PresetSearchItem;
	packageController: CatalogPackageController;
	downloadingId: string | null;
	downloadState: {
		stage: DownloadProgress["stage"];
		bytesLoaded?: number;
		bytesTotal?: number;
	} | null;
	completedId: string | null;
	onDownload: () => void;
	isDownloaded?: boolean;
	onMouseEnter?: () => void;
	onMouseLeave?: () => void;
}) {
	const {
		item,
		packageController,
		downloadingId,
		downloadState,
		completedId,
		onDownload,
		isDownloaded,
	} = props;
	return (
		<article
			className={itemCardClass}
			data-ws-preset-card={item.presetId}
			onMouseEnter={props.onMouseEnter}
			onMouseLeave={props.onMouseLeave}
		>
			{/* Thumbnail left */}
			<div className={itemThumbClass}>
				<PresetMarketThumb item={item} size="card" />
			</div>
			{/* Info + actions right */}
			<div className={itemBodyClass}>
				<div className={itemHeaderClass}>
					<h3 className={itemTitleClass}>{item.name}</h3>
					{item.category ? <CategoryBadge category={item.category} /> : null}
				</div>
				<div className={itemDescriptionRowClass}>
					<p className={itemDescriptionClass}>{item.description ?? ""}</p>
					<div className={itemActionsClass}>
						{/* jobs6 (#792): download pinned rightmost (see GalleryCard). */}
						<CatalogItemActions
							item={item}
							packageController={packageController}
							downloadingId={downloadingId}
							downloadState={downloadState}
							completedId={completedId}
							isDownloaded={isDownloaded}
							iconSize={10}
							buttonClassName={borderedButtonClass}
							onDownload={onDownload}
						/>
					</div>
				</div>
				<PackageStatusNote item={item} controller={packageController} />
			</div>
		</article>
	);
}

// ── Extracted sub-components ──────────────────────────────────────────────────

function EmptyState(props: {
	loading: boolean;
	catalogLength: number;
	filteredLength: number;
	onRefresh: () => void;
	onClearFilters: () => void;
	disconnected?: boolean;
	disconnectedReason?: string;
	disconnectedReasonTag?: GatewayBootFailureReason;
}): JSX.Element | null {
	const {
		loading,
		catalogLength,
		filteredLength,
		onRefresh,
		onClearFilters,
		disconnected,
		disconnectedReason,
		disconnectedReasonTag,
	} = props;
	if (loading) {
		// jobs6 (#792): a bare `null` left the results area completely
		// blank during the catalog fetch — indistinguishable from an
		// empty catalog. Show a muted loading label instead (no
		// `data-online-preset-empty` marker: this is not an empty state).
		return (
			<div className={emptyStateClass} data-online-preset-loading>
				<p className={emptyStateTextClass}>{i18n.t("shared:app.loading")}</p>
			</div>
		);
	}
	if (disconnected) {
		const retry = gatewayRetryAffordance(disconnectedReasonTag);
		return (
			<div
				className={emptyStateClass}
				data-online-preset-empty
				data-gateway-boot-reason={disconnectedReasonTag ?? ""}
			>
				<p className={emptyStateTextClass}>
					{i18n.t("online:catalog.emptyUnavailable")}
				</p>
				{disconnectedReason ? (
					<p className={emptyStateTextClass}>{disconnectedReason}</p>
				) : null}
				{/* Issue #767: a bare icon button gave no visible affordance —
				    the empty-state action carries its label. */}
				<Button
					variant="outline"
					uiSize="sm"
					title={retry.title}
					disabled={retry.disabled}
					onClick={onRefresh}
				>
					<RefreshCw size={16} /> {i18n.t("online:catalog.refreshCatalog")}
				</Button>
			</div>
		);
	}
	if (catalogLength === 0) {
		return (
			<div className={emptyStateClass} data-online-preset-empty>
				<p className={emptyStateTextClass}>
					{i18n.t("online:catalog.emptyNoCatalog")}
				</p>
				<Button
					variant="outline"
					uiSize="sm"
					title={i18n.t("online:catalog.refreshCatalog")}
					onClick={onRefresh}
				>
					<RefreshCw size={16} /> {i18n.t("online:catalog.refreshCatalog")}
				</Button>
			</div>
		);
	}
	if (filteredLength === 0) {
		return (
			<div className={emptyStateClass} data-online-preset-empty>
				<p className={emptyStateTextClass}>
					{i18n.t("online:catalog.emptyNoMatch")}
				</p>
				<Button
					variant="outline"
					uiSize="sm"
					title={i18n.t("online:catalog.clearAllFilters")}
					onClick={onClearFilters}
				>
					<FilterX size={16} /> {i18n.t("online:catalog.clearAllFilters")}
				</Button>
			</div>
		);
	}
	return null;
}

function ViewModeToggle(props: {
	mode: ViewMode;
	onModeChange: (mode: ViewMode) => void;
}): JSX.Element {
	const { mode, onModeChange } = props;
	return (
		<fieldset className={viewModeFieldsetClass}>
			<legend className={css({ srOnly: true })}>
				{i18n.t("online:catalog.viewMode")}
			</legend>
			<IconButton
				variant="ghost"
				size="sm"
				type="button"
				active={mode === "gallery"}
				aria-pressed={mode === "gallery"}
				aria-label={i18n.t("online:catalog.viewGallery")}
				title={i18n.t("online:catalog.viewGalleryTitle")}
				className={viewModeBtnBaseClass}
				onClick={() => onModeChange("gallery")}
			>
				<Icon icon={Grid3x3} size={12} />
			</IconButton>
			<div className={viewModeDividerClass} aria-hidden />
			<IconButton
				variant="ghost"
				size="sm"
				type="button"
				active={mode === "cards"}
				aria-pressed={mode === "cards"}
				aria-label={i18n.t("online:catalog.viewCards")}
				title={i18n.t("online:catalog.viewCardsLabel")}
				className={viewModeBtnBaseClass}
				onClick={() => onModeChange("cards")}
			>
				<Icon icon={LayoutGrid} size={12} />
			</IconButton>
			<div className={viewModeDividerClass} aria-hidden />
			<IconButton
				variant="ghost"
				size="sm"
				type="button"
				active={mode === "list"}
				aria-pressed={mode === "list"}
				aria-label={i18n.t("online:catalog.viewList")}
				title={i18n.t("online:catalog.viewListLabel")}
				className={viewModeBtnBaseClass}
				onClick={() => onModeChange("list")}
			>
				<Icon icon={List} size={12} />
			</IconButton>
		</fieldset>
	);
}

function SidePanel(props: {
	showSidePanel: boolean;
	/** Whether the toolbar search query is non-empty (query itself is owned
	 *  by the main content area; the panel only needs it for the
	 *  clear-all-filters affordance). */
	hasActiveQuery: boolean;
	categories: string[];
	selectedCategory: string;
	allTags: string[];
	selectedTags: Set<string>;
	onTogglePanel: () => void;
	onCategoryChange: (cat: string) => void;
	onTagToggle: (tag: string) => void;
	onClearAllTags: () => void;
	onClearFilters: () => void;
}): JSX.Element | null {
	const {
		showSidePanel,
		hasActiveQuery,
		categories,
		selectedCategory,
		allTags,
		selectedTags,
		onTogglePanel,
		onCategoryChange,
		onTagToggle,
		onClearAllTags,
		onClearFilters,
	} = props;

	const tagCheckboxIdPrefix = useId();

	if (!showSidePanel) return null;

	const hasFilters = Boolean(
		hasActiveQuery || selectedCategory || selectedTags.size > 0,
	);

	return (
		<aside className={sidePanelClass}>
			{/* Side panel header with toggle. Text search lives in the main
			    toolbar search row — the panel only owns filter facets. */}
			<div className={sidePanelHeaderRowClass}>
				<IconButton
					size="sm"
					variant="ghost"
					title={i18n.t("online:catalog.hideFilters")}
					onClick={onTogglePanel}
				>
					<Icon icon={PanelLeftClose} size={12} />
				</IconButton>
			</div>

			{/* Category filter */}
			<div className={sidePanelSectionClass}>
				<div className={sidePanelSectionHeaderClass}>
					<span className={sidePanelSectionTitleClass}>
						{i18n.t("online:catalog.category")}
					</span>
					<Button
						variant="ghost"
						uiSize="sm"
						disabled={!selectedCategory}
						onClick={() => onCategoryChange("")}
					>
						{i18n.t("online:catalog.clear")}
					</Button>
				</div>
				<div className={sidePanelCategoryListClass}>
					<div className={categoryBtnClass(selectedCategory === "")}>
						{i18n.t("online:catalog.allCategories")}
						<Button
							variant="bare"
							uiSize="content"
							className={sidePanelCategoryHitAreaClass}
							onClick={() => onCategoryChange("")}
						/>
					</div>
					{categories.map((cat) => (
						<div
							key={cat}
							className={categoryBtnClass(selectedCategory === cat, true)}
						>
							{cat}
							<Button
								variant="bare"
								uiSize="content"
								className={sidePanelCategoryHitAreaClass}
								onClick={() => onCategoryChange(cat)}
							/>
						</div>
					))}
				</div>
			</div>

			{/* Tags filter - checkbox list */}
			{allTags.length > 0 && (
				<div className={sidePanelTagSectionClass}>
					<div className={sidePanelSectionHeaderClass}>
						<span className={sidePanelSectionTitleClass}>
							{i18n.t("online:catalog.tags")}
						</span>
						<div className={sidePanelTagHeaderClass}>
							<Button
								variant="ghost"
								uiSize="sm"
								disabled={selectedTags.size === 0}
								onClick={onClearAllTags}
							>
								{i18n.t("online:catalog.clear")}
							</Button>
						</div>
					</div>
					<div className={sidePanelTagListClass}>
						{allTags.map((tag, index) => {
							const checkboxId = `${tagCheckboxIdPrefix}-${index}`;
							return (
								<label
									key={tag}
									htmlFor={checkboxId}
									className={tagLabelClass(selectedTags.has(tag))}
								>
									<Checkbox
										id={checkboxId}
										uiSize="sm"
										checked={selectedTags.has(tag)}
										onChange={() => onTagToggle(tag)}
									/>
									<span className={sidePanelTagTextClass}>{tag}</span>
								</label>
							);
						})}
					</div>
				</div>
			)}

			{/* Clear filters */}
			{hasFilters && (
				<div className={sidePanelClearRowClass}>
					<Button
						variant="ghost"
						uiSize="sm"
						onClick={onClearFilters}
						className={sidePanelClearBtnFullClass}
					>
						<Icon icon={X} size={12} />
						<span className={sidePanelClearLabelClass}>
							{i18n.t("online:catalog.clearAll")}
						</span>
					</Button>
				</div>
			)}
		</aside>
	);
}

function ListTableView(props: {
	filtered: PresetSearchItem[];
	packageController: CatalogPackageController;
	downloadingId: string | null;
	downloadState: {
		stage: DownloadProgress["stage"];
		bytesLoaded?: number;
		bytesTotal?: number;
	} | null;
	completedId: string | null;
	downloadedPresetIds: Set<string>;
	onDownload: (presetId: string) => void;
	onMouseEnter: (id: string) => void;
	onMouseLeave: () => void;
}): JSX.Element {
	const {
		filtered,
		packageController,
		downloadingId,
		downloadState,
		completedId,
		downloadedPresetIds,
		onDownload,
		onMouseEnter,
		onMouseLeave,
	} = props;
	return (
		<div className={listTableWrapperClass}>
			<table className={listTableClass}>
				<thead className={listTableHeaderClass}>
					<tr>
						<th className={listTableThumbHeaderClass}>
							{i18n.t("online:catalog.tableThumb")}
						</th>
						<th className={listTableHeaderCellClass}>
							{i18n.t("online:catalog.tableNameId")}
						</th>
						<th className={listTableHeaderCellClass}>
							{i18n.t("online:catalog.category")}
						</th>
						<th className={listTableActionsHeaderClass}>
							{i18n.t("online:catalog.tableActions")}
						</th>
					</tr>
				</thead>
				<tbody>
					{filtered.map((item) => (
						<tr
							key={item.presetId}
							className={listTableRowClass}
							onMouseEnter={() => onMouseEnter(item.presetId)}
							onMouseLeave={onMouseLeave}
						>
							<td className={listTableCellClass}>
								<PresetMarketThumb item={item} size="list" />
							</td>
							<td className={listTableCellClass}>
								<div className={listTableInfoColumnClass}>
									<span className={listTablePrimaryTextClass}>{item.name}</span>
									<span className={listTableSecondaryTextClass}>
										{item.presetId}
									</span>
									<PackageStatusNote
										item={item}
										controller={packageController}
									/>
								</div>
							</td>
							<td className={listTableCellClass}>
								{item.category ? (
									<CategoryBadge category={item.category} />
								) : (
									<span className={listTableMutedClass}>—</span>
								)}
							</td>
							<td className={listTableCellClass}>
								<div className={listTableActionsClass}>
									{/* jobs6 (#792): download pinned rightmost (see GalleryCard). */}
									<CatalogItemActions
										item={item}
										packageController={packageController}
										downloadingId={downloadingId}
										downloadState={downloadState}
										completedId={completedId}
										isDownloaded={downloadedPresetIds.has(item.presetId)}
										iconSize={10}
										buttonClassName={borderedButtonClass}
										onDownload={() => void onDownload(item.presetId)}
									/>
								</div>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function LibraryFooter({
	filtered,
	catalog,
	mode,
	scale,
}: {
	filtered: number;
	catalog: number;
	mode: string;
	scale: number;
}): JSX.Element {
	return (
		<div className={footerClass}>
			<span className={footerTextClass}>
				{i18n.t("online:catalog.footerCount", {
					filtered,
					catalog,
				})}
			</span>
			{/* Issue #767: the zoom hint only matters while a zoomable gallery
			    is actually showing results — an empty catalog has nothing to
			    zoom, so the footer drops the dead control hint there. */}
			{mode === "gallery" && filtered > 0 && (
				<span className={footerZoomTextClass}>
					{i18n.t("online:catalog.footerZoom", {
						percent: Math.round(scale * 100),
					})}
				</span>
			)}
		</div>
	);
}

const SURFACE_ID = "dialog-preset-library";

export function PresetLibrary(): JSX.Element {
	const [catalog, setCatalog] = useState<PresetSearchItem[]>([]);
	const [loading, setLoading] = useState(true);
	const [query, setQuery] = useState("");
	const [selectedCategory, setSelectedCategory] = useState<string>("");
	const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
	const [mode, setMode] = useState<ViewMode>("gallery");
	const [scale, setScale] = useState(1);
	const [showSidePanel, setShowSidePanel] = useState(true);
	const [downloadingId, setDownloadingId] = useState<string | null>(null);
	const downloadInProgress = useRef(false);
	const [downloadNotice, setDownloadNotice] = useState<{
		tone: "success" | "warning" | "error";
		message: string;
	} | null>(null);
	const [downloadState, setDownloadState] = useState<DownloadProgress | null>(
		null,
	);
	const cumulativeBytesRef = useRef(0);
	const lastStageRef = useRef<DownloadProgress["stage"] | null>(null);
	const [completedId, setCompletedId] = useState<string | null>(null);
	const [isReloading, setIsReloading] = useState(false);
	const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
	const contextItemIdRef = useRef<string | null>(null);
	const [downloadedPresetIds, setDownloadedPresetIds] = useState<Set<string>>(
		new Set(),
	);
	const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);
	// Issue #1014: ADR-0009 package install state + operations for
	// non-preset catalog rows (plugin / script / footage).
	const packageController = useCatalogPackages();

	// Subscribe to the gateway health store so the empty-state
	// `data-gateway-boot-reason` attribute reflects the actual
	// classified boot reason instead of a hard-coded
	// `"worker-runtime-failed"`. Only the `degraded` branch carries a
	// reason; `live` and `offline` map to `undefined` so the
	// PresetLibraryEmptyState renders the bare disconnected copy.
	const gatewayHealth = useSyncExternalStore(
		subscribeGatewayHealth,
		readGatewayHealth,
		readGatewayHealth,
	);
	const disconnectedReasonTag: GatewayBootFailureReason | undefined =
		gatewayHealth.state === "degraded"
			? gatewayHealth.failure.reason
			: undefined;

	const handlersRef = useRef<{
		closeWindow: () => void;
		reload: () => Promise<void>;
		clearSearch: () => void;
		pasteSearch: () => Promise<void>;
	}>({
		closeWindow: () => {},
		reload: async () => {},
		clearSearch: () => setQuery(""),
		pasteSearch: async () => {
			try {
				const text = await navigator.clipboard.readText();
				setQuery(text);
			} catch {
				// clipboard unavailable
			}
		},
	});

	const loadCatalog = useCallback(async () => {
		setLoading(true);
		setIsReloading(true);
		setCatalogLoadError(null);
		try {
			const result = await searchCatalog({ limit: CATALOG_LIMIT });
			setCatalog(result.items);
		} catch (err) {
			setCatalog([]);
			setCatalogLoadError(
				sanitizeOnlineErrorMessage(
					err instanceof Error ? err.message : String(err),
				),
			);
		}
		setLoading(false);
		setIsReloading(false);
	}, []);

	useEffect(() => {
		void loadCatalog();
	}, [loadCatalog]);

	// Initialize downloaded preset IDs
	useEffect(() => {
		if (catalog.length === 0) return;
		const checkDownloaded = async () => {
			// tryGetDataServices returns null while the gateway has not booted
			// (Issue #170); there is simply nothing downloaded to mark then.
			const services = tryGetDataServices();
			if (!services) return;
			const { presetRepo } = services;
			const locals = presetRepo.listLocalPresets();
			const downloadedSources = new Set(
				locals
					.map((row) => row.data?.sourceCatalogId)
					.filter((id): id is string => typeof id === "string"),
			);
			const downloaded = new Set<string>();
			for (const item of catalog) {
				if (downloadedSources.has(item.presetId)) {
					downloaded.add(item.presetId);
				}
			}
			setDownloadedPresetIds(downloaded);
		};
		void checkDownloaded();
	}, [catalog]);

	// Make handlers available to external callers via ref
	useEffect(() => {
		handlersRef.current.reload = loadCatalog;
	}, [loadCatalog]);

	useEffect(() => {
		handlersRef.current.closeWindow = () => {
			window.close();
		};
	}, []);

	// Ctrl+Wheel for zoom. `loading` is a dependency because the gallery
	// grid only mounts after the async catalog fetch resolves — without
	// it the effect runs once at mount, finds no `[data-preset-gallery]`,
	// and the listener is never attached.
	useEffect(() => {
		if (mode !== "gallery" || loading) return;
		const handleWheel = (e: Event): void => {
			const wheelEvent = e as WheelEvent;
			if (wheelEvent.ctrlKey || wheelEvent.metaKey) {
				e.preventDefault();
				const delta = wheelEvent.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP;
				setScale((s) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, s + delta)));
			}
		};
		const container = document.querySelector("[data-preset-gallery]");
		if (container) {
			container.addEventListener("wheel", handleWheel, {
				passive: false,
			} as AddEventListenerOptions);
			return () => container.removeEventListener("wheel", handleWheel);
		}
	}, [mode, loading]);

	// Get unique categories
	const categories = useMemo(() => {
		const cats = new Set<string>();
		for (const item of catalog) {
			if (item.category) cats.add(item.category);
		}
		return Array.from(cats).sort();
	}, [catalog]);

	// Get unique tags
	const allTags = useMemo(() => {
		const tags = new Set<string>();
		for (const item of catalog) {
			for (const tag of item.tag ?? []) {
				tags.add(tag);
			}
		}
		return Array.from(tags).sort();
	}, [catalog]);

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		return catalog.filter((item) => {
			if (q) {
				const name = item.name.toLowerCase();
				const id = item.presetId.toLowerCase();
				const desc = item.description?.toLowerCase() ?? "";
				const tags = item.tag?.join(" ").toLowerCase() ?? "";
				if (
					!name.includes(q) &&
					!id.includes(q) &&
					!desc.includes(q) &&
					!tags.includes(q)
				) {
					return false;
				}
			}
			if (selectedCategory && item.category !== selectedCategory) {
				return false;
			}
			if (selectedTags.size > 0) {
				const itemTags = new Set(item.tag ?? []);
				let hasTag = false;
				for (const t of selectedTags) {
					if (itemTags.has(t)) {
						hasTag = true;
						break;
					}
				}
				if (!hasTag) return false;
			}
			return true;
		});
	}, [catalog, query, selectedCategory, selectedTags]);

	const handleDownload = useCallback(
		async (presetId: string) => {
			if (downloadInProgress.current || downloadedPresetIds.has(presetId))
				return;
			const searchItem = catalog.find((item) => item.presetId === presetId);
			if (!searchItem) return;
			downloadInProgress.current = true;
			setDownloadingId(presetId);
			setDownloadNotice(null);
			cumulativeBytesRef.current = 0;
			lastStageRef.current = null;
			setDownloadState({ stage: "fetch", bytesLoaded: 0 });
			try {
				const installed = await downloadAndInstallPreset(
					window,
					presetId,
					(event) => {
						if (event.stage !== lastStageRef.current) {
							cumulativeBytesRef.current = 0;
							lastStageRef.current = event.stage;
						}
						if (event.bytesLoaded !== undefined) {
							cumulativeBytesRef.current = Math.max(
								cumulativeBytesRef.current,
								event.bytesLoaded,
							);
						}
						setDownloadState({
							...event,
							bytesLoaded: cumulativeBytesRef.current,
						});
					},
					{
						title: searchItem.name,
						category: searchItem.category,
						description: searchItem.description,
						thumbnailUrl: searchItem.thumbnailUrl,
						files: searchItem.files,
						revision: searchItem.revision,
					},
				);
				setDownloadedPresetIds((prev) => new Set(prev).add(presetId));
				setCompletedId(presetId);
				setDownloadNotice({
					tone: "success",
					message: i18n.t("online:catalog.downloadComplete"),
				});
				if (!installed.alreadyInstalled) {
					void Promise.allSettled([
						notifyPanelsAfterPresetSave(window, {
							sourceSurfaceId: SURFACE_ID,
							catalogRefIds: [installed.preset.id],
						}),
						syncCatalog(),
					]);
				}
			} catch (err) {
				const message = sanitizeOnlineErrorMessage(
					err instanceof Error ? err.message : String(err),
				);
				setDownloadNotice(
					err instanceof CatalogDownloadOutcomeUnknownError
						? { tone: "warning", message }
						: {
								tone: "error",
								message: i18n.t("online:catalog.downloadFailed", { message }),
							},
				);
			} finally {
				downloadInProgress.current = false;
				setDownloadingId(null);
				setDownloadState(null);
			}
		},
		[catalog, downloadedPresetIds],
	);

	const handleClearQuery = useCallback(() => {
		setQuery("");
	}, []);

	const handleClearFilters = useCallback(() => {
		setQuery("");
		setSelectedCategory("");
		setSelectedTags(new Set());
	}, []);

	const handleTagToggle = useCallback((tag: string) => {
		setSelectedTags((prev) => {
			const n = new Set(prev);
			if (n.has(tag)) {
				n.delete(tag);
			} else {
				n.add(tag);
			}
			return n;
		});
	}, []);

	const handleClearAllTags = useCallback(() => {
		setSelectedTags(new Set());
	}, []);

	// Context menu registration
	useEffect(() => {
		const buildPayload = (event: MouseEvent): CepMenuPayload => {
			const target = event.target instanceof Element ? event.target : null;
			const card = target?.closest("[data-ws-preset-card]");
			const hitPresetId = card?.getAttribute("data-ws-preset-card") ?? "";
			const hasFilters = Boolean(
				query || selectedCategory || selectedTags.size > 0,
			);
			const currentItemId = hitPresetId || hoveredItemId;
			contextItemIdRef.current = currentItemId || null;
			const hoveredItem = currentItemId
				? catalog.find((i) => i.presetId === currentItemId)
				: null;
			const menu: Array<{
				id?: string;
				label: string;
				enabled?: boolean;
				checkable?: boolean;
				checked?: boolean;
				menu?: Array<{
					id?: string;
					label: string;
					enabled?: boolean;
					checkable?: boolean;
					checked?: boolean;
				}>;
			}> = [
				{ id: CTX.bodyReload, label: i18n.t("online:catalog.reloadCatalog") },
				{
					id: CTX.sidePanelToggle,
					label: showSidePanel
						? i18n.t("online:catalog.hideSidePanel")
						: i18n.t("online:catalog.showSidePanel"),
					checkable: true,
					checked: showSidePanel,
				},
				{
					id: "ty.ctx.online-preset-library.view",
					label: i18n.t("online:catalog.viewMenu"),
					menu: [
						{
							id: CTX.viewGallery,
							label: i18n.t("online:catalog.viewGalleryLabel"),
							checkable: true,
							checked: mode === "gallery",
						},
						{
							id: CTX.viewCards,
							label: i18n.t("online:catalog.viewCardsLabel"),
							checkable: true,
							checked: mode === "cards",
						},
						{
							id: CTX.viewList,
							label: i18n.t("online:catalog.viewListLabel"),
							checkable: true,
							checked: mode === "list",
						},
					],
				},
			];
			if (hoveredItem) {
				menu.push({ label: "---" });
				menu.push({
					id: CTX.itemDownload,
					label: i18n.t("online:catalog.download"),
				});
				menu.push({
					id: CTX.itemImport,
					label: i18n.t("online:catalog.import"),
				});
			} else {
				menu.push({ label: "---" });
				menu.push({
					id: CTX.searchClear,
					label: i18n.t("online:catalog.clearSearch"),
					enabled: query.length > 0,
				});
				menu.push({
					id: CTX.categoryClear,
					label: i18n.t("online:catalog.clearCategoryFilter"),
					enabled: selectedCategory !== "",
				});
				menu.push({
					id: CTX.tagClearAll,
					label: i18n.t("online:catalog.clearTagSelection"),
					enabled: selectedTags.size > 0,
				});
				menu.push({
					id: CTX.clearAllFilters,
					label: i18n.t("online:catalog.clearAllFilters"),
					enabled: hasFilters,
				});
			}
			return { menu };
		};

		const onMenuSelect = (menuId: string) => {
			if (menuId === CTX.headerClose) {
				handlersRef.current.closeWindow();
				return;
			}
			if (menuId === CTX.bodyReload) {
				void handlersRef.current.reload();
				return;
			}
			if (menuId === CTX.sidePanelToggle) {
				setShowSidePanel((p) => !p);
				return;
			}
			if (menuId === CTX.viewGallery) {
				setMode("gallery");
				return;
			}
			if (menuId === CTX.viewCards) {
				setMode("cards");
				return;
			}
			if (menuId === CTX.viewList) {
				setMode("list");
				return;
			}
			if (menuId === CTX.searchClear) {
				handlersRef.current.clearSearch();
				return;
			}
			if (menuId === CTX.categoryClear) {
				setSelectedCategory("");
				return;
			}
			if (menuId === CTX.tagClearAll) {
				handleClearAllTags();
				return;
			}
			if (menuId === CTX.clearAllFilters) {
				handleClearFilters();
				return;
			}
			if (menuId === CTX.itemDownload && contextItemIdRef.current) {
				const item = catalog.find(
					(i) => i.presetId === contextItemIdRef.current,
				);
				if (item && isCatalogPackageEntry(item)) {
					void packageController.install(item);
					return;
				}
				void handleDownload(contextItemIdRef.current);
				return;
			}
			if (menuId === CTX.itemImport && contextItemIdRef.current) {
				const item = catalog.find(
					(i) => i.presetId === contextItemIdRef.current,
				);
				if (item && isCatalogPackageEntry(item)) {
					void packageController.install(item);
					return;
				}
				void handleDownload(contextItemIdRef.current);
				return;
			}
		};

		return registerCepJsonContextMenuSurface(SURFACE_ID, {
			buildPayload,
			onMenuSelect,
		});
	}, [
		showSidePanel,
		query,
		selectedCategory,
		selectedTags,
		handleClearAllTags,
		handleClearFilters,
		handleDownload,
		hoveredItemId,
		catalog,
		mode,
		packageController,
	]);

	const emptyState = (
		<EmptyState
			loading={loading}
			catalogLength={catalog.length}
			filteredLength={filtered.length}
			onRefresh={() => void loadCatalog()}
			onClearFilters={handleClearFilters}
			disconnected={Boolean(catalogLoadError)}
			disconnectedReason={catalogLoadError ?? undefined}
			disconnectedReasonTag={disconnectedReasonTag}
		/>
	);

	const resultsBody =
		mode === "list" ? (
			<ListTableView
				filtered={filtered}
				packageController={packageController}
				downloadingId={downloadingId}
				downloadState={downloadState}
				completedId={completedId}
				downloadedPresetIds={downloadedPresetIds}
				onDownload={handleDownload}
				onMouseEnter={(id) => setHoveredItemId(id)}
				onMouseLeave={() => setHoveredItemId(null)}
			/>
		) : mode === "gallery" ? (
			<div
				className={gridGalleryClass}
				data-preset-gallery
				style={{
					// jobs6 (#792): scaling only the column minimum left the
					// `1fr` tracks at full width, so 90%/110% zoom painted
					// pixel-identical cards. `zoom` reflows the whole grid —
					// card size, type and thumbnail all scale like a real
					// zoom, and the column count follows the effective width.
					zoom: scale,
					gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
				}}
			>
				{filtered.map((item) => (
					<GalleryCard
						key={item.presetId}
						item={item}
						packageController={packageController}
						downloadingId={downloadingId}
						downloadState={
							downloadingId === item.presetId ? downloadState : null
						}
						completedId={completedId}
						onDownload={() => void handleDownload(item.presetId)}
						isDownloaded={downloadedPresetIds.has(item.presetId)}
						onMouseEnter={() => setHoveredItemId(item.presetId)}
						onMouseLeave={() => setHoveredItemId(null)}
					/>
				))}
			</div>
		) : (
			<div
				className={gridCardsClass}
				data-preset-cards
				style={{
					gridTemplateColumns: "repeat(auto-fill, minmax(20rem, 1fr))",
				}}
			>
				{filtered.map((item) => (
					<CardItem
						key={item.presetId}
						item={item}
						packageController={packageController}
						downloadingId={downloadingId}
						downloadState={
							downloadingId === item.presetId ? downloadState : null
						}
						completedId={completedId}
						onDownload={() => void handleDownload(item.presetId)}
						isDownloaded={downloadedPresetIds.has(item.presetId)}
						onMouseEnter={() => setHoveredItemId(item.presetId)}
						onMouseLeave={() => setHoveredItemId(null)}
					/>
				))}
			</div>
		);

	return (
		<section
			className={presetLibraryClass}
			data-surface-id={SURFACE_ID}
			data-online-preset-library
		>
			{packageController.confirmDialog}
			{/* Side panel */}
			<SidePanel
				showSidePanel={showSidePanel}
				hasActiveQuery={query.trim().length > 0}
				categories={categories}
				selectedCategory={selectedCategory}
				allTags={allTags}
				selectedTags={selectedTags}
				onTogglePanel={() => setShowSidePanel(false)}
				onCategoryChange={setSelectedCategory}
				onTagToggle={handleTagToggle}
				onClearAllTags={handleClearAllTags}
				onClearFilters={handleClearFilters}
			/>

			{/* Main content */}
			<div className={mainContentClass}>
				{/* Header row */}
				<div className={headerRowClass}>
					{!showSidePanel && (
						<IconButton
							size="sm"
							variant="ghost"
							title={i18n.t("online:catalog.showFilters")}
							onClick={() => setShowSidePanel(true)}
						>
							{/* Issue #767: PanelLeftClose reads as "close" while the
							    panel is already hidden — the affordance must open it. */}
							<Icon icon={PanelLeftOpen} size={12} />
						</IconButton>
					)}
					<h1 className={cx(heading3Class, css({ truncate: true }))}>
						{i18n.t("online:catalog.title")}
					</h1>
					<div className={headerSpacerClass}>
						<IconButton
							size="sm"
							variant="ghost"
							title={
								isReloading
									? i18n.t("online:catalog.reloadingCatalog")
									: i18n.t("online:catalog.reloadCatalog")
							}
							onClick={() => void loadCatalog()}
							disabled={isReloading}
							className={cx(isReloading && spinningClass)}
						>
							<Icon icon={isReloading ? LoaderCircle : RefreshCw} size={12} />
						</IconButton>
					</div>
				</div>

				{/* Search row */}
				<div className={searchRowClass}>
					<div className={searchRowInputWrapperClass}>
						<SearchField
							icon={Search}
							placeholder={i18n.t("online:catalog.searchPlaceholder")}
							value={query}
							onChange={(e) => setQuery(e.currentTarget.value)}
							onClear={handleClearQuery}
							showClearButton
							className={searchFieldFullClass}
							inputClassName={searchInputLgClass}
						/>
					</div>
					{/* View toggle */}
					<ViewModeToggle mode={mode} onModeChange={setMode} />
				</div>

				{/* Results area */}
				<div className={resultsAreaClass}>
					{downloadNotice && (
						<Notice
							tone={downloadNotice.tone}
							role={downloadNotice.tone === "success" ? "status" : "alert"}
							data-testid="online-catalog-download-status"
						>
							{downloadNotice.message}
						</Notice>
					)}
					{emptyState}
					{filtered.length > 0 ? resultsBody : null}
				</div>

				{/* Footer */}
				<LibraryFooter
					filtered={filtered.length}
					catalog={catalog.length}
					mode={mode}
					scale={scale}
				/>
			</div>
		</section>
	);
}
