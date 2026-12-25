import type { CreatorAuthProvider, CreatorPrincipal } from "@ty-plus/catalog";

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

function identityKey(provider: CreatorAuthProvider, subject: string): string {
	return `${provider}:${subject}`;
}

function toPrincipal(row: CreatorRow): CreatorPrincipal {
	const principal: CreatorPrincipal = {
		creatorId: row.creatorId,
		handle: row.handle,
		role: row.role,
		provider: row.provider,
		subject: row.subject,
	};
	if (row.provider === "github") {
		principal.githubUserId = Number(row.subject);
	}
	return principal;
}

/**
 * In-memory `AuthStore` for tests and local development. Semantics mirror
 * the D1 implementation exactly: one-time expiring OAuth states bound to
 * their provider, hashed session tokens, `(provider, subject)` identity
 * resolution, and profile withdrawal — so handler tests exercise the same
 * contract the D1 store implements in production.
 */
export function createMemoryAuthStore(): AuthStore {
	const creators = new Map<string, CreatorRow>();
	const creatorsByIdentity = new Map<string, string>();
	const sessions = new Map<string, SessionRow>();
	const oauthStates = new Map<string, StateRow>();
	const profiles = new Map<string, ProfileRow>();

	return {
		async createOAuthState({
			stateHash,
			provider,
			returnTo,
			expiresAt,
			nonceHash,
			codeVerifier,
		}) {
			oauthStates.set(stateHash, {
				returnTo,
				expiresAt,
				provider,
				nonceHash: nonceHash ?? null,
				codeVerifier: codeVerifier ?? null,
			});
		},

		async consumeOAuthState(stateHash, nowIso) {
			const row = oauthStates.get(stateHash);
			// Delete unconditionally: a replayed or expired state is consumed
			// either way, so it can never be retried.
			oauthStates.delete(stateHash);
			if (!row || row.expiresAt <= nowIso) {
				return null;
			}
			return { ...row };
		},

		async upsertCreator({
			creatorId,
			provider,
			subject,
			handle,
			role,
			nowIso,
		}) {
			const existingId = creatorsByIdentity.get(identityKey(provider, subject));
			const effectiveCreatorId = existingId ?? creatorId;
			const existing = creators.get(effectiveCreatorId);
			const row: CreatorRow = {
				creatorId: effectiveCreatorId,
				handle,
				role,
				provider,
				subject,
				createdAt: existing?.createdAt ?? nowIso,
				updatedAt: nowIso,
			};
			creators.set(effectiveCreatorId, row);
			creatorsByIdentity.set(
				identityKey(provider, subject),
				effectiveCreatorId,
			);
			return toPrincipal(row);
		},

		async getCreator(creatorId) {
			const row = creators.get(creatorId);
			return row ? toPrincipal(row) : null;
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
			return toPrincipal(creator);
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
