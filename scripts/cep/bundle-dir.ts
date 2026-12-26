import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * CEP bundle output directories under `dist/`.
 *
 * `cep-dev` holds the development flavor (`TY_PLUS_CEP_BUILD_MODE=development`,
 * Extension Ids `app.ty-plus.dev.*`) and `cep-release` holds the release flavor
 * (Extension Ids `app.ty-plus.*`). They are kept separate so `bun run build` and
 * `release:candidate` can never clobber the dev bundle that the
 * `app.ty-plus.dev` extension symlink points at (#966).
 */
export const CEP_DEV_DIR = "cep-dev";
export const CEP_RELEASE_DIR = "cep-release";

/**
 * Release first: CI gates (`check:cep-artifacts`, `check:es3`,
 * `check:bundle-size`, `verify:online-gateway:package`) validate the
 * production bundle produced by `bun run build`, which is the release flavor.
 */
export const CEP_BUNDLE_DIRS = [CEP_RELEASE_DIR, CEP_DEV_DIR] as const;

export type CepBundleDirName = (typeof CEP_BUNDLE_DIRS)[number];

/**
 * Output directory for the Vite/ExtendScript build, derived from the same
 * `TY_PLUS_CEP_BUILD_MODE` signal `cep.config.ts` uses for the Extension Ids,
 * so the directory and the bundle identity cannot disagree (#966).
 */
export const cepDistDirForBuildMode = (
	mode: string | undefined = process.env.TY_PLUS_CEP_BUILD_MODE,
): CepBundleDirName => (mode === "development" ? CEP_DEV_DIR : CEP_RELEASE_DIR);

const MANIFEST_REL = path.join("CSXS", "manifest.xml");

/**
 * Absolute path of the bundle directory that actually holds a built manifest,
 * or `undefined` when neither flavor has been built. Used by post-build
 * consumers that must inspect "the bundle that was just built" without
 * knowing which flavor produced it.
 */
export const findCepBundleDir = (
	distRoot = path.resolve("dist"),
): string | undefined => {
	for (const dir of CEP_BUNDLE_DIRS) {
		const candidate = path.join(distRoot, dir);
		if (existsSync(path.join(candidate, MANIFEST_REL))) return candidate;
	}
	return undefined;
};

const bundleIdForDir = (dirName: string): string | undefined => {
	if (dirName === CEP_DEV_DIR) return "app.ty-plus.dev";
	if (dirName === CEP_RELEASE_DIR) return "app.ty-plus";
	return undefined;
};

const idMatchesFlavor = (id: string, dirName: string): boolean => {
	if (dirName === CEP_DEV_DIR) {
		return id === "app.ty-plus.dev" || id.startsWith("app.ty-plus.dev.");
	}
	// `app.ty-plus.dev*` also starts with `app.ty-plus.`, so the dev family
	// must be excluded explicitly.
	return (
		id === "app.ty-plus" ||
		(id.startsWith("app.ty-plus.") && !id.startsWith("app.ty-plus.dev"))
	);
};

/**
 * Fail when the manifest inside `distRoot` declares Extension Ids of the
 * wrong flavor for its directory — the #966 failure mode where a release
 * bundle sat in `dist/cep-dev` and the dev symlink served release Ids.
 */
export const assertCepBundleIdentity = (distRoot: string): void => {
	const dirName = path.basename(distRoot);
	const expectedBundleId = bundleIdForDir(dirName);
	if (expectedBundleId === undefined) {
		throw new Error(
			`[cep-bundle] cannot determine expected Extension Ids for ${dirName}`,
		);
	}
	const manifestPath = path.join(distRoot, MANIFEST_REL);
	const xml = readFileSync(manifestPath, "utf8");
	const bundleId = xml.match(/ExtensionBundleId="([^"]+)"/)?.[1];
	if (bundleId !== expectedBundleId) {
		throw new Error(
			`[cep-bundle] ${manifestPath} declares ExtensionBundleId="${bundleId ?? "<missing>"}", expected "${expectedBundleId}" for ${dirName}`,
		);
	}
	const offenders = [
		...new Set(
			[...xml.matchAll(/\bId="([^"]+)"/g)]
				.map((match) => match[1] ?? "")
				.filter(
					(id) => id.startsWith("app.ty-plus") && !idMatchesFlavor(id, dirName),
				),
		),
	];
	if (offenders.length > 0) {
		throw new Error(
			`[cep-bundle] ${manifestPath} declares ${dirName}-incompatible Extension Ids: ${offenders.join(", ")}`,
		);
	}
};
