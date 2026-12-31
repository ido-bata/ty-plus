#!/usr/bin/env bun
/**
 * Bundle the publisher Worker entry into a single deployable file.
 *
 * Usage:
 *
 *   bun run services/publisher/scripts/build-worker.ts
 *
 * Output: `services/publisher/dist/worker.js` (ESM, self-contained — no
 * external imports left). The bundle is the unit `cf deploy --prebuilt`
 * uploads via the Build Output assembled by `build-output.ts`.
 *
 * The entry (`src/worker/entry.ts`) wires D1 (`DB`), R2 (`ARCHIVES`) and
 * the secret env bindings into `createPublisherHandlerFromEnv`; nothing
 * else is reachable from the bundle.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const serviceRoot = join(scriptDir, "..");
const outDir = join(serviceRoot, "dist");
const outFile = join(outDir, "worker.js");

const result = await Bun.build({
	entrypoints: [join(serviceRoot, "src", "worker", "entry.ts")],
	target: "browser",
	format: "esm",
	// Workers get deployed as a single file; code splitting is off so the
	// bundle never references sibling chunks that cf would have to upload.
	splitting: false,
	minify: false,
	outdir: outDir,
	naming: "worker.js",
	define: {
		// Keep `process.env` references (pulled in transitively by deps)
		// from leaking Node assumptions into the Workers runtime.
		"process.env.NODE_ENV": JSON.stringify("production"),
	},
});

if (!result.success) {
	console.error("publisher worker build: FAILED");
	for (const log of result.logs) {
		console.error(String(log));
	}
	process.exit(1);
}

// Sanity-check the artifact shape before declaring success: a valid ESM
// bundle that a Workers runtime can evaluate.
const output = result.outputs[0];
if (!output) {
	console.error("publisher worker build: no output produced");
	process.exit(1);
}
const bundle = await output.text();
if (!/export\s+default|export\s*\{[^}]*\bas\s+default\b/.test(bundle)) {
	console.error(
		"publisher worker build: bundle does not export a default Worker entry",
	);
	process.exit(1);
}

console.log(`publisher worker build: OK — ${outFile}`);
