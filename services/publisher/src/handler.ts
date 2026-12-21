import {
	type AuthErrorCode,
	type CatalogAssetStore,
	CatalogUnavailableError,
	type CreatorPrincipal,
	type PackageRecord,
	type PackageStatus,
	type PublisherErrorCode,
	type ReportRecord,
	type ReportStatus,
	type TyPlusManifest,
} from "@ty-plus/catalog";
import {
	publishedAssetFileName,
	publishedAssetKey,
	type SqlCatalogRepository,
} from "@ty-plus/catalog/adapters/catalog-repository";
import type {
	PackageRow,
	SqlPackageRepository,
} from "@ty-plus/catalog/adapters/package-repository";
import { S3AssetStoreError } from "@ty-plus/catalog/adapters/s3";
import { resolveSessionPrincipal } from "./auth/handler";
import type { AuthStore } from "./auth/store";
import { createUnifiedCatalogHandler } from "./catalog-read";
import {
	hmacSha256Hex,
	randomHex,
	sha256Hex,
	timingSafeEqualHex,
} from "./crypto";
import {
	downloadReleaseAsset,
	fetchGitHubRelease,
	GitHubIngestError,
	type GitHubReleaseInfo,
	parseReleaseWebhook,
	selectZipAsset,
} from "./ingest/github";
import {
	ManifestValidationError,
	validateTyPlusManifest,
} from "./ingest/manifest";
import {
	inspectZip,
	ZIP_LIMITS,
	type ZipInspection,
	ZipValidationError,
} from "./ingest/zip";
import type { OfficialCatalogUpstream } from "./official/catalog";
import { compareSemver } from "./semver";
import {
	validateGitHubSourceRequest,
	validatePackageCreateRequest,
	validateReportCreateRequest,
} from "./validation";

/**
 * `/publisher/v1/*`, `/webhooks/github` and the dynamic `/catalog/v1` +
 * `/assets/*` read face (ADR-0009 §4–§5). The `/auth/v1` plane is owned by
 * `./auth/handler` (Issue #1003) and delegated to via `deps.authHandler`.
 *
 * Pure `Request -> Response` over injected stores, so the same handler
 * runs in vitest (node:sqlite + memory assets), a bundled Worker (D1 +
 * R2), and any future deployment. Secrets arrive via `config`, never via
 * client input.
 */

export interface PublisherConfig {
	githubWebhookSecret: string;
	/** Per-creator package quota (ADR-0009 未確定事項: concrete value). */
	maxPackagesPerCreator?: number;
	maxArchiveBytes?: number;
}

export interface PublisherDeps {
	packages: SqlPackageRepository;
	catalog: SqlCatalogRepository;
	/**
	 * Official (Git-managed) catalog read plane — the remote upstream the
	 * unified `/catalog/v1` face merges with the D1 projection, and the
	 * reserved-`contentId` authority for publish (Issue #1023).
	 */
	officialCatalog: OfficialCatalogUpstream;
	assets: CatalogAssetStore;
	/** Session/creator persistence shared with the `/auth/v1` plane. */
	authStore: AuthStore;
	/**
	 * Optional `/auth/v1` handler (from `createAuthHandler`). When present,
	 * `/auth/v1/*` requests are delegated to it so a single Worker entry
	 * can serve auth + publisher + catalog on one origin.
	 */
	authHandler?: (request: Request) => Promise<Response | null>;
	config: PublisherConfig;
	fetchImpl: typeof fetch;
	now: () => Date;
	/** GitHub API base override (tests). */
	githubApiBase?: string;
}

const DEFAULT_MAX_PACKAGES_PER_CREATOR = 100;
const STAGING_KEY_PREFIX = "staging/packages";

class RouteError extends Error {
	constructor(
		readonly status: number,
		readonly code: PublisherErrorCode,
		message: string,
	) {
		super(message);
		this.name = "RouteError";
	}
}

function fail(
	status: number,
	code: PublisherErrorCode,
	message: string,
): never {
	throw new RouteError(status, code, message);
}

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
	code: PublisherErrorCode | AuthErrorCode,
	message: string,
): Response {
	return jsonResponse(
		status,
		{ error: { code, message } },
		{ "cache-control": "no-store" },
	);
}

function toPackageRecord(pkg: PackageRow): PackageRecord {
	const record: PackageRecord = {
		packageId: pkg.packageId,
		contentId: pkg.contentId,
		creatorId: pkg.creatorId,
		version: pkg.version,
		status: pkg.status,
		title: pkg.title,
		type: pkg.type,
		createdAt: pkg.createdAt,
		updatedAt: pkg.updatedAt,
	};
	if (pkg.archive) {
		record.archive = pkg.archive;
	}
	if (pkg.source) {
		record.source = pkg.source;
	}
	if (pkg.publishedAt) {
		record.publishedAt = pkg.publishedAt;
	}
	return record;
}

