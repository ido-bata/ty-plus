import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { CatalogSearch } from "../components/CatalogSearch";
import { WorkShelf } from "../components/catalog/WorkShelf";
import { SiteMain } from "../components/SiteMain";
import { i18n } from "../i18n";
import { findLatestStable } from "../lib/releases";
import { SITE } from "../lib/site";
import { getCatalogFacets, searchCatalog } from "../server/catalog";
import { listReleases } from "../server/releases";
import { stack, webFrame } from "../styles/layout";
import * as s from "../styles/site";

export const Route = createFileRoute("/")({
	loader: async () => {
		const [releases, catalog, facets] = await Promise.all([
			listReleases(),
			searchCatalog({ data: { limit: 3 } }),
			getCatalogFacets(),
		]);
		return { releases, catalog, facets };
	},
	head: () => ({
		meta: [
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
		],
	}),
	component: HomePage,
});

const metaRow = css({
	display: "flex",
	columnGap: "min(8rem, 10vw)",
	rowGap: "1rem",
	flexWrap: "wrap",
	alignItems: "center",
	fontSize: "xs",
	color: "text.muted",
});

const noteTitle = css({
	fontSize: "xl",
	fontWeight: "semibold",
	margin: 0,
});

const discovery = css({
	display: "grid",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		lg: "23.75rem minmax(0, 1fr)",
	},
	gap: "1.375rem",
	paddingBlock: "2.375rem 3.25rem",
});

const band = css({
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	paddingBlock: "2rem 2.625rem",
});

const next = css({
	display: "grid",
	gridTemplateColumns: { base: "minmax(0, 1fr)", lg: "22.5rem 27.5rem" },
	gap: { base: "2rem", lg: "7.5rem" },
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	paddingBlock: "2.625rem",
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
	const { releases: releaseResult, catalog, facets } = Route.useLoaderData();
	const latest = findLatestStable(releaseResult.releases);

	return (
		<SiteMain>
			<section className={webFrame} aria-label={t("home.discover.aria")}>
				<div className={discovery}>
					<div className={stack({ gap: 3 })}>
						<div className={stack({ gap: 2 })}>
							<span className={s.discoveryEyebrow}>
								{t("home.discover.eyebrow")}
							</span>
							<h1 className={title}>{t("home.discover.title")}</h1>
							<p className={lead}>{t("home.discover.lead")}</p>
						</div>
						<CatalogSearch facets={facets} />
						<Link className={s.link} to="/catalog">
							{t("home.discover.browse")}
						</Link>
					</div>
					<WorkShelf result={catalog} />
				</div>
			</section>

			<section className={webFrame} aria-label={t("home.panel.aria")}>
				<div className={band}>
					<div className={stack({ gap: 3 })}>
						<h2 className={noteTitle}>{t("home.panel.title")}</h2>
						<p className={body}>{t("home.panel.body")}</p>
						<div className={metaRow}>
							<span>{t("home.panel.platforms")}</span>
							{latest ? (
								<span>
									{t("home.panel.version", { version: latest.tagName })}
								</span>
							) : null}
						</div>
						<div className={actions}>
							<div className={css({ width: "9.375rem", maxWidth: "100%" })}>
								<Button
									as={Link}
									to="/download"
									variant="primary"
									uiSize="lg"
									fullWidth
								>
									{t("home.panel.download")}
								</Button>
							</div>
							<Link className={s.link} to="/features">
								{t("home.panel.explore")}
							</Link>
						</div>
					</div>
				</div>
			</section>

			<section className={webFrame} aria-label={t("home.next.aria")}>
				<div className={next}>
					<div className={stack({ gap: 2 })}>
						<h2 className={noteTitle}>{t("home.share.title")}</h2>
						<p className={body}>{t("home.share.body")}</p>
					</div>
					<div className={stack({ gap: 2 })}>
						<h2 className={noteTitle}>{t("home.publish.title")}</h2>
						<p className={body}>{t("home.publish.body")}</p>
						<div>
							<Button as={Link} to="/dashboard" variant="secondary" uiSize="sm">
								{t("home.publish.cta")}
							</Button>
						</div>
					</div>
				</div>
			</section>
		</SiteMain>
	);
}
