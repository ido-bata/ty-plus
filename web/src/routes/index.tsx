import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { CatalogSearch } from "../components/CatalogSearch";
import { WorkShelf } from "../components/catalog/WorkShelf";
import { SiteMain } from "../components/SiteMain";
import { i18n } from "../i18n";
import { catalogFacetsFromEntries } from "../lib/catalog/presentation/facets";
import { publicPageHead, SITE } from "../lib/site";
import { searchCatalog } from "../server/catalog";
import { stack, webFrame } from "../styles/layout";
import * as s from "../styles/site";

export const Route = createFileRoute("/")({
	loader: async () => {
		const catalog = await searchCatalog({ data: { limit: 100 } });
		const entries = catalog.status === "ok" ? catalog.data.items : [];
		const featured =
			entries.find(
				(entry) => entry.contentId === "work-area" && !entry.listing,
			) ?? entries[0];
		return {
			featured,
			status: catalog.status,
			facets:
				catalog.status === "ok" ? catalogFacetsFromEntries(entries) : null,
		};
	},
	head: () =>
		publicPageHead("/", [
			{
				title: i18n.t("home.metaTitle", {
					ns: "web",
					name: SITE.name,
					tagline: i18n.t("chrome:tagline"),
				}),
			},
			{
				name: "description",
				content: i18n.t("home.metaDescription", { ns: "web" }),
			},
			{
				property: "og:title",
				content: i18n.t("home.metaTitle", {
					ns: "web",
					name: SITE.name,
					tagline: i18n.t("chrome:tagline"),
				}),
			},
			{
				property: "og:description",
				content: i18n.t("home.metaOgDescription", { ns: "web" }),
			},
			{ property: "og:image", content: `${SITE.url}/images/preset-grid.webp` },
		]),
	component: HomePage,
});

const noteTitle = css({
	fontSize: "xl",
	fontWeight: "semibold",
	margin: 0,
});

const discovery = css({
	paddingBlock: { base: "2rem 1.75rem", md: "3.25rem 1.25rem" },
});

const band = css({
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	paddingBlock: "1.5rem 2rem",
});

const next = css({
	paddingBlock: "0 4rem",
	minHeight: { lg: "13.5rem" },
});

const title = css({
	fontSize: "text-display-md",
	fontWeight: "semibold",
	lineHeight: "tight",
	margin: 0,
});
const lead = css({ fontSize: "md", color: "text.muted", margin: 0 });
const body = css({ fontSize: "text-md", color: "text.muted", margin: 0 });
const actions = css({
	display: "flex",
	flexWrap: "wrap",
	alignItems: "center",
	gap: "1rem",
});

function HomePage() {
	const { t } = useTranslation("web");
	const { featured, status, facets } = Route.useLoaderData();

	return (
		<SiteMain>
			<div className={webFrame}>
				<section className={discovery} aria-label={t("home.discover.aria")}>
					<div className={stack({ gap: 3, align: "stretch" })}>
						<div className={stack({ gap: 2 })}>
							<h1 className={title}>{t("home.discover.title")}</h1>
							<p className={lead}>{t("home.discover.lead")}</p>
						</div>
						<CatalogSearch facets={facets} />
					</div>
				</section>
				<WorkShelf featured={featured} status={status} />

				<section className={band} aria-label={t("home.panel.aria")}>
					<div className={stack({ gap: 3 })}>
						<h2 className={noteTitle}>{t("home.panel.title")}</h2>
						<p className={body}>{t("home.panel.body")}</p>
						<div className={actions}>
							<Link className={s.link} to="/features">
								{t("home.panel.explore")} →
							</Link>
							<Link className={s.link} to="/download">
								{t("home.panel.download")}
							</Link>
						</div>
					</div>
				</section>

				<section className={next} aria-label={t("home.next.aria")}>
					<div className={stack({ gap: 2 })}>
						<h2 className={noteTitle}>{t("home.share.title")}</h2>
						<p className={body}>{t("home.share.body")}</p>
						<div>
							<Link className={s.link} to="/dashboard">
								{t("home.publish.cta")} →
							</Link>
						</div>
					</div>
				</section>
			</div>
		</SiteMain>
	);
}
