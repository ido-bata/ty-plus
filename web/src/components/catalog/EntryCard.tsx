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
	overflowWrap: "anywhere",
});
const denseTitle = css({ margin: "0.5rem 0 0" });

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
	gridTemplateColumns: "4.5rem minmax(0, 1fr) auto",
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

/**
 * One catalog result card. The whole card is a single link to detail;
 * `search` carries the list's filters through so the detail page's back
 * link can restore the exact same query and page (Issue #1183).
 */
export function EntryCard({
	entry,
	search,
	compact = false,
}: {
	entry: CatalogEntry;
	search?: CatalogRouteSearch;
	compact?: boolean;
}) {
	const { t } = useTranslation("web");
	const [failedImage, setFailedImage] = useState<string | null>(null);
	const platforms = entry.platforms.map(formatPlatform);
	const image =
		compact && !entry.listing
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
	if (compact) {
		return (
			<div>
				<Link
					to="/catalog/$contentId"
					params={{ contentId: entry.contentId }}
					search={search}
					className={cx(cardLink, compactLink)}
				>
					<EntryThumbnail
						type={entry.type}
						thumbnailUrl={entry.thumbnailUrl}
						alt={entry.title}
					/>
					<div className={compactBody}>
						<h3 className={cx(cardTitle, compactTitle)}>{entry.title}</h3>
						{(entry.listing?.purpose ?? entry.description) ? (
							<p className={description}>
								{entry.listing?.purpose ?? entry.description}
							</p>
						) : null}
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
				{image && imageUrl && imageUrl !== failedImage ? (
					<figure className={figure}>
						<img
							className={figureImage}
							src={imageUrl}
							alt={`${entry.title} — ${image.name}`}
							loading="lazy"
							onError={() => setFailedImage(imageUrl)}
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
			className={cx(cardLink, denseLink)}
		>
			<EntryThumbnail
				type={entry.type}
				thumbnailUrl={entry.thumbnailUrl}
				alt={entry.title}
			/>
			<h3 className={cx(cardTitle, denseTitle)}>{entry.title}</h3>
			<p className={metaRow}>
				{entry.author.name} · {t(`catalog.type.${entry.type}`)}
			</p>
			<p className={metaRow}>
				{entry.listing ? platforms.join(" · ") : `r${entry.revision}`}
			</p>
			{entry.description ? (
				<span className={srOnlyClass}>{entry.description}</span>
			) : null}
		</Link>
	);
}
