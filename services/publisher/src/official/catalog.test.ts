import type { CatalogEntry, CatalogSearchResponse } from "@ty-plus/catalog";
import { describe, expect, it } from "vitest";
import { createOfficialCatalogUpstream } from "./catalog";

/**
 * Contract tests for the remote official-catalog upstream adapter
 * (Issue #1023): pagination across the upstream 100-item page cap,
 * detail 404 vs malformed responses, asset fetch/404, and the
 * fail-closed `CatalogUnavailableError` contract.
 */

const ORIGIN = "https://official.test";

/** Contract error envelope the real catalog Worker answers on 404. */
const notFoundEnvelope = (): Response =>
	Response.json(
		{
			error: {
				code: "content_not_found",
				message: "Requested content is not available.",
			},
		},
		{ status: 404 },
	);

function entry(contentId: string): CatalogEntry {
	return {
		contentId,
		revision: 1,
		type: "preset",
		title: `Entry ${contentId}`,
		platforms: ["after-effects"],
		author: { name: "ty-plus" },
		license: { id: "MIT" },
		files: [
			{
				name: `${contentId}.zip`,
				size: 3,
				sha256: "0".repeat(64),
			},
		],
		publishedAt: "2026-01-01T00:00:00.000Z",
	};
}

interface RecordedCall {
	url: string;
}

function fetchRouter(handler: (url: URL) => Response | Promise<Response>): {
	fetchImpl: typeof fetch;
	calls: RecordedCall[];
} {
	const calls: RecordedCall[] = [];
	const fetchImpl = (async (input: RequestInfo | URL) => {
		const url =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url;
		calls.push({ url });
		return handler(new URL(url));
	}) as typeof fetch;
	return { fetchImpl, calls };
}

const upstream = (
	fetchImpl: typeof fetch,
): ReturnType<typeof createOfficialCatalogUpstream> =>
	createOfficialCatalogUpstream({ origin: ORIGIN, fetchImpl });

