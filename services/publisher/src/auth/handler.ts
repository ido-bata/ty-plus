import type {
	AuthErrorCode,
	AuthSessionResponse,
	CreatorPrincipal,
} from "@ty-plus/catalog";

import {
	type AdminRolePolicy,
	canAccessCreatorResource,
	roleForPrincipal,
} from "./oauth/authorization";
import {
	DEFAULT_OAUTH_STATE_TTL_MS,
	DEFAULT_SESSION_TTL_MS,
	OAuthAuthenticationError,
	type OAuthClient,
	OAuthStateError,
	OAuthUpstreamError,
} from "./oauth/client";
import { randomToken, sha256Hex } from "./oauth/crypto";
import {
	createGitHubOAuthClient,
	type GitHubOAuthConfig,
} from "./oauth/github";
import {
	createGoogleOAuthClient,
	type GoogleOAuthConfig,
} from "./oauth/google";
import type {
	AuthStore,
	CreatorProfile,
	CreatorProfilePatch,
} from "./oauth/store";

/**
 * Fetch-style router for the `/auth/v1/*` surface (ADR-0009 contract 3,
 * Issue #1003).
 *
 * Routes (contract-frozen names first, Issue #1003 aliases noted):
 *   GET  /auth/v1/github/start?returnTo=<path>   -> 302 GitHub authorize URL
 *   GET  /auth/v1/github/callback?code&state     -> 302 returnTo + Set-Cookie
 *   GET  /auth/v1/google/start?returnTo=<path>   -> 302 Google authorize URL
 *   GET  /auth/v1/google/callback?code&state     -> 302 returnTo + Set-Cookie
 *   GET  /auth/v1/session                        -> 200 {principal} / 401
 *   GET  /auth/v1/me                             -> same as /session (#1003)
 *   POST /auth/v1/logout                         -> 204, session revoked
 *   GET  /auth/v1/profile[?creatorId=]           -> 200 {profile}
 *   PUT  /auth/v1/profile                        -> 200 {profile} (self only)
 *   POST /auth/v1/profile/revoke                 -> 200 {profile} (owner/admin)
 *
 * The handler returns `null` for any path outside `/auth/v1/` so a service
 * composer can delegate other surfaces (`/catalog/v1`, `/publisher/v1`)
 * without this module interfering — unauthenticated public reads are never
 * gated here.
 *
 * Error mapping: the auth-error envelope has no generic `invalid_parameter`
 * code, so client-state violations on the JSON surface (bad `returnTo`,
 * missing params, unknown route/method, malformed profile payloads, edits
 * to a withdrawn profile) use `400/404/405 invalid_state`. The OAuth
 * callback is browser-facing, so its failures redirect to the resolved
 * `returnTo` (or `/dashboard`) with an `auth_error` query parameter the
 * web UI renders — upstream provider failures map to `service_unavailable`,
 * rejected credentials to `unauthenticated`, authorization failures to
 * `forbidden`, and user-cancelled consent to `cancelled`.
 */

export const SESSION_COOKIE_NAME = "ty_plus_session";
export const SESSION_COOKIE_MAX_AGE_SECONDS = DEFAULT_SESSION_TTL_MS / 1000;

export interface AuthHandlerOptions {
	store: AuthStore;
	/**
	 * GitHub OAuth relying-party config. When absent (or when `clientId` /
	 * `clientSecret` are empty) the `/auth/v1/github/*` routes answer
	 * `503 service_unavailable` while session/profile routes keep working.
	 */
	oauth?: GitHubOAuthConfig;
	/**
	 * Google OIDC relying-party config (Issue #1060). Same fail-soft
	 * semantics as `oauth` for the `/auth/v1/google/*` routes.
	 */
	google?: GoogleOAuthConfig;
	fetchImpl?: typeof fetch;
	now?: () => Date;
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
			"cache-control": "no-store",
			...extraHeaders,
		},
	});
}

function authError(
	status: number,
	code: AuthErrorCode,
	message: string,
): Response {
	return jsonResponse(status, { error: { code, message } });
}

