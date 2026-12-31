import { describe, expect, it } from "vitest";
import {
	CatalogRequestError,
	fetchCatalogDownload,
	fetchCatalogEntry,
	fetchCatalogSearch,
} from "./client";
import { catalogOrigin } from "./config";
import { parseCatalogEntry, parseSearchResponse } from "./parse";

const ORIGIN = "https://catalog.example";

const jsonResponse = (status: number, body: unknown): Response =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});

const entryFixture = {
	contentId: "vintage-film-look",
	revision: 2,
	type: "preset",
	title: "Vintage Film Look",
	platforms: ["after-effects"],
	author: { name: "ty-plus" },
	license: { id: "MIT" },
	files: [
		{
			name: "vintage-film-look.zip",
			size: 1048576,
			sha256:
				"3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
		},
	],
	publishedAt: "2026-12-01T00:00:00Z",
};

const searchFixture = {
	items: [entryFixture],
	total: 1,
	limit: 50,
	offset: 0,
};

type FetchImpl = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

/** Records every requested URL and replies via `handler`. */
const recordingFetch = (
	handler: (url: URL) => Response | Promise<Response>,
): { fetchImpl: FetchImpl; urls: URL[] } => {
	const urls: URL[] = [];
	const fetchImpl: FetchImpl = async (input) => {
		const url =
			input instanceof URL
				? input
				: new URL(typeof input === "string" ? input : input.url);
		urls.push(url);
		return handler(url);
	};
	return { fetchImpl, urls };
};

describe("catalogOrigin", () => {
	it("prefers the explicit env override and strips trailing slashes", () => {
		expect(
			catalogOrigin({
				VITE_TY_PLUS_CATALOG_ORIGIN: "https://cat.example/",
				MODE: "production",
			}),
		).toBe("https://cat.example");
	});

	it("uses the production publisher origin only for production builds", () => {
		expect(catalogOrigin({ MODE: "production" })).toBe(
			"https://ty-plus-publisher.ty-plus-catalog.workers.dev",
		);
		expect(catalogOrigin({ MODE: "preview" })).toBe(
			"https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev",
		);
		expect(catalogOrigin({ MODE: "development" })).toBe(
			"https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev",
		);
		expect(catalogOrigin({})).toBe(
			"https://ty-plus-publisher-preview.ty-plus-catalog.workers.dev",
		);
	});
});

describe("fetchCatalogSearch", () => {
	it("sends q/category/tag/platform/limit/offset as query params", async () => {
		const { fetchImpl, urls } = recordingFetch(() =>
			jsonResponse(200, searchFixture),
		);
		const result = await fetchCatalogSearch(
			{
				q: "film",
				category: "color",
				tag: "film",
				platform: "after-effects",
				limit: 24,
				offset: 48,
			},
			{ origin: ORIGIN, fetchImpl },
		);
		expect(result.total).toBe(1);
		const url = urls[0];
		expect(url?.origin).toBe(ORIGIN);
		expect(url?.pathname).toBe("/catalog/v1/contents");
		expect(url?.searchParams.get("q")).toBe("film");
		expect(url?.searchParams.get("category")).toBe("color");
		expect(url?.searchParams.get("tag")).toBe("film");
		expect(url?.searchParams.get("platform")).toBe("after-effects");
		expect(url?.searchParams.get("limit")).toBe("24");
		expect(url?.searchParams.get("offset")).toBe("48");
		expect(url?.searchParams.get("include")).toBe("external-listings");
	});

	it("omits empty params but still opts into external listings", async () => {
		const { fetchImpl, urls } = recordingFetch(() =>
			jsonResponse(200, { items: [], total: 0, limit: 50, offset: 0 }),
		);
		await fetchCatalogSearch(
			{ q: "   ", category: undefined },
			{ origin: ORIGIN, fetchImpl },
		);
		expect(urls[0]?.searchParams.get("q")).toBeNull();
		expect(urls[0]?.searchParams.get("include")).toBe("external-listings");
	});

	it("maps 404 to content_not_found", async () => {
		const { fetchImpl } = recordingFetch(() =>
			jsonResponse(404, {
				error: { code: "content_not_found", message: "nope" },
			}),
		);
		const err = await fetchCatalogEntry("missing", {
			origin: ORIGIN,
			fetchImpl,
		}).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(CatalogRequestError);
		expect((err as CatalogRequestError).failure).toBe("content_not_found");
		expect((err as CatalogRequestError).status).toBe(404);
	});

	it("maps 400 to invalid_parameter", async () => {
		const { fetchImpl } = recordingFetch(() =>
			jsonResponse(400, {
				error: { code: "invalid_parameter", message: "bad" },
			}),
		);
		const err = await fetchCatalogSearch(
			{ limit: 500 },
			{ origin: ORIGIN, fetchImpl },
		).catch((e: unknown) => e);
		expect((err as CatalogRequestError).failure).toBe("invalid_parameter");
	});

	it("maps 429 to rate_limited and 5xx to their failure kinds", async () => {
		for (const [status, code, expected] of [
			[429, "rate_limited", "rate_limited"],
			[503, "service_unavailable", "service_unavailable"],
			[500, "internal_error", "internal_error"],
		] as const) {
			const { fetchImpl } = recordingFetch(() =>
				jsonResponse(status, { error: { code, message: "x" } }),
			);
			const err = await fetchCatalogSearch(
				{},
				{ origin: ORIGIN, fetchImpl },
			).catch((e: unknown) => e);
			expect((err as CatalogRequestError).failure).toBe(expected);
		}
	});

	it("maps transport failure to network_unavailable", async () => {
		const fetchImpl: FetchImpl = async () => {
			throw new TypeError("fetch failed");
		};
		const err = await fetchCatalogSearch(
			{},
			{ origin: ORIGIN, fetchImpl },
		).catch((e: unknown) => e);
		expect((err as CatalogRequestError).failure).toBe("network_unavailable");
	});

	it("maps a malformed success body to malformed_response", async () => {
		const { fetchImpl } = recordingFetch(() =>
			jsonResponse(200, { items: [] }),
		);
		const err = await fetchCatalogSearch(
			{},
			{ origin: ORIGIN, fetchImpl },
		).catch((e: unknown) => e);
		expect((err as CatalogRequestError).failure).toBe("malformed_response");
	});
});