function stagingKey(packageId: string): string {
	return `${STAGING_KEY_PREFIX}/${packageId}/archive.zip`;
}

async function readJsonBody(request: Request): Promise<unknown> {
	try {
		return await request.json();
	} catch {
		fail(400, "invalid_parameter", "Request body must be valid JSON.");
	}
}

function parsePageParams(url: URL): { limit: number; offset: number } {
	const limitRaw = url.searchParams.get("limit");
	const offsetRaw = url.searchParams.get("offset");
	const limit = limitRaw === null ? 50 : Number(limitRaw);
	const offset = offsetRaw === null ? 0 : Number(offsetRaw);
	if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
		fail(
			400,
			"invalid_parameter",
			"limit must be an integer between 1 and 100.",
		);
	}
	if (!Number.isInteger(offset) || offset < 0) {
		fail(400, "invalid_parameter", "offset must be a non-negative integer.");
	}
	return { limit, offset };
}

/** Validate a ZIP upload body end-to-end; returns manifest + archive meta. */
async function ingestArchiveBytes(
	deps: PublisherDeps,
	contentId: string,
	bytes: Uint8Array,
): Promise<{ manifest: TyPlusManifest; sha256: string; sizeBytes: number }> {
	const maxBytes = deps.config.maxArchiveBytes ?? ZIP_LIMITS.maxCompressedBytes;
	if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
		fail(422, "invalid_package", "Archive is empty or exceeds the size limit.");
	}
	let inspection: ZipInspection;
	try {
		inspection = await inspectZip(bytes);
	} catch (error) {
		if (error instanceof ZipValidationError) {
			fail(422, "invalid_package", error.message);
		}
		throw error;
	}
	const manifestEntry = inspection.files.find(
		(file) => file.name === "ty-plus.manifest.json",
	);
	if (!manifestEntry) {
		fail(422, "invalid_package", "Archive is missing ty-plus.manifest.json.");
	}
	let manifestJson: unknown;
	try {
		const manifestBytes = await inspection.readFile("ty-plus.manifest.json");
		manifestJson = JSON.parse(new TextDecoder().decode(manifestBytes));
	} catch (error) {
		if (error instanceof SyntaxError || error instanceof ZipValidationError) {
			fail(422, "invalid_package", "ty-plus.manifest.json is not valid JSON.");
		}
		throw error;
	}
	let manifest: TyPlusManifest;
	try {
		manifest = validateTyPlusManifest(manifestJson);
	} catch (error) {
		if (error instanceof ManifestValidationError) {
			fail(422, "invalid_package", error.message);
		}
		throw error;
	}
	if (manifest.contentId !== contentId) {
		fail(
			422,
			"invalid_package",
			"Manifest contentId does not match the package.",
		);
	}
	// install.rootPath must select a non-empty payload inside the ZIP.
	if (manifest.install.rootPath) {
		const prefix = `${manifest.install.rootPath}/`;
		const hasPayload = inspection.files.some(
			(file) => file.name.startsWith(prefix) && file.name !== prefix,
		);
		if (!hasPayload) {
			fail(
				422,
				"invalid_package",
				`install.rootPath "${manifest.install.rootPath}" contains no files.`,
			);
		}
	}
	const sha256 = await sha256Hex(bytes);
	return { manifest, sha256, sizeBytes: bytes.byteLength };
}

/** Outcome of the best-effort archive object cleanup after a state change. */
export type ArchiveCleanupStatus = "complete" | "incomplete";

/**
 * Delete asset objects one key at a time, reporting failures instead of
 * swallowing them. Deletion is always best-effort *after* the D1 state
 * transition has committed: the public-visibility rule lives in D1, so a
 * failed object delete never resurrects or hides content — it only leaves
 * a collectible orphan. Failures are logged with the object key for ops
 * and surfaced to the caller as `"incomplete"` so the response never
 * reports a partial cleanup as a clean one. Re-running the owning
 * operation (publish / revoke) retries the same deterministic keys.
 */
async function deleteAssetsBestEffort(
	deps: PublisherDeps,
	keys: Iterable<string>,
): Promise<ArchiveCleanupStatus> {
	const failures = await Promise.all(
		[...keys].map(async (key) => {
			try {
				await deps.assets.delete(key);
				return null;
			} catch (error) {
				return `${key}: ${error instanceof Error ? error.message : String(error)}`;
			}
		}),
	);
	let incomplete = false;
	for (const failure of failures) {
		if (failure !== null) {
			incomplete = true;
			console.warn(`publisher: archive cleanup failed for ${failure}`);
		}
	}
	return incomplete ? "incomplete" : "complete";
}

