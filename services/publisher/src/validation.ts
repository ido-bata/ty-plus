import {
	CATALOG_CONTENT_ID_PATTERN,
	type DisputeCreateRequest,
	type DisputeKind,
	type DisputeStatus,
	type ExternalListing,
	type ListingCreateRequest,
	type ListingLicense,
	type ListingLookupRequest,
	type ListingTarget,
	type ListingUpdateRequest,
	type ListingVersionUpdateRequest,
	type NormalizedWorkLink,
	PACKAGE_SEMVER_PATTERN,
	type PackageCreateRequest,
	type PackageHoldRequest,
	type ReportCreateRequest,
	type ReportReason,
	validateWorkLinkSet,
} from "@ty-plus/catalog";

/**
 * Request-body validators for `/publisher/v1/*`, mirroring
 * `docs/architecture/catalog/schemas/packageCreateRequest.schema.json`,
 * `reportCreateRequest.schema.json` and the GitHub source body. Hand-
 * rolled like the manifest validator: the JSON Schemas are the contract,
 * and `additionalProperties: false` is enforced via allowed-key sets.
 */

export type ValidationResult<T> =
	| { ok: true; value: T }
	| { ok: false; message: string };

const CONTENT_TYPES = new Set(["preset", "script", "plugin", "footage"]);
const REPORT_REASONS = new Set<ReportReason>([
	"spam",
	"illegal",
	"malware",
	"impersonation",
	"other",
]);
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const LISTING_RELATIONS = new Set(["author", "third-party"]);
const DISPUTE_KINDS = new Set<DisputeKind>([
	"correction",
	"owner-management",
	"unauthorized-redistribution",
]);
const DISPUTE_STATUSES = new Set<DisputeStatus>([
	"received",
	"in_review",
	"resolved",
	"dismissed",
]);

const CREATE_KEYS = new Set([
	"contentId",
	"version",
	"type",
	"title",
	"description",
	"category",
	"tags",
	"platforms",
	"compatibility",
	"license",
]);
const REPORT_KEYS = new Set(["contentId", "reason", "detail"]);
const SOURCE_KEYS = new Set(["repo", "tag"]);
const LICENSE_KEYS = new Set(["id", "name", "url"]);
const COMPATIBILITY_KEYS = new Set(["minAppVersion", "maxAppVersion"]);
const LISTING_CREATE_KEYS = new Set([
	...[...CREATE_KEYS].filter((k) => k !== "license"),
	"listing",
]);
const LISTING_UPDATE_KEYS = new Set([
	...LISTING_CREATE_KEYS,
	"expectedRevision",
]);
const LISTING_VERSION_KEYS = new Set([
	"version",
	"expectedRevision",
	"correction",
]);
const VERSION_CORRECTION_KEYS = new Set(["reason"]);
const LISTING_KEYS = new Set([
	"canonicalUrl",
	"relation",
	"presenterName",
	"presenterUrl",
	"originalAuthor",
	"authorUrl",
	"purpose",
	"supportedVersions",
	"targets",
	"license",
	"tags",
]);
const LISTING_TARGET_KEYS = new Set([
	"label",
	"url",
	"environment",
	"installNotes",
]);
const LISTING_LICENSE_KEYS = new Set([
	"id",
	"name",
	"url",
	"appliesToSource",
	"appliesToBinary",
]);
const LOOKUP_KEYS = new Set(["url"]);
const DISPUTE_KEYS = new Set([
	"kind",
	"contentId",
	"targetVersion",
	"targetUrl",
	"claimantName",
	"replyTo",
	"evidence",
	"detail",
]);
const HOLD_KEYS = new Set(["reason"]);
const DISPUTE_STATUS_KEYS = new Set(["status"]);
const WORK_LINKS_KEYS = new Set(["links"]);

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(
	obj: Record<string, unknown>,
	allowed: Set<string>,
): string | null {
	for (const key of Object.keys(obj)) {
		if (!allowed.has(key)) {
			return `unexpected field "${key}"`;
		}
	}
	return null;
}

