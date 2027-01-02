import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import type {
	AuthError,
	AuthSessionResponse,
	CatalogEntry,
	CatalogError,
	CatalogManifest,
	CatalogSearchResponse,
	ConsentRecord,
	CreatorPrincipal,
	DisputeCreateRequest,
	DisputeReceipt,
	DownloadDescriptor,
	ListingCreateRequest,
	ListingLookupResponse,
	ListingUpdateRequest,
	ListingVersionUpdateRequest,
	PackageCreateRequest,
	PackageListResponse,
	PackageRecord,
	PublisherError,
	ReportCreateRequest,
	ReportRecord,
	TyPlusManifest,
	WorkLinksResponse,
	WorkLinksUpdateRequest,
} from "./types";

/**
 * JSON Schema validation bound to the canonical contract schemas under
 * `docs/architecture/catalog/schemas/`. The schemas — not this module — are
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
	// services/catalog/src -> <repoRoot>/docs/architecture/catalog/schemas
	return resolve(
		fileURLToPath(
			new URL("../../../../docs/architecture/catalog/schemas", import.meta.url),
		),
	);
}

export function loadContractValidators(
	schemasDir: string = defaultSchemasDir(),
): CatalogContractValidators {
	const ajv = createAjv();

	const entrySchema = readSchema(schemasDir, "catalog-entry.schema.json");
	const searchResponseSchema = readSchema(
		schemasDir,
		"search-response.schema.json",
	);
	const errorSchema = readSchema(schemasDir, "error.schema.json");
	const downloadDescriptorSchema = readSchema(
		schemasDir,
		"download-descriptor.schema.json",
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

/* ------------------------------------------------------------------ */
/* ADR-0009 surfaces: package manifest, /auth/v1, /publisher/v1        */
/* ------------------------------------------------------------------ */

export interface ServiceContractValidators {
	manifest: (value: unknown) => boolean;
	creatorPrincipal: (value: unknown) => boolean;
	authSession: (value: unknown) => boolean;
	authError: (value: unknown) => boolean;
	packageRecord: (value: unknown) => boolean;
	packageCreateRequest: (value: unknown) => boolean;
	packageListResponse: (value: unknown) => boolean;
	reportCreateRequest: (value: unknown) => boolean;
	report: (value: unknown) => boolean;
	publisherError: (value: unknown) => boolean;
	listingCreateRequest: (value: unknown) => boolean;
	listingUpdateRequest: (value: unknown) => boolean;
	listingVersionUpdateRequest: (value: unknown) => boolean;
	listingLookupResponse: (value: unknown) => boolean;
	disputeCreateRequest: (value: unknown) => boolean;
	disputeReceipt: (value: unknown) => boolean;
	consentRecord: (value: unknown) => boolean;
	workLinksUpdateRequest: (value: unknown) => boolean;
	workLinksResponse: (value: unknown) => boolean;
}

function createAjv(): Ajv2020 {
	const ajv = new Ajv2020({ allErrors: true, strict: false });
	addFormats(ajv);
	return ajv;
}

function readSchema(schemasDir: string, fileName: string): object {
	return JSON.parse(readFileSync(resolve(schemasDir, fileName), "utf8"));
}

/**
 * Validators for the ADR-0009 contracts (package manifest, auth session,
 * publisher package/report payloads and their error envelopes). The JSON
 * Schemas under `docs/architecture/catalog/schemas/` remain the source of
 * truth; these guards keep shared types and wire fixtures aligned.
 */
