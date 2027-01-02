import {
	type AuthErrorCode,
	type CatalogAssetStore,
	CatalogUnavailableError,
	type ConsentRecord,
	type CreatorPrincipal,
	type DisputeReceipt,
	type DisputeRecord,
	type DisputeStatus,
	type ListingLookupResponse,
	type NormalizedWorkLink,
	type PackageStatus,
	type PublisherErrorCode,
	type ReportRecord,
	type ReportStatus,
	TERMS_OF_SERVICE_PATH,
	TERMS_OF_SERVICE_VERSION,
	type TyPlusManifest,
	type WorkLinkRecord,
	type WorkLinksResponse,
} from "@ty-plus/catalog";
import {
	publishedAssetFileName,
	publishedAssetKey,
	type SqlCatalogRepo,
} from "@ty-plus/catalog/adapters/catalog-repo";
import {
	type ListingPayload,
	type PackageRow,
	type SqlPackageRepo,
	toPackageRecord,
	UNKNOWN_WORK_VERSION,
} from "@ty-plus/catalog/adapters/package-repo";
import { S3AssetStoreError } from "@ty-plus/catalog/adapters/s3";
import { resolveSessionPrincipal } from "./auth/handler";
import type { AdminRolePolicy } from "./auth/oauth/authorization";
import type { AuthStore } from "./auth/oauth/store";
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
	type GitHubIngestDeps,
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
	normalizeCanonicalUrl,
	validateDisputeCreateRequest,
	validateDisputeStatusRequest,
	validateGitHubSourceRequest,
	validateListingCreateRequest,
	validateListingLookupRequest,
	validateListingUpdateRequest,
	validateListingVersionRequest,
	validatePackageCreateRequest,
	validatePackageHoldRequest,
	validateReportCreateRequest,
	validateWorkLinksUpdateRequest,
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
	githubApp?: GitHubIngestDeps["app"];
	/** Per-creator package quota (ADR-0009 未確定事項: concrete value). */
	maxPackagesPerCreator?: number;
	maxArchiveBytes?: number;
	/**
	 * Per-client-IP daily cap on `POST /publisher/v1/disputes` intake
	 * (rolling 24h, keyed IP hash — never the raw address). Defaults to
	 * {@link DEFAULT_DISPUTE_INTAKE_DAILY_LIMIT_PER_IP}.
	 */
	disputeIntakeDailyLimitPerIp?: number;
}

export interface PublisherDeps {
	packages: SqlPackageRepo;
	catalog: SqlCatalogRepo;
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
	/**
	 * Live admin allowlists re-evaluated on every authenticated request
	 * (same policy the auth handler applies). When omitted the stored
	 * login-time role is used — tests and non-auth compositions.
	 */
	rolePolicy?: AdminRolePolicy;
	config: PublisherConfig;
	fetchImpl: typeof fetch;
	now: () => Date;
	/** GitHub API base override (tests). */
	githubApiBase?: string;
}

const DEFAULT_MAX_PACKAGES_PER_CREATOR = 100;
const STAGING_KEY_PREFIX = "staging/packages";
/** Dispute intake abuse bound: submissions per client IP per rolling 24h. */
const DEFAULT_DISPUTE_INTAKE_DAILY_LIMIT_PER_IP = 5;
const DISPUTE_INTAKE_WINDOW_MS = 24 * 60 * 60 * 1000;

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

/**
 * Best-effort client IP for abuse bucketing: Cloudflare's
 * `cf-connecting-ip` first, then the first `x-forwarded-for` hop, then a
 * shared `"unknown"` bucket. Never logged or persisted raw.
 */
function clientIp(request: Request): string {
	const cf = request.headers.get("cf-connecting-ip")?.trim();
	if (cf) return cf;
	const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0];
	const first = forwarded?.trim();
	return first && first.length > 0 ? first : "unknown";
}

/**
 * Keyed hash persisted on dispute rows for the intake rate limit. The
 * pepper is a server-side secret with domain separation so the stored
 * value cannot be reversed into an IP by dictionary attack; the raw
 * address never reaches D1.
 */