describe("fetchCatalogEntry / fetchCatalogDownload", () => {
	it("fetches the entry by encoded contentId", async () => {
		const { fetchImpl, urls } = recordingFetch(() =>
			jsonResponse(200, entryFixture),
		);
		const entry = await fetchCatalogEntry("vintage-film-look", {
			origin: ORIGIN,
			fetchImpl,
		});
		expect(entry.contentId).toBe("vintage-film-look");
		expect(urls[0]?.pathname).toBe("/catalog/v1/contents/vintage-film-look");
		expect(urls[0]?.searchParams.get("include")).toBe("external-listings");
	});

	it("fetches the download descriptor", async () => {
		const descriptor = {
			url: "https://assets.example/assets/vintage-film-look/r2/vintage-film-look.zip",
			sha256:
				"3f79bb7b435b05321651daefd374cdc681dc06faa65e374e38337b88ca046dea",
			sizeBytes: 1048576,
			fileName: "vintage-film-look.zip",
			revision: 2,
		};
		const { fetchImpl, urls } = recordingFetch(() =>
			jsonResponse(200, descriptor),
		);
		const result = await fetchCatalogDownload("vintage-film-look", {
			origin: ORIGIN,
			fetchImpl,
		});
		expect(result.sha256).toBe(descriptor.sha256);
		expect(urls[0]?.pathname).toBe(
			"/catalog/v1/contents/vintage-film-look/download",
		);
	});
});

describe("parsers", () => {
	it("parseSearchResponse accepts a valid envelope", () => {
		expect(parseSearchResponse(searchFixture)?.total).toBe(1);
	});

	it("parseCatalogEntry ignores unknown fields (v1 forward compat)", () => {
		const parsed = parseCatalogEntry({
			...entryFixture,
			futureField: { nested: true },
		});
		expect(parsed?.contentId).toBe("vintage-film-look");
		expect(parsed).not.toHaveProperty("futureField");
	});

	it("parseCatalogEntry parses projected work links and drops malformed ones", () => {
		const parsed = parseCatalogEntry({
			...entryFixture,
			authorProfile: { provider: "x", url: "https://x.com/author" },
			announcements: [
				{
					provider: "x",
					url: "https://x.com/author/status/1",
				},
				{ provider: "myspace", url: "https://x.com/a" },
				{ provider: "bluesky", url: "http://bsky.app/profile/a.bsky.social" },
			],
		});
		expect(parsed?.authorProfile).toEqual({
			provider: "x",
			url: "https://x.com/author",
		});
		expect(parsed?.announcements).toEqual([
			{ provider: "x", url: "https://x.com/author/status/1" },
		]);
	});

	it("parseCatalogEntry rejects malformed entries", () => {
		expect(parseCatalogEntry(null)).toBeNull();
		expect(parseCatalogEntry({ ...entryFixture, revision: 0 })).toBeNull();
		expect(parseCatalogEntry({ ...entryFixture, type: "unknown" })).toBeNull();
		expect(
			parseCatalogEntry({
				...entryFixture,
				files: [{ name: "a.zip", size: 1, sha256: "not-hex" }],
			}),
		).toBeNull();
	});
});
