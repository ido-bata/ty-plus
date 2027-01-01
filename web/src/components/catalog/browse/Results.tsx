import { srOnlyClass } from "@ty-plus/ui";
import { SearchX } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { catalogPageCount } from "../../../lib/catalog/presentation/paging";
import type {
	CatalogRouteSearch,
	CatalogSearchResponse,
} from "../../../lib/catalog/types";
import { stack } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { EntryCard } from "../EntryCard";
import { CatalogClear } from "./Filters";
import { BrowsePagination } from "./Pagination";

const countLine = css({
	fontSize: "text-md",
	color: "text.muted",
	margin: 0,
	paddingBlockEnd: "1rem",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.subtle",
});
const resultsGrid = css({
	display: "grid",
	columnGap: { base: "0.625rem", md: "1rem" },
	rowGap: "0.75rem",
	gridTemplateColumns: {
		base: "repeat(2, minmax(0, 1fr))",
		md: "repeat(3, minmax(0, 1fr))",
		lg: "repeat(4, minmax(0, 1fr))",
		xl: "repeat(5, minmax(0, 1fr))",
	},
});
const empty = css({
	width: "100%",
	maxWidth: { lg: "min(44.375rem, calc(100% - 13.5625rem))" },
	minHeight: "28rem",
	display: "grid",
	justifyItems: "center",
	alignContent: "center",
	textAlign: "center",
	gap: "1.25rem",
});
const emptyTitle = css({
	fontSize: "3xl",
	fontWeight: "normal",
	margin: 0,
});
const clear = css({
	width: "min(27.5rem, 100%)",
	marginBlockStart: "1.25rem",
});
const emptyIcon = css({
	width: "3.375rem",
	height: "3.375rem",
	display: "grid",
	placeItems: "center",
	backgroundColor: "surface.dialog",
	borderRadius: "surface-card",
});

export function BrowseResults({
	result,
	search,
	page,
}: {
	result: CatalogSearchResponse;
	search: CatalogRouteSearch;
	page: number;
}) {
	const { t } = useTranslation("web");
	const { items, total, offset } = result;
	const from = total === 0 ? 0 : offset + 1;
	const to = Math.min(offset + items.length, total);
	const pageCount = catalogPageCount(total);
	return (
		<div className={stack({ gap: 3, align: "stretch" })}>
			<h2 className={srOnlyClass}>{t("catalog.results.title")}</h2>
			<p className={countLine}>
				{total === 0
					? t("catalog.results.zero")
					: total === 1
						? t("catalog.results.one")
						: t("catalog.results.showing", { from, to, total })}
			</p>
			{items.length === 0 ? (
				<div className={empty} role="status">
					<span className={emptyIcon}>
						<SearchX size={24} aria-hidden />
					</span>
					<p className={emptyTitle}>{t("catalog.results.emptyTitle")}</p>
					<p className={s.body}>{t("catalog.results.emptyBody")}</p>
					<div className={clear}>
						<CatalogClear prominent />
					</div>
				</div>
			) : total === 1 ? (
				items.map((entry) => (
					<EntryCard
						key={entry.contentId}
						entry={entry}
						search={search}
						compact
					/>
				))
			) : (
				<div className={resultsGrid}>
					{items.map((entry) => (
						<EntryCard key={entry.contentId} entry={entry} search={search} />
					))}
				</div>
			)}
			<BrowsePagination search={search} page={page} pageCount={pageCount} />
		</div>
	);
}
