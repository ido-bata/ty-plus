import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Button, Notice, srOnlyClass } from "@ty-plus/ui";
import { SearchX } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	BrowseFilters,
	CatalogClear,
} from "../../components/catalog/BrowseFilters";
import { BrowsePagination } from "../../components/catalog/BrowsePagination";
import { EntryCard } from "../../components/catalog/EntryCard";
import { i18n } from "../../i18n";
import { catalogPageCount } from "../../lib/catalog/presentation/paging";
import { parseCatalogRouteSearch } from "../../lib/catalog/presentation/search";
import type {
	CatalogRouteSearch,
	CatalogSearchResponse,
} from "../../lib/catalog/types";
import { SITE } from "../../lib/site";
import {
	type CatalogSearchResult,
	getCatalogFacets,
	searchCatalog,
} from "../../server/catalog";
import { stack, webFrame } from "../../styles/layout";
import * as s from "../../styles/site";

export const Route = createFileRoute("/catalog/")({
	validateSearch: (search: Record<string, unknown>): CatalogRouteSearch =>
		parseCatalogRouteSearch(search),
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const [result, facets] = await Promise.all([
			searchCatalog({ data: deps }),
			getCatalogFacets(),
		]);
		return { result, facets };
	},
	head: () => ({
		meta: [
			{
				title: i18n.t("catalog.metaTitle", {
					ns: "web",
					name: SITE.name,
				}),
			},
			{
				name: "description",
				content: i18n.t("catalog.metaDescription", { ns: "web" }),
			},
			{
				property: "og:title",
				content: i18n.t("catalog.metaTitle", {
					ns: "web",
					name: SITE.name,
				}),
			},
			{ property: "og:url", content: `${SITE.url}/catalog` },
		],
	}),
	component: CatalogPage,
});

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

const noticeActions = css({ marginBlockStart: "0.75rem" });
const shell = css({
	display: "grid",
	gridTemplateColumns: { base: "minmax(0, 1fr)", lg: "12.5rem minmax(0, 1fr)" },
	gap: "1.0625rem",
	maxWidth: "77.5625rem",
	marginInlineStart: { base: "1rem", lg: "max(2rem, calc(50% - 35.75rem))" },
	marginInlineEnd: { base: "1rem", lg: "2rem" },
	paddingBlock: "2.375rem 3rem",
});
const mainColumn = css({
	minWidth: 0,
	display: "grid",
	gap: "2rem",
	alignContent: "start",
});
const intro = css({ display: "grid", gap: "0.5rem" });
const title = css({
	fontSize: "text-display-md",
	fontWeight: "semibold",
	margin: 0,
});
const lead = css({ fontSize: "text-md", color: "text.muted", margin: 0 });
const empty = css({
	minHeight: "16rem",
	display: "grid",
	justifyItems: "center",
	alignContent: "center",
	textAlign: "center",
	gap: "0.75rem",
});
const toast = css({
	position: "fixed",
	zIndex: "var(--ty-z-header)",
	top: "5.0625rem",
	right: "1.5rem",
	width: "min(22.75rem, calc(100% - 2rem))",
});
const publish = css({
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	paddingBlock: "2rem",
});

function CatalogPage() {
	const search = Route.useSearch();
	const { result, facets } = Route.useLoaderData();
	return (
		<CatalogContent
			key={JSON.stringify(search)}
			search={search}
			result={result}
			facets={facets}
		/>
	);
}

function CatalogContent({
	search,
	result,
	facets,
}: {
	search: CatalogRouteSearch;
	result: CatalogSearchResult;
	facets: Awaited<ReturnType<typeof getCatalogFacets>>;
}) {
	const { t } = useTranslation("web");
	const router = useRouter();
	const [retried, setRetried] = useState(false);
	const [busy, setBusy] = useState(false);
	const page = search.page ?? 1;

	const retry = async () => {
		setBusy(true);
		try {
			await router.invalidate();
			setRetried(true);
		} finally {
			setBusy(false);
		}
	};

	return (
		<main>
			<section className={shell} aria-label={t("catalog.aria")}>
				<BrowseFilters search={search} facets={facets} />
				<div className={mainColumn}>
					<div className={intro}>
						<span className={s.discoveryEyebrow}>{t("catalog.eyebrow")}</span>
						<h1 className={title}>{t("catalog.title")}</h1>
						<p className={lead}>{t("catalog.lead")}</p>
					</div>
					{result.status === "ok" ? (
						<>
							{result.fallbackQuery ? (
								<p role="status" className={s.muted}>
									{t("catalog.fallback", { query: result.fallbackQuery })}
								</p>
							) : null}
							<CatalogResults
								result={result.data}
								search={search}
								page={page}
							/>
						</>
					) : result.status === "invalid" ? (
						<Notice tone="warning" role="status">
							<strong>{t("catalog.states.invalidTitle")}</strong>
							<br />
							{t("catalog.states.invalidBody")}
						</Notice>
					) : (
						<Notice tone="error" role="alert">
							<strong>{t("catalog.states.unavailableTitle")}</strong>
							<br />
							{t("catalog.states.unavailableBody")}
							<div className={noticeActions}>
								<Button
									type="button"
									variant="secondary"
									uiSize="sm"
									disabled={busy}
									onClick={() => void retry()}
								>
									{t("catalog.states.retry")}
								</Button>
							</div>
						</Notice>
					)}
				</div>
				{retried && result.status === "ok" ? (
					<div className={toast}>
						<Notice tone="info" role="status">
							<strong>{t("catalog.restored")}</strong>
							{search.q ? (
								<p>{t("catalog.translated", { query: search.q })}</p>
							) : null}
							<Button
								type="button"
								variant="secondary"
								uiSize="sm"
								onClick={() => setRetried(false)}
							>
								{t("catalog.dismiss")}
							</Button>
						</Notice>
					</div>
				) : null}
			</section>
			<section className={webFrame}>
				<div className={publish}>
					<Link className={s.link} to="/dashboard">
						{t("catalog.publishLink")}
					</Link>
				</div>
			</section>
		</main>
	);
}

function CatalogResults({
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
		<div className={stack({ gap: 3 })}>
			<h2 className={srOnlyClass}>{t("catalog.results.title")}</h2>
			<p className={countLine}>
				{t("catalog.results.showing", { from, to, total })}
			</p>
			{items.length === 0 ? (
				<div className={empty} role="status">
					<SearchX size={32} aria-hidden />
					<strong>{t("catalog.results.emptyTitle")}</strong>
					<p>{t("catalog.results.emptyBody")}</p>
					<CatalogClear />
				</div>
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
