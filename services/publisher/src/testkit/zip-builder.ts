/**
 * Test-only ZIP builder producing archives the ingest parser accepts
 * (stored + raw-deflate entries, correct local/central headers). Used by
 * `ingest/zip.test.ts` and `handler.test.ts`; never shipped in a Worker
 * bundle.
 */

export interface ZipEntrySpec {
	name: string;
	data: string | Uint8Array;
	method?: 0 | 8;
	/** General purpose bit flag (e.g. 1 = encrypted). */
	flags?: number;
	/** External file attributes (unix mode in high 16 bits). */
	externalAttributes?: number;
}

const encoder = new TextEncoder();

async function deflateRaw(data: Uint8Array): Promise<Uint8Array> {
	const stream = new Blob([new Uint8Array(data)])
		.stream()
		.pipeThrough(new CompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function buildZip(entries: ZipEntrySpec[]): Promise<Uint8Array> {
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;

	const prepared = await Promise.all(
		entries.map(async (spec) => {
			const nameBytes = encoder.encode(spec.name);
			const raw =
				typeof spec.data === "string" ? encoder.encode(spec.data) : spec.data;
			const method = spec.method ?? 0;
			const payload = method === 8 ? await deflateRaw(raw) : raw;
			return {
				spec,
				nameBytes,
				raw,
				method,
				flags: spec.flags ?? 0,
				payload,
			};
		}),
	);

	for (const { spec, nameBytes, raw, method, flags, payload } of prepared) {
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(4, 20, true);
		local.setUint16(6, flags, true);
		local.setUint16(8, method, true);
		local.setUint32(14, payload.byteLength, true);
		local.setUint32(18, raw.byteLength, true);
		local.setUint16(26, nameBytes.byteLength, true);
		local.setUint16(28, 0, true);
		locals.push(new Uint8Array(local.buffer), nameBytes, payload);

		const central = new DataView(new ArrayBuffer(46));
		central.setUint32(0, 0x02014b50, true);
		central.setUint16(4, 20, true);
		central.setUint16(6, 20, true);
		central.setUint16(8, flags, true);
		central.setUint16(10, method, true);
		central.setUint32(20, payload.byteLength, true);
		central.setUint32(24, raw.byteLength, true);
		central.setUint16(28, nameBytes.byteLength, true);
		central.setUint16(30, 0, true);
		central.setUint16(32, 0, true);
		central.setUint16(34, 0, true);
		central.setUint16(36, 0, true);
		central.setUint32(38, spec.externalAttributes ?? 0, true);
		central.setUint32(42, offset, true);
		centrals.push(new Uint8Array(central.buffer), nameBytes);

		offset += 30 + nameBytes.byteLength + payload.byteLength;
	}

	const centralSize = centrals.reduce((sum, part) => sum + part.byteLength, 0);
	const eocd = new DataView(new ArrayBuffer(22));
	eocd.setUint32(0, 0x06054b50, true);
	eocd.setUint16(8, entries.length, true);
	eocd.setUint16(10, entries.length, true);
	eocd.setUint32(12, centralSize, true);
	eocd.setUint32(16, offset, true);

	const parts = [...locals, ...centrals, new Uint8Array(eocd.buffer)];
	const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
	const out = new Uint8Array(total);
	let cursor = 0;
	for (const part of parts) {
		out.set(part, cursor);
		cursor += part.byteLength;
	}
	return out;
}

/** A valid `ty-plus.manifest.json` payload for tests. */
export function testManifest(
	contentId: string,
	version: string,
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		manifestVersion: 1,
		contentId,
		version,
		type: "plugin",
		title: `Test ${contentId}`,
		description: "Test package.",
		platforms: ["after-effects"],
		license: { id: "MIT" },
		install: {},
		...overrides,
	};
}

/** ZIP containing a manifest + one payload file. */
export async function packageZip(
	contentId: string,
	version: string,
	manifestOverrides: Record<string, unknown> = {},
	payloadName = "payload/main.jsx",
): Promise<Uint8Array> {
	return buildZip([
		{
			name: "ty-plus.manifest.json",
			data: JSON.stringify(testManifest(contentId, version, manifestOverrides)),
		},
		{ name: payloadName, data: "// payload\n" },
	]);
}
