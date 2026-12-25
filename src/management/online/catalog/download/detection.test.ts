import { describe, expect, it } from "vitest";

import { resolveCatalogAssetLayout, sanitizeFileName } from "./detection";

describe("sanitizeFileName", () => {
	it("strips filesystem-hostile characters", () => {
		// The Windows + macOS reserved set: `<>:"/\\|?*` plus a stray newline.
		expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe(
			"a_b_c_d_e_f_g_h_i_j",
		);
	});

	it("collapses whitespace and trims", () => {
		expect(sanitizeFileName("  My   Preset  ")).toBe("My Preset");
	});

	it("collapses runs of hostile characters to a single underscore", () => {
		expect(sanitizeFileName("///***")).toBe("_");
	});
});

describe("resolveCatalogAssetLayout", () => {
	const file = (name: string) => ({
		name,
		size: 100,
		sha256: "0".repeat(64),
	});

	it("keys the destination by content id + revision and the declared file name", () => {
		const result = resolveCatalogAssetLayout({
			presetId: "work-area",
			revision: 1,
			files: [file("fit-selection.jsx")],
		});
		expect(result).toEqual({
			ok: true,
			layout: {
				fileName: "fit-selection.jsx",
				presetType: "script",
				destinationDir: "downloads/work-area-r1",
			},
		});
	});

	it("never derives identity from the display title — same title, different ids stay distinct", () => {
		const a = resolveCatalogAssetLayout({
			presetId: "entry-a",
			revision: 2,
			files: [file("look.ffx")],
		});
		const b = resolveCatalogAssetLayout({
			presetId: "entry-b",
			revision: 2,
			files: [file("look.ffx")],
		});
		expect(a.ok && b.ok).toBe(true);
		if (a.ok && b.ok) {
			expect(a.layout.destinationDir).not.toBe(b.layout.destinationDir);
		}
	});

	it("maps .ffx to preset and script extensions case-insensitively", () => {
		for (const [name, type] of [
			["Look.FFX", "preset"],
			["run.JSX", "script"],
			["bin.jsxbin", "script"],
		] as const) {
			const result = resolveCatalogAssetLayout({
				presetId: "entry",
				revision: 1,
				files: [file(name)],
			});
			expect(result.ok).toBe(true);
			if (result.ok) expect(result.layout.presetType).toBe(type);
		}
	});

	it("rejects a missing files declaration", () => {
		expect(
			resolveCatalogAssetLayout({
				presetId: "entry",
				revision: 1,
				files: undefined,
			}),
		).toEqual({ ok: false, reason: "missing-files" });
		expect(
			resolveCatalogAssetLayout({
				presetId: "entry",
				revision: 1,
				files: [],
			}),
		).toEqual({ ok: false, reason: "missing-files" });
	});

	it("rejects multi-file payloads — no single-file install contract", () => {
		const result = resolveCatalogAssetLayout({
			presetId: "entry",
			revision: 1,
			files: [file("a.jsx"), file("b.jsx")],
		});
		expect(result).toEqual({ ok: false, reason: "multi-file" });
	});

	it("rejects archives and native plugins instead of renaming the extension", () => {
		for (const name of [
			"vintage-film-look.zip",
			"effect.aex",
			"effect.plugin",
			"comp.aep",
			"noext",
		]) {
			const result = resolveCatalogAssetLayout({
				presetId: "entry",
				revision: 1,
				files: [file(name)],
			});
			expect(result).toEqual({ ok: false, reason: "unsupported-type" });
		}
	});

	it("rejects path-bearing or traversal file names without sanitizing them away", () => {
		for (const name of [
			"../escape.jsx",
			"dir/look.jsx",
			"dir\\look.jsx",
			"..",
			"",
		]) {
			const result = resolveCatalogAssetLayout({
				presetId: "entry",
				revision: 1,
				files: [file(name)],
			});
			expect(result.ok).toBe(false);
		}
	});

	it("rejects unsafe content ids and invalid revisions", () => {
		for (const presetId of ["a/b", "..", ""]) {
			expect(
				resolveCatalogAssetLayout({
					presetId,
					revision: 1,
					files: [file("a.jsx")],
				}).ok,
			).toBe(false);
		}
		for (const revision of [-1, 1.5, Number.NaN]) {
			expect(
				resolveCatalogAssetLayout({
					presetId: "entry",
					revision,
					files: [file("a.jsx")],
				}).ok,
			).toBe(false);
		}
	});
});
