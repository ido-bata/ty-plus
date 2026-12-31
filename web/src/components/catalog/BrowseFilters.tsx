import { useNavigate } from "@tanstack/react-router";
import { Button, Input, ListSelect, SearchField } from "@ty-plus/ui";
import { Search } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import {
	type CatalogFacets,
	formatPlatform,
} from "../../lib/catalog/presentation/facets";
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

const optionsFor = (
	values: string[],
	allLabel: string,
): { value: string; label: string }[] => [
	{ value: "", label: allLabel },
	...values.map((v) => ({ value: v, label: formatPlatform(v) })),
];

/**
 * Catalog filter bar. The keyword stays uncontrolled (SSR-friendly); the
 * three exact-match filters are selects fed by `facets` — values actually
 * present in the published catalog, so an offered option can never match
 * nothing. When facets are unavailable the same fields degrade to free
 * text inputs. Filter changes reset `page` — a new query starts at page 1.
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
	const [category, setCategory] = useState(search.category ?? "");
	const [tag, setTag] = useState(search.tag ?? "");
	const [platform, setPlatform] = useState(search.platform ?? "");

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const q = data.get("q");
		void navigate({
			to: "/catalog",
			search: {
				...field("q", typeof q === "string" && q.trim() ? q.trim() : undefined),
				...field("category", category || undefined),
				...field("tag", tag || undefined),
				...field("platform", platform || undefined),
			},
		});
	};

	const onReset = () => {
		setCategory("");
		setTag("");
		setPlatform("");
		void navigate({ to: "/catalog", search: {} });
	};

	const selects = facets
		? ([
				{
					key: "category" as const,
					label: t("catalog.filters.category"),
					all: t("catalog.filters.categoryAll"),
					value: category,
					onChange: setCategory,
					options: optionsFor(
						facets.categories,
						t("catalog.filters.categoryAll"),
					),
				},
				{
					key: "tag" as const,
					label: t("catalog.filters.tag"),
					all: t("catalog.filters.tagAll"),
					value: tag,
					onChange: setTag,
					options: optionsFor(facets.tags, t("catalog.filters.tagAll")),
				},
				{
					key: "platform" as const,
					label: t("catalog.filters.platform"),
					all: t("catalog.filters.platformAll"),
					value: platform,
					onChange: setPlatform,
					options: optionsFor(
						facets.platforms,
						t("catalog.filters.platformAll"),
					),
				},
			] as const)
		: null;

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
			{selects ? (
				selects.map((sel) => (
					<div className={filterField} key={sel.key}>
						<ListSelect
							options={[...sel.options]}
							value={sel.value}
							onChange={sel.onChange}
							placeholder={sel.all}
							aria-label={sel.label}
						/>
					</div>
				))
			) : (
				<>
					<div className={filterField}>
						<Input
							label={t("catalog.filters.category")}
							name="category"
							defaultValue={search.category ?? ""}
							placeholder={t("catalog.filters.anyValue")}
						/>
					</div>
					<div className={filterField}>
						<Input
							label={t("catalog.filters.tag")}
							name="tag"
							defaultValue={search.tag ?? ""}
							placeholder={t("catalog.filters.anyValue")}
						/>
					</div>
					<div className={filterField}>
						<Input
							label={t("catalog.filters.platform")}
							name="platform"
							defaultValue={search.platform ?? ""}
							placeholder={t("catalog.filters.anyValue")}
						/>
					</div>
				</>
			)}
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
