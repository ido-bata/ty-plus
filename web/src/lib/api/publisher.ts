/**
 * `/publisher/v1` client (ADR-0009 contract 4). Every endpoint requires the
 * session cookie; ownership is enforced server-side (`creatorId` match or
 * `role=admin`).
 */
import type {
	DisputeCreateRequest,
	DisputeReceipt,
	ListingCreateRequest,
	ListingLookupRequest,
	ListingLookupResponse,
	ListingUpdateRequest,
	ListingVersionUpdateRequest,
	PackageCreateRequest,
	PackageListResponse,
	PackageRecord,
	TyPlusManifest,
	WorkLinksResponse,
	WorkLinksUpdateRequest,
} from "@ty-plus/catalog";
import { type ApiFetch, apiRequest } from "./http";

const PUBLISHER_BASE = "/publisher/v1";

/**
 * Outcome of the best-effort archive-object cleanup that follows a publish
 * or revoke commit (ADR-0009 contract, Issue #1030). `"incomplete"` means
 * the state change succeeded but some stored archive objects could not be
 * deleted; re-running the same operation retries the collection.
 */
type ArchiveCleanupStatus = "complete" | "incomplete";

/**
 * Response body of the mutation endpoints that report archive cleanup:
 * `POST …/publish`, `POST …/revoke`, `POST …/source/github` (and the admin
 * moderation revoke). It extends `PackageRecord` with `archiveCleanup`;
 * the field stays optional so the client also tolerates additive or
 * absent fields from a backend that predates the contract.
 */
export interface PackageActionResult extends PackageRecord {
	archiveCleanup?: ArchiveCleanupStatus;
}

interface GitHubSourceInput {
	/** `owner/name` of the GitHub repository publishing Releases. */
	repo: string;
	/** Optional release tag to pin the sync source to. */
	tag?: string;
}

export interface PublisherClient {
	listPackages: (query?: {
		limit?: number;
		offset?: number;
	}) => Promise<PackageListResponse>;
	getPackage: (packageId: string) => Promise<PackageRecord>;
	getArchiveManifest: (packageId: string) => Promise<TyPlusManifest>;
	createPackage: (request: PackageCreateRequest) => Promise<PackageRecord>;
	uploadArchive: (packageId: string, archive: Blob) => Promise<PackageRecord>;
	publishPackage: (packageId: string) => Promise<PackageActionResult>;
	revokePackage: (packageId: string) => Promise<PackageActionResult>;
	registerGitHubSource: (
		packageId: string,
		source: GitHubSourceInput,
	) => Promise<PackageActionResult>;
	/** Creates a draft external canonical listing (Issue #1188). */
	createListing: (request: ListingCreateRequest) => Promise<PackageRecord>;
	/** Dedupes a distribution URL before a listing is created. */
	lookupListing: (
		request: ListingLookupRequest,
	) => Promise<ListingLookupResponse>;
	/**
	 * Replaces a listing package's metadata + listing payload (Issue
	 * #1208). Corrections keep the work version; `expectedRevision`
	 * carries the catalog revision the edit was based on.
	 */
	updateListing: (
		packageId: string,
		request: ListingUpdateRequest,
	) => Promise<PackageRecord>;
	/**
	 * Explicit work-version operation for a listing (Issue #1208):
	 * SemVer increase, correction with reason, or `null` for unknown.
	 */
	updateListingVersion: (
		packageId: string,
		request: ListingVersionUpdateRequest,
	) => Promise<PackageRecord>;
	/** Reads the package's stored author SNS links (Issue #1190). */
	getWorkLinks: (packageId: string) => Promise<WorkLinksResponse>;
	/** Full replacement of the package's author SNS link set. */
	putWorkLinks: (
		packageId: string,
		request: WorkLinksUpdateRequest,
	) => Promise<WorkLinksResponse>;
	/** Public dispute intake — returns only the minimal receipt. */
	createDispute: (request: DisputeCreateRequest) => Promise<DisputeReceipt>;
}

export function createPublisherClient(fetchImpl?: ApiFetch): PublisherClient {
	const call = <T>(
		path: string,
		options?: Parameters<typeof apiRequest<T>>[1],
	) => apiRequest<T>(path, { ...options, fetchImpl });

	return {
		listPackages(query = {}) {
			const params = new URLSearchParams();
			if (query.limit !== undefined) params.set("limit", String(query.limit));
			if (query.offset !== undefined)
				params.set("offset", String(query.offset));
			const suffix = params.size > 0 ? `?${params.toString()}` : "";
			return call<PackageListResponse>(`${PUBLISHER_BASE}/packages${suffix}`);
		},
		getPackage(packageId) {
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}`,
			);
		},
		getArchiveManifest(packageId) {
			return call<TyPlusManifest>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/archive-manifest`,
			);
		},
		createPackage(request) {
			return call<PackageRecord>(`${PUBLISHER_BASE}/packages`, {
				method: "POST",
				body: request,
			});
		},
		uploadArchive(packageId, archive) {
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/archive`,
				{ method: "PUT", rawBody: archive, contentType: "application/zip" },
			);
		},
		publishPackage(packageId) {
			return call<PackageActionResult>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/publish`,
				{ method: "POST" },
			);
		},
		revokePackage(packageId) {
			return call<PackageActionResult>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/revoke`,
				{ method: "POST" },
			);
		},
		registerGitHubSource(packageId, source) {
			return call<PackageActionResult>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/source/github`,
				{ method: "POST", body: source },
			);
		},
		createListing(request) {
			return call<PackageRecord>(`${PUBLISHER_BASE}/listings`, {
				method: "POST",
				body: request,
			});
		},
		lookupListing(request) {
			return call<ListingLookupResponse>(`${PUBLISHER_BASE}/listings/lookup`, {
				method: "POST",
				body: request,
			});
		},
		updateListing(packageId, request) {
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/listing`,
				{ method: "PUT", body: request },
			);
		},
		updateListingVersion(packageId, request) {
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/version`,
				{ method: "PUT", body: request },
			);
		},
		getWorkLinks(packageId) {
			return call<WorkLinksResponse>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/links`,
			);
		},
		putWorkLinks(packageId, request) {
			return call<WorkLinksResponse>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/links`,
				{ method: "PUT", body: request },
			);
		},
		createDispute(request) {
			return call<DisputeReceipt>(`${PUBLISHER_BASE}/disputes`, {
				method: "POST",
				body: request,
			});
		},
	};
}

export const publisherClient = createPublisherClient();
