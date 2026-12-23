import { bindings, defineConfig } from "cf/config";
import catalogDeployment from "../catalog/deployment.json";
import deployment from "./deployment.json";

// Keep the production Worker identity stable. cf modes are full Worker
// configurations: "preview" must never accidentally replace production.
// The deployable unit is the Build Output assembled by
// `bun run services/publisher/scripts/build-output.ts` (bundle +
// worker.config.json with the D1/archive/secret bindings); deploy with
// `cf deploy --prebuilt --mode <mode>`. This file mirrors the same
// bindings for `cf dev` / non-prebuilt tooling and documents intent —
// `cf deploy --prebuilt` reads only the Build Output tree.
//
// Archive backend comes from `deployment.json` → `assetBackend`:
// `"r2"` binds the `ARCHIVES` R2 bucket; `"s3"` (Backblaze B2, #1019)
// declares the `ASSET_S3_*` contract instead — credentials as secret
// bindings, endpoint/region/bucket as text bindings when present in the
// process environment (same names the deploy env injects).
//
// Secrets (`GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_WEBHOOK_SECRET`, and the
// S3 keys under `assetBackend: "s3"`) are declared as secret bindings and
// provisioned through the secret manager; non-secret vars are optional
// `text` bindings supplied at build time by build-output.ts (see that
// script's header).
const baseWorker = {
	entrypoint: "./dist/worker.js",
	compatibilityDate: "2026-11-17",
	// `global_fetch_strictly_public` routes global fetch() via the public
	// internet so same-account worker→worker reads (the official catalog
	// upstream, Issue #1038) are not rejected with error 1042.
	compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
	workersDev: true,
	previewUrls: false,
};

const S3_TEXT_VARS = [
	"ASSET_S3_ENDPOINT",
	"ASSET_S3_REGION",
	"ASSET_S3_BUCKET",
] as const;

export default defineConfig(({ mode }) => {
	const target =
		mode === "preview" ? deployment.preview : deployment.production;
	const assetEnv: Record<string, unknown> =
		"assetBackend" in target && target.assetBackend === "s3"
			? {
					ASSET_S3_ACCESS_KEY_ID: bindings.secret(),
					ASSET_S3_SECRET_ACCESS_KEY: bindings.secret(),
					...Object.fromEntries(
						S3_TEXT_VARS.filter((name) => process.env[name]).map((name) => [
							name,
							bindings.text(process.env[name] as string),
						]),
					),
				}
			: { ARCHIVES: bindings.r2({ name: target.r2BucketName }) };
	return {
		worker: {
			...baseWorker,
			name: target.worker,
			env: {
				DB: bindings.d1({
					name: target.d1DatabaseName,
					...(target.d1DatabaseId ? { id: target.d1DatabaseId } : {}),
				}),
				...assetEnv,
				// Unified catalog read face (Issue #1023): the official
				// Git-managed plane of the SAME environment, mirrored from
				// services/catalog/deployment.json (canonical registry).
				OFFICIAL_CATALOG_ORIGIN: bindings.text(catalogDeployment[mode].origin),
				GITHUB_WEBHOOK_SECRET: bindings.secret(),
				GITHUB_OAUTH_CLIENT_SECRET: bindings.secret(),
				GOOGLE_OAUTH_CLIENT_SECRET: bindings.secret(),
			},
		},
	};
});