/**
 * Store a validated archive into staging and sync the package's
 * manifest-derived fields (the embedded manifest is authoritative —
 * ADR-0009 schema note). A byte-identical re-ingest on a live package is
 * a no-op (webhook redelivery); any other new archive becomes the pending
 * publish candidate.
 *
 * Archive lifecycle ownership (Issue #1030):
 * - `staging` — `staging/packages/{packageId}/archive.zip`, written here,
 *   read only by `publishPackage`. One object per package; overwritten by
 *   each ingest. Collectible on publish commit, revoke, or re-ingest of
 *   the live bytes.
 * - `active` — `assets/{contentId}/r{revision}/{fileName}`, referenced by
 *   the published row's `assetKey`. Immutable; served while published.
 * - `superseded` — the previous `assetKey`, deleted best-effort after the
 *   D1 commit that replaces it. A failed delete leaves an orphan at a
 *   committed revision, reclaimed by the revoke sweep (or the next
 *   publish's deterministic key reuse).
 *
 * A published package is NEVER demoted at ingest: the live revision stays
 * servable until `publishPackage` has re-validated the staged bytes and
 * committed the new D1 row. For published packages this function only
 * writes the staging object — the row's manifest/archive/version columns
 * keep describing the live revision so the read projection stays
 * consistent. Draft packages keep the previous behaviour of syncing the
 * candidate columns (status stays `draft`).
 */
async function stageArchive(
	deps: PublisherDeps,
	pkg: PackageRow,
	bytes: Uint8Array,
	source?: PackageRow["source"],
): Promise<PackageRow> {
	const { manifest, sha256, sizeBytes } = await ingestArchiveBytes(
		deps,
		pkg.contentId,
		bytes,
	);
	if (
		pkg.status === "published" &&
		pkg.archive?.sha256 === sha256 &&
		pkg.version === manifest.version
	) {
		// Byte-identical re-ingest: there is no pending update. Drop any
		// stale staging object so a later publish cannot pick up a
		// superseded candidate (last upload wins).
		await deps.assets.delete(stagingKey(pkg.packageId)).catch(() => {});
		return pkg;
	}
	await deps.assets.put(stagingKey(pkg.packageId), bytes, {
		sizeBytes,
		sha256,
	});
	if (pkg.status === "published") {
		// Keep the published row untouched: the candidate exists only as
		// the staging object until publish commits it.
		return pkg;
	}
	const nowIso = deps.now().toISOString();
	const updated: PackageRow = {
		...pkg,
		version: manifest.version,
		type: manifest.type,
		title: manifest.title,
		manifest,
		archive: { sha256, sizeBytes },
		status: "draft",
		updatedAt: nowIso,
	};
	if (source) {
		updated.source = source;
	}
	await deps.packages.savePackage(updated);
	return updated;
}

export interface PublishResult {
	pkg: PackageRow;
	/** `true` when the requested version is already live (idempotent). */
	noop: boolean;
	archiveCleanup: ArchiveCleanupStatus;
}

/**
 * draft|published -> published. Ordering invariants (Issue #1030):
 *
 * 1. EVERY precondition is validated before any published state mutates:
 *    staged bytes re-inspected (ZIP / manifest / contentId / SemVer
 *    format), contentId uniqueness, official-catalog reservation, and
 *    SemVer monotonicity against `publishedVersion`.
 * 2. The new archive object is written, then the D1 row commits
 *    atomically (single upsert). Until that commit the previous revision
 *    remains the published projection — search / descriptor / asset
 *    fetches keep serving the old SHA-256.
 * 3. Only after the commit are superseded + staging objects deleted,
 *    best-effort. A post-commit delete failure is reported as
 *    `archiveCleanup: "incomplete"`, never as a clean success.
 *
 * Failure matrix: staged-object missing/invalid -> 422/409 before any
 * write; asset `put` failure -> error, old revision untouched, staging
 * kept for retry; D1 `savePackage` failure -> the just-written object is
 * deleted best-effort (its revision key is reused by the next attempt,
 * so a surviving orphan self-heals on republish) and the old revision
 * stays live; post-commit delete failure -> `"incomplete"` + warn log,
 * collectible by the revoke sweep.
 */
