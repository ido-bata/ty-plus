import { beforeAll, describe, expect, it } from "vitest";

import { createAuthHandler, sanitizeReturnTo } from "./handler";
import { sha256Hex } from "./oauth/crypto";
import type { GitHubOAuthConfig } from "./oauth/github";
import type { GoogleOAuthConfig } from "./oauth/google";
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

const GOOGLE_TOKEN_URL = "https://google.test/token";
const GOOGLE_JWKS_URL = "https://google.test/jwks";

const GOOGLE_CONFIG: GoogleOAuthConfig = {
	clientId: "google-client-id",
	clientSecret: "google-client-secret",
	tokenUrl: GOOGLE_TOKEN_URL,
	jwksUrl: GOOGLE_JWKS_URL,
	adminGoogleSubjects: new Set(["555000111222"]),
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

/* --- Google OIDC test doubles ---------------------------------------- */

function base64UrlEncode(bytes: Uint8Array | string): string {
	const data =
		typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
	let binary = "";
	for (const byte of data) binary += String.fromCharCode(byte);
	return btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
}

interface GoogleKeyPair {
	privateKey: CryptoKey;
	jwk: Record<string, unknown>;
}

let googleKeys: GoogleKeyPair | null = null;

beforeAll(async () => {
	const pair = await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"],
	);
	const jwk = (await crypto.subtle.exportKey(
		"jwk",
		pair.publicKey,
	)) as JsonWebKey;
	googleKeys = {
		privateKey: pair.privateKey,
		jwk: {
			kty: jwk.kty,
			kid: "test-google-key",
			alg: "RS256",
			use: "sig",
			n: jwk.n,
			e: jwk.e,
		},
	};
});

