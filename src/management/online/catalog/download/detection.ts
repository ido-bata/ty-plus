import type {
	CatalogAssetSelection,
	CatalogEntryFile,
} from "@/management/online/contract";
import type { PresetType } from "@/management/preset/contract";

/**
 * On-disk layout resolution for catalog loose-file downloads.
 *
 * NET-010 downloads happen inside the Rust runtime (`online.download`), so
 * the TS side never sees the preset body. The save identity therefore comes
 * from the catalog entry's declared `files[]` metadata — never from the
 * display title — and the destination is keyed by content id + revision so
 * two different entries can never collide on one managed path.
 */

// ===== Supported loose-file assets =====

/**
 * Extensions the `online.download` loose-file path can actually install.
 * Anything else — package archives (`.zip`), native plugins (`.aex`,
 * `.plugin`), multi-file payloads — has no compatible install contract on
 * this path and must be rejected explicitly instead of being saved under a
 * guessed extension.
 */
const SUPPORTED_ASSET_TYPES: Readonly<Record<string, PresetType>> = {
	".jsx": "script",
	".jsxbin": "script",
	".js": "script",
	".ffx": "preset",
};

const lowerExtension = (fileName: string): string => {
	const dot = fileName.lastIndexOf(".");
	return dot > 0 ? fileName.slice(dot).toLowerCase() : "";
};

/** A catalog content id must stay a single safe path segment. */
const isSafePathSegment = (value: string): boolean =>
	value.length > 0 &&
	!value.includes("/") &&
	!value.includes("\\") &&
	value !== "." &&
	value !== "..";

type CatalogAssetRejection =
	| "missing-files"
	| "multi-file"
	| "unsafe-file-name"
	| "invalid-file-metadata"
	| "unsafe-identity"
	| "unsupported-type";

type CatalogAssetLayout = {
	/** Declared asset selection, e.g. `fit-selection.jsx` at revision 1. */
	expected: CatalogAssetSelection;
	/** Preset type implied by the declared file extension. */
	presetType: PresetType;
	/** Managed-root-relative directory, e.g. `downloads/work-area-r1`. */
	destinationDir: string;
};

export type CatalogAssetResolution =
	| { ok: true; layout: CatalogAssetLayout }
	| { ok: false; reason: CatalogAssetRejection };

/**
 * Resolve the managed destination for a catalog loose-file download.
 *
 * The catalog entry must declare exactly one file whose extension maps to an
 * installable preset type. The directory is keyed by `presetId` (the catalog
 * content id) and `revision`, so identical display titles on different
 * entries can never overwrite each other, and a re-download of the same
 * revision lands on the same verified path.
 */
export const resolveCatalogAssetLayout = (input: {
	presetId: string;
	revision: number;
	files: readonly CatalogEntryFile[] | undefined;
}): CatalogAssetResolution => {
	const files = input.files;
	if (!files || files.length === 0) {
		return { ok: false, reason: "missing-files" };
	}
	if (files.length !== 1) {
		return { ok: false, reason: "multi-file" };
	}
	if (
		!isSafePathSegment(input.presetId) ||
		!Number.isInteger(input.revision) ||
		input.revision < 1 ||
		input.revision > 0xffffffff
	) {
		return { ok: false, reason: "unsafe-identity" };
	}

	const [file] = files;
	// The declared name must already be a plain file name: sanitizing a
	// path-bearing name would silently change the asset identity.
	if (
		!file?.name ||
		file.name.length > 255 ||
		/[^a-zA-Z0-9._-]/.test(file.name) ||
		file.name === "." ||
		file.name === ".."
	) {
		return { ok: false, reason: "unsafe-file-name" };
	}
	if (
		!Number.isSafeInteger(file.size) ||
		file.size < 1 ||
		file.sha256.length !== 64 ||
		/[^a-fA-F0-9]/.test(file.sha256)
	) {
		return { ok: false, reason: "invalid-file-metadata" };
	}

	const presetType = SUPPORTED_ASSET_TYPES[lowerExtension(file.name)];
	if (!presetType) {
		return { ok: false, reason: "unsupported-type" };
	}

	return {
		ok: true,
		layout: {
			expected: {
				revision: input.revision,
				fileName: file.name,
				sizeBytes: file.size,
				sha256: file.sha256,
			},
			presetType,
			destinationDir: `downloads/${input.presetId}-r${input.revision}`,
		},
	};
};