function reqString(
	obj: Record<string, unknown>,
	key: string,
	max: number,
): string | null {
	const value = obj[key];
	if (typeof value !== "string" || value.length === 0 || value.length > max) {
		return null;
	}
	return value;
}

function optString(
	obj: Record<string, unknown>,
	key: string,
	max: number,
): string | undefined | null {
	const value = obj[key];
	if (value === undefined) {
		return undefined;
	}
	if (typeof value !== "string" || value.length === 0 || value.length > max) {
		return null;
	}
	return value;
}

function stringArray(
	value: unknown,
	itemMax: number,
	maxItems: number,
): string[] | null {
	if (!Array.isArray(value) || value.length > maxItems) {
		return null;
	}
	const items: string[] = [];
	for (const item of value) {
		if (
			typeof item !== "string" ||
			item.length === 0 ||
			item.length > itemMax
		) {
			return null;
		}
		items.push(item);
	}
	return new Set(items).size === items.length ? items : null;
}

/**
 * Public-facing link fields (author/presenter/license URLs) are rendered
 * as anchors on the catalog site, so only HTTPS is acceptable — any other
 * scheme (`javascript:`, `http:`, `data:`) would be stored and later
 * clicked through on the public origin.
 */
function isHttpsUrl(raw: string): boolean {
	try {
		return new URL(raw).protocol === "https:";
	} catch {
		return false;
	}
}

function validateLicense(
	value: unknown,
): PackageCreateRequest["license"] | null {
	if (!isObject(value)) {
		return null;
	}
	if (onlyKeys(value, LICENSE_KEYS) !== null) {
		return null;
	}
	const id = reqString(value, "id", 100);
	if (id === null) {
		return null;
	}
	const name = optString(value, "name", 200);
	const url = optString(value, "url", 2048);
	if (name === null || url === null) {
		return null;
	}
	if (url !== undefined && !isHttpsUrl(url)) {
		return null;
	}
	return {
		id,
		...(name !== undefined ? { name } : {}),
		...(url !== undefined ? { url } : {}),
	};
}

function validateCompatibility(
	value: unknown,
): PackageCreateRequest["compatibility"] | undefined | null {
	if (value === undefined) {
		return undefined;
	}
	if (!isObject(value) || onlyKeys(value, COMPATIBILITY_KEYS) !== null) {
		return null;
	}
	const minAppVersion = optString(value, "minAppVersion", 100);
	const maxAppVersion = optString(value, "maxAppVersion", 100);
	if (minAppVersion === null || maxAppVersion === null) {
		return null;
	}
	return {
		...(minAppVersion !== undefined ? { minAppVersion } : {}),
		...(maxAppVersion !== undefined ? { maxAppVersion } : {}),
	};
}

export function validatePackageCreateRequest(
	body: unknown,
): ValidationResult<PackageCreateRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, CREATE_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const contentId = reqString(body, "contentId", 64);
	if (contentId === null || !CATALOG_CONTENT_ID_PATTERN.test(contentId)) {
		return { ok: false, message: "Invalid contentId." };
	}
	const version = reqString(body, "version", 200);
	if (version === null || !PACKAGE_SEMVER_PATTERN.test(version)) {
		return { ok: false, message: "Invalid version (SemVer 2.0 required)." };
	}
	const type = reqString(body, "type", 20);
	if (type === null || !CONTENT_TYPES.has(type)) {
		return { ok: false, message: "Invalid type." };
	}
	const title = reqString(body, "title", 200);
	const description = reqString(body, "description", 2000);
	if (title === null || description === null) {
		return { ok: false, message: "title/description are required." };
	}
	const category = optString(body, "category", 100);
	if (category === null) {
		return { ok: false, message: "Invalid category." };
	}
	let tags: string[] | undefined;
	if (body.tags !== undefined) {
		const parsed = stringArray(body.tags, 50, 20);
		if (parsed === null) {
			return { ok: false, message: "Invalid tags." };
		}
		tags = parsed;
	}
	const platforms = stringArray(body.platforms, 100, 20);
	if (
		platforms === null ||
		platforms.length === 0 ||
		!Array.isArray(body.platforms)
	) {
		return {
			ok: false,
			message: "platforms must be a non-empty string array.",
		};
	}
	const compatibility = validateCompatibility(body.compatibility);
	if (compatibility === null) {
		return { ok: false, message: "Invalid compatibility." };
	}
	const license = validateLicense(body.license);
	if (license === null) {
		return { ok: false, message: "Invalid license." };
	}
	return {
		ok: true,
		value: {
			contentId,
			version,
			type: type as PackageCreateRequest["type"],
			title,
			description,
			...(category !== undefined ? { category } : {}),
			...(tags !== undefined ? { tags } : {}),
			platforms,
			...(compatibility !== undefined ? { compatibility } : {}),
			license,
		},
	};
}

