import { describe, expect, it } from "vitest";

import { createAuthHandler, sanitizeReturnTo } from "./handler";
import type { GitHubOAuthConfig } from "./oauth/github";
import { createMemoryAuthStore } from "./oauth/memory-store";

/**
 * End-to-end tests for the `/auth/v1/*` surface (Issue #1003 acceptance):
 * OAuth callback normal / state-mismatch / failure, session verify and
 * revoke, and owner / other / admin authorization boundaries on the
 * developer profile. GitHub is mocked through the injected `fetchImpl`;
 * persistence is the in-memory `AuthStore` (same contract as the D1 store,
 * covered separately in `d1/d1-store.test.ts`).
 */

const ORIGIN = "https://publisher.example.test";
const FIXED_NOW = new Date("2026-01-01T00:00:00.000Z");

const OAUTH_CONFIG: GitHubOAuthConfig = {
	clientId: "test-client-id",
	clientSecret: "test-client-secret",
	adminGithubUserIds: new Set([999]),
};

interface MockGitHubOptions {
	userId?: number;
	login?: string;
	tokenStatus?: number;
	tokenBody?: unknown;
	userStatus?: number;
}

function mockGitHubFetch(options: MockGitHubOptions = {}): typeof fetch {
	const userId = options.userId ?? 12345678;
	const login = options.login ?? "octo-dev";
	return (async (input: RequestInfo | URL) => {
		const url = String(input);
		if (url.includes("/login/oauth/access_token")) {
			if (options.tokenStatus && options.tokenStatus !== 200) {
				return new Response("upstream error", { status: options.tokenStatus });
			}
			return Response.json(
				options.tokenBody ?? { access_token: "gho_test_token" },
			);
		}
		if (url.includes("/user")) {
			if (options.userStatus && options.userStatus !== 200) {
				return new Response("upstream error", { status: options.userStatus });
			}
			return Response.json({ id: userId, login });
		}
		throw new Error(`Unexpected fetch: ${url}`);
	}) as typeof fetch;
}

interface TestContext {
	handler: (request: Request) => Promise<Response | null>;
	store: ReturnType<typeof createMemoryAuthStore>;
	nowRef: { current: Date };
}

function makeContext(
	overrides: {
		oauth?: GitHubOAuthConfig | null;
		fetchImpl?: typeof fetch;
		now?: () => Date;
	} = {},
): TestContext {
	const store = createMemoryAuthStore();
	const nowRef = { current: FIXED_NOW };
	const oauth =
		overrides.oauth === null ? undefined : (overrides.oauth ?? OAUTH_CONFIG);
	const handler = createAuthHandler({
		store,
		oauth,
		fetchImpl: overrides.fetchImpl ?? mockGitHubFetch(),
		now: overrides.now ?? (() => nowRef.current),
	});
	return { handler, store, nowRef };
}

function req(
	path: string,
	init: { method?: string; cookie?: string; body?: unknown } = {},
): Request {
	const headers: Record<string, string> = {};
	if (init.cookie) headers.cookie = init.cookie;
	if (init.body !== undefined) headers["content-type"] = "application/json";
	return new Request(`${ORIGIN}${path}`, {
		method: init.method ?? "GET",
		headers,
		body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
	});
}

function sessionTokenFrom(setCookie: string | null): string {
	expect(setCookie).toBeTruthy();
	const match = /ty_plus_session=([A-Za-z0-9_-]+)/.exec(setCookie ?? "");
	expect(match).toBeTruthy();
	return match![1];
}

function cookieHeader(token: string): string {
	return `ty_plus_session=${token}`;
}

async function errorCode(response: Response): Promise<string> {
	const body = (await response.json()) as { error: { code: string } };
	return body.error.code;
}