function redirectResponse(
	location: string,
	cookies: readonly string[] = [],
): Response {
	const headers = new Headers({ location, "cache-control": "no-store" });
	for (const cookie of cookies) headers.append("set-cookie", cookie);
	return new Response(null, {
		status: 302,
		headers,
	});
}

function authCookie(
	name: string,
	token: string,
	maxAgeSeconds: number,
): string {
	return [
		`${name}=${token}`,
		"Path=/",
		"HttpOnly",
		"Secure",
		"SameSite=Lax",
		`Max-Age=${maxAgeSeconds}`,
	].join("; ");
}

type OAuthProvider = "github" | "google";

function oauthCookieName(provider: OAuthProvider): string {
	return `__Host-ty_plus_oauth_${provider}`;
}

function oauthStateHash(
	provider: OAuthProvider,
	state: string,
	binding: string,
) {
	return sha256Hex(`oauth-state:v1:${provider}:${state}:${binding}`);
}

function isAuthToken(value: string): boolean {
	return value.length <= 128 && /^[A-Za-z0-9_-]+$/.test(value);
}

function readAuthCookie(request: Request, cookieName: string): string | null {
	const header = request.headers.get("cookie");
	if (!header) return null;
	for (const part of header.split(";")) {
		const eq = part.indexOf("=");
		if (eq === -1) continue;
		const name = part.slice(0, eq).trim();
		if (name !== cookieName) continue;
		const value = part.slice(eq + 1).trim();
		// base64url tokens never contain whitespace or ';'; anything else is
		// treated as absent rather than hashed into a lookup.
		return isAuthToken(value) ? value : null;
	}
	return null;
}

/**
 * `returnTo` must be a same-origin relative path (ADR-0009): a single
 * leading `/`, never `//host`, and free of characters that could break out
 * of the `Location` header or be reinterpreted as a different origin.
 */
export function sanitizeReturnTo(raw: string | null): string | null {
	if (raw === null) return "/";
	if (raw.length === 0 || raw.length > 2048) return null;
	if (!raw.startsWith("/") || raw.startsWith("//")) return null;
	// Reject backslashes (some browsers normalize `\` to `/`, enabling
	// `/<backslash>/<backslash>host` open redirects) and control characters.
	for (const char of raw) {
		const code = char.codePointAt(0) ?? 0;
		if (char === "\\" || code < 0x20 || code === 0x7f) return null;
	}
	return raw;
}

const PROFILE_DISPLAY_NAME_MAX = 100;
const PROFILE_BIO_MAX = 2000;
const PROFILE_WEBSITE_MAX = 500;

interface ParsedProfilePatch {
	displayName?: unknown;
	bio?: unknown;
	website?: unknown;
}

function parseProfilePatch(body: unknown): CreatorProfilePatch | null {
	if (typeof body !== "object" || body === null) return null;
	const candidate = body as ParsedProfilePatch;
	if (typeof candidate.displayName !== "string") return null;
	const displayName = candidate.displayName.trim();
	if (
		displayName.length === 0 ||
		displayName.length > PROFILE_DISPLAY_NAME_MAX
	) {
		return null;
	}
	const patch: CreatorProfilePatch = { displayName };
	if (candidate.bio !== undefined) {
		if (
			typeof candidate.bio !== "string" ||
			candidate.bio.length > PROFILE_BIO_MAX
		) {
			return null;
		}
		patch.bio = candidate.bio;
	}
	if (candidate.website !== undefined) {
		if (
			typeof candidate.website !== "string" ||
			candidate.website.length > PROFILE_WEBSITE_MAX
		) {
			return null;
		}
		try {
			const url = new URL(candidate.website);
			if (url.protocol !== "https:" && url.protocol !== "http:") {
				return null;
			}
		} catch {
			return null;
		}
		patch.website = candidate.website;
	}
	return patch;
}

function profileResponse(profile: CreatorProfile | null): Response {
	return jsonResponse(200, { profile });
}

/**
 * Resolve the session cookie on `request` to its current principal via
 * the {@link AuthStore} port. Shared with sibling surfaces (`/publisher/v1`,
 * `/webhooks/github` consumers) so every authenticated route applies the
 * same cookie parsing, hashing, and expiry semantics. Returns `null` for
 * missing, malformed, expired, or revoked sessions.
 */
