import type { CreatorPrincipal } from "@ty-plus/catalog";
import type { OAuthStateRecord } from "./store";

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

export interface OAuthClient {
	/** Persist the browser-bound state hash and build the provider authorize URL. */
	beginLogin(input: {
		state: string;
		stateHash: string;
		returnTo: string;
		redirectUri: string;
		expiresAt: string;
	}): Promise<string>;
	/**
	 * Using the consumed state record, exchange the code, verify identity,
	 * upsert the creator, and open a session.
	 */
	completeLogin(input: {
		code: string;
		record: OAuthStateRecord;
		redirectUri: string;
		now: Date;
	}): Promise<{
		principal: CreatorPrincipal;
		sessionToken: string;
	}>;
}