export function validateReportCreateRequest(
	body: unknown,
): ValidationResult<ReportCreateRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, REPORT_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const contentId = reqString(body, "contentId", 64);
	if (contentId === null || !CATALOG_CONTENT_ID_PATTERN.test(contentId)) {
		return { ok: false, message: "Invalid contentId." };
	}
	const reason = body.reason;
	if (
		typeof reason !== "string" ||
		!REPORT_REASONS.has(reason as ReportReason)
	) {
		return { ok: false, message: "Invalid reason." };
	}
	const detail = optString(body, "detail", 2000);
	if (detail === null) {
		return { ok: false, message: "Invalid detail." };
	}
	return {
		ok: true,
		value: {
			contentId,
			reason: reason as ReportReason,
			...(detail !== undefined ? { detail } : {}),
		},
	};
}

export interface GitHubSourceRequest {
	repo: string;
	tag?: string;
}

export function validateGitHubSourceRequest(
	body: unknown,
): ValidationResult<GitHubSourceRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, SOURCE_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const repo = reqString(body, "repo", 200);
	if (repo === null || !REPO_PATTERN.test(repo)) {
		return { ok: false, message: "Invalid repo (expected owner/name)." };
	}
	const tag = optString(body, "tag", 200);
	if (tag === null) {
		return { ok: false, message: "Invalid tag." };
	}
	return {
		ok: true,
		value: { repo, ...(tag !== undefined ? { tag } : {}) },
	};
}

/* ------------------------------------------------------------------ */
/* External canonical listings, disputes, moderation (Issue #1188)     */
/* ------------------------------------------------------------------ */

/**
 * Normalize a distribution URL to its dedupe key: HTTPS only, no
 * fragment, no trailing slash, lowercased host (URL parsing already
 * lowercases the host). Returns null for non-HTTPS or unparseable input.
 */
