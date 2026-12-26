import { expect, test } from "bun:test";
import {
	nativeArchiveName,
	parseReleaseTag,
	releaseAssetNames,
} from "../../scripts/package/release/version";
import { acceptsReleaseChannel } from "../../src/management/online/update/channel";
import policy from "./policy.json";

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

test("the normal plugin build cannot enable the diagnostic command channel", async () => {
	const manifest = Bun.TOML.parse(
		await Bun.file(new URL("../panel/Cargo.toml", import.meta.url)).text(),
	) as {
		features: Record<string, string[]>;
		dependencies: Record<string, string | { features?: string[] }>;
	};
	const enabled = new Set(["default", "plugin-bundle"]);
	for (const dependency of Object.values(manifest.dependencies)) {
		if (typeof dependency !== "string") {
			for (const name of dependency.features ?? []) enabled.add(name);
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
