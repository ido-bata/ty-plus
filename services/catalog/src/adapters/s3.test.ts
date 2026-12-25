import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	createS3AssetStore,
	type S3AssetStoreConfig,
	S3AssetStoreError,
} from "./s3";

/**
 * The fake below is a minimal in-memory S3 endpoint behind a `fetch`
 * stub: it stores objects keyed by their URL path and honors the
 * `x-amz-meta-*` headers the adapter sends. Every captured request is
 * re-verified against AWS Signature Version 4 with an independent
 * implementation (`node:crypto` HMAC chain + spec-derived canonical
 * request), so a Web Crypto or canonicalization bug fails the test.
 */

const CONFIG: S3AssetStoreConfig = {
	endpoint: "https://s3.example.test",
	region: "us-west-004",
	bucket: "ty-plus-test-archives",
	accessKeyId: "AKIDEXAMPLE",
	secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
	now: () => new Date("2026-01-02T03:04:05.000Z"),
};

interface StoredObject {
	body: Uint8Array<ArrayBuffer>;
	meta: Record<string, string>;
}

interface CapturedRequest {
	method: string;
	url: URL;
	headers: Headers;
	body: Uint8Array<ArrayBuffer> | null;
}

function createFakeS3(options: { failStatus?: number } = {}) {
	const objects = new Map<string, StoredObject>();
	const requests: CapturedRequest[] = [];
	let failStatus = options.failStatus;

	const fetchImpl: typeof fetch = async (input, init) => {
		const url = new URL(
			typeof input === "string"
				? input
				: input instanceof URL
					? input.href
					: input.url,
		);
		const method = (init?.method ?? "GET").toUpperCase();
		const headers = new Headers(init?.headers);
		const rawBody =
			init?.body instanceof Uint8Array
				? init.body
				: init?.body instanceof ReadableStream
					? new Uint8Array(await new Response(init.body).arrayBuffer())
					: null;
		const body = rawBody ? new Uint8Array(rawBody) : null;
		requests.push({ method, url, headers, body });

		if (failStatus !== undefined) {
			const status = failStatus;
			failStatus = undefined;
			return new Response("upstream error", { status });
		}

		const prefix = `/${CONFIG.bucket}/`;
		const key = url.pathname.startsWith(prefix)
			? url.pathname.slice(prefix.length)
			: url.pathname;

		if (method === "PUT") {
			const meta: Record<string, string> = {};
			headers.forEach((value, name) => {
				if (name.startsWith("x-amz-meta-")) {
					meta[name] = value;
				}
			});
			objects.set(key, { body: body ?? new Uint8Array(), meta });
			return new Response(null, { status: 200 });
		}
		if (method === "DELETE") {
			objects.delete(key);
			return new Response(null, { status: 204 });
		}
		const object = objects.get(key);
		if (!object) {
			return new Response("not found", { status: 404 });
		}
		const responseHeaders = new Headers();
		responseHeaders.set("content-length", String(object.body.byteLength));
		for (const [name, value] of Object.entries(object.meta)) {
			responseHeaders.set(name, value);
		}
		if (method === "HEAD") {
			return new Response(null, { status: 200, headers: responseHeaders });
		}
		return new Response(object.body, { status: 200, headers: responseHeaders });
	};

	return { objects, requests, fetchImpl };
}

/**
 * Independent SigV4 verifier: rebuilds the canonical request from what
 * actually went on the wire and recomputes the signature with
 * `node:crypto`. Returns the expected signature for comparison.
 */
