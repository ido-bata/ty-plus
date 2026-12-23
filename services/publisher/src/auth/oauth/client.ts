import type { CreatorPrincipal } from "@ty-plus/catalog";

/**
 * Provider-neutral OAuth relying-party contract shared by the GitHub and
 * Google login flows (ADR-0009 contract 3, Issue #1060). Each provider
 * module (`github.ts`, `google.ts`) implements this interface; the auth
 * handler routes `/auth/v1/<provider>/{start,callback}` to the matching
 * client.
 *
 * Secrets (client secret, PKCE verifier material at rest) and the admin
 * allowlists are server-side configuration only; nothing here is ever
 * shipped to a client.
 */

export const DEFAULT_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Upstream (identity provider) failure — maps to `503 service_unavailable`. */
export class OAuthUpstreamError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OAuthUpstreamError";
	}
}

/**
 * The provider rejected the authorization (bad/expired code, invalid or
 * unverifiable identity token) — maps to `401 unauthenticated`.
 */
export class OAuthAuthenticationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OAuthAuthenticationError";
	}
}

/**
 * The OAuth `state` value is missing, unknown, expired, already consumed,
 * or bound to a different provider — maps to `400 invalid_state`.
 */
export class OAuthStateError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OAuthStateError";
	}
}

/**
 * Attach the resolved `returnTo` to a failure raised after the OAuth
 * state was consumed, so the handler can redirect the browser back to
 * the original destination with an `auth_error` code instead of a bare
 * error page. Non-object throwables are ignored.
 */
export function attachReturnTo(error: unknown, returnTo: string): void {
	if (typeof error === "object" && error !== null) {
		(error as { returnTo?: string }).returnTo = returnTo;
	}
}

export interface OAuthClient {
	/** Persist a one-time state and build the provider authorize URL. */
	beginLogin(input: {
		state: string;
		returnTo: string;
		redirectUri: string;
		now: Date;
	}): Promise<string>;
	/**
	 * Complete the callback: consume state, exchange the code, verify the
	 * provider identity, upsert the creator, and open a session. Returns
	 * the validated `returnTo`, the principal, and the raw session token
	 * for the Set-Cookie header.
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