export function loadServiceContractValidators(
	schemasDir: string = defaultSchemasDir(),
): ServiceContractValidators {
	const ajv = createAjv();

	const manifestSchema = readSchema(schemasDir, "tyPlusManifest.schema.json");
	const creatorPrincipalSchema = readSchema(
		schemasDir,
		"creator-principal.schema.json",
	);
	const authSessionSchema = readSchema(schemasDir, "auth-session.schema.json");
	const authErrorSchema = readSchema(schemasDir, "auth-error.schema.json");
	const packageSchema = readSchema(schemasDir, "package.schema.json");
	const packageCreateRequestSchema = readSchema(
		schemasDir,
		"packageCreateRequest.schema.json",
	);
	const packageListResponseSchema = readSchema(
		schemasDir,
		"defs/packageListResponse.schema.json",
	);
	const reportCreateRequestSchema = readSchema(
		schemasDir,
		"defs/reportCreateRequest.schema.json",
	);
	const reportSchema = readSchema(schemasDir, "defs/report.schema.json");
	const publisherErrorSchema = readSchema(
		schemasDir,
		"defs/publisher-error.schema.json",
	);
	const listingCreateRequestSchema = readSchema(
		schemasDir,
		"defs/listing/createRequest.schema.json",
	);
	const listingUpdateRequestSchema = readSchema(
		schemasDir,
		"defs/listing/updateRequest.schema.json",
	);
	const listingVersionUpdateRequestSchema = readSchema(
		schemasDir,
		"defs/listing/versionUpdateRequest.schema.json",
	);
	const listingLookupResponseSchema = readSchema(
		schemasDir,
		"defs/listing/lookupResponse.schema.json",
	);
	const disputeCreateRequestSchema = readSchema(
		schemasDir,
		"defs/disputeCreateRequest.schema.json",
	);
	const disputeReceiptSchema = readSchema(
		schemasDir,
		"defs/disputeReceipt.schema.json",
	);
	const consentRecordSchema = readSchema(
		schemasDir,
		"defs/consentRecord.schema.json",
	);
	const workLinksUpdateRequestSchema = readSchema(
		schemasDir,
		"defs/sns/workLinksUpdateRequest.schema.json",
	);
	const workLinksResponseSchema = readSchema(
		schemasDir,
		"defs/sns/workLinksResponse.schema.json",
	);

	ajv.addSchema([
		manifestSchema,
		creatorPrincipalSchema,
		authSessionSchema,
		authErrorSchema,
		packageSchema,
		packageCreateRequestSchema,
		packageListResponseSchema,
		reportCreateRequestSchema,
		reportSchema,
		publisherErrorSchema,
		listingCreateRequestSchema,
		listingUpdateRequestSchema,
		listingVersionUpdateRequestSchema,
		listingLookupResponseSchema,
		disputeCreateRequestSchema,
		disputeReceiptSchema,
		consentRecordSchema,
		workLinksUpdateRequestSchema,
		workLinksResponseSchema,
	]);

	const manifest = ajv.compile(manifestSchema);
	const creatorPrincipal = ajv.compile(creatorPrincipalSchema);
	const authSession = ajv.compile(authSessionSchema);
	const authError = ajv.compile(authErrorSchema);
	const packageRecord = ajv.compile(packageSchema);
	const packageCreateRequest = ajv.compile(packageCreateRequestSchema);
	const packageListResponse = ajv.compile(packageListResponseSchema);
	const reportCreateRequest = ajv.compile(reportCreateRequestSchema);
	const report = ajv.compile(reportSchema);
	const publisherError = ajv.compile(publisherErrorSchema);
	const listingCreateRequest = ajv.compile(listingCreateRequestSchema);
	const listingUpdateRequest = ajv.compile(listingUpdateRequestSchema);
	const listingVersionUpdateRequest = ajv.compile(
		listingVersionUpdateRequestSchema,
	);
	const listingLookupResponse = ajv.compile(listingLookupResponseSchema);
	const disputeCreateRequest = ajv.compile(disputeCreateRequestSchema);
	const disputeReceipt = ajv.compile(disputeReceiptSchema);
	const consentRecord = ajv.compile(consentRecordSchema);
	const workLinksUpdateRequest = ajv.compile(workLinksUpdateRequestSchema);
	const workLinksResponse = ajv.compile(workLinksResponseSchema);

	return {
		manifest: (value) => manifest(value) as boolean,
		creatorPrincipal: (value) => creatorPrincipal(value) as boolean,
		authSession: (value) => authSession(value) as boolean,
		authError: (value) => authError(value) as boolean,
		packageRecord: (value) => packageRecord(value) as boolean,
		packageCreateRequest: (value) => packageCreateRequest(value) as boolean,
		packageListResponse: (value) => packageListResponse(value) as boolean,
		reportCreateRequest: (value) => reportCreateRequest(value) as boolean,
		report: (value) => report(value) as boolean,
		publisherError: (value) => publisherError(value) as boolean,
		listingCreateRequest: (value) => listingCreateRequest(value) as boolean,
		listingUpdateRequest: (value) => listingUpdateRequest(value) as boolean,
		listingVersionUpdateRequest: (value) =>
			listingVersionUpdateRequest(value) as boolean,
		listingLookupResponse: (value) => listingLookupResponse(value) as boolean,
		disputeCreateRequest: (value) => disputeCreateRequest(value) as boolean,
		disputeReceipt: (value) => disputeReceipt(value) as boolean,
		consentRecord: (value) => consentRecord(value) as boolean,
		workLinksUpdateRequest: (value) => workLinksUpdateRequest(value) as boolean,
		workLinksResponse: (value) => workLinksResponse(value) as boolean,
	};
}

