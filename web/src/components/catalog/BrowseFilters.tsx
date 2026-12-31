import { useNavigate } from "@tanstack/react-router";
import { Button, Input, SearchField } from "@ty-plus/ui";
import { Search } from "lucide-react";
import { type FormEvent, useId } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogFacets } from "../../lib/catalog/presentation/facets";
import type { CatalogRouteSearch } from "../../lib/catalog/types";

const form = css({
	display: "grid",
	gridTemplateColumns: {
		base: "1fr",
		md: "repeat(12, minmax(0, 1fr))",
	},
	gap: "0.75rem",
	alignItems: "end",
});

const qField = css({ gridColumn: { base: "auto", md: "span 12" } });
const filterField = css({
	gridColumn: { base: "auto", md: "span 4" },
	minWidth: 0,
});
const actions = css({
	display: "flex",
	gap: "0.5rem",
	gridColumn: { base: "auto", md: "span 12" },
});

const field = (
	name: "q" | "category" | "tag" | "platform",
	value: string | undefined,
): Pick<CatalogRouteSearch, typeof name> =>
	(value ? { [name]: value } : {}) as Pick<CatalogRouteSearch, typeof name>;

/**
 * Merge facet values with the filter currently active in the URL. Facets
 * enumerate only the first catalog page (the API has no facets endpoint
 * and a full scan is not an option), so a value that is active but not
 * yet enumerated must still be offered — otherwise the control would
 * silently drop the user's query on the next submit.
 */
const facetOptions = (
	values: string[],
	active: string | undefined,
): string[] =>
	active && !values.includes(active)
		? [...values, active].sort((a, b) => a.localeCompare(b))
		: values;

const text = (data: FormData, name: string): string | undefined => {
	const value = data.get(name);
	return typeof value === "string" && value.trim() ? value.trim() : undefined;
};

/**
 * Catalog filter bar — one definition for every state: four uncontrolled
 * fields whose values are read from the form on submit, so selects,
 * degraded free text and the search URL can never disagree. Facet values
 * (when reachable) are offered as `<datalist>` suggestions — real
 * published values — while any typed value remains submittable, so a
 * filter the facet page has not enumerated yet is never unsearchable.
 * Filter changes reset `page` — a new query starts at page 1.
 */
export function BrowseFilters({
	search,
	facets,
}: {
	search: CatalogRouteSearch;
	facets: CatalogFacets | null;
}) {
	const { t } = useTranslation("web");
	const navigate = useNavigate();
	const uid = useId();

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		void navigate({
			to: "/catalog",
			search: {
				...field("q", text(data, "q")),
				...field("category", text(data, "category")),
				...field("tag", text(data, "tag")),
				...field("platform", text(data, "platform")),
			},
		});
	};

	const onReset = () => {
		void navigate({ to: "/catalog", search: {} });
	};

	const filters = (
		[
			{
				name: "category" as const,
				label: t("catalog.filters.category"),
				values: facets?.categories ?? [],
			},
			{
				name: "tag" as const,
				label: t("catalog.filters.tag"),
				values: facets?.tags ?? [],
			},
			{
				name: "platform" as const,
				label: t("catalog.filters.platform"),
				values: facets?.platforms ?? [],
			},
		] as const
	).map((filter) => {
		const listId = `${uid}-${filter.name}`;
		const options = facetOptions(filter.values, search[filter.name]);
		return (
			<div className={filterField} key={filter.name}>
				<Input
					label={filter.label}
					name={filter.name}
					list={options.length > 0 ? listId : undefined}
					defaultValue={search[filter.name] ?? ""}
					placeholder={t("catalog.filters.anyValue")}
				/>
				{options.length > 0 ? (
					<datalist id={listId}>
						{options.map((value) => (
							<option key={value} value={value} />
						))}
					</datalist>
				) : null}
			</div>
		);
	});

	return (
		<form
			key={JSON.stringify(search)}
			className={form}
			onSubmit={onSubmit}
			role="search"
			aria-label={t("catalog.filters.queryLabel")}
		>
			<div className={qField}>
				<SearchField
					icon={Search}
					uncontrolled
					name="q"
					defaultValue={search.q ?? ""}
					placeholder={t("catalog.filters.queryPlaceholder")}
					aria-label={t("catalog.filters.queryLabel")}
				/>
			</div>
			{filters}
			<div className={actions}>
				<Button type="submit" variant="primary" uiSize="md">
					{t("catalog.filters.submit")}
				</Button>
				<Button type="button" variant="secondary" uiSize="md" onClick={onReset}>
					{t("catalog.filters.clearAll")}
				</Button>
			</div>
		</form>
	);
}
