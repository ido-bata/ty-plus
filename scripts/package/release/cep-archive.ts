/**
 * Equivalent to bolt-cep `zxp` / `zip`: packs the built CEP bundle
 * (`dist/cep-release` for release builds, `dist/cep-dev` for development
 * builds — see `--src`) into a folder named ExtensionBundleId.
 * ZXP output is signed with ZXPSignCmd. Zip output is unsigned for manual/dev installs.
 *
 * Also copies the Rust CLI binary (`tools/ty-plus-cli/dist/<platform>/ty-plus[.exe]`)
 * into the staged pack under `bin/<platform>/`. The CLI is built separately by
 * `bun run build:cli`; we look up its staged path here rather than re-building.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { CEP_BUNDLE_DIRS, findCepBundleDir } from "../../cep/bundle-dir";
import { resolveSignZxpConfig, signZxp } from "../sign/zxp";

const EXTENSION_ID = "app.ty-plus";
const PACK_ROOT = path.resolve("dist", "cep-pack");
const STAGED = path.join(PACK_ROOT, EXTENSION_ID);

/**
 * Removes every content-addressed worker version the manifest does not name.
 *
 * The pack must contain exactly the worker the panel expects. Silent extras
 * are not harmless: they ship another platform's executable and its licence
 * obligations inside this platform's artifact, and they make the zip's size
 * platform-dependent in a way that is hard to explain during review.
 */
export const pruneUndeclaredWorkers = async (
	workerRoot: string,
	log: (message: string) => void = console.log,
): Promise<string[]> => {
	const manifestPath = path.join(workerRoot, "manifest.json");
	if (!existsSync(manifestPath)) return [];
	const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as {
		workers?: Record<string, { relativePath?: string }>;
	};
	const declared = new Set(
		Object.values(parsed.workers ?? {})
			.map((artifact) => artifact.relativePath)
			.filter((value): value is string => typeof value === "string")
			.map((relative) => {
				// `worker/versions/<sha>/<platform>/<binary>` → `<sha>`
				const parts = relative.split("/");
				return parts[0] === "worker" && parts[1] === "versions"
					? (parts[2] ?? "")
					: "";
			})
			.filter((digest) => digest.length > 0),
	);
	const versionsRoot = path.join(workerRoot, "versions");
	if (declared.size === 0 || !existsSync(versionsRoot)) return [];
	const pruned: string[] = [];
	for (const entry of readdirSync(versionsRoot, { withFileTypes: true })) {
		if (!entry.isDirectory() || declared.has(entry.name)) continue;
		await rm(path.join(versionsRoot, entry.name), {
			recursive: true,
			force: true,
		});
		pruned.push(entry.name);
		log(`[package-cep-archive] pruned undeclared worker version ${entry.name}`);
	}
	return pruned;
};

const tryTarZip = async (outFile: string): Promise<boolean> => {
	const useTempZip = outFile.endsWith(".zxp");
	const tarTarget = useTempZip ? `${outFile}.tmp.zip` : outFile;
	const r = spawnSync(
		"tar",
		["-a", "-c", "-f", tarTarget, "-C", PACK_ROOT, EXTENSION_ID],
		{ stdio: "inherit" },
	);
	if (r.status !== 0) {
		return false;
	}
	if (useTempZip) {
		await rename(tarTarget, outFile);
	}
	return true;
};

const zipWithPowerShell = (outFile: string): void => {
	const staged = STAGED.replace(/'/g, "''");
	const dest = outFile.replace(/'/g, "''");
	const cmd = `Compress-Archive -LiteralPath '${staged}' -DestinationPath '${dest}' -Force`;
	const r = spawnSync("powershell", ["-NoProfile", "-Command", cmd], {
		stdio: "inherit",
	});
	if (r.status !== 0) {
		throw new Error("PowerShell Compress-Archive failed");
	}
};

const main = async (): Promise<void> => {
	const format = process.argv[2];
	const srcArg = process.argv
		.slice(3)
		.find((arg) => arg.startsWith("--src="))
		?.slice("--src=".length);
	// Default to the flavor bundle that was actually built (#966): release
	// output is dist/cep-release, development output dist/cep-dev. Pass
	// --src=dist/<dir> to pack a specific one (the internal-verification
	// workflow packs the development bundle).
	const distCep = path.resolve(
		srcArg ?? findCepBundleDir() ?? path.resolve("dist", "cep-dev"),
	);
	if (format !== "zxp" && format !== "zip") {
		console.error(
			"Usage: bun run scripts/package/release/cep-archive.ts <zxp|zip> [--src=dist/<dir>]",
		);
		process.exit(1);
	}
	if (!existsSync(path.join(distCep, "CSXS", "manifest.xml"))) {
		console.error(
			`Missing ${path.relative(process.cwd(), distCep)} (CSXS/manifest.xml). Expected one of ${CEP_BUNDLE_DIRS.map((d) => `dist/${d}`).join(", ")} — run \`bun run build\` or \`bun run build:cep:dev\` first.`,
		);
		process.exit(1);
	}

	await rm(PACK_ROOT, { recursive: true, force: true });
	await mkdir(STAGED, { recursive: true });
	await cp(distCep, STAGED, { recursive: true });

	// Ship only the worker this build declares. Content-addressed versions
	// accumulate in the source bundle dir across builds, so a previous platform's
	// binary would otherwise be packaged beside the current one — inflating the
	// artifact and shipping another platform's executable (and its licence
	// obligations) inside this platform's zip.
	await pruneUndeclaredWorkers(path.join(STAGED, "worker"));

	// The distributed pack carries the license and third-party notices (#2):
	// the worker binary embeds the DejaVu font, so its license text must
	// accompany the distribution.
	for (const notice of ["LICENSE", "THIRD-PARTY-NOTICES.md"]) {
		if (!existsSync(notice)) {
			throw new Error(
				`[package-cep-archive] ${notice} not found — the distribution pack must carry the license and third-party notices`,
			);
		}
		await cp(notice, path.join(STAGED, notice));
	}

	// The operation-worker binary is part of the source bundle itself
	// (`worker/versions/<sha>/…` staged by the CEP build's worker step, with
	// its trust manifest at `worker/manifest.json`). The former standalone
	// CLI crate (`tools/ty-plus-cli`) was removed upstream; nothing consumes
	// a `bin/<platform>/` copy in the pack anymore.

	if (format === "zxp") {
		const outFile = path.resolve("dist", `${EXTENSION_ID}.zxp`);
		await rm(outFile, { force: true });
		signZxp(
			resolveSignZxpConfig({
				...process.env,
				ZXP_SIGN_INPUT_DIR: STAGED,
				ZXP_SIGN_OUTPUT: outFile,
			}),
		);
		return;
	}

	const outName = `${EXTENSION_ID}.zip`;
	const outFile = path.resolve("dist", outName);
	await rm(outFile, { force: true });

	if (!(await tryTarZip(outFile))) {
		console.warn(
			"[package-cep-archive] tar failed; falling back to PowerShell",
		);
		zipWithPowerShell(outFile);
	}

	console.log(`Wrote ${outFile}`);
};

if (import.meta.main) {
	await main();
}
