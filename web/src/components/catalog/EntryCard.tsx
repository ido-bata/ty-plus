import { Link } from "@tanstack/react-router";
import { srOnlyClass } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogEntry, CatalogRouteSearch } from "../../lib/catalog/types";
import { EntryThumbnail } from "./EntryThumbnail";

const cardLink = css({
	display: "block",
	color: "inherit",
	textDecoration: "none",
	_hover: { textDecoration: "none" },
});

const cardTitle = css({
	fontSize: "text-md",
	fontWeight: "medium",
	lineHeight: "snug",
	color: "text.primary",
	margin: "0.625rem 0 0",
	overflowWrap: "anywhere",
});

const metaRow = css({
	fontSize: "shell-text",
	color: "text.muted",
	margin: "0.25rem 0 0",
	overflowWrap: "anywhere",
});

/**
 * One catalog result card. The whole card is a single link to detail;
 * `search` carries the list's filters through so the detail page's back
 * link can restore the exact same query and page (Issue #1183).
 */
export function EntryCard({
	entry,
	search,
}: {
	entry: CatalogEntry;
	search?: CatalogRouteSearch;
}) {
	const { t } = useTranslation("web");
	return (
		<Link
			to="/catalog/$contentId"
			params={{ contentId: entry.contentId }}
			search={search}
			className={cardLink}
		>
			<EntryThumbnail
				type={entry.type}
				thumbnailUrl={entry.thumbnailUrl}
				alt={entry.title}
			/>
			<h3 className={cardTitle}>{entry.title}</h3>
			<p className={metaRow}>
				{entry.author.name} · {t(`catalog.type.${entry.type}`)}
			</p>
			<p className={metaRow}>
				{entry.listing ? entry.platforms.join(" · ") : `r${entry.revision}`}
			</p>
			{entry.description ? (
				<span className={srOnlyClass}>{entry.description}</span>
			) : null}
		</Link>
	);
}