export function isTyPlusManifest(
	value: unknown,
	validators: ServiceContractValidators,
): value is TyPlusManifest {
	return validators.manifest(value);
}

export function isCreatorPrincipal(
	value: unknown,
	validators: ServiceContractValidators,
): value is CreatorPrincipal {
	return validators.creatorPrincipal(value);
}

export function isAuthSessionResponse(
	value: unknown,
	validators: ServiceContractValidators,
): value is AuthSessionResponse {
	return validators.authSession(value);
}

export function isAuthError(
	value: unknown,
	validators: ServiceContractValidators,
): value is AuthError {
	return validators.authError(value);
}

export function isPackageRecord(
	value: unknown,
	validators: ServiceContractValidators,
): value is PackageRecord {
	return validators.packageRecord(value);
}

export function isPackageCreateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is PackageCreateRequest {
	return validators.packageCreateRequest(value);
}

export function isPackageListResponse(
	value: unknown,
	validators: ServiceContractValidators,
): value is PackageListResponse {
	return validators.packageListResponse(value);
}

export function isReportCreateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is ReportCreateRequest {
	return validators.reportCreateRequest(value);
}

export function isReportRecord(
	value: unknown,
	validators: ServiceContractValidators,
): value is ReportRecord {
	return validators.report(value);
}

export function isPublisherError(
	value: unknown,
	validators: ServiceContractValidators,
): value is PublisherError {
	return validators.publisherError(value);
}

export function isListingCreateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is ListingCreateRequest {
	return validators.listingCreateRequest(value);
}

export function isListingUpdateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is ListingUpdateRequest {
	return validators.listingUpdateRequest(value);
}

export function isListingVersionUpdateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is ListingVersionUpdateRequest {
	return validators.listingVersionUpdateRequest(value);
}

export function isListingLookupResponse(
	value: unknown,
	validators: ServiceContractValidators,
): value is ListingLookupResponse {
	return validators.listingLookupResponse(value);
}

export function isDisputeCreateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is DisputeCreateRequest {
	return validators.disputeCreateRequest(value);
}

export function isDisputeReceipt(
	value: unknown,
	validators: ServiceContractValidators,
): value is DisputeReceipt {
	return validators.disputeReceipt(value);
}

export function isConsentRecord(
	value: unknown,
	validators: ServiceContractValidators,
): value is ConsentRecord {
	return validators.consentRecord(value);
}

export function isWorkLinksUpdateRequest(
	value: unknown,
	validators: ServiceContractValidators,
): value is WorkLinksUpdateRequest {
	return validators.workLinksUpdateRequest(value);
}

export function isWorkLinksResponse(
	value: unknown,
	validators: ServiceContractValidators,
): value is WorkLinksResponse {
	return validators.workLinksResponse(value);
}
