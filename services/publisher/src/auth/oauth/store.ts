import type {
	CreatorAuthProvider,
	CreatorPrincipal,
	CreatorRole,
} from "@ty-plus/catalog";

/**
 * Persistence port for the auth plane (ADR-0009 contract 3, Issue #1003).
 *
 * The wire contract never depends on the storage engine: D1 is the
 * reference implementation (`../d1/d1-store`), and `./memory-store` provides an
 * in-memory implementation for tests and local development. All timestamps
 * are ISO 8601 strings so both engines compare them lexicographically.
 *
 * Token/state material is always stored as SHA-256 hex digests; raw values
 * are accepted only at the API edge and hashed before reaching the store.
 */

export type CreatorProfileStatus = "active" | "withdrawn";

/**
 * Developer profile record. `creatorId` always references
 * `auth_creators.creator_id`. Editable fields are nullable so a profile can
 * exist purely as a withdrawal marker.
 */
export interface CreatorProfile {
	creatorId: string;
	displayName: string | null;
	bio: string | null;
	website: string | null;
	status: CreatorProfileStatus;
	withdrawnAt: string | null;
	createdAt: string;
	updatedAt: string;
}

/** Fields a developer may edit on their own profile. */
export interface CreatorProfilePatch {
	displayName: string;
	bio?: string;
	website?: string;
}

export interface OAuthStateRecord {
	returnTo: string;
	expiresAt: string;
	/**
	 * Provider the flow was started for. `null` only for rows written
	 * before the provider column existed (Issue #1060 migration). Those
	 * short-lived states cannot be used to complete a browser-bound flow.
	 */
	provider: CreatorAuthProvider | null;
	/** SHA-256 hex of the OIDC `nonce` (Google flow); null otherwise. */
	nonceHash: string | null;
	/** PKCE code verifier (Google flow); null otherwise. */
	codeVerifier: string | null;
}

export interface AuthStore {
	/* OAuth state (one-time, expiring) */
	createOAuthState(input: {
		/** Digest of the provider, public state, and browser binding token. */
		stateHash: string;
		provider: CreatorAuthProvider;
		returnTo: string;
		expiresAt: string;
		nonceHash?: string;
		codeVerifier?: string;
	}): Promise<void>;
	/**
	 * Atomically consume a state value: returns the record only when it
	 * exists, has not expired, and has not been consumed before. A matching
	 * live row is deleted as part of the same operation.
	 */
	consumeOAuthState(
		stateHash: string,
		nowIso: string,
	): Promise<OAuthStateRecord | null>;

	/* Creator accounts */
	/**
	 * Insert or refresh the account for a `(provider, subject)` identity.
	 * `creatorId` is the candidate id used only when the identity is new;
	 * an existing identity always resolves to its stored creatorId, so
	 * re-login can never mint a second account or move ownership.
	 * `role` is recomputed from the server-side admin allowlist on every
	 * login, so removing an id from the allowlist revokes admin on next
	 * sign-in.
	 */
	upsertCreator(input: {
		creatorId: string;
		provider: CreatorAuthProvider;
		subject: string;
		handle: string;
		role: CreatorRole;
		nowIso: string;
	}): Promise<CreatorPrincipal>;
	getCreator(creatorId: string): Promise<CreatorPrincipal | null>;

	/* Sessions (opaque token, stored hashed) */
	createSession(input: {
		tokenHash: string;
		creatorId: string;
		expiresAt: string;
		nowIso: string;
	}): Promise<void>;
	/**
	 * Resolve a live session to its current principal. Returns null for
	 * unknown, expired, or revoked tokens. The principal is joined from the
	 * creator row so handle/role changes apply without re-login.
	 */
	getSessionPrincipal(
		tokenHash: string,
		nowIso: string,
	): Promise<CreatorPrincipal | null>;
	revokeSession(tokenHash: string, nowIso: string): Promise<void>;

	/* Developer profiles */
	getProfile(creatorId: string): Promise<CreatorProfile | null>;
	/**
	 * Insert or update editable fields. `status` / `withdrawnAt` are managed
	 * exclusively by `withdrawProfile`; new profiles start `active`.
	 */
	upsertProfile(
		creatorId: string,
		patch: CreatorProfilePatch,
		nowIso: string,
	): Promise<CreatorProfile>;
	/** Mark the profile withdrawn (terminal until an explicit admin action). */
	withdrawProfile(creatorId: string, nowIso: string): Promise<CreatorProfile>;
}
