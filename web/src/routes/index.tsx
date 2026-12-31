import { createFileRoute, Link } from "@tanstack/react-router";
import { Badge, Button, cx } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { WorkShelf } from "../components/catalog/WorkShelf";
import { HomeCatalogSearch } from "../components/HomeCatalogSearch";
import { i18n } from "../i18n";
import { findLatestStable } from "../lib/releases";
import { SITE } from "../lib/site";
import { getCatalogFacets, searchCatalog } from "../server/catalog";
import { listReleases } from "../server/releases";
import {
	container,
	grid,
	section,
	span4,
	span8,
	stack,
} from "../styles/layout";
import * as s from "../styles/site";
import { eyebrow } from "../styles/site";

export const Route = createFileRoute("/")({
	loader: async () => {
		const [releases, catalog, facets] = await Promise.all([
			listReleases(),
			searchCatalog({ data: { limit: 10 } }),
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
	gap: "1rem",
	flexWrap: "wrap",
	alignItems: "center",
	fontSize: "xs",
	color: "text.muted",
});

const noteTitle = css({
	fontSize: "text-body",
	fontWeight: "semibold",
	margin: 0,
});

function HomePage() {
	const { t } = useTranslation("web");
	const { releases: releaseResult, catalog, facets } = Route.useLoaderData();
	const latest = findLatestStable(releaseResult.releases);

	return (
		<main>
			{/* Discovery first — the anonymous path starts here: search the
			    published catalog, then browse the real work shelf. Product
			    showcase stays on /features (design ledger web.md). */}
			<section
				className={cx(
					container({ size: "wide" }),
					section({ variant: "flow" }),
				)}
				aria-label={t("home.discover.aria")}
			>
				<div className={grid({ gap: 3 })}>
					<div className={cx(span4, stack({ gap: 3 }))}>
						<div className={stack({ gap: 3 })}>
							<span className={eyebrow}>{t("home.discover.eyebrow")}</span>
							<h1 className={s.h1}>{t("home.discover.title")}</h1>
							<p className={s.lead}>{t("home.discover.lead")}</p>
						</div>
						<HomeCatalogSearch facets={facets} />
						<div>
							<Button as={Link} to="/catalog" variant="secondary" uiSize="sm">
								{t("home.discover.browse")}
							</Button>
						</div>
					</div>
					<div className={cx(span8, stack({ gap: 3 }))}>
						<WorkShelf result={catalog} />
					</div>
				</div>
			</section>

			{/* Panel path — the AE product stays reachable without an
			    account; the version shown is the real latest Stable. */}
			<section
				className={cx(
					container({ size: "content" }),
					section({ variant: "band" }),
				)}
				aria-label={t("home.panel.aria")}
			>
				<div className={cx(span8, stack({ gap: 3 }))}>
					<h2 className={s.h2}>{t("home.panel.title")}</h2>
					<p className={s.body}>{t("home.panel.body")}</p>
					<div className={metaRow}>
						<Badge tone="neutral">{t("home.panel.platforms")}</Badge>
						{latest ? (
							<span>
								{t("home.panel.version", { version: latest.tagName })}
							</span>
						) : null}
					</div>
					<div className={stack({ gap: 2 })}>
						<div>
							<Button as={Link} to="/download" variant="primary" uiSize="md">
								{t("home.panel.download")}
							</Button>
						</div>
						<div>
							<Button as={Link} to="/features" variant="secondary" uiSize="sm">
								{t("home.panel.explore")}
							</Button>
						</div>
					</div>
				</div>
			</section>

			{/* Sharing + publishing notes — what anonymous visitors can do
			    next, stated plainly. */}
			<section
				className={cx(
					container({ size: "content" }),
					section({ variant: "band" }),
				)}
				aria-label={t("home.next.aria")}
			>
				<div className={grid({ cols: 2, gap: 3 })}>
					<div className={stack({ gap: 2 })}>
						<h2 className={noteTitle}>{t("home.share.title")}</h2>
						<p className={s.body}>{t("home.share.body")}</p>
					</div>
					<div className={stack({ gap: 2 })}>
						<h2 className={noteTitle}>{t("home.publish.title")}</h2>
						<p className={s.body}>{t("home.publish.body")}</p>
						<div>
							<Button as={Link} to="/dashboard" variant="secondary" uiSize="sm">
								{t("home.publish.cta")}
							</Button>
						</div>
					</div>
				</div>
			</section>
		</main>
	);
}