async function publishPackage(
	deps: PublisherDeps,
	pkg: PackageRow,
	authorName: string,
): Promise<PublishResult> {
	if (pkg.status === "revoked") {
		fail(409, "conflict", "Revoked packages cannot be published.");
	}
	const stagingObject = await deps.assets.get(stagingKey(pkg.packageId));
	const stagedBytes =
		stagingObject?.body instanceof Uint8Array ? stagingObject.body : null;
	if (!stagedBytes) {
		// A published package with no pending candidate has nothing to
		// publish (idempotent for webhook redelivery / double submit).
		if (pkg.status === "published") {
			return { pkg, noop: true, archiveCleanup: "complete" };
		}
		fail(422, "invalid_package", "Package has no validated archive.");
	}
	// The candidate is re-derived from the staged bytes themselves: the
	// row columns describe the live revision (published) or the last
	// ingest (draft), never an unconfirmed candidate.
	const candidate = await ingestArchiveBytes(deps, pkg.contentId, stagedBytes);
	const candidateVersion = candidate.manifest.version;
	if (pkg.status === "published") {
		const liveSha256 = pkg.archive?.sha256;
		const liveVersion = pkg.publishedVersion ?? pkg.version;
		if (candidate.sha256 === liveSha256 && candidateVersion === liveVersion) {
			// Staged candidate is byte-identical to the live revision:
			// nothing to publish; drop the redundant staging object.
			const archiveCleanup = await deleteAssetsBestEffort(deps, [
				stagingKey(pkg.packageId),
			]);
			return { pkg, noop: true, archiveCleanup };
		}
		if (compareSemver(candidateVersion, liveVersion) <= 0) {
			fail(
				409,
				"conflict",
				"Published version must be greater than the current version.",
			);
		}
	} else {
		// SemVer monotonicity is judged against the version that was live
		// at this package's last successful publish (`publishedVersion`),
		// which survives archive re-ingest. First publishes have no
		// baseline.
		const baseline = pkg.publishedVersion;
		if (baseline && compareSemver(candidateVersion, baseline) <= 0) {
			fail(
				409,
				"conflict",
				"Published version must be greater than the current version.",
			);
		}
	}
	const other = await deps.packages.findOtherPublishedByContentId(
		pkg.contentId,
		pkg.packageId,
	);
	if (other) {
		fail(409, "conflict", "contentId already has a published package.");
	}
	// Official contentIds are reserved (Issue #1023): a community package
	// must never claim an id the official catalog already serves. The
	// upstream check fails closed — an unverifiable reservation is a 503,
	// not a publish.
	const officialEntry = await deps.officialCatalog.getEntry(pkg.contentId);
	if (officialEntry) {
		fail(409, "conflict", "contentId is reserved by the official catalog.");
	}
	const revision = await deps.packages.nextRevision(pkg.contentId);
	const fileName = publishedAssetFileName(pkg.contentId, revision);
	const key = publishedAssetKey(pkg.contentId, revision, fileName);
	await deps.assets.put(key, stagedBytes, {
		sizeBytes: candidate.sizeBytes,
		sha256: candidate.sha256,
	});
	const nowIso = deps.now().toISOString();
	const published: PackageRow = {
		...pkg,
		version: candidateVersion,
		type: candidate.manifest.type,
		title: candidate.manifest.title,
		manifest: candidate.manifest,
		archive: { sha256: candidate.sha256, sizeBytes: candidate.sizeBytes },
		status: "published",
		revision,
		assetKey: key,
		assetFileName: fileName,
		authorName,
		publishedVersion: candidateVersion,
		publishedAt: nowIso,
		updatedAt: nowIso,
	};
	try {
		await deps.packages.savePackage(published);
	} catch (error) {
		// The D1 commit is the publish decision point: it failed, so the
		// new revision was never confirmed. Remove the just-written object
		// best-effort — the old revision is still the live projection.
		await deps.assets.delete(key).catch(() => {});
		throw error;
	}
	// Commit succeeded: the new revision is authoritative. Reclaim the
	// superseded active object and the staging object best-effort. The
	// staging delete is skipped when a newer candidate was staged between
	// the commit and now (its sha256 differs from the published one).
	const cleanupKeys = new Set<string>();
	if (pkg.assetKey && pkg.assetKey !== key) {
		cleanupKeys.add(pkg.assetKey);
	}
	const pending = await deps.assets.get(stagingKey(pkg.packageId));
	const pendingSha = pending?.sha256;
	if (!pendingSha || pendingSha === candidate.sha256) {
		cleanupKeys.add(stagingKey(pkg.packageId));
	}
	const archiveCleanup = await deleteAssetsBestEffort(deps, cleanupKeys);
	return { pkg: published, noop: false, archiveCleanup };
}

