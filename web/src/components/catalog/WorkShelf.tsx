import { Link } from "@tanstack/react-router";
import { Notice } from "@ty-plus/ui";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogSearchResponse } from "../../lib/catalog/types";
import { stack } from "../../styles/layout";
import * as s from "../../styles/site";
import { EntryCard } from "./EntryCard";

/* Same density contract as the catalog result grid: comparable works at
   a glance on every viewport. */
const shelfGrid = css({
	display: "grid",
	gap: "1rem",
	gridTemplateColumns: {
		base: "repeat(2, minmax(0, 1fr))",
		md: "repeat(3, minmax(0, 13.25rem))",
	},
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
 * Home work shelf — the newest published catalog entries as real cards.
 * Renders nothing promotional: every card is a live entry, and an
 * unreachable catalog shows the same honest notice the catalog page uses.
 */
export function WorkShelf({
	result,
}: {
	result:
		| { status: "ok"; data: CatalogSearchResponse }
		| { status: "invalid" }
		| { status: "unavailable" };
}) {
	const { t } = useTranslation("web");

	return (
		<div className={stack({ gap: 3, align: "stretch" })}>
			<div className={shelfHead}>
				<h2
					className={css({ fontSize: "xl", fontWeight: "semibold", margin: 0 })}
				>
					{t("home.shelf.title")}
				</h2>
				<Link className={viewAll} to="/catalog">
					{t("home.shelf.viewAll")}
				</Link>
			</div>
			{result.status === "ok" ? (
				result.data.items.length > 0 ? (
					<div className={shelfGrid}>
						{result.data.items.slice(0, 3).map((entry) => (
							<EntryCard key={entry.contentId} entry={entry} />
						))}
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
		</div>
	);
}
