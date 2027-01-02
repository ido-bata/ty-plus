import { createFileRoute } from "@tanstack/react-router";
import { BrowseView } from "../../components/catalog/browse/View";
import { i18n } from "../../i18n";
import { parseCatalogRouteSearch } from "../../lib/catalog/presentation/search";
import type { CatalogRouteSearch } from "../../lib/catalog/types";
import { SITE } from "../../lib/site";
import { getCatalogFacets, searchCatalog } from "../../server/catalog";

export const Route = createFileRoute("/catalog/")({
	validateSearch: (search: Record<string, unknown>): CatalogRouteSearch =>
		parseCatalogRouteSearch(search),
	loaderDeps: ({ search }) => search,
	loader: async ({ deps }) => {
		const [result, facets] = await Promise.all([
			searchCatalog({ data: deps }),
			getCatalogFacets(),
		]);
		return { result, facets };
	},
	head: () => ({
		meta: [
			{ title: i18n.t("catalog.metaTitle", { ns: "web", name: SITE.name }) },
			{
				name: "description",
				content: i18n.t("catalog.metaDescription", { ns: "web" }),
			},
			{
				property: "og:title",
				content: i18n.t("catalog.metaTitle", { ns: "web", name: SITE.name }),
			},
			{ property: "og:url", content: `${SITE.url}/catalog` },
		],
	}),
	component: CatalogPage,
});

function CatalogPage() {
	const search = Route.useSearch();
	const { result, facets } = Route.useLoaderData();
	return (
		<BrowseView
			key={JSON.stringify(search)}
			search={search}
			result={result}
			facets={facets}
		/>
	);
}
