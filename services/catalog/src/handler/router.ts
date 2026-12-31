import { S3AssetStoreError } from "../adapters/s3";
import {
	CATALOG_CONTENT_ID_PATTERN,
	CATALOG_FILE_NAME_PATTERN,
	type CatalogEntry,
	type CatalogErrorCode,
	type CatalogManifest,
} from "../contract/types";

/**
 * Read-only access to published asset bytes, keyed by the immutable
 * revision-scoped asset path triple. The delivery face (this handler) never
 * derives paths from raw request bytes itself; callers plug in a source
 * backed by the deploy output (static assets in production, the filesystem
 * in local tests).
 */
export interface CatalogAssetSource {
	get(
		contentId: string,
		revision: number,
		fileName: string,
	): Promise<Uint8Array<ArrayBuffer> | null>;
}

/** Error carrying an HTTP status + catalog error code through the router. */
class RouteError extends Error {
	readonly status: number;
	readonly code: CatalogErrorCode;

	constructor(status: number, code: CatalogErrorCode, message: string) {
		super(message);
		this.name = "RouteError";
		this.status = status;
		this.code = code;
	}
}

/**
 * A catalog backend read failed (unreachable upstream, malformed
 * projection). Mapped to `503 service_unavailable` so a missing source is
 * an explicit contract failure — never a silent empty result set
 * (api-contract.md / Issue #1023).
 */
export class CatalogUnavailableError extends Error {
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = "CatalogUnavailableError";
	}
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

const MIME_BY_EXTENSION: Record<string, string> = {
	".aep": "application/octet-stream",
	".csm": "application/octet-stream",
	".csv": "text/csv",
	".ffx": "application/octet-stream",
	".jsx": "text/javascript",
	".json": "application/json",
	".md": "text/markdown; charset=utf-8",
	".png": "image/png",
	".txt": "text/plain",
	".webp": "image/webp",
	".zip": "application/zip",
};

function jsonResponse(
	status: number,
	body: unknown,
	extraHeaders: Record<string, string> = {},
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			...extraHeaders,
		},
	});
}

function errorResponse(
	status: number,
	code: CatalogErrorCode,
	message: string,
): Response {
	// Errors (404 unknown/revoked, 400 invalid, 5xx) must never be cached:
	// a revoked entry returns 404 immediately, and a cached 404 would keep
	// serving "gone" after the content is republished (or vice versa).
	return jsonResponse(
		status,
		{ error: { code, message } },
		{
			"cache-control": "no-store",
		},
	);
}

/**
 * Decode one already-split path segment. Any malformed or non-conforming
 * encoding (`%zz`, overlong sequences) is a malformed request, not a
 * filesystem path.
 */
function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		throw new RouteError(400, "invalid_parameter", "Malformed URL encoding.");
	}
}

/**
 * Search query parsing per api-contract.md. Unknown parameters are ignored
 * (v1 forward compatibility); only the four defined parameters carry
 * meaning, and only `limit` has a value constraint.
 */
export interface CatalogQuery {
	q?: string;
	category?: string;
	tag?: string;
	platform?: string;
	limit: number;
	offset: number;
	/**
	 * Opt-in audience flag (Issue #1188): external canonical listings
	 * (`files: []` + `listing`) are excluded by default so legacy
	 * consumers — the Rust/CEP catalog client and any public API caller —
	 * keep seeing only hosted-archive entries. `include=external-listings`
	 * opts in; unknown include tokens are ignored per v1 forward
	 * compatibility.
	 */
	includeExternalListings: boolean;
}

/** `include` tokens that opt a read into extra entry classes. */
const INCLUDE_EXTERNAL_LISTINGS = "external-listings";

/**
 * Whether the request opts into external canonical listings via
 * `include=external-listings` (comma-separated tokens; unknown tokens
 * ignored). Shared by search and detail so both apply the same audience
 * rule without re-validating unrelated parameters.
 */
function includesExternalListings(searchParams: URLSearchParams): boolean {
	const include = searchParams.get("include");
	if (include === null) {
		return false;
	}
	return include
		.split(",")
		.map((token) => token.trim())
		.includes(INCLUDE_EXTERNAL_LISTINGS);
}

/**
 * An entry is an external canonical listing when it carries the `listing`
 * projection — the contract guarantees `files: []` for those. The
 * `files.length === 0` arm additionally hides any malformed empty-file
 * entry from default consumers, whose validators reject `files: []`
 * outright (the Rust/CEP catalog client fails the whole page on one).
 */
function isExternalListingEntry(entry: CatalogEntry): boolean {
	return entry.listing !== undefined || entry.files.length === 0;
}

