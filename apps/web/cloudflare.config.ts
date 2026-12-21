import { bindings, defineConfig } from "cf/config";
import publisherDeployment from "../../services/publisher/deployment.json" with { type: "json" };

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
const baseWorker = {
	entrypoint: "@tanstack/react-start/server-entry",
	compatibilityDate: "2026-11-17",
	compatibilityFlags: ["nodejs_compat"],
	workersDev: true,
};

// Same-origin relay target for `/auth/v1/*`, `/publisher/v1/*`,
// `/catalog/v1/*` and `/assets/*` (Issue #1013, ADR-0009). The publisher
// plane lives on a DIFFERENT Cloudflare account (Catalog Free) than this
// web Worker, so a `PUBLISHER` service binding cannot be declared —
// Cloudflare rejects cross-account bindings at deploy time (error 10143,
// Issue #1041). The relay therefore uses the `TY_PLUS_PUBLISHER_ORIGIN`
// text binding, baked per mode from `services/publisher/deployment.json`
// (the canonical registry, same pattern as the publisher's own
// `OFFICIAL_CATALOG_ORIGIN`). `publisher-relay.ts` still prefers a
// `PUBLISHER` binding when one exists, keeping the same-account topology
// possible without code changes.
export default defineConfig(({ mode }) => ({
	worker: {
		...baseWorker,
		name: mode === "preview" ? "ty-plus-web-preview" : "ty-plus-web",
		env: {
			TY_PLUS_PUBLISHER_ORIGIN: bindings.text(
				publisherDeployment[mode].origin,
			),
		},
	},
}));
