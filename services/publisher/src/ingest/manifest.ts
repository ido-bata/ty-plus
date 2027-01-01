import {
	CATALOG_CONTENT_ID_PATTERN,
	PACKAGE_INSTALL_ROOT_PATH_PATTERN,
	PACKAGE_SEMVER_PATTERN,
	type TyPlusManifest,
} from "@ty-plus/catalog";

/**
 * Hand-rolled validator for `ty-plus.manifest.json`, mirroring
 * `docs/architecture/catalog/schemas/tyPlusManifest.schema.json`
 * (ADR-0009 §1). The schema is the contract; this validator enforces the
 * same required fields, patterns and `additionalProperties: false` key
 * sets without pulling a JSON-Schema runtime into the Worker bundle.
 */

export class ManifestValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ManifestValidationError";
	}
}

const MANIFEST_KEYS = new Set([
	"manifestVersion",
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
	"install",
]);

const CONTENT_TYPES = new Set(["preset", "script", "plugin", "footage"]);
const LICENSE_KEYS = new Set(["id", "name", "url"]);
const COMPATIBILITY_KEYS = new Set(["minAppVersion", "maxAppVersion"]);
const INSTALL_KEYS = new Set(["rootPath"]);

function fail(message: string): never {
	throw new ManifestValidationError(message);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertOnlyKeys(
	obj: Record<string, unknown>,
	allowed: Set<string>,
	where: string,
): void {
	for (const key of Object.keys(obj)) {
		if (!allowed.has(key)) {
			fail(`${where}: unexpected field "${key}".`);
		}
	}
}

function requireString(
	obj: Record<string, unknown>,
	key: string,
	where: string,
	maxLength?: number,
): string {
	const value = obj[key];
	if (typeof value !== "string" || value.length === 0) {
		fail(`${where}: "${key}" must be a non-empty string.`);
	}
	if (maxLength !== undefined && value.length > maxLength) {
		fail(`${where}: "${key}" exceeds ${maxLength} characters.`);
	}
	return value;
}

function optionalString(
	obj: Record<string, unknown>,
	key: string,
	where: string,
	maxLength?: number,
): string | undefined {
	const value = obj[key];
	if (value === undefined) {
		return undefined;
	}
	if (typeof value !== "string" || value.length === 0) {
		fail(`${where}: "${key}" must be a non-empty string.`);
	}
	if (maxLength !== undefined && value.length > maxLength) {
		fail(`${where}: "${key}" exceeds ${maxLength} characters.`);
	}
	return value;
}

function optionalStringArray(
	obj: Record<string, unknown>,
	key: string,
	where: string,
	itemMax: number,
	maxItems: number,
): string[] | undefined {
	const value = obj[key];
	if (value === undefined) {
		return undefined;
	}
	if (!Array.isArray(value) || value.length > maxItems) {
		fail(`${where}: "${key}" must be an array of at most ${maxItems} items.`);
	}
	const items = value.map((item) => {
		if (
			typeof item !== "string" ||
			item.length === 0 ||
			item.length > itemMax
		) {
			fail(`${where}: "${key}" items must be strings of 1..${itemMax} chars.`);
		}
		return item;
	});
	if (new Set(items).size !== items.length) {
		fail(`${where}: "${key}" must not contain duplicates.`);
	}
	return items;
}

/** Parse + validate a `ty-plus.manifest.json` document. */
export function validateTyPlusManifest(json: unknown): TyPlusManifest {
	if (!isPlainObject(json)) {
		fail("Manifest must be a JSON object.");
	}
	assertOnlyKeys(json, MANIFEST_KEYS, "manifest");

	if (json.manifestVersion !== 1) {
		fail('manifest: "manifestVersion" must be 1.');
	}
	const contentId = requireString(json, "contentId", "manifest");
	if (!CATALOG_CONTENT_ID_PATTERN.test(contentId)) {
		fail('manifest: "contentId" is not a valid slug.');
	}
	const version = requireString(json, "version", "manifest");
	if (!PACKAGE_SEMVER_PATTERN.test(version)) {
		fail('manifest: "version" is not valid SemVer 2.0.');
	}
	const type = requireString(json, "type", "manifest");
	if (!CONTENT_TYPES.has(type)) {
		fail('manifest: "type" must be preset|script|plugin|footage.');
	}
	const title = requireString(json, "title", "manifest", 200);
	const description = requireString(json, "description", "manifest", 2000);

	if (!Array.isArray(json.platforms) || json.platforms.length === 0) {
		fail('manifest: "platforms" must be a non-empty array.');
	}
	const platformItems = json.platforms.map((item) => {
		if (typeof item !== "string" || item.length === 0) {
			fail('manifest: "platforms" items must be non-empty strings.');
		}
		return item;
	});
	if (new Set(platformItems).size !== platformItems.length) {
		fail('manifest: "platforms" must not contain duplicates.');
	}

	let compatibility: TyPlusManifest["compatibility"];
	if (json.compatibility !== undefined) {
		if (!isPlainObject(json.compatibility)) {
			fail('manifest: "compatibility" must be an object.');
		}
		assertOnlyKeys(json.compatibility, COMPATIBILITY_KEYS, "compatibility");
		const minAppVersion = optionalString(
			json.compatibility,
			"minAppVersion",
			"compatibility",
		);
		const maxAppVersion = optionalString(
			json.compatibility,
			"maxAppVersion",
			"compatibility",
		);
		compatibility = {
			...(minAppVersion !== undefined ? { minAppVersion } : {}),
			...(maxAppVersion !== undefined ? { maxAppVersion } : {}),
		};
	}

	if (!isPlainObject(json.license)) {
		fail('manifest: "license" must be an object.');
	}
	assertOnlyKeys(json.license, LICENSE_KEYS, "license");
	const license: TyPlusManifest["license"] = {
		id: requireString(json.license, "id", "license", 100),
	};
	const licenseName = optionalString(json.license, "name", "license", 200);
	const licenseUrl = optionalString(json.license, "url", "license");
	if (licenseName !== undefined) {
		license.name = licenseName;
	}
	if (licenseUrl !== undefined) {
		let protocol: string;
		try {
			protocol = new URL(licenseUrl).protocol;
		} catch {
			fail('license: "url" must be a valid URI.');
		}
		// Public catalog anchors only ever carry HTTPS targets —
		// reject other schemes (`javascript:`, `http:`) at ingest.
		if (protocol !== "https:") {
			fail('license: "url" must be an HTTPS URI.');
		}
		license.url = licenseUrl;
	}

	if (!isPlainObject(json.install)) {
		fail('manifest: "install" must be an object.');
	}
	assertOnlyKeys(json.install, INSTALL_KEYS, "install");
	const install: TyPlusManifest["install"] = {};
	const rootPath = optionalString(json.install, "rootPath", "install");
	if (rootPath !== undefined) {
		if (!PACKAGE_INSTALL_ROOT_PATH_PATTERN.test(rootPath)) {
			fail('install: "rootPath" must be a relative path of safe segments.');
		}
		install.rootPath = rootPath;
	}

	const manifest: TyPlusManifest = {
		manifestVersion: 1,
		contentId,
		version,
		type: type as TyPlusManifest["type"],
		title,
		description,
		platforms: platformItems,
		license,
		install,
	};
	const category = optionalString(json, "category", "manifest", 100);
	if (category !== undefined) {
		manifest.category = category;
	}
	const tags = optionalStringArray(json, "tags", "manifest", 50, 20);
	if (tags !== undefined) {
		manifest.tags = tags;
	}
	if (compatibility !== undefined) {
		manifest.compatibility = compatibility;
	}
	return manifest;
}
