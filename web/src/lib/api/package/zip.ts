/**
 * Client-side `ty-plus.manifest.json` injection for package uploads
 * (Issue #1062).
 *
 * The publish contract requires every uploaded ZIP to contain a root
 * `ty-plus.manifest.json` whose fields are authoritative. Non-developer
 * posters fill in a plain form instead of hand-writing JSON, so the web
 * app builds the manifest from those fields and rewrites the archive
 * before upload. The manifest contract itself is unchanged — the stored
 * object still carries the manifest inside the ZIP, which the Rust
 * runtime reads at install time.
 *
 * The repack copies each existing entry's local record verbatim (header,
 * name, extra field and compressed payload) and copies each central
 * directory record verbatim except for the patched local-header offset,
 * so payload bytes are never decompressed or recompressed in the
 * browser. Only offsets are rewritten, and the manifest is stored
 * uncompressed. Structural problems the server would reject anyway
 * (ZIP64, multi-disk, corrupt tables) fail fast here with a readable
 * error; entry-level policy checks stay server-side.
 */
import { inspectZip, ZipValidationError } from "@ty-plus/publisher/ingest/zip";

export class PackageZipError extends Error {
	constructor(
		message: string,
		/** Machine-readable reason for caller-side error mapping. */
		readonly reason:
			| "not_zip"
			| "empty"
			| "zip64"
			| "corrupt"
			| "manifest_missing"
			| "manifest_invalid"
			| "too_large" = "corrupt",
	) {
		super(message);
		this.name = "PackageZipError";
	}
}

export const MANIFEST_ENTRY_NAME = "ty-plus.manifest.json";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
const EOCD_MAX_COMMENT = 0xffff;
const ZIP64_SENTINEL = 0xffffffff;

const textDecoder = new TextDecoder();
const textEncoder = new TextEncoder();

/* CRC-32 (IEEE 802.3), table-driven. */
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

/** DOS date/time fields for the manifest entry's fixed timestamp. */
function dosDateTime(now: Date): { time: number; date: number } {
	const year = Math.max(1980, now.getFullYear());
	return {
		time:
			(now.getHours() << 11) |
			(now.getMinutes() << 5) |
			(now.getSeconds() >> 1),
		date: ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
	};
}

interface ZipEntry {
	name: string;
	isManifest: boolean;
	/** Byte span of the local record: header + name + extra + data. */
	localStart: number;
	localEnd: number;
	/** Byte span of the central directory record. */
	cdStart: number;
	cdEnd: number;
}

function findEndOfCentralDirectory(
	view: DataView,
	size: number,
): { cdOffset: number; entryCount: number } {
	const scanStart = Math.max(0, size - (EOCD_MIN_SIZE + EOCD_MAX_COMMENT));
	for (let offset = size - EOCD_MIN_SIZE; offset >= scanStart; offset--) {
		if (view.getUint32(offset, true) !== EOCD_SIGNATURE) {
			continue;
		}
		const diskNumber = view.getUint16(offset + 4, true);
		const cdDisk = view.getUint16(offset + 6, true);
		const entriesOnDisk = view.getUint16(offset + 8, true);
		const entryCount = view.getUint16(offset + 10, true);
		const cdOffset = view.getUint32(offset + 16, true);
		if (diskNumber !== 0 || cdDisk !== 0 || entriesOnDisk !== entryCount) {
			throw new PackageZipError(
				"Multi-disk ZIP archives are not supported.",
				"corrupt",
			);
		}
		return { cdOffset, entryCount };
	}
	throw new PackageZipError("Not a ZIP archive.", "not_zip");
}

