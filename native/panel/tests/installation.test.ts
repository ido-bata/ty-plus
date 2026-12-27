import { expect, test } from "bun:test";

test("the installed plugin enables generation checks without the test protocol", async () => {
	const manifest = Bun.TOML.parse(
		await Bun.file(new URL("../Cargo.toml", import.meta.url)).text(),
	) as { features: Record<string, string[]> };
	const enabled = new Set(["default", "installed"]);
	for (const name of enabled) {
		for (const feature of manifest.features[name] ?? []) enabled.add(feature);
	}
	expect(enabled.has("ty-plus-tiles/installed")).toBe(true);
	expect(enabled.has("plugin-bundle")).toBe(true);
	expect([...enabled].some((feature) => /(^|\/)e2e$/.test(feature))).toBe(
		false,
	);
});
