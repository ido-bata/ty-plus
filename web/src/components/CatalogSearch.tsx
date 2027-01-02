import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Button, SearchField } from "@ty-plus/ui";
import { Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	type CatalogFacets,
	formatPlatform,
} from "../lib/catalog/presentation/facets";
import type { CatalogRouteSearch } from "../lib/catalog/types";

const form = css({
	display: "grid",
	width: "100%",
	minWidth: 0,
	gridTemplateColumns: {
		base: "minmax(0, 1fr)",
		sm: "minmax(0, 1fr) minmax(6.875rem, auto)",
	},
	maxWidth: "49.625rem",
	gap: "0.75rem",
	alignItems: "center",
});

const row = css({
	gridColumn: "1 / -1",
	display: "flex",
	alignItems: "center",
	flexWrap: "wrap",
	gap: "0.5rem",
});
const rowLabel = css({ fontSize: "shell-text", color: "text.muted" });

export function CatalogSearch({
	facets,
	search = {},
}: {
	facets?: CatalogFacets | null;
	search?: CatalogRouteSearch;
}) {
	const { t } = useTranslation("web");
	const navigate = useNavigate();
	const pathname = useRouterState({ select: (s) => s.location.pathname });
	const [platform, setPlatform] = useState("");
	const onCatalog = pathname === "/catalog" || pathname === "/catalog/";
	const home = facets !== undefined;

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const q = data.get("q");
		void navigate({
			to: "/catalog",
			search: {
				...(typeof q === "string" && q.trim() ? { q: q.trim() } : {}),
				...(platform ? { platform } : {}),
			},
		});
	};

	const platformOptions = [
		{ value: "", label: t("home.discover.all") },
		...(facets?.platforms ?? []).map((p) => ({
			value: p,
			label: formatPlatform(p),
		})),
	];

	const field = (
		<SearchField
			key={JSON.stringify(search)}
			icon={Search}
			uiSize={home ? "xl" : "lg"}
			uncontrolled
			name="q"
			form={!home && onCatalog ? "catalog-filters" : undefined}
			defaultValue={search.q ?? ""}
			placeholder={t("catalog.filters.queryPlaceholder")}
			aria-label={t("catalog.filters.queryLabel")}
		/>
	);

	if (!home && onCatalog) return field;
	if (!home) {
		return (
			<form onSubmit={onSubmit} role="search">
				{field}
			</form>
		);
	}
	return (
		<form className={form} onSubmit={onSubmit} role="search">
			{field}
			<div>
				<Button type="submit" variant="primary" uiSize="xl" fullWidth>
					{t("catalog.filters.submit")}
				</Button>
			</div>
			{facets?.tags.includes("preview") ? (
				<div className={row}>
					<span className={rowLabel}>{t("home.discover.byGoal")}</span>
					<Button
						type="button"
						variant="default"
						shape="pill"
						uiSize="sm"
						onClick={() =>
							void navigate({
								to: "/catalog",
								search: { q: "preview", ...(platform ? { platform } : {}) },
							})
						}
					>
						{t("home.discover.preview")}
					</Button>
				</div>
			) : null}
			<div className={row}>
				<span className={rowLabel}>{t("home.discover.software")}</span>
				{platformOptions.map((option) => (
					<Button
						key={option.value}
						type="button"
						shape="pill"
						uiSize="sm"
						variant={platform === option.value ? "default" : "ghost"}
						aria-pressed={platform === option.value}
						onClick={() => setPlatform(option.value)}
					>
						{option.label}
					</Button>
				))}
			</div>
		</form>
	);
}
