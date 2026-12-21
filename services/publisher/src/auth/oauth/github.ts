import type { CreatorPrincipal, CreatorRole } from "@ty-plus/catalog";

import { randomToken, sha256Hex } from "./crypto";
import type { AuthStore } from "./store";

/**
 * GitHub OAuth relying-party logic for `/auth/v1/github/*` (ADR-0009
 * contract 3). The OAuth client secret and the admin allowlist are
 * server-side configuration only; nothing here is ever shipped to a client.
 *
 * `fetchImpl` and the base URLs are injectable so tests exercise the full
 * flow without network access.
 */

export const GITHUB_AUTHORIZE_PATH = "/login/oauth/authorize";
export const GITHUB_TOKEN_PATH = "/login/oauth/access_token";
export const GITHUB_USER_PATH = "/user";

export const DEFAULT_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const OAUTH_SCOPE = "read:user";

export interface GitHubOAuthConfig {
	clientId: string;
	clientSecret: string;
	/**
	 * OAuth redirect URI registered with the GitHub app. When omitted the
	 * handler derives it per request as
	 * `<origin>/auth/v1/github/callback`.
	 */
	redirectUri?: string;
	/** Server-side admin allowlist: GitHub user ids granted `role=admin`. */
	adminGithubUserIds?: ReadonlySet<number>;
	/** Base URLs are injectable for tests; defaults are github.com. */
	oauthBaseUrl?: string;
	apiBaseUrl?: string;
	stateTtlMs?: number;
	sessionTtlMs?: number;
}

/** Upstream (GitHub) failure — maps to `503 service_unavailable`. */
export class OAuthUpstreamError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OAuthUpstreamError";
	}
}

/**
 * GitHub rejected the authorization (bad/expired code, missing token) —
 * maps to `401 unauthenticated`.
 */
export class OAuthAuthenticationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OAuthAuthenticationError";
	}
}

/**
 * The OAuth `state` value is missing, unknown, expired, or already consumed
 * — maps to `400 invalid_state`.
 */
export class OAuthStateError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OAuthStateError";
	}
}

interface GitHubUser {
	id: number;
	login: string;
}

function isGitHubUser(value: unknown): value is GitHubUser {
	if (typeof value !== "object" || value === null) return false;
	const user = value as Record<string, unknown>;
	return (
		typeof user.id === "number" &&
		Number.isInteger(user.id) &&
		user.id >= 1 &&
		typeof user.login === "string" &&
		user.login.length > 0 &&
		user.login.length <= 100
	);
}

/** `creatorId` is the normalized `github-<githubUserId>` slug (ADR-0009). */
export function creatorIdForGithubUser(githubUserId: number): string {
	return `github-${githubUserId}`;
}

export function roleForGithubUser(
	githubUserId: number,
	adminGithubUserIds: ReadonlySet<number> | undefined,
): CreatorRole {
	return adminGithubUserIds?.has(githubUserId) ? "admin" : "creator";
}

export interface GitHubOAuthClient {
	/** Persist a one-time state and build the GitHub authorize URL. */
	beginLogin(input: {
		state: string;
		returnTo: string;
		redirectUri: string;
		now: Date;
	}): Promise<string>;
	/**
	 * Complete the callback: consume state, exchange the code, fetch the
	 * GitHub user, upsert the creator, and open a session. Returns the
	 * validated `returnTo`, the principal, and the raw session token for
	 * the Set-Cookie header.
	 */
	completeLogin(input: {
		code: string;
		state: string;
		redirectUri: string;
		now: Date;
	}): Promise<{
		returnTo: string;
		principal: CreatorPrincipal;
		sessionToken: string;
	}>;
}

