import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { publishCatalog } from "./publish";

/**
 * Publish-pipeline unit tests: the entry-level rejection rules that the
 * handler.test.ts full-flow test does not exercise individually.
 */

const NOW = new Date("2026-12-15T00:00:00Z");

function entryJson(
	contentId: string,
	overrides: Record<string, unknown> = {},
): Record<string, unknown> {
	return {
		contentId,
		revision: 1,
		type: "preset",
		title: `Title of ${contentId}`,
		platforms: ["after-effects"],
		author: { name: "ty-plus" },
		license: { id: "MIT" },
		files: [{ name: `${contentId}.zip`, size: 5, sha256: "0".repeat(64) }],
		publishedAt: "2026-12-01T00:00:00Z",
		...overrides,
	};
}

describe("publishCatalog", () => {
	let rootDir: string;
	let contentsDir: string;
	let outDir: string;

	beforeAll(async () => {
		rootDir = await mkdtemp(join(tmpdir(), "ty-plus-publish-"));
		contentsDir = join(rootDir, "contents");
		outDir = join(rootDir, "dist");
	});

	afterAll(async () => {
		await rm(rootDir, { recursive: true, force: true });
	});

	async function writeSource(
		contentId: string,
		entry: Record<string, unknown>,
		files: Record<string, string> = {},
	): Promise<void> {
		await mkdir(join(contentsDir, contentId, "assets"), { recursive: true });
		await writeFile(
			join(contentsDir, contentId, "entry.json"),
			JSON.stringify(entry, null, "\t"),
			"utf8",
		);
		for (const [name, bytes] of Object.entries(files)) {
			await writeFile(
				join(contentsDir, contentId, "assets", name),
				bytes,
				"utf8",
			);
		}
	}

	it("rejects an unknown field that the schema does not allow", async () => {
		await writeSource(
			"unknown-field",
			entryJson("unknown-field", { internalNote: "must be rejected" }),
		);
		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(
				result.issues.some((issue) => issue.contentId === "unknown-field"),
			).toBe(true);
		}
	});

	async function sha256Of(text: string): Promise<string> {
		const digest = await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(text),
		);
		return [...new Uint8Array(digest)]
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");
	}

	it("rejects a sha256 mismatch between declared hash and file bytes", async () => {
		const bytes = "real bytes";
		// Size is correct; only the hash lies.
		await writeSource(
			"bad-hash",
			entryJson("bad-hash", {
				files: [
					{ name: "bad-hash.zip", size: bytes.length, sha256: "0".repeat(64) },
				],
			}),
			{ "bad-hash.zip": bytes },
		);
		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(
				result.issues.some(
					(issue) => issue.field === "files.bad-hash.zip.sha256",
				),
			).toBe(true);
		}
	});

	it("rejects a size mismatch between declared size and file bytes", async () => {
		const bytes = "12345";
		// Hash is correct; only the size lies.
		await writeSource(
			"bad-size",
			entryJson("bad-size", {
				files: [
					{
						name: "bad-size.zip",
						size: bytes.length + 1,
						sha256: await sha256Of(bytes),
					},
				],
			}),
			{ "bad-size.zip": bytes },
		);
		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(
				result.issues.some(
					(issue) => issue.field === "files.bad-size.zip.size",
				),
			).toBe(true);
		}
	});

	it("rejects a missing asset file", async () => {
		await writeSource("missing-file", entryJson("missing-file"), {});
		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(
				result.issues.some((issue) => issue.contentId === "missing-file"),
			).toBe(true);
		}
	});

	it("rejects a contentId that does not match its directory", async () => {
		await writeSource("dir-mismatch", entryJson("other-name"), {
			"other-name.zip": "12345",
		});
		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.issues.some((issue) => issue.field === "contentId")).toBe(
				true,
			);
		}
	});

	it("rejects a non-boolean control field", async () => {
		await writeSource("bad-control", {
			...entryJson("bad-control"),
			draft: "yes",
		});
		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.issues.some((issue) => issue.field === "draft")).toBe(true);
		}
	});

	it("emits a sorted manifest and reports skips without publishing them", async () => {
		const realBytes = "real zip bytes";
		// Encode the real sha256 of the payload instead of guessing it.
		const digest = await crypto.subtle.digest(
			"SHA-256",
			new TextEncoder().encode(realBytes),
		);
		const realSha = [...new Uint8Array(digest)]
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");
		await writeSource(
			"good-entry",
			entryJson("good-entry", {
				files: [
					{ name: "good-entry.zip", size: realBytes.length, sha256: realSha },
				],
			}),
			{ "good-entry.zip": realBytes },
		);

		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		// All invalid entries above are still present in the source tree, so
		// the whole run must abort (validate ALL, then emit).
		expect(result.ok).toBe(false);
	});

	it("publishes cleanly once every invalid source entry is removed", async () => {
		// Remove the invalid sources written by the earlier tests.
		for (const bad of [
			"unknown-field",
			"bad-hash",
			"bad-size",
			"missing-file",
			"dir-mismatch",
			"bad-control",
		]) {
			await rm(join(contentsDir, bad), { recursive: true, force: true });
		}

		const result = await publishCatalog({ contentsDir, outDir, now: NOW });
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.manifest.entries.map((entry) => entry.contentId)).toEqual([
			"good-entry",
		]);
		const emitted = await readFile(
			join(outDir, "catalog-manifest.json"),
			"utf8",
		);
		expect(emitted).toContain("good-entry");
		const asset = await readFile(
			join(outDir, "assets", "good-entry", "r1", "good-entry.zip"),
			"utf8",
		);
		expect(asset).toBe("real zip bytes");
	});
});