export function normalizeCanonicalUrl(raw: string): string | null {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		return null;
	}
	if (url.protocol !== "https:") {
		return null;
	}
	url.hash = "";
	// `new URL` always emits a path ("/" for bare origins) and keeps
	// caller-supplied trailing slashes; strip the slash run that ends
	// the path (before any query or at end of string) so
	// `https://example.com`, `https://example.com/` and
	// `https://example.com/tool/` dedupe consistently. Interior slash
	// runs stay untouched — they are part of the path.
	const href = url.href.replace(/\/+($|[?#])/, "$1");
	return href.length <= 2048 ? href : null;
}

function validateListingTarget(value: unknown): ListingTarget | null {
	if (!isObject(value) || onlyKeys(value, LISTING_TARGET_KEYS) !== null) {
		return null;
	}
	const url = reqString(value, "url", 2048);
	if (url === null || normalizeCanonicalUrl(url) === null) {
		return null;
	}
	const label = optString(value, "label", 200);
	const envNote = optString(value, "environment", 200);
	const installNotes = optString(value, "installNotes", 2000);
	if (label === null || envNote === null || installNotes === null) {
		return null;
	}
	return {
		url,
		...(label !== undefined ? { label } : {}),
		// ast-grep-ignore: typescript-registered-long-form-token -- wire field name (external contract)
		...(envNote !== undefined ? { environment: envNote } : {}),
		...(installNotes !== undefined ? { installNotes } : {}),
	};
}

function validateListingLicense(value: unknown): ListingLicense | null {
	if (!isObject(value) || onlyKeys(value, LISTING_LICENSE_KEYS) !== null) {
		return null;
	}
	const id = reqString(value, "id", 100);
	if (id === null) {
		return null;
	}
	const name = optString(value, "name", 200);
	const url = optString(value, "url", 2048);
	if (name === null || url === null) {
		return null;
	}
	if (url !== undefined && !isHttpsUrl(url)) {
		return null;
	}
	const appliesToSource = value.appliesToSource;
	const appliesToBinary = value.appliesToBinary;
	if (
		(appliesToSource !== undefined && typeof appliesToSource !== "boolean") ||
		(appliesToBinary !== undefined && typeof appliesToBinary !== "boolean")
	) {
		return null;
	}
	return {
		id,
		...(name !== undefined ? { name } : {}),
		...(url !== undefined ? { url } : {}),
		...(appliesToSource !== undefined
			? { appliesToSource: appliesToSource as boolean }
			: {}),
		...(appliesToBinary !== undefined
			? { appliesToBinary: appliesToBinary as boolean }
			: {}),
	};
}

function validateExternalListing(value: unknown): ExternalListing | null {
	if (!isObject(value) || onlyKeys(value, LISTING_KEYS) !== null) {
		return null;
	}
	const canonicalUrl = reqString(value, "canonicalUrl", 2048);
	const normalized =
		canonicalUrl === null ? null : normalizeCanonicalUrl(canonicalUrl);
	if (normalized === null) {
		return null;
	}
	const relation = value.relation;
	if (typeof relation !== "string" || !LISTING_RELATIONS.has(relation)) {
		return null;
	}
	const presenterName = optString(value, "presenterName", 200);
	const presenterUrl = optString(value, "presenterUrl", 2048);
	const originalAuthor = reqString(value, "originalAuthor", 200);
	const authorUrl = optString(value, "authorUrl", 2048);
	const purpose = reqString(value, "purpose", 2000);
	const supportedVersions = optString(value, "supportedVersions", 2000);
	if (
		presenterName === null ||
		presenterUrl === null ||
		originalAuthor === null ||
		authorUrl === null ||
		purpose === null ||
		supportedVersions === null
	) {
		return null;
	}
	for (const key of ["presenterUrl", "authorUrl"] as const) {
		const url = value[key];
		if (url !== undefined && !isHttpsUrl(url as string)) {
			return null;
		}
	}
	if (
		!Array.isArray(value.targets) ||
		value.targets.length === 0 ||
		value.targets.length > 10
	) {
		return null;
	}
	const targets: ListingTarget[] = [];
	for (const raw of value.targets) {
		const target = validateListingTarget(raw);
		if (target === null) {
			return null;
		}
		targets.push(target);
	}
	const license = validateListingLicense(value.license);
	if (license === null) {
		return null;
	}
	let tags: string[] | undefined;
	if (value.tags !== undefined) {
		const parsed = stringArray(value.tags, 100, 50);
		if (parsed === null) {
			return null;
		}
		tags = parsed;
	}
	return {
		canonicalUrl: normalized,
		relation: relation as ExternalListing["relation"],
		...(presenterName !== undefined ? { presenterName } : {}),
		...(presenterUrl !== undefined ? { presenterUrl } : {}),
		originalAuthor,
		...(authorUrl !== undefined ? { authorUrl } : {}),
		purpose,
		...(supportedVersions !== undefined ? { supportedVersions } : {}),
		targets,
		license,
		...(tags !== undefined ? { tags } : {}),
	};
}

function optRevision(obj: Record<string, unknown>): number | undefined | null {
	const value = obj.expectedRevision;
	if (value === undefined) {
		return undefined;
	}
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
		return null;
	}
	return value;
}

/**
 * Shared package-field validation for listing create/update bodies
 * (Issue #1208). `version` is optional: an absent version records the
 * upstream work version as unknown — listings never fabricate one.
 */
function validateListingPackageFields(
	body: Record<string, unknown>,
): ValidationResult<
	Omit<ListingCreateRequest, "version"> & {
		version?: string;
	}
> {
	const contentId = reqString(body, "contentId", 64);
	if (contentId === null || !CATALOG_CONTENT_ID_PATTERN.test(contentId)) {
		return { ok: false, message: "Invalid contentId." };
	}
	let version: string | undefined;
	if (body.version !== undefined) {
		const parsed = reqString(body, "version", 200);
		if (parsed === null || !PACKAGE_SEMVER_PATTERN.test(parsed)) {
			return { ok: false, message: "Invalid version (SemVer 2.0 required)." };
		}
		version = parsed;
	}
	const type = reqString(body, "type", 20);
	if (type === null || !CONTENT_TYPES.has(type)) {
		return { ok: false, message: "Invalid type." };
	}
	const title = reqString(body, "title", 200);
	const description = reqString(body, "description", 2000);
	if (title === null || description === null) {
		return { ok: false, message: "title/description are required." };
	}
	const category = optString(body, "category", 100);
	if (category === null) {
		return { ok: false, message: "Invalid category." };
	}
	let tags: string[] | undefined;
	if (body.tags !== undefined) {
		const parsed = stringArray(body.tags, 50, 20);
		if (parsed === null) {
			return { ok: false, message: "Invalid tags." };
		}
		tags = parsed;
	}
	const platforms = stringArray(body.platforms, 100, 20);
	if (
		platforms === null ||
		platforms.length === 0 ||
		!Array.isArray(body.platforms)
	) {
		return {
			ok: false,
			message: "platforms must be a non-empty string array.",
		};
	}
	const compatibility = validateCompatibility(body.compatibility);
	if (compatibility === null) {
		return { ok: false, message: "Invalid compatibility." };
	}
	const listing = validateExternalListing(body.listing);
	if (listing === null) {
		return { ok: false, message: "Invalid listing." };
	}
	return {
		ok: true,
		value: {
			contentId,
			...(version !== undefined ? { version } : {}),
			type: type as ListingCreateRequest["type"],
			title,
			description,
			...(category !== undefined ? { category } : {}),
			...(tags !== undefined ? { tags } : {}),
			platforms,
			...(compatibility !== undefined ? { compatibility } : {}),
			listing,
		},
	};
}

/**
 * Body of POST /publisher/v1/listings. Mirrors
 * `defs/listing/createRequest.schema.json`; `expectedRevision` is rejected
 * here because a draft has no published revision yet.
 */
export function validateListingCreateRequest(
	body: unknown,
): ValidationResult<ListingCreateRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, LISTING_CREATE_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	return validateListingPackageFields(body);
}

