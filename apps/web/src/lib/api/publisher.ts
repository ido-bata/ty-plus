/**
 * `/publisher/v1` client (ADR-0009 contract 4). Every endpoint requires the
 * session cookie; ownership is enforced server-side (`creatorId` match or
 * `role=admin`).
 */
import type {
	PackageCreateRequest,
	PackageListResponse,
	PackageRecord,
} from "@ty-plus/catalog";
import { type ApiFetch, apiRequest } from "./http";

const PUBLISHER_BASE = "/publisher/v1";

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
	createPackage: (request: PackageCreateRequest) => Promise<PackageRecord>;
	uploadArchive: (packageId: string, archive: Blob) => Promise<PackageRecord>;
	publishPackage: (packageId: string) => Promise<PackageRecord>;
	revokePackage: (packageId: string) => Promise<PackageRecord>;
	registerGitHubSource: (
		packageId: string,
		source: GitHubSourceInput,
	) => Promise<PackageRecord>;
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
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/publish`,
				{ method: "POST" },
			);
		},
		revokePackage(packageId) {
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/revoke`,
				{ method: "POST" },
			);
		},
		registerGitHubSource(packageId, source) {
			return call<PackageRecord>(
				`${PUBLISHER_BASE}/packages/${encodeURIComponent(packageId)}/source/github`,
				{ method: "POST", body: source },
			);
		},
	};
}

export const publisherClient = createPublisherClient();
