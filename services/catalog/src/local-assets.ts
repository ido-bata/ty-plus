import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CatalogAssetSource } from "./handler";

/**
 * Filesystem-backed asset source for local runs and tests. It mirrors the
 * deploy output layout produced by the publish pipeline:
 *
 *   <root>/<contentId>/r<revision>/<fileName>
 *
 * Path safety is not this function's job alone: callers must only pass
 * segments that already passed the handler's manifest-bound validation
 * (slug pattern, revision regex, file-name pattern). The source additionally
 * re-checks for separators so a misconfigured root can never turn into a
 * traversal.
 */
export function createFsAssetSource(root: string): CatalogAssetSource {
	return {
		async get(
			contentId: string,
			revision: number,
			fileName: string,
		): Promise<Uint8Array<ArrayBuffer> | null> {
			if (
				contentId.includes("/") ||
				contentId.includes("\\") ||
				contentId.includes("..")
			) {
				return null;
			}
			if (
				fileName.includes("/") ||
				fileName.includes("\\") ||
				fileName.includes("..")
			) {
				return null;
			}
			const filePath = join(root, contentId, `r${revision}`, fileName);
			try {
				const bytes = await readFile(filePath);
				return new Uint8Array(bytes);
			} catch {
				return null;
			}
		},
	};
}

/**
 * In-memory asset source for tests that do not want a filesystem at all.
 */
export function createInMemoryAssetSource(
	assets: Map<string, Uint8Array<ArrayBuffer>>,
): CatalogAssetSource {
	return {
		async get(contentId, revision, fileName) {
			return (
				assets.get(`${contentId}\u0000${revision}\u0000${fileName}`) ?? null
			);
		},
	};
}