async function disputeIntakeIpHash(
	request: Request,
	pepper: string,
): Promise<string> {
	return sha256Hex(`ty-plus-dispute-intake:${pepper}:${clientIp(request)}`);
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
		stateVersion: (pkg.stateVersion ?? 0) + 1,
	};
	if (source) {
		updated.source = source;
	}
	// Conditional commit (Issue #1036): the candidate columns may only be
	// written while the row is still the draft snapshot this ingest read.
	// A concurrent publish or revoke bumps `state_version`, so the guard
	// fails instead of resurrecting a terminal row or clobbering a live
	// revision's columns.
	const committed = await deps.packages.savePackageIfCurrent(
		updated,
		pkg.stateVersion ?? 0,
	);
	if (!committed) {
		const fresh = await deps.packages.getPackageRow(pkg.packageId);
		if (fresh?.status === "revoked") {
			// The package went terminal while this ingest was in flight;
			// drop the just-written staging object — no operation will
			// ever consume it.
			await deps.assets.delete(stagingKey(pkg.packageId)).catch(() => {});
			fail(409, "conflict", "Package was revoked concurrently.");
		}
		if (fresh?.status === "published") {
			// A publish committed meanwhile: the staged bytes simply
			// become the pending candidate for the next publish.
			return fresh;
		}
		fail(409, "conflict", "Package changed concurrently; retry the upload.");
	}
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
	// External canonical listings (Issue #1188) have no archive bytes:
	// publish is a pure D1 state transition plus a consent record.
	if (pkg.listingPayload) {
		return publishListingPackage(deps, pkg, authorName);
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
	// Concurrency-safe commit (Issue #1036):
	// 1. `allocateRevision` claims a unique per-contentId revision in D1 —
	//    concurrent publishes can never collide on an asset key.
	// 2. `registerPackageAsset` records THIS operation's ownership of the
	//    key before any bytes move, so a concurrent revoke sweep can never
	//    mistake it for an unowned orphan.
	// 3. `savePackageIfCurrent` is the single conditional commit: it only
	//    lands while the row is still the snapshot this request validated
	//    (`state_version` guard) and while no other package holds the
	//    published contentId (partial UNIQUE index backstop).
	const revision = await deps.packages.allocateRevision(pkg.contentId);
	const fileName = publishedAssetFileName(pkg.contentId, revision);
	const key = publishedAssetKey(pkg.contentId, revision, fileName);
	const nowIso = deps.now().toISOString();
	try {
		await deps.packages.registerPackageAsset({
			packageId: pkg.packageId,
			contentId: pkg.contentId,
			revision,
			assetKey: key,
			createdAt: nowIso,
		});
	} catch (error) {
		// asset_key PRIMARY KEY collision: another operation already owns
		// this exact key — treat as a lost publish race. Any other
		// failure (e.g. D1 unavailable) stays a 500.
		if (error instanceof Error && /ununique|constraint/i.test(error.message)) {
			fail(
				409,
				"conflict",
				"A concurrent publish is in progress; retry the operation.",
			);
		}
		throw error;
	}
	try {
		await deps.assets.put(key, stagedBytes, {
			sizeBytes: candidate.sizeBytes,
			sha256: candidate.sha256,
		});
	} catch (error) {
		await releaseUncommittedAsset(deps, pkg.packageId, key);
		throw error;
	}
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
		stateVersion: (pkg.stateVersion ?? 0) + 1,
	};
	let committed: boolean;
	try {
		committed = await deps.packages.savePackageIfCurrent(
			published,
			pkg.stateVersion ?? 0,
		);
	} catch (error) {
		// The D1 commit is the publish decision point. A thrown error is
		// either the published-contentId UNIQUE backstop firing (a
		// concurrent publish of the same contentId won) or a real
		// failure; disambiguate by re-reading the projection.
		const other = await deps.packages
			.findOtherPublishedByContentId(pkg.contentId, pkg.packageId)
			.catch(() => null);
		await releaseUncommittedAsset(deps, pkg.packageId, key);
		if (other) {
			fail(409, "conflict", "contentId already has a published package.");
		}
		throw error;
	}
	if (!committed) {
		// The row moved under us (revoke / ingest / another publish):
		// this operation never became the published projection, so its
		// object and ownership claim are reclaimed here.
		await releaseUncommittedAsset(deps, pkg.packageId, key);
		fail(409, "conflict", "Package changed concurrently; retry the publish.");
	}
	// Commit succeeded: the new revision is authoritative. Reclaim the
	// superseded active object and the staging object best-effort. The
	// staging delete is skipped when a newer candidate was staged between
	// the commit and now (its sha256 differs from the published one). A
	// failed staging *read* must not turn a committed publish into a 500:
	// the staging object is kept (a possibly-newer candidate is never
	// deleted on a guess) and the cleanup is reported honestly.
	const cleanupKeys = new Set<string>();
	if (pkg.assetKey && pkg.assetKey !== key) {
		cleanupKeys.add(pkg.assetKey);
	}
	let stagingCleanup: ArchiveCleanupStatus = "complete";
	try {
		const pending = await deps.assets.get(stagingKey(pkg.packageId));
		const pendingSha = pending?.sha256;
		if (!pendingSha || pendingSha === candidate.sha256) {
			cleanupKeys.add(stagingKey(pkg.packageId));
		}
	} catch (error) {
		stagingCleanup = "incomplete";
		console.warn(
			`publisher: post-commit staging read failed for ${stagingKey(pkg.packageId)}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
	const archiveCleanup = await deleteAssetsBestEffort(deps, cleanupKeys);
	// Consent record (Issue #1188): snapshot the terms acceptance for
	// every successful publish. The D1 commit already landed, so a
	// consent-write failure is logged, never turned into a 500.
	await writeConsentRecord(deps, published, nowIso).catch((error) => {
		console.warn(
			`publisher: consent record write failed for ${pkg.packageId}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	});
	return {
		pkg: published,
		noop: false,
		archiveCleanup:
			archiveCleanup === "incomplete" || stagingCleanup === "incomplete"
				? "incomplete"
				: "complete",
	};
}

/**
 * Key-order-insensitive JSON serialization for stored-vs-incoming
 * listing payload comparison (Issue #1208). `undefined` object members
 * are dropped, matching how the payloads are built and persisted.
 */
function stableJson(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(stableJson).join(",")}]`;
	}
	if (typeof value === "object" && value !== null) {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, v]) => v !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
			.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`);
		return `{${entries.join(",")}}`;
	}
	return JSON.stringify(value) ?? "null";
}

/**
 * Append-only consent snapshot (Issue #1188 / #1182 first-release
 * conditions): written at every publish and every revise of a live
 * listing so the accepted terms version, body reference, subject,
 * declared category, license basis and display conditions are
 * reproducible after the fact.
 */
