import { Link, useRouter } from "@tanstack/react-router";
import { Button, Notice } from "@ty-plus/ui";
import { CheckCircle, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogFacets } from "../../../lib/catalog/presentation/facets";
import type { CatalogRouteSearch } from "../../../lib/catalog/types";
import type { CatalogSearchResult } from "../../../server/catalog";
import { webFrame } from "../../../styles/layout";
import * as s from "../../../styles/site";
import { SiteMain } from "../../SiteMain";
import { BrowseFilters } from "./Filters";
import { BrowseResults } from "./Results";

const shell = css({
	display: "grid",
	gridTemplateColumns: { base: "minmax(0, 1fr)", lg: "12.5rem minmax(0, 1fr)" },
	gap: "1.0625rem",
	maxWidth: "77.5625rem",
	minHeight: { lg: "calc(100dvh - 11.5rem)" },
	marginInlineStart: { base: "1rem", lg: "max(2rem, calc(50% - 35.75rem))" },
	marginInlineEnd: { base: "1rem", lg: "2rem" },
	paddingBlock: "2.75rem 1rem",
});
const mainColumn = css({
	minWidth: 0,
	display: "grid",
	gap: "2.25rem",
	alignContent: "start",
});
const intro = css({ display: "grid", gap: "0.5rem" });
const title = css({
	fontSize: "text-display-md",
	fontWeight: "normal",
	margin: 0,
});
const lead = css({ fontSize: "text-md", color: "text.muted", margin: 0 });
const failure = css({ display: "grid", justifyItems: "start", gap: "1.75rem" });
const unavailableCount = css({
	fontSize: "text-md",
	color: "text.muted",
	margin: "0 0 1.5rem",
	paddingBlockEnd: "1rem",
	borderBottomWidth: "hairline",
	borderBottomStyle: "solid",
	borderBottomColor: "border.subtle",
});
const retryAction = css({ width: "9.375rem", maxWidth: "100%" });
const toast = css({
	position: "fixed",
	zIndex: "var(--ty-z-header)",
	top: "5.0625rem",
	right: "1.5rem",
	width: "min(22.75rem, calc(100% - 2rem))",
	display: "grid",
	gridTemplateColumns: "auto minmax(0, 1fr) auto",
	alignItems: "start",
	gap: "0.75rem",
	padding: "1rem",
	backgroundColor: "surface.dialog",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
	borderLeftWidth: "calc(var(--ty-shell-border-width) * 2)",
	borderLeftColor: "text.primary",
	borderRadius: "surface-card",
	minHeight: { lg: "9.375rem" },
});
const toastText = css({ minWidth: 0, fontSize: "text-md" });
const toastDetail = css({
	color: "text.muted",
	margin: "0.25rem 0 0",
	overflowWrap: "anywhere",
});
const publish = css({
	borderTopWidth: "hairline",
	borderTopStyle: "solid",
	borderTopColor: "border.subtle",
	paddingBlock: "0.75rem",
});

export function BrowseView({
	search,
	result,
	facets,
}: {
	search: CatalogRouteSearch;
	result: CatalogSearchResult;
	facets: CatalogFacets | null;
}) {
	const { t } = useTranslation("web");
	const router = useRouter();
	const [retried, setRetried] = useState(false);
	const [busy, setBusy] = useState(false);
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
		<SiteMain>
			<section className={shell} aria-label={t("catalog.aria")}>
				<BrowseFilters search={search} facets={facets} />
				<div className={mainColumn}>
					<div className={intro}>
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
							<BrowseResults
								result={result.data}
								search={search}
								page={search.page ?? 1}
							/>
						</>
					) : result.status === "invalid" ? (
						<Notice tone="warning" role="status">
							<strong>{t("catalog.states.invalidTitle")}</strong>
							<br />
							{t("catalog.states.invalidBody")}
						</Notice>
					) : (
						<div>
							<p className={unavailableCount}>
								{t("catalog.states.unavailableCount")}
							</p>
							<div className={failure} role="alert">
								<strong>{t("catalog.states.unavailableTitle")}</strong>
								<p className={lead}>{t("catalog.states.unavailableBody")}</p>
								<div className={retryAction}>
									<Button
										type="button"
										variant="default"
										uiSize="touch"
										fullWidth
										disabled={busy}
										onClick={() => void retry()}
									>
										{t("catalog.states.retry")}
									</Button>
								</div>
							</div>
						</div>
					)}
				</div>
				{retried && result.status === "ok" ? (
					<div className={toast} role="status">
						<CheckCircle size={18} aria-hidden />
						<div className={toastText}>
							<strong>{t("catalog.restored")}</strong>
							{search.q ? (
								<p className={toastDetail}>
									{t("catalog.translated", { query: search.q })}
								</p>
							) : null}
						</div>
						<Button
							type="button"
							variant="ghost"
							uiSize="sm"
							aria-label={t("catalog.dismiss")}
							onClick={() => setRetried(false)}
						>
							<X aria-hidden />
						</Button>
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
		</SiteMain>
	);
}
