import { describe, expect, it, vi } from "vitest";
import unauthenticatedFixture from "../../../../docs/architecture/catalog/fixtures/auth-v1/error.unauthenticated.json";
import sessionFixture from "../../../../docs/architecture/catalog/fixtures/auth-v1/session.principal.json";
import {
	authErrorFromLocation,
	createAuthClient,
	githubLoginUrl,
	googleLoginUrl,
	oauthLoginUrl,
} from "./auth";
import { ApiError } from "./http";

const jsonResponse = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});

describe("login URL builders", () => {
	it("builds the GitHub OAuth start URL with an encoded returnTo", () => {
		expect(githubLoginUrl("/dashboard")).toBe(
			"/auth/v1/github/start?returnTo=%2Fdashboard",
		);
		expect(githubLoginUrl()).toBe(
			"/auth/v1/github/start?returnTo=%2Fdashboard",
		);
	});

	it("builds the Google OAuth start URL (standard sign-in, Issue #1060)", () => {
		expect(googleLoginUrl("/dashboard")).toBe(
			"/auth/v1/google/start?returnTo=%2Fdashboard",
		);
		expect(oauthLoginUrl("google", "/plugins/mine")).toBe(
			"/auth/v1/google/start?returnTo=%2Fplugins%2Fmine",
		);
	});
});

describe("authErrorFromLocation", () => {
	it("returns the auth_error code when it is a known value", () => {
		expect(authErrorFromLocation("?auth_error=cancelled")).toBe("cancelled");
		expect(
			authErrorFromLocation("?returnTo=%2Fdashboard&auth_error=invalid_state"),
		).toBe("invalid_state");
	});
	it("returns null for missing or unknown codes", () => {
		expect(authErrorFromLocation("")).toBeNull();
		expect(authErrorFromLocation("?auth_error=bogus")).toBeNull();
		expect(authErrorFromLocation("?auth_error=")).toBeNull();
	});
});

describe("authClient.getSession", () => {
	it("returns the CreatorPrincipal from the contract fixture", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(200, sessionFixture));
		const client = createAuthClient(fetchImpl);
		const principal = await client.getSession();
		expect(principal).toEqual(sessionFixture.principal);
		expect(principal?.creatorId).toBe("grain-studio");
		expect(principal?.role).toBe("creator");
	});

	it("returns null on the 401 unauthenticated envelope", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(401, unauthenticatedFixture),
		);
		const client = createAuthClient(fetchImpl);
		await expect(client.getSession()).resolves.toBeNull();
	});

	it("propagates non-401 failures as ApiError", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(429, {
				error: { code: "rate_limited", message: "slow down" },
			}),
		);
		const client = createAuthClient(fetchImpl);
		await expect(client.getSession()).rejects.toMatchObject({
			status: 429,
			code: "rate_limited",
		});
	});
});

describe("authClient.logout", () => {
	it("POSTs /auth/v1/logout and accepts 204", async () => {
		const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
		const client = createAuthClient(fetchImpl);
		await expect(client.logout()).resolves.toBeUndefined();
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/auth/v1/logout");
		expect(init.method).toBe("POST");
	});

	it("propagates 403 forbidden", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(403, {
				error: { code: "forbidden", message: "denied" },
			}),
		);
		const client = createAuthClient(fetchImpl);
		await expect(client.logout()).rejects.toBeInstanceOf(ApiError);
	});
});
