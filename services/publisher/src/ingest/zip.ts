/**
 * Minimal read-only ZIP inspector for package upload validation
 * (ADR-0009 §1).
 *
 * Dependency-free on purpose: the publisher Worker bundle stays small and
 * the audit surface stays tiny. Supports the two methods real archives
 * use — stored (0) and deflate (8, raw) — via `DecompressionStream`,
 * which is available on Workers, Bun and Node 18+.
 *
 * Only metadata is extracted eagerly. Payload files are decompressed
 * lazily through `readFile`, and the ingest path only ever reads
 * `ty-plus.manifest.json`: the catalog serves the original ZIP bytes, so
 * payload integrity is carried by the recorded archive SHA-256, not by
 * re-compression here.
 */

export const ZIP_LIMITS = {
	/** Compressed upload size cap (checked by the caller on raw bytes). */
	maxCompressedBytes: 50 * 1024 * 1024,
	/** Sum of declared uncompressed sizes. */
	maxUncompressedBytes: 200 * 1024 * 1024,
	maxEntries: 1000,
} as const;

export class ZipValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ZipValidationError";
	}
}

export interface ZipFileInfo {
	name: string;
	/** Declared uncompressed size from the central directory. */
	sizeBytes: number;
}

export interface ZipInspection {
	/** Non-directory entries. */
	files: ZipFileInfo[];
	totalUncompressedBytes: number;
	/** Decompress a single entry by name. Throws ZipValidationError. */
	readFile(name: string): Promise<Uint8Array>;
}

interface CentralEntry {
	name: string;
	method: number;
	compressedSize: number;
	uncompressedSize: number;
	crc32: number;
	localHeaderOffset: number;
	symlink: boolean;
	externalAttributes: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_MIN_SIZE = 22;
const EOCD_MAX_COMMENT = 0xffff;
const ZIP64_SENTINEL = 0xffffffff;

const textDecoder = new TextDecoder();

function findEndOfCentralDirectory(
	view: DataView,
	size: number,
): { offset: number; entryCount: number; cdOffset: number } {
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
			throw new ZipValidationError(
				"Multi-disk ZIP archives are not supported.",
			);
		}
		return { offset, entryCount, cdOffset };
	}
	throw new ZipValidationError(
		"Not a ZIP archive (end of central directory not found).",
	);
}

function isUnsafeEntryName(name: string): boolean {
	if (name.length === 0 || name.includes("\0") || name.includes("\\")) {
		return true;
	}
	if (name.startsWith("/")) {
		return true;
	}
	for (const segment of name.split("/")) {
		if (segment === ".." || segment === "") {
			return true;
		}
	}
	return false;
}

