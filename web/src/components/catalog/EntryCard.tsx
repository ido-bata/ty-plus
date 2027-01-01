import { Link } from "@tanstack/react-router";
import { cx, srOnlyClass } from "@ty-plus/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { formatPlatform } from "../../lib/catalog/presentation/facets";
import { catalogAssetUrl } from "../../lib/catalog/presentation/links";
import type { CatalogEntry, CatalogRouteSearch } from "../../lib/catalog/types";
import { EntryThumbnail } from "./EntryThumbnail";

const cardLink = css({
	color: "inherit",
	textDecoration: "none",
	_hover: { textDecoration: "none" },
});
const denseLink = css({ display: "block" });

const cardTitle = css({
	fontSize: "text-md",
	fontWeight: "medium",
	lineHeight: "snug",
	color: "text.primary",
	margin: 0,
	overflowWrap: "anywhere",
});
const denseTitle = css({ margin: "0.5rem 0 0" });
const textCard = css({
	display: "flex",
	flexDirection: "column",
	alignItems: "flex-start",
	gap: "0.5rem",
	minWidth: 0,
	padding: "0.875rem",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	borderRadius: "surface-card",
	backgroundColor: "surface.dialog",
	_hover: { borderColor: "text.muted" },
});
const cardPurpose = css({
	fontSize: "text-md",
	color: "text.primary",
	margin: 0,
	overflowWrap: "anywhere",
});
const cardDetails = css({
	fontSize: "sm",
	color: "text.primary",
	marginBlockStart: "auto",
	textDecoration: "underline",
});

const metaRow = css({
	fontSize: "shell-text",
	color: "text.muted",
	margin: "0.125rem 0 0",
	lineHeight: "snug",
	overflowWrap: "anywhere",
});
const compactLink = css({
	display: "grid",
	maxWidth: "55rem",
	gridTemplateColumns: "minmax(0, 1fr) auto",
	"&:has(> img)": { gridTemplateColumns: "4.5rem minmax(0, 1fr) auto" },
	gap: "1.375rem",
	alignItems: "center",
	paddingBlock: "1rem",
	paddingInline: { base: 0, md: "1.125rem" },
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.subtle",
});
const compactBody = css({ minWidth: 0 });
const compactTitle = css({ margin: 0, fontSize: "md", fontWeight: "normal" });
const description = css({
	fontSize: "text-md",
	fontWeight: "normal",
	color: "text.muted",
	margin: "0.375rem 0 0",
	overflowWrap: "anywhere",
});
const figure = css({
	margin: "1.5rem 0 0",
	marginInlineStart: { base: 0, md: "1.125rem" },
	maxWidth: "44rem",
});
const figureImage = css({
	display: "block",
	width: "100%",
	height: "auto",
	borderRadius: "surface-card",
});
const illustration = css({
	display: "block",
	width: "100%",
	aspectRatio: "16 / 9",
	objectFit: "contain",
	borderRadius: "surface-card",
	backgroundColor: "surface.widget",
});

/**
 * One catalog result card. The whole card is a single link to detail;
 * `search` carries the list's filters through so the detail page's back
 * link can restore the exact same query and page (Issue #1183).
 */
export function EntryCard({
	entry,
	search,
	compact = false,
	featured = false,
}: {
	entry: CatalogEntry;
	search?: CatalogRouteSearch;
	compact?: boolean;
	featured?: boolean;
}) {
	const { t } = useTranslation("web");
	const [failedImage, setFailedImage] = useState<string | null>(null);
	const [failedFigure, setFailedFigure] = useState<string | null>(null);
	const platforms = entry.platforms.map(formatPlatform);
	const image = !entry.listing
		? entry.files.find((file) =>
				/\.(png|jpe?g|webp|gif|avif)$/i.test(file.name),
			)
		: undefined;
	const imageUrl = image
		? catalogAssetUrl(
				`/assets/${encodeURIComponent(entry.contentId)}/r${entry.revision}`,
				image.name,
			)
		: undefined;
	const thumbnailUrl =
		entry.thumbnailUrl?.trim() || (!compact ? imageUrl : undefined);
	const showThumbnail = !!thumbnailUrl && thumbnailUrl !== failedImage;
	const purpose = entry.listing?.purpose || entry.description;
	if (compact) {
		return (
			<div>
				<Link
					to="/catalog/$contentId"
					params={{ contentId: entry.contentId }}
					search={search}
					className={cx(cardLink, compactLink)}
				>
					{showThumbnail ? (
						<EntryThumbnail
							key={thumbnailUrl}
							src={thumbnailUrl}
							alt=""
							onError={() => setFailedImage(thumbnailUrl)}
						/>
					) : null}
					<div className={compactBody}>
						<h3 className={cx(cardTitle, compactTitle)}>{entry.title}</h3>
						{purpose ? <p className={description}>{purpose}</p> : null}
						<p className={metaRow}>
							{[
								entry.author.name,
								...platforms,
								t(`catalog.type.${entry.type}`),
								entry.license.name ?? entry.license.id,
							].join(" · ")}
						</p>
					</div>
					{!entry.listing ? (
						<span className={metaRow}>{`r${entry.revision}`}</span>
					) : null}
				</Link>
				{image &&
				imageUrl &&
				imageUrl !== thumbnailUrl &&
				imageUrl !== failedFigure ? (
					<figure className={figure}>
						<EntryThumbnail
							key={imageUrl}
							className={figureImage}
							src={imageUrl}
							alt={`${entry.title} — ${image.name}`}
							onError={() => setFailedFigure(imageUrl)}
						/>
					</figure>
				) : null}
			</div>
		);
	}
	return (
		<Link
			to="/catalog/$contentId"
			params={{ contentId: entry.contentId }}
			search={search}
			className={cx(cardLink, showThumbnail ? denseLink : textCard)}
		>
			{showThumbnail ? (
				<>
					<EntryThumbnail
						key={thumbnailUrl}
						src={thumbnailUrl}
						alt=""
						className={entry.thumbnailUrl?.trim() ? undefined : illustration}
						onError={() => setFailedImage(thumbnailUrl)}
					/>
					<h3 className={cx(cardTitle, denseTitle)}>{entry.title}</h3>
					<p className={metaRow}>
						{entry.author.name} · {t(`catalog.type.${entry.type}`)}
					</p>
					{!featured || !entry.listing ? (
						<p className={metaRow}>
							{entry.listing ? platforms.join(" · ") : `r${entry.revision}`}
						</p>
					) : null}
					{featured ? (
						<p className={metaRow}>
							{[...platforms, entry.license.name ?? entry.license.id].join(
								" · ",
							)}
						</p>
					) : null}
					{entry.description ? (
						<span className={srOnlyClass}>{entry.description}</span>
					) : null}
				</>
			) : (
				<>
					<p className={metaRow}>
						{entry.author.name} · {t(`catalog.type.${entry.type}`)}
						{featured && !entry.listing ? ` · r${entry.revision}` : null}
					</p>
					<h3 className={cardTitle}>{entry.title}</h3>
					{purpose && !featured ? (
						<p className={cardPurpose}>{purpose}</p>
					) : null}
					<p className={metaRow}>
						{[
							...platforms,
							entry.license.id,
							...(!entry.listing && !featured ? [`r${entry.revision}`] : []),
						].join(" · ")}
					</p>
					<span className={cardDetails}>
						{t("catalog.detail.detailsToggle")}
					</span>
				</>
			)}
		</Link>
	);
}