async function signGoogleIdToken(
	claims: Record<string, unknown>,
): Promise<string> {
	if (!googleKeys) throw new Error("google keys not initialized");
	const header = { alg: "RS256", kid: "test-google-key", typ: "JWT" };
	const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
		JSON.stringify(claims),
	)}`;
	const signature = await crypto.subtle.sign(
		{ name: "RSASSA-PKCS1-v1_5" },
		googleKeys.privateKey,
		new TextEncoder().encode(signingInput),
	);
	return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

interface MockGoogleOptions {
	sub?: string;
	name?: string;
	aud?: string | readonly string[];
	azp?: string;
	iss?: string;
	exp?: number;
	nonce?: string | null; // null = omit the claim
	tokenStatus?: number;
	tokenBody?: unknown;
	jwksStatus?: number;
}

async function mockGoogleFetch(
	options: MockGoogleOptions = {},
): Promise<typeof fetch> {
	const sub = options.sub ?? "117483920184736291837";
	const name = options.name ?? "Taro Yamada";
	const nonce =
		options.nonce === null
			? undefined
			: (options.nonce ?? (await pendingNonce()));
	const idToken = await signGoogleIdToken({
		iss: options.iss ?? "https://accounts.google.com",
		aud: options.aud ?? GOOGLE_CONFIG.clientId,
		...(options.azp !== undefined ? { azp: options.azp } : {}),
		exp: options.exp ?? Math.floor(FIXED_NOW.getTime() / 1000) + 3600,
		...(nonce !== undefined ? { nonce } : {}),
		sub,
		name,
	});
	return (async (input: RequestInfo | URL) => {
		const url = String(input);
		if (url === GOOGLE_TOKEN_URL) {
			if (options.tokenStatus && options.tokenStatus !== 200) {
				return new Response("upstream error", { status: options.tokenStatus });
			}
			return Response.json(
				options.tokenBody ?? { id_token: idToken, access_token: "ya29.test" },
			);
		}
		if (url === GOOGLE_JWKS_URL) {
			if (options.jwksStatus && options.jwksStatus !== 200) {
				return new Response("upstream error", { status: options.jwksStatus });
			}
			return Response.json({ keys: [googleKeys!.jwk] });
		}
		throw new Error(`Unexpected fetch: ${url}`);
	}) as typeof fetch;
}

/**
 * The `nonce` claim must match the nonce the authorize URL carried. The
 * mock can't know it ahead of time, so `pendingNonce` is filled in by
 * `googleLogin` right before the callback request is built.
 */
let capturedNonce: string | null = null;
function pendingNonce(): string {
	if (capturedNonce === null) {
		throw new Error("google nonce not captured — call googleLogin first");
	}
	return capturedNonce;
}

interface GoogleFlowResult {
	callback: Response;
	state: string;
}

/**
 * Drive `/auth/v1/google/start` then `/auth/v1/google/callback` against
 * the Google test double. `mock.nonce` defaults to the nonce echoed by
 * the authorize URL; pass an explicit value (or `null` to omit the claim)
 * to exercise claim-validation failures.
 */
async function driveGoogleFlow(
	ctx: TestContext,
	options: {
		returnTo?: string;
		mock?: MockGoogleOptions;
	} = {},
): Promise<GoogleFlowResult> {
	const returnTo = options.returnTo ?? "/dashboard";
	const start = await ctx.handler(
		req(`/auth/v1/google/start?returnTo=${encodeURIComponent(returnTo)}`),
	);
	expect(start).not.toBeNull();
	expect(start!.status).toBe(302);
	const authorizeUrl = new URL(start!.headers.get("location")!);
	const state = authorizeUrl.searchParams.get("state")!;
	const nonce = authorizeUrl.searchParams.get("nonce")!;
	expect(nonce.length).toBeGreaterThan(0);
	capturedNonce = nonce;

	const fetchImpl = await mockGoogleFetch(options.mock);
	// The callback must run on the same store the /start request wrote its
	// state into; only the fetch mock is swapped for the Google double.
	const handler = createAuthHandler({
		store: ctx.store,
		oauth: OAUTH_CONFIG,
		google: GOOGLE_CONFIG,
		fetchImpl: async (input, init) => {
			const url = String(input);
			if (url === GOOGLE_TOKEN_URL || url === GOOGLE_JWKS_URL) {
				return fetchImpl(input, init);
			}
			return mockGitHubFetch()(input, init);
		},
		now: () => ctx.nowRef.current,
	});

	const callback = await handler(
		req(
			`/auth/v1/google/callback?code=authcode&state=${encodeURIComponent(state)}`,
			{ cookie: oauthCookieFrom(start!) },
		),
	);
	expect(callback).not.toBeNull();
	return { callback: callback!, state };
}

/** Successful Google login; returns the session cookie + token. */
async function googleLogin(
	ctx: TestContext,
	options: { returnTo?: string; mock?: MockGoogleOptions } = {},
): Promise<{ cookie: string; token: string }> {
	const returnTo = options.returnTo ?? "/dashboard";
	const { callback } = await driveGoogleFlow(ctx, options);
	expect(callback.status).toBe(302);
	expect(callback.headers.get("location")).toBe(returnTo);
	const token = sessionTokenFrom(callback.headers.get("set-cookie"));
	return { cookie: cookieHeader(token), token };
}

interface TestContext {
	handler: (request: Request) => Promise<Response | null>;
	store: ReturnType<typeof createMemoryAuthStore>;
	nowRef: { current: Date };
}

function makeContext(
	overrides: {
		oauth?: GitHubOAuthConfig | null;
		google?: GoogleOAuthConfig | null;
		fetchImpl?: typeof fetch;
		now?: () => Date;
	} = {},
): TestContext {
	const store = createMemoryAuthStore();
	const nowRef = { current: FIXED_NOW };
	const oauth =
		overrides.oauth === null ? undefined : (overrides.oauth ?? OAUTH_CONFIG);
	const google =
		overrides.google === null ? undefined : (overrides.google ?? GOOGLE_CONFIG);
	const handler = createAuthHandler({
		store,
		oauth,
		google,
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

function oauthCookieFrom(start: Response): string {
	return start.headers.getSetCookie()[0]!.split(";", 1)[0]!;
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
			{ cookie: oauthCookieFrom(start!) },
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
		expect(response!.headers.getSetCookie()).toEqual([
			expect.stringMatching(
				/^__Host-ty_plus_oauth_github=[A-Za-z0-9_-]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/,
			),
		]);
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
			provider: "github",
			subject: "12345678",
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
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		const setCookie = callback!.headers.get("set-cookie")!;
		expect(setCookie).toContain("ty_plus_session=");
		expect(setCookie).toContain("HttpOnly");
		expect(setCookie).toContain("Secure");
		expect(setCookie).toContain("SameSite=Lax");
		expect(setCookie).toContain("Path=/");
		expect(setCookie).toContain("Max-Age=2592000");
		expect(callback!.headers.getSetCookie()).toEqual([
			expect.stringContaining("ty_plus_session="),
			"__Host-ty_plus_oauth_github=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
		]);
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

	it("redirects an unknown/mismatched state to /dashboard?auth_error=invalid_state", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(
			req("/auth/v1/github/callback?code=c&state=forged-state"),
		);
		expect(response!.status).toBe(302);
		expect(response!.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
		expect(response!.headers.get("set-cookie")).toBeNull();
	});

	it.each(["github", "google"] as const)(
		"requires the browser that started %s to complete or cancel its login",
		async (provider) => {
			const ctx = makeContext();
			const start = await ctx.handler(req(`/auth/v1/${provider}/start`));
			const other = await ctx.handler(req(`/auth/v1/${provider}/start`));
			const state = new URL(start!.headers.get("location")!).searchParams.get(
				"state",
			);
			const path = `/auth/v1/${provider}/callback?state=${state}`;
			for (const cookie of [undefined, oauthCookieFrom(other!)]) {
				for (const outcome of ["code=test", "error=access_denied"]) {
					const response = await ctx.handler(
						req(`${path}&${outcome}`, { cookie }),
					);
					expect(response!.headers.get("location")).toBe(
						"/dashboard?auth_error=invalid_state",
					);
					expect(response!.headers.getSetCookie()).toEqual([]);
				}
			}
			const request = req(`${path}&error=access_denied`, {
				cookie: oauthCookieFrom(start!),
			});
			const cancelled = await ctx.handler(request);
			expect(cancelled!.headers.get("location")).toBe("/?auth_error=cancelled");
			expect(cancelled!.headers.getSetCookie()).toEqual([
				`__Host-ty_plus_oauth_${provider}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
			]);
			const replay = await ctx.handler(request);
			expect(replay!.headers.get("location")).toBe(
				"/dashboard?auth_error=invalid_state",
			);
		},
	);

	it("leaves the latest login cookie usable when an older tab returns", async () => {
		const ctx = makeContext();
		const older = await ctx.handler(req("/auth/v1/github/start"));
		const latest = await ctx.handler(req("/auth/v1/github/start"));
		const cookie = oauthCookieFrom(latest!);
		const callback = (start: Response) => {
			const state = new URL(start.headers.get("location")!).searchParams.get(
				"state",
			);
			return ctx.handler(
				req(`/auth/v1/github/callback?code=c&state=${state}`, { cookie }),
			);
		};
		const stale = await callback(older!);
		expect(stale!.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
		expect(stale!.headers.getSetCookie()).toEqual([]);
		const success = await callback(latest!);
		expect(success!.headers.get("location")).toBe("/");
		expect(success!.headers.getSetCookie()[0]).toContain("ty_plus_session=");
	});

	it("asks an in-flight login from before browser binding to start again", async () => {
		const ctx = makeContext();
		const state = "previous-version-flow";
		await ctx.store.createOAuthState({
			stateHash: await sha256Hex(state),
			provider: "github",
			returnTo: "/",
			expiresAt: new Date(FIXED_NOW.getTime() + 60_000).toISOString(),
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const response = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(response!.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
		expect(response!.headers.getSetCookie()).toEqual([]);
	});

	it("redirects a replayed state back with auth_error=invalid_state", async () => {
		const ctx = makeContext();
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const first = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(first!.status).toBe(302);
		expect(first!.headers.get("location")).toBe("/");
		const replay = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(replay!.status).toBe(302);
		expect(replay!.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
	});

	it("redirects an expired state back with auth_error=invalid_state", async () => {
		const ctx = makeContext({
			oauth: { ...OAUTH_CONFIG, stateTtlMs: 1000 },
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		ctx.nowRef.current = new Date(FIXED_NOW.getTime() + 2000);
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(callback!.status).toBe(302);
		expect(callback!.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
	});

	it("redirects missing code/state parameters back with auth_error=invalid_state", async () => {
		const ctx = makeContext();
		for (const path of [
			"/auth/v1/github/callback",
			"/auth/v1/github/callback?code=c",
			"/auth/v1/github/callback?state=s",
		]) {
			const response = await ctx.handler(req(path));
			expect(response!.status).toBe(302);
			expect(response!.headers.get("location")).toBe(
				"/dashboard?auth_error=invalid_state",
			);
		}
	});

	it("redirects upstream token failures back with auth_error=service_unavailable", async () => {
		const ctx = makeContext({
			fetchImpl: mockGitHubFetch({ tokenStatus: 502 }),
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(callback!.status).toBe(302);
		// returnTo defaulted to "/" at start, so the error lands there.
		expect(callback!.headers.get("location")).toBe(
			"/?auth_error=service_unavailable",
		);
		expect(callback!.headers.getSetCookie()).toEqual([
			"__Host-ty_plus_oauth_github=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
		]);
	});

	it("redirects rejected authorization codes back with auth_error=unauthenticated", async () => {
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
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(callback!.status).toBe(302);
		expect(callback!.headers.get("location")).toBe(
			"/?auth_error=unauthenticated",
		);
	});

	it("redirects user-endpoint failures back with auth_error=service_unavailable", async () => {
		const ctx = makeContext({
			fetchImpl: mockGitHubFetch({ userStatus: 500 }),
		});
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(`/auth/v1/github/callback?code=c&state=${state}`, {
				cookie: oauthCookieFrom(start!),
			}),
		);
		expect(callback!.status).toBe(302);
		expect(callback!.headers.get("location")).toBe(
			"/?auth_error=service_unavailable",
		);
	});

	it("redirects a provider-cancelled consent back with auth_error=cancelled", async () => {
		const ctx = makeContext();
		const start = await ctx.handler(
			req("/auth/v1/github/start?returnTo=%2Fdashboard"),
		);
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(
				`/auth/v1/github/callback?error=access_denied&state=${encodeURIComponent(state)}`,
				{ cookie: oauthCookieFrom(start!) },
			),
		);
		expect(callback!.status).toBe(302);
		expect(callback!.headers.get("location")).toBe(
			"/dashboard?auth_error=cancelled",
		);
		expect(callback!.headers.getSetCookie()).toEqual([
			"__Host-ty_plus_oauth_github=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
		]);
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
				req(`/auth/v1/github/callback?code=c&state=${state}`, {
					cookie: oauthCookieFrom(start!),
				}),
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

describe("Google OIDC login (Issue #1060)", () => {
	it("redirects /auth/v1/google/start to the Google authorize URL with PKCE, state and nonce", async () => {
		const ctx = makeContext();
		const response = await ctx.handler(req("/auth/v1/google/start"));
		expect(response!.status).toBe(302);
		const location = new URL(response!.headers.get("location")!);
		expect(location.origin + location.pathname).toBe(
			"https://accounts.google.com/o/oauth2/v2/auth",
		);
		expect(location.searchParams.get("client_id")).toBe(GOOGLE_CONFIG.clientId);
		expect(location.searchParams.get("redirect_uri")).toBe(
			`${ORIGIN}/auth/v1/google/callback`,
		);
		expect(location.searchParams.get("response_type")).toBe("code");
		expect(location.searchParams.get("scope")).toBe("openid profile");
		expect(location.searchParams.get("code_challenge_method")).toBe("S256");
		expect(location.searchParams.get("code_challenge")!.length).toBeGreaterThan(
			20,
		);
		expect(location.searchParams.get("nonce")!.length).toBeGreaterThan(20);
		expect(location.searchParams.get("state")!.length).toBeGreaterThan(20);
	});

	it("establishes a google-provider session and principal", async () => {
		const ctx = makeContext();
		const { cookie } = await googleLogin(ctx);
		const session = await ctx.handler(req("/auth/v1/session", { cookie }));
		expect(session!.status).toBe(200);
		const body = (await session!.json()) as {
			principal: Record<string, unknown>;
		};
		expect(body.principal).toEqual({
			creatorId: "google-117483920184736291837",
			provider: "google",
			subject: "117483920184736291837",
			handle: "Taro Yamada",
			role: "creator",
		});
		expect(body.principal.githubUserId).toBeUndefined();
	});

	it("grants role=admin only via the Google subject allowlist", async () => {
		const ctx = makeContext();
		const { cookie } = await googleLogin(ctx, {
			mock: { sub: "555000111222", name: "Admin User" },
		});
		const session = await ctx.handler(req("/auth/v1/session", { cookie }));
		const body = (await session!.json()) as {
			principal: { role: string; provider: string };
		};
		expect(body.principal.role).toBe("admin");
		expect(body.principal.provider).toBe("google");
	});

	it("rejects a nonce mismatch with auth_error=unauthenticated", async () => {
		const ctx = makeContext();
		const { callback } = await driveGoogleFlow(ctx, {
			mock: { nonce: "attacker-nonce" },
		});
		expect(callback.status).toBe(302);
		expect(callback.headers.get("location")).toBe(
			"/dashboard?auth_error=unauthenticated",
		);
		expect(callback.headers.getSetCookie()).toEqual([
			"__Host-ty_plus_oauth_google=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
		]);
	});

	it("rejects a wrong audience with auth_error=unauthenticated", async () => {
		const ctx = makeContext();
		const { callback } = await driveGoogleFlow(ctx, {
			mock: { aud: "someone-elses-client" },
		});
		expect(callback.status).toBe(302);
		expect(callback.headers.get("location")).toBe(
			"/dashboard?auth_error=unauthenticated",
		);
	});

	it.each([
		{
			aud: [GOOGLE_CONFIG.clientId, "another-client"],
			azp: GOOGLE_CONFIG.clientId,
		},
		{ aud: [GOOGLE_CONFIG.clientId], azp: "another-client" },
		{ aud: GOOGLE_CONFIG.clientId, azp: "another-client" },
	])(
		"rejects an audience or authorized party outside the configured client (%#)",
		async (mock) => {
			const { callback } = await driveGoogleFlow(makeContext(), { mock });
			expect(callback.headers.get("location")).toBe(
				"/dashboard?auth_error=unauthenticated",
			);
			expect(callback.headers.getSetCookie()).toEqual([
				expect.stringContaining("Max-Age=0"),
			]);
		},
	);

	it("accepts a singleton audience with the configured authorized party", async () => {
		await googleLogin(makeContext(), {
			mock: { aud: [GOOGLE_CONFIG.clientId], azp: GOOGLE_CONFIG.clientId },
		});
	});

	it("rejects an expired id_token with auth_error=unauthenticated", async () => {
		const ctx = makeContext();
		const { callback } = await driveGoogleFlow(ctx, {
			mock: {
				exp: Math.floor(FIXED_NOW.getTime() / 1000) - 10,
			},
		});
		expect(callback.status).toBe(302);
		expect(callback.headers.get("location")).toBe(
			"/dashboard?auth_error=unauthenticated",
		);
	});

	it("rejects an id_token with no nonce claim", async () => {
		const ctx = makeContext();
		const { callback } = await driveGoogleFlow(ctx, {
			mock: { nonce: null },
		});
		expect(callback.status).toBe(302);
		expect(callback.headers.get("location")).toBe(
			"/dashboard?auth_error=unauthenticated",
		);
	});

	it("rejects a token signed by an unknown key", async () => {
		const ctx = makeContext();
		// Start first so the id_token can carry the real nonce, then sign
		// with a second keypair whose public key is NOT in the JWKS set.
		const start = await ctx.handler(req("/auth/v1/google/start"));
		const authorizeUrl = new URL(start!.headers.get("location")!);
		const state = authorizeUrl.searchParams.get("state")!;
		const nonce = authorizeUrl.searchParams.get("nonce")!;
		const rogue = await crypto.subtle.generateKey(
			{
				name: "RSASSA-PKCS1-v1_5",
				modulusLength: 2048,
				publicExponent: new Uint8Array([1, 0, 1]),
				hash: "SHA-256",
			},
			true,
			["sign", "verify"],
		);
		const claims = {
			iss: "https://accounts.google.com",
			aud: GOOGLE_CONFIG.clientId,
			exp: Math.floor(FIXED_NOW.getTime() / 1000) + 3600,
			nonce,
			sub: "999",
			name: "Rogue",
		};
		// Sign with the rogue key but advertise the real kid.
		const header = { alg: "RS256", kid: "test-google-key", typ: "JWT" };
		const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
			JSON.stringify(claims),
		)}`;
		const signature = await crypto.subtle.sign(
			{ name: "RSASSA-PKCS1-v1_5" },
			rogue.privateKey,
			new TextEncoder().encode(signingInput),
		);
		const rogueToken = `${signingInput}.${base64UrlEncode(
			new Uint8Array(signature),
		)}`;
		const handler = createAuthHandler({
			store: ctx.store,
			oauth: OAUTH_CONFIG,
			google: GOOGLE_CONFIG,
			fetchImpl: (async (input: RequestInfo | URL) => {
				const url = String(input);
				if (url === GOOGLE_TOKEN_URL) {
					return Response.json({ id_token: rogueToken });
				}
				if (url === GOOGLE_JWKS_URL) {
					return Response.json({ keys: [googleKeys!.jwk] });
				}
				throw new Error(`Unexpected fetch: ${url}`);
			}) as typeof fetch,
			now: () => ctx.nowRef.current,
		});
		const callback = await handler(
			req(
				`/auth/v1/google/callback?code=c&state=${encodeURIComponent(state)}`,
				{ cookie: oauthCookieFrom(start!) },
			),
		);
		expect(callback!.status).toBe(302);
		// returnTo defaulted to "/" at start.
		expect(callback!.headers.get("location")).toBe(
			"/?auth_error=unauthenticated",
		);
	});

	it("rejects a GitHub-bound state on the Google callback", async () => {
		const ctx = makeContext();
		// Start on GitHub, then feed the state to the Google callback.
		const start = await ctx.handler(req("/auth/v1/github/start"));
		const googleStart = await ctx.handler(req("/auth/v1/google/start"));
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const response = await ctx.handler(
			req(
				`/auth/v1/google/callback?code=c&state=${encodeURIComponent(state)}`,
				{
					cookie: `${oauthCookieFrom(start!)}; ${oauthCookieFrom(googleStart!)}`,
				},
			),
		);
		expect(response!.status).toBe(302);
		expect(response!.headers.get("location")).toBe(
			"/dashboard?auth_error=invalid_state",
		);
	});

	it("redirects a provider-cancelled consent back with auth_error=cancelled", async () => {
		const ctx = makeContext();
		const start = await ctx.handler(
			req("/auth/v1/google/start?returnTo=%2Fdashboard"),
		);
		const state = new URL(start!.headers.get("location")!).searchParams.get(
			"state",
		)!;
		const callback = await ctx.handler(
			req(
				`/auth/v1/google/callback?error=access_denied&state=${encodeURIComponent(state)}`,
				{ cookie: oauthCookieFrom(start!) },
			),
		);
		expect(callback!.status).toBe(302);
		expect(callback!.headers.get("location")).toBe(
			"/dashboard?auth_error=cancelled",
		);
	});

	it("returns 503 when Google OAuth is not configured", async () => {
		const ctx = makeContext({ google: null });
		const response = await ctx.handler(req("/auth/v1/google/start"));
		expect(response!.status).toBe(503);
		expect(await errorCode(response!)).toBe("service_unavailable");
	});

	it("maps upstream token endpoint failures to auth_error=service_unavailable", async () => {
		const ctx = makeContext();
		const { callback } = await driveGoogleFlow(ctx, {
			mock: { tokenStatus: 502 },
		});
		expect(callback.status).toBe(302);
		expect(callback.headers.get("location")).toBe(
			"/dashboard?auth_error=service_unavailable",
		);
	});
});