function consentRecordFor(
	pkg: PackageRow,
	consentedAt: string,
	versionChange?: ConsentRecord["versionChange"],
): ConsentRecord {
	const listing = pkg.listing;
	return {
		consentId: `cst-${randomHex(8)}`,
		packageId: pkg.packageId,
		contentId: pkg.contentId,
		creatorId: pkg.creatorId,
		termsVersion: TERMS_OF_SERVICE_VERSION,
		termsBodyRef: TERMS_OF_SERVICE_PATH,
		consentedAt,
		// Unknown versions stay absent — the storage sentinel is not a
		// work version and must not be recorded as one.
		...(pkg.version !== UNKNOWN_WORK_VERSION
			? { workVersion: pkg.version }
			: {}),
		...(versionChange !== undefined ? { versionChange } : {}),
		...(pkg.revision !== undefined ? { revision: pkg.revision } : {}),
		...(listing?.relation ? { declaredCategory: listing.relation } : {}),
		...(listing
			? {
					licenseBasis: `${listing.license.id}${
						listing.license.url ? ` (${listing.license.url})` : ""
					}`,
				}
			: {}),
		displayConditions: listing
			? {
					relation: listing.relation,
					presenterName: listing.presenterName ?? null,
					appliesToSource: listing.license.appliesToSource ?? null,
					appliesToBinary: listing.license.appliesToBinary ?? null,
				}
			: { source: pkg.source?.kind ?? "archive" },
	};
}

/**
 * Append-only consent write for the archive publish path, whose commit
 * point stays `savePackageIfCurrent` (direct distribution is out of
 * scope for the #1210 atomic-commit contract).
 */
async function writeConsentRecord(
	deps: PublisherDeps,
	pkg: PackageRow,
	consentedAt: string,
	versionChange?: ConsentRecord["versionChange"],
): Promise<void> {
	await deps.packages.createConsentRecord(
		consentRecordFor(pkg, consentedAt, versionChange),
	);
}

/**
 * draft|published -> published for an external canonical listing
 * (Issue #1188). No archive object is written — the entry projects
 * `files: []` + `listing` and `/download` / `/assets/*` answer 404.
 * The same invariants as the archive path apply: SemVer monotonicity
 * against `publishedVersion`, global contentId uniqueness, official
 * reservation, and the `state_version` guarded commit — committed
 * atomically with its consent record (Issue #1210).
 */
async function publishListingPackage(
	deps: PublisherDeps,
	pkg: PackageRow,
	authorName: string,
): Promise<PublishResult> {
	const payload = pkg.listingPayload;
	if (!payload) {
		fail(422, "invalid_package", "Package has no listing payload.");
	}
	if (
		pkg.status === "published" &&
		pkg.publishedVersion === pkg.version &&
		pkg.revision !== undefined
	) {
		// Republishing an unchanged listing is idempotent.
		return { pkg, noop: true, archiveCleanup: "complete" };
	}
	const baseline = pkg.publishedVersion;
	// SemVer monotonicity applies only between known versions: an unknown
	// staged or published version cannot regress (Issue #1208).
	const baselineKnown =
		baseline !== undefined && baseline !== UNKNOWN_WORK_VERSION
			? baseline
			: null;
	const stagedKnown = pkg.version !== UNKNOWN_WORK_VERSION ? pkg.version : null;
	if (
		baselineKnown !== null &&
		stagedKnown !== null &&
		compareSemver(stagedKnown, baselineKnown) <= 0
	) {
		fail(
			409,
			"conflict",
			"Published version must be greater than the current version.",
		);
	}
	const other = await deps.packages.findOtherPublishedByContentId(
		pkg.contentId,
		pkg.packageId,
	);
	if (other) {
		fail(409, "conflict", "contentId already has a published package.");
	}
	const officialEntry = await deps.officialCatalog.getEntry(pkg.contentId);
	if (officialEntry) {
		fail(409, "conflict", "contentId is reserved by the official catalog.");
	}
	const revision = await deps.packages.allocateRevision(pkg.contentId);
	const nowIso = deps.now().toISOString();
	const published: PackageRow = {
		...pkg,
		status: "published",
		revision,
		publishedVersion: pkg.version,
		authorName,
		publishedAt: nowIso,
		updatedAt: nowIso,
		stateVersion: (pkg.stateVersion ?? 0) + 1,
	};
	let committed: boolean;
	try {
		committed = await deps.packages.savePackageWithConsentIfCurrent(
			published,
			pkg.stateVersion ?? 0,
			consentRecordFor(published, nowIso),
		);
	} catch (error) {
		const other = await deps.packages
			.findOtherPublishedByContentId(pkg.contentId, pkg.packageId)
			.catch(() => null);
		if (other) {
			fail(409, "conflict", "contentId already has a published package.");
		}
		throw error;
	}
	if (!committed) {
		fail(409, "conflict", "Package changed concurrently; retry the publish.");
	}
	return { pkg: published, noop: false, archiveCleanup: "complete" };
}

/**
 * Reclaim an uncommitted publish's own resources after the D1 commit
 * point failed or lost a race: delete the just-written object, then
 * release its `package_assets` claim — but only when the object is
 * actually gone. A surviving claim row is the durable record the revoke
 * sweep retries from.
 */
