import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Button, Notice, srOnlyClass } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { CatalogCard } from "../../components/CatalogCard";
import { CatalogFilters } from "../../components/CatalogFilters";
import { CatalogPagination } from "../../components/CatalogPagination";
import { i18n } from "../../i18n";
import { catalogPageCount } from "../../lib/catalog/paging";
import { parseCatalogRouteSearch } from "../../lib/catalog/search";
import type {
	CatalogRouteSearch,
	CatalogSearchResponse,
} from "../../lib/catalog/types";
import { SITE } from "../../lib/site";
import { searchCatalog } from "../../server/catalog";
import { container, grid, section, stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { eyebrow } from "../../styles/site";

export const Route = createFileRoute("/catalog/")({
	validateSearch: (search: Record<string, unknown>): CatalogRouteSearch =>
		parseCatalogRouteSearch(search),
	loaderDeps: ({ search }) => search,
	loader: ({ deps }) => searchCatalog({ data: deps }),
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
	fontSize: "sm",
	color: "text.muted",
});

const noticeActions = css({ marginBlockStart: "0.75rem" });

function CatalogPage() {
	const { t } = useTranslation("web");
	const router = useRouter();
	const search = Route.useSearch();
	const result = Route.useLoaderData();
	const page = search.page ?? 1;

	return (
		<main>
			<section
				className={container({ size: "content" })}
				aria-label={t("catalog.aria")}
			>
				<div className={section({ variant: "prose" })}>
					<div className={stack({ gap: 2 })}>
						<span className={eyebrow}>{t("catalog.eyebrow")}</span>
						<h1 className={s.h1}>{t("catalog.title")}</h1>
						<p className={s.lead}>{t("catalog.lead")}</p>
					</div>
				</div>

				<div className={section({ variant: "flush" })}>
					<CatalogFilters search={search} />
				</div>

				<div className={section({ variant: "band" })}>
					{result.status === "ok" ? (
						<CatalogResults result={result.data} search={search} page={page} />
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
									onClick={() => void router.invalidate()}
								>
									{t("catalog.states.retry")}
								</Button>
							</div>
						</Notice>
					)}
				</div>

				{/* Creator entry point — kept after the browse results so the
				    publish flow reads as a separate audience path, not part of
				    the catalog intro. */}
				<div className={section({ variant: "prose" })}>
					<p className={s.muted}>
						<Link className={s.link} to="/dashboard">
							{t("catalog.publishLink")}
						</Link>
					</p>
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
				<Notice tone="info" role="status">
					<strong>{t("catalog.results.emptyTitle")}</strong>
					<br />
					{t("catalog.results.emptyBody")}
				</Notice>
			) : (
				<div className={grid({ cols: 3, gap: 2 })}>
					{items.map((entry) => (
						<CatalogCard key={entry.contentId} entry={entry} />
					))}
				</div>
			)}
			<CatalogPagination search={search} page={page} pageCount={pageCount} />
		</div>
	);
}
