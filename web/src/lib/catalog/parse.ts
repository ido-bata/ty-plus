/**
 * Runtime parsers for the catalog v1 wire contract.
 *
 * The web UI must not crash on a malformed or unexpected payload: every
 * parser returns `null` (or throws `CatalogParseError` where a single
 * outcome is clearer) instead of leaking `undefined` into render. Unknown
 * fields are ignored — v1 clients must tolerate additive changes.
 */
import type {
	CatalogDownloadDescriptor,
	CatalogEntry,
	CatalogEntryType,
	CatalogErrorCode,
	CatalogListing,
	CatalogSearchResponse,
	CatalogWorkLink,
	WorkLinkProvider,
} from "./types";

const CONTENT_ID_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const FILE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ENTRY_TYPES = new Set<CatalogEntryType>([
	"preset",
	"script",
	"plugin",
	"footage",
]);
const ERROR_CODES = new Set<CatalogErrorCode>([
	"invalid_parameter",
	"content_not_found",
	"method_not_allowed",
	"rate_limited",
	"internal_error",
	"service_unavailable",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const optString = (value: unknown): string | undefined =>
	typeof value === "string" ? value : undefined;

const HTTPS_URL_RE = /^https:\/\//;

function isParseableUrl(value: string): boolean {
	try {
		new URL(value);
		return true;
	} catch {
		return false;
	}
}

function parseAuthor(value: unknown): CatalogEntry["author"] | null {
	if (!isRecord(value)) return null;
	const name = optString(value.name);
	if (!name) return null;
	const url = optString(value.url);
	// Only HTTPS survives to the anchor `href` — the write side rejects
	// other schemes, and this is the render-side backstop for any
	// producer (official upstream included).
	return url && HTTPS_URL_RE.test(url) ? { name, url } : { name };
}

function parseLicense(value: unknown): CatalogEntry["license"] | null {
	if (!isRecord(value)) return null;
	const id = optString(value.id);
	if (!id) return null;
	const name = optString(value.name);
	const url = optString(value.url);
	return {
		id,
		...(name ? { name } : {}),
		...(url && HTTPS_URL_RE.test(url) ? { url } : {}),
	};
}

function parseCompatibility(
	value: unknown,
): NonNullable<CatalogEntry["compatibility"]> | undefined {
	if (!isRecord(value)) return undefined;
	const minAppVersion = optString(value.minAppVersion);
	const maxAppVersion = optString(value.maxAppVersion);
	if (!minAppVersion && !maxAppVersion) return undefined;
	return {
		...(minAppVersion ? { minAppVersion } : {}),
		...(maxAppVersion ? { maxAppVersion } : {}),
	};
}

function parseFiles(value: unknown): CatalogEntry["files"] | null {
	// An empty file list is valid only for external listings, which the
	// caller verifies separately — keep parsing permissive here and let
	// parseCatalogEntry enforce the pairing.
	if (!Array.isArray(value)) return null;
	const files: CatalogEntry["files"] = [];
	for (const raw of value) {
		if (!isRecord(raw)) return null;
		const name = optString(raw.name);
		const size = raw.size;
		const sha256 = optString(raw.sha256);
		if (
			!name ||
			!FILE_NAME_RE.test(name) ||
			typeof size !== "number" ||
			!Number.isInteger(size) ||
			size < 1 ||
			!sha256 ||
			!SHA256_RE.test(sha256)
		) {
			return null;
		}
		files.push({ name, size, sha256 });
	}
	return files;
}

const LISTING_RELATIONS = new Set(["author", "third-party"]);
const WORK_LINK_PROVIDERS = new Set<WorkLinkProvider>([
	"x",
	"bluesky",
	"github",
]);

/**
 * Parses one projected work link (Issue #1190). Returns `null` on any
 * malformed field — callers drop the link rather than fail the entry,
 * since links are additive decoration, not required entry data.
 */
function parseWorkLink(value: unknown): CatalogWorkLink | null {
	if (!isRecord(value)) return null;
	const provider = optString(value.provider);
	const url = optString(value.url);
	if (
		!provider ||
		!WORK_LINK_PROVIDERS.has(provider as WorkLinkProvider) ||
		!url ||
		!HTTPS_URL_RE.test(url)
	) {
		return null;
	}
	return { provider: provider as WorkLinkProvider, url };
}

function parseWorkLinkList(value: unknown): CatalogWorkLink[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const links: CatalogWorkLink[] = [];
	for (const raw of value) {
		const link = parseWorkLink(raw);
		if (link) links.push(link);
	}
	return links.length > 0 ? links : undefined;
}

function parseListingTarget(
	value: unknown,
): CatalogListing["targets"][number] | null {
	if (!isRecord(value)) return null;
	const url = optString(value.url);
	if (!url || !HTTPS_URL_RE.test(url)) return null;
	const label = optString(value.label);
	// ast-grep-ignore: typescript-registered-long-form-token -- wire field name (external contract)
	const environment = optString(value.environment);
	const installNotes = optString(value.installNotes);
	return {
		...(label ? { label } : {}),
		url,
		// ast-grep-ignore: typescript-registered-long-form-token -- wire field name (external contract)
		...(environment ? { environment } : {}),
		...(installNotes ? { installNotes } : {}),
	};
}

/**
 * Parses the public listing projection. Every required field must be a
 * string — a partially-valid listing is worse than none.
 */
function parseListing(value: unknown): CatalogListing | null {
	if (!isRecord(value)) return null;
	const relation = optString(value.relation);
	const canonicalUrl = optString(value.canonicalUrl);
	if (
		!relation ||
		!LISTING_RELATIONS.has(relation) ||
		!canonicalUrl ||
		!HTTPS_URL_RE.test(canonicalUrl) ||
		!isParseableUrl(canonicalUrl) ||
		!Array.isArray(value.targets) ||
		value.targets.length === 0
	) {
		return null;
	}
	const targets: CatalogListing["targets"] = [];
	for (const raw of value.targets) {
		const target = parseListingTarget(raw);
		if (!target) return null;
		targets.push(target);
	}
	const presenterName = optString(value.presenterName);
	const presenterUrl = optString(value.presenterUrl);
	const purpose = optString(value.purpose);
	const supportedVersions = optString(value.supportedVersions);
	let licenseScope: CatalogListing["licenseScope"];
	if (isRecord(value.licenseScope)) {
		// Both flags are optional on the wire — the backend projects only
		// the fields the lister declared. A present-but-non-boolean field
		// still rejects the whole listing.
		const appliesToSource = value.licenseScope.appliesToSource;
		const appliesToBinary = value.licenseScope.appliesToBinary;
		if (
			(appliesToSource !== undefined && typeof appliesToSource !== "boolean") ||
			(appliesToBinary !== undefined && typeof appliesToBinary !== "boolean")
		) {
			return null;
		}
		if (
			typeof appliesToSource === "boolean" ||
			typeof appliesToBinary === "boolean"
		) {
			licenseScope = {
				...(typeof appliesToSource === "boolean" ? { appliesToSource } : {}),
				...(typeof appliesToBinary === "boolean" ? { appliesToBinary } : {}),
			};
		}
	}
	return {
		relation: relation as CatalogListing["relation"],
		...(presenterName ? { presenterName } : {}),
		...(presenterUrl && HTTPS_URL_RE.test(presenterUrl)
			? { presenterUrl }
			: {}),
		canonicalUrl,
		...(purpose ? { purpose } : {}),
		...(supportedVersions ? { supportedVersions } : {}),
		targets,
		...(licenseScope ? { licenseScope } : {}),
	};
}

/**
 * Parses one catalog entry. Returns `null` when any field the UI renders
 * is missing or malformed — a partially-valid entry is worse than none.
 * External listings carry `files: []` plus a `listing` object; a listing
 * entry without a valid listing projection is rejected.
 */
export function parseCatalogEntry(value: unknown): CatalogEntry | null {
	if (!isRecord(value)) return null;
	const contentId = optString(value.contentId);
	const revision = value.revision;
	const type = optString(value.type);
	const title = optString(value.title);
	const platforms = value.platforms;
	const publishedAt = optString(value.publishedAt);
	if (
		!contentId ||
		!CONTENT_ID_RE.test(contentId) ||
		typeof revision !== "number" ||
		!Number.isInteger(revision) ||
		revision < 1 ||
		!type ||
		!ENTRY_TYPES.has(type as CatalogEntryType) ||
		!title ||
		!Array.isArray(platforms) ||
		platforms.length === 0 ||
		platforms.some((p) => typeof p !== "string" || p.length === 0) ||
		!publishedAt
	) {
		return null;
	}
	const author = parseAuthor(value.author);
	const license = parseLicense(value.license);
	const files = parseFiles(value.files);
	if (!author || !license || !files) return null;
	// Distribution shape must be coherent: either hosted files with no
	// listing, or an external listing with no files — never both/neither.
	const listing = parseListing(value.listing);
	if (value.listing !== undefined && !listing) return null;
	if (listing && files.length > 0) return null;
	if (!listing && files.length === 0) return null;

	const description = optString(value.description);
	const category = optString(value.category);
	const tags = Array.isArray(value.tags)
		? value.tags.filter((t): t is string => typeof t === "string")
		: undefined;
	const thumbnailUrl = optString(value.thumbnailUrl);
	const compatibility = parseCompatibility(value.compatibility);
	// Work links are additive decoration (Issue #1190): a malformed link
	// is dropped, never a reason to reject the whole entry.
	const authorProfile =
		value.authorProfile !== undefined
			? (parseWorkLink(value.authorProfile) ?? undefined)
			: undefined;
	const announcements = parseWorkLinkList(value.announcements);

	return {
		contentId,
		revision,
		type: type as CatalogEntryType,
		title,
		...(description ? { description } : {}),
		...(category ? { category } : {}),
		...(tags && tags.length > 0 ? { tags } : {}),
		platforms: platforms as string[],
		...(compatibility ? { compatibility } : {}),
		author,
		license,
		files,
		...(listing ? { listing } : {}),
		...(authorProfile ? { authorProfile } : {}),
		...(announcements ? { announcements } : {}),
		...(thumbnailUrl ? { thumbnailUrl } : {}),
		publishedAt,
	};
}

/** Parses the paged search envelope. `total`/`limit`/`offset` are required. */
export function parseSearchResponse(
	value: unknown,
): CatalogSearchResponse | null {
	if (!isRecord(value)) return null;
	const { items, total, limit, offset } = value;
	if (
		!Array.isArray(items) ||
		typeof total !== "number" ||
		!Number.isInteger(total) ||
		total < 0 ||
		typeof limit !== "number" ||
		!Number.isInteger(limit) ||
		limit < 1 ||
		typeof offset !== "number" ||
		!Number.isInteger(offset) ||
		offset < 0
	) {
		return null;
	}
	const parsedItems: CatalogEntry[] = [];
	for (const raw of items) {
		const entry = parseCatalogEntry(raw);
		if (!entry) return null;
		parsedItems.push(entry);
	}
	return { items: parsedItems, total, limit, offset };
}

export function parseDownloadDescriptor(
	value: unknown,
): CatalogDownloadDescriptor | null {
	if (!isRecord(value)) return null;
	const url = optString(value.url);
	const sha256 = optString(value.sha256);
	const sizeBytes = value.sizeBytes;
	const fileName = optString(value.fileName);
	const revision = value.revision;
	const expiresAt = optString(value.expiresAt);
	if (
		!url?.startsWith("https://") ||
		!sha256 ||
		!SHA256_RE.test(sha256) ||
		typeof sizeBytes !== "number" ||
		!Number.isInteger(sizeBytes) ||
		sizeBytes < 1 ||
		!fileName ||
		!FILE_NAME_RE.test(fileName) ||
		typeof revision !== "number" ||
		!Number.isInteger(revision) ||
		revision < 1
	) {
		return null;
	}
	return {
		url,
		sha256,
		sizeBytes,
		fileName,
		revision,
		...(expiresAt ? { expiresAt } : {}),
	};
}

/** Parses the error envelope; returns the code or `null` if not an error body. */
export function parseErrorCode(value: unknown): CatalogErrorCode | null {
	if (!isRecord(value) || !isRecord(value.error)) return null;
	const code = optString(value.error.code);
	return code && ERROR_CODES.has(code as CatalogErrorCode)
		? (code as CatalogErrorCode)
		: null;
}