/** Parse the central directory and resolve each entry's local record span. */
function listEntries(bytes: Uint8Array): ZipEntry[] {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const eocd = findEndOfCentralDirectory(view, bytes.byteLength);
	const entries: ZipEntry[] = [];
	let cursor = eocd.cdOffset;
	for (let i = 0; i < eocd.entryCount; i++) {
		if (cursor + 46 > bytes.byteLength) {
			throw new PackageZipError("Corrupt central directory.", "corrupt");
		}
		if (view.getUint32(cursor, true) !== CENTRAL_SIGNATURE) {
			throw new PackageZipError("Corrupt central directory entry.", "corrupt");
		}
		const compressedSize = view.getUint32(cursor + 20, true);
		const uncompressedSize = view.getUint32(cursor + 24, true);
		const nameLength = view.getUint16(cursor + 28, true);
		const extraLength = view.getUint16(cursor + 30, true);
		const commentLength = view.getUint16(cursor + 32, true);
		const localHeaderOffset = view.getUint32(cursor + 42, true);
		const nameStart = cursor + 46;
		const nameEnd = nameStart + nameLength;
		if (nameEnd > bytes.byteLength) {
			throw new PackageZipError(
				"Corrupt central directory entry name.",
				"corrupt",
			);
		}
		const cdEnd = nameEnd + extraLength + commentLength;
		if (cdEnd > bytes.byteLength) {
			throw new PackageZipError("Corrupt central directory entry.", "corrupt");
		}
		const name = textDecoder.decode(bytes.subarray(nameStart, nameEnd));

		if (
			compressedSize === ZIP64_SENTINEL ||
			uncompressedSize === ZIP64_SENTINEL ||
			localHeaderOffset === ZIP64_SENTINEL
		) {
			throw new PackageZipError("ZIP64 archives are not supported.", "zip64");
		}

		// The local header carries its own name/extra lengths, which can
		// differ from the central directory's.
		const local = localHeaderOffset;
		if (local + 30 > bytes.byteLength) {
			throw new PackageZipError("Corrupt local file header.", "corrupt");
		}
		if (view.getUint32(local, true) !== LOCAL_SIGNATURE) {
			throw new PackageZipError("Corrupt local file header.", "corrupt");
		}
		const localNameLength = view.getUint16(local + 26, true);
		const localExtraLength = view.getUint16(local + 28, true);
		let localEnd =
			local + 30 + localNameLength + localExtraLength + compressedSize;
		// General purpose bit 3 marks a data descriptor after the payload
		// (APPNOTE 4.3.9): optional signature + crc + sizes, 12 or 16 bytes.
		// It is part of the local record and must be copied verbatim.
		if (view.getUint16(local + 6, true) & 0x0008) {
			const hasSignature =
				localEnd + 4 <= bytes.byteLength &&
				view.getUint32(localEnd, true) === 0x08074b50;
			const descriptorSize = hasSignature ? 16 : 12;
			const crcOffset = localEnd + (hasSignature ? 4 : 0);
			// The descriptor's CRC must match the central directory's;
			// otherwise the payload boundary is unknown and the record
			// cannot be copied verbatim.
			if (
				localEnd + descriptorSize > bytes.byteLength ||
				view.getUint32(crcOffset, true) !== view.getUint32(cursor + 16, true)
			) {
				throw new PackageZipError("Truncated entry data.", "corrupt");
			}
			localEnd += descriptorSize;
		}
		if (localEnd > bytes.byteLength) {
			throw new PackageZipError("Truncated entry data.", "corrupt");
		}

		entries.push({
			name,
			isManifest: name === MANIFEST_ENTRY_NAME,
			localStart: local,
			localEnd,
			cdStart: cursor,
			cdEnd,
		});
		cursor = cdEnd;
	}
	return entries;
}

/** Stored (uncompressed) local record + central record for the manifest. */
function manifestRecords(
	manifestBytes: Uint8Array,
	nameBytes: Uint8Array,
	now: Date,
): { local: Uint8Array; central: Uint8Array } {
	const { time, date } = dosDateTime(now);
	const crc = crc32(manifestBytes);
	const size = manifestBytes.byteLength;

	const local = new Uint8Array(30 + nameBytes.byteLength);
	const lv = new DataView(local.buffer);
	lv.setUint32(0, LOCAL_SIGNATURE, true);
	lv.setUint16(4, time, true);
	lv.setUint16(6, date, true);
	lv.setUint16(8, 0, true); // flags
	lv.setUint16(10, 0, true); // method: stored
	lv.setUint32(14, crc, true);
	lv.setUint32(18, size, true);
	lv.setUint32(22, size, true);
	lv.setUint16(26, nameBytes.byteLength, true);
	lv.setUint16(28, 0, true); // extra length
	local.set(nameBytes, 30);

	const central = new Uint8Array(46 + nameBytes.byteLength);
	const cv = new DataView(central.buffer);
	cv.setUint32(0, CENTRAL_SIGNATURE, true);
	cv.setUint16(4, 20, true); // version made by: 2.0
	cv.setUint16(6, 20, true); // version needed
	cv.setUint16(8, 0, true); // flags
	cv.setUint16(10, 0, true); // method: stored
	cv.setUint16(12, time, true);
	cv.setUint16(14, date, true);
	cv.setUint32(16, crc, true);
	cv.setUint32(20, size, true);
	cv.setUint32(24, size, true);
	cv.setUint16(28, nameBytes.byteLength, true);
	// extra/comment/disk/internal/external lengths and attrs stay 0.
	central.set(nameBytes, 46);

	return { local, central };
}

/**
 * Return a copy of `zipBytes` whose root `ty-plus.manifest.json` is
 * `manifestJson`. Any existing root manifest entry is dropped and a
 * stored manifest entry is appended; every other entry's local record
 * and central record are copied byte-for-byte with only the local
 * offset patched. Nested files that happen to share the manifest name
 * are payload, not the contract entry, and are preserved.
 */
