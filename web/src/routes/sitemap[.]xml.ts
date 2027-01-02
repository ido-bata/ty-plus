import { createFileRoute } from "@tanstack/react-router";
import { PUBLIC_PAGE_PATHS } from "../lib/publicPages";
import { publicPageUrl } from "../lib/site";
import { catalogSitemapPaths } from "../server/catalog";

export const Route = createFileRoute("/sitemap.xml")({
	server: {
		handlers: {
			GET: async () => {
				const paths = await catalogSitemapPaths();
				if (!paths) return new Response(null, { status: 503 });
				const entries = [...PUBLIC_PAGE_PATHS, ...paths].map(
					(path) => `<url><loc>${publicPageUrl(path)}</loc></url>`,
				);
				return new Response(
					`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join("")}</urlset>`,
					{ headers: { "Content-Type": "application/xml; charset=utf-8" } },
				);
			},
		},
	},
});
