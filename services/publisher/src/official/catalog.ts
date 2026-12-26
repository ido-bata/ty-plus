import {
	type AssetObject,
	type AssetObjectMeta,
	type CatalogEntry,
	type CatalogSearchQuery,
	type CatalogSearchResponse,
	type CatalogSearchResult,
	CatalogUnavailableError,
} from "@ty-plus/catalog";

/**
 * Remote read adapter for the official (Git-managed, ADR-0008) catalog
 * plane, spoken over its public `/catalog/v1` + `/assets/*` contract
 * (Issue #1023). The publisher Worker is the single integrated read face:
 * this adapter lets it merge official entries with the D1 community
 * projection through the catalog package's read ports (`getEntry` /
 * `searchEntries` / `head` / `get`) instead of duplicating manifest data.
 * The shape intentionally mirrors `CatalogRepository` +
 * `CatalogAssetReader` so it satisfies both ports structurally.
 *
 * Failure contract: transport errors, non-2xx statuses, malformed
 * envelopes, and — critically for publish reservation — ANY 404 that is
 * not the contract `{error:{code:"content_not_found"}}` envelope all raise
 * {@link CatalogUnavailableError}, which the read handler maps to
 * `503 service_unavailable`. An unreachable or misconfigured official
 * plane is an explicit outage — never a silent empty result set, and
 * never a confirmed "absent" that would let a community publish claim a
 * reserved `contentId`.
 */
export interface OfficialCatalogUpstream {
	/** Published entry or `null` for unknown ids (draft/revoked invisible). */
	getEntry(contentId: string): Promise<CatalogEntry | null>;
	/** Published entries matching the query, contract ordering. */
	searchEntries(query: CatalogSearchQuery): Promise<CatalogSearchResult>;
	/** Asset metadata; the upstream has no HEAD route, so `null`. */
	head(key: string): Promise<AssetObjectMeta | null>;
	/** Asset bytes or `null` on the contract 404. */
	get(key: string): Promise<AssetObject | null>;
}

export interface OfficialCatalogUpstreamOptions {
	/**
	 * Official catalog origin (e.g. `https://ty-plus-catalog.workers.dev`).
	 * When absent every read fails closed with `CatalogUnavailableError`.
	 */
	origin?: string;
	fetchImpl?: typeof fetch;
	/** Per-request timeout; defaults to 10s. */
	timeoutMs?: number;
}

/** Remote `/catalog/v1/contents` page size cap enforced by api-contract.md. */
const UPSTREAM_PAGE_SIZE = 100;
/** Safety bound on pagination loops (100 pages = 10k entries). */
const MAX_PAGES = 100;
const DEFAULT_TIMEOUT_MS = 10_000;

const ASSET_KEY_PATTERN =
	/^assets\/[A-Za-z0-9._-]+\/r[1-9][0-9]*\/[A-Za-z0-9._-]+$/;

