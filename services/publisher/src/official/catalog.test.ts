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

	it("returns detail entries and maps upstream 404 to null", async () => {
		const { fetchImpl } = fetchRouter((url) => {
			if (url.pathname === "/catalog/v1/contents/present") {
				return Response.json(entry("present"));
			}
			return new Response("not found", { status: 404 });
		});
		const repo = upstream(fetchImpl);
		await expect(repo.getEntry("present")).resolves.toMatchObject({
			contentId: "present",
		});
		await expect(repo.getEntry("absent")).resolves.toBeNull();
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