async function releaseUncommittedAsset(
	deps: PublisherDeps,
	packageId: string,
	key: string,
): Promise<void> {
	try {
		await deps.assets.delete(key);
	} catch (error) {
		console.warn(
			`publisher: uncommitted asset delete failed for ${key}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
		return;
	}
	await deps.packages.deletePackageAsset(packageId, key).catch(() => {});
}

/**
 * Physical collection for a revoked package (Issue #1030, ownership
 * boundary hardened in #1036). Revocation is a two-step contract: the
 * D1 status flip blocks public access immediately, then archive objects
 * are deleted best-effort. The delete set contains ONLY keys the revoked
 * package provably owns:
 *
 * - `staging/packages/{packageId}/archive.zip` — pending candidate;
 *   staging keys are packageId-scoped, so no other package's operation
 *   can share them.
 * - `pkg.assetKey` — the last committed active revision. Revision
 *   allocation is atomic per contentId, so this key can only ever have
 *   been written by this package's own publish commits.
 * - `package_assets` rows registered to `packageId` — every published
 *   asset key this package's operations claimed, including superseded
 *   revisions and in-flight uncommitted keys. Claims are released only
 *   after their object delete succeeds, so a failed delete is retried
 *   by the next revoke instead of being forgotten.
 * - `assets/{contentId}/r{i}/{contentId}-r{i}.zip` for `i <=
 *   pkg.revision`: the deterministic legacy range covering pre-0003
 *   superseded/orphaned objects. Revisions are monotonic per contentId
 *   and revoke is terminal, so every revision at or below this
 *   package's last committed one belongs to it or to an earlier
 *   (already terminal) package — never to a package published later,
 *   whose revisions are all strictly greater. The old `revision+1`
 *   guess is gone: an uncommitted next-revision key now belongs to a
 *   *registered* in-flight operation and is only ever deleted by its
 *   owner or by this package's own claims.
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
	// The ownership registry read is best-effort: if D1 is unreachable
	// the sweep still collects the deterministic keys, and the surviving
	// claim rows keep the registered keys retryable on the next revoke.
	let registeredKeys: string[] = [];
	try {
		registeredKeys = await deps.packages.listPackageAssetKeys(pkg.packageId);
	} catch (error) {
		console.warn(
			`publisher: asset registry read failed for ${pkg.packageId}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
	const registered = new Set(registeredKeys);
	const keys = new Set<string>([stagingKey(pkg.packageId)]);
	if (pkg.assetKey) {
		keys.add(pkg.assetKey);
	}
	for (const key of registeredKeys) {
		keys.add(key);
	}
	if (pkg.revision !== undefined) {
		for (let revision = 1; revision <= pkg.revision; revision += 1) {
			keys.add(
				publishedAssetKey(
					pkg.contentId,
					revision,
					publishedAssetFileName(pkg.contentId, revision),
				),
			);
		}
	}
	const deletions = await Promise.all(
		[...keys].map(async (key) => {
			try {
				await deps.assets.delete(key);
			} catch (error) {
				console.warn(
					`publisher: archive cleanup failed for ${key}: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
				return false;
			}
			// Object is gone: release the ownership claim so the registry
			// does not grow forever. A failed release is harmless — the
			// next sweep retries an idempotent delete.
			if (registered.has(key)) {
				await deps.packages
					.deletePackageAsset(pkg.packageId, key)
					.catch(() => {});
			}
			return true;
		}),
	);
	return deletions.every(Boolean) ? "complete" : "incomplete";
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
		// Terminal transition via conditional UPDATE (Issue #1036): it
		// lands even when an in-flight publish commits concurrently —
		// revoke always wins, and that publish's own guarded commit then
		// fails on the bumped `state_version`. `false` just means another
		// revoke flipped the row first; the sweep below is idempotent.
		const nowIso = deps.now().toISOString();
		await deps.packages.markPackageRevoked(pkg.packageId, nowIso);
		revoked = {
			...pkg,
			status: "revoked",
			updatedAt: nowIso,
			stateVersion: (pkg.stateVersion ?? 0) + 1,
		};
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
		deps.rolePolicy,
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

function requireListingPermission(principal: CreatorPrincipal): void {
	if (principal.role !== "admin") {
		fail(
			403,
			"forbidden",
			"Listing publication requires administrator permission.",
		);
	}
}

function requireArchivePackage(pkg: PackageRow): void {
	if (pkg.listingPayload) {
		fail(409, "conflict", "External listings cannot use archive sources.");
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
	requireArchivePackage(pkg);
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

/**
 * Build storable work-link rows (Issue #1190) from the validated link
 * set. `account` comes from server-side URL parsing — never client
 * input. `linkId`s are fresh per write; a full-replacement PUT makes
 * prior ids irrelevant.
 */
function buildWorkLinkRecords(
	links: readonly NormalizedWorkLink[],
	scope: {
		contentId: string;
		packageId?: string;
		creatorId: string;
	},
	nowIso: string,
): WorkLinkRecord[] {
	return links.map((link) => ({
		linkId: `wlk-${randomHex(8)}`,
		contentId: scope.contentId,
		...(scope.packageId !== undefined ? { packageId: scope.packageId } : {}),
		creatorId: scope.creatorId,
		kind: link.kind,
		provider: link.provider,
		url: link.url,
		account: link.account,
		...(link.version !== undefined ? { version: link.version } : {}),
		createdAt: nowIso,
		updatedAt: nowIso,
	}));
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
	const repo = webhook.repo.full_name;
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
			items: result.items,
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

	// POST /publisher/v1/listings — create a draft external listing
	// (Issue #1188). Same quota and ownership rules as archive packages;
	// the canonical URL is normalized to its dedupe key at validation.
	if (
		request.method === "POST" &&
		segments.length === 3 &&
		segments[2] === "listings"
	) {
		const principal = await requirePrincipal(deps, request);
		requireListingPermission(principal);
		const maxPackages =
			deps.config.maxPackagesPerCreator ?? DEFAULT_MAX_PACKAGES_PER_CREATOR;
		const existing = await deps.packages.listByCreator(principal.creatorId, {
			limit: maxPackages + 1,
			offset: 0,
		});
		if (existing.total >= maxPackages) {
			fail(429, "quota_exceeded", "Package quota exceeded.");
		}
		const body = validateListingCreateRequest(await readJsonBody(request));
		if (!body.ok) {
			fail(400, "invalid_parameter", body.message);
		}
		const nowIso = deps.now().toISOString();
		const payload: ListingPayload = {
			description: body.value.description,
			...(body.value.category !== undefined
				? { category: body.value.category }
				: {}),
			...(body.value.tags !== undefined ? { tags: body.value.tags } : {}),
			platforms: body.value.platforms,
			...(body.value.compatibility !== undefined
				? { compatibility: body.value.compatibility }
				: {}),
			listing: body.value.listing,
		};
		const record: PackageRow = {
			packageId: `pkg-${randomHex(8)}`,
			contentId: body.value.contentId,
			creatorId: principal.creatorId,
			// An omitted version stays unknown — never a fabricated SemVer.
			version: body.value.version ?? UNKNOWN_WORK_VERSION,
			status: "draft",
			title: body.value.title,
			type: body.value.type,
			listingPayload: payload,
			canonicalUrl: body.value.listing.canonicalUrl,
			createdAt: nowIso,
			updatedAt: nowIso,
		};
		await deps.packages.createPackage(record);
		return jsonResponse(201, toPackageRecord(record));
	}

	// POST /publisher/v1/listings/lookup — dedupe probe (Issue #1188).
	// Authenticated so `manageable` can be computed per caller; reveals
	// only contentId/title/status plus packageId for manageable rows.
	if (
		request.method === "POST" &&
		segments.length === 4 &&
		segments[2] === "listings" &&
		segments[3] === "lookup"
	) {
		const principal = await requirePrincipal(deps, request);
		const body = validateListingLookupRequest(await readJsonBody(request));
		if (!body.ok) {
			fail(400, "invalid_parameter", body.message);
		}
		const canonicalUrl = normalizeCanonicalUrl(body.value.url);
		if (canonicalUrl === null) {
			fail(400, "invalid_parameter", "url must be a valid HTTPS URL.");
		}
		const rows = await deps.packages.findByCanonicalUrl(canonicalUrl);
		const response: ListingLookupResponse = {
			canonicalUrl,
			matches: rows.map((row) => {
				const manageable = canManage(row, principal);
				return {
					contentId: row.contentId,
					title: row.title,
					status: row.status,
					manageable,
					...(manageable ? { packageId: row.packageId } : {}),
				};
			}),
		};
		return jsonResponse(200, response);
	}

	// POST /publisher/v1/disputes — public, unauthenticated intake
	// (Issue #1188 / #1182). Returns a minimal receipt only.
	if (
		request.method === "POST" &&
		segments.length === 3 &&
		segments[2] === "disputes"
	) {
		const body = validateDisputeCreateRequest(await readJsonBody(request));
		if (!body.ok) {
			fail(400, "invalid_parameter", body.message);
		}
		// Per-IP daily cap on this unauthenticated intake (Issue #1188).
		// The keyed hash — not the raw address — is what persists.
		const ipHash = await disputeIntakeIpHash(
			request,
			deps.config.githubWebhookSecret,
		);
		const windowStart = new Date(
			deps.now().getTime() - DISPUTE_INTAKE_WINDOW_MS,
		).toISOString();
		const limit =
			deps.config.disputeIntakeDailyLimitPerIp ??
			DEFAULT_DISPUTE_INTAKE_DAILY_LIMIT_PER_IP;
		if (
			(await deps.packages.countDisputesSince(ipHash, windowStart)) >= limit
		) {
			fail(
				429,
				"rate_limited",
				"Too many dispute submissions; try again later.",
			);
		}
		// Resolve the owning package when the target is a published
		// community entry; official-catalog targets have no package row.
		let packageId: string | undefined;
		if (body.value.contentId !== undefined) {
			const row = await deps.packages.getPublishedRowByContentId(
				body.value.contentId,
			);
			packageId = row?.packageId;
		}
		const nowIso = deps.now().toISOString();
		const record: DisputeRecord = {
			disputeId: `dsp-${randomHex(8)}`,
			receiptNumber: `DSP-${randomHex(6).toUpperCase()}`,
			kind: body.value.kind,
			...(body.value.contentId !== undefined
				? { contentId: body.value.contentId }
				: {}),
			...(packageId !== undefined ? { packageId } : {}),
			...(body.value.targetVersion !== undefined
				? { targetVersion: body.value.targetVersion }
				: {}),
			...(body.value.targetUrl !== undefined
				? { targetUrl: body.value.targetUrl }
				: {}),
			...(body.value.claimantName !== undefined
				? { claimantName: body.value.claimantName }
				: {}),
			replyTo: body.value.replyTo,
			...(body.value.evidence !== undefined
				? { evidence: body.value.evidence }
				: {}),
			...(body.value.detail !== undefined ? { detail: body.value.detail } : {}),
			status: "received",
			createdAt: nowIso,
			updatedAt: nowIso,
			ipHash,
		};
		await deps.packages.createDispute(record);
		const receipt: DisputeReceipt = {
			receiptNumber: record.receiptNumber,
			kind: record.kind,
			status: record.status,
			createdAt: record.createdAt,
		};
		return jsonResponse(201, receipt);
	}

	// GET /publisher/v1/disputes/{receiptNumber} — public receipt lookup.
	if (
		request.method === "GET" &&
		segments.length === 4 &&
		segments[2] === "disputes"
	) {
		const receiptNumber = decodeURIComponent(segments[3]);
		const record = await deps.packages.getDisputeByReceipt(receiptNumber);
		if (!record) {
			fail(404, "content_not_found", "Dispute receipt not found.");
		}
		const receipt: DisputeReceipt = {
			receiptNumber: record.receiptNumber,
			kind: record.kind,
			status: record.status,
			createdAt: record.createdAt,
		};
		return jsonResponse(200, receipt, { "cache-control": "no-store" });
	}

	// GET /publisher/v1/moderation/disputes — admin only.
	if (
		request.method === "GET" &&
		segments.length === 4 &&
		segments[2] === "moderation" &&
		segments[3] === "disputes"
	) {
		const principal = await requirePrincipal(deps, request);
		if (principal.role !== "admin") {
			fail(403, "forbidden", "Admin role required.");
		}
		const page = parsePageParams(url);
		const statusParam = url.searchParams.get("status");
		let status: DisputeStatus | undefined;
		if (statusParam !== null) {
			if (
				!["received", "in_review", "resolved", "dismissed"].includes(
					statusParam,
				)
			) {
				fail(400, "invalid_parameter", "Invalid status filter.");
			}
			status = statusParam as DisputeStatus;
		}
		const result = await deps.packages.listDisputes({ ...page, status });
		return jsonResponse(200, {
			items: result.items,
			total: result.total,
			limit: page.limit,
			offset: page.offset,
		});
	}

	// POST /publisher/v1/moderation/disputes/{id}/status — admin only.
	if (
		request.method === "POST" &&
		segments.length === 6 &&
		segments[2] === "moderation" &&
		segments[3] === "disputes" &&
		segments[5] === "status"
	) {
		const principal = await requirePrincipal(deps, request);
		if (principal.role !== "admin") {
			fail(403, "forbidden", "Admin role required.");
		}
		const disputeId = decodeURIComponent(segments[4]);
		const record = await deps.packages.getDispute(disputeId);
		if (!record) {
			fail(404, "content_not_found", "Dispute not found.");
		}
		const body = validateDisputeStatusRequest(await readJsonBody(request));
		if (!body.ok) {
			fail(400, "invalid_parameter", body.message);
		}
		// `resolved` / `dismissed` are terminal: a closed dispute cannot
		// silently reopen. Re-asserting the current status is an
		// idempotent no-op.
		const TERMINAL: readonly DisputeStatus[] = ["resolved", "dismissed"];
		if (record.status === body.value.status) {
			return jsonResponse(200, record);
		}
		if (TERMINAL.includes(record.status)) {
			fail(
				409,
				"conflict",
				`Dispute is ${record.status} and cannot transition to ${body.value.status}.`,
			);
		}
		record.status = body.value.status;
		record.updatedAt = deps.now().toISOString();
		await deps.packages.saveDispute(record);
		return jsonResponse(200, record);
	}

	// /publisher/v1/contents/{contentId}/links — author SNS links for
	// OFFICIAL (Git-managed) works (Issue #1190). Admin-only: official
	// entries have no owning package, so the operator manages their links
	// from the same contract community authors use. Rows are
	// content-scoped (`package_id IS NULL`).
	if (segments.length >= 4 && segments[2] === "contents") {
		const contentId = decodeURIComponent(segments[3]);
		const action = segments[4];
		const isLinks =
			segments.length === 5 &&
			action === "links" &&
			(request.method === "GET" || request.method === "PUT");
		if (isLinks) {
			const principal = await requirePrincipal(deps, request);
			if (principal.role !== "admin") {
				fail(403, "forbidden", "Admin role required.");
			}
			// Links attach only to works the official plane actually
			// serves — the same visibility rule as every other read.
			const officialEntry = await deps.officialCatalog.getEntry(contentId);
			if (!officialEntry) {
				fail(404, "content_not_found", "Official content not found.");
			}
			if (request.method === "GET") {
				const items = await deps.packages.listWorkLinksByContentId(contentId);
				const response: WorkLinksResponse = { items };
				return jsonResponse(200, response, { "cache-control": "no-store" });
			}
			const body = validateWorkLinksUpdateRequest(await readJsonBody(request));
			if (!body.ok) {
				fail(400, "invalid_parameter", body.message);
			}
			const nowIso = deps.now().toISOString();
			const records = buildWorkLinkRecords(
				body.value.links,
				{
					contentId,
					creatorId: principal.creatorId,
				},
				nowIso,
			);
			const items = await deps.packages.replaceContentWorkLinks(
				contentId,
				records,
			);
			const response: WorkLinksResponse = { items };
			return jsonResponse(200, response, { "cache-control": "no-store" });
		}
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

		// GET /publisher/v1/packages/{id}/consents — owner/admin audit of
		// the consent records written at each publish / revise (#1188).
		if (
			request.method === "GET" &&
			segments.length === 5 &&
			action === "consents"
		) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			const items = await deps.packages.listConsentRecords(pkg.packageId);
			// Consent snapshots are per-owner audit data — never cacheable.
			return jsonResponse(200, { items }, { "cache-control": "no-store" });
		}

		// GET /publisher/v1/packages/{id}/links — the package's stored
		// author SNS links (Issue #1190). Owner/admin audit data.
		if (
			request.method === "GET" &&
			segments.length === 5 &&
			action === "links"
		) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			const items = await deps.packages.listWorkLinksByPackage(pkg.packageId);
			const response: WorkLinksResponse = { items };
			return jsonResponse(200, response, { "cache-control": "no-store" });
		}

		// PUT /publisher/v1/packages/{id}/links — full replacement of the
		// work's SNS link set (Issue #1190). The author can add, update,
		// and remove (empty `links`) their profile + announcement posts.
		// Third-party listings cannot carry author links — an introducer's
		// SNS is never presented as the author's.
		if (
			request.method === "PUT" &&
			segments.length === 5 &&
			action === "links"
		) {
			const { principal, pkg } = await getOwnedPackage(
				deps,
				request,
				packageId,
			);
			if (pkg.listingPayload) requireListingPermission(principal);
			if (pkg.status === "revoked") {
				fail(409, "conflict", "Revoked packages cannot be modified.");
			}
			if (pkg.listingPayload?.listing.relation === "third-party") {
				fail(
					409,
					"conflict",
					"Third-party listings cannot carry author links.",
				);
			}
			const body = validateWorkLinksUpdateRequest(await readJsonBody(request));
			if (!body.ok) {
				fail(400, "invalid_parameter", body.message);
			}
			const nowIso = deps.now().toISOString();
			const records = buildWorkLinkRecords(
				body.value.links,
				{
					contentId: pkg.contentId,
					packageId: pkg.packageId,
					creatorId: principal.creatorId,
				},
				nowIso,
			);
			const items = await deps.packages.replacePackageWorkLinks(
				pkg.packageId,
				records,
			);
			const response: WorkLinksResponse = { items };
			return jsonResponse(200, response, { "cache-control": "no-store" });
		}

		// PUT /publisher/v1/packages/{id}/listing — full replacement of
		// the listing metadata and payload (Issue #1208). This is the
		// correction path: it never changes the work version (a different
		// `version` is rejected — version changes go through
		// PUT …/version), bumps the catalog revision only when the stored
		// content actually changed, and appends a consent record on a
		// published revise.
		if (
			request.method === "PUT" &&
			segments.length === 5 &&
			action === "listing"
		) {
			const { principal, pkg } = await getOwnedPackage(
				deps,
				request,
				packageId,
			);
			if (pkg.status === "revoked") {
				fail(409, "conflict", "Revoked packages cannot be modified.");
			}
			if (!pkg.listingPayload) {
				fail(409, "conflict", "Package is not an external listing.");
			}
			requireListingPermission(principal);
			const body = validateListingUpdateRequest(await readJsonBody(request));
			if (!body.ok) {
				fail(400, "invalid_parameter", body.message);
			}
			if (body.value.contentId !== pkg.contentId) {
				fail(
					400,
					"invalid_parameter",
					"contentId cannot change on an existing package.",
				);
			}
			// Edit-start expectation vs save-time state: the revision the
			// editor saw must still be live, on top of the state_version
			// guard below — version equality alone is not a concurrency
			// check (Issue #1208). A published listing requires the token.
			if (pkg.revision !== undefined) {
				if (body.value.expectedRevision === undefined) {
					fail(
						400,
						"invalid_parameter",
						"expectedRevision is required for a published listing.",
					);
				}
				if (body.value.expectedRevision !== pkg.revision) {
					fail(
						409,
						"conflict",
						"Listing changed since it was loaded; reload and retry.",
					);
				}
			}
			// Corrections preserve the work version. A different version is
			// an explicit version operation, not a side effect of editing
			// listing metadata.
			if (
				body.value.version !== undefined &&
				body.value.version !== pkg.version
			) {
				fail(
					409,
					"conflict",
					"Work version changes use PUT /publisher/v1/packages/{id}/version.",
				);
			}
			const nowIso = deps.now().toISOString();
			const payload: ListingPayload = {
				description: body.value.description,
				...(body.value.category !== undefined
					? { category: body.value.category }
					: {}),
				...(body.value.tags !== undefined ? { tags: body.value.tags } : {}),
				platforms: body.value.platforms,
				...(body.value.compatibility !== undefined
					? { compatibility: body.value.compatibility }
					: {}),
				listing: body.value.listing,
			};
			// An unchanged resend is a no-op: no revision, no consent
			// record, no state write (Issue #1208).
			const unchanged =
				pkg.title === body.value.title &&
				pkg.type === body.value.type &&
				stableJson(pkg.listingPayload) === stableJson(payload);
			if (unchanged) {
				return jsonResponse(200, toPackageRecord(pkg), {
					"cache-control": "no-store",
				});
			}
			const updated: PackageRow = {
				...pkg,
				title: body.value.title,
				type: body.value.type,
				listingPayload: payload,
				canonicalUrl: body.value.listing.canonicalUrl,
				updatedAt: nowIso,
				stateVersion: (pkg.stateVersion ?? 0) + 1,
			};
			if (pkg.status === "published") {
				// A real change to a live listing revises the catalog
				// entry: fresh monotonic revision marker, same optimistic-
				// concurrency commit point as every other transition.
				updated.revision = await deps.packages.allocateRevision(pkg.contentId);
				updated.publishedAt = nowIso;
			}
			// The listing commit and its consent audit are one atomic
			// batch (Issue #1210): a published correction can never land
			// without the record, and a lost race writes neither side.
			const committed = await deps.packages.savePackageWithConsentIfCurrent(
				updated,
				pkg.stateVersion ?? 0,
				pkg.status === "published" ? consentRecordFor(updated, nowIso) : null,
			);
			if (!committed) {
				fail(
					409,
					"conflict",
					"Package changed concurrently; retry the operation.",
				);
			}
			return jsonResponse(200, toPackageRecord(updated), {
				"cache-control": "no-store",
			});
		}

		// PUT /publisher/v1/packages/{id}/version — the explicit work
		// version operation for external listings (Issue #1208). A strict
		// SemVer increase over the published baseline is an ordinary
		// update; anything else (regression, clearing to unknown) is a
		// correction that requires a recorded reason. Both bump the
		// catalog revision on published listings — the public projection
		// (e.g. version-tagged announcements) can change.
		if (
			request.method === "PUT" &&
			segments.length === 5 &&
			action === "version"
		) {
			const { principal, pkg } = await getOwnedPackage(
				deps,
				request,
				packageId,
			);
			if (pkg.status === "revoked") {
				fail(409, "conflict", "Revoked packages cannot be modified.");
			}
			if (!pkg.listingPayload) {
				fail(409, "conflict", "Package is not an external listing.");
			}
			requireListingPermission(principal);
			const body = validateListingVersionRequest(await readJsonBody(request));
			if (!body.ok) {
				fail(400, "invalid_parameter", body.message);
			}
			if (pkg.revision !== undefined) {
				if (body.value.expectedRevision === undefined) {
					fail(
						400,
						"invalid_parameter",
						"expectedRevision is required for a published listing.",
					);
				}
				if (body.value.expectedRevision !== pkg.revision) {
					fail(
						409,
						"conflict",
						"Listing changed since it was loaded; reload and retry.",
					);
				}
			}
			const target = body.value.version;
			const current = pkg.version === UNKNOWN_WORK_VERSION ? null : pkg.version;
			const targetKnown = target;
			if (targetKnown === current) {
				// Same-version resend is a no-op: no revision, no consent.
				return jsonResponse(200, toPackageRecord(pkg), {
					"cache-control": "no-store",
				});
			}
			const baseline = pkg.publishedVersion;
			const baselineKnown =
				baseline !== undefined && baseline !== UNKNOWN_WORK_VERSION
					? baseline
					: null;
			// A strict SemVer increase over the published baseline (or the
			// first known version after an unknown one) is an ordinary
			// update. Drafts have no published baseline, so any explicit
			// set is an update there too.
			const monotonic =
				targetKnown !== null &&
				(baselineKnown === null ||
					compareSemver(targetKnown, baselineKnown) > 0);
			let kind: "update" | "correction";
			if (pkg.status === "published" && !monotonic) {
				// Regression or clearing to unknown on a live listing is
				// an error correction, not a normal update — the basis is
				// recorded on the consent record.
				if (body.value.correction === undefined) {
					fail(
						409,
						"conflict",
						"A non-increasing version change is a correction and requires correction.reason.",
					);
				}
				kind = "correction";
			} else {
				kind = body.value.correction !== undefined ? "correction" : "update";
			}
			const nowIso = deps.now().toISOString();
			const stored = targetKnown ?? UNKNOWN_WORK_VERSION;
			const updated: PackageRow = {
				...pkg,
				version: stored,
				updatedAt: nowIso,
				stateVersion: (pkg.stateVersion ?? 0) + 1,
			};
			if (pkg.status === "published") {
				updated.revision = await deps.packages.allocateRevision(pkg.contentId);
				updated.publishedVersion = stored;
				updated.publishedAt = nowIso;
			}
			// Version change and its consent/versionChange audit commit
			// atomically (Issue #1210): the public version can never move
			// without the record explaining it, and a failed audit write
			// leaves the previous version and revision untouched.
			const committed = await deps.packages.savePackageWithConsentIfCurrent(
				updated,
				pkg.stateVersion ?? 0,
				pkg.status === "published"
					? consentRecordFor(updated, nowIso, {
							from: current,
							to: targetKnown,
							kind,
							...(body.value.correction !== undefined
								? { reason: body.value.correction.reason }
								: {}),
						})
					: null,
			);
			if (!committed) {
				fail(
					409,
					"conflict",
					"Package changed concurrently; retry the operation.",
				);
			}
			return jsonResponse(200, toPackageRecord(updated), {
				"cache-control": "no-store",
			});
		}

		if (
			request.method === "GET" &&
			segments.length === 5 &&
			action === "archive-manifest"
		) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			if (
				pkg.status !== "published" ||
				pkg.source?.kind === "github-release" ||
				!pkg.manifest
			) {
				fail(404, "content_not_found", "Published ZIP manifest not found.");
			}
			return jsonResponse(200, pkg.manifest, { "cache-control": "no-store" });
		}

		// PUT /publisher/v1/packages/{id}/archive
		if (
			request.method === "PUT" &&
			segments.length === 5 &&
			action === "archive"
		) {
			const { pkg } = await getOwnedPackage(deps, request, packageId);
			requireArchivePackage(pkg);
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
			if (pkg.listingPayload) requireListingPermission(principal);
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
			requireArchivePackage(pkg);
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
					{
						fetchImpl: deps.fetchImpl,
						apiBase: deps.githubApiBase,
						app: deps.config.githubApp,
					},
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
				stateVersion: (pkg.stateVersion ?? 0) + 1,
			};
			// Conditional commit: a concurrent revoke or publish must not
			// be overwritten by this stale snapshot (Issue #1036).
			const committed = await deps.packages.savePackageIfCurrent(
				registered,
				pkg.stateVersion ?? 0,
			);
			if (!committed) {
				fail(
					409,
					"conflict",
					"Package changed concurrently; retry the operation.",
				);
			}
			const synced = await syncGitHubRelease(deps, registered, release, source);
			return jsonResponse(200, {
				...toPackageRecord(synced.pkg),
				archiveCleanup: synced.archiveCleanup,
			});
		}
	}

	// POST /publisher/v1/moderation/packages/{id}/hold — admin operator
	// hold (Issue #1188). Temporary and reversible: held published rows
	// leave the public catalog until restored. NOT the terminal revoke.
	if (
		request.method === "POST" &&
		segments.length === 6 &&
		segments[2] === "moderation" &&
		segments[3] === "packages" &&
		(segments[5] === "hold" || segments[5] === "restore")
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
		if (pkg.status === "revoked") {
			fail(409, "conflict", "Revoked packages cannot be held.");
		}
		const holding = segments[5] === "hold";
		if (holding === Boolean(pkg.held)) {
			// Idempotent: already in the requested hold state.
			return jsonResponse(200, toPackageRecord(pkg));
		}
		let reason: string | undefined;
		if (holding) {
			const body = validatePackageHoldRequest(await readJsonBody(request));
			if (!body.ok) {
				fail(400, "invalid_parameter", body.message);
			}
			reason = body.value.reason;
		}
		const nowIso = deps.now().toISOString();
		const updated: PackageRow = {
			...pkg,
			held: holding,
			holdReason: holding ? reason : undefined,
			updatedAt: nowIso,
			stateVersion: (pkg.stateVersion ?? 0) + 1,
		};
		const committed = await deps.packages.savePackageIfCurrent(
			updated,
			pkg.stateVersion ?? 0,
		);
		if (!committed) {
			fail(
				409,
				"conflict",
				"Package changed concurrently; retry the operation.",
			);
		}
		return jsonResponse(200, toPackageRecord(updated));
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
