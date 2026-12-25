import { inspectZip } from "@ty-plus/publisher";
import { describe, expect, it, vi } from "vitest";
import {
	injectManifestIntoZip,
	MANIFEST_ENTRY_NAME,
	PackageZipError,
	updateManifestVersionInZip,
} from "./zip";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		}
		table[n] = c >>> 0;
	}
	return table;
})();

function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (const byte of data) {
		crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

interface FixtureEntry {
	name: string;
	data: Uint8Array;
	method?: 0 | 8;
	/** Write a post-payload data descriptor and flag bit 3 (APPNOTE 4.3.9). */
	dataDescriptor?: boolean;
}

/** Build a minimal valid ZIP (stored or raw-deflate entries). */
async function buildZip(entries: FixtureEntry[]): Promise<Uint8Array> {
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;
	for (const entry of entries) {
		const nameBytes = textEncoder.encode(entry.name);
		const method = entry.method ?? 0;
		let payload = entry.data;
		if (method === 8) {
			const stream = new Blob([new Uint8Array(entry.data)])
				.stream()
				.pipeThrough(new CompressionStream("deflate-raw"));
			payload = new Uint8Array(await new Response(stream).arrayBuffer());
		}
		const crc = crc32(entry.data);
		const flags = entry.dataDescriptor ? 0x0008 : 0;
		const local = new Uint8Array(30 + nameBytes.byteLength);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(4, 0, true);
		lv.setUint16(6, 0x21, true);
		lv.setUint16(8, flags, true);
		lv.setUint16(10, method, true);
		if (entry.dataDescriptor) {
			// Sizes/crc are zeroed in the local header when a descriptor
			// follows the payload.
		} else {
			lv.setUint32(14, crc, true);
			lv.setUint32(18, payload.byteLength, true);
			lv.setUint32(22, entry.data.byteLength, true);
		}
		lv.setUint16(26, nameBytes.byteLength, true);
		lv.setUint16(28, 0, true);
		local.set(nameBytes, 30);

		const central = new Uint8Array(46 + nameBytes.byteLength);
		const cv = new DataView(central.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(4, 20, true);
		cv.setUint16(6, 20, true);
		cv.setUint16(8, flags, true);
		cv.setUint16(10, method, true);
		cv.setUint16(12, 0, true);
		cv.setUint16(14, 0x21, true);
		cv.setUint32(16, crc, true);
		cv.setUint32(20, payload.byteLength, true);
		cv.setUint32(24, entry.data.byteLength, true);
		cv.setUint16(28, nameBytes.byteLength, true);
		cv.setUint32(42, offset, true);
		central.set(nameBytes, 46);

		locals.push(local, payload);
		if (entry.dataDescriptor) {
			const descriptor = new Uint8Array(16);
			const dv = new DataView(descriptor.buffer);
			dv.setUint32(0, 0x08074b50, true);
			dv.setUint32(4, crc, true);
			dv.setUint32(8, payload.byteLength, true);
			dv.setUint32(12, entry.data.byteLength, true);
			locals.push(descriptor);
		}
		centrals.push(central);
		offset +=
			local.byteLength + payload.byteLength + (entry.dataDescriptor ? 16 : 0);
	}
	const cdSize = centrals.reduce((sum, part) => sum + part.byteLength, 0);
	const out = new Uint8Array(offset + cdSize + 22);
	let write = 0;
	for (const part of locals) {
		out.set(part, write);
		write += part.byteLength;
	}
	const cdStart = write;
	for (const part of centrals) {
		out.set(part, write);
		write += part.byteLength;
	}
	const eocd = new DataView(out.buffer, write, 22);
	eocd.setUint32(0, 0x06054b50, true);
	eocd.setUint16(8, entries.length, true);
	eocd.setUint16(10, entries.length, true);
	eocd.setUint32(12, cdSize, true);
	eocd.setUint32(16, cdStart, true);
	return out;
}

const MANIFEST = JSON.stringify({
	manifestVersion: 1,
	contentId: "my-preset",
	version: "1.0.0",
	type: "preset",
	title: "My Preset",
	description: "desc",
	platforms: ["after-effects"],
	license: { id: "MIT" },
	install: {},
});

describe("injectManifestIntoZip", () => {
	it("adds a root manifest to a plain payload ZIP", async () => {
		const zip = new Uint8Array(
			await buildZip([
				{ name: "preset/data.json", data: textEncoder.encode("{}") },
				{ name: "preset/thumb.png", data: new Uint8Array([1, 2, 3]) },
			]),
		);
		const out = injectManifestIntoZip(zip, MANIFEST);
		const inspection = await inspectZip(out);
		const names = inspection.files.map((file) => file.name);
		expect(names).toContain(MANIFEST_ENTRY_NAME);
		expect(names).toContain("preset/data.json");
		expect(names).toContain("preset/thumb.png");
		const manifestBytes = await inspection.readFile(MANIFEST_ENTRY_NAME);
		expect(textDecoder.decode(manifestBytes)).toBe(MANIFEST);
	});

	it("replaces an existing root manifest entry", async () => {
		const stale = JSON.stringify({ manifestVersion: 1, stale: true });
		const zip = new Uint8Array(
			await buildZip([
				{ name: MANIFEST_ENTRY_NAME, data: textEncoder.encode(stale) },
				{ name: "a.jsx", data: textEncoder.encode("// a") },
			]),
		);
		const out = injectManifestIntoZip(zip, MANIFEST);
		const inspection = await inspectZip(out);
		const manifestEntries = inspection.files.filter(
			(file) => file.name === MANIFEST_ENTRY_NAME,
		);
		expect(manifestEntries).toHaveLength(1);
		const bytes = await inspection.readFile(MANIFEST_ENTRY_NAME);
		expect(textDecoder.decode(bytes)).toBe(MANIFEST);
	});

	it("preserves a nested manifest-named payload file", async () => {
		const nested = textEncoder.encode("nested payload");
		const zip = new Uint8Array(
			await buildZip([{ name: "bundle/ty-plus.manifest.json", data: nested }]),
		);
		const out = injectManifestIntoZip(zip, MANIFEST);
		const inspection = await inspectZip(out);
		const nestedBytes = await inspection.readFile(
			"bundle/ty-plus.manifest.json",
		);
		expect(nestedBytes).toEqual(nested);
	});

	it("copies deflated entries verbatim and reads them back", async () => {
		const payload = textEncoder.encode("x".repeat(4096));
		const zip = new Uint8Array(
			await buildZip([{ name: "big.jsx", data: payload, method: 8 }]),
		);
		const out = injectManifestIntoZip(zip, MANIFEST);
		const inspection = await inspectZip(out);
		const bytes = await inspection.readFile("big.jsx");
		expect(bytes).toEqual(payload);
	});

	it("preserves data-descriptor entries verbatim", async () => {
		const payload = textEncoder.encode("streamed payload");
		const zip = new Uint8Array(
			await buildZip([
				{ name: "a.jsx", data: payload, dataDescriptor: true },
				{ name: "b.jsx", data: textEncoder.encode("// b") },
			]),
		);
		const out = injectManifestIntoZip(zip, MANIFEST);
		const inspection = await inspectZip(out);
		expect(await inspection.readFile("a.jsx")).toEqual(payload);
		expect(await inspection.readFile("b.jsx")).toEqual(
			textEncoder.encode("// b"),
		);
	});

	it("rejects non-ZIP input", () => {
		expect(() =>
			injectManifestIntoZip(textEncoder.encode("not a zip"), MANIFEST),
		).toThrow(PackageZipError);
	});

	it("rejects empty input", () => {
		expect(() => injectManifestIntoZip(new Uint8Array(0), MANIFEST)).toThrow(
			PackageZipError,
		);
	});
});

it("rejects invalid replacement manifests without loading published metadata", async () => {
	const zip = await buildZip([
		{ name: MANIFEST_ENTRY_NAME, data: textEncoder.encode("{") },
	]);
	const loadPublishedManifest = vi.fn();

	await expect(
		updateManifestVersionInZip(zip, "1.3.0", loadPublishedManifest),
	).rejects.toMatchObject({ reason: "manifest_invalid" });
	expect(loadPublishedManifest).not.toHaveBeenCalled();
});
