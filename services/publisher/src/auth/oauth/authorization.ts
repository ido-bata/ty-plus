import type { CreatorPrincipal, CreatorRole } from "@ty-plus/catalog";
import { roleForGithubUser } from "./github";
import { roleForGoogleSubject } from "./google";

/**
 * Authorization guards for creator-owned resources (ADR-0009 contract 4
 * ownership rule, applied to the auth/profile surface by #1003).
 *
 * The rule is uniform: a principal may act on resources owned by
 * `ownerCreatorId` when `principal.creatorId === ownerCreatorId`, or when
 * `principal.role === "admin"`. `role` is only ever assigned server-side
 * from the admin allowlist — client input is never trusted.
 */

/** True when `principal` may read or mutate the resource owned by `ownerCreatorId`. */
export function canAccessCreatorResource(
	principal: CreatorPrincipal,
	ownerCreatorId: string,
): boolean {
	return principal.creatorId === ownerCreatorId || principal.role === "admin";
}

/** True when `principal` may perform an owner-or-admin-only mutation. */
export function canMutateAsOwnerOrAdmin(
	principal: CreatorPrincipal,
	ownerCreatorId: string,
): boolean {
	return canAccessCreatorResource(principal, ownerCreatorId);
}

/**
 * Deployment admin allowlists. Re-evaluated on every authenticated
 * request — not only at login — so removing an id/subject from the
 * environment revokes admin rights on the next call instead of after
 * the 30-day session expires or the user happens to re-login.
 */
export interface AdminRolePolicy {
	adminGithubUserIds?: ReadonlySet<number>;
	adminGoogleSubjects?: ReadonlySet<string>;
}

/**
 * Derive the effective role for a session principal from the live
 * allowlists. The stored `principal.role` is only the login-time
 * snapshot; this is the authorization-time truth. Unknown/future
 * providers keep their stored role.
 */
export function roleForPrincipal(
	principal: CreatorPrincipal,
	policy: AdminRolePolicy,
): CreatorRole {
	switch (principal.provider) {
		case "github": {
			const id = Number(principal.subject);
			return Number.isInteger(id) && id >= 1
				? roleForGithubUser(id, policy.adminGithubUserIds)
				: "creator";
		}
		case "google":
			return roleForGoogleSubject(
				principal.subject,
				policy.adminGoogleSubjects,
			);
		default:
			return principal.role;
	}
}

/**
 * Resolve the effective target of a self-or-admin profile operation.
 * Returns the target creatorId, or `null` when the caller is neither the
 * owner nor an admin (the caller maps `null` to `403 forbidden`).
 */
export function resolveProfileTarget(
	principal: CreatorPrincipal,
	requestedCreatorId: string | undefined,
): string | null {
	const target = requestedCreatorId ?? principal.creatorId;
	if (!canAccessCreatorResource(principal, target)) {
		return null;
	}
	return target;
}
