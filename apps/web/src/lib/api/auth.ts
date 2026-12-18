/**
 * `/auth/v1` client (ADR-0009 contract 3). GitHub OAuth establishes an
 * opaque HttpOnly session cookie; the browser only ever sees the
 * `CreatorPrincipal` projection from `GET /auth/v1/session`.
 */
import type { AuthSessionResponse, CreatorPrincipal } from "@ty-plus/catalog";
import { type ApiFetch, apiRequest, isApiError } from "./http";

const AUTH_BASE = "/auth/v1";

/**
 * Build the GitHub OAuth start URL. `returnTo` must be a same-origin
 * relative path — the server rejects absolute URLs.
 */
export function githubLoginUrl(returnTo = "/dashboard"): string {
	return `${AUTH_BASE}/github/start?returnTo=${encodeURIComponent(returnTo)}`;
}

export interface AuthClient {
	/**
	 * Current session principal, or `null` when unauthenticated (401).
	 * Other failures (403/429/5xx/network) throw `ApiError`.
	 */
	getSession: () => Promise<CreatorPrincipal | null>;
	/** Destroy the session. Returns normally on 204. */
	logout: () => Promise<void>;
}

export function createAuthClient(fetchImpl?: ApiFetch): AuthClient {
	return {
		async getSession() {
			try {
				const session = await apiRequest<AuthSessionResponse>(
					`${AUTH_BASE}/session`,
					{ fetchImpl },
				);
				return session.principal;
			} catch (error) {
				if (isApiError(error) && error.status === 401) return null;
				throw error;
			}
		},
		async logout() {
			await apiRequest<void>(`${AUTH_BASE}/logout`, {
				method: "POST",
				fetchImpl,
			});
		},
	};
}

export const authClient = createAuthClient();
