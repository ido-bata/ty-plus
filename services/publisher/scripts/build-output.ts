#!/usr/bin/env bun
/**
 * Assemble the deployable Build Output v1 for the publisher Worker
 * (ADR-0009 dynamic publishing plane).
 *
 * Usage:
 *
 *   bun run services/publisher/scripts/build-output.ts --mode preview
 *
 * Pipeline:
 *   1. bundle   — bundle `src/worker-entry.ts` into `dist/worker.js`
 *                 (build-worker.ts)
 *   2. assemble — write the cf CLI Build Output v1 layout at
 *                 `.cloudflare/output/v1/`:
 *
 *     .cloudflare/output/v1/
 *     ├── config.json                      (producer + build context)
 *     └── workers/default/
 *         ├── worker.config.json           (bindings + manifest)
 *         └── bundle/index.js              (single-file ESM Worker)
 *
 * `cf deploy --prebuilt` reads ONLY this tree — `cloudflare.config.ts` is
 * not consulted at deploy time — so every binding the Worker needs (D1
 * `DB`, the archive backend, secret declarations, optional text vars) is
 * recorded in `worker.config.json` here. Resource names and the archive
 * backend (`assetBackend`) come from `deployment.json`; the operator
 * fills `d1DatabaseId` after `cf d1 create` (see
 * docs/architecture/catalog/deploy.md).
 *
 * Archive backend (`deployment.json` → `assetBackend`):
 *   - `"r2"` (default when absent): emits the `ARCHIVES` R2 binding.
 *   - `"s3"`: emits no R2 binding; instead declares the S3-compatible
 *     credentials as `secret` bindings (`ASSET_S3_ACCESS_KEY_ID`,
 *     `ASSET_S3_SECRET_ACCESS_KEY`) and bakes the non-secret endpoint /
 *     region / bucket as `text` bindings when supplied at build time via
 *     the same-named environment variables (e.g. injected from Infisical).
 *     Missing text vars are warned about, not fatal — the Worker fails
 *     closed with 503 until the deployment supplies them.
 *
 * Non-secret runtime configuration is optional and supplied at build time
 * through the operator environment (never committed):
 *   TY_PLUS_PUBLISHER_OAUTH_CLIENT_ID       -> GITHUB_OAUTH_CLIENT_ID
 *   TY_PLUS_PUBLISHER_OAUTH_REDIRECT_URI    -> GITHUB_OAUTH_REDIRECT_URI
 *   TY_PLUS_PUBLISHER_ADMIN_GITHUB_USER_IDS -> TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS
 *   TY_PLUS_PUBLISHER_GOOGLE_CLIENT_ID      -> GOOGLE_OAUTH_CLIENT_ID
 *   TY_PLUS_PUBLISHER_GOOGLE_REDIRECT_URI   -> GOOGLE_OAUTH_REDIRECT_URI
 *   TY_PLUS_PUBLISHER_ADMIN_GOOGLE_SUBJECTS -> TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS
 * Secret values (`GITHUB_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_CLIENT_SECRET`,
 * `GITHUB_WEBHOOK_SECRET`) are declared as `secret` bindings and set on the
 * Worker through the secret manager / `cf` secret flow — never baked into
 * the Build Output.
 */
import { rm } from "node:fs/promises";
import { parseArgs } from "node:util";
import catalogDeployment from "../../catalog/deployment.json";
import deployment from "../deployment.json";

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		mode: { type: "string", default: "preview" },
	},
	strict: true,
});

const mode = values.mode;
if (mode !== "preview" && mode !== "production") {
	console.error(`build-output: unsupported mode "${mode}"`);
	process.exit(1);
}

const target = deployment[mode];
const serviceRoot = new URL("..", import.meta.url).pathname;
const outDir = `${serviceRoot}/dist`;

// 1. Bundle the Worker.
const repoRoot = new URL("../../..", import.meta.url).pathname;
const build = Bun.spawnSync(
	["bun", "run", "services/publisher/scripts/build-worker.ts"],
	{ cwd: repoRoot },
);
if (build.exitCode !== 0) {
	console.error(new TextDecoder().decode(build.stderr));
	console.error("build-output: worker bundle failed");
	process.exit(1);
}
console.log("build-output: worker bundle OK");

// 2. Assemble the Build Output v1 tree.
const outputDir = `${serviceRoot}/.cloudflare/output`;
const outputRoot = `${outputDir}/v1`;
const workerDir = `${outputRoot}/workers/default`;
const digestPath = `${outputDir}/digests.json`;

const env: Record<string, unknown> = {
	DB: {
		type: "d1",
		name: target.d1DatabaseName,
		...(target.d1DatabaseId ? { id: target.d1DatabaseId } : {}),
	},
	GITHUB_WEBHOOK_SECRET: { type: "secret" },
	GITHUB_OAUTH_CLIENT_SECRET: { type: "secret" },
	GOOGLE_OAUTH_CLIENT_SECRET: { type: "secret" },
};

