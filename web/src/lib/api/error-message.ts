import type { TFunction } from "i18next";
import { isApiError, NETWORK_UNAVAILABLE } from "./http";

/**
 * Map an API failure to a stable i18n key under `dashboard.errors.*`.
 * Contract clients depend only on HTTP status + `error.code`; anything
 * unrecognized falls back to the generic message.
 */
function dashboardErrorKey(error: unknown): string {
	if (!isApiError(error)) return "generic";
	if (error.code === NETWORK_UNAVAILABLE) return "network";
	switch (error.status) {
		case 401:
			return "unauthenticated";
		case 403:
			return "forbidden";
		case 404:
			return "notFound";
		case 409:
			return "conflict";
		case 422:
			return "invalidPackage";
		case 429:
			return "rateLimited";
		default:
			break;
	}
	switch (error.code) {
		case "unauthenticated":
			return "unauthenticated";
		case "forbidden":
			return "forbidden";
		case "conflict":
			return "conflict";
		case "quota_exceeded":
			return "quotaExceeded";
		case "invalid_package":
			return "invalidPackage";
		case "rate_limited":
			return "rateLimited";
		case "content_not_found":
			return "notFound";
		default:
			return "generic";
	}
}

/** Localized message for an API failure; falls back to the server's own text for 422s. */
export function describeApiError(t: TFunction, error: unknown): string {
	const key = dashboardErrorKey(error);
	const base = t(`dashboard.errors.${key}`);
	if (isApiError(error) && error.code === "invalid_package" && error.message) {
		return `${base} ${error.message}`;
	}
	return base;
}
