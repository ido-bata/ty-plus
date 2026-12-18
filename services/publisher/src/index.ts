/**
 * Public surface of `@ty-plus/publisher` — currently the `/auth/v1`
 * authentication plane (ADR-0009 contract 3, Issue #1003). Publisher and
 * webhook surfaces are added by their own tickets; this entry only wires
 * what exists today.
 */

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
