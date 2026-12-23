import type {
	CreatorAuthProvider,
	CreatorPrincipal,
	CreatorRole,
} from "@ty-plus/catalog";

import type {
	AuthStore,
	CreatorProfile,
	CreatorProfilePatch,
} from "../oauth/store";

/**
 * Minimal structural types for the Cloudflare D1 binding. Declared locally
 * so the auth plane does not depend on `@cloudflare/workers-types`; any
 * object satisfying these signatures (the real `D1Database`, or a test
 * double) can be injected.
 */
export interface D1Result<T = Record<string, unknown>> {
	success: boolean;
	results?: T[];
}

export interface D1PreparedStatement {
	bind(...values: unknown[]): D1PreparedStatement;
	run(): Promise<D1Result>;
	first<T = Record<string, unknown>>(): Promise<T | null>;
	all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1DatabaseLike {
	prepare(query: string): D1PreparedStatement;
}

interface CreatorRow {
	creator_id: string;
	provider: CreatorAuthProvider;
	subject: string;
	handle: string;
	role: CreatorRole;
}

interface SessionPrincipalRow extends CreatorRow {}

interface ProfileRow {
	creator_id: string;
	display_name: string | null;
	bio: string | null;
	website: string | null;
	status: "active" | "withdrawn";
	withdrawn_at: string | null;
	created_at: string;
	updated_at: string;
}

function toPrincipal(row: CreatorRow): CreatorPrincipal {
	const principal: CreatorPrincipal = {
		creatorId: row.creator_id,
		handle: row.handle,
		role: row.role,
		provider: row.provider,
		subject: row.subject,
	};
	if (row.provider === "github") {
		// Wire compat (Issue #1060): GitHub-linked accounts keep the numeric
		// githubUserId field; `subject` stores the same id as text.
		const githubUserId = Number(row.subject);
		if (Number.isInteger(githubUserId) && githubUserId >= 1) {
			principal.githubUserId = githubUserId;
		}
	}
	return principal;
}

function toProfile(row: ProfileRow): CreatorProfile {
	return {
		creatorId: row.creator_id,
		displayName: row.display_name,
		bio: row.bio,
		website: row.website,
		status: row.status,
		withdrawnAt: row.withdrawn_at,
		createdAt: row.created_at,
		updatedAt: row.updated_at,
	};
}

/**
 * D1-backed `AuthStore` (ADR-0009: session store implementation is D1).
 * Schema: `services/publisher/migrations/0001_auth.sql`.
 *
 * All lookups are keyed by SHA-256 hex digests of the raw token/state, so
 * plaintext credentials are never persisted. OAuth state consumption is a
 * single `DELETE ... RETURNING`, which makes replay impossible even under
 * concurrent callbacks.
 */
export function createD1AuthStore(db: D1DatabaseLike): AuthStore {
	return {
		async createOAuthState({
			stateHash,
			provider,
			returnTo,
			expiresAt,
			nonceHash,
			codeVerifier,
		}) {
			await db
				.prepare(
					`INSERT INTO auth_oauth_states
						(state_hash, provider, return_to, expires_at, nonce_hash, code_verifier)
					 VALUES (?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					stateHash,
					provider,
					returnTo,
					expiresAt,
					nonceHash ?? null,
					codeVerifier ?? null,
				)
				.run();
		},

		async consumeOAuthState(stateHash, nowIso) {
			const row = await db
				.prepare(
					`DELETE FROM auth_oauth_states
					 WHERE state_hash = ? AND expires_at > ?
					 RETURNING return_to, expires_at, provider, nonce_hash, code_verifier`,
				)
				.bind(stateHash, nowIso)
				.first<{
					return_to: string;
					expires_at: string;
					provider: CreatorAuthProvider | null;
					nonce_hash: string | null;
					code_verifier: string | null;
				}>();
			if (!row) return null;
			return {
				returnTo: row.return_to,
				expiresAt: row.expires_at,
				provider: row.provider,
				nonceHash: row.nonce_hash,
				codeVerifier: row.code_verifier,
			};
		},

		async upsertCreator({
			creatorId,
			provider,
			subject,
			handle,
			role,
			nowIso,
		}) {
			// Identity is the (provider, subject) pair: an existing identity
			// resolves to its stored creator_id, so a fresh login can never
			// mint a duplicate account or move ownership (Issue #1060).
			const row = await db
				.prepare(
					`INSERT INTO auth_creators
						(creator_id, provider, subject, handle, role, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT (provider, subject) DO UPDATE SET
						handle = excluded.handle,
						role = excluded.role,
						updated_at = excluded.updated_at
					 RETURNING creator_id, provider, subject, handle, role`,
				)
				.bind(creatorId, provider, subject, handle, role, nowIso, nowIso)
				.first<CreatorRow>();
			if (!row) {
				throw new Error("auth_creators upsert returned no row.");
			}
			return toPrincipal(row);
		},

		async getCreator(creatorId) {
			const row = await db
				.prepare(
					`SELECT creator_id, provider, subject, handle, role
					 FROM auth_creators WHERE creator_id = ?`,
				)
				.bind(creatorId)
				.first<CreatorRow>();
			return row ? toPrincipal(row) : null;
		},

		async createSession({ tokenHash, creatorId, expiresAt, nowIso }) {
			await db
				.prepare(
					`INSERT INTO auth_sessions
						(token_hash, creator_id, created_at, expires_at, revoked_at)
					 VALUES (?, ?, ?, ?, NULL)`,
				)
				.bind(tokenHash, creatorId, nowIso, expiresAt)
				.run();
		},

		async getSessionPrincipal(tokenHash, nowIso) {
			const row = await db
				.prepare(
					`SELECT c.creator_id, c.provider, c.subject, c.handle, c.role
					 FROM auth_sessions s
					 JOIN auth_creators c ON c.creator_id = s.creator_id
					 WHERE s.token_hash = ?
					   AND s.revoked_at IS NULL
					   AND s.expires_at > ?`,
				)
				.bind(tokenHash, nowIso)
				.first<SessionPrincipalRow>();
			return row ? toPrincipal(row) : null;
		},

		async revokeSession(tokenHash, nowIso) {
			await db
				.prepare(
					`UPDATE auth_sessions SET revoked_at = ?
					 WHERE token_hash = ? AND revoked_at IS NULL`,
				)
				.bind(nowIso, tokenHash)
				.run();
		},

		async getProfile(creatorId) {
			const row = await db
				.prepare(
					`SELECT creator_id, display_name, bio, website, status,
						withdrawn_at, created_at, updated_at
					 FROM auth_profiles WHERE creator_id = ?`,
				)
				.bind(creatorId)
				.first<ProfileRow>();
			return row ? toProfile(row) : null;
		},

		async upsertProfile(creatorId, patch: CreatorProfilePatch, nowIso) {
			const row = await db
				.prepare(
					`INSERT INTO auth_profiles
						(creator_id, display_name, bio, website, status,
						 withdrawn_at, created_at, updated_at)
					 VALUES (?, ?, ?, ?, 'active', NULL, ?, ?)
					 ON CONFLICT (creator_id) DO UPDATE SET
						display_name = excluded.display_name,
						bio = excluded.bio,
						website = excluded.website,
						updated_at = excluded.updated_at
					 RETURNING creator_id, display_name, bio, website, status,
						withdrawn_at, created_at, updated_at`,
				)
				.bind(
					creatorId,
					patch.displayName,
					patch.bio ?? null,
					patch.website ?? null,
					nowIso,
					nowIso,
				)
				.first<ProfileRow>();
			if (!row) {
				throw new Error("auth_profiles upsert returned no row.");
			}
			return toProfile(row);
		},

		async withdrawProfile(creatorId, nowIso) {
			const row = await db
				.prepare(
					`INSERT INTO auth_profiles
						(creator_id, display_name, bio, website, status,
						 withdrawn_at, created_at, updated_at)
					 VALUES (?, NULL, NULL, NULL, 'withdrawn', ?, ?, ?)
					 ON CONFLICT (creator_id) DO UPDATE SET
						status = 'withdrawn',
						withdrawn_at = excluded.withdrawn_at,
						updated_at = excluded.updated_at
					 RETURNING creator_id, display_name, bio, website, status,
						withdrawn_at, created_at, updated_at`,
				)
				.bind(creatorId, nowIso, nowIso, nowIso)
				.first<ProfileRow>();
			if (!row) {
				throw new Error("auth_profiles withdraw returned no row.");
			}
			return toProfile(row);
		},
	};
}
