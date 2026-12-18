import { describe, expect, it } from "vitest";
import { buildZip, packageZip, testManifest } from "../testkit/zip-builder";
import { inspectZip, ZipValidationError } from "./zip";

describe("inspectZip", () => {
	it("reads stored and deflated entries", async () => {
		const zip = await buildZip([
			{ name: "a.txt", data: "hello" },
			{ name: "b.txt", data: "world".repeat(100), method: 8 },
			{ name: "dir/", data: "" },
		]);
		const inspection = await inspectZip(zip);
		expect(inspection.files.map((f) => f.name)).toEqual(["a.txt", "b.txt"]);
		expect(new TextDecoder().decode(await inspection.readFile("a.txt"))).toBe(
			"hello",
		);
		expect(new TextDecoder().decode(await inspection.readFile("b.txt"))).toBe(
			"world".repeat(100),
		);
	});

	it("rejects path traversal entries", async () => {
		const zip = await buildZip([{ name: "../evil.txt", data: "x" }]);
		await expect(inspectZip(zip)).rejects.toBeInstanceOf(ZipValidationError);
	});

	it("rejects absolute and backslash paths", async () => {
		for (const name of ["/abs.txt", "dir\\evil.txt", "a//b.txt"]) {
			const zip = await buildZip([{ name, data: "x" }]);
			await expect(inspectZip(zip)).rejects.toBeInstanceOf(ZipValidationError);
		}
	});

	it("rejects encrypted entries", async () => {
		const zip = await buildZip([{ name: "a.txt", data: "x", flags: 0x1 }]);
		await expect(inspectZip(zip)).rejects.toBeInstanceOf(ZipValidationError);
	});

	it("rejects symlink entries", async () => {
		// Unix mode 0o120777 << 16 in external attributes.
		const zip = await buildZip([
			{
				name: "link",
				data: "target",
				externalAttributes: 0o120777 << 16,
			},
		]);
		await expect(inspectZip(zip)).rejects.toBeInstanceOf(ZipValidationError);
	});

	it("rejects unsupported compression methods", async () => {
		const zip = await buildZip([{ name: "a.txt", data: "x", method: 0 }]);
		// Corrupt the method field in the central directory to bzip2 (12).
		const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
		// Central directory starts after the single local entry; find the
		// central signature then patch method at +10.
		let offset = -1;
		for (let i = 0; i < zip.byteLength - 4; i++) {
			if (view.getUint32(i, true) === 0x02014b50) {
				offset = i;
				break;
			}
		}
		expect(offset).toBeGreaterThan(-1);
		view.setUint16(offset + 10, 12, true);
		await expect(inspectZip(zip)).rejects.toBeInstanceOf(ZipValidationError);
	});

	it("enforces the entry count limit", async () => {
		const entries = Array.from({ length: 1001 }, (_, i) => ({
			name: `f${i}.txt`,
			data: "x",
		}));
		const zip = await buildZip(entries);
		await expect(inspectZip(zip)).rejects.toBeInstanceOf(ZipValidationError);
	});

	it("enforces the uncompressed size limit from declared sizes", async () => {
		const zip = await buildZip([{ name: "big.bin", data: "x" }]);
		await expect(
			inspectZip(zip, { maxUncompressedBytes: 0 }),
		).rejects.toBeInstanceOf(ZipValidationError);
	});

	it("rejects non-ZIP bytes", async () => {
		await expect(inspectZip(new Uint8Array(100))).rejects.toBeInstanceOf(
			ZipValidationError,
		);
	});

	it("packageZip produces an inspectable archive with a manifest", async () => {
		const zip = await packageZip("grain-overlay", "1.0.0", {
			install: { rootPath: "payload" },
		});
		const inspection = await inspectZip(zip);
		const manifestBytes = await inspection.readFile("ty-plus.manifest.json");
		const manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
		expect(manifest.contentId).toBe("grain-overlay");
		expect(manifest.version).toBe("1.0.0");
		expect(testManifest("x", "1.0.0").manifestVersion).toBe(1);
	});
});
