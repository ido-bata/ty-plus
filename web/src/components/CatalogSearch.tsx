import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Button, ListSelect, SearchField } from "@ty-plus/ui";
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
	gridTemplateColumns: "minmax(0, 1fr) 5.625rem",
	gap: "0.625rem",
	alignItems: "center",
});

const qWrap = css({ gridColumn: "1 / -1", minWidth: 0 });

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

	const platformOptions =
		home && facets?.platforms.length
			? [
					{ value: "", label: t("catalog.filters.platformAll") },
					...facets.platforms.map((p) => ({
						value: p,
						label: formatPlatform(p),
					})),
				]
			: null;

	const field = (
		<SearchField
			key={JSON.stringify(search)}
			icon={Search}
			uiSize="lg"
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
			<div className={qWrap}>{field}</div>
			{platformOptions ? (
				<div>
					<ListSelect
						options={platformOptions}
						value={platform}
						onChange={setPlatform}
						placeholder={t("catalog.filters.platformAll")}
						aria-label={t("catalog.filters.platform")}
					/>
				</div>
			) : null}
			<div className={css({ gridColumn: "2" })}>
				<Button type="submit" variant="primary" uiSize="lg" fullWidth>
					{t("catalog.filters.submit")}
				</Button>
			</div>
		</form>
	);
}
