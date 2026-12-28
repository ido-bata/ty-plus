import { useNavigate } from "@tanstack/react-router";
import { Button, Input, SearchField } from "@ty-plus/ui";
import { Search } from "lucide-react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import type { CatalogRouteSearch } from "../lib/catalog/types";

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
 * Catalog filter bar. Inputs stay uncontrolled (SSR-friendly); the submit
 * handler reads FormData and pushes a new `/catalog` search. Filter
 * changes reset `page` — a new query starts at page 1.
 */
export function CatalogFilters({ search }: { search: CatalogRouteSearch }) {
	const { t } = useTranslation("web");
	const navigate = useNavigate();

	const onSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const text = (name: string): string | undefined => {
			const value = data.get(name);
			return typeof value === "string" && value.trim()
				? value.trim()
				: undefined;
		};
		void navigate({
			to: "/catalog",
			search: {
				...field("q", text("q")),
				...field("category", text("category")),
				...field("tag", text("tag")),
				...field("platform", text("platform")),
			},
		});
	};

	const onReset = () => {
		void navigate({ to: "/catalog", search: {} });
	};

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
			<div className={actions}>
				<Button type="submit" variant="primary" uiSize="md">
					{t("catalog.filters.submit")}
				</Button>
				<Button type="button" variant="secondary" uiSize="md" onClick={onReset}>
					{t("catalog.filters.reset")}
				</Button>
			</div>
		</form>
	);
}