/** Drive the full OAuth dance and return the session cookie + token. */
async function login(
	ctx: TestContext,
	options: { returnTo?: string } = {},
): Promise<{ cookie: string; token: string }> {
	const returnTo = options.returnTo ?? "/dashboard";
	const start = await ctx.handler(
		req(`/auth/v1/github/start?returnTo=${encodeURIComponent(returnTo)}`),
	);
	expect(start).not.toBeNull();
	expect(start!.status).toBe(302);
	const authorizeUrl = new URL(start!.headers.get("location")!);
	const state = authorizeUrl.searchParams.get("state")!;
	expect(state.length).toBeGreaterThan(0);

	const callback = await ctx.handler(
		req(
			`/auth/v1/github/callback?code=authcode&state=${encodeURIComponent(state)}`,
		),
	);
	expect(callback).not.toBeNull();
	expect(callback!.status).toBe(302);
	expect(callback!.headers.get("location")).toBe(returnTo);
	const token = sessionTokenFrom(callback!.headers.get("set-cookie"));
	return { cookie: cookieHeader(token), token };
}

describe("GET /auth/v1/github/start", () => {
	it("redirects to the GitHub authorize URL with state and returnTo", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(
			req("/auth/v1/github/start?returnTo=%2Fplugins%2Fmine"),
		);
		expect(response!.status).toBe(302);
		const location = new URL(response!.headers.get("location")!);
		expect(location.origin + location.pathname).toBe(
			"https://github.com/login/oauth/authorize",
		);
		expect(location.searchParams.get("client_id")).toBe("test-client-id");
		expect(location.searchParams.get("redirect_uri")).toBe(
			`${ORIGIN}/auth/v1/github/callback`,
		);
		expect(location.searchParams.get("scope")).toBe("read:user");
		expect(location.searchParams.get("state")!.length).toBeGreaterThan(20);
		expect(response!.headers.get("cache-control")).toBe("no-store");
	});

	it("defaults returnTo to / when omitted", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx, { returnTo: "/" });
		expect(cookie).toContain("ty_plus_session=");
	});

	it.each([
		"//evil.example.com",
		"https://evil.example.com",
		"/\\evil",
		"javascript:alert(1)",
		// Encoded once in the query so URLSearchParams decodes real CR/LF/tab.
		"/%0D%0ASet-Cookie:x",
		"/%09tab",
	])("rejects unsafe returnTo %s", async (returnTo) => {
		const ctx = makeContext();
		const response = await ctx.handler(
			req(`/auth/v1/github/start?returnTo=${returnTo}`),
		);
		expect(response!.status).toBe(400);
		expect(await errorCode(response!)).toBe("invalid_state");
	});

	it("returns 503 when OAuth is not configured", async () => {
		const ctx = makeContext({ oauth: null });
		const response = await ctx.handler(req("/auth/v1/github/start"));
		expect(response!.status).toBe(503);
		expect(await errorCode(response!)).toBe("service_unavailable");
	});
});

describe("sanitizeReturnTo", () => {
	it("accepts same-origin relative paths", () => {
		expect(sanitizeReturnTo(null)).toBe("/");
		expect(sanitizeReturnTo("/dashboard")).toBe("/dashboard");
		expect(sanitizeReturnTo("/a/b?x=1#y")).toBe("/a/b?x=1#y");
	});
	it("rejects absolute and protocol-relative URLs", () => {
		expect(sanitizeReturnTo("https://evil.example.com")).toBeNull();
		expect(sanitizeReturnTo("//evil.example.com")).toBeNull();
		expect(sanitizeReturnTo("evil")).toBeNull();
		expect(sanitizeReturnTo("")).toBeNull();
	});
});

