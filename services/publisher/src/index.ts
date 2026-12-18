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
import { SqlCatalogRepository } from "@ty-plus/catalog/adapters/catalog-repository";
import { SqlPackageRepository } from "@ty-plus/catalog/adapters/package-repository";
import { d1Executor, type SqlExecutor } from "@ty-plus/catalog/adapters/sql";
import { createD1AuthStore, type D1DatabaseLike } from "./auth/d1-store";
import {
	type AuthHandlerFromEnvDeps,
	type AuthServiceEnv,
	createAuthHandlerFromEnv,
} from "./auth/env";
import {
	createPublisherHandler,
	type PublisherConfig,
	type PublisherDeps,
} from "./handler";

export {
	canAccessCreatorResource,
	canMutateAsOwnerOrAdmin,
	resolveProfileTarget,
} from "./auth/authorization";
export { randomToken, sha256Hex } from "./auth/crypto";
export {
	createD1AuthStore,
	type D1DatabaseLike,
	type D1PreparedStatement,
	type D1Result,
} from "./auth/d1-store";
export {
	type AuthHandlerFromEnvDeps,
	type AuthServiceEnv,
	createAuthHandlerFromEnv,
	oauthConfigFromEnv,
	parseAdminGithubUserIds,
} from "./auth/env";
export {
	type AuthHandlerOptions,
	createAuthHandler,
	resolveSessionPrincipal,
	SESSION_COOKIE_MAX_AGE_SECONDS,
	SESSION_COOKIE_NAME,
	sanitizeReturnTo,
} from "./auth/handler";
export { createMemoryAuthStore } from "./auth/memory-store";
export {
	createGitHubOAuthClient,
	creatorIdForGithubUser,
	DEFAULT_OAUTH_STATE_TTL_MS,
	DEFAULT_SESSION_TTL_MS,
	type GitHubOAuthClient,
	type GitHubOAuthConfig,
	OAuthAuthenticationError,
	OAuthStateError,
	OAuthUpstreamError,
	roleForGithubUser,
} from "./auth/oauth";
export type {
	AuthStore,
	CreatorProfile,
	CreatorProfilePatch,
	CreatorProfileStatus,
	OAuthStateRecord,
} from "./auth/store";

export { createDynamicCatalogHandler } from "./catalog-read";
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
export { compareSemver, parseSemver } from "./semver";
export {
	validateGitHubSourceRequest,
	validatePackageCreateRequest,
	validateReportCreateRequest,
} from "./validation";

/**
 * Cloudflare bindings the publisher Worker expects. `DB` is the shared
 * D1 database for the auth plane (`auth_*` tables, migration 0001) and
 * the dynamic catalog plane (`packages` / `reports`, migration 0002);
 * `ARCHIVES` is the R2 bucket holding staging + published archive bytes.
 */
export interface PublisherWorkerEnv extends AuthServiceEnv {
	DB: D1DatabaseLike;
	ARCHIVES: R2BucketLike;
	GITHUB_WEBHOOK_SECRET: string;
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
	const packages = new SqlPackageRepository(sql);
	const catalog = new SqlCatalogRepository(sql);
	const assets: CatalogAssetStore = createR2AssetStore(env.ARCHIVES);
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
	};
	const deps: PublisherDeps = {
		packages,
		catalog,
		assets,
		authStore,
		authHandler,
		config,
		fetchImpl,
		now,
	};
	return createPublisherHandler(deps);
}