export async function resolveSessionPrincipal(
	request: Request,
	store: AuthStore,
	now: () => Date,
	rolePolicy?: AdminRolePolicy,
): Promise<CreatorPrincipal | null> {
	const token = readAuthCookie(request, SESSION_COOKIE_NAME);
	if (!token) {
		return null;
	}
	const tokenHash = await sha256Hex(token);
	const principal = await store.getSessionPrincipal(
		tokenHash,
		now().toISOString(),
	);
	if (!principal || !rolePolicy) {
		return principal;
	}
	// The stored role is a login-time snapshot; the live allowlists are
	// the authorization-time truth (allowlist removal must not wait for
	// re-login or session expiry).
	return { ...principal, role: roleForPrincipal(principal, rolePolicy) };
}

export function createAuthHandler(
	options: AuthHandlerOptions,
): (request: Request) => Promise<Response | null> {
	const { store } = options;
	const now = options.now ?? (() => new Date());
	const clients: Partial<Record<OAuthProvider, OAuthClient>> = {};
	if (
		options.oauth &&
		options.oauth.clientId.length > 0 &&
		options.oauth.clientSecret.length > 0
	) {
		clients.github = createGitHubOAuthClient(
			options.oauth,
			store,
			options.fetchImpl,
		);
	}
	if (
		options.google &&
		options.google.clientId.length > 0 &&
		options.google.clientSecret.length > 0
	) {
		clients.google = createGoogleOAuthClient(
			options.google,
			store,
			options.fetchImpl,
		);
	}

	const rolePolicy: AdminRolePolicy = {
		adminGithubUserIds: options.oauth?.adminGithubUserIds,
		adminGoogleSubjects: options.google?.adminGoogleSubjects,
	};

	async function requirePrincipal(
		request: Request,
	): Promise<CreatorPrincipal | Response> {
		const principal = await resolveSessionPrincipal(
			request,
			store,
			now,
			rolePolicy,
		);
		if (!principal) {
			return authError(401, "unauthenticated", "No valid session.");
		}
		return principal;
	}

	async function oauthUnavailable(provider: string): Promise<Response> {
		return authError(
			503,
			"service_unavailable",
			`${provider} sign-in is not configured on this deployment.`,
		);
	}

	/**
	 * Browser-facing OAuth failures land back on `returnTo` (or the
	 * dashboard) with an `auth_error` code the web UI translates. `code`
	 * is one of the small UI-facing set: `cancelled`, `invalid_state`,
	 * `unauthenticated`, `service_unavailable`, `failed`.
	 */
	function authErrorRedirect(
		returnTo: string | null,
		code: string,
		cookies?: readonly string[],
	): Response {
		// No recoverable destination (e.g. unknown/forged state) lands on
		// the dashboard sign-in surface rather than the site root.
		const base =
			returnTo === null
				? "/dashboard"
				: (sanitizeReturnTo(returnTo) ?? "/dashboard");
		const url = new URL(base, "https://ty-plus.invalid");
		url.searchParams.set("auth_error", code);
		return redirectResponse(`${url.pathname}${url.search}${url.hash}`, cookies);
	}

	function oauthErrorCode(error: unknown): string {
		if (error instanceof OAuthStateError) return "invalid_state";
		if (error instanceof OAuthAuthenticationError) return "unauthenticated";
		if (error instanceof OAuthUpstreamError) return "service_unavailable";
		return "failed";
	}

	function oauthConfig(provider: OAuthProvider) {
		return provider === "github" ? options.oauth : options.google;
	}

	function oauthRedirectUri(provider: OAuthProvider, url: URL) {
		return (
			oauthConfig(provider)?.redirectUri ??
			`${url.origin}/auth/v1/${provider}/callback`
		);
	}

	async function handleOAuthStart(
		provider: OAuthProvider,
		url: URL,
	): Promise<Response> {
		const client = clients[provider];
		if (!client) return oauthUnavailable(provider);
		const returnTo = sanitizeReturnTo(url.searchParams.get("returnTo"));
		if (returnTo === null) {
			return authError(
				400,
				"invalid_state",
				"returnTo must be a same-origin relative path.",
			);
		}
		const state = randomToken();
		const binding = randomToken();
		const ttlMs =
			oauthConfig(provider)?.stateTtlMs ?? DEFAULT_OAUTH_STATE_TTL_MS;
		const expiresAt = new Date(now().getTime() + ttlMs).toISOString();
		const authorizeUrl = await client.beginLogin({
			state,
			stateHash: await oauthStateHash(provider, state, binding),
			returnTo,
			redirectUri: oauthRedirectUri(provider, url),
			expiresAt,
		});
		return redirectResponse(authorizeUrl, [
			authCookie(oauthCookieName(provider), binding, Math.ceil(ttlMs / 1000)),
		]);
	}

	async function handleOAuthCallback(
		provider: OAuthProvider,
		url: URL,
		request: Request,
	): Promise<Response> {
		const client = clients[provider];
		if (!client) return oauthUnavailable(provider);

		const providerError = url.searchParams.get("error");
		const code = url.searchParams.get("code");
		const state = url.searchParams.get("state");
		const cookieName = oauthCookieName(provider);
		const binding = readAuthCookie(request, cookieName);
		if (
			!state ||
			!isAuthToken(state) ||
			!binding ||
			(!code && providerError === null)
		) {
			return authErrorRedirect(null, "invalid_state");
		}
		const callbackTime = now();
		const record = await store.consumeOAuthState(
			await oauthStateHash(provider, state, binding),
			callbackTime.toISOString(),
		);
		if (record?.provider !== provider) {
			return authErrorRedirect(null, "invalid_state");
		}
		// Only the matching flow can clear its cookie. An older tab must
		// leave the most recent start for this provider intact.
		const clearBinding = authCookie(cookieName, "", 0);
		if (!code || providerError !== null) {
			const errorCode =
				providerError === "access_denied" ? "cancelled" : "failed";
			return authErrorRedirect(record.returnTo, errorCode, [clearBinding]);
		}
		try {
			const { sessionToken } = await client.completeLogin({
				code,
				record,
				redirectUri: oauthRedirectUri(provider, url),
				now: callbackTime,
			});
			return redirectResponse(record.returnTo, [
				authCookie(
					SESSION_COOKIE_NAME,
					sessionToken,
					SESSION_COOKIE_MAX_AGE_SECONDS,
				),
				clearBinding,
			]);
		} catch (error) {
			return authErrorRedirect(record.returnTo, oauthErrorCode(error), [
				clearBinding,
			]);
		}
	}

	async function handleSession(request: Request): Promise<Response> {
		const result = await requirePrincipal(request);
		if (result instanceof Response) return result;
		const body: AuthSessionResponse = { principal: result };
		return jsonResponse(200, body);
	}

	async function handleLogout(request: Request): Promise<Response> {
		const token = readAuthCookie(request, SESSION_COOKIE_NAME);
		if (token) {
			const tokenHash = await sha256Hex(token);
			await store.revokeSession(tokenHash, now().toISOString());
		}
		return new Response(null, {
			status: 204,
			headers: {
				"set-cookie": authCookie(SESSION_COOKIE_NAME, "", 0),
				"cache-control": "no-store",
			},
		});
	}

	async function handleProfileGet(
		request: Request,
		url: URL,
	): Promise<Response> {
		const result = await requirePrincipal(request);
		if (result instanceof Response) return result;
		const requested = url.searchParams.get("creatorId") ?? undefined;
		const target = requested ?? result.creatorId;
		if (!canAccessCreatorResource(result, target)) {
			return authError(
				403,
				"forbidden",
				"Only the owner or an admin may view this profile.",
			);
		}
		// Cross-creator reads are admin-only; a missing profile is `null`,
		// never an error, so existence is not leaked beyond the guard.
		const profile = await store.getProfile(target);
		return profileResponse(profile);
	}

	async function handleProfilePut(request: Request): Promise<Response> {
		const result = await requirePrincipal(request);
		if (result instanceof Response) return result;
		let body: unknown;
		try {
			body = await request.json();
		} catch {
			return authError(400, "invalid_state", "Request body must be JSON.");
		}
		const patch = parseProfilePatch(body);
		if (!patch) {
			return authError(
				400,
				"invalid_state",
				"Profile requires a non-empty displayName (<=100 chars), optional bio (<=2000) and http(s) website (<=500).",
			);
		}
		const existing = await store.getProfile(result.creatorId);
		if (existing?.status === "withdrawn") {
			return authError(
				403,
				"forbidden",
				"A withdrawn profile cannot be edited.",
			);
		}
		const profile = await store.upsertProfile(
			result.creatorId,
			patch,
			now().toISOString(),
		);
		return profileResponse(profile);
	}

	async function handleProfileRevoke(request: Request): Promise<Response> {
		const result = await requirePrincipal(request);
		if (result instanceof Response) return result;
		let requestedCreatorId: string | undefined;
		const contentType = request.headers.get("content-type") ?? "";
		if (contentType.includes("application/json")) {
			let body: unknown;
			try {
				body = await request.json();
			} catch {
				return authError(400, "invalid_state", "Request body must be JSON.");
			}
			if (typeof body === "object" && body !== null) {
				const candidate = (body as Record<string, unknown>).creatorId;
				if (candidate !== undefined) {
					if (typeof candidate !== "string" || candidate.length === 0) {
						return authError(
							400,
							"invalid_state",
							"creatorId must be a non-empty string.",
						);
					}
					requestedCreatorId = candidate;
				}
			}
		}
		const target = requestedCreatorId ?? result.creatorId;
		// Owner may withdraw only their own profile; admin may withdraw any.
		if (!canAccessCreatorResource(result, target)) {
			return authError(
				403,
				"forbidden",
				"Only the owner or an admin may withdraw this profile.",
			);
		}
		if (target !== result.creatorId) {
			// Admin force-withdraw requires the target account to exist; the
			// profiles FK references auth_creators, so verify first.
			const creator = await store.getCreator(target);
			if (!creator) {
				return authError(400, "invalid_state", "Unknown creator.");
			}
		}
		const profile = await store.withdrawProfile(target, now().toISOString());
		return profileResponse(profile);
	}

	return async (request: Request): Promise<Response | null> => {
		const url = new URL(request.url);
		const segments = url.pathname.split("/").filter((s) => s.length > 0);

		// Only the /auth/v1 surface is claimed; everything else is delegated.
		if (segments[0] !== "auth" || segments[1] !== "v1") {
			return null;
		}

		try {
			const route = segments.slice(2).join("/");
			const method = request.method.toUpperCase();

			if (
				(route === "github/start" || route === "google/start") &&
				method === "GET"
			) {
				return await handleOAuthStart(
					route.split("/")[0] as OAuthProvider,
					url,
				);
			}
			if (
				(route === "github/callback" || route === "google/callback") &&
				method === "GET"
			) {
				return await handleOAuthCallback(
					route.split("/")[0] as OAuthProvider,
					url,
					request,
				);
			}
			if ((route === "session" || route === "me") && method === "GET") {
				return await handleSession(request);
			}
			if (route === "logout" && method === "POST") {
				return await handleLogout(request);
			}
			if (route === "profile" && method === "GET") {
				return await handleProfileGet(request, url);
			}
			if (route === "profile" && method === "PUT") {
				return await handleProfilePut(request);
			}
			if (route === "profile/revoke" && method === "POST") {
				return await handleProfileRevoke(request);
			}

			// Known auth paths with the wrong method, and unknown auth
			// subroutes, are client-state violations on this surface.
			const knownPath =
				route === "github/start" ||
				route === "github/callback" ||
				route === "google/start" ||
				route === "google/callback" ||
				route === "session" ||
				route === "me" ||
				route === "logout" ||
				route === "profile" ||
				route === "profile/revoke";
			if (knownPath) {
				return authError(405, "invalid_state", "Method not allowed.");
			}
			return authError(404, "invalid_state", "Unknown auth route.");
		} catch (error) {
			return authError(
				500,
				"internal_error",
				error instanceof Error ? error.message : "Internal error.",
			);
		}
	};
}