export function injectManifestIntoZip(
	zipBytes: Uint8Array,
	manifestJson: string,
	now: Date = new Date(),
): Uint8Array<ArrayBuffer> {
	if (zipBytes.byteLength === 0) {
		throw new PackageZipError("Archive is empty.", "empty");
	}
	const entries = listEntries(zipBytes);
	const kept = entries.filter((entry) => !entry.isManifest);

	const manifestBytes = textEncoder.encode(manifestJson);
	const manifestNameBytes = textEncoder.encode(MANIFEST_ENTRY_NAME);
	const manifest = manifestRecords(manifestBytes, manifestNameBytes, now);

	// Local records: kept entries in original order, manifest last.
	const localParts: Uint8Array[] = [];
	const newLocalOffsets = new Map<ZipEntry, number>();
	let offset = 0;
	for (const entry of kept) {
		newLocalOffsets.set(entry, offset);
		const record = zipBytes.slice(entry.localStart, entry.localEnd);
		localParts.push(record);
		offset += record.byteLength;
	}
	const manifestLocalOffset = offset;
	localParts.push(manifest.local, manifestBytes);
	offset += manifest.local.byteLength + manifestBytes.byteLength;
	const cdStart = offset;

	// Central records: verbatim copies with the local offset patched,
	// then the synthesized manifest record.
	const cdParts: Uint8Array[] = [];
	let cdSize = 0;
	for (const entry of kept) {
		const record = zipBytes.slice(entry.cdStart, entry.cdEnd);
		const patched = record.slice();
		new DataView(
			patched.buffer,
			patched.byteOffset,
			patched.byteLength,
		).setUint32(42, newLocalOffsets.get(entry) ?? 0, true);
		cdParts.push(patched);
		cdSize += patched.byteLength;
	}
	const manifestCentral = manifest.central.slice();
	new DataView(
		manifestCentral.buffer,
		manifestCentral.byteOffset,
		manifestCentral.byteLength,
	).setUint32(42, manifestLocalOffset, true);
	cdParts.push(manifestCentral);
	cdSize += manifestCentral.byteLength;

	const out = new Uint8Array(cdStart + cdSize + EOCD_MIN_SIZE);
	let write = 0;
	for (const part of localParts) {
		out.set(part, write);
		write += part.byteLength;
	}
	for (const part of cdParts) {
		out.set(part, write);
		write += part.byteLength;
	}
	const eocd = new DataView(out.buffer, write, EOCD_MIN_SIZE);
	eocd.setUint32(0, EOCD_SIGNATURE, true);
	eocd.setUint16(4, 0, true); // disk number
	eocd.setUint16(6, 0, true); // cd disk
	eocd.setUint16(8, cdParts.length, true);
	eocd.setUint16(10, cdParts.length, true);
	eocd.setUint32(12, cdSize, true);
	eocd.setUint32(16, cdStart, true);
	eocd.setUint16(20, 0, true); // comment length

	return out;
}

/**
 * Prepare a replacement archive for a published package (Issue #1062).
 * The update flow has no metadata form — the manifest inside the ZIP is
 * the metadata source — so the only field the UI rewrites is `version`,
 * which the server requires to be a SemVer greater than the published
 * one. The manifest is read with the same inspector the publisher
 * Worker uses, its `version` is replaced, and the archive is repacked
 * through {@link injectManifestIntoZip}.
 */
export async function updateManifestVersionInZip(
	zipBytes: Uint8Array,
	version: string,
): Promise<Uint8Array<ArrayBuffer>> {
	let inspection: Awaited<ReturnType<typeof inspectZip>>;
	try {
		inspection = await inspectZip(zipBytes);
	} catch (error) {
		if (error instanceof ZipValidationError) {
			throw new PackageZipError(error.message, "not_zip");
		}
		throw error;
	}
	let manifestJson: unknown;
	try {
		const bytes = await inspection.readFile(MANIFEST_ENTRY_NAME);
		manifestJson = JSON.parse(new TextDecoder().decode(bytes));
	} catch (error) {
		if (error instanceof SyntaxError) {
			throw new PackageZipError(
				"ty-plus.manifest.json is not valid JSON.",
				"manifest_invalid",
			);
		}
		if (
			error instanceof ZipValidationError &&
			error.message.startsWith("Entry not found")
		) {
			throw new PackageZipError(
				"Archive is missing ty-plus.manifest.json.",
				"manifest_missing",
			);
		}
		throw error;
	}
	if (typeof manifestJson !== "object" || manifestJson === null) {
		throw new PackageZipError(
			"ty-plus.manifest.json is not a JSON object.",
			"manifest_invalid",
		);
	}
	const updated = { ...(manifestJson as Record<string, unknown>), version };
	return injectManifestIntoZip(zipBytes, JSON.stringify(updated));
}
