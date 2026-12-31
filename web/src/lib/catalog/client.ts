/**
 * `/catalog/v1` HTTP client for the public site.
 *
 * Runs inside server functions (`src/server/catalog.ts`) — never ship
 * catalog traffic from the browser directly, so the origin stays a
 * server-side concern and responses stay behind the same-origin web
 * origin (no CORS dependency on the catalog Worker).
 *
 * Error contract (`docs/architecture/catalog/api-contract.md`): clients
 * depend only on HTTP status and `error.code`. Transport failures are
 * reported as `network_unavailable`; 5xx/`rate_limited`/`service_unavailable`
 * all surface as distinct `CatalogFailure` kinds so the UI can keep its
 * fail-soft states separate.
 */
import {
	parseCatalogEntry,
	parseDownloadDescriptor,
	parseErrorCode,
	parseSearchResponse,
} from "./parse";
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
	CatalogFailure,
	CatalogSearchResponse,
} from "./types";

const FETCH_TIMEOUT_MS = 8_000;
const CATALOG_API_PREFIX = "/catalog/v1";
/**
 * The public site opts into external canonical listings (Issue #1188):
 * the catalog excludes `files: []` + `listing` entries unless the caller
 * passes `include=external-listings`, which keeps legacy consumers (the
 * Rust/CEP catalog client) on hosted-archive entries only. This client
 * exists solely for the web UI, so every entry read carries the opt-in —
 * baking it in here means no call site can forget it.
 */
const INCLUDE_EXTERNAL_LISTINGS = "external-listings";

export interface CatalogSearchParams {
	q?: string;
	category?: string;
	tag?: string;
	platform?: string;
	limit?: number;
	offset?: number;
}

export class CatalogRequestError extends Error {
	readonly failure: CatalogFailure;
	readonly status: number | null;

	constructor(failure: CatalogFailure, status: number | null = null) {
		super(`catalog request failed: ${failure}`); // i18n-exempt: internal diagnostic — not rendered as UI copy
		this.name = "CatalogRequestError";
		this.failure = failure;
		this.status = status;
	}
}

export interface CatalogFetchOptions {
	/** Catalog origin (scheme + host, no trailing slash needed). */
	origin: string;
	/** Injectable for tests; defaults to the global `fetch`. */
	fetchImpl?: (
		input: RequestInfo | URL,
		init?: RequestInit,
	) => Promise<Response>;
	timeoutMs?: number;
}

const failureForStatus = (
	status: number,
	code: string | null,
): CatalogFailure => {
	if (status === 400 || code === "invalid_parameter")
		return "invalid_parameter";
	if (status === 404 || code === "content_not_found")
		return "content_not_found";
	if (status === 429 || code === "rate_limited") return "rate_limited";
	if (code === "service_unavailable") return "service_unavailable";
	return "internal_error";
};

