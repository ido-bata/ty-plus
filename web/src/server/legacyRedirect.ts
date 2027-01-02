import { PUBLIC_PAGE_PATHS } from "../lib/publicPages";

const LEGACY_HOST = "ty-plus-web.ty-plus-catalog.workers.dev";
const CANONICAL_ORIGIN = "https://ty-plus.cc";
const STATIC_PAGES = new Set<string>(PUBLIC_PAGE_PATHS);
const CATALOG_WORK = /^\/catalog\/[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SEARCH_KEYS = ["q", "category", "tag", "platform", "page"];

export function legacyRedirect(request: Request): Response | undefined {
	if (request.method !== "GET" && request.method !== "HEAD") return;
	const url = new URL(request.url);
	if (url.hostname !== LEGACY_HOST) return;
	const path = url.pathname.replace(/\/$/, "") || "/";
	if (!STATIC_PAGES.has(path) && !CATALOG_WORK.test(path)) return;
	if (path === "/catalog/v1") return;

	const target = new URL(CANONICAL_ORIGIN);
	target.pathname = url.pathname;
	for (const key of SEARCH_KEYS) {
		for (const value of url.searchParams.getAll(key)) {
			target.searchParams.append(key, value);
		}
	}
	return new Response(null, {
		status: 302,
		headers: { Location: target.href, "Cache-Control": "no-store" },
	});
}