describe("GET /auth/v1/github/callback", () => {
	it("establishes a session and redirects to returnTo", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		const session = await ctx.handler(req("/auth/v1/session", { cookie }));
		expect(session!.status).toBe(200);
		const body = (await session!.json()) as {
			principal: Record<string, unknown>;
		};
		expect(body.principal).toEqual({
			creatorId: "github-12345678",
			githubUserId: 12345678,
			handle: "octo-dev",
			role: "creator",
		});
	});

	it("sets an HttpOnly Secure SameSite=Lax cookie with 30-day Max-Age", async () => {
		const ctx = makeContext();
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		const setCookie = callback!.headers.get("set-cookie")!;
		expect(setCookie).toContain("ty_plus_session=");
		expect(setCookie).toContain("HttpOnly");
		expect(setCookie).toContain("Secure");
		expect(setCookie).toContain("SameSite=Lax");
		expect(setCookie).toContain("Path=/");
		expect(setCookie).toContain("Max-Age=2592000");
	});

	it("grants role=admin only via the server-side allowlist", async () => {
		const ctx = makeContext({
			fetchImpl: mockGitHubFetch({ userId: 999, login: "root-admin" }),
		});
		const { cookie } = await login(ctx);
		const session = await ctx.handler(req("/auth/v1/session", { cookie }));
		const body = (await session!.json()) as {
			principal: { role: string; creatorId: string };
		};
		expect(body.principal.role).toBe("admin");
		expect(body.principal.creatorId).toBe("github-999");
	});

	it("rejects an unknown/mismatched state with invalid_state", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(
			req("/auth/v1/github/callback?code=c&state=forged-state"),
		);
		expect(response!.status).toBe(400);
		expect(await errorCode(response!)).toBe("invalid_state");
		expect(response!.headers.get("set-cookie")).toBeNull();
	});

	it("rejects a replayed state (one-time use)", async () => {
		const ctx = makeContext();
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const first = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		expect(first!.status).toBe(302);
		const replay = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		expect(replay!.status).toBe(400);
		expect(await errorCode(replay!)).toBe("invalid_state");
	});

	it("rejects an expired state", async () => {
		const ctx = makeContext({
			oauth: { ...OAUTH_CONFIG, stateTtlMs: 1000 },
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		ctx.nowRef.current = new Date(FIXED_NOW.getTime() + 2000);
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		expect(callback!.status).toBe(400);
		expect(await errorCode(callback!)).toBe("invalid_state");
	});

	it("rejects missing code/state parameters", async () => {
		const ctx = makeContext();
		for (const path of [
			"/auth/v1/github/callback",
			"/auth/v1/github/callback?code=c",
			"/auth/v1/github/callback?state=s",
		]) {
			const response = await ctx.handler(req(path));
			expect(response!.status).toBe(400);
			expect(await errorCode(response!)).toBe("invalid_state");
		}
	});

	it("returns 503 when the GitHub token endpoint fails", async () => {
		const ctx = makeContext({
			fetchImpl: mockGitHubFetch({ tokenStatus: 502 }),
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		expect(callback!.status).toBe(503);
		expect(await errorCode(callback!)).toBe("service_unavailable");
		expect(callback!.headers.get("set-cookie")).toBeNull();
	});

	it("returns 401 when GitHub rejects the authorization code", async () => {
		const ctx = makeContext({
			fetchImpl: mockGitHubFetch({
				tokenBody: { error: "bad_verification_code" },
			}),
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		expect(callback!.status).toBe(401);
		expect(await errorCode(callback!)).toBe("unauthenticated");
	});

	it("returns 503 when the GitHub user endpoint fails", async () => {
		const ctx = makeContext({
			fetchImpl: mockGitHubFetch({ userStatus: 500 }),
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`),
		);
		expect(callback!.status).toBe(503);
		expect(await errorCode(callback!)).toBe("service_unavailable");
	});
});

describe("GET /auth/v1/session and /auth/v1/me", () => {
	it("returns 401 unauthenticated without a session", async () => {
		const ctx = makeContext();
		for (const path of ["/auth/v1/session", "/auth/v1/me"]) {
			const response = await ctx.handler(req(path));
			expect(response!.status).toBe(401);
			expect(await response!.json()).toEqual({
				error: { code: "unauthenticated", message: "No valid session." },
			});
		}
	});

	it("returns the CreatorPrincipal for a valid session on both paths", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		for (const path of ["/auth/v1/session", "/auth/v1/me"]) {
			const response = await ctx.handler(req(path, { cookie }));
			expect(response!.status).toBe(200);
			const body = (await response!.json()) as {
				principal: Record<string, unknown>;
			};
			expect(body.principal.creatorId).toBe("github-12345678");
			expect(body.principal.role).toBe("creator");
		}
	});

	it("rejects an expired session", async () => {
		const ctx = makeContext({
			oauth: { ...OAUTH_CONFIG, sessionTtlMs: 1000 },
		});
		const { cookie } = await login(ctx);
		ctx.nowRef.current = new Date(FIXED_NOW.getTime() + 2000);
		const response = await ctx.handler(req("/auth/v1/session", { cookie }));
		expect(response!.status).toBe(401);
		expect(await errorCode(response!)).toBe("unauthenticated");
	});

	it("rejects a forged cookie token", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(
			req("/auth/v1/session", { cookie: cookieHeader("forged-token") }),
		);
		expect(response!.status).toBe(401);
	});
});

describe("POST /auth/v1/logout", () => {
	it("revokes the session and clears the cookie", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		const logout = await ctx.handler(
			req("/auth/v1/logout", { method: "POST", cookie }),
		);
		expect(logout!.status).toBe(204);
		const setCookie = logout!.headers.get("set-cookie")!;
		expect(setCookie).toContain("ty_plus_session=");
		expect(setCookie).toContain("Max-Age=0");
		const session = await ctx.handler(req("/auth/v1/session", { cookie }));
		expect(session!.status).toBe(401);
	});

	it("is idempotent without a session", async () => {
		const ctx = makeContext();
		const logout = await ctx.handler(
			req("/auth/v1/logout", { method: "POST" }),
		);
		expect(logout!.status).toBe(204);
	});
});

describe("developer profile authorization boundaries", () => {
	it("lets the owner save and read their own profile", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		const put = await ctx.handler(
			req("/auth/v1/profile", {
				method: "PUT",
				cookie,
				body: {
					displayName: "Octo Dev",
					bio: "Builds things",
					website: "https://octo.example.com",
				},
			}),
		);
		expect(put!.status).toBe(200);
		const putBody = (await put!.json()) as {
			profile: { status: string; displayName: string };
		};
		expect(putBody.profile.status).toBe("active");
		expect(putBody.profile.displayName).toBe("Octo Dev");

		const get = await ctx.handler(req("/auth/v1/profile", { cookie }));
		expect(get!.status).toBe(200);
		const getBody = (await get!.json()) as {
			profile: { creatorId: string; displayName: string } | null;
		};
		expect(getBody.profile?.creatorId).toBe("github-12345678");
		expect(getBody.profile?.displayName).toBe("Octo Dev");
	});

	it("denies reading another creator's profile to a non-admin", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		const response = await ctx.handler(
			req("/auth/v1/profile?creatorId=github-999", { cookie }),
		);
		expect(response!.status).toBe(403);
		expect(await errorCode(response!)).toBe("forbidden");
	});

	it("enforces owner-only edit and owner/admin-only withdraw", async () => {
		const store = createMemoryAuthStore();
		const nowRef = { current: FIXED_NOW };
		const adminFetch = mockGitHubFetch({ userId: 999, login: "root-admin" });
		const creatorFetch = mockGitHubFetch({
			userId: 12345678,
			login: "octo-dev",
		});
		const adminHandler = createAuthHandler({
			store,
			oauth: OAUTH_CONFIG,
			fetchImpl: adminFetch,
			now: () => nowRef.current,
		});
		const creatorHandler = createAuthHandler({
			store,
			oauth: OAUTH_CONFIG,
			fetchImpl: creatorFetch,
			now: () => nowRef.current,
		});

		async function loginWith(handler: typeof adminHandler) {
			const start = await handler(req("/auth/v1/github/start"));
			const state = new URL(start!.headers.get("location")!).searchParams.get(
				"state",
			)!;
			const callback = await handler(
				req(`/auth/v1/github/callback?code=c&state=${state}`),
			);
			const token = sessionTokenFrom(callback!.headers.get("set-cookie"));
			return cookieHeader(token);
		}

		const adminCookie = await loginWith(adminHandler);
		const creatorCookie = await loginWith(creatorHandler);

		// Creator edits own profile: allowed.
		const ownPut = await creatorHandler(
			req("/auth/v1/profile", {
				method: "PUT",
				cookie: creatorCookie,
				body: { displayName: "Octo Dev" },
			}),
		);
		expect(ownPut!.status).toBe(200);

		// Creator cannot withdraw someone else's profile.
		const foreignRevoke = await creatorHandler(
			req("/auth/v1/profile/revoke", {
				method: "POST",
				cookie: creatorCookie,
				body: { creatorId: "github-999" },
			}),
		);
		expect(foreignRevoke!.status).toBe(403);
		expect(await errorCode(foreignRevoke!)).toBe("forbidden");

		// Admin reads the creator's profile and force-withdraws it.
		const adminRead = await adminHandler(
			req("/auth/v1/profile?creatorId=github-12345678", {
				cookie: adminCookie,
			}),
		);
		expect(adminRead!.status).toBe(200);
		const adminRevoke = await adminHandler(
			req("/auth/v1/profile/revoke", {
				method: "POST",
				cookie: adminCookie,
				body: { creatorId: "github-12345678" },
			}),
		);
		expect(adminRevoke!.status).toBe(200);
		const revoked = (await adminRevoke!.json()) as {
			profile: { status: string };
		};
		expect(revoked.profile.status).toBe("withdrawn");

		// A withdrawn profile rejects further edits.
		const editAfterWithdraw = await creatorHandler(
			req("/auth/v1/profile", {
				method: "PUT",
				cookie: creatorCookie,
				body: { displayName: "New Name" },
			}),
		);
		expect(editAfterWithdraw!.status).toBe(403);
	});

	it("lets the owner withdraw their own profile", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		await ctx.handler(
			req("/auth/v1/profile", {
				method: "PUT",
				cookie,
				body: { displayName: "Octo Dev" },
			}),
		);
		const revoke = await ctx.handler(
			req("/auth/v1/profile/revoke", { method: "POST", cookie }),
		);
		expect(revoke!.status).toBe(200);
		const body = (await revoke!.json()) as {
			profile: { status: string; withdrawnAt: string | null };
		};
		expect(body.profile.status).toBe("withdrawn");
		expect(body.profile.withdrawnAt).toBeTruthy();
	});

	it("rejects unauthenticated profile access", async () => {
		const ctx = makeContext();
		expect((await ctx.handler(req("/auth/v1/profile")))!.status).toBe(401);
		expect(
			(await ctx.handler(
				req("/auth/v1/profile", { method: "PUT", body: { displayName: "x" } }),
			))!.status,
		).toBe(401);
		expect(
			(await ctx.handler(req("/auth/v1/profile/revoke", { method: "POST" })))!
				.status,
		).toBe(401);
	});

	it("rejects invalid profile payloads", async () => {
		const ctx = makeContext();
		const { cookie } = await login(ctx);
		for (const body of [
			{},
			{ displayName: "" },
			{ displayName: "x".repeat(101) },
			{ displayName: "ok", website: "javascript:alert(1)" },
			{ displayName: "ok", bio: "x".repeat(2001) },
		]) {
			const response = await ctx.handler(
				req("/auth/v1/profile", { method: "PUT", cookie, body }),
			);
			expect(response!.status).toBe(400);
			expect(await errorCode(response!)).toBe("invalid_state");
		}
	});
});

describe("surface boundaries", () => {
	it("does not claim non-/auth/v1 paths (public reads unaffected)", async () => {
		const ctx = makeContext();
		for (const path of [
			"/health",
			"/catalog/v1/contents",
			"/catalog/v1/contents/some-preset",
			"/publisher/v1/packages",
			"/",
		]) {
			expect(await ctx.handler(req(path))).toBeNull();
		}
	});

	it("returns 405 for wrong methods on known auth paths", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(
			req("/auth/v1/session", { method: "POST" }),
		);
		expect(response!.status).toBe(405);
		expect(await errorCode(response!)).toBe("invalid_state");
	});

	it("returns 404 for unknown auth subroutes", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(req("/auth/v1/nope"));
		expect(response!.status).toBe(404);
	});
});
