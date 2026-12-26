import { describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest, NETWORK_UNAVAILABLE } from "./http";

const jsonResponse = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});

describe("apiRequest", () => {
	it("returns parsed JSON on 2xx", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(200, { principal: { creatorId: "c" } }),
		);
		const result = await apiRequest<{ principal: { creatorId: string } }>(
			"/auth/v1/session",
			{ fetchImpl },
		);
		expect(result.principal.creatorId).toBe("c");
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/auth/v1/session");
		expect(init.method).toBe("GET");
		expect(init.credentials).toBe("same-origin");
	});

	it("returns undefined for 204", async () => {
		const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
		await expect(
			apiRequest("/auth/v1/logout", { method: "POST", fetchImpl }),
		).resolves.toBeUndefined();
	});

	it.each([
		[401, "unauthenticated"],
		[403, "forbidden"],
		[409, "conflict"],
		[422, "invalid_package"],
		[429, "rate_limited"],
	])("maps %i envelope to ApiError status/code", async (status, code) => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(status, {
				error: { code, message: `failed ${code}` },
			}),
		);
		const promise = apiRequest("/publisher/v1/packages", { fetchImpl });
		await expect(promise).rejects.toBeInstanceOf(ApiError);
		await promise.catch((error: ApiError) => {
			expect(error.status).toBe(status);
			expect(error.code).toBe(code);
			expect(error.message).toBe(`failed ${code}`);
		});
	});

	it("falls back to http_<status> for non-envelope errors", async () => {
		const fetchImpl = vi.fn(async () => new Response("oops", { status: 502 }));
		await expect(
			apiRequest("/publisher/v1/packages", { fetchImpl }),
		).rejects.toMatchObject({
			status: 502,
			code: "http_502",
		});
	});

	it("maps transport failures to network_unavailable", async () => {
		const fetchImpl = vi.fn(async () => {
			throw new TypeError("fetch failed");
		});
		await expect(
			apiRequest("/auth/v1/session", { fetchImpl }),
		).rejects.toMatchObject({
			status: 0,
			code: NETWORK_UNAVAILABLE,
		});
	});

	it("sends JSON bodies with the JSON content type", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(201, { ok: true }));
		await apiRequest("/publisher/v1/packages", {
			method: "POST",
			body: { contentId: "x" },
			fetchImpl,
		});
		const [, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(init.body).toBe(JSON.stringify({ contentId: "x" }));
		expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
			"application/json",
		);
	});

	it("sends raw bodies verbatim with the given content type", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(200, {}));
		const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
		await apiRequest("/publisher/v1/packages/p/archive", {
			method: "PUT",
			rawBody: bytes,
			contentType: "application/zip",
			fetchImpl,
		});
		const [, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(init.body).toBe(bytes);
		expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
			"application/zip",
		);
	});
});