/**
 * Body of PUT /publisher/v1/packages/{id}/listing (Issue #1208). Same
 * shape as create plus the optional `expectedRevision` concurrency
 * token.
 */
export function validateListingUpdateRequest(
	body: unknown,
): ValidationResult<ListingUpdateRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, LISTING_UPDATE_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const fields = validateListingPackageFields(body);
	if (!fields.ok) {
		return fields;
	}
	const expectedRevision = optRevision(body);
	if (expectedRevision === null) {
		return { ok: false, message: "Invalid expectedRevision." };
	}
	return {
		ok: true,
		value: {
			...fields.value,
			...(expectedRevision !== undefined ? { expectedRevision } : {}),
		},
	};
}

/**
 * Body of PUT /publisher/v1/packages/{id}/version (Issue #1208): the
 * explicit work-version operation. `version` is a SemVer or `null`
 * (record the version as unknown); a non-monotonic change requires
 * `correction.reason`.
 */
export function validateListingVersionRequest(
	body: unknown,
): ValidationResult<ListingVersionUpdateRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, LISTING_VERSION_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	if (!("version" in body)) {
		return { ok: false, message: "version is required (SemVer or null)." };
	}
	let version: string | null;
	if (body.version === null) {
		version = null;
	} else {
		const parsed = reqString(body, "version", 200);
		if (parsed === null || !PACKAGE_SEMVER_PATTERN.test(parsed)) {
			return { ok: false, message: "Invalid version (SemVer 2.0 required)." };
		}
		version = parsed;
	}
	const expectedRevision = optRevision(body);
	if (expectedRevision === null) {
		return { ok: false, message: "Invalid expectedRevision." };
	}
	let correction: { reason: string } | undefined;
	if (body.correction !== undefined) {
		if (
			!isObject(body.correction) ||
			onlyKeys(body.correction, VERSION_CORRECTION_KEYS) !== null
		) {
			return { ok: false, message: "Invalid correction." };
		}
		const reason = reqString(body.correction, "reason", 500);
		if (reason === null) {
			return { ok: false, message: "correction.reason is required." };
		}
		correction = { reason };
	}
	return {
		ok: true,
		value: {
			version,
			...(expectedRevision !== undefined ? { expectedRevision } : {}),
			...(correction !== undefined ? { correction } : {}),
		},
	};
}

