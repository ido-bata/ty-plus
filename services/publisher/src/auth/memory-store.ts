import type { CreatorPrincipal } from "@ty-plus/catalog";

import type {
	AuthStore,
	CreatorProfile,
	CreatorProfilePatch,
	OAuthStateRecord,
} from "./store";

interface CreatorRow extends CreatorPrincipal {
	createdAt: string;
	updatedAt: string;
}

interface SessionRow {
	creatorId: string;
	expiresAt: string;
	revokedAt: string | null;
}

interface StateRow extends OAuthStateRecord {}

interface ProfileRow extends CreatorProfile {}

/**
 * In-memory `AuthStore` for tests and local development. Semantics mirror
 * the D1 implementation exactly: one-time expiring OAuth states, hashed
 * session tokens, and profile withdrawal — so handler tests exercise the
 * same contract the D1 store implements in production.
 */
export function createMemoryAuthStore(): AuthStore {
	const creators = new Map<string, CreatorRow>();
	const creatorsByGithubId = new Map<number, string>();
	const sessions = new Map<string, SessionRow>();
	const oauthStates = new Map<string, StateRow>();
	const profiles = new Map<string, ProfileRow>();

	return {
		async createOAuthState({ stateHash, returnTo, expiresAt }) {
			oauthStates.set(stateHash, { returnTo, expiresAt });
		},

		async consumeOAuthState(stateHash, nowIso) {
			const row = oauthStates.get(stateHash);
			// Delete unconditionally: a replayed or expired state is consumed
			// either way, so it can never be retried.
			oauthStates.delete(stateHash);
			if (!row || row.expiresAt <= nowIso) {
				return null;
			}
			return { returnTo: row.returnTo, expiresAt: row.expiresAt };
		},

		async upsertCreator({ creatorId, githubUserId, handle, role, nowIso }) {
			const existingId = creatorsByGithubId.get(githubUserId);
			const effectiveCreatorId = existingId ?? creatorId;
			const existing = creators.get(effectiveCreatorId);
			const row: CreatorRow = {
				creatorId: effectiveCreatorId,
				githubUserId,
				handle,
				role,
				createdAt: existing?.createdAt ?? nowIso,
				updatedAt: nowIso,
			};
			creators.set(effectiveCreatorId, row);
			creatorsByGithubId.set(githubUserId, effectiveCreatorId);
			return {
				creatorId: row.creatorId,
				githubUserId: row.githubUserId,
				handle: row.handle,
				role: row.role,
			};
		},

		async getCreator(creatorId) {
			const row = creators.get(creatorId);
			if (!row) return null;
			return {
				creatorId: row.creatorId,
				githubUserId: row.githubUserId,
				handle: row.handle,
				role: row.role,
			};
		},

		async createSession({ tokenHash, creatorId, expiresAt, nowIso }) {
			sessions.set(tokenHash, { creatorId, expiresAt, revokedAt: null });
			void nowIso;
		},

		async getSessionPrincipal(tokenHash, nowIso) {
			const session = sessions.get(tokenHash);
			if (!session || session.revokedAt !== null) return null;
			if (session.expiresAt <= nowIso) return null;
			const creator = creators.get(session.creatorId);
			if (!creator) return null;
			return {
				creatorId: creator.creatorId,
				githubUserId: creator.githubUserId,
				handle: creator.handle,
				role: creator.role,
			};
		},

		async revokeSession(tokenHash, nowIso) {
			const session = sessions.get(tokenHash);
			if (session && session.revokedAt === null) {
				session.revokedAt = nowIso;
			}
		},

		async getProfile(creatorId) {
			const row = profiles.get(creatorId);
			return row ? { ...row } : null;
		},

		async upsertProfile(creatorId, patch: CreatorProfilePatch, nowIso) {
			const existing = profiles.get(creatorId);
			const row: ProfileRow = {
				creatorId,
				displayName: patch.displayName,
				bio: patch.bio ?? null,
				website: patch.website ?? null,
				status: existing?.status ?? "active",
				withdrawnAt: existing?.withdrawnAt ?? null,
				createdAt: existing?.createdAt ?? nowIso,
				updatedAt: nowIso,
			};
			profiles.set(creatorId, row);
			return { ...row };
		},

		async withdrawProfile(creatorId, nowIso) {
			const existing = profiles.get(creatorId);
			const row: ProfileRow = {
				creatorId,
				displayName: existing?.displayName ?? null,
				bio: existing?.bio ?? null,
				website: existing?.website ?? null,
				status: "withdrawn",
				withdrawnAt: nowIso,
				createdAt: existing?.createdAt ?? nowIso,
				updatedAt: nowIso,
			};
			profiles.set(creatorId, row);
			return { ...row };
		},
	};
}
