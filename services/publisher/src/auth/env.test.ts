import { describe, expect, it } from "vitest";

import {
	type AuthServiceEnv,
	createAuthHandlerFromEnv,
	oauthConfigFromEnv,
	parseAdminGithubUserIds,
} from "./env";
import { createMemoryAuthStore } from "./oauth/memory-store";

const ORIGIN = "https://publisher.example.test";

describe("parseAdminGithubUserIds", () => {
	it("parses a comma-separated allowlist", () => {
		expect(parseAdminGithubUserIds("1, 42 ,007")).toEqual(new Set([1, 42, 7]));
	});
	it("returns undefined for empty or invalid input", () => {
		expect(parseAdminGithubUserIds(undefined)).toBeUndefined();
		expect(parseAdminGithubUserIds("")).toBeUndefined();
		expect(parseAdminGithubUserIds("abc,, -1")).toBeUndefined();
	});
});

describe("oauthConfigFromEnv", () => {
	it("requires both client id and secret", () => {
		expect(
			oauthConfigFromEnv({ GITHUB_OAUTH_CLIENT_ID: "id" } as AuthServiceEnv),
		).toBeUndefined();
		expect(
			oauthConfigFromEnv({
				GITHUB_OAUTH_CLIENT_ID: "id",
				GITHUB_OAUTH_CLIENT_SECRET: "secret",
			} as AuthServiceEnv),
		).toEqual({ clientId: "id", clientSecret: "secret" });
	});
});

describe("createAuthHandlerFromEnv", () => {
	it("fails soft with 503 when no store/DB is configured", async () => {
		const handler = createAuthHandlerFromEnv({});
		const response = await handler(new Request(`${ORIGIN}/auth/v1/session`));
		expect(response!.status).toBe(503);
		const body = (await response!.json()) as { error: { code: string } };
		expect(body.error.code).toBe("service_unavailable");
	});

	it("still delegates non-auth paths when unconfigured", async () => {
		const handler = createAuthHandlerFromEnv({});
		expect(
			await handler(new Request(`${ORIGIN}/catalog/v1/contents`)),
		).toBeNull();
	});

	it("serves auth routes from an injected store", async () => {
		const handler = createAuthHandlerFromEnv({} as AuthServiceEnv, {
			store: createMemoryAuthStore(),
		});
		const response = await handler(new Request(`${ORIGIN}/auth/v1/session`));
		expect(response!.status).toBe(401);
	});

	it("builds a D1-backed store when env.DB is present", async () => {
		// A fake D1 whose session lookup returns null proves wiring: the
		// handler reaches the store and answers 401 rather than 503.
		const fakeDb = {
			prepare: () => ({
				bind: () => ({
					first: async () => null,
					run: async () => ({ success: true, results: [] }),
					all: async () => ({ success: true, results: [] }),
				}),
			}),
		};
		const handler = createAuthHandlerFromEnv({
			DB: fakeDb,
		} as unknown as AuthServiceEnv);
		const response = await handler(
			new Request(`${ORIGIN}/auth/v1/session`, {
				headers: { cookie: `ty_plus_session=${"a".repeat(43)}` },
			}),
		);
		expect(response!.status).toBe(401);
	});
});
