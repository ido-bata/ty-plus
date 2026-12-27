import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const read = (file: string) =>
	readFileSync(resolve(import.meta.dirname, "../../..", file));
const cep = read("cep.config.ts").toString();
const home = read("web/src/routes/__root.tsx").toString();
const download = read("web/src/routes/(marketing)/download.tsx").toString();
const guide = read("docs/brand/README.md").toString();

// Exact exports integrated in #1139 and #1148. Review alpha, cutout and references before updating.
const exportsByPath = [
	[
		"public/brand/dark.png",
		23,
		23,
		"6b993927cf55dd9383092f2d2ad3f9b393f05924bec3c6a26244de7e3d667921",
	],
	[
		"public/brand/light.png",
		23,
		23,
		"4794c7c85c3218431a4fe76b373c958bf5ba61a8788b3a9b830756e597978d25",
	],
	[
		"web/public/brand/touch.png",
		180,
		180,
		"4d85a5292a10a1b6ba26498a7e97752b66f27d34790326995b23ff64d6ab1f0c",
	],
	[
		"web/public/brand/black.png",
		1024,
		1024,
		"219eebf741542021ce531f1361accae99a052fc6ca3a04c67c606d8590f13d11",
	],
	[
		"web/public/brand/share.png",
		1200,
		630,
		"9e29b02e0065bd210d2f0c42204e770461e5153b325df9c1ac3afa29f8387272",
	],
	[
		"web/public/brand/white.png",
		1024,
		1024,
		"614e59e100bad2b0f2f73d19c77bc226d112f62def20e46ac297189ea7775d2a",
	],
] as const;

for (const [file, width, height, expected] of exportsByPath) {
	test(file, () => {
		const bytes = read(file);
		expect(bytes.length).toBeLessThanOrEqual(524288);
		expect(bytes.readUInt32BE(16)).toBe(width);
		expect(bytes.readUInt32BE(20)).toBe(height);
		expect(bytes[25]).toBe(6);
		expect(createHash("sha256").update(bytes).digest("hex")).toBe(expected);
		if (file.startsWith("web/")) {
			expect(guide).toContain(`(../../${file})`);
		} else {
			expect(cep.split(file.replace("public/", "./"))).toHaveLength(3);
		}
	});
}

test("the home icon and share card resolve to the documented exports", () => {
	expect(home).toContain('rel: "apple-touch-icon", href: "/brand/touch.png"');
	expect(download).toContain("/brand/share.png");
	expect(guide).toContain("(touch.svg)");
	expect(read("docs/brand/touch.svg").toString()).toContain("<svg");
});