export function validateListingLookupRequest(
	body: unknown,
): ValidationResult<ListingLookupRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, LOOKUP_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const url = reqString(body, "url", 2048);
	if (url === null || normalizeCanonicalUrl(url) === null) {
		return { ok: false, message: "url must be a valid HTTPS URL." };
	}
	return { ok: true, value: { url } };
}

export function validateDisputeCreateRequest(
	body: unknown,
): ValidationResult<DisputeCreateRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, DISPUTE_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const kind = body.kind;
	if (typeof kind !== "string" || !DISPUTE_KINDS.has(kind as DisputeKind)) {
		return { ok: false, message: "Invalid kind." };
	}
	const contentId = optString(body, "contentId", 64);
	if (contentId === null) {
		return { ok: false, message: "Invalid contentId." };
	}
	const targetVersion = optString(body, "targetVersion", 200);
	const targetUrl = optString(body, "targetUrl", 2048);
	const claimantName = optString(body, "claimantName", 200);
	const replyTo = reqString(body, "replyTo", 500);
	const evidence = optString(body, "evidence", 2000);
	const detail = optString(body, "detail", 5000);
	if (
		targetVersion === null ||
		targetUrl === null ||
		claimantName === null ||
		replyTo === null ||
		evidence === null ||
		detail === null
	) {
		return { ok: false, message: "Invalid dispute fields." };
	}
	return {
		ok: true,
		value: {
			kind: kind as DisputeKind,
			...(contentId !== undefined ? { contentId } : {}),
			...(targetVersion !== undefined ? { targetVersion } : {}),
			...(targetUrl !== undefined ? { targetUrl } : {}),
			...(claimantName !== undefined ? { claimantName } : {}),
			replyTo,
			...(evidence !== undefined ? { evidence } : {}),
			...(detail !== undefined ? { detail } : {}),
		},
	};
}

export function validatePackageHoldRequest(
	body: unknown,
): ValidationResult<PackageHoldRequest> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, HOLD_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const reason = reqString(body, "reason", 500);
	if (reason === null) {
		return { ok: false, message: "reason is required." };
	}
	return { ok: true, value: { reason } };
}

/**
 * Body of PUT /publisher/v1/packages/{id}/links and
 * PUT /publisher/v1/contents/{contentId}/links (Issue #1190). The link
 * set itself is validated by the shared contract module — allowlisted
 * hosts/paths, provider inference, and the announcement↔profile account
 * consistency rule all live in `validateWorkLinkSet`.
 */
export function validateWorkLinksUpdateRequest(
	body: unknown,
): ValidationResult<{ links: NormalizedWorkLink[] }> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, WORK_LINKS_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const result = validateWorkLinkSet(body.links);
	if (!result.ok) {
		return { ok: false, message: result.message };
	}
	return { ok: true, value: { links: result.value } };
}

export function validateDisputeStatusRequest(
	body: unknown,
): ValidationResult<{ status: DisputeStatus }> {
	if (!isObject(body)) {
		return { ok: false, message: "Body must be a JSON object." };
	}
	const badKey = onlyKeys(body, DISPUTE_STATUS_KEYS);
	if (badKey !== null) {
		return { ok: false, message: badKey };
	}
	const status = body.status;
	if (
		typeof status !== "string" ||
		!DISPUTE_STATUSES.has(status as DisputeStatus)
	) {
		return { ok: false, message: "Invalid status." };
	}
	return { ok: true, value: { status: status as DisputeStatus } };
}