/**
 * Physical collection for a revoked package (Issue #1030). Revocation is
 * a two-step contract: the D1 status flip blocks public access
 * immediately, then archive objects are deleted best-effort. Object keys
 * are deterministic, so the sweep needs no bucket listing:
 *
 * - `staging/packages/{packageId}/archive.zip` — pending candidate.
 * - `pkg.assetKey` — the last active revision.
 * - `assets/{contentId}/r{i}/{contentId}-r{i}.zip` for every committed
 *   revision `i <= pkg.revision`, plus `pkg.revision + 1`: a publish that
 *   failed after the asset `put` but before the D1 commit leaves an
 *   uncommitted object at exactly that next-revision key. Revisions are
 *   dense per contentId and only the (now revoked) owner ever committed
 *   them, so the range cannot reach another package's live object; the
 *   currently-published row's `assetKey` is excluded anyway as a guard
 *   against a concurrent republish of the same contentId.
 *
 * Already-revoked packages re-run the same sweep, which makes revoke
 * idempotent and turns a repeated revoke into the physical-deletion
 * retry path. Deletion failures are reported via `archiveCleanup` and
 * `console.warn`, never silently.
 */
async function collectRevokedAssets(
	deps: PublisherDeps,
	pkg: PackageRow,
): Promise<ArchiveCleanupStatus> {
	const keys = new Set<string>([stagingKey(pkg.packageId)]);
	if (pkg.assetKey) {
		keys.add(pkg.assetKey);
	}
	if (pkg.revision !== undefined) {
		for (let revision = 1; revision <= pkg.revision + 1; revision += 1) {
			keys.add(
				publishedAssetKey(
					pkg.contentId,
					revision,
					publishedAssetFileName(pkg.contentId, revision),
				),
			);
		}
		// Guard: never delete the object a concurrently published package
		// for the same contentId now serves.
		const live = await deps.packages.getPublishedRowByContentId(pkg.contentId);
		if (live?.assetKey) {
			keys.delete(live.assetKey);
		}
	}
	return deleteAssetsBestEffort(deps, keys);
}

/**
 * draft|published -> revoked (terminal). The status flip commits first so
 * public access stops immediately; physical archive collection runs
 * afterwards and its outcome is reported honestly. Already-revoked rows
 * skip the flip but still re-run collection, so a repeated revoke is the
 * retry path for a previously failed delete.
 */
async function revokePackage(
	deps: PublisherDeps,
	pkg: PackageRow,
): Promise<{ pkg: PackageRow; archiveCleanup: ArchiveCleanupStatus }> {
	let revoked = pkg;
	if (pkg.status !== "revoked") {
		revoked = {
			...pkg,
			status: "revoked",
			updatedAt: deps.now().toISOString(),
		};
		await deps.packages.savePackage(revoked);
	}
	const archiveCleanup = await collectRevokedAssets(deps, revoked);
	return { pkg: revoked, archiveCleanup };
}

async function requirePrincipal(
	deps: PublisherDeps,
	request: Request,
): Promise<CreatorPrincipal> {
	const principal = await resolveSessionPrincipal(
		request,
		deps.authStore,
		deps.now,
	);
	if (!principal) {
		fail(401, "unauthenticated", "A valid session is required.");
	}
	return principal;
}

function canManage(pkg: PackageRow, principal: CreatorPrincipal): boolean {
	return pkg.creatorId === principal.creatorId || principal.role === "admin";
}

function requireManage(pkg: PackageRow, principal: CreatorPrincipal): void {
	if (!canManage(pkg, principal)) {
		fail(
			403,
			"forbidden",
			"Only the package owner or an admin may perform this action.",
		);
	}
}

async function getOwnedPackage(
	deps: PublisherDeps,
	request: Request,
	packageId: string,
): Promise<{ principal: CreatorPrincipal; pkg: PackageRow }> {
	const principal = await requirePrincipal(deps, request);
	const pkg = (await deps.packages.getPackageRow(
		packageId,
	)) as PackageRow | null;
	if (!pkg) {
		fail(404, "content_not_found", "Package not found.");
	}
	requireManage(pkg, principal);
	return { principal, pkg };
}

/** Shared GitHub-release ingest: download -> stage -> publish. */
async function syncGitHubRelease(
	deps: PublisherDeps,
	pkg: PackageRow,
	release: {
		tag_name: string;
		assets: { name: string; size: number; browser_download_url: string }[];
	},
	source: { kind: "github-release"; repo: string; tag?: string },
): Promise<PublishResult> {
	const asset = selectZipAsset(release);
	if (!asset) {
		fail(422, "invalid_package", "Release has no ZIP asset.");
	}
	let bytes: Uint8Array;
	try {
		bytes = await downloadReleaseAsset(
			{ fetchImpl: deps.fetchImpl, apiBase: deps.githubApiBase },
			asset,
		);
	} catch (error) {
		if (error instanceof GitHubIngestError) {
			if (error.status === 400 || error.status === 413) {
				fail(422, "invalid_package", error.message);
			}
			fail(502, "service_unavailable", error.message);
		}
		throw error;
	}
	const staged = await stageArchive(deps, pkg, bytes, source);
	const result = await publishPackage(
		deps,
		staged,
		staged.authorName ?? staged.creatorId,
	);
	if (result.noop) {
		return {
			pkg: (await deps.packages.getPackageRow(pkg.packageId)) as PackageRow,
			noop: true,
			archiveCleanup: result.archiveCleanup,
		};
	}
	return result;
}