function expectedSignature(request: CapturedRequest): string {
	const authorization = request.headers.get("authorization") ?? "";
	const match =
		/AWS4-HMAC-SHA256 Credential=([^,]+), SignedHeaders=([^,]+), Signature=([0-9a-f]{64})/.exec(
			authorization,
		);
	if (!match) {
		throw new Error(`malformed Authorization header: ${authorization}`);
	}
	const [, credential, signedHeaders] = match;
	const scope = credential.split("/").slice(1).join("/");
	const dateStamp = scope.split("/")[0];
	const amzDate = request.headers.get("x-amz-date") ?? "";
	const payloadHash =
		request.headers.get("x-amz-content-sha256") ??
		"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

	const headerValue = (name: string): string => {
		if (name === "host") {
			return request.url.host;
		}
		return (request.headers.get(name) ?? "").trim().replace(/\s+/g, " ");
	};
	const canonicalHeaders = signedHeaders
		.split(";")
		.map((name) => `${name}:${headerValue(name)}\n`)
		.join("");
	const canonicalRequest = [
		request.method,
		request.url.pathname,
		request.url.search.slice(1),
		canonicalHeaders,
		signedHeaders,
		payloadHash,
	].join("\n");
	const stringToSign = [
		"AWS4-HMAC-SHA256",
		amzDate,
		scope,
		createHash("sha256").update(canonicalRequest).digest("hex"),
	].join("\n");

	const hmac = (key: Buffer | string, data: string): Buffer =>
		createHmac("sha256", key).update(data).digest();
	const kDate = hmac(`AWS4${CONFIG.secretAccessKey}`, dateStamp);
	const kRegion = hmac(kDate, CONFIG.region);
	const kService = hmac(kRegion, "s3");
	const kSigning = hmac(kService, "aws4_request");
	return createHmac("sha256", kSigning).update(stringToSign).digest("hex");
}

function signatureOf(request: CapturedRequest): string {
	const authorization = request.headers.get("authorization") ?? "";
	return /Signature=([0-9a-f]{64})/.exec(authorization)?.[1] ?? "";
}

