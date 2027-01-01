import {
	createFileRoute,
	Link,
	notFound,
	useSearch,
} from "@tanstack/react-router";
import { Button, Notice } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { Breadcrumb } from "../../components/Breadcrumb";
import { EntryDetail } from "../../components/catalog/EntryDetail";
import { SiteMain } from "../../components/SiteMain";
import { i18n } from "../../i18n";
import { parseCatalogRouteSearch } from "../../lib/catalog/presentation/search";
import { SITE } from "../../lib/site";
import { getCatalogDetail } from "../../server/catalog";
import { container, section, webFrame } from "../../styles/layout";
import * as s from "../../styles/site";

const detailPage = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.75rem",
	minHeight: "calc(100dvh - 7.5625rem)",
	paddingBlockStart: { base: "1rem", lg: "3rem" },
});
const back = css({
	marginBlockStart: "auto",
	paddingBlock: "1.5rem",
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
});

export const Route = createFileRoute("/catalog/$contentId")({
	// Catalog filters ride along on detail links so "back to the list"
	// restores the exact query and page. They are display state only —
	// the canonical share URL never includes them.
	validateSearch: (search: Record<string, unknown>) =>
		parseCatalogRouteSearch(search),
	loader: async ({ params }) => {
		const result = await getCatalogDetail({
			data: { contentId: params.contentId },
		});
		// Unknown, unpublished, and revoked ids share one contract: the API
		// answers 404 and the site shows the same not-found surface. The
		// distinction must never leak (see catalog index.md 公開判定).
		if (result.status === "not_found") throw notFound();
		return result;
	},
	notFoundComponent: CatalogNotFound,
	head: ({ loaderData, params }) => {
		if (loaderData?.status !== "ok") {
			return {
				meta: [
					{
						title: i18n.t("catalog.detail.notFoundTitle", { ns: "web" }),
					},
				],
			};
		}
		const { entry } = loaderData;
		// Share/OG text names the work, its author and purpose (Issue
		// #1190) so unfurls carry enough context without opening the page.
		const ogDescription = entry.description
			? i18n.t("catalog.detail.ogDescription", {
					ns: "web",
					title: entry.title,
					author: entry.author.name,
					purpose: entry.description,
				})
			: i18n.t("catalog.detail.ogDescriptionShort", {
					ns: "web",
					title: entry.title,
					author: entry.author.name,
				});
		return {
			meta: [
				{
					title: i18n.t("catalog.detail.metaTitle", {
						ns: "web",
						title: entry.title,
						name: SITE.name,
					}),
				},
				{
					property: "og:title",
					content: i18n.t("catalog.detail.metaTitle", {
						ns: "web",
						title: entry.title,
						name: SITE.name,
					}),
				},
				{
					property: "og:description",
					content: ogDescription,
				},
				{
					property: "og:url",
					content: `${SITE.url}/catalog/${params.contentId}`,
				},
				{
					name: "description",
					content: entry.description ?? ogDescription,
				},
			],
		};
	},
	component: CatalogDetailPage,
});

function CatalogNotFound() {
	const { t } = useTranslation("web");
	// The detail link carries the list's filters — keep them on the way
	// back so recovery lands on the same filtered page, not a reset list.
	const search = parseCatalogRouteSearch(
		useSearch({ strict: false }) as Record<string, unknown>,
	);
	return (
		<SiteMain>
			<section className={container({ size: "narrow" })}>
				<div className={section({ variant: "prose" })}>
					<h1 className={s.h1}>{t("catalog.detail.notFoundTitle")}</h1>
					<Notice tone="info">{t("catalog.detail.notFoundBody")}</Notice>
					<p className={s.body}>
						<Button
							as={Link}
							to="/catalog"
							search={search}
							variant="secondary"
							uiSize="sm"
						>
							{t("catalog.detail.backToCatalog")}
						</Button>
					</p>
				</div>
			</section>
		</SiteMain>
	);
}

function CatalogDetailPage() {
	const { t } = useTranslation("web");
	const result = Route.useLoaderData();
	const search = Route.useSearch();

	if (result.status !== "ok") {
		return (
			<SiteMain>
				<section className={container({ size: "narrow" })}>
					<div className={section({ variant: "prose" })}>
						<h1 className={s.h1}>{t("catalog.states.unavailableTitle")}</h1>
						<Notice tone="error" role="alert">
							{t("catalog.states.unavailableBody")}
						</Notice>
						<p>
							<Button
								as={Link}
								to="/catalog"
								search={search}
								variant="secondary"
								uiSize="sm"
							>
								{t("catalog.detail.backToCatalog")}
							</Button>
						</p>
					</div>
				</section>
			</SiteMain>
		);
	}

	return (
		<SiteMain>
			<section className={webFrame} aria-label={result.entry.title}>
				<div className={detailPage}>
					<Breadcrumb
						parent={
							<Link to="/catalog" search={search}>
								{t("chrome:navLinks.catalog")}
							</Link>
						}
						current={result.entry.title}
					/>
					<EntryDetail
						entry={result.entry}
						download={result.download}
						downloadError={result.downloadError}
						assetBase={result.assetBase}
					/>
					<div className={back}>
						<Link className={s.link} to="/catalog" search={search}>
							← {t("catalog.detail.backToCatalog")}
						</Link>
					</div>
				</div>
			</section>
		</SiteMain>
	);
}
