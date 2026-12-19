import { bindings, defineConfig } from "cf/config";
import deployment from "./deployment.json";

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
// The deployable unit is the Build Output assembled by
// `bun run services/publisher/scripts/build-output.ts` (bundle +
// worker.config.json with the D1/R2/secret bindings); deploy with
// `cf deploy --prebuilt --mode <mode>`. This file mirrors the same
// bindings for `cf dev` / non-prebuilt tooling and documents intent —
// `cf deploy --prebuilt` reads only the Build Output tree.
//
// Secrets (`GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`) are
// declared as secret bindings and provisioned through the secret manager;
// non-secret vars are optional `text` bindings supplied at build time by
// build-output.ts (see that script's header).
const baseWorker = {
	entrypoint: "./dist/worker.js",
	compatibilityDate: "2026-11-17",
	compatibilityFlags: ["nodejs_compat"],
	workersDev: true,
	previewUrls: false,
};

export default defineConfig(({ mode }) => {
	const target =
		mode === "preview" ? deployment.preview : deployment.production;
	return {
		worker: {
			...baseWorker,
			name: target.worker,
			env: {
				DB: bindings.d1({
					name: target.d1DatabaseName,
					...(target.d1DatabaseId ? { id: target.d1DatabaseId } : {}),
				}),
				ARCHIVES: bindings.r2({ name: target.r2BucketName }),
				GITHUB_WEBHOOK_SECRET: bindings.secret(),
				GITHUB_OAUTH_CLIENT_SECRET: bindings.secret(),
			},
		},
	};
});