function isSymlinkExternalAttributes(externalAttributes: number): boolean {
	// Unix mode lives in the high 16 bits of the external attributes.
	const mode = (externalAttributes >>> 16) & 0xffff;
	return (mode & 0o170000) === 0o120000;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
	// Copy into a fresh ArrayBuffer: BlobPart requires Uint8Array<ArrayBuffer>
	// and the input may be a view over a SharedArrayBuffer-capable buffer.
	const copy = new Uint8Array(data);
	const stream = new Blob([copy])
		.stream()
		.pipeThrough(new DecompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Parse and validate a ZIP archive. Throws {@link ZipValidationError} on
 * any contract violation (encrypted entries, symlinks, traversal,
 * unsupported methods, size/count caps, corrupt structure).
 */
export async function inspectZip(
	bytes: Uint8Array,
	limits: {
		maxUncompressedBytes?: number;
		maxEntries?: number;
	} = {},
): Promise<ZipInspection> {
	const maxUncompressed =
		limits.maxUncompressedBytes ?? ZIP_LIMITS.maxUncompressedBytes;
	const maxEntries = limits.maxEntries ?? ZIP_LIMITS.maxEntries;

	if (bytes.byteLength < EOCD_MIN_SIZE) {
		throw new ZipValidationError("Archive is too small to be a ZIP file.");
	}
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const eocd = findEndOfCentralDirectory(view, bytes.byteLength);
	if (eocd.entryCount > maxEntries) {
		throw new ZipValidationError(
			`Archive has ${eocd.entryCount} entries (limit ${maxEntries}).`,
		);
	}
	if (eocd.cdOffset + 0 >= bytes.byteLength) {
		throw new ZipValidationError("Central directory offset is out of range.");
	}

	const entries: CentralEntry[] = [];
	let offset = eocd.cdOffset;
	let totalUncompressed = 0;
	for (let i = 0; i < eocd.entryCount; i++) {
		if (offset + 46 > bytes.byteLength) {
			throw new ZipValidationError("Truncated central directory.");
		}
		if (view.getUint32(offset, true) !== CENTRAL_SIGNATURE) {
			throw new ZipValidationError("Corrupt central directory entry.");
		}
		const flags = view.getUint16(offset + 8, true);
		const method = view.getUint16(offset + 10, true);
		const crc32 = view.getUint32(offset + 16, true);
		const compressedSize = view.getUint32(offset + 20, true);
		const uncompressedSize = view.getUint32(offset + 24, true);
		const nameLength = view.getUint16(offset + 28, true);
		const extraLength = view.getUint16(offset + 30, true);
		const commentLength = view.getUint16(offset + 32, true);
		const externalAttributes = view.getUint32(offset + 38, true);
		const localHeaderOffset = view.getUint32(offset + 42, true);
		const nameStart = offset + 46;
		const nameEnd = nameStart + nameLength;
		if (nameEnd > bytes.byteLength) {
			throw new ZipValidationError("Truncated central directory entry name.");
		}
		const name = textDecoder.decode(bytes.subarray(nameStart, nameEnd));
		offset = nameEnd + extraLength + commentLength;

		if (flags & 0x1) {
			throw new ZipValidationError("Encrypted ZIP entries are not allowed.");
		}
		if (
			compressedSize === ZIP64_SENTINEL ||
			uncompressedSize === ZIP64_SENTINEL ||
			localHeaderOffset === ZIP64_SENTINEL
		) {
			throw new ZipValidationError("ZIP64 archives are not supported.");
		}
		if (method !== 0 && method !== 8) {
			throw new ZipValidationError(
				`Unsupported ZIP compression method ${method}.`,
			);
		}
		if (isUnsafeEntryName(name) && !name.endsWith("/")) {
			throw new ZipValidationError(`Unsafe entry path: ${name}`);
		}
		const entry: CentralEntry = {
			name,
			method,
			compressedSize,
			uncompressedSize,
			crc32,
			localHeaderOffset,
			symlink: isSymlinkExternalAttributes(externalAttributes),
			externalAttributes,
		};
		if (entry.symlink && !name.endsWith("/")) {
			throw new ZipValidationError(`Symbolic links are not allowed: ${name}`);
		}
		if (name.endsWith("/")) {
			continue;
		}
		totalUncompressed += uncompressedSize;
		if (totalUncompressed > maxUncompressed) {
			throw new ZipValidationError(
				`Archive expands beyond the ${maxUncompressed} byte limit.`,
			);
		}
		entries.push(entry);
	}

	const byName = new Map(entries.map((entry) => [entry.name, entry]));

	async function readFile(name: string): Promise<Uint8Array> {
		const entry = byName.get(name);
		if (!entry) {
			throw new ZipValidationError(`Entry not found: ${name}`);
		}
		const local = entry.localHeaderOffset;
		if (local + 30 > bytes.byteLength) {
			throw new ZipValidationError("Truncated local file header.");
		}
		if (view.getUint32(local, true) !== LOCAL_SIGNATURE) {
			throw new ZipValidationError("Corrupt local file header.");
		}
		const nameLength = view.getUint16(local + 26, true);
		const extraLength = view.getUint16(local + 28, true);
		const dataStart = local + 30 + nameLength + extraLength;
		const dataEnd = dataStart + entry.compressedSize;
		if (dataEnd > bytes.byteLength) {
			throw new ZipValidationError("Truncated entry data.");
		}
		const compressed = bytes.subarray(dataStart, dataEnd);
		const data = entry.method === 0 ? compressed : await inflateRaw(compressed);
		if (data.byteLength !== entry.uncompressedSize) {
			throw new ZipValidationError(
				`Size mismatch for entry ${name}: declared ${entry.uncompressedSize}, got ${data.byteLength}.`,
			);
		}
		return data;
	}

	return {
		files: entries.map((entry) => ({
			name: entry.name,
			sizeBytes: entry.uncompressedSize,
		})),
		totalUncompressedBytes: totalUncompressed,
		readFile,
	};
}
