import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { resolveEvidenceDir } from "./evidence-dir";

const STAMP = "2026-01-01T00-00-00-000Z";

const roots: string[] = [];
const makeRoot = (): string => {
	const root = fs.mkdtempSync(path.join(tmpdir(), "evidence-dir-"));
	roots.push(root);
	return fs.realpathSync(root);
};

afterEach(() => {
	for (const root of roots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe("resolveEvidenceDir", () => {
	it("defaults to .tmp/e2e/<stamp> inside the repo scratch dir", () => {
		const root = makeRoot();
		expect(resolveEvidenceDir(root, undefined, STAMP)).toBe(
			path.join(root, ".tmp", "e2e", STAMP),
		);
	});

	it("accepts --out inside .tmp", () => {
		const root = makeRoot();
		expect(resolveEvidenceDir(root, ".tmp/e2e/custom", STAMP)).toBe(
			path.join(root, ".tmp", "e2e", "custom"),
		);
		expect(resolveEvidenceDir(root, ".tmp/other-scratch", STAMP)).toBe(
			path.join(root, ".tmp", "other-scratch"),
		);
	});

	it("accepts an absolute path inside .tmp", () => {
		const root = makeRoot();
		const abs = path.join(root, ".tmp", "abs-out");
		expect(resolveEvidenceDir(root, abs, STAMP)).toBe(abs);
	});

	it("returns the real path when a scratch-internal symlink is used", () => {
		const root = makeRoot();
		fs.mkdirSync(path.join(root, ".tmp", "real-target"), { recursive: true });
		fs.symlinkSync(
			path.join(root, ".tmp", "real-target"),
			path.join(root, ".tmp", "alias"),
		);
		expect(resolveEvidenceDir(root, ".tmp/alias/out", STAMP)).toBe(
			path.join(root, ".tmp", "real-target", "out"),
		);
	});

	it("rejects the old docs/verification output target", () => {
		const root = makeRoot();
		fs.mkdirSync(path.join(root, "docs", "verification"), { recursive: true });
		expect(() =>
			resolveEvidenceDir(root, "docs/verification/e2e-acceptance/raw", STAMP),
		).toThrow(/\.tmp/);
		expect(() =>
			resolveEvidenceDir(
				root,
				path.join(root, "docs", "verification", "e2e"),
				STAMP,
			),
		).toThrow(/\.tmp/);
	});

	it("rejects paths outside .tmp and .. escapes", () => {
		const root = makeRoot();
		for (const out of [
			"artifacts/e2e",
			"/tmp/e2e-out",
			".tmp/../docs/x",
			"../outside",
			".",
		]) {
			expect(() => resolveEvidenceDir(root, out, STAMP)).toThrow(/\.tmp/);
		}
	});

	it("rejects .tmp itself as the output dir", () => {
		const root = makeRoot();
		fs.mkdirSync(path.join(root, ".tmp"), { recursive: true });
		expect(() => resolveEvidenceDir(root, ".tmp", STAMP)).toThrow(/\.tmp/);
		expect(() =>
			resolveEvidenceDir(root, path.join(root, ".tmp"), STAMP),
		).toThrow(/\.tmp/);
	});

	it("rejects a symlink inside .tmp that points outside the repo", () => {
		const root = makeRoot();
		const outside = makeRoot();
		fs.mkdirSync(path.join(root, ".tmp"), { recursive: true });
		fs.symlinkSync(outside, path.join(root, ".tmp", "escape"));
		expect(() => resolveEvidenceDir(root, ".tmp/escape/x", STAMP)).toThrow(
			/symlink/,
		);
	});

	it("rejects a symlinked .tmp directory", () => {
		const root = makeRoot();
		const outside = makeRoot();
		fs.symlinkSync(outside, path.join(root, ".tmp"));
		expect(() => resolveEvidenceDir(root, ".tmp/e2e/custom", STAMP)).toThrow(
			/symlink/,
		);
		expect(() => resolveEvidenceDir(root, undefined, STAMP)).toThrow(/symlink/);
	});
});