// Archive backend: `r2` keeps the R2 binding; `s3` (Backblaze B2) drops it
// and declares the ASSET_S3_* contract instead. The Worker picks R2 when
// the binding exists and falls back to S3 otherwise (worker-entry.ts).
const assetBackend =
	"assetBackend" in target && target.assetBackend === "s3" ? "s3" : "r2";
if (assetBackend === "r2") {
	env.ARCHIVES = { type: "r2", name: target.r2BucketName };
} else {
	env.ASSET_S3_ACCESS_KEY_ID = { type: "secret" };
	env.ASSET_S3_SECRET_ACCESS_KEY = { type: "secret" };
	const s3TextVars = [
		"ASSET_S3_ENDPOINT",
		"ASSET_S3_REGION",
		"ASSET_S3_BUCKET",
	] as const;
	const missing: string[] = [];
	for (const name of s3TextVars) {
		const value = process.env[name];
		if (typeof value === "string" && value.trim().length > 0) {
			env[name] = { type: "text", value };
		} else {
			missing.push(name);
		}
	}
	if (missing.length > 0) {
		console.warn(
			`build-output: assetBackend=s3 but ${missing.join(", ")} not set — ` +
				"the deployed Worker will answer 503 until they are supplied",
		);
	}
}

// The unified catalog read face (Issue #1023) merges the official
// Git-managed plane into `/catalog/v1`, so the publisher Worker always
// needs the official catalog origin of the SAME environment — taken
// from services/catalog/deployment.json, the canonical registry.
env.OFFICIAL_CATALOG_ORIGIN = {
	type: "text",
	value: catalogDeployment[mode].origin,
};

// Optional non-secret vars: baked only when the operator supplies them at
// build time. Absent vars leave the corresponding auth routes fail-soft
// (OAuth endpoints answer `service_unavailable`; the rest of the plane is
// unaffected).
const optionalVars: Array<[string, string]> = [
	["GITHUB_OAUTH_CLIENT_ID", "TY_PLUS_PUBLISHER_OAUTH_CLIENT_ID"],
	["GITHUB_OAUTH_REDIRECT_URI", "TY_PLUS_PUBLISHER_OAUTH_REDIRECT_URI"],
	[
		"TY_PLUS_AUTH_ADMIN_GITHUB_USER_IDS",
		"TY_PLUS_PUBLISHER_ADMIN_GITHUB_USER_IDS",
	],
	["GOOGLE_OAUTH_CLIENT_ID", "TY_PLUS_PUBLISHER_GOOGLE_CLIENT_ID"],
	["GOOGLE_OAUTH_REDIRECT_URI", "TY_PLUS_PUBLISHER_GOOGLE_REDIRECT_URI"],
	[
		"TY_PLUS_AUTH_ADMIN_GOOGLE_SUBJECTS",
		"TY_PLUS_PUBLISHER_ADMIN_GOOGLE_SUBJECTS",
	],
];
for (const [binding, buildEnv] of optionalVars) {
	const value = process.env[buildEnv];
	if (typeof value === "string" && value.trim().length > 0) {
		env[binding] = { type: "text", value };
	}
}

await rm(digestPath, { force: true });
await rm(outputRoot, { force: true, recursive: true });
await Bun.write(
	`${workerDir}/bundle/index.js`,
	Bun.file(`${outDir}/worker.js`),
);
await Bun.write(
	`${workerDir}/worker.config.json`,
	JSON.stringify(
		{
			name: target.worker,
			compatibilityDate: "2026-11-17",
			// Keep in sync with cloudflare.config.ts — see its comment for
			// why `global_fetch_strictly_public` is required (Issue #1038).
			compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
			workersDev: true,
			previewUrls: false,
			env,
			// A complete manifest is required for the deploy to resolve the
			// entry module.
			manifest: {
				type: "complete",
				mainModule: "index.js",
				modules: { "index.js": { type: "esm" } },
			},
		},
		null,
		"\t",
	),
);

// config.json mirrors the catalog project's producer metadata.
// `isPreview` stays false for both targets: it selects the CLI's version-
// preview mechanism, not our standalone preview Worker.
await Bun.write(
	`${outputRoot}/config.json`,
	JSON.stringify({
		producer: { name: "ty-plus-publisher", version: "1.0.0" },
		buildContext: { isPreview: false, mode },
	}),
);

// Digest manifest for the exact Build Output tree (same contract as the
// catalog output: the deploy job re-computes and compares before deploy).
const digestEntries: Record<string, string> = {};
const files = new Bun.Glob("**/*").scan({ cwd: outputRoot, onlyFiles: true });
for await (const rel of files) {
	const bytes = new Uint8Array(
		await Bun.file(`${outputRoot}/${rel}`).arrayBuffer(),
	);
	const digest = await crypto.subtle.digest("SHA-256", bytes);
	digestEntries[rel] = [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}
await Bun.write(digestPath, JSON.stringify(digestEntries, null, "\t"));

console.log(
	`build-output: OK — ${outputRoot} (${Object.keys(digestEntries).length} files)`,
);
