#!/usr/bin/env bun
/**
 * Bundle the catalog delivery face into a single deployable Worker file.
 *
 * Usage:
 *
 *   bun run services/catalog/scripts/build-worker.ts
 *
 * Output: `services/catalog/dist/worker.js` (ESM, self-contained — no
 * external imports left). The bundle is the unit `cf deploy` uploads; the
 * publish pipeline output (manifest + assets) is supplied separately as
 * Static Assets.
 *
 * `src/index.ts` re-exports the delivery face (`createCatalogHandler`) and
 * the wire types. `ajv` / schema validation is publish-time only and is not
 * part of the Worker runtime bundle.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const serviceRoot = join(scriptDir, "..");
const outDir = join(serviceRoot, "dist");
const outFile = join(outDir, "worker.js");

const result = await Bun.build({
	entrypoints: [join(serviceRoot, "scripts", "worker-entry.ts")],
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
	console.error("catalog worker build: FAILED");
	for (const log of result.logs) {
		console.error(String(log));
	}
	process.exit(1);
}

// Sanity-check the artifact shape before declaring success: a valid ESM
// bundle that a Workers runtime can evaluate.
const output = result.outputs[0];
if (!output) {
	console.error("catalog worker build: no output produced");
	process.exit(1);
}
const bundle = await output.text();
if (!/export\s+default|export\s*\{[^}]*\bas\s+default\b/.test(bundle)) {
	console.error(
		"catalog worker build: bundle does not export a default Worker entry",
	);
	process.exit(1);
}

console.log(`catalog worker build: OK — ${outFile}`);
