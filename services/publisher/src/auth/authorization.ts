import type { CreatorPrincipal } from "@ty-plus/catalog";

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
