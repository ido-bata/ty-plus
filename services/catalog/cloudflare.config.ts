import { defineConfig } from "cf/config";

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
// The entrypoint is the bundle produced by
// `bun run services/catalog/scripts/build-worker.ts` (dist/worker.js);
// run that build before `cf deploy`.
//
// The publish pipeline output (catalog-manifest.json + asset tree) is
// deployed as Static Assets alongside the Worker; the Worker reads it
// through the `ASSETS` binding (see scripts/worker-entry.ts).
const baseWorker = {
	entrypoint: "./dist/worker.js",
	compatibilityDate: "2026-11-17",
	compatibilityFlags: ["nodejs_compat"],
	workersDev: true,
};

export default defineConfig(({ mode }) => ({
	worker: {
		...baseWorker,
		name: mode === "preview" ? "ty-plus-catalog-preview" : "ty-plus-catalog",
	},
}));