export function createGitHubOAuthClient(
	config: GitHubOAuthConfig,
	store: AuthStore,
	fetchImpl: typeof fetch = fetch,
): GitHubOAuthClient {
	const oauthBase = (config.oauthBaseUrl ?? "https://github.com").replace(
		/\/+$/,
		"",
	);
	const apiBase = (config.apiBaseUrl ?? "https://api.github.com").replace(
		/\/+$/,
		"",
	);
	const stateTtlMs = config.stateTtlMs ?? DEFAULT_OAUTH_STATE_TTL_MS;
	const sessionTtlMs = config.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;

	async function exchangeCodeForToken(
		code: string,
		redirectUri: string,
	): Promise<string> {
		let response: Response;
		try {
			response = await fetchImpl(`${oauthBase}${GITHUB_TOKEN_PATH}`, {
				method: "POST",
				headers: {
					accept: "application/json",
					"content-type": "application/json",
					"user-agent": "ty-plus-publisher",
				},
				body: JSON.stringify({
					client_id: config.clientId,
					client_secret: config.clientSecret,
					code,
					redirect_uri: redirectUri,
				}),
			});
		} catch (error) {
			throw new OAuthUpstreamError(
				`GitHub token endpoint unreachable: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		if (!response.ok) {
			throw new OAuthUpstreamError(
				`GitHub token endpoint returned HTTP ${response.status}.`,
			);
		}
		const body = (await response.json()) as Record<string, unknown>;
		if (typeof body.access_token === "string" && body.access_token.length > 0) {
			return body.access_token;
		}
		const detail =
			typeof body.error_description === "string"
				? body.error_description
				: typeof body.error === "string"
					? body.error
					: "missing access_token";
		throw new OAuthAuthenticationError(
			`GitHub rejected the authorization code: ${detail}.`,
		);
	}

	async function fetchGitHubUser(accessToken: string): Promise<GitHubUser> {
		let response: Response;
		try {
			response = await fetchImpl(`${apiBase}${GITHUB_USER_PATH}`, {
				method: "GET",
				headers: {
					accept: "application/json",
					authorization: `Bearer ${accessToken}`,
					"user-agent": "ty-plus-publisher",
				},
			});
		} catch (error) {
			throw new OAuthUpstreamError(
				`GitHub user endpoint unreachable: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		if (!response.ok) {
			throw new OAuthUpstreamError(
				`GitHub user endpoint returned HTTP ${response.status}.`,
			);
		}
		const body = (await response.json()) as unknown;
		if (!isGitHubUser(body)) {
			throw new OAuthUpstreamError("GitHub user payload is malformed.");
		}
		return body;
	}

	return {
		async beginLogin({ state, returnTo, redirectUri, now }) {
			const expiresAt = new Date(now.getTime() + stateTtlMs).toISOString();
			await store.createOAuthState({
				stateHash: await sha256Hex(state),
				returnTo,
				expiresAt,
			});
			const params = new URLSearchParams({
				client_id: config.clientId,
				redirect_uri: redirectUri,
				scope: OAUTH_SCOPE,
				state,
			});
			return `${oauthBase}${GITHUB_AUTHORIZE_PATH}?${params.toString()}`;
		},

		async completeLogin({ code, state, redirectUri, now }) {
			const stateHash = await sha256Hex(state);
			const record = await store.consumeOAuthState(
				stateHash,
				now.toISOString(),
			);
			if (!record) {
				throw new OAuthStateError(
					"OAuth state is unknown, expired, or already used.",
				);
			}

			const accessToken = await exchangeCodeForToken(code, redirectUri);
			const user = await fetchGitHubUser(accessToken);

			const creatorId = creatorIdForGithubUser(user.id);
			const role = roleForGithubUser(user.id, config.adminGithubUserIds);
			const principal = await store.upsertCreator({
				creatorId,
				githubUserId: user.id,
				handle: user.login,
				role,
				nowIso: now.toISOString(),
			});

			const sessionToken = randomToken();
			const tokenHash = await sha256Hex(sessionToken);
			const expiresAt = new Date(now.getTime() + sessionTtlMs).toISOString();
			await store.createSession({
				tokenHash,
				creatorId: principal.creatorId,
				expiresAt,
				nowIso: now.toISOString(),
			});

			return { returnTo: record.returnTo, principal, sessionToken };
		},
	};
}
