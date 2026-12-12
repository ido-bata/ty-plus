import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import type {
	CatalogEntry,
	CatalogError,
	CatalogManifest,
	CatalogSearchResponse,
	DownloadDescriptor,
} from "./types";

/**
 * JSON Schema validation bound to the canonical contract schemas under
 * `docs/architecture/catalog/schema/`. The schemas — not this module — are
 * the source of truth; validation here keeps implementation and contract from
 * drifting apart.
 */

export interface CatalogContractValidators {
	entry: (value: unknown) => boolean;
	searchResponse: (value: unknown) => boolean;
	error: (value: unknown) => boolean;
	downloadDescriptor: (value: unknown) => boolean;
}

export function defaultSchemasDir(): string {
	// services/catalog/src -> <repoRoot>/docs/architecture/catalog/schema
	return resolve(
		fileURLToPath(
			new URL("../../../docs/architecture/catalog/schema", import.meta.url),
		),
	);
}

export function loadContractValidators(
	schemasDir: string = defaultSchemasDir(),
): CatalogContractValidators {
	const ajv = new Ajv2020({ allErrors: true, strict: false });
	addFormats(ajv);

	const entrySchema = JSON.parse(
		readFileSync(resolve(schemasDir, "catalog-entry.schema.json"), "utf8"),
	);
	const searchResponseSchema = JSON.parse(
		readFileSync(resolve(schemasDir, "search-response.schema.json"), "utf8"),
	);
	const errorSchema = JSON.parse(
		readFileSync(resolve(schemasDir, "error.schema.json"), "utf8"),
	);
	const downloadDescriptorSchema = JSON.parse(
		readFileSync(
			resolve(schemasDir, "download-descriptor.schema.json"),
			"utf8",
		),
	);

	ajv.addSchema([
		entrySchema,
		searchResponseSchema,
		errorSchema,
		downloadDescriptorSchema,
	]);

	const entry = ajv.compile(entrySchema);
	const searchResponse = ajv.compile(searchResponseSchema);
	const error = ajv.compile(errorSchema);
	const downloadDescriptor = ajv.compile(downloadDescriptorSchema);

	return {
		entry: (value) => entry(value) as boolean,
		searchResponse: (value) => searchResponse(value) as boolean,
		error: (value) => error(value) as boolean,
		downloadDescriptor: (value) => downloadDescriptor(value) as boolean,
	};
}

export function isCatalogEntry(
	value: unknown,
	validators: CatalogContractValidators,
): value is CatalogEntry {
	return validators.entry(value);
}

export function isCatalogSearchResponse(
	value: unknown,
	validators: CatalogContractValidators,
): value is CatalogSearchResponse {
	return validators.searchResponse(value);
}

export function isCatalogError(
	value: unknown,
	validators: CatalogContractValidators,
): value is CatalogError {
	return validators.error(value);
}

export function isDownloadDescriptor(
	value: unknown,
	validators: CatalogContractValidators,
): value is DownloadDescriptor {
	return validators.downloadDescriptor(value);
}

export function isCatalogManifest(value: unknown): value is CatalogManifest {
	if (typeof value !== "object" || value === null) {
		return false;
	}
	const manifest = value as Record<string, unknown>;
	if (manifest.version !== 1 || !Array.isArray(manifest.entries)) {
		return false;
	}
	return true;
}
