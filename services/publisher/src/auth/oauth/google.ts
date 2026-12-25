import type { CreatorRole } from "@ty-plus/catalog";

import {
	attachReturnTo,
	DEFAULT_OAUTH_STATE_TTL_MS,
	DEFAULT_SESSION_TTL_MS,
	OAuthAuthenticationError,
	type OAuthClient,
	OAuthStateError,
	OAuthUpstreamError,
} from "./client";
import {
	base64UrlDecode,
	randomToken,
	sha256Base64Url,
	sha256Hex,
} from "./crypto";
import type { AuthStore } from "./store";

/**
 * Google OpenID Connect relying-party logic for `/auth/v1/google/*`
 * (ADR-0009 contract 3, Issue #1060).
 *
 * Server-side authorization-code flow with PKCE (S256), a browser-bound
 * one-time `state`, and an OIDC `nonce`. The returned `id_token` is
 * verified locally: RS256 signature against Google's JWKS, plus `iss`,
 * `aud`, `exp`, and `nonce` claim checks. Only `sub` (plus `name` for the
 * display handle) is read from the token — `email`/profile data beyond
 * the minimal `openid profile` scope is never requested, stored, or used
 * for identification, merging, or admin grants.
 *
 * `fetchImpl` and the endpoint URLs are injectable so tests exercise the
 * full flow — including JWKS signature verification — without network.
 */

export const GOOGLE_AUTHORIZE_URL =
	"https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

/** Minimal OIDC scopes: identity (`sub`) + display name. No Gmail/Drive/etc. */
export const GOOGLE_OAUTH_SCOPE = "openid profile";

const GOOGLE_ISSUERS = [
	"https://accounts.google.com",
	"accounts.google.com",
] as const;

/** Accepted `sub` shapes; Google subjects are numeric strings. */
const SUBJECT_PATTERN = /^[0-9]{1,128}$/;
const CREATOR_ID_SAFE_PATTERN = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;

export interface GoogleOAuthConfig {
	clientId: string;
	clientSecret: string;
	/**
	 * OAuth redirect URI registered with the Google OAuth client. When
	 * omitted the handler derives it per request as
	 * `<origin>/auth/v1/google/callback`.
	 */
	redirectUri?: string;
	/** Server-side admin allowlist: Google `sub` values granted `role=admin`. */
	adminGoogleSubjects?: ReadonlySet<string>;
	/** Endpoint overrides for tests; defaults are the Google endpoints. */
	authorizeUrl?: string;
	tokenUrl?: string;
	jwksUrl?: string;
	issuers?: readonly string[];
	stateTtlMs?: number;
	sessionTtlMs?: number;
}

interface GoogleIdTokenClaims {
	iss?: unknown;
	aud?: unknown;
	exp?: unknown;
	nonce?: unknown;
	sub?: unknown;
	name?: unknown;
}

interface JwksKey {
	kty?: unknown;
	kid?: unknown;
	alg?: unknown;
	use?: unknown;
	n?: unknown;
	e?: unknown;
}

function parseJwtPart(part: string): Record<string, unknown> | null {
	try {
		const bytes = base64UrlDecode(part);
		const text = new TextDecoder().decode(bytes);
		const parsed = JSON.parse(text) as unknown;
		if (typeof parsed !== "object" || parsed === null) return null;
		return parsed as Record<string, unknown>;
	} catch {
		return null;
	}
}

function isJwksKey(value: unknown): value is JwksKey {
	if (typeof value !== "object" || value === null) return false;
	const key = value as Record<string, unknown>;
	return typeof key.kty === "string" && typeof key.kid === "string";
}

/** `creatorId` for a Google subject: `google-<sub>` when it fits the id pattern. */
export async function creatorIdForGoogleSubject(sub: string): Promise<string> {
	const candidate = `google-${sub}`;
	if (sub.length <= 56 && CREATOR_ID_SAFE_PATTERN.test(candidate)) {
		return candidate;
	}
	// Non-numeric or over-long subjects still get a stable, pattern-safe id.
	return `google-${(await sha256Hex(sub)).slice(0, 48)}`;
}

export function roleForGoogleSubject(
	sub: string,
	adminGoogleSubjects: ReadonlySet<string> | undefined,
): CreatorRole {
	return adminGoogleSubjects?.has(sub) ? "admin" : "creator";
}

export type GoogleOAuthClient = OAuthClient;

