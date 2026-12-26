#!/usr/bin/env bun
/**
 * Assemble the full deployable Build Output v1 for the catalog delivery face.
 *
 * Usage:
 *
 *   bun run services/catalog/scripts/build-output.ts --mode preview
 *
 * Pipeline:
 *   1. publish   — validate preview content and emit manifest + assets
 *                  into dist/deploy/ (catalog-manifest.json + assets/...)
 *   2. bundle    — bundle the Worker entry into dist/worker.js
 *                  (build-worker.ts)
 *   3. assemble  — copy both into the cf CLI Build Output v1 layout at
 *                  .cloudflare/output/v1/:
 *
 *     .cloudflare/output/v1/
 *     ├── config.json                      (producer + build context)
 *     └── workers/default/
 *         ├── worker.config.json           (partial wrangler-style config)
 *         ├── bundle/index.js              (single-file ESM Worker)
 *         └── assets/...                   (catalog-manifest.json + asset tree)
 *
 * The output is the unit `cf deploy --prebuilt` uploads; the same tree is
 * validated by smoke-worker.ts against bundle/index.js + the ASSETS stub.
 */
import { rm, stat } from "node:fs/promises";
import { parseArgs } from "node:util";
import deployment from "../deployment.json";

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		mode: { type: "string", default: "preview" },
		"contents-dir": { type: "string" },
		out: { type: "string" },
	},
	strict: true,
});

const mode = values.mode;
if (mode !== "preview" && mode !== "production") {
	console.error(`build-output: unsupported mode "${mode}"`);
	process.exit(1);
}
if (mode === "production" && values["contents-dir"] !== undefined) {
	console.error(
		"build-output: production must use the tracked catalog originals",
	);
	process.exit(1);
}

const serviceRoot = new URL("..", import.meta.url).pathname;
// Preview deploys publish the preview content original; production deploys
// publish the production original (empty until approved content lands).
const contentsDir =
	values["contents-dir"] ??
	(mode === "preview"
		? `${serviceRoot}/preview-contents`
		: `${serviceRoot}/contents`);
const outDir = values.out ?? `${serviceRoot}/dist`;

// 1. Publish the preview content original into the deploy tree.
const repoRoot = new URL("../../..", import.meta.url).pathname;
const publish = Bun.spawnSync(
	[
		"bun",
		"run",
		"services/catalog/scripts/publish.ts",
		"--contents",
		contentsDir,
		"--out",
		`${outDir}/deploy`,
	],
	{ cwd: repoRoot },
);
if (publish.exitCode !== 0) {
	console.error(new TextDecoder().decode(publish.stderr));
	console.error("build-output: publish failed");
	process.exit(1);
}
console.log("build-output: publish OK");

// 2. Bundle the Worker.
const build = Bun.spawnSync(
	["bun", "run", "services/catalog/scripts/build-worker.ts"],
	{ cwd: repoRoot },
);
if (build.exitCode !== 0) {
	console.error(new TextDecoder().decode(build.stderr));
	console.error("build-output: worker bundle failed");
	process.exit(1);
}
console.log("build-output: worker bundle OK");

// 3. Assemble the Build Output v1 tree.
const outputDir = `${serviceRoot}/.cloudflare/output`;
const outputRoot = `${outputDir}/v1`;
const workerDir = `${outputRoot}/workers/default`;
const digestPath = `${outputDir}/digests.json`;
const sourceOut = `${outDir}/deploy`;
const assetFiles = await Array.fromAsync(
	new Bun.Glob("**/*").scan({ cwd: sourceOut, onlyFiles: true }),
);
if (assetFiles.length > 20_000) {
	throw new Error("catalog exceeds the Workers Free static asset file limit");
}
for (const file of assetFiles) {
	if ((await stat(`${sourceOut}/${file}`)).size > 25 * 1024 * 1024) {
		throw new Error(`catalog asset exceeds the 25 MiB file limit: ${file}`);
	}
}
// Each Build Output must contain only the files published for this run.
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
			name: deployment[mode].worker,
			compatibilityDate: "2026-11-17",
			compatibilityFlags: ["nodejs_compat"],
			workersDev: true,
			previewUrls: false,
			// Worker-first routing + the ASSETS binding must be recorded in the
			// Build Output itself: `cf deploy --prebuilt` uses only the resolved
			// Build Output (cloudflare.config.ts is not read at deploy time),
			// and without them the raw asset tree would be reachable at direct
			// URLs, bypassing the public-availability judgment (#989/#984).
			assets: { runWorkerFirst: true },
			env: { ASSETS: { type: "assets" } },
			// A complete manifest is required for the deploy to resolve the
			// entry module (a partial manifest yields "no main module" and the
			// runWorkerFirst routing is then rejected).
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
// Publish output: manifest at the assets root + the asset tree itself.
await Bun.write(
	`${workerDir}/assets/catalog-manifest.json`,
	Bun.file(`${outDir}/deploy/catalog-manifest.json`),
);
const staged = new Bun.Glob("assets/**/*").scan({ cwd: `${outDir}/deploy` });
for await (const rel of staged) {
	const from = `${outDir}/deploy/${rel}`;
	const to = `${workerDir}/${rel}`;
	await Bun.write(to, Bun.file(from));
}

// config.json mirrors the web project's producer metadata. `producer.version`
// is a string and `buildContext.isPreview` is required by the Build Output v1
// schema (validated by `cf deploy --prebuilt --dry-run`).
// `isPreview` stays false for both targets: it selects the CLI's version-
// preview mechanism (`cf previews deploy`), not our standalone preview
// Worker. The preview target is a full deploy of the worker named
// `ty-plus-catalog-preview` (ADR-0008 preview/production separation).
await Bun.write(
	`${outputRoot}/config.json`,
	JSON.stringify({
		producer: { name: "ty-plus-catalog", version: "1.0.0" },
		buildContext: { isPreview: false, mode },
	}),
);

// Digest manifest for the exact Build Output tree. The deploy job
// re-computes and compares these before deploying, so the artifact that is
// validated in the build job is provably the artifact that gets deployed.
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
