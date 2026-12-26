import { bindings, defineConfig } from "cf/config";
import deployment from "./deployment.json";

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
// The entrypoint is the bundle produced by
// `bun run services/catalog/scripts/build-worker.ts` (dist/worker.js).
// The full deployable Build Output (bundle + publish output assets) is
// assembled by `bun run services/catalog/scripts/build-output.ts`; deploy
// with `cf deploy --prebuilt --mode <mode>`.
//
// The publish pipeline output (catalog-manifest.json + asset tree) is the
// Build Output assets directory; the Worker reads it through the `ASSETS`
// binding (see scripts/worker-entry.ts). `runWorkerFirst: true` routes every
// request through the Worker first, so the public-availability judgment in
// the handler also governs direct asset/manifest URLs — the raw Static
// Assets tree can never bypass it (ADR-0008, api-contract.md 公開判定).
const baseWorker = {
	entrypoint: "./dist/worker.js",
	compatibilityDate: "2026-11-17",
	compatibilityFlags: ["nodejs_compat"],
	workersDev: true,
	previewUrls: false,
	assets: { runWorkerFirst: true },
	bindings: { ASSETS: bindings.assets() },
};

export default defineConfig(({ mode }) => ({
	worker: {
		...baseWorker,
		name:
			mode === "preview"
				? deployment.preview.worker
				: deployment.production.worker,
	},
}));
