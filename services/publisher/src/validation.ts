import {
	CATALOG_CONTENT_ID_PATTERN,
	PACKAGE_SEMVER_PATTERN,
	type PackageCreateRequest,
	type ReportCreateRequest,
	type ReportReason,
} from "@ty-plus/catalog";

/**
 * Request-body validators for `/publisher/v1/*`, mirroring
 * `docs/architecture/catalog/schema/package-create-request.schema.json`,
 * `report-create-request.schema.json` and the GitHub source body. Hand-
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
	if (url !== undefined) {
		try {
			// eslint-disable-next-line no-new
			new URL(url);
		} catch {
			return null;
		}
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
