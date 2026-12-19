/**
 * Same-origin relay core for the publisher plane (Issue #1013).
 *
 * `apps/web` serves `/auth/v1/*`, `/publisher/v1/*`, `/catalog/v1/*` and
 * `/assets/*` on its own origin and forwards them verbatim to the publisher
 * Worker. Two upstream shapes are supported:
 *
 * - a **service binding** (`Fetcher`-like `{ fetch }`) — the deployed
 *   topology: `ty-plus-web[-preview]` binds `PUBLISHER` to
 *   `ty-plus-publisher[-preview]` (see `cloudflare.config.ts`);
 * - an **https origin** string — fallback for cross-account or local-dev
 *   topologies (`TY_PLUS_PUBLISHER_ORIGIN`).
 *
 * The relay is deliberately transparent: method, headers (including
 * `Cookie` and the GitHub webhook signature headers), status code, error
 * envelope body, and binary bodies (ZIP uploads/downloads) pass through
 * unmodified. The publisher derives OAuth redirect URIs and catalog asset
 * URLs from the request origin, so the inbound request URL is preserved —
 * the browser always sees the web origin.
 *
 * This module is runtime-agnostic (no `cloudflare:workers` import) so it
 * can be unit/integration tested under plain Node; env resolution lives in
 * `publisher.ts`.
 */

/** Minimal structural type for a Cloudflare service binding (`Fetcher`). */
export interface PublisherServiceBinding {
	fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

/** Upstream target: a service binding, or an `https://` origin URL. */
export type PublisherUpstream = PublisherServiceBinding | string;

/**
 * Resolve the configured upstream from a Worker `env` record. Prefers the
 * `PUBLISHER` service binding; falls back to the `TY_PLUS_PUBLISHER_ORIGIN`
 * text var. Returns `null` when neither is configured.
 */
export function publisherUpstreamFromEnv(
	env: Record<string, unknown> | undefined,
): PublisherUpstream | null {
	const binding = env?.PUBLISHER;
	if (
		typeof binding === "object" &&
		binding !== null &&
		typeof (binding as PublisherServiceBinding).fetch === "function"
	) {
		return binding as PublisherServiceBinding;
	}
	const origin = env?.TY_PLUS_PUBLISHER_ORIGIN;
	if (typeof origin === "string" && origin.trim().length > 0) {
		return origin.trim().replace(/\/+$/, "");
	}
	return null;
}

// Hop-by-hop headers must not be forwarded to an origin upstream. The
// inbound request never carries `host` in Workers, but strip the full set
// defensively for the fetch fallback path.
const HOP_BY_HOP_HEADERS = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade",
]);

const METHODS_WITHOUT_BODY = new Set(["GET", "HEAD"]);

/**
 * Forward `request` to `upstream` and return the upstream `Response`
 * untouched. For a service binding the original `Request` is passed
 * directly (the binding ignores the URL host but the publisher reads
 * `url.origin` for OAuth/catalog URLs, so the web origin is preserved).
 * For an https origin the request is rebuilt against the upstream URL with
 * `redirect: "manual"` so 3xx responses (OAuth start/callback) reach the
 * browser instead of being followed server-side.
 */
export async function relayPublisherRequest(
	request: Request,
	upstream: PublisherUpstream,
): Promise<Response> {
	if (typeof upstream !== "string") {
		return upstream.fetch(request);
	}

	const url = new URL(request.url);
	const target = new URL(`${url.pathname}${url.search}`, upstream);
	const headers = new Headers();
	for (const [name, value] of request.headers) {
		if (!HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
			headers.set(name, value);
		}
	}
	const init: RequestInit = {
		method: request.method,
		headers,
		redirect: "manual",
	};
	if (!METHODS_WITHOUT_BODY.has(request.method.toUpperCase())) {
		// Buffer the body: keeps the code path identical under workerd and
		// Node's fetch (which requires `duplex: "half"` for stream bodies).
		// Publisher payloads are capped at 50 MiB (ZIP_LIMITS).
		init.body = await request.arrayBuffer();
	}
	return fetch(target, init);
}
