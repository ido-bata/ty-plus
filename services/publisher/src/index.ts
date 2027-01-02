/**
 * Public surface of `@ty-plus/publisher` — the dynamic publishing plane
 * from ADR-0009: the `/auth/v1` authentication plane (Issue #1003), the
 * `/publisher/v1` + `/webhooks/github` write surface, and the community
 * `/catalog/v1` + `/assets/*` read projection (Issue #1004).
 */

import type { CatalogAssetStore } from "@ty-plus/catalog";
import {
	createR2AssetStore,
	type R2BucketLike,
} from "@ty-plus/catalog/adapters/asset-store";
import { SqlCatalogRepo } from "@ty-plus/catalog/adapters/catalog-repo";
import { SqlPackageRepo } from "@ty-plus/catalog/adapters/package-repo";
import {
	createS3AssetStore,
	type S3AssetStoreConfig,
} from "@ty-plus/catalog/adapters/s3";
import { d1Executor, type SqlExecutor } from "@ty-plus/catalog/adapters/sql";
import { createD1AuthStore, type D1DatabaseLike } from "./auth/d1/store";
import {
	type AuthHandlerFromEnvDeps,
	type AuthServiceEnv,
	createAuthHandlerFromEnv,
	oauthConfigFromEnv,
	parseAdminGithubUserIds,
	parseAdminGoogleSubjects,
} from "./auth/env";
import {
	createPublisherHandler,
	type PublisherConfig,
	type PublisherDeps,
} from "./handler";
import {
	createOfficialCatalogUpstream,
	type OfficialCatalogUpstream,
} from "./official/catalog";

export {
	createD1AuthStore,
	type D1DatabaseLike,
	type D1PreparedStatement,
	type D1Result,
} from "./auth/d1/store";
export {
	type AuthHandlerFromEnvDeps,
	type AuthServiceEnv,
	createAuthHandlerFromEnv,
	googleOAuthConfigFromEnv,
	oauthConfigFromEnv,
	parseAdminGithubUserIds,
	parseAdminGoogleSubjects,
} from "./auth/env";
export {
	type AuthHandlerOptions,
	createAuthHandler,
	resolveSessionPrincipal,
	SESSION_COOKIE_MAX_AGE_SECONDS,
	SESSION_COOKIE_NAME,
	sanitizeReturnTo,
} from "./auth/handler";
export {
	type AdminRolePolicy,
	canAccessCreatorResource,
	canMutateAsOwnerOrAdmin,
	resolveProfileTarget,
	roleForPrincipal,
} from "./auth/oauth/authorization";
export {
	DEFAULT_OAUTH_STATE_TTL_MS,
	DEFAULT_SESSION_TTL_MS,
	OAuthAuthenticationError,
	type OAuthClient,
	OAuthStateError,
	OAuthUpstreamError,
} from "./auth/oauth/client";
export { randomToken, sha256Hex } from "./auth/oauth/crypto";
export {
	createGitHubOAuthClient,
	creatorIdForGithubUser,
	type GitHubOAuthClient,
	type GitHubOAuthConfig,
	roleForGithubUser,
} from "./auth/oauth/github";
export {
	createGoogleOAuthClient,
	creatorIdForGoogleSubject,
	type GoogleOAuthClient,
	type GoogleOAuthConfig,
	roleForGoogleSubject,
} from "./auth/oauth/google";
export { createMemoryAuthStore } from "./auth/oauth/memory-store";
export type {
	AuthStore,
	CreatorProfile,
	CreatorProfilePatch,
	CreatorProfileStatus,
	OAuthStateRecord,
} from "./auth/oauth/store";

export { createUnifiedCatalogHandler } from "./catalog-read";
export {
	createPublisherHandler,
	type PublisherConfig,
	type PublisherDeps,
} from "./handler";
export {
	downloadReleaseAsset,
	fetchGitHubRelease,
	GitHubIngestError,
	isValidRepoSlug,
	parseReleaseWebhook,
	selectZipAsset,
} from "./ingest/github";
export {
	ManifestValidationError,
	validateTyPlusManifest,
} from "./ingest/manifest";
export { inspectZip, ZIP_LIMITS, ZipValidationError } from "./ingest/zip";
export {
	createOfficialCatalogUpstream,
	type OfficialCatalogUpstream,
	type OfficialCatalogUpstreamOptions,
} from "./official/catalog";
export { compareSemver, parseSemver } from "./semver";
export {
	validateGitHubSourceRequest,
	validatePackageCreateRequest,
	validateReportCreateRequest,
} from "./validation";

