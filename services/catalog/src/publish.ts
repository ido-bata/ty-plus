import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { loadContractValidators } from './contract/api';
import {
	CATALOG_CONTENT_ID_PATTERN,
	type CatalogEntry,
	type CatalogEntryFile,
	type CatalogManifest,
} from "./contract/types";

/**
 * Publish pipeline for the Git-managed catalog manifest (ADR-0008).
 *
 * Reads source entries from disk, validates every candidate entry against the
 * canonical JSON Schema contract plus file-level integrity (existence, size,
 * sha256), and only after ALL entries pass writes the deployable manifest and
 * assets. A single invalid entry aborts the whole run without touching the
 * current published state — a partial failure can never emit a broken
 * manifest or a half-updated asset tree.
 *
 * Source layout (per content item):
 *
 *   <contentsDir>/<contentId>/entry.json      — entry fields + optional
 *                                               `draft` / `revoked` control flags
 *   <contentsDir>/<contentId>/assets/<name>   — declared distribution files
 *
 * Publish-time visibility rules (docs/architecture/catalog/index.md):
 *   - draft entries            -> excluded from the manifest
 *   - revoked entries          -> removed (existing assets are not re-emitted)
 *   - publishedAt in the future-> excluded until the time is reached
 *   - files that do not exist / mismatch sha256 or size -> publish aborts
 */

export interface PublishIssue {
	contentId?: string;
	field?: string;
	message: string;
}

export interface PublishSkippedEntry {
	contentId: string;
	reason: "draft" | "revoked" | "future_publish_at";
}

export interface PublishOptions {
	/** Directory containing one subdirectory per content item. */
	contentsDir: string;
	/** Deploy output directory; regenerated atomically on success. */
	outDir: string;
	/** Directory holding the canonical JSON Schema files. Defaults to the repo docs. */
	schemasDir?: string;
	/** Reference "now" for future-publishAt exclusion. Defaults to the wall clock. */
	now?: Date;
}

export type PublishResult =
	| {
			ok: true;
			manifest: CatalogManifest;
			manifestPath: string;
			assetPaths: string[];
			skipped: PublishSkippedEntry[];
	  }
	| {
			ok: false;
			issues: PublishIssue[];
			skipped: PublishSkippedEntry[];
	  };

/**
 * Control fields allowed on a source entry in addition to the wire schema.
 * They steer the pipeline and are stripped from the published projection.
 */
interface SourceControlFields {
	draft?: boolean;
	revoked?: boolean;
}

type SourceEntry = CatalogEntry & SourceControlFields;

const CONTROL_FIELD_NAMES = new Set(["draft", "revoked"]);

function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
	// WebCrypto keeps this pipeline portable (bun / node / workerd).
	return crypto.subtle.digest("SHA-256", bytes).then((digest) => {
		const view = new DataView(digest);
		let hex = "";
		for (let i = 0; i < digest.byteLength; i++) {
			hex += view.getUint8(i).toString(16).padStart(2, "0");
		}
		return hex;
	});
}

function hasControlFields(value: Record<string, unknown>): boolean {
	return [...CONTROL_FIELD_NAMES].some((name) => name in value);
}

