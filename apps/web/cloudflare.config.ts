import { bindings, defineConfig } from "cf/config";

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
const baseWorker = {
	entrypoint: "@tanstack/react-start/server-entry",
	compatibilityDate: "2026-11-17",
	compatibilityFlags: ["nodejs_compat"],
	workersDev: true,
};

// Same-origin relay target for `/auth/v1/*`, `/publisher/v1/*`,
// `/catalog/v1/*` and `/assets/*` (Issue #1013, ADR-0009). The web Worker
// binds the publisher Worker of the matching environment: preview web ->
// `ty-plus-publisher-preview`, production web -> `ty-plus-publisher`.
// Deploy order matters — the publisher Worker must exist before the web
// Worker that binds it (see docs/architecture/catalog/deploy.md).
// `TY_PLUS_PUBLISHER_ORIGIN` remains available as a text-var fallback for
// topologies where a service binding is not possible.
const PUBLISHER_WORKER = {
	preview: "ty-plus-publisher-preview",
	production: "ty-plus-publisher",
} as const;

export default defineConfig(({ mode }) => ({
	worker: {
		...baseWorker,
		name: mode === "preview" ? "ty-plus-web-preview" : "ty-plus-web",
		env: {
			PUBLISHER: bindings.worker({
				worker:
					mode === "preview"
						? PUBLISHER_WORKER.preview
						: PUBLISHER_WORKER.production,
			}),
		},
	},
}));
