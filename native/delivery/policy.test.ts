import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import schema from "../../rust/crates/protocol/generated/wire.schema.json";
import {
	nativeArchiveName,
	parseReleaseTag,
	releaseAssetNames,
} from "../../scripts/package/release/version";
import {
	canonicalMethods,
	protocolVersion,
} from "../../src/management/ipc/generated/wire";
import { acceptsReleaseChannel } from "../../src/management/online/update/channel";
import policy from "./policy.json";

test("the release worker and panel agree on protocol and capability IDs", () => {
	expect(schema.protocolVersion).toEqual(protocolVersion);
	const methods = [...canonicalMethods].sort();
	expect([...schema.canonicalMethods].sort()).toEqual(methods);
	expect(new Set(methods).size).toBe(methods.length);
	expect(
		Object.values(schema.canonicalOperationPolicies)
			.map(({ wireName }) => wireName.replace(/[.-]/g, "_"))
			.sort(),
	).toEqual(methods);
});

test("the offline worker accepts exactly the official subscriptions", () => {
	const channels = ["stable", "beta", "insider"] as const;
	for (const channel of channels) {
		expect(policy.subscriptions[channel]).toEqual(
			channels.filter((candidate) => acceptsReleaseChannel(channel, candidate)),
		);
	}
});

test("only the native ZIP belongs to this provider", () => {
	for (const tag of ["v0.15.0", "v0.15.0-beta.2", "v0.15.0-insider.9"]) {
		const version = parseReleaseTag(tag);
		if (!version) throw new Error("Missing native test version");
		for (const platform of ["macos", "windows"] as const) {
			const archive = nativeArchiveName(version, platform);
			expect(policy.archive[platform].replace("{tag}", tag)).toBe(archive);
			expect(Object.values(releaseAssetNames(version, platform))).not.toContain(
				archive,
			);
		}
	}
});

type Dependencies = Record<string, string | { features?: string[] }>;
type Build = {
	dependencies?: Dependencies;
	"build-dependencies"?: Dependencies;
};

test("the normal plugin build cannot enable the diagnostic command channel", async () => {
	const manifest = Bun.TOML.parse(
		await Bun.file(new URL("../panel/Cargo.toml", import.meta.url)).text(),
	) as Build & {
		features: Record<string, string[]>;
		target?: Record<string, Build>;
	};
	const enabled = new Set(["default", "plugin-bundle"]);
	for (const build of [manifest, ...Object.values(manifest.target ?? {})]) {
		for (const group of [build.dependencies, build["build-dependencies"]]) {
			for (const dependency of Object.values(group ?? {})) {
				if (typeof dependency !== "string") {
					for (const name of dependency.features ?? []) enabled.add(name);
				}
			}
		}
	}
	for (const name of enabled) {
		for (const feature of manifest.features[name] ?? []) enabled.add(feature);
	}
	expect(manifest.features.e2e).toContain("aepic-panel/e2e");
	expect([...enabled].some((feature) => /(^|\/)e2e$/.test(feature))).toBe(
		false,
	);
});

test("command registration and test session inputs stay inside the e2e module", async () => {
	const src = new URL("../panel/src/", import.meta.url);
	const root = await Bun.file(new URL("lib.rs", src)).text();
	expect(root).toMatch(/^#\[cfg\(feature\s*=\s*"e2e"\)\]\s*mod probe;/m);
	const probe = fileURLToPath(new URL("probe/mod.rs", src));
	const commands: string[] = [];
	for await (const path of new Bun.Glob("**/*.rs").scan({
		cwd: fileURLToPath(src),
		absolute: true,
	})) {
		const source = await Bun.file(path).text();
		if (path === probe) {
			for (const [, name] of source.matchAll(/register_invoker\(\s*"(\w+)"/g)) {
				commands.push(name);
			}
		} else {
			expect(source).not.toMatch(
				/\b(?:register_invoker|TY_PLUS_TEST_SESSION|AE_E2E_TRIGGER)\b|\bharness\s*::/,
			);
		}
	}
	expect(commands.sort()).toEqual(["diagnostics", "observe"]);
});