export async function publishCatalog(
	options: PublishOptions,
): Promise<PublishResult> {
	const contentsDir = resolve(options.contentsDir);
	const outDir = resolve(options.outDir);
	const now = options.now ?? new Date();
	const validators = loadContractValidators(options.schemasDir);

	const issues: PublishIssue[] = [];
	const skipped: PublishSkippedEntry[] = [];
	const publishedEntries: {
		entry: CatalogEntry;
		files: { declared: CatalogEntryFile; bytes: Uint8Array }[];
	}[] = [];
	const seenContentIds = new Set<string>();

	let sourceIds: string[];
	try {
		// Collected in a plain loop: a filter/map/sort chain trips the
		// react-doctor js-combine-iterations warning without adding value.
		const dirents = await readdir(contentsDir, { withFileTypes: true });
		const names: string[] = [];
		for (const dirent of dirents) {
			if (dirent.isDirectory()) names.push(dirent.name);
		}
		sourceIds = names.sort();
	} catch (error) {
		return {
			ok: false,
			issues: [{ message: `Cannot read contents directory: ${String(error)}` }],
			skipped,
		};
	}

	// ---- Phase 1: validate everything. No output is written in this phase. ----
	for (const dirName of sourceIds) {
		const entryPath = join(contentsDir, dirName, "entry.json");
		let raw: string;
		try {
			raw = await readFile(entryPath, "utf8");
		} catch {
			issues.push({
				contentId: dirName,
				message: `Missing or unreadable entry.json.`,
			});
			continue;
		}

		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch (error) {
			issues.push({
				contentId: dirName,
				message: `entry.json is not valid JSON: ${String(error)}`,
			});
			continue;
		}

		if (
			typeof parsed !== "object" ||
			parsed === null ||
			Array.isArray(parsed)
		) {
			issues.push({
				contentId: dirName,
				message: `entry.json must be a JSON object.`,
			});
			continue;
		}

		const source = parsed as Record<string, unknown>;

		// Unknown non-schema fields are rejected even before schema validation,
		// so administrative fields can never leak into the published projection
		// by being renamed past the schema.
		const unknownFields = Object.keys(source).filter(
			(key) => !CONTROL_FIELD_NAMES.has(key) && !isSchemaField(key),
		);
		if (unknownFields.length > 0) {
			issues.push({
				contentId: dirName,
				field: unknownFields.join(", "),
				message: `Unknown entry field(s): ${unknownFields.join(", ")}.`,
			});
			continue;
		}

		for (const controlName of CONTROL_FIELD_NAMES) {
			const value = source[controlName];
			if (value !== undefined && typeof value !== "boolean") {
				issues.push({
					contentId: dirName,
					field: controlName,
					message: `${controlName} must be a boolean.`,
				});
			}
		}
		if (issues.some((issue) => issue.contentId === dirName)) {
			continue;
		}

		const control = hasControlFields(source)
			? (source as unknown as SourceControlFields)
			: {};
		const entry = source as unknown as SourceEntry;

		if (control.draft === true) {
			skipped.push({ contentId: dirName, reason: "draft" });
			continue;
		}
		if (control.revoked === true) {
			skipped.push({ contentId: dirName, reason: "revoked" });
			continue;
		}

		if (!validators.entry(source)) {
			issues.push({
				contentId: dirName,
				message: `Entry does not satisfy catalog-entry.schema.json.`,
			});
			continue;
		}

		if (entry.contentId !== dirName) {
			issues.push({
				contentId: dirName,
				field: "contentId",
				message: `contentId "${entry.contentId}" must match its directory name "${dirName}".`,
			});
			continue;
		}
		if (!CATALOG_CONTENT_ID_PATTERN.test(entry.contentId)) {
			issues.push({
				contentId: dirName,
				field: "contentId",
				message: `contentId is not a valid slug.`,
			});
			continue;
		}
		if (seenContentIds.has(entry.contentId)) {
			issues.push({
				contentId: dirName,
				message: `Duplicate contentId "${entry.contentId}".`,
			});
			continue;
		}
		seenContentIds.add(entry.contentId);

		if (new Date(entry.publishedAt).getTime() > now.getTime()) {
			skipped.push({ contentId: dirName, reason: "future_publish_at" });
			continue;
		}

		// File integrity: every declared file must exist and match sha256/size.
		const files: { declared: CatalogEntryFile; bytes: Uint8Array }[] = [];
		let filesOk = true;
		for (const declaredFile of entry.files) {
			const filePath = join(contentsDir, dirName, "assets", declaredFile.name);
			let bytes: Uint8Array<ArrayBuffer>;
			try {
				const info = await stat(filePath);
				if (!info.isFile()) {
					throw new Error("not a regular file");
				}
				if (info.size !== declaredFile.size) {
					issues.push({
						contentId: dirName,
						field: `files.${declaredFile.name}.size`,
						message: `Declared size ${declaredFile.size} does not match actual ${info.size}.`,
					});
					filesOk = false;
					continue;
				}
				bytes = new Uint8Array(await readFile(filePath));
			} catch {
				issues.push({
					contentId: dirName,
					field: `files.${declaredFile.name}`,
					message: `Asset file is missing or unreadable: assets/${declaredFile.name}.`,
				});
				filesOk = false;
				continue;
			}
			const actualSha256 = await sha256Hex(bytes);
			if (actualSha256 !== declaredFile.sha256) {
				issues.push({
					contentId: dirName,
					field: `files.${declaredFile.name}.sha256`,
					message: `Declared sha256 does not match actual content hash.`,
				});
				filesOk = false;
				continue;
			}
			files.push({ declared: declaredFile, bytes });
		}
		if (!filesOk) {
			continue;
		}

		publishedEntries.push({ entry: stripControlFields(entry), files });
	}

	if (issues.length > 0) {
		return { ok: false, issues, skipped };
	}

	// ---- Phase 2: emit. Reached only when every entry validated. ----
	publishedEntries.sort((a, b) =>
		a.entry.contentId < b.entry.contentId ? -1 : 1,
	);

	const manifest: CatalogManifest = {
		version: 1,
		generatedAt: now.toISOString(),
		entries: publishedEntries.map((published) => published.entry),
	};

	const stagingDir = `${outDir}.staging`;
	const previousDir = `${outDir}.previous`;
	await rm(stagingDir, { recursive: true, force: true });
	await rm(previousDir, { recursive: true, force: true });
	await mkdir(stagingDir, { recursive: true });

	const assetPaths: string[] = [];
	for (const published of publishedEntries) {
		for (const file of published.files) {
			const assetPath = join(
				stagingDir,
				"assets",
				published.entry.contentId,
				`r${published.entry.revision}`,
				file.declared.name,
			);
			await mkdir(dirname(assetPath), { recursive: true });
			await writeFile(assetPath, file.bytes);
			assetPaths.push(assetPath);
		}
	}
	const manifestPath = join(stagingDir, "catalog-manifest.json");
	await writeFile(
		manifestPath,
		`${JSON.stringify(manifest, null, "\t")}\n`,
		"utf8",
	);

	// Swap directories so outDir always holds a complete published state: the
	// current outDir moves aside, staging takes its place, and only then is
	// the old copy deleted.
	let hadPrevious = false;
	try {
		await rename(outDir, previousDir);
		hadPrevious = true;
	} catch {
		// No previous output (first publish) — nothing to move aside.
	}
	await rename(stagingDir, outDir);
	if (hadPrevious) {
		await rm(previousDir, { recursive: true, force: true });
	}

	return { ok: true, manifest, manifestPath, assetPaths, skipped };
}

function isSchemaField(key: string): boolean {
	// Fields accepted by catalog-entry.schema.json (additionalProperties: false).
	return [
		"contentId",
		"revision",
		"type",
		"title",
		"description",
		"category",
		"tags",
		"platforms",
		"compatibility",
		"author",
		"license",
		"files",
		"thumbnailUrl",
		"publishedAt",
	].includes(key);
}

function stripControlFields(entry: SourceEntry): CatalogEntry {
	const published: CatalogEntry = { ...entry };
	delete (published as Partial<SourceEntry>).draft;
	delete (published as Partial<SourceEntry>).revoked;
	return published;
}
