/**
 * Ambient types for the `cloudflare:workers` virtual module provided by
 * workerd / `@cloudflare/vite-plugin`. Only `env` is consumed (per-request
 * Worker bindings); the module does not exist under plain Node, which is
 * why `publisher.ts` guards the dynamic import.
 */
declare module "cloudflare:workers" {
	export const env: Record<string, unknown>;
}
