import { Link } from "@tanstack/react-router";
import { Notice } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { formatPlatform } from "../../lib/catalog/presentation/facets";
import type { CatalogEntry } from "../../lib/catalog/types";
import type { CatalogSearchResult } from "../../server/catalog";
import { stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { EntryCard } from "./EntryCard";

const shelfGrid = css({
	display: "grid",
	gap: "3rem",
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		md: "13.25rem minmax(0, 32rem)",
	},
});
const shelf = css({
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	paddingBlock: "1.25rem 0.75rem",
	minHeight: { md: "24.5625rem" },
});
const card = css({ maxWidth: "13.25rem" });
const metadata = css({
	fontSize: "shell-text",
	color: "text.muted",
	margin: "0.25rem 0 0",
	overflowWrap: "anywhere",
});
const featureTitle = css({
	fontSize: "xl",
	fontWeight: "normal",
	margin: 0,
	overflowWrap: "anywhere",
});
const featureBody = css({
	fontSize: "text-md",
	color: "text.muted",
	margin: 0,
	overflowWrap: "anywhere",
});
const feature = css({ paddingBlockStart: { base: 0, md: "1.5rem" } });
const download = css({
	fontSize: "sm",
	color: "text.muted",
	textDecoration: "underline",
	textUnderlineOffset: "2px",
});

const shelfHead = css({
	display: "flex",
	alignItems: "baseline",
	justifyContent: "space-between",
	gap: "1rem",
	flexWrap: "wrap",
});

const viewAll = css({
	fontSize: "text-prompt",
	fontWeight: "medium",
	color: "text.primary",
	textDecoration: "none",
	textUnderlineOffset: "2px",
	whiteSpace: "nowrap",
	_hover: { textDecoration: "underline" },
	_focusVisible: { textDecoration: "underline" },
});

/**
 * Home work shelf, using a published entry and its real metadata.
 */
export function WorkShelf({
	featured,
	status,
}: {
	featured?: CatalogEntry;
	status: CatalogSearchResult["status"];
}) {
	const { t } = useTranslation("web");
	const workArea = featured?.contentId === "work-area" && !featured.listing;
	const script = workArea
		? featured.files.find((file) => file.name.toLowerCase().endsWith(".jsx"))
		: undefined;

	return (
		<section
			className={`${shelf} ${stack({ gap: 2, align: "stretch" })}`}
			aria-label={t("home.shelf.title")}
		>
			<div className={shelfHead}>
				<h2
					className={css({ fontSize: "xl", fontWeight: "semibold", margin: 0 })}
				>
					{t("home.shelf.title")}
				</h2>
				<Link className={viewAll} to="/catalog">
					{t("home.shelf.viewAll")} ↗
				</Link>
			</div>
			{status === "ok" ? (
				featured ? (
					<div className={shelfGrid}>
						<div className={card}>
							<EntryCard entry={featured} />
							<p className={metadata}>
								{[
									...featured.platforms.map(formatPlatform),
									featured.license.name ?? featured.license.id,
								].join(" · ")}
							</p>
							{script ? (
								<Link
									to="/catalog/$contentId"
									params={{ contentId: featured.contentId }}
									className={download}
								>
									{t("catalog.detail.download", { fileName: script.name })}
								</Link>
							) : null}
						</div>
						<div className={`${feature} ${stack({ gap: 3 })}`}>
							<h3 className={featureTitle}>
								{workArea ? t("home.shelf.featureTitle") : featured.title}
							</h3>
							{workArea || featured.listing?.purpose || featured.description ? (
								<p className={featureBody}>
									{workArea
										? t("home.shelf.featureBody")
										: (featured.listing?.purpose ?? featured.description)}
								</p>
							) : null}
							<Link
								className={s.link}
								to="/catalog/$contentId"
								params={{ contentId: featured.contentId }}
							>
								{featured.title} →
							</Link>
						</div>
					</div>
				) : (
					<p className={s.muted}>{t("catalog.results.emptyBody")}</p>
				)
			) : (
				<Notice tone="error" role="alert">
					<strong>{t("catalog.states.unavailableTitle")}</strong>
					<br />
					{t("catalog.states.unavailableBody")}
				</Notice>
			)}
		</section>
	);
}