export function parseCatalogQuery(searchParams: URLSearchParams): CatalogQuery {
	const limitRaw = searchParams.get("limit");
	let limit = DEFAULT_LIMIT;
	if (limitRaw !== null) {
		limit = Number(limitRaw);
		if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
			throw new RouteError(
				400,
				"invalid_parameter",
				"limit must be an integer between 1 and 100.",
			);
		}
	}

	const offsetRaw = searchParams.get("offset");
	let offset = 0;
	if (offsetRaw !== null) {
		offset = Number(offsetRaw);
		if (!Number.isInteger(offset) || offset < 0) {
			throw new RouteError(
				400,
				"invalid_parameter",
				"offset must be a non-negative integer.",
			);
		}
	}

	const q = searchParams.get("q") ?? undefined;
	const category = searchParams.get("category") ?? undefined;
	const tag = searchParams.get("tag") ?? undefined;
	const platform = searchParams.get("platform") ?? undefined;
	return {
		limit,
		offset,
		q,
		category,
		tag,
		platform,
		includeExternalListings: includesExternalListings(searchParams),
	};
}

function entryMatchesQuery(entry: CatalogEntry, query: CatalogQuery): boolean {
	if (query.category !== undefined && entry.category !== query.category) {
		return false;
	}
	if (query.tag !== undefined && !(entry.tags ?? []).includes(query.tag)) {
		return false;
	}
	if (
		query.platform !== undefined &&
		!entry.platforms.includes(query.platform)
	) {
		return false;
	}
	if (query.q !== undefined) {
		const needle = query.q.toLowerCase();
		const haystack = [
			entry.title,
			entry.description ?? "",
			entry.category ?? "",
			(entry.tags ?? []).join(" "),
		]
			.join(" ")
			.toLowerCase();
		if (!haystack.includes(needle)) {
			return false;
		}
	}
	return true;
}

function searchEntries(
	entries: CatalogEntry[],
	query: CatalogQuery,
): { items: CatalogEntry[]; total: number } {
	const matched = entries
		// External listings are opt-in (Issue #1188): excluded entries do
		// not count toward `total`, so non-opted consumers never learn
		// that hidden entries exist. One pass keeps the react-doctor
		// js-combine-iterations rule clean.
		.filter(
			(entry) =>
				(query.includeExternalListings || !isExternalListingEntry(entry)) &&
				entryMatchesQuery(entry, query),
		)
		.sort((a, b) => {
			// publishedAt desc (ISO 8601 sorts lexicographically), then
			// contentId asc as the fixed tie-break.
			if (a.publishedAt !== b.publishedAt) {
				return a.publishedAt < b.publishedAt ? 1 : -1;
			}
			return a.contentId < b.contentId ? -1 : a.contentId > b.contentId ? 1 : 0;
		});
	const total = matched.length;
	const items = matched.slice(query.offset, query.offset + query.limit);
	return { items, total };
}

