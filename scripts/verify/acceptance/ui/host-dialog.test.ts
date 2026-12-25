import { spawnSync } from "node:child_process";
import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { E2EContext } from "../ctx";
import {
	assertHostDialogChildExit,
	publishHostDialogRequest,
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

describe("publishHostDialogRequest", () => {
	it("publishes complete JSON at the final name and leaves no tmp artifact", async () => {
		const root = await makeTmp();
		const payload = { script: "/run/dir/dlg-1.ps1", out: "/run/dir/dlg-1.out" };

		const finalPath = await publishHostDialogRequest(
			root,
			"request-123-1.json",
			payload,
		);

		expect(finalPath).toBe(path.join(root, "request-123-1.json"));
		expect(JSON.parse(await readFile(finalPath, "utf8"))).toEqual(payload);
		const entries = await readdir(root);
		// The staging name must never satisfy the wrapper's
		// `request-*.json` claim filter — it has to end in `.tmp`.
		expect(entries).toEqual(["request-123-1.json"]);
	});

	it("refuses to publish into a missing directory instead of half-writing", async () => {
		const root = await makeTmp();
		const missing = path.join(root, "no-such-dir");
		await expect(
			publishHostDialogRequest(missing, "request-1.json", {
				script: "a.ps1",
				out: "a.out",
			}),
		).rejects.toThrow();
		await expect(stat(path.join(missing, "request-1.json"))).rejects.toThrow();
	});
});

describe("E2EContext host-dialog expectations", () => {
	const makeCtx = () =>
		new E2EContext({
			extensionDir: "/nonexistent",
			evidenceDir: "/nonexistent",
		});

	it("counts expectations and resolves them down to zero", () => {
		const ctx = makeCtx();
		expect(ctx.pendingHostDialogCount()).toBe(0);
		ctx.expectHostDialog();
		ctx.expectHostDialog();
		expect(ctx.pendingHostDialogCount()).toBe(2);
		ctx.resolveHostDialog();
		expect(ctx.pendingHostDialogCount()).toBe(1);
		ctx.resolveHostDialog();
		expect(ctx.pendingHostDialogCount()).toBe(0);
	});

	it("never resolves below zero — a dismissal without an expectation is harmless", () => {
		const ctx = makeCtx();
		ctx.resolveHostDialog();
		ctx.resolveHostDialog();
		expect(ctx.pendingHostDialogCount()).toBe(0);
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