async function catalogFetch(
	path: string,
	search: URLSearchParams | null,
	opts: CatalogFetchOptions,
): Promise<unknown> {
	const fetchImpl =
		opts.fetchImpl ??
		((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
	const url = new URL(`${opts.origin}${CATALOG_API_PREFIX}${path}`);
	if (search) url.search = search.toString();

	let response: Response;
	try {
		response = await fetchImpl(url, {
			headers: { Accept: "application/json" },
			signal: AbortSignal.timeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS),
		});
	} catch {
		throw new CatalogRequestError("network_unavailable");
	}

	let body: unknown = null;
	try {
		body = await response.json();
	} catch {
		// A non-JSON body is a malformed response regardless of status.
		throw new CatalogRequestError(
			response.ok ? "malformed_response" : "internal_error",
			response.status,
		);
	}

	if (!response.ok) {
		throw new CatalogRequestError(
			failureForStatus(response.status, parseErrorCode(body)),
			response.status,
		);
	}
	return body;
}

const cleanParam = (value: string | undefined): string | undefined => {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
};

/** `GET /catalog/v1/contents` — paged search. */
export async function fetchCatalogSearch(
	params: CatalogSearchParams,
	opts: CatalogFetchOptions,
): Promise<CatalogSearchResponse> {
	const search = new URLSearchParams();
	const q = cleanParam(params.q);
	const category = cleanParam(params.category);
	const tag = cleanParam(params.tag);
	const platform = cleanParam(params.platform);
	if (q) search.set("q", q);
	if (category) search.set("category", category);
	if (tag) search.set("tag", tag);
	if (platform) search.set("platform", platform);
	if (params.limit !== undefined) search.set("limit", String(params.limit));
	if (params.offset !== undefined) search.set("offset", String(params.offset));
	search.set("include", INCLUDE_EXTERNAL_LISTINGS);

	const body = await catalogFetch("/contents", search, opts);
	const parsed = parseSearchResponse(body);
	if (!parsed) throw new CatalogRequestError("malformed_response");
	return parsed;
}

/** `GET /catalog/v1/contents/{contentId}` — single entry detail. */
export async function fetchCatalogEntry(
	contentId: string,
	opts: CatalogFetchOptions,
): Promise<CatalogEntry> {
	const search = new URLSearchParams();
	search.set("include", INCLUDE_EXTERNAL_LISTINGS);
	const body = await catalogFetch(
		`/contents/${encodeURIComponent(contentId)}`,
		search,
		opts,
	);
	const parsed = parseCatalogEntry(body);
	if (!parsed) throw new CatalogRequestError("malformed_response");
	return parsed;
}

/** `GET /catalog/v1/contents/{contentId}/download` — distribution descriptor. */
export async function fetchCatalogDownload(
	contentId: string,
	opts: CatalogFetchOptions,
): Promise<CatalogDownloadDescriptor> {
	const body = await catalogFetch(
		`/contents/${encodeURIComponent(contentId)}/download`,
		null,
		opts,
	);
	const parsed = parseDownloadDescriptor(body);
	if (!parsed) throw new CatalogRequestError("malformed_response");
	return parsed;
}

const ASSET_TEXT_MAX_BYTES = 256 * 1024;
const ASSET_TEXT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(md|txt)$/i;

export interface CatalogAssetText {
	text: string;
	/** Absolute base URL (`{origin}/assets/{id}/r{rev}/`) for resolving the
	 *  document's relative links and images. */
	assetBase: string;
}

/**
 * `GET /assets/{contentId}/r{revision}/{fileName}` — a published text
 * asset (usage notes). Restricted to markdown/plain-text names and a
 * size cap so the endpoint cannot be used to pull binaries through the
 * page. The catalog delivery face verifies sha256 before responding.
 */
export async function fetchCatalogAssetText(
	contentId: string,
	revision: number,
	fileName: string,
	opts: CatalogFetchOptions,
): Promise<CatalogAssetText> {
	if (
		!ASSET_TEXT_NAME_RE.test(fileName) ||
		!Number.isInteger(revision) ||
		revision < 1
	) {
		throw new CatalogRequestError("invalid_parameter");
	}
	const fetchImpl =
		opts.fetchImpl ??
		((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
	const origin = opts.origin.replace(/\/+$/, "");
	const assetBase = `${origin}/assets/${encodeURIComponent(contentId)}/r${revision}/`;
	const url = `${assetBase}${encodeURIComponent(fileName)}`;

	let response: Response;
	try {
		response = await fetchImpl(url, {
			signal: AbortSignal.timeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS),
		});
	} catch {
		throw new CatalogRequestError("network_unavailable");
	}
	if (response.status === 404) {
		throw new CatalogRequestError("content_not_found", 404);
	}
	if (!response.ok) {
		throw new CatalogRequestError("internal_error", response.status);
	}
	const bytes = await response.arrayBuffer();
	if (bytes.byteLength > ASSET_TEXT_MAX_BYTES) {
		throw new CatalogRequestError("malformed_response", response.status);
	}
	return { text: new TextDecoder().decode(bytes), assetBase };
}
