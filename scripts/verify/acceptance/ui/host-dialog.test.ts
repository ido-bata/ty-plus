import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
	assertHostDialogChildExit,
	sweepStaleHostDialogDirs,
} from "./host-dialog";

const PREFIX = "ty-plus-e2e-host-dialog-";

const deadPid = (): number => {
	const result = spawnSync(process.execPath, ["-e", ""], {
		timeout: 10_000,
	});
	if (result.pid === undefined) throw new Error("no pid");
	return result.pid;
};

let tmpRoot: string | undefined;

const makeTmp = async (): Promise<string> => {
	tmpRoot = await mkdtemp(path.join(os.tmpdir(), "hd-test-"));
	return tmpRoot;
};

afterEach(async () => {
	if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
	tmpRoot = undefined;
});

describe("sweepStaleHostDialogDirs", () => {
	it("removes a directory whose owner pid is dead", async () => {
		const root = await makeTmp();
		const name = `${PREFIX}${deadPid()}`;
		const dir = path.join(root, name);
		await mkdir(dir, { recursive: true });
		await writeFile(path.join(dir, "request-1.json"), "{}");

		const removed = await sweepStaleHostDialogDirs(root, "excluded");

		expect(removed).toEqual([name]);
		await expect(stat(dir)).rejects.toThrow();
	});

	it("keeps a directory whose owner pid is alive, regardless of age", async () => {
		const root = await makeTmp();
		const name = `${PREFIX}${process.pid}`;
		const dir = path.join(root, name);
		await mkdir(dir, { recursive: true });

		const removed = await sweepStaleHostDialogDirs(root, "excluded");

		expect(removed).toEqual([]);
		await expect(stat(dir)).resolves.toBeDefined();
	});

	it("keeps the current run's directory by name even if its pid looks dead", async () => {
		const root = await makeTmp();
		const name = `${PREFIX}${deadPid()}`;
		const dir = path.join(root, name);
		await mkdir(dir, { recursive: true });

		const removed = await sweepStaleHostDialogDirs(root, name);

		expect(removed).toEqual([]);
	});

	it("never touches foreign or malformed directory names", async () => {
		const root = await makeTmp();
		const foreign = [
			"other-tool-dir",
			`${PREFIX}notapid`,
			`${PREFIX}123-extra`,
			`${PREFIX}0`,
			`${PREFIX}-5`,
		];
		for (const name of foreign) {
			await mkdir(path.join(root, name), { recursive: true });
		}
		// A dead-pid sibling that must still be removed proves the sweep ran.
		const stale = `${PREFIX}${deadPid()}`;
		await mkdir(path.join(root, stale), { recursive: true });

		const removed = await sweepStaleHostDialogDirs(root, "excluded");

		expect(removed).toEqual([stale]);
		for (const name of foreign) {
			await expect(stat(path.join(root, name))).resolves.toBeDefined();
		}
	});
});

describe("assertHostDialogChildExit", () => {
	it("accepts a clean zero exit", () => {
		expect(() => assertHostDialogChildExit("0\n")).not.toThrow();
		expect(() => assertHostDialogChildExit("0")).not.toThrow();
	});

	it("rejects non-zero, empty, and unparsable exit markers", () => {
		for (const content of ["1\n", "-1", "", "abc", "  "]) {
			expect(() => assertHostDialogChildExit(content)).toThrow(
				/host-dialog task script exited/,
			);
		}
	});
});