function contentTypeForAsset(fileName: string): string {
	const dot = fileName.lastIndexOf(".");
	const extension = dot === -1 ? "" : fileName.slice(dot).toLowerCase();
	return MIME_BY_EXTENSION[extension] ?? "application/octet-stream";
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

export interface CatalogHandlerOptions {
	manifest: CatalogManifest;
	assets: CatalogAssetSource;
}

/**
 * Build a fetch-style request handler for the public catalog delivery face.
 *
 * Pure `Request` -> `Response` over an injected manifest + asset source, so
 * the same handler runs in vitest, `wrangler dev` and a bundled Worker. The
 * delivery face is strictly read-only: no secrets, no state changes, and
 * unknown / draft / revoked content is always the same `404 content_not_found`
 * so nothing about non-public state leaks.
 */
export function createCatalogHandler(
	options: CatalogHandlerOptions,
): (request: Request) => Promise<Response> {
	const { manifest, assets } = options;
	const entriesById = new Map<string, CatalogEntry>();
	for (const entry of manifest.entries) {
		entriesById.set(entry.contentId, entry);
	}

	return async (request: Request): Promise<Response> => {
		try {
			const url = new URL(request.url);
			const segments = url.pathname.split("/").filter((s) => s.length > 0);

			if (request.method !== "GET") {
				return errorResponse(
					405,
					"method_not_allowed",
					"Only GET is supported.",
				);
			}

			// GET /health — unversioned liveness probe.
			if (segments.length === 1 && segments[0] === "health") {
				return jsonResponse(200, { ok: true });
			}

			// GET /catalog/v1/contents — search.
			if (
				segments.length === 3 &&
				segments[0] === "catalog" &&
				segments[1] === "v1" &&
				segments[2] === "contents"
			) {
				const query = parseCatalogQuery(url.searchParams);
				const { items, total } = searchEntries(manifest.entries, query);
				return jsonResponse(200, {
					items,
					total,
					limit: query.limit,
					offset: query.offset,
				});
			}

			// GET /catalog/v1/contents/{contentId} — detail.
			if (
				segments.length === 4 &&
				segments[0] === "catalog" &&
				segments[1] === "v1" &&
				segments[2] === "contents"
			) {
				const entry = entriesById.get(decodeSegment(segments[3]));
				// External listings answer the same indistinguishable 404 as
				// unknown/revoked content unless the caller opts in — a
				// non-opted consumer must not learn the entry exists.
				if (
					!entry ||
					(!includesExternalListings(url.searchParams) &&
						isExternalListingEntry(entry))
				) {
					return errorResponse(
						404,
						"content_not_found",
						"Requested content is not available.",
					);
				}
				return jsonResponse(200, entry);
			}

			// GET /catalog/v1/contents/{contentId}/download — descriptor.
			if (
				segments.length === 5 &&
				segments[0] === "catalog" &&
				segments[1] === "v1" &&
				segments[2] === "contents" &&
				segments[4] === "download"
			) {
				const entry = entriesById.get(decodeSegment(segments[3]));
				if (!entry || entry.files.length === 0) {
					return errorResponse(
						404,
						"content_not_found",
						"Requested content is not available.",
					);
				}
				const primaryFile = entry.files[0];
				const descriptor = {
					url: `${url.origin}/assets/${entry.contentId}/r${entry.revision}/${primaryFile.name}`,
					sha256: primaryFile.sha256,
					sizeBytes: primaryFile.size,
					fileName: primaryFile.name,
					revision: entry.revision,
				};
				return jsonResponse(200, descriptor);
			}

			// GET /assets/{contentId}/r{revision}/{fileName} — asset bytes.
			if (segments.length === 4 && segments[0] === "assets") {
				const contentId = decodeSegment(segments[1]);
				const revisionSegment = segments[2];
				const fileName = decodeSegment(segments[3]);

				// Every path component is validated against the manifest's own
				// shapes before any lookup, so traversal attempts (`..`, encoded
				// slashes, NUL bytes) can never reach the asset source.
				if (!CATALOG_CONTENT_ID_PATTERN.test(contentId)) {
					return errorResponse(400, "invalid_parameter", "Invalid asset path.");
				}
				const revisionMatch = /^r([1-9][0-9]*)$/.exec(revisionSegment);
				if (!revisionMatch) {
					return errorResponse(
						400,
						"invalid_parameter",
						"Invalid asset revision.",
					);
				}
				const revision = Number(revisionMatch[1]);
				if (!Number.isSafeInteger(revision)) {
					return errorResponse(
						400,
						"invalid_parameter",
						"Invalid asset revision.",
					);
				}
				if (!CATALOG_FILE_NAME_PATTERN.test(fileName)) {
					return errorResponse(
						400,
						"invalid_parameter",
						"Invalid asset file name.",
					);
				}

				const entry = entriesById.get(contentId);
				const declaredFile = entry?.files.find(
					(file) => file.name === fileName,
				);
				if (!entry || !declaredFile) {
					return errorResponse(
						404,
						"content_not_found",
						"Requested content is not available.",
					);
				}
				// The public URL is revision-scoped. Only the manifest's current
				// revision is deliverable: an older or newer path segment is the
				// same "not available" contract as an unknown contentId, so a
				// revoked revision can never be fetched by URL guessing.
				if (revision !== entry.revision) {
					return errorResponse(
						404,
						"content_not_found",
						"Requested content is not available.",
					);
				}
				const bytes = await assets.get(contentId, revision, fileName);
				if (!bytes) {
					return errorResponse(
						404,
						"content_not_found",
						"Requested content is not available.",
					);
				}
				// Fail closed on a stale or corrupted deploy: never deliver bytes
				// that do not hash to the manifest's declared sha256.
				const actualSha = await sha256Hex(bytes);
				if (actualSha !== declaredFile.sha256) {
					return errorResponse(500, "internal_error", "Internal error.");
				}
				return new Response(bytes, {
					status: 200,
					headers: {
						"content-type": contentTypeForAsset(fileName),
						// Immutable caching is safe because this response is only
						// reachable at the manifest's current revision-scoped URL
						// (checked above) and the served bytes are verified against
						// the manifest's declared sha256 before responding.
						"cache-control": "public, max-age=31536000, immutable",
						etag: `"${declaredFile.sha256}"`,
					},
				});
			}

			return errorResponse(
				404,
				"content_not_found",
				"Requested content is not available.",
			);
		} catch (error) {
			if (error instanceof RouteError) {
				return errorResponse(error.status, error.code, error.message);
			}
			if (error instanceof CatalogUnavailableError) {
				return errorResponse(
					503,
					"service_unavailable",
					"Catalog backend is unavailable.",
				);
			}
			// S3-compatible storage failures (e.g. the B2 daily cap answering
			// 429/503) fail soft per cost-gate.md instead of surfacing as 500.
			if (error instanceof S3AssetStoreError) {
				return errorResponse(
					503,
					"service_unavailable",
					"Asset storage is unavailable.",
				);
			}
			return errorResponse(500, "internal_error", "Internal error.");
		}
	};
}
