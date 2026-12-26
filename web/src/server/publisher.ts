import {
	publisherUpstreamFromEnv,
	relayPublisherRequest,
} from "./publisher-relay";

/**
 * Server-side entry used by the `/auth/v1/$`, `/publisher/v1/$`,
 * `/catalog/v1/$` and `/assets/$` server routes (Issue #1013).
 *
 * Resolves the publisher upstream per request — Workers inject `env` per
 * request via the `cloudflare:workers` virtual module, which does not exist
 * under plain Node (vitest), so the import is guarded and resolution falls
 * through to the injectable path used by tests.
 */

async function cloudflareEnv(): Promise<Record<string, unknown> | undefined> {
	try {
		const mod = (await import("cloudflare:workers")) as {
			env?: Record<string, unknown>;
		};
		return mod.env;
	} catch {
		return undefined;
	}
}

export async function resolvePublisherUpstream() {
	return publisherUpstreamFromEnv(await cloudflareEnv());
}

/**
 * Relay an inbound same-origin request to the publisher Worker. Returns a
 * contract-shaped `503 service_unavailable` envelope when no upstream is
 * configured (e.g. local `vite dev` without a publisher deployment).
 */
export async function relayPublisher(request: Request): Promise<Response> {
	const upstream = await resolvePublisherUpstream();
	if (!upstream) {
		return Response.json(
			{
				error: {
					code: "service_unavailable",
					message: "Publisher upstream is not configured.",
				},
			},
			{ status: 503, headers: { "cache-control": "no-store" } },
		);
	}
	return relayPublisherRequest(request, upstream);
}