export function createOfficialCatalogUpstream(
	options: OfficialCatalogUpstreamOptions,
): OfficialCatalogUpstream {
	const origin = options.origin?.trim().replace(/\/+$/, "");
	const fetchImpl = options.fetchImpl ?? fetch;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

	const unavailable = (detail: string): CatalogUnavailableError =>
		new CatalogUnavailableError(
			`Official catalog upstream is unavailable: ${detail}`,
		);

	const requireOrigin = (): string => {
		if (!origin) {
			throw unavailable("origin is not configured");
		}
		return origin;
	};

	const fetchResponse = async (path: string): Promise<Response | null> => {
		const base = requireOrigin();
		let response: Response;
		try {
			response = await fetchImpl(`${base}${path}`, {
				headers: { accept: "application/json" },
				signal: AbortSignal.timeout(timeoutMs),
				redirect: "manual",
			});
		} catch (error) {
			throw unavailable(
				`request to ${path} failed: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		if (response.status === 404) {
			return null;
		}
		if (!response.ok) {
			throw unavailable(`${path} answered HTTP ${response.status}`);
		}
		return response;
	};

	const fetchJson = async (path: string): Promise<unknown> => {
		const response = await fetchResponse(path);
		if (!response) {
			return null;
		}
		try {
			return await response.json();
		} catch {
			throw unavailable(`${path} returned a non-JSON body`);
		}
	};

	/**
	 * A 404 only proves "absent" when it carries the contract error
	 * envelope (`{error:{code:"content_not_found"}}`). Bare 404s — wrong
	 * route, captive portal, HTML error page, a different service on the
	 * origin — are indistinguishable from an outage and must fail closed.
	 */
	const isContractNotFound = async (response: Response): Promise<boolean> => {
		try {
			const body: unknown = await response.json();
			if (typeof body !== "object" || body === null) {
				return false;
			}
			const error = (body as { error?: unknown }).error;
			if (typeof error !== "object" || error === null) {
				return false;
			}
			return (error as { code?: unknown }).code === "content_not_found";
		} catch {
			return false;
		}
	};

	const asEntry = (value: unknown, path: string): CatalogEntry => {
		const entry = value as CatalogEntry | null;
		if (
			typeof entry !== "object" ||
			entry === null ||
			typeof entry.contentId !== "string" ||
			typeof entry.revision !== "number"
		) {
			throw unavailable(`${path} returned a malformed catalog entry`);
		}
		return entry;
	};

	const fetchEntryDetail = async (
		contentId: string,
	): Promise<CatalogEntry | null> => {
		const base = requireOrigin();
		const path = `/catalog/v1/contents/${encodeURIComponent(contentId)}`;
		let response: Response;
		try {
			response = await fetchImpl(`${base}${path}`, {
				headers: { accept: "application/json" },
				signal: AbortSignal.timeout(timeoutMs),
				redirect: "manual",
			});
		} catch (error) {
			throw unavailable(
				`request to ${path} failed: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		if (response.status === 404) {
			if (await isContractNotFound(response)) {
				return null;
			}
			throw unavailable(`${path} answered a non-contract 404`);
		}
		if (!response.ok) {
			throw unavailable(`${path} answered HTTP ${response.status}`);
		}
		let body: unknown;
		try {
			body = await response.json();
		} catch {
			throw unavailable(`${path} returned a non-JSON body`);
		}
		// A 200 body is only "absent" via the 404 envelope; JSON `null`,
		// error envelopes, and malformed entries are all abnormal.
		const entry = asEntry(body, path);
		if (entry.contentId !== contentId) {
			throw unavailable("detail response contentId mismatch");
		}
		return entry;
	};

	return {
		getEntry: fetchEntryDetail,

		async searchEntries(
			query: CatalogSearchQuery,
		): Promise<CatalogSearchResult> {
			// The upstream caps `limit` at 100, so the whole published
			// projection is accumulated page by page. The result is only
			// trustworthy when EVERY entry the upstream claims (`total`)
			// was actually received inside the page safety bound — a
			// truncated, inconsistent, or oversized projection is an outage
			// (`CatalogUnavailableError` → 503), never a partial catalog.
			const collected: CatalogEntry[] = [];
			const seen = new Set<string>();
			let total: number | null = null;
			let upstreamOffset = 0;
			for (let page = 0; page < MAX_PAGES; page += 1) {
				const params = new URLSearchParams({
					limit: String(UPSTREAM_PAGE_SIZE),
					offset: String(upstreamOffset),
				});
				if (query.q !== undefined) params.set("q", query.q);
				if (query.category !== undefined) {
					params.set("category", query.category);
				}
				if (query.tag !== undefined) params.set("tag", query.tag);
				if (query.platform !== undefined) {
					params.set("platform", query.platform);
				}
				const path = `/catalog/v1/contents?${params.toString()}`;
				const body = (await fetchJson(path)) as CatalogSearchResponse | null;
				if (
					typeof body !== "object" ||
					body === null ||
					!Array.isArray(body.items) ||
					!Number.isSafeInteger(body.total) ||
					body.total < 0 ||
					body.items.length > UPSTREAM_PAGE_SIZE
				) {
					throw unavailable(`${path} returned a malformed search response`);
				}
				if (total === null) {
					total = body.total;
				} else if (body.total !== total) {
					throw unavailable(`${path} changed total mid-scan`);
				}
				for (const item of body.items) {
					const entry = asEntry(item, path);
					if (seen.has(entry.contentId)) {
						throw unavailable(
							`${path} returned a duplicate contentId "${entry.contentId}"`,
						);
					}
					seen.add(entry.contentId);
					collected.push(entry);
				}
				upstreamOffset += body.items.length;
				if (collected.length >= total || body.items.length === 0) {
					break;
				}
			}
			if (total === null || collected.length !== total) {
				// The upstream claims more entries than the page safety
				// bound can deliver (or stopped serving early): the full
				// projection was NOT obtained, so the unified read must
				// fail closed instead of silently truncating.
				throw unavailable(
					`official catalog projection is incomplete (${collected.length}/${total ?? "?"} entries within ${MAX_PAGES * UPSTREAM_PAGE_SIZE} page cap)`,
				);
			}
			return {
				items: collected.slice(query.offset, query.offset + query.limit),
				total,
			};
		},

		async head(key: string): Promise<AssetObjectMeta | null> {
			// The official delivery face exposes no metadata-only route
			// (HEAD is not part of the v1 contract); `get` is authoritative.
			void key;
			return null;
		},

		async get(key: string): Promise<AssetObject | null> {
			if (!ASSET_KEY_PATTERN.test(key)) {
				throw unavailable(`invalid asset key: ${key}`);
			}
			const base = requireOrigin();
			let response: Response;
			try {
				response = await fetchImpl(`${base}/${key}`, {
					signal: AbortSignal.timeout(timeoutMs),
					redirect: "manual",
				});
			} catch (error) {
				throw unavailable(
					`asset request to ${key} failed: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
			if (response.status === 404) {
				return null;
			}
			if (!response.ok) {
				throw unavailable(`asset ${key} answered HTTP ${response.status}`);
			}
			const body = new Uint8Array(await response.arrayBuffer());
			const etag = response.headers.get("etag")?.replaceAll('"', "") ?? "";
			return {
				key,
				sizeBytes: body.byteLength,
				...(CATALOG_SHA256_PATTERN.test(etag) ? { sha256: etag } : {}),
				body,
			};
		},
	};
}

const CATALOG_SHA256_PATTERN = /^[0-9a-f]{64}$/;
