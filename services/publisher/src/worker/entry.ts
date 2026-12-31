import {
	createPublisherHandlerFromEnv,
	type PublisherWorkerEnv,
	s3AssetStoreConfigFromEnv,
} from "../index";

/**
 * Cloudflare Workers entrypoint for the dynamic publishing plane
 * (ADR-0009): `/auth/v1`, `/publisher/v1`, `/webhooks/github`, and the
 * dynamic `/catalog/v1` + `/assets/*` read face on one origin.
 *
 * All state arrives through bindings — `DB` (D1, migrations 0001–0003)
 * and archive storage: `ARCHIVES` (R2 binding) when present, otherwise
 * the S3-compatible `ASSET_S3_*` configuration (Backblaze B2 — #1019) —
 * and secrets through `env` (`GITHUB_OAUTH_CLIENT_SECRET`,
 * `GITHUB_WEBHOOK_SECRET`, injected from the deployment secret manager).
 * Non-secret configuration (`GITHUB_OAUTH_CLIENT_ID`,
 * `GITHUB_OAUTH_REDIRECT_URI`, `TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS`) arrives
 * as plain `text` bindings; absent OAuth credentials fail soft inside the
 * auth handler instead of breaking the Worker.
 *
 * The composed handler is rebuilt per request: the stores are thin
 * adapters over the bindings, so construction is cheap and always sees the
 * current `env` (Workers inject env per request, never at module scope).
 */

const SERVICE_UNAVAILABLE = {
	error: {
		code: "service_unavailable",
		message: "Publisher storage bindings are not configured.",
	},
} as const;

export default {
	async fetch(request: Request, env: PublisherWorkerEnv): Promise<Response> {
		// Fail closed with the contract error envelope when the D1 binding or
		// every archive backend (R2 binding / complete ASSET_S3_* set) is
		// absent (e.g. a preview deploy before provisioning) instead of
		// throwing inside a store adapter.
		if (!env.DB || (!env.ARCHIVES && !s3AssetStoreConfigFromEnv(env))) {
			return Response.json(SERVICE_UNAVAILABLE, {
				status: 503,
				headers: { "cache-control": "no-store" },
			});
		}
		const handle = createPublisherHandlerFromEnv(env);
		return handle(request);
	},
};
