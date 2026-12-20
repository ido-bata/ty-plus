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
 * Failure contract: transport errors, non-2xx statuses (other than the
 * contract 404), and malformed envelopes all raise
 * {@link CatalogUnavailableError}, which the read handler maps to
 * `503 service_unavailable`. An unreachable official plane is an explicit
 * outage — never a silent empty result set.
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

	return {
		async getEntry(contentId: string): Promise<CatalogEntry | null> {
			const body = await fetchJson(
				`/catalog/v1/contents/${encodeURIComponent(contentId)}`,
			);
			if (body === null) {
				return null;
			}
			const entry = asEntry(body, "/catalog/v1/contents/{id}");
			if (entry.contentId !== contentId) {
				throw unavailable("detail response contentId mismatch");
			}
			return entry;
		},

		async searchEntries(
			query: CatalogSearchQuery,
		): Promise<CatalogSearchResult> {
			// The upstream caps `limit` at 100, so accumulate pages until the
			// requested window is covered or the upstream total is reached.
			const collected: CatalogEntry[] = [];
			let total = 0;
			let upstreamOffset = 0;
			const needed = query.offset + query.limit;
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
					typeof body.total !== "number"
				) {
					throw unavailable(`${path} returned a malformed search response`);
				}
				total = body.total;
				for (const item of body.items) {
					collected.push(asEntry(item, path));
				}
				upstreamOffset += body.items.length;
				if (
					body.items.length === 0 ||
					collected.length >= total ||
					collected.length >= needed
				) {
					break;
				}
			}
			if (collected.length < Math.min(needed, total)) {
				// The requested window lies beyond the page safety bound —
				// fail rather than silently truncating the unified set.
				throw unavailable("search window exceeds the page safety bound");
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
