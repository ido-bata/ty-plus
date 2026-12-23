import { Link } from "@tanstack/react-router";
import { Badge, cx, Surface } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { i18n } from "../i18n";
import { formatPublishedDate } from "../lib/catalog/format";
import type { CatalogEntry, CatalogEntryType } from "../lib/catalog/types";

const cardLink = css({
	display: "block",
	color: "inherit",
	textDecoration: "none",
	_hover: { textDecoration: "none" },
});

const cardBody = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.5rem",
	minWidth: 0,
});

const cardTitle = css({
	fontSize: "text-body",
	fontWeight: "semibold",
	lineHeight: "snug",
	color: "text.primary",
	margin: 0,
});

const cardThumb = css({
	inlineSize: "100%",
	blockSize: "auto",
	aspectRatio: "16 / 9",
	objectFit: "cover",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	backgroundColor: "surface.raised",
});

const description = css({
	fontSize: "sm",
	color: "text.muted",
	margin: 0,
});

const metaRow = css({
	display: "flex",
	alignItems: "center",
	gap: "0.5rem",
	flexWrap: "wrap",
	fontSize: "xs",
	color: "text.muted",
});

const TYPE_TONE: Record<CatalogEntryType, "neutral" | "accent"> = {
	preset: "accent",
	script: "neutral",
	plugin: "neutral",
	footage: "neutral",
};

/** One catalog result card. The whole card is a single link to detail. */
export function CatalogCard({ entry }: { entry: CatalogEntry }) {
	const { t } = useTranslation("web");
	return (
		<Link
			to="/catalog/$contentId"
			params={{ contentId: entry.contentId }}
			className={cardLink}
		>
			<Surface variant="default" padding="md">
				<div className={cardBody}>
					{entry.thumbnailUrl ? (
						<img
							className={cardThumb}
							src={entry.thumbnailUrl}
							alt=""
							loading="lazy"
						/>
					) : null}
					<div className={metaRow}>
						<Badge tone={TYPE_TONE[entry.type]}>
							{t(`catalog.type.${entry.type}`)}
						</Badge>
						{entry.platforms.map((platform) => (
							<Badge key={platform} tone="neutral">
								{platform}
							</Badge>
						))}
					</div>
					<h3 className={cardTitle}>{entry.title}</h3>
					{entry.description ? (
						<p className={cx(description, "catalog-card-desc")}>
							{entry.description}
						</p>
					) : null}
					<div className={metaRow}>
						<span>{entry.author.name}</span>
						{entry.category ? <span>{entry.category}</span> : null}
						<span>{formatPublishedDate(entry.publishedAt, i18n.language)}</span>
					</div>
				</div>
			</Surface>
		</Link>
	);
}
