#!/usr/bin/env bun
/**
 * CLI wrapper for the catalog publish pipeline.
 *
 * Usage:
 *
 *   bun run services/catalog/scripts/publish.ts --contents <dir> --out <dir>
 *
 * Exits 0 after writing a complete manifest + asset tree, or 1 with a
 * validation report and WITHOUT touching the existing output when any entry
 * failed validation.
 */
import { parseArgs } from "node:util";
import { publishCatalog } from "../src/publish";

function usage(): never {
	console.error(
		"Usage: bun run services/catalog/scripts/publish.ts --contents <dir> --out <dir>",
	);
	process.exit(1);
}

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: {
		contents: { type: "string" },
		out: { type: "string" },
	},
	strict: true,
});

if (!values.contents || !values.out) {
	usage();
}

const result = await publishCatalog({
	contentsDir: values.contents,
	outDir: values.out,
});

if (!result.ok) {
	console.error("catalog publish: FAILED — output was not modified.");
	for (const issue of result.issues) {
		console.error(
			`  - ${issue.contentId ?? "(manifest)"}${issue.field ? ` [${issue.field}]` : ""}: ${issue.message}`,
		);
	}
	for (const skipped of result.skipped) {
		console.error(`  - ${skipped.contentId}: skipped (${skipped.reason})`);
	}
	process.exit(1);
}

console.log(
	`catalog publish: OK — ${result.manifest.entries.length} entr(ies), ${result.assetPaths.length} asset(s).`,
);
for (const skipped of result.skipped) {
	console.log(`  skipped ${skipped.contentId}: ${skipped.reason}`);
}
console.log(`  manifest: ${result.manifestPath}`);
