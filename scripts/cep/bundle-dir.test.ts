import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	assertCepBundleIdentity,
	CEP_DEV_DIR,
	CEP_RELEASE_DIR,
	cepDistDirForBuildMode,
	findCepBundleDir,
} from "./bundle-dir";

const manifestFor = (bundleId: string, extensionIds: readonly string[]) =>
	`<ExtensionBundle ExtensionBundleId="${bundleId}" Version="1.0">` +
	extensionIds.map((id) => `<Extension Id="${id}"></Extension>`).join("") +
	"</ExtensionBundle>";

const writeBundle = (
	distRoot: string,
	dirName: string,
	manifest: string,
): string => {
	const bundleDir = path.join(distRoot, dirName);
	mkdirSync(path.join(bundleDir, "CSXS"), { recursive: true });
	writeFileSync(path.join(bundleDir, "CSXS", "manifest.xml"), manifest);
	return bundleDir;
};

let tmp: string | undefined;
const makeDist = (): string => {
	tmp = mkdtempSync(path.join(tmpdir(), "cep-bundle-dir-"));
	return tmp;
};

afterEach(() => {
	if (tmp !== undefined) rmSync(tmp, { recursive: true, force: true });
	tmp = undefined;
});

describe("cepDistDirForBuildMode", () => {
	it("maps the development build mode to cep-dev", () => {
		expect(cepDistDirForBuildMode("development")).toBe(CEP_DEV_DIR);
	});

	it("maps every other mode to cep-release", () => {
		expect(cepDistDirForBuildMode(undefined)).toBe(CEP_RELEASE_DIR);
		expect(cepDistDirForBuildMode("")).toBe(CEP_RELEASE_DIR);
		expect(cepDistDirForBuildMode("release")).toBe(CEP_RELEASE_DIR);
	});
});

describe("findCepBundleDir", () => {
	it("returns undefined when nothing is built", () => {
		expect(findCepBundleDir(makeDist())).toBeUndefined();
	});

	it("finds the dev bundle", () => {
		const dist = makeDist();
		writeBundle(
			dist,
			CEP_DEV_DIR,
			manifestFor("app.ty-plus.dev", ["app.ty-plus.dev.panel1"]),
		);
		expect(findCepBundleDir(dist)).toBe(path.join(dist, CEP_DEV_DIR));
	});

	it("prefers the release bundle when both flavors exist", () => {
		const dist = makeDist();
		writeBundle(
			dist,
			CEP_DEV_DIR,
			manifestFor("app.ty-plus.dev", ["app.ty-plus.dev.panel1"]),
		);
		writeBundle(
			dist,
			CEP_RELEASE_DIR,
			manifestFor("app.ty-plus", ["app.ty-plus.panel1"]),
		);
		expect(findCepBundleDir(dist)).toBe(path.join(dist, CEP_RELEASE_DIR));
	});
});

describe("assertCepBundleIdentity", () => {
	it("accepts a dev bundle in cep-dev", () => {
		const bundleDir = writeBundle(
			makeDist(),
			CEP_DEV_DIR,
			manifestFor("app.ty-plus.dev", [
				"app.ty-plus.dev.panel1",
				"app.ty-plus.dev.dialog-settings",
			]),
		);
		expect(() => assertCepBundleIdentity(bundleDir)).not.toThrow();
	});

	it("accepts a release bundle in cep-release", () => {
		const bundleDir = writeBundle(
			makeDist(),
			CEP_RELEASE_DIR,
			manifestFor("app.ty-plus", [
				"app.ty-plus.panel1",
				"app.ty-plus.dialog-settings",
			]),
		);
		expect(() => assertCepBundleIdentity(bundleDir)).not.toThrow();
	});

	it("rejects release Ids inside cep-dev (the #966 failure mode)", () => {
		const bundleDir = writeBundle(
			makeDist(),
			CEP_DEV_DIR,
			manifestFor("app.ty-plus", ["app.ty-plus.panel1"]),
		);
		expect(() => assertCepBundleIdentity(bundleDir)).toThrow(
			/ExtensionBundleId="app\.ty-plus"/,
		);
	});

	it("rejects dev Ids inside cep-release", () => {
		const bundleDir = writeBundle(
			makeDist(),
			CEP_RELEASE_DIR,
			manifestFor("app.ty-plus.dev", ["app.ty-plus.dev.panel1"]),
		);
		expect(() => assertCepBundleIdentity(bundleDir)).toThrow(
			/ExtensionBundleId="app\.ty-plus\.dev"/,
		);
	});

	it("rejects a mixed manifest even when the bundle id matches", () => {
		const bundleDir = writeBundle(
			makeDist(),
			CEP_DEV_DIR,
			manifestFor("app.ty-plus.dev", [
				"app.ty-plus.dev.panel1",
				"app.ty-plus.panel2",
			]),
		);
		expect(() => assertCepBundleIdentity(bundleDir)).toThrow(
			/app\.ty-plus\.panel2/,
		);
	});
});
