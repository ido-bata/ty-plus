import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SignZxpConfig, SignZxpOptions } from "../sign/zxp";

const state = vi.hoisted(() => ({
	order: [] as string[],
}));

const mocks = vi.hoisted(() => ({
	buildReleaseWorker: vi.fn(
		async (sign: (staged: string) => Promise<unknown>) =>
			sign("/staged/operation-worker"),
	),
	assertNoSecrets: vi.fn(() => {
		state.order.push("secret-scan");
	}),
	signZxp: vi.fn((_config: SignZxpConfig, _options?: SignZxpOptions) => {
		state.order.push("sign-zxp");
	}),
	verifyZxp: vi.fn((_config: SignZxpConfig) => {
		state.order.push("verify-zxp");
	}),
}));

vi.mock("../../cep/operation-worker-update", () => ({
	buildReleaseWorker: mocks.buildReleaseWorker,
}));

vi.mock("../release/secret-scan", () => ({
	assertNoSecrets: mocks.assertNoSecrets,
}));

vi.mock("../sign/signature-evidence", () => ({
	extractSignatureEvidence: vi.fn(() => ({
		algorithm: "codesign",
		value: "c".repeat(40),
		certificateSha256: "d".repeat(64),
	})),
}));

vi.mock("../sign/zxp", () => ({
	resolveReleaseSignZxpConfig: (env: Record<string, string>) => {
		if (!env.TY_PLUS_ZXP_CERT_PATH || !env.TY_PLUS_ZXP_CERT_PASSWORD) {
			throw new Error(
				"[sign-zxp] release-trust ZXP signing is not configured … never falls back to a self-signed certificate.",
			);
		}
		return {
			signCmd: "ZXPSignCmd",
			inputDir: "/staged-pack",
			outputFile: "dist/app.ty-plus.zxp",
			certFile: env.TY_PLUS_ZXP_CERT_PATH,
			certPassword: env.TY_PLUS_ZXP_CERT_PASSWORD,
		};
	},
	signZxp: mocks.signZxp,
	verifyZxp: mocks.verifyZxp,
}));

import { plannedSteps, runReleaseBuild, runStepWith } from "./release";

const env = {
	TY_PLUS_SIGN_IDENTITY: "Developer ID Application: Ty Plus (TEAM)",
	TY_PLUS_NOTARY_PROFILE: "ty-plus-notary",
	TY_PLUS_ZXP_CERT_PATH: "certs/ty-plus.zxp.p12",
	TY_PLUS_ZXP_CERT_PASSWORD: "zxp-secret",
};

describe("plannedSteps", () => {
	it("builds the ExtendScript host before the panel that loads it", () => {
		const plan = plannedSteps({ productVersion: "0.10.1" });
		expect(plan.steps.map((s) => s.name)).toEqual([
			"build:extendscript-host (panel host bundle)",
			"build:cep (production panel trust)",
			"verify packaged bundle (release trust)",
			"package zip",
			"generate release manifest (release trust)",
		]);
		// Regression: the pack must contain `jsx/ty-plus-host.jsx`, which only
		// `build:extendscript-host` emits. A plan without it produced artifacts
		// that packaged and verified but failed every host operation at runtime.
		expect(plan.hostBundle.args).toContain("build:extendscript-host");
		expect(plan.steps.indexOf(plan.hostBundle)).toBeLessThan(
			plan.steps.indexOf(plan.panel),
		);
	});

	it("exposes steps by role so a longer plan cannot shift them", () => {
		const plan = plannedSteps({ productVersion: "0.10.1" });
		expect(plan.verifyGate.args).toContain("--trust-mode=release");
		expect(plan.packageZip.args).toContain("zip");
		expect(plan.releaseManifest.args).toContain(
			"--artifact=dist/app.ty-plus.zxp",
		);
		expect(
			plan.steps.some((s) => /gh release|publish/i.test(s.args.join(" "))),
		).toBe(false);
	});
});

describe("runReleaseBuild", () => {
	beforeEach(() => {
		state.order = [];
		mocks.assertNoSecrets.mockClear();
		mocks.signZxp.mockClear();
		mocks.verifyZxp.mockClear();
	});

	it("refuses before building anything when signing is unconfigured", async () => {
		const run = vi.fn();
		await expect(
			runReleaseBuild({ run, platform: "macos", env: {} }),
		).rejects.toThrow(/refuses to continue unsigned/);
		expect(run).not.toHaveBeenCalled();
	});

	it("refuses before building anything when the ZXP certificate is unconfigured", async () => {
		const run = vi.fn();
		await expect(
			runReleaseBuild({
				run,
				platform: "macos",
				runSign: () => undefined,
				env: {
					TY_PLUS_SIGN_IDENTITY: "Developer ID Application: Ty Plus (TEAM)",
					TY_PLUS_NOTARY_PROFILE: "ty-plus-notary",
				},
			}),
		).rejects.toThrow(/self-signed certificate/);
		expect(run).not.toHaveBeenCalled();
	});

	it("scans for secrets before any distributable artifact is packaged", async () => {
		await runReleaseBuild({
			platform: "macos",
			env,
			run: (step) => {
				state.order.push(step.name);
			},
			runSign: () => undefined,
		});
		const scanAt = state.order.indexOf("secret-scan");
		expect(scanAt).toBeGreaterThan(
			state.order.indexOf("verify packaged bundle (release trust)"),
		);
		expect(scanAt).toBeLessThan(state.order.indexOf("package zip"));
		// The scan covers the staged pack input — the bytes that ship.
		expect(mocks.assertNoSecrets).toHaveBeenCalledWith(
			expect.stringContaining("cep-release"),
		);
	});

	it("signs the ZXP without certificate generation and verifies the signature", async () => {
		await runReleaseBuild({
			platform: "macos",
			env,
			run: () => undefined,
			runSign: () => undefined,
		});
		expect(mocks.signZxp).toHaveBeenCalledTimes(1);
		expect(mocks.verifyZxp).toHaveBeenCalledTimes(1);
		const options = mocks.signZxp.mock.calls[0]?.[1] as {
			generateIfMissing?: boolean;
		};
		expect(options.generateIfMissing).toBe(false);
	});

	it("never renders a certificate password in a step failure", () => {
		const runStep = runStepWith({});
		expect(() =>
			runStep({
				name: "sign",
				args: ["signtool", "sign", "/p", "s3cret-password", "worker.exe"],
			}),
		).toThrow(/\*\*\*/);
		expect(() =>
			runStep({
				name: "sign",
				args: ["signtool", "sign", "/p", "s3cret-password", "worker.exe"],
			}),
		).not.toThrow(/s3cret-password/);
	});
});
