import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Button, Notice } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { CatalogEntryDetail } from "../../components/CatalogEntryDetail";
import { i18n } from "../../i18n";
import { SITE } from "../../lib/site";
import { getCatalogDetail } from "../../server/catalog";
import { container, section } from "../../styles/layout";
import * as s from "../../styles/site";
import { eyebrow } from "../../styles/site";

export const Route = createFileRoute("/catalog/$contentId")({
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
	head: ({ loaderData }) => ({
		meta:
			loaderData?.status === "ok"
				? [
						{
							title: i18n.t("catalog.detail.metaTitle", {
								ns: "web",
								title: loaderData.entry.title,
								name: SITE.name,
							}),
						},
						...(loaderData.entry.description
							? [
									{
										name: "description",
										content: loaderData.entry.description,
									},
								]
							: []),
					]
				: [
						{
							title: i18n.t("catalog.detail.notFoundTitle", { ns: "web" }),
						},
					],
	}),
	component: CatalogDetailPage,
});

function CatalogNotFound() {
	const { t } = useTranslation("web");
	return (
		<main>
			<section className={container({ size: "narrow" })}>
				<div className={section({ variant: "prose" })}>
					<Notice tone="info">
						<strong>{t("catalog.detail.notFoundTitle")}</strong>
						<br />
						{t("catalog.detail.notFoundBody")}
					</Notice>
					<p className={s.body}>
						<Button as={Link} to="/catalog" variant="secondary" uiSize="sm">
							{t("catalog.detail.backToCatalog")}
						</Button>
					</p>
				</div>
			</section>
		</main>
	);
}

function CatalogDetailPage() {
	const { t } = useTranslation("web");
	const result = Route.useLoaderData();

	if (result.status !== "ok") {
		return (
			<main>
				<section className={container({ size: "narrow" })}>
					<div className={section({ variant: "prose" })}>
						<Notice tone="error">
							<strong>{t("catalog.states.unavailableTitle")}</strong>
							<br />
							{t("catalog.states.unavailableBody")}
						</Notice>
						<p>
							<Button as={Link} to="/catalog" variant="secondary" uiSize="sm">
								{t("catalog.detail.backToCatalog")}
							</Button>
						</p>
					</div>
				</section>
			</main>
		);
	}

	return (
		<main>
			<section
				className={container({ size: "content" })}
				aria-label={result.entry.title}
			>
				<div className={section({ variant: "prose" })}>
					<p>
						<Button as={Link} to="/catalog" variant="bare" uiSize="content">
							← {t("catalog.detail.backToCatalog")}
						</Button>
					</p>
					<span className={eyebrow}>{t("catalog.detail.eyebrow")}</span>
					<CatalogEntryDetail entry={result.entry} download={result.download} />
				</div>
			</section>
		</main>
	);
}
