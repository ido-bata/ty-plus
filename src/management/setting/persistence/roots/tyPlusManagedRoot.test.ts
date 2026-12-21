import { beforeEach, describe, expect, it, vi } from "vitest";

const readSettings = vi.fn();
const readInitState = vi.fn();
const resolveInitAppRoot = vi.fn();

vi.mock("../../../storage/workspace/store", () => ({
	readSettings,
}));

vi.mock("../../onboarding/init", async () => {
	const actual = await vi.importActual<
		typeof import("../../onboarding/init")
	>("../../onboarding/init");
	return {
		...actual,
		readInitState,
		resolveInitAppRoot,
	};
});

describe("resolveTyPlusManagedRootForPersistence", () => {
	beforeEach(() => {
		readSettings.mockReset();
		readInitState.mockReset();
		resolveInitAppRoot.mockReset();
		resolveInitAppRoot.mockResolvedValue(null);
	});

	it("returns null when host support is known but onboarding locator is incomplete", async () => {
		resolveInitAppRoot.mockResolvedValue("/Adobe/AE/Support Files");
		readInitState.mockResolvedValue(null);
		readSettings.mockResolvedValue(
			JSON.stringify({ core: { paths: { supportRoot: "/chosen" } } }),
		);
		const win = {
			cep_node: {
				require: () => ({
					existsSync: () => true,
				}),
			},
		} as unknown as Window;
		const { resolveTyPlusManagedRootForPersistence } = await import(
			"./tyPlusManagedRoot"
		);
		await expect(
			resolveTyPlusManagedRootForPersistence(win),
		).resolves.toBeNull();
	});

	it("returns managed ty-plus when initialization is complete and settings path exists", async () => {
		resolveInitAppRoot.mockResolvedValue("/Adobe/AE/Support Files");
		readInitState.mockResolvedValue({
			supportRoot: "/chosen",
			updatedAt: new Date(),
		});
		readSettings.mockResolvedValue(
			JSON.stringify({ core: { paths: { supportRoot: "/chosen" } } }),
		);
		const win = {
			cep_node: {
				require: () => ({
					existsSync: () => true,
				}),
			},
		} as unknown as Window;
		const { resolveTyPlusManagedRootForPersistence } = await import(
			"./tyPlusManagedRoot"
		);
		const resolved = await resolveTyPlusManagedRootForPersistence(win);
		// Issue #216: this branch used to hand back a root relative to the CEP
		// process cwd. Support roots are absolute, so the result must be too.
		expect(resolved).toBe("/chosen/ty-plus");
	});

	it("reads ty-plus-init from host install root when available", async () => {
		resolveInitAppRoot.mockResolvedValue("/Adobe/AE/Support Files");
		readInitState.mockResolvedValue({
			supportRoot: "/chosen",
			updatedAt: new Date(),
		});
		readSettings.mockResolvedValue(
			JSON.stringify({ core: { paths: { supportRoot: "/chosen" } } }),
		);
		const win = {
			cep_node: {
				require: () => ({
					existsSync: () => true,
				}),
			},
		} as unknown as Window;
		const { resolveTyPlusManagedRootForPersistence } = await import(
			"./tyPlusManagedRoot"
		);
		await resolveTyPlusManagedRootForPersistence(win);
		expect(readInitState).toHaveBeenCalledWith(
			win,
			"/Adobe/AE/Support Files",
		);
	});

	it("uses locator supportRoot when settings JSON omits core.paths.supportRoot", async () => {
		resolveInitAppRoot.mockResolvedValue("/Adobe/AE/Support Files");
		readInitState.mockResolvedValue({
			supportRoot: "/from-locator",
			updatedAt: new Date(),
		});
		readSettings.mockResolvedValue("{}");
		const win = {
			cep_node: {
				require: () => ({
					existsSync: () => true,
				}),
			},
		} as unknown as Window;
		const { resolveTyPlusManagedRootForPersistence } = await import(
			"./tyPlusManagedRoot"
		);
		const resolved = await resolveTyPlusManagedRootForPersistence(win);
		expect(resolved).toBe("/from-locator/ty-plus");
	});
});