async function handleGitHubWebhook(
	deps: PublisherDeps,
	request: Request,
): Promise<Response> {
	const body = await request.text();
	const signature = request.headers.get("x-hub-signature-256") ?? "";
	const expected = `sha256=${await hmacSha256Hex(deps.config.githubWebhookSecret, body)}`;
	if (!timingSafeEqualHex(signature, expected)) {
		fail(401, "invalid_signature", "Webhook signature verification failed.");
	}
	const event = request.headers.get("x-github-event") ?? "";
	if (event !== "release") {
		return new Response(null, { status: 204 });
	}
	let payload: unknown;
	try {
		payload = JSON.parse(body);
	} catch {
		fail(400, "invalid_parameter", "Webhook body must be valid JSON.");
	}
	const webhook = parseReleaseWebhook(payload);
	if (!webhook) {
		return new Response(null, { status: 204 });
	}
	if (webhook.action !== "published" && webhook.action !== "released") {
		return new Response(null, { status: 204 });
	}
	const repo = webhook.repository.full_name;
	const packages = await deps.packages.findBySourceRepo(repo);
	const targets = packages.filter((pkg) => pkg.status !== "revoked");
	if (targets.length === 0) {
		return new Response(null, { status: 204 });
	}
	await Promise.all(
		targets.map((pkg) =>
			syncGitHubRelease(deps, pkg, webhook.release, {
				kind: "github-release",
				repo,
				tag: webhook.release.tag_name,
			}),
		),
	);
	return new Response(null, { status: 204 });
}

export function createPublisherHandler(
	deps: PublisherDeps,
): (request: Request) => Promise<Response> {
	const unifiedCatalog = createUnifiedCatalogHandler({
		catalog: deps.catalog,
		official: deps.officialCatalog,
		assets: deps.assets,
		now: deps.now,
	});

	return async (request: Request): Promise<Response> => {
		try {
			const url = new URL(request.url);
			const segments = url.pathname.split("/").filter((s) => s.length > 0);

			// --- liveness -------------------------------------------------
			if (
				request.method === "GET" &&
				segments.length === 1 &&
				segments[0] === "health"
			) {
				return jsonResponse(200, { ok: true });
			}

			// --- auth (/auth/v1) — owned by the #1003 auth plane ----------
			if (segments[0] === "auth" && segments[1] === "v1") {
				if (deps.authHandler) {
					const response = await deps.authHandler(request);
					if (response) {
						return response;
					}
				}
				return errorResponse(404, "content_not_found", "Not found.");
			}

			// --- GitHub webhook -------------------------------------------
			if (
				request.method === "POST" &&
				segments.length === 2 &&
				segments[0] === "webhooks" &&
				segments[1] === "github"
			) {
				return await handleGitHubWebhook(deps, request);
			}

			// --- publisher API ---------------------------------------------
			if (segments[0] === "publisher" && segments[1] === "v1") {
				return await handlePublisherApi(deps, request, url, segments);
			}

			// --- dynamic catalog read face ----------------------------------
			if (
				(segments[0] === "catalog" && segments[1] === "v1") ||
				segments[0] === "assets"
			) {
				return await unifiedCatalog(request);
			}

			return errorResponse(404, "content_not_found", "Not found.");
		} catch (error) {
			if (error instanceof RouteError) {
				return errorResponse(error.status, error.code, error.message);
			}
			// S3-compatible storage failures (including the B2 daily-cap
			// 429/503) fail soft per cost-gate.md instead of surfacing as 500.
			if (error instanceof S3AssetStoreError) {
				return errorResponse(
					503,
					"service_unavailable",
					"Asset storage is unavailable.",
				);
			}
			// An unreachable catalog backend (e.g. the official upstream)
			// is an explicit outage, not an empty catalog (Issue #1023).
			if (error instanceof CatalogUnavailableError) {
				return errorResponse(
					503,
					"service_unavailable",
					"Catalog backend is unavailable.",
				);
			}
			return errorResponse(500, "internal_error", "Internal error.");
		}
	};
}

