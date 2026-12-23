/**
 * `/auth/v1` client (ADR-0009 contract 3). GitHub OAuth establishes an
 * opaque HttpOnly session cookie; the browser only ever sees the
 * `CreatorPrincipal` projection from `GET /auth/v1/session`.
 */
import type { AuthSessionResponse, CreatorPrincipal } from "@ty-plus/catalog";
import { type ApiFetch, apiRequest, isApiError } from "./http";

const AUTH_BASE = "/auth/v1";

/**
 * Build an OAuth start URL for `provider` (`"google"` | `"github"`).
 * `returnTo` must be a same-origin relative path — the server rejects
 * absolute URLs.
 */
export function oauthLoginUrl(
	provider: "google" | "github",
	returnTo = "/dashboard",
): string {
	return `${AUTH_BASE}/${provider}/start?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Google is the standard sign-in (Issue #1060); GitHub stays secondary. */
export const googleLoginUrl = (returnTo = "/dashboard") =>
	oauthLoginUrl("google", returnTo);
export const githubLoginUrl = (returnTo = "/dashboard") =>
	oauthLoginUrl("github", returnTo);

/** `auth_error` codes the OAuth callback may append to `returnTo`. */
export const AUTH_ERROR_CODES = [
	"cancelled",
	"invalid_state",
	"unauthenticated",
	"service_unavailable",
	"failed",
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export function authErrorFromLocation(search: string): AuthErrorCode | null {
	const raw = new URLSearchParams(search).get("auth_error");
	return (AUTH_ERROR_CODES as readonly string[]).includes(raw ?? "")
		? (raw as AuthErrorCode)
		: null;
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