describe("createOfficialCatalogUpstream", () => {
	it("pages through the upstream 100-item cap until the window is covered", async () => {
		const items = Array.from({ length: 150 }, (_, index) =>
			entry(`item-${String(index).padStart(3, "0")}`),
		);
		const { fetchImpl, calls } = fetchRouter((url) => {
			const offset = Number(url.searchParams.get("offset") ?? "0");
			const limit = Number(url.searchParams.get("limit") ?? "50");
			const body: CatalogSearchResponse = {
				items: items.slice(offset, offset + limit),
				total: items.length,
				limit,
				offset,
			};
			return Response.json(body);
		});
		const repo = upstream(fetchImpl);
		const result = await repo.searchEntries({ limit: 20, offset: 120 });
		expect(result.total).toBe(150);
		expect(result.items).toHaveLength(20);
		expect(result.items[0]?.contentId).toBe("item-120");
		// offset 120 needs pages at upstream offsets 0 and 100.
		expect(calls).toHaveLength(2);
		expect(calls[0]?.url).toContain("offset=0");
		expect(calls[1]?.url).toContain("offset=100");
	});

	it("returns detail entries and maps the contract-envelope 404 to null", async () => {
		const { fetchImpl } = fetchRouter((url) => {
			if (url.pathname === "/catalog/v1/contents/present") {
				return Response.json(entry("present"));
			}
			return notFoundEnvelope();
		});
		const repo = upstream(fetchImpl);
		await expect(repo.getEntry("present")).resolves.toMatchObject({
			contentId: "present",
		});
		await expect(repo.getEntry("absent")).resolves.toBeNull();
	});

	it("treats only the contract 404 envelope as absent — bare/mis-shaped 404s fail closed", async () => {
		// A bare 404 (HTML error page, wrong route on a foreign service,
		// captive portal) must NOT confirm a publish reservation.
		const bare = fetchRouter(
			() => new Response("<html>404</html>", { status: 404 }),
		);
		await expect(upstream(bare.fetchImpl).getEntry("x")).rejects.toMatchObject({
			name: "CatalogUnavailableError",
		});

		const wrongCode = fetchRouter(() =>
			Response.json(
				{ error: { code: "invalid_parameter", message: "x" } },
				{ status: 404 },
			),
		);
		await expect(
			upstream(wrongCode.fetchImpl).getEntry("x"),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });

		const jsonNull = fetchRouter(() => new Response("null", { status: 200 }));
		await expect(
			upstream(jsonNull.fetchImpl).getEntry("x"),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });

		const errorEnvelope200 = fetchRouter(() =>
			Response.json({ error: { code: "content_not_found", message: "x" } }),
		);
		await expect(
			upstream(errorEnvelope200.fetchImpl).getEntry("x"),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });
	});

	it("always obtains the full projection, then applies the query window", async () => {
		const items = Array.from({ length: 150 }, (_, index) =>
			entry(`item-${String(index).padStart(3, "0")}`),
		);
		const { fetchImpl, calls } = fetchRouter((url) => {
			const offset = Number(url.searchParams.get("offset") ?? "0");
			const limit = Number(url.searchParams.get("limit") ?? "50");
			return Response.json({
				items: items.slice(offset, offset + limit),
				total: items.length,
				limit,
				offset,
			} satisfies CatalogSearchResponse);
		});
		const repo = upstream(fetchImpl);
		// A tiny window still scans every page: the unified read face
		// merges the COMPLETE official set, so a partial scan would
		// silently shrink it.
		const result = await repo.searchEntries({ limit: 1, offset: 0 });
		expect(result.total).toBe(150);
		expect(result.items).toHaveLength(1);
		expect(calls).toHaveLength(2);
	});

	it("fails closed when upstream total exceeds the 100x100 page cap", async () => {
		// 10,001 claimed entries can never fit in MAX_PAGES(100) x
		// UPSTREAM_PAGE_SIZE(100): the projection is incomplete → 503.
		const { fetchImpl, calls } = fetchRouter((url) => {
			const offset = Number(url.searchParams.get("offset") ?? "0");
			const items = Array.from({ length: 100 }, (_, index) =>
				entry(`big-${offset + index}`),
			);
			return Response.json({
				items,
				total: 10_001,
				limit: 100,
				offset,
			} satisfies CatalogSearchResponse);
		});
		await expect(
			upstream(fetchImpl).searchEntries({ limit: 10, offset: 0 }),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });
		expect(calls).toHaveLength(100);
	});

	it("fails closed on invalid pagination shapes and mid-scan inconsistencies", async () => {
		const cases: Array<{
			name: string;
			handler: (url: URL) => Response;
		}> = [
			{
				name: "items not an array",
				handler: () => Response.json({ items: "nope", total: 1 }),
			},
			{
				name: "negative total",
				handler: () => Response.json({ items: [], total: -1 }),
			},
			{
				name: "non-integer total",
				handler: () => Response.json({ items: [], total: 1.5 }),
			},
			{
				name: "page larger than the upstream cap",
				handler: () =>
					Response.json({
						items: Array.from({ length: 101 }, (_, i) => entry(`x-${i}`)),
						total: 101,
					}),
			},
			{
				name: "total changes between pages",
				handler: (url) => {
					const offset = Number(url.searchParams.get("offset") ?? "0");
					return Response.json({
						items: Array.from({ length: 100 }, (_, i) =>
							entry(`t-${offset + i}`),
						),
						total: offset === 0 ? 150 : 151,
					});
				},
			},
			{
				name: "duplicate contentId across pages",
				handler: (url) => {
					const offset = Number(url.searchParams.get("offset") ?? "0");
					if (offset === 0) {
						return Response.json({
							items: [entry("dup-a"), entry("dup-b")],
							total: 3,
						});
					}
					return Response.json({ items: [entry("dup-a")], total: 3 });
				},
			},
			{
				name: "upstream stops serving before total",
				handler: (url) => {
					const offset = Number(url.searchParams.get("offset") ?? "0");
					return Response.json({
						items: offset === 0 ? [entry("e1"), entry("e2")] : [],
						total: 5,
					});
				},
			},
			{
				name: "malformed entry inside items",
				handler: () => Response.json({ items: [{ contentId: 42 }], total: 1 }),
			},
		];
		for (const { name, handler } of cases) {
			const { fetchImpl } = fetchRouter(handler);
			await expect(
				upstream(fetchImpl).searchEntries({ limit: 10, offset: 0 }),
				name,
			).rejects.toMatchObject({ name: "CatalogUnavailableError" });
		}
	});

	it("fails closed on transport errors, 5xx, and malformed envelopes", async () => {
		const down = fetchRouter(() => {
			throw new Error("connection refused");
		});
		await expect(
			upstream(down.fetchImpl).searchEntries({ limit: 10, offset: 0 }),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });

		const broken = fetchRouter(() => new Response("oops", { status: 503 }));
		await expect(
			upstream(broken.fetchImpl).getEntry("x"),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });

		const malformed = fetchRouter(
			() => new Response("not json", { status: 200 }),
		);
		await expect(
			upstream(malformed.fetchImpl).searchEntries({
				limit: 10,
				offset: 0,
			}),
		).rejects.toMatchObject({ name: "CatalogUnavailableError" });
	});

	it("fails closed when no origin is configured", async () => {
		const repo = createOfficialCatalogUpstream({});
		await expect(repo.getEntry("x")).rejects.toMatchObject({
			name: "CatalogUnavailableError",
		});
	});

	it("fetches asset bytes and maps 404 to null", async () => {
		const bytes = new TextEncoder().encode("payload");
		const { fetchImpl } = fetchRouter((url) => {
			if (url.pathname === "/assets/item/r1/item.zip") {
				return new Response(bytes, { status: 200 });
			}
			return new Response("not found", { status: 404 });
		});
		const repo = upstream(fetchImpl);
		const object = await repo.get("assets/item/r1/item.zip");
		expect(object?.sizeBytes).toBe(bytes.byteLength);
		expect(object?.body).toBeInstanceOf(Uint8Array);
		await expect(repo.get("assets/item/r1/missing.zip")).resolves.toBeNull();
		await expect(repo.get("../escape")).rejects.toMatchObject({
			name: "CatalogUnavailableError",
		});
	});
});
