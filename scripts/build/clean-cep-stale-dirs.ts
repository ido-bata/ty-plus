/**
 * Removes stale CEP output so incremental builds do not leave mixed layouts:
 * - legacy `management/...` tree from older shell paths
 * - previous `assets/` tree (Vite uses `emptyOutDir: false` on the bundle dir)
 *
 * Only the directory for this build's flavor is cleaned (#966): a release
 * build must not touch `dist/cep-dev`, which the dev extension symlink serves.
 */
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { cepDistDirForBuildMode } from "../cep/bundle-dir";

const bundleDir = path.resolve("dist", cepDistDirForBuildMode());
const staleRelPaths = ["management", "assets"];

for (const rel of staleRelPaths) {
	const p = path.join(bundleDir, rel);
	if (existsSync(p)) {
		rmSync(p, { recursive: true, force: true });
		console.log("[clean-cep-stale-dirs] removed", p);
	}
}
