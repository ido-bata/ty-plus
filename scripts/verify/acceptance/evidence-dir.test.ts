import path from "node:path";
import { describe, expect, it } from "vitest";

import { resolveEvidenceDir } from "./evidence-dir";

const ROOT = path.resolve("/repo/ty-plus");
const STAMP = "2026-01-01T00-00-00-000Z";

describe("resolveEvidenceDir", () => {
	it("defaults to .tmp/e2e/<stamp> inside the repo scratch dir", () => {
		expect(resolveEvidenceDir(ROOT, undefined, STAMP)).toBe(
			path.join(ROOT, ".tmp", "e2e", STAMP),
		);
	});

	it("accepts --out inside .tmp", () => {
		expect(resolveEvidenceDir(ROOT, ".tmp/e2e/custom", STAMP)).toBe(
			path.join(ROOT, ".tmp", "e2e", "custom"),
		);
		expect(resolveEvidenceDir(ROOT, ".tmp/other-scratch", STAMP)).toBe(
			path.join(ROOT, ".tmp", "other-scratch"),
		);
	});

	it("accepts an absolute path inside .tmp", () => {
		const abs = path.join(ROOT, ".tmp", "abs-out");
		expect(resolveEvidenceDir(ROOT, abs, STAMP)).toBe(abs);
	});

	it("rejects the old docs/verification output target", () => {
		expect(() =>
			resolveEvidenceDir(ROOT, "docs/verification/e2e-acceptance/raw", STAMP),
		).toThrow(/\.tmp/);
		expect(() =>
			resolveEvidenceDir(
				ROOT,
				path.join(ROOT, "docs", "verification", "e2e"),
				STAMP,
			),
		).toThrow(/\.tmp/);
	});

	it("rejects paths outside .tmp and .. escapes", () => {
		for (const out of [
			"artifacts/e2e",
			"/tmp/e2e-out",
			".tmp/../docs/x",
			"../outside",
			".",
		]) {
			expect(() => resolveEvidenceDir(ROOT, out, STAMP)).toThrow(/\.tmp/);
		}
	});

	it("rejects .tmp itself as the output dir", () => {
		expect(() => resolveEvidenceDir(ROOT, ".tmp", STAMP)).toThrow(/\.tmp/);
		expect(() =>
			resolveEvidenceDir(ROOT, path.join(ROOT, ".tmp"), STAMP),
		).toThrow(/\.tmp/);
	});
});