export function createGoogleOAuthClient(
	config: GoogleOAuthConfig,
	store: AuthStore,
	fetchImpl: typeof fetch = fetch,
): GoogleOAuthClient {
	const authorizeUrl = config.authorizeUrl ?? GOOGLE_AUTHORIZE_URL;
	const tokenUrl = config.tokenUrl ?? GOOGLE_TOKEN_URL;
	const jwksUrl = config.jwksUrl ?? GOOGLE_JWKS_URL;
	const issuers = config.issuers ?? GOOGLE_ISSUERS;
	const stateTtlMs = config.stateTtlMs ?? DEFAULT_OAUTH_STATE_TTL_MS;
	const sessionTtlMs = config.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
	const JWKS_TTL_MS = 60 * 60 * 1000;

	let jwksCache: { keys: JwksKey[]; fetchedAtMs: number } | null = null;

	async function fetchJwks(forceRefresh = false): Promise<JwksKey[]> {
		if (
			!forceRefresh &&
			jwksCache &&
			Date.now() - jwksCache.fetchedAtMs < JWKS_TTL_MS
		) {
			return jwksCache.keys;
		}
		let response: Response;
		try {
			response = await fetchImpl(jwksUrl, {
				headers: { accept: "application/json" },
			});
		} catch (error) {
			throw new OAuthUpstreamError(
				`Google JWKS endpoint unreachable: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		if (!response.ok) {
			throw new OAuthUpstreamError(
				`Google JWKS endpoint returned HTTP ${response.status}.`,
			);
		}
		const body = (await response.json()) as { keys?: unknown };
		const keys = Array.isArray(body.keys) ? body.keys.filter(isJwksKey) : [];
		if (keys.length === 0) {
			throw new OAuthUpstreamError("Google JWKS payload has no usable keys.");
		}
		jwksCache = { keys, fetchedAtMs: Date.now() };
		return keys;
	}

	async function verifyIdToken(
		idToken: string,
		nonceHash: string,
		now: Date,
	): Promise<GoogleIdTokenClaims> {
		const parts = idToken.split(".");
		if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
			throw new OAuthAuthenticationError("Google id_token is malformed.");
		}
		const [encodedHeader, encodedPayload, encodedSignature] = parts;
		const header = parseJwtPart(encodedHeader);
		const claims = parseJwtPart(encodedPayload) as GoogleIdTokenClaims | null;
		if (!header || !claims || header.alg !== "RS256") {
			throw new OAuthAuthenticationError("Google id_token header is invalid.");
		}
		const kid = typeof header.kid === "string" ? header.kid : null;
		if (!kid) {
			throw new OAuthAuthenticationError("Google id_token has no key id.");
		}

		// Signature: RS256 over `header.payload` with the matching JWKS key.
		let keys = await fetchJwks();
		let jwk = keys.find((key) => key.kid === kid);
		if (!jwk) {
			// Google rotates keys; a cache miss on `kid` forces one refresh.
			keys = await fetchJwks(true);
			jwk = keys.find((key) => key.kid === kid);
		}
		if (!jwk || jwk.kty !== "RSA") {
			throw new OAuthAuthenticationError(
				"Google id_token key is not in the JWKS set.",
			);
		}
		let signatureValid = false;
		try {
			// `importKey("jwk", …)` is supported by workerd and Node ≥18 but
			// missing from the installed WebCrypto typings, so the call goes
			// through a minimal structural signature. The member-call form
			// must be preserved — SubtleCrypto methods reject detached calls.
			const importJwk = crypto.subtle.importKey as unknown as (
				this: SubtleCrypto,
				format: string,
				keyData: unknown,
				algorithm: unknown,
				extractable: boolean,
				keyUsages: string[],
			) => Promise<CryptoKey>;
			const key = await importJwk.call(
				crypto.subtle,
				"jwk",
				{
					kty: "RSA",
					kid: jwk.kid,
					alg: "RS256",
					use: "sig",
					n: jwk.n,
					e: jwk.e,
				},
				{ name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
				false,
				["verify"],
			);
			signatureValid = await crypto.subtle.verify(
				{ name: "RSASSA-PKCS1-v1_5" },
				key,
				base64UrlDecode(encodedSignature) as BufferSource,
				new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
			);
		} catch {
			signatureValid = false;
		}
		if (!signatureValid) {
			throw new OAuthAuthenticationError(
				"Google id_token signature is invalid.",
			);
		}

		// Claim validation: issuer, audience, expiry, nonce, subject.
		if (typeof claims.iss !== "string" || !issuers.includes(claims.iss)) {
			throw new OAuthAuthenticationError("Google id_token issuer is invalid.");
		}
		const audMatches =
			claims.aud === config.clientId ||
			(Array.isArray(claims.aud) && claims.aud.includes(config.clientId));
		if (!audMatches) {
			throw new OAuthAuthenticationError(
				"Google id_token audience is invalid.",
			);
		}
		if (
			typeof claims.exp !== "number" ||
			!Number.isFinite(claims.exp) ||
			claims.exp * 1000 <= now.getTime()
		) {
			throw new OAuthAuthenticationError("Google id_token is expired.");
		}
		if (
			typeof claims.nonce !== "string" ||
			(await sha256Hex(claims.nonce)) !== nonceHash
		) {
			throw new OAuthAuthenticationError("Google id_token nonce mismatch.");
		}
		if (typeof claims.sub !== "string" || !SUBJECT_PATTERN.test(claims.sub)) {
			throw new OAuthAuthenticationError("Google id_token subject is invalid.");
		}
		return claims;
	}

	function handleFromClaims(claims: GoogleIdTokenClaims, sub: string): string {
		if (typeof claims.name === "string") {
			const name = claims.name.trim();
			if (name.length > 0) return name.slice(0, 100);
		}
		return `google-${sub}`.slice(0, 100);
	}

	return {
		async beginLogin({ state, returnTo, redirectUri, now }) {
			const expiresAt = new Date(now.getTime() + stateTtlMs).toISOString();
			const nonce = randomToken();
			const codeVerifier = randomToken();
			const codeChallenge = await sha256Base64Url(codeVerifier);
			await store.createOAuthState({
				stateHash: await sha256Hex(state),
				provider: "google",
				returnTo,
				expiresAt,
				nonceHash: await sha256Hex(nonce),
				codeVerifier,
			});
			const params = new URLSearchParams({
				client_id: config.clientId,
				redirect_uri: redirectUri,
				response_type: "code",
				scope: GOOGLE_OAUTH_SCOPE,
				state,
				nonce,
				code_challenge: codeChallenge,
				code_challenge_method: "S256",
			});
			return `${authorizeUrl}?${params.toString()}`;
		},

		async completeLogin({ code, state, redirectUri, now }) {
			const stateHash = await sha256Hex(state);
			const record = await store.consumeOAuthState(
				stateHash,
				now.toISOString(),
			);
			// Pre-#1060 state rows carry provider NULL and belong to the
			// GitHub flow; Google requires an explicit provider binding.
			if (!record || record.provider !== "google") {
				throw new OAuthStateError(
					"OAuth state is unknown, expired, already used, or bound to another provider.",
				);
			}
			if (!record.nonceHash || !record.codeVerifier) {
				throw new OAuthStateError(
					"OAuth state is missing its nonce/PKCE material.",
				);
			}

			try {
				// Authorization-code exchange with the PKCE verifier.
				let tokenResponse: Response;
				try {
					tokenResponse = await fetchImpl(tokenUrl, {
						method: "POST",
						headers: {
							accept: "application/json",
							"content-type": "application/x-www-form-urlencoded",
						},
						body: new URLSearchParams({
							client_id: config.clientId,
							client_secret: config.clientSecret,
							code,
							grant_type: "authorization_code",
							redirect_uri: redirectUri,
							code_verifier: record.codeVerifier,
						}).toString(),
					});
				} catch (error) {
					throw new OAuthUpstreamError(
						`Google token endpoint unreachable: ${error instanceof Error ? error.message : String(error)}`,
					);
				}
				if (!tokenResponse.ok) {
					throw new OAuthUpstreamError(
						`Google token endpoint returned HTTP ${tokenResponse.status}.`,
					);
				}
				const tokenBody = (await tokenResponse.json()) as Record<
					string,
					unknown
				>;
				if (
					typeof tokenBody.id_token !== "string" ||
					tokenBody.id_token.length === 0
				) {
					throw new OAuthAuthenticationError(
						"Google token response is missing id_token.",
					);
				}

				const claims = await verifyIdToken(
					tokenBody.id_token,
					record.nonceHash,
					now,
				);
				const sub = claims.sub as string;

				const creatorId = await creatorIdForGoogleSubject(sub);
				const role = roleForGoogleSubject(sub, config.adminGoogleSubjects);
				const principal = await store.upsertCreator({
					creatorId,
					provider: "google",
					subject: sub,
					handle: handleFromClaims(claims, sub),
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
			} catch (error) {
				attachReturnTo(error, record.returnTo);
				throw error;
			}
		},
	};
}
