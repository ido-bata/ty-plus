import { useNavigate } from "@tanstack/react-router";
import { Button, Input } from "@ty-plus/ui";
import { ChevronDown } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogFacets } from "../../../lib/catalog/presentation/facets";
import type { CatalogRouteSearch } from "../../../lib/catalog/types";

const form = css({
	display: "grid",
	gridTemplateColumns: "minmax(0, 1fr)",
	gap: "1.5rem",
});

const filterField = css({ minWidth: 0, display: "grid", gap: "0.375rem" });
const filterLabel = css({ fontSize: "text-md", color: "text.muted" });
const suggestions = css({
	position: "relative",
	minWidth: 0,
	"& input[list]": {
		paddingInlineEnd: "2rem",
		_placeholder: { color: "text.muted" },
	},
	"& input[list]::-webkit-calendar-picker-indicator": { opacity: 0 },
	"& svg": {
		position: "absolute",
		insetInlineEnd: "0.625rem",
		top: "50%",
		transform: "translateY(-50%)",
		pointerEvents: "none",
		color: "text.muted",
	},
});
const actions = css({
	display: "flex",
	gap: "0.75rem",
	flexWrap: "wrap",
});
const toggle = css({ display: { base: "block", lg: "none" } });
const filterTitle = css({
	display: { base: "none", lg: "block" },
	fontSize: "text-md",
	fontWeight: "semibold",
	margin: "0 0 0.75rem",
});
const panel = css({
	display: { base: "none", lg: "block" },
	'&[data-open="true"]': { display: "block" },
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

export function CatalogClear({ prominent = false }: { prominent?: boolean }) {
	const { t } = useTranslation("web");
	return (
		<Button
			form="catalog-filters"
			type="reset"
			variant={prominent ? "primary" : "link"}
			uiSize={prominent ? "touch" : "content"}
			fullWidth={prominent}
		>
			{t(prominent ? "catalog.results.clear" : "catalog.filters.clearAll")}
		</Button>
	);
}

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
	const [open, setOpen] = useState(false);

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

	const onReset = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const formElement = event.currentTarget;
		for (const name of ["q", "category", "tag", "platform"]) {
			const input = formElement.elements.namedItem(name);
			if (input instanceof HTMLInputElement) input.value = "";
		}
		void navigate({ to: "/catalog", search: {} });
	};

	const filters = (
		[
			{
				name: "category" as const,
				label: t("catalog.filters.category"),
				placeholder: t("catalog.filters.categoryAll"),
				values: facets?.categories ?? [],
			},
			{
				name: "tag" as const,
				label: t("catalog.filters.tag"),
				placeholder: t("catalog.filters.tagAll"),
				values: facets?.tags ?? [],
			},
			{
				name: "platform" as const,
				label: t("catalog.filters.platform"),
				placeholder: t("catalog.filters.platformAll"),
				values: facets?.platforms ?? [],
			},
		] as const
	).map((filter) => {
		const listId = `${uid}-${filter.name}`;
		const inputId = `${listId}-input`;
		const options = facetOptions(filter.values, search[filter.name]);
		return (
			<div className={filterField} key={filter.name}>
				<label className={filterLabel} htmlFor={inputId}>
					{filter.label}
				</label>
				<div className={suggestions}>
					<Input
						id={inputId}
						name={filter.name}
						uiSize="lg"
						list={options.length > 0 ? listId : undefined}
						defaultValue={search[filter.name] ?? ""}
						placeholder={filter.placeholder}
					/>
					{options.length > 0 ? <ChevronDown aria-hidden size={14} /> : null}
				</div>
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
		<aside>
			<p className={filterTitle}>{t("catalog.filterToggle")}</p>
			<div className={toggle}>
				<Button
					type="button"
					variant="secondary"
					uiSize="md"
					aria-expanded={open}
					aria-controls="catalog-filter-panel"
					onClick={() => setOpen(!open)}
				>
					{t("catalog.filterToggle")}
				</Button>
			</div>
			<div id="catalog-filter-panel" className={panel} data-open={open}>
				<form
					id="catalog-filters"
					key={JSON.stringify(search)}
					className={form}
					onSubmit={onSubmit}
					onReset={onReset}
					role="search"
					aria-label={t("catalog.filters.queryLabel")}
				>
					{filters}
					<div className={actions}>
						<Button type="submit" variant="default" uiSize="md">
							{t("catalog.filters.submit")}
						</Button>
						<CatalogClear />
					</div>
				</form>
			</div>
		</aside>
	);
}
