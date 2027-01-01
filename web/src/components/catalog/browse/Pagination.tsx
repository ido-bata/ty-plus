import { Link } from "@tanstack/react-router";
import { Button } from "@ty-plus/ui";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogRouteSearch } from "../../../lib/catalog/types";

const bar = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
	gap: "1rem",
	flexWrap: "wrap",
	width: "100%",
	maxWidth: "41.25rem",
});

const label = css({
	fontSize: "sm",
	color: "text.muted",
});

const controls = css({ display: "flex", gap: "0.5rem" });

/**
 * Prev/next paging for `/catalog`. Links keep every active filter and
 * only move `page`, so pagination stays shareable as a plain URL.
 */
export function BrowsePagination({
	search,
	page,
	pageCount,
}: {
	search: CatalogRouteSearch;
	page: number;
	pageCount: number;
}) {
	const { t } = useTranslation("web");
	if (pageCount <= 1) return null;
	return (
		<nav className={bar} aria-label={t("catalog.pagination.aria")}>
			<span className={label}>
				{t("catalog.pagination.position", { page, pageCount })}
			</span>
			<div className={controls}>
				{page > 1 ? (
					<Button
						as={Link}
						to="/catalog"
						search={{ ...search, page: page - 1 }}
						variant="secondary"
						uiSize="lg"
						start={<ArrowLeft aria-hidden />}
					>
						{t("catalog.pagination.previous")}
					</Button>
				) : null}
				{page < pageCount ? (
					<Button
						as={Link}
						to="/catalog"
						search={{ ...search, page: page + 1 }}
						variant="secondary"
						uiSize="lg"
						end={<ArrowRight aria-hidden />}
					>
						{t("catalog.pagination.next")}
					</Button>
				) : null}
			</div>
		</nav>
	);
}
