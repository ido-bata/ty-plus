import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
	assertCepBundleIdentity,
	CEP_BUNDLE_DIRS,
	findCepBundleDir,
} from "../../cep/bundle-dir";

const fail = (message: string): never => {
	console.error(`[cep-artifacts] ${message}`);
	process.exit(1);
};

// Inspect the bundle that was actually built (#966): release output lives in
// dist/cep-release, development output in dist/cep-dev.
const distRoot =
	findCepBundleDir() ??
	fail(
		`Missing CEP bundle manifest under dist/ (${CEP_BUNDLE_DIRS.map((d) => `dist/${d}`).join(" or ")}). Run \`bun run build\` or \`bun run build:cep:dev\` first.`,
	);

try {
	assertCepBundleIdentity(distRoot);
} catch (error) {
	fail(error instanceof Error ? error.message : String(error));
}

const manifestPath = path.join(distRoot, "CSXS", "manifest.xml");
const manifest = readFileSync(manifestPath, "utf8");
// All panel and modeless entries share the four host icon states.
const icons = [...manifest.matchAll(/<Icon Type="(\w+)">([^<]+)<\/Icon>/g)];
for (const state of ["Normal", "RollOver", "DarkNormal", "DarkRollOver"]) {
	const tone = state.startsWith("Dark") ? "light" : "dark";
	const asset = `./brand/${tone}.png`;
	const entries = icons.filter((match) => match[1] === state);
	if (!entries.length || entries.some((match) => match[2] !== asset)) {
		fail(`Expected ${state} to use ${asset}`);
	}
	const source = readFileSync(path.join("public", asset));
	if (!readFileSync(path.join(distRoot, asset)).equals(source)) {
		fail(`Stale CEP icon: ${asset}`);
	}
}

const mainPaths = [...manifest.matchAll(/<MainPath>([^<]+)<\/MainPath>/g)].map(
	(match) => match[1],
);

const expectedMainPaths = ["./panel/index.html", "./modeless/index.html"];

for (const expected of expectedMainPaths) {
	if (!mainPaths.includes(expected)) {
		fail(`Manifest missing MainPath: ${expected}`);
	}
}

const bundleCss = path.join(distRoot, "cep-shell.bundle.css");
if (!existsSync(bundleCss)) {
	fail(`Missing CEP shell CSS at bundle root: ${bundleCss}`);
}

for (const mainPath of [...new Set(mainPaths)]) {
	if (!/^\.\/(?:panel|modeless)\//.test(mainPath)) {
		fail(`MainPath must be under ./panel/ or ./modeless/: ${mainPath}`);
	}

	const htmlPath = path.join(distRoot, mainPath.replace(/^\.\//, ""));
	if (!existsSync(htmlPath)) {
		fail(`Missing HTML for MainPath ${mainPath}: ${htmlPath}`);
	}

	const html = readFileSync(htmlPath, "utf8");
	const dataMainMatches = [...html.matchAll(/data-main="([^"]+)"/g)].map(
		(match) => match[1],
	);
	if (dataMainMatches.length !== 1) {
		fail(
			`Expected exactly one React data-main in ${htmlPath}, got ${dataMainMatches.length}`,
		);
	}
	const dataMain = dataMainMatches[0];
	if (!dataMain) {
		fail(`Missing data-main in ${htmlPath}`);
	}

	const assetPath = path.resolve(path.dirname(htmlPath), dataMain);
	if (!existsSync(assetPath)) {
		fail(`data-main asset does not exist for ${htmlPath}: ${dataMain}`);
	}

	const csInterfaceSrc =
		html.match(/<script src="([^"]*CSInterface\.js)"/)?.[1] ??
		fail(`Missing CSInterface.js script in ${htmlPath}`);

	const csInterfacePath = path.resolve(path.dirname(htmlPath), csInterfaceSrc);
	if (!existsSync(csInterfacePath)) {
		fail(`CSInterface.js does not exist for ${htmlPath}: ${csInterfaceSrc}`);
	}
}

console.log("[cep-artifacts] OK");
