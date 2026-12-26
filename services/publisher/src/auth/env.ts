import { createD1AuthStore, type D1DatabaseLike } from "./d1/store";
import { type AuthHandlerOptions, createAuthHandler } from "./handler";
import type { GitHubOAuthConfig } from "./oauth/github";
import type { GoogleOAuthConfig } from "./oauth/google";
import type { AuthStore } from "./oauth/store";

/**
 * Environment binding for the publisher auth service. Secret values
 * (`GITHUB_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_CLIENT_SECRET`) come from
 * the deployment secret manager (Infisical) and are never committed;
 * `.env.example` documents the names. `TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS`
 * and `TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS` are the only way `role=admin`
 * is assigned — per-provider allowlists re-evaluated on every login, and
 * a Google subject never inherits GitHub admin rights (Issue #1060).
 */
export interface AuthServiceEnv {
	DB?: D1DatabaseLike;
	GITHUB_OAUTH_CLIENT_ID?: string;
	GITHUB_OAUTH_CLIENT_SECRET?: string;
	GITHUB_OAUTH_REDIRECT_URI?: string;
	TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS?: string;
	GOOGLE_OAUTH_CLIENT_ID?: string;
	GOOGLE_OAUTH_CLIENT_SECRET?: string;
	GOOGLE_OAUTH_REDIRECT_URI?: string;
	TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS?: string;
}

/** Parse the admin allowlist env value into a set of GitHub user ids. */
export function parseAdminGithubUserIds(
	raw: string | undefined,
): ReadonlySet<number> | undefined {
	if (!raw) return undefined;
	const ids = new Set<number>();
	for (const part of raw.split(",")) {
		const trimmed = part.trim();
		if (trimmed.length === 0) continue;
		const id = Number(trimmed);
		if (Number.isInteger(id) && id >= 1) {
			ids.add(id);
		}
	}
	return ids.size > 0 ? ids : undefined;
}

/** Parse the admin allowlist env value into a set of Google `sub` values. */
export function parseAdminGoogleSubjects(
	raw: string | undefined,
): ReadonlySet<string> | undefined {
	if (!raw) return undefined;
	const subjects = new Set<string>();
	for (const part of raw.split(",")) {
		const trimmed = part.trim();
		if (trimmed.length > 0 && trimmed.length <= 255) {
			subjects.add(trimmed);
		}
	}
	return subjects.size > 0 ? subjects : undefined;
}

/** Build OAuth config from env, or `undefined` when unconfigured. */
export function oauthConfigFromEnv(
	env: AuthServiceEnv,
): GitHubOAuthConfig | undefined {
	const clientId = env.GITHUB_OAUTH_CLIENT_ID?.trim();
	const clientSecret = env.GITHUB_OAUTH_CLIENT_SECRET?.trim();
	if (!clientId || !clientSecret) return undefined;
	const config: GitHubOAuthConfig = { clientId, clientSecret };
	const redirectUri = env.GITHUB_OAUTH_REDIRECT_URI?.trim();
	if (redirectUri) config.redirectUri = redirectUri;
	const adminIds = parseAdminGithubUserIds(
		env.TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS,
	);
	if (adminIds) config.adminGithubUserIds = adminIds;
	return config;
}

/** Build the Google OIDC config from env, or `undefined` when unconfigured. */
export function googleOAuthConfigFromEnv(
	env: AuthServiceEnv,
): GoogleOAuthConfig | undefined {
	const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
	const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
	if (!clientId || !clientSecret) return undefined;
	const config: GoogleOAuthConfig = { clientId, clientSecret };
	const redirectUri = env.GOOGLE_OAUTH_REDIRECT_URI?.trim();
	if (redirectUri) config.redirectUri = redirectUri;
	const adminSubjects = parseAdminGoogleSubjects(
		env.TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS,
	);
	if (adminSubjects) config.adminGoogleSubjects = adminSubjects;
	return config;
}

export interface AuthHandlerFromEnvDeps {
	/** Override the store (tests inject the in-memory implementation). */
	store?: AuthStore;
	fetchImpl?: typeof fetch;
	now?: () => Date;
}

/**
 * Compose the auth handler from a Worker-style env binding. When `DB` is
 * absent every `/auth/v1/*` route fails soft with
 * `503 service_unavailable`; paths outside `/auth/v1` still return `null`
 * for the composer to delegate.
 */
export function createAuthHandlerFromEnv(
	env: AuthServiceEnv,
	deps: AuthHandlerFromEnvDeps = {},
): (request: Request) => Promise<Response | null> {
	const store = deps.store ?? (env.DB ? createD1AuthStore(env.DB) : undefined);
	if (!store) {
		return createUnavailableHandler();
	}
	const options: AuthHandlerOptions = {
		store,
		oauth: oauthConfigFromEnv(env),
		google: googleOAuthConfigFromEnv(env),
		fetchImpl: deps.fetchImpl,
		now: deps.now,
	};
	return createAuthHandler(options);
}

function createUnavailableHandler(): (
	request: Request,
) => Promise<Response | null> {
	return async (request: Request): Promise<Response | null> => {
		const url = new URL(request.url);
		const segments = url.pathname.split("/").filter((s) => s.length > 0);
		if (segments[0] !== "auth" || segments[1] !== "v1") {
			return null;
		}
		return new Response(
			JSON.stringify({
				error: {
					code: "service_unavailable",
					message: "Auth storage is not configured on this deployment.",
				},
			}),
			{
				status: 503,
				headers: {
					"content-type": "application/json; charset=utf-8",
					"cache-control": "no-store",
				},
			},
		);
	};
}