async function handlePublisherApi(
	deps: PublisherDeps,
	request: Request,
	url: URL,
	segments: string[],
): Promise<Response> {
	// POST /publisher/v1/packages — create draft.
	if (
		request.method === "POST" &&
		segments.length === 3 &&
		segments[2] === "packages"
	) {
		const principal = await requirePrincipal(deps, request);
		const maxPackages =
			deps.config.maxPackagesPerCreator ?? DEFAULT_MAX_PACKAGES_PER_CREATOR;
		const existing = await deps.packages.listByCreator(principal.creatorId, {
			limit: maxPackages + 1,
			offset: 0,
		});
		if (existing.total >= maxPackages) {
			fail(429, "quota_exceeded", "Package quota exceeded.");
		}
		const body = validatePackageCreateRequest(await readJsonBody(request));
		if (!body.ok) {
			fail(400, "invalid_parameter", body.message);
		}
		const nowIso = deps.now().toISOString();
		const record: PackageRow = {
			packageId: `pkg-${randomHex(8)}`,
			contentId: body.value.contentId,
			creatorId: principal.creatorId,
			version: body.value.version,
			status: "draft",
			title: body.value.title,
			type: body.value.type,
			source: { kind: "zip-upload" },
			createdAt: nowIso,
			updatedAt: nowIso,
		};
		await deps.packages.createPackage(record);
		return jsonResponse(201, toPackageRecord(record));
	}

	// GET /publisher/v1/packages — own list.
	if (
		request.method === "GET" &&
		segments.length === 3 &&
		segments[2] === "packages"
	) {
		const principal = await requirePrincipal(deps, request);
		const page = parsePageParams(url);
		const result = await deps.packages.listByCreator(principal.creatorId, page);
		return jsonResponse(200, {
			items: result.items.map(toPackageRecord),
			total: result.total,
			limit: page.limit,
			offset: page.offset,
		});
	}

	// POST /publisher/v1/reports
	if (
		request.method === "POST" &&
		segments.length === 3 &&
		segments[2] === "reports"
	) {
		const principal = await requirePrincipal(deps, request);
		const body = validateReportCreateRequest(await readJsonBody(request));
		if (!body.ok) {
			fail(400, "invalid_parameter", body.message);
		}
		// Reports target publicly visible content only; unknown / draft /
		// revoked contentIds are indistinguishable (404 contract). The
		// visible set is the unified catalog — official entries included.
		const entry =
			(await deps.officialCatalog.getEntry(body.value.contentId)) ??
			(await deps.catalog.getEntry(body.value.contentId));
		if (!entry) {
			fail(404, "content_not_found", "Content not found.");
		}
		const record: ReportRecord = {
			reportId: `rpt-${randomHex(8)}`,
			contentId: body.value.contentId,
			reporterId: principal.creatorId,
			reason: body.value.reason,
			...(body.value.detail !== undefined ? { detail: body.value.detail } : {}),
			status: "open",
			createdAt: deps.now().toISOString(),
		};
		await deps.packages.createReport(record);
		return jsonResponse(201, record);
	}

	// GET /publisher/v1/moderation/reports — admin only.
	if (
		request.method === "GET" &&
		segments.length === 4 &&
		segments[2] === "moderation" &&
		segments[3] === "reports"
	) {
		const principal = await requirePrincipal(deps, request);
		if (principal.role !== "admin") {
			fail(403, "forbidden", "Admin role required.");
		}
		const page = parsePageParams(url);
		const statusParam = url.searchParams.get("status");
		let status: ReportStatus | undefined;
		if (statusParam !== null) {
			if (!["open", "resolved", "dismissed"].includes(statusParam)) {
				fail(400, "invalid_parameter", "Invalid status filter.");
			}
			status = statusParam as ReportStatus;
		}
		const result = await deps.packages.listReports({ ...page, status });
		return jsonResponse(200, {
			items: result.items,
			total: result.total,
			limit: page.limit,
			offset: page.offset,
		});
	}

	// GET /publisher/v1/moderation/packages — admin only.
	if (
		request.method === "GET" &&
		segments.length === 4 &&
		segments[2] === "moderation" &&
		segments[3] === "packages"
	) {
		const principal = await requirePrincipal(deps, request);
		if (principal.role !== "admin") {
			fail(403, "forbidden", "Admin role required.");
		}
		const page = parsePageParams(url);
		const statusParam = url.searchParams.get("status");
		let status: PackageStatus | undefined;
		if (statusParam !== null) {
			if (!["draft", "published", "revoked"].includes(statusParam)) {
				fail(400, "invalid_parameter", "Invalid status filter.");
			}
			status = statusParam as PackageStatus;
		}
		const result = await deps.packages.listPackages({ ...page, status });
		return jsonResponse(200, {
			items: result.items.map(toPackageRecord),
			total: result.total,
			limit: page.limit,
			offset: page.offset,
		});
	}

	// /publisher/v1/packages/{packageId}/...
	if (segments.length >= 4 && segments[2] === "packages") {
		const packageId = decodeURIComponent(segments[3]);
		const action = segments[4];

		// GET /publisher/v1/packages/{id}
		if (request.method === "GET" && segments.length === 4) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			return jsonResponse(200, toPackageRecord(pkg));
		}

		// PUT /publisher/v1/packages/{id}/archive
		if (
			request.method === "PUT" &&
			segments.length === 5 &&
			action === "archive"
		) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			if (pkg.status === "revoked") {
				fail(409, "conflict", "Revoked packages cannot be modified.");
			}
			if (pkg.source?.kind === "github-release") {
				fail(
					409,
					"conflict",
					"GitHub-release packages are updated via release sync, not ZIP upload.",
				);
			}
			const bytes = new Uint8Array(await request.arrayBuffer());
			const staged = await stageArchive(deps, pkg, bytes);
			return jsonResponse(200, toPackageRecord(staged));
		}

		// POST /publisher/v1/packages/{id}/publish
		if (
			request.method === "POST" &&
			segments.length === 5 &&
			action === "publish"
		) {
			const { principal, pkg } = await getOwnedPackage(
				deps,
				request,
				packageId,
			);
			const result = await publishPackage(deps, pkg, principal.handle);
			return jsonResponse(200, {
				...toPackageRecord(result.pkg),
				archiveCleanup: result.archiveCleanup,
			});
		}

		// POST /publisher/v1/packages/{id}/revoke
		if (
			request.method === "POST" &&
			segments.length === 5 &&
			action === "revoke"
		) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			const result = await revokePackage(deps, pkg);
			return jsonResponse(200, {
				...toPackageRecord(result.pkg),
				archiveCleanup: result.archiveCleanup,
			});
		}

		// POST /publisher/v1/packages/{id}/source/github
		if (
			request.method === "POST" &&
			segments.length === 6 &&
			action === "source" &&
			segments[5] === "github"
		) {
			const { principal, pkg } = await getOwnedPackage(
				deps,
				request,
				packageId,
			);
			if (pkg.status === "revoked") {
				fail(409, "conflict", "Revoked packages cannot be modified.");
			}
			const body = validateGitHubSourceRequest(await readJsonBody(request));
			if (!body.ok) {
				fail(400, "invalid_parameter", body.message);
			}
			// Register the source, then perform the manual sync immediately
			// (ADR-0009: manual sync shares the webhook ingest path).
			let release: GitHubReleaseInfo | null;
			try {
				release = await fetchGitHubRelease(
					{ fetchImpl: deps.fetchImpl, apiBase: deps.githubApiBase },
					body.value.repo,
					body.value.tag,
				);
			} catch (error) {
				if (error instanceof GitHubIngestError) {
					fail(502, "service_unavailable", error.message);
				}
				throw error;
			}
			if (!release) {
				fail(404, "content_not_found", "GitHub release not found.");
			}
			const source = {
				kind: "github-release" as const,
				repo: body.value.repo,
				...(body.value.tag !== undefined ? { tag: body.value.tag } : {}),
			};
			const registered: PackageRow = {
				...pkg,
				source,
				authorName: principal.handle,
				updatedAt: deps.now().toISOString(),
			};
			await deps.packages.savePackage(registered);
			const synced = await syncGitHubRelease(deps, registered, release, source);
			return jsonResponse(200, {
				...toPackageRecord(synced.pkg),
				archiveCleanup: synced.archiveCleanup,
			});
		}
	}

	// POST /publisher/v1/moderation/packages/{id}/revoke — admin force revoke.
	if (
		request.method === "POST" &&
		segments.length === 6 &&
		segments[2] === "moderation" &&
		segments[3] === "packages" &&
		segments[5] === "revoke"
	) {
		const principal = await requirePrincipal(deps, request);
		if (principal.role !== "admin") {
			fail(403, "forbidden", "Admin role required.");
		}
		const packageId = decodeURIComponent(segments[4]);
		const pkg = (await deps.packages.getPackageRow(
			packageId,
		)) as PackageRow | null;
		if (!pkg) {
			fail(404, "content_not_found", "Package not found.");
		}
		const result = await revokePackage(deps, pkg);
		return jsonResponse(200, {
			...toPackageRecord(result.pkg),
			archiveCleanup: result.archiveCleanup,
		});
	}

	return errorResponse(404, "content_not_found", "Not found.");
}