/**
 * Cloudflare bindings the publisher Worker expects. `DB` is the shared
 * D1 database for the auth plane (`auth_*` tables, migration 0001) and
 * the dynamic catalog plane (`packages` / `reports`, migration 0002).
 * Archive bytes live in `ARCHIVES` (R2 binding) when present, otherwise
 * in any S3-compatible store configured through the `ASSET_S3_*`
 * variables (Backblaze B2 is the deployed backend — Issue #1019).
 * `OFFICIAL_CATALOG_ORIGIN` points at the official Git-managed catalog
 * Worker's origin; the unified `/catalog/v1` face merges it with the D1
 * projection (Issue #1023). When absent every catalog read fails closed
 * with `503 service_unavailable` rather than serving a partial set.
 */
export interface PublisherWorkerEnv extends AuthServiceEnv {
	DB: D1DatabaseLike;
	OFFICIAL_CATALOG_ORIGIN?: string;
	ARCHIVES?: R2BucketLike;
	ASSET_S3_ENDPOINT?: string;
	ASSET_S3_REGION?: string;
	ASSET_S3_BUCKET?: string;
	ASSET_S3_ACCESS_KEY_ID?: string;
	ASSET_S3_SECRET_ACCESS_KEY?: string;
	GITHUB_WEBHOOK_SECRET: string;
}

const S3_ENV_KEYS = [
	"ASSET_S3_ENDPOINT",
	"ASSET_S3_REGION",
	"ASSET_S3_BUCKET",
	"ASSET_S3_ACCESS_KEY_ID",
	"ASSET_S3_SECRET_ACCESS_KEY",
] as const;

/**
 * Resolve the S3-compatible asset backend from Worker env, or `null`
 * when any `ASSET_S3_*` value is missing. The worker entry uses this to
 * fail closed (503) instead of constructing a half-configured store.
 */
export function s3AssetStoreConfigFromEnv(
	env: PublisherWorkerEnv,
): S3AssetStoreConfig | null {
	const values = S3_ENV_KEYS.map((key) => env[key]?.trim() ?? "");
	if (values.some((value) => value.length === 0)) {
		return null;
	}
	const [endpoint, region, bucket, accessKeyId, secretAccessKey] = values;
	return { endpoint, region, bucket, accessKeyId, secretAccessKey };
}

export interface PublisherHandlerFromEnvOptions {
	fetchImpl?: typeof fetch;
	now?: () => Date;
	/** Forwarded to the auth handler (tests inject the in-memory store). */
	auth?: AuthHandlerFromEnvDeps;
}

/**
 * Build the composed request handler from Worker bindings + secrets.
 * Serves `/auth/v1` (delegated to the #1003 auth handler), `/publisher/v1`,
 * `/webhooks/github`, and the dynamic `/catalog/v1` + `/assets/*` face on
 * one origin. Secrets are server-side only (Infisical-managed per
 * ADR-0009); nothing here is exposed to clients.
 */
export function createPublisherHandlerFromEnv(
	env: PublisherWorkerEnv,
	options: PublisherHandlerFromEnvOptions = {},
): (request: Request) => Promise<Response> {
	const sql: SqlExecutor = d1Executor(env.DB);
	const packages = new SqlPackageRepo(sql);
	const catalog = new SqlCatalogRepo(sql);
	// R2 binding wins when present; otherwise fall back to the S3-compatible
	// backend (B2). worker-entry fails closed before reaching this point when
	// neither is configured, so the fallback config is always complete here.
	const s3Config = s3AssetStoreConfigFromEnv(env);
	if (!env.ARCHIVES && !s3Config) {
		throw new Error(
			"PublisherWorkerEnv has neither ARCHIVES nor a complete ASSET_S3_* configuration",
		);
	}
	const assets: CatalogAssetStore = env.ARCHIVES
		? createR2AssetStore(env.ARCHIVES)
		: createS3AssetStore(s3Config as S3AssetStoreConfig);
	const fetchImpl = options.fetchImpl ?? fetch;
	const now = options.now ?? (() => new Date());
	const authStore = options.auth?.store ?? createD1AuthStore(env.DB);
	const authHandler = createAuthHandlerFromEnv(env, {
		...options.auth,
		store: authStore,
		fetchImpl,
		now,
	});
	const config: PublisherConfig = {
		githubWebhookSecret: env.GITHUB_WEBHOOK_SECRET,
		githubApp: oauthConfigFromEnv(env),
	};
	const officialCatalog: OfficialCatalogUpstream =
		createOfficialCatalogUpstream({
			origin: env.OFFICIAL_CATALOG_ORIGIN,
			fetchImpl,
		});
	const deps: PublisherDeps = {
		packages,
		catalog,
		officialCatalog,
		assets,
		authStore,
		authHandler,
		// Same live allowlists the auth plane enforces at login — applied
		// per request so allowlist removal revokes admin immediately.
		rolePolicy: {
			adminGithubUserIds: parseAdminGithubUserIds(
				env.TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS,
			),
			adminGoogleSubjects: parseAdminGoogleSubjects(
				env.TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS,
			),
		},
		config,
		fetchImpl,
		now,
	};
	return createPublisherHandler(deps);
}