describe("S3-compatible asset store", () => {
	it("physically deletes only the exact B2 key across pages, including delete markers", async () => {
		const key = "assets/draft/r1/archive.zip";
		const versions = new Set(["old+id=", "live", "hidden", "neighbor"]);
		const requests: CapturedRequest[] = [];
		const fetchImpl: typeof fetch = async (input, init) => {
			const url = new URL(String(input));
			const method = init?.method ?? "GET";
			requests.push({
				method,
				url,
				headers: new Headers(init?.headers),
				body: null,
			});
			if (method === "DELETE") {
				const versionId = url.searchParams.get("versionId");
				if (versionId) versions.delete(versionId);
				return new Response(null, { status: 204 });
			}
			const entry = (kind: string, id: string, objectKey = key) =>
				versions.has(id)
					? `<${kind}><Key>${objectKey}</Key><VersionId>${id}</VersionId></${kind}>`
					: "";
			const firstPage =
				!url.searchParams.has("key-marker") && versions.has("live");
			const xml = firstPage
				? `${entry("DeleteMarker", "hidden")}${entry("Version", "live")}<NextKeyMarker>${key}</NextKeyMarker><NextVersionIdMarker>live</NextVersionIdMarker>`
				: `${entry("Version", "old+id=")}${entry("Version", "neighbor", `${key}.backup`)}`;
			return new Response(
				`<ListVersionsResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>${firstPage}</IsTruncated>${xml}</ListVersionsResult>`,
			);
		};
		const store = createS3AssetStore({
			...CONFIG,
			endpoint: "https://s3.us-west-004.backblazeb2.com",
			fetchImpl,
		});
		await store.delete(key);
		await store.delete(key);

		expect([...versions]).toEqual(["neighbor"]);
		expect(
			requests
				.filter(({ method }) => method === "DELETE")
				.map(({ url }) => url.search),
		).toEqual([
			"?versionId=old%2Bid%3D",
			"?versionId=live",
			"?versionId=hidden",
		]);
		expect(requests[1].url.searchParams.get("version-id-marker")).toBe("live");
		for (const request of requests) {
			expect(signatureOf(request)).toBe(expectedSignature(request));
			if (request.method === "GET") {
				expect(request.url.searchParams.get("prefix")).toBe(key);
				expect(request.url.searchParams.has("versions")).toBe(true);
			}
		}
	});

	it("round-trips put/get/head/delete with valid SigV4 signatures", async () => {
		const fake = createFakeS3();
		const store = createS3AssetStore({ ...CONFIG, fetchImpl: fake.fetchImpl });
		const key = "assets/grain-overlay/r2/grain overlay.zip";
		const bytes = new Uint8Array([1, 2, 3, 250, 251, 252]);
		const sha256 =
			"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

		const putMeta = await store.put(key, bytes, {
			sizeBytes: bytes.byteLength,
			sha256,
		});
		expect(putMeta).toEqual({ key, sizeBytes: 6, sha256 });

		const head = await store.head(key);
		expect(head?.sizeBytes).toBe(6);
		expect(head?.sha256).toBe(sha256);

		const got = await store.get(key);
		expect(got?.body).toEqual(bytes);
		expect(got?.sha256).toBe(sha256);

		await store.delete(key);
		expect(await store.get(key)).toBeNull();
		// delete is idempotent: a second delete must not throw.
		await store.delete(key);

		// Every request must carry a SigV4 signature that verifies
		// independently (node:crypto, spec-derived canonical request).
		expect(fake.requests.length).toBeGreaterThanOrEqual(5);
		for (const request of fake.requests) {
			expect(signatureOf(request)).toBe(expectedSignature(request));
			expect(request.headers.get("authorization")).toContain(
				"Credential=AKIDEXAMPLE/20260102/us-west-004/s3/aws4_request",
			);
		}
	});

	it("signs the payload hash for PUT and the empty hash for GET/HEAD/DELETE", async () => {
		const fake = createFakeS3();
		const store = createS3AssetStore({ ...CONFIG, fetchImpl: fake.fetchImpl });
		const bytes = new Uint8Array([9, 8, 7]);
		await store.put("k", bytes, { sizeBytes: 3 });
		await store.get("k");
		await store.head("k");
		await store.delete("k");

		const [put, get, head, del] = fake.requests;
		expect(put.headers.get("x-amz-content-sha256")).toBe(
			createHash("sha256").update(bytes).digest("hex"),
		);
		const emptyHash =
			"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
		for (const request of [get, head, del]) {
			expect(request.headers.get("x-amz-content-sha256")).toBe(emptyHash);
		}
	});

	it("returns null on 404 for head and get", async () => {
		const fake = createFakeS3();
		const store = createS3AssetStore({ ...CONFIG, fetchImpl: fake.fetchImpl });
		expect(await store.head("missing")).toBeNull();
		expect(await store.get("missing")).toBeNull();
	});

	it("maps upstream 429 and 503 to S3AssetStoreError (cap fail-soft)", async () => {
		for (const status of [429, 503]) {
			const fake = createFakeS3({ failStatus: status });
			const store = createS3AssetStore({
				...CONFIG,
				fetchImpl: fake.fetchImpl,
			});
			const error = await store.get("k").catch((e: unknown) => e);
			expect(error).toBeInstanceOf(S3AssetStoreError);
			expect((error as S3AssetStoreError).status).toBe(status);
		}
	});

	it("maps transport failures to S3AssetStoreError with status 0", async () => {
		const store = createS3AssetStore({
			...CONFIG,
			fetchImpl: (() =>
				Promise.reject(new Error("connect refused"))) as typeof fetch,
		});
		const error = await store.get("k").catch((e: unknown) => e);
		expect(error).toBeInstanceOf(S3AssetStoreError);
		expect((error as S3AssetStoreError).status).toBe(0);
	});

	it("buffers ReadableStream bodies for PUT", async () => {
		const fake = createFakeS3();
		const store = createS3AssetStore({ ...CONFIG, fetchImpl: fake.fetchImpl });
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new Uint8Array([4, 5]));
				controller.enqueue(new Uint8Array([6]));
				controller.close();
			},
		});
		await store.put("streamed", stream, { sizeBytes: 3 });
		const got = await store.get("streamed");
		expect(got?.body).toEqual(new Uint8Array([4, 5, 6]));
		expect(fake.requests[0].body).toEqual(new Uint8Array([4, 5, 6]));
	});
});
