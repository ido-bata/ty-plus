import { SaxesParser } from "saxes";
import type {
	AssetObject,
	AssetObjectMeta,
	CatalogAssetStore,
} from "../contract/ports";

/**
 * {@link CatalogAssetStore} over any S3-compatible object storage
 * (Backblaze B2, Cloudflare R2's S3 API, MinIO, ...).
 *
 * Requests are signed with AWS Signature Version 4 implemented on Web
 * Crypto (`crypto.subtle`) — no AWS SDK dependency. The adapter speaks
 * path-style URLs (`<endpoint>/<bucket>/<key>`), which every S3-compatible
 * endpoint used by this project supports.
 *
 * Object metadata follows the R2 adapter's convention: `sha256` and
 * `sizeBytes` travel as `x-amz-meta-*` headers so `head()`/`get()` can
 * rebuild {@link AssetObjectMeta} without a second request.
 *
 * Upstream failures (including the B2 daily-cap 429/503) surface as
 * {@link S3AssetStoreError} carrying the HTTP status; `404` maps to `null`
 * like the R2 adapter, and `delete` treats `404` as already-gone.
 */
export interface S3AssetStoreConfig {
	/** Scheme + host, e.g. `https://s3.us-west-004.backblazeb2.com`. */
	endpoint: string;
	region: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
	fetchImpl?: typeof fetch;
	now?: () => Date;
}

export class S3AssetStoreError extends Error {
	constructor(
		readonly operation: "head" | "get" | "put" | "delete",
		readonly key: string,
		/** HTTP status from the upstream, or 0 for transport failures. */
		readonly status: number,
		message: string,
	) {
		super(message);
		this.name = "S3AssetStoreError";
	}
}

const encoder = new TextEncoder();
const EMPTY_PAYLOAD_SHA256 =
	"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function toHex(buffer: ArrayBuffer | Uint8Array): string {
	const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
	return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(data: Uint8Array | string): Promise<string> {
	const bytes =
		typeof data === "string" ? encoder.encode(data) : (data as Uint8Array);
	return toHex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

async function hmacSha256(
	key: ArrayBuffer | Uint8Array | string,
	data: string,
): Promise<ArrayBuffer> {
	const rawKey =
		typeof key === "string"
			? await crypto.subtle.importKey(
					"raw",
					encoder.encode(key),
					{ name: "HMAC", hash: "SHA-256" },
					false,
					["sign"],
				)
			: await crypto.subtle.importKey(
					"raw",
					key as BufferSource,
					{ name: "HMAC", hash: "SHA-256" },
					false,
					["sign"],
				);
	return crypto.subtle.sign("HMAC", rawKey, encoder.encode(data));
}

/** RFC 3986 unreserved-only encoding required by SigV4 canonicalization. */
function uriEncode(value: string): string {
	return encodeURIComponent(value).replace(
		/[!'()*]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
	);
}

function amzDateParts(date: Date): { amzDate: string; dateStamp: string } {
	const iso = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
	const dateStamp = iso.slice(0, 10).replaceAll("-", "");
	const amzDate = `${dateStamp}T${iso.slice(11, 19).replaceAll(":", "")}Z`;
	return { amzDate, dateStamp };
}

interface SignedRequest {
	/** SigV4 canonicalization requires the uppercase HTTP method. */
	method: "GET" | "HEAD" | "PUT" | "DELETE";
	/** Canonical path: `/bucket/<uri-encoded key>` (path-style). */
	path: string;
	/** Canonical query string (sent verbatim on the wire). */
	query?: string;
	/** Headers that must appear on the wire (host/x-amz-date are added by the signer). */
	headers: Record<string, string>;
	/** Hex sha256 of the payload; EMPTY_PAYLOAD_SHA256 for bodyless verbs. */
	payloadHash: string;
	body?: Uint8Array<ArrayBuffer>;
}

/**
 * Sign one request per AWS Signature Version 4 and return the headers to
 * send. `host` is signed but not set explicitly — `fetch` derives it from
 * the URL, which is built from the same endpoint.
 */
async function signRequest(
	config: S3AssetStoreConfig,
	request: SignedRequest,
	host: string,
): Promise<Record<string, string>> {
	const { amzDate, dateStamp } = amzDateParts(config.now?.() ?? new Date());
	const headers: Record<string, string> = {
		...request.headers,
		"x-amz-content-sha256": request.payloadHash,
		"x-amz-date": amzDate,
	};

	const allHeaders: Record<string, string> = {
		host,
		...Object.fromEntries(
			Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()]),
		),
	};
	const signedHeaderNames = Object.keys(allHeaders).sort();
	const canonicalHeaders = signedHeaderNames
		.map((name) => `${name}:${allHeaders[name]}\n`)
		.join("");
	const signedHeaders = signedHeaderNames.join(";");

	const canonicalRequest = [
		request.method,
		request.path,
		request.query ?? "",
		canonicalHeaders,
		signedHeaders,
		request.payloadHash,
	].join("\n");

	const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
	const stringToSign = [
		"AWS4-HMAC-SHA256",
		amzDate,
		scope,
		await sha256Hex(canonicalRequest),
	].join("\n");

	const kDate = await hmacSha256(`AWS4${config.secretAccessKey}`, dateStamp);
	const kRegion = await hmacSha256(kDate, config.region);
	const kService = await hmacSha256(kRegion, "s3");
	const kSigning = await hmacSha256(kService, "aws4_request");
	const signature = toHex(await hmacSha256(kSigning, stringToSign));

	return {
		...headers,
		authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
	};
}

function metaFromHeaders(key: string, headers: Headers): AssetObjectMeta {
	const sizeHeader = headers.get("content-length");
	const sizeBytes = sizeHeader ? Number.parseInt(sizeHeader, 10) : 0;
	const sha256 = headers.get("x-amz-meta-sha256");
	return {
		key,
		sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
		...(sha256 && /^[0-9a-f]{64}$/.test(sha256) ? { sha256 } : {}),
	};
}

function s3Query(params: Record<string, string>): string {
	return Object.keys(params)
		.sort()
		.map((name) => `${uriEncode(name)}=${uriEncode(params[name])}`)
		.join("&");
}

function parseVersionPage(xml: string, key: string) {
	const objectVersions: string[] = [];
	const deleteMarkers: string[] = [];
	const page: Record<string, string> = {};
	const stack: { name: string; text: string }[] = [];
	const invalidResponse = () =>
		new S3AssetStoreError("delete", key, 200, "Invalid S3 version listing.");
	let entry: { key?: string; versionId?: string } = {};
	const parser = new SaxesParser({ xmlns: true });
	parser.on("error", () => {
		throw invalidResponse();
	});
	parser.on("doctype", () => {
		throw invalidResponse();
	});
	parser.on("opentag", ({ local: name }) => {
		if (stack.length === 0 && name !== "ListVersionsResult") {
			throw invalidResponse();
		}
		stack.push({ name, text: "" });
	});
	parser.on("text", (text) => {
		const field = stack.at(-1);
		if (field) field.text += text;
	});
	parser.on("closetag", () => {
		const field = stack.pop();
		if (!field) throw invalidResponse();
		if (
			stack.length === 2 &&
			["Version", "DeleteMarker"].includes(stack[1].name)
		) {
			if (field.name === "Key") entry.key = field.text;
			if (field.name === "VersionId") entry.versionId = field.text;
		}
		if (stack.length !== 1) return;
		switch (field.name) {
			case "Version":
			case "DeleteMarker": {
				if (!entry.key || !entry.versionId) throw invalidResponse();
				if (entry.key === key) {
					const ids = field.name === "Version" ? objectVersions : deleteMarkers;
					ids.push(entry.versionId);
				}
				entry = {};
				break;
			}
			case "IsTruncated":
			case "NextKeyMarker":
			case "NextVersionIdMarker":
				page[field.name] = field.text;
		}
	});
	parser.write(xml).close();
	if (page.IsTruncated !== "false" && page.IsTruncated !== "true") {
		throw invalidResponse();
	}
	if (
		page.IsTruncated === "true" &&
		(!page.NextKeyMarker || !page.NextVersionIdMarker)
	) {
		throw invalidResponse();
	}
	return {
		objectVersions,
		deleteMarkers,
		next:
			page.IsTruncated === "true"
				? {
						"key-marker": page.NextKeyMarker,
						"version-id-marker": page.NextVersionIdMarker,
					}
				: undefined,
	};
}

export function createS3AssetStore(
	config: S3AssetStoreConfig,
): CatalogAssetStore {
	const fetchImpl = config.fetchImpl ?? fetch;
	const endpoint = config.endpoint.replace(/\/+$/, "");
	// Validate the endpoint once at construction; `host` is signed into
	// every SigV4 request (fetch derives the wire Host from the URL).
	let host: string;
	try {
		host = new URL(endpoint).host;
	} catch {
		throw new Error(`createS3AssetStore: ASSET_S3_ENDPOINT is not a valid URL`);
	}
	const versionedDeletes = /^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(host);
	const objectPath = (key: string): string =>
		`/${config.bucket}/${key
			.split("/")
			.map((segment) => uriEncode(segment))
			.join("/")}`;

	async function send(
		operation: "head" | "get" | "put" | "delete",
		key: string,
		request: Omit<SignedRequest, "method" | "path">,
		target?: Pick<SignedRequest, "method" | "path">,
	): Promise<Response> {
		const path = target?.path ?? objectPath(key);
		const method =
			target?.method ?? (operation.toUpperCase() as SignedRequest["method"]);
		const headers = await signRequest(
			config,
			{
				method,
				path,
				...request,
			},
			host,
		);
		try {
			const query = request.query ? `?${request.query}` : "";
			return await fetchImpl(`${endpoint}${path}${query}`, {
				method,
				headers,
				...(request.body ? { body: request.body } : {}),
			});
		} catch (error) {
			throw new S3AssetStoreError(
				operation,
				key,
				0,
				`S3 ${operation} ${key} failed: ${(error as Error).message}`,
			);
		}
	}

	async function metaOrThrow(
		operation: "head" | "get",
		key: string,
		response: Response,
	): Promise<AssetObjectMeta | null> {
		if (response.status === 404) {
			return null;
		}
		if (!response.ok) {
			throw new S3AssetStoreError(
				operation,
				key,
				response.status,
				`S3 ${operation.toUpperCase()} ${key} -> HTTP ${response.status}`,
			);
		}
		return metaFromHeaders(key, response.headers);
	}

	async function deleteObject(key: string, versionId?: string): Promise<void> {
		const response = await send("delete", key, {
			headers: {},
			payloadHash: EMPTY_PAYLOAD_SHA256,
			...(versionId ? { query: s3Query({ versionId }) } : {}),
		});
		if (!response.ok && response.status !== 404) {
			throw new S3AssetStoreError(
				"delete",
				key,
				response.status,
				`S3 DELETE ${key} -> HTTP ${response.status}`,
			);
		}
	}

	async function deleteB2Versions(key: string): Promise<void> {
		const objectVersions: string[] = [];
		const deleteMarkers: string[] = [];
		const seen = new Set<string>();
		let page = { prefix: key, versions: "" };
		while (true) {
			const query = s3Query(page);
			if (seen.has(query)) {
				throw new S3AssetStoreError(
					"delete",
					key,
					200,
					"S3 version listing did not advance.",
				);
			}
			seen.add(query);
			const response = await send(
				"delete",
				key,
				{ headers: {}, payloadHash: EMPTY_PAYLOAD_SHA256, query },
				{ method: "GET", path: `/${config.bucket}/` },
			);
			if (!response.ok) {
				throw new S3AssetStoreError(
					"delete",
					key,
					response.status,
					`S3 version listing for ${key} -> HTTP ${response.status}`,
				);
			}
			const result = parseVersionPage(await response.text(), key);
			objectVersions.push(...result.objectVersions);
			deleteMarkers.push(...result.deleteMarkers);
			if (!result.next) break;
			page = { prefix: key, versions: "", ...result.next };
		}
		// Remove older bytes first and keep hide markers until the data is gone.
		// Only delete version IDs observed by the listing, including for staging keys.
		for (const versionId of [
			...objectVersions.reverse(),
			...deleteMarkers.reverse(),
		]) {
			await deleteObject(key, versionId);
		}
	}

	return {
		async head(key) {
			const response = await send("head", key, {
				headers: {},
				payloadHash: EMPTY_PAYLOAD_SHA256,
			});
			return metaOrThrow("head", key, response);
		},

		async get(key): Promise<AssetObject | null> {
			const response = await send("get", key, {
				headers: {},
				payloadHash: EMPTY_PAYLOAD_SHA256,
			});
			const meta = await metaOrThrow("get", key, response);
			if (!meta) {
				return null;
			}
			const body = new Uint8Array(await response.arrayBuffer());
			// Trust Content-Length for sizeBytes when present; fall back to the
			// buffered length so a missing header cannot report size 0.
			return {
				...meta,
				sizeBytes: meta.sizeBytes || body.byteLength,
				body,
			};
		},

		async put(key, body, meta) {
			// Copy into a fresh ArrayBuffer-backed view so the bytes satisfy
			// BodyInit (Uint8Array<ArrayBuffer>) for fetch/Response.
			const bytes =
				body instanceof Uint8Array
					? new Uint8Array(body)
					: new Uint8Array(await new Response(body).arrayBuffer());
			const payloadHash = await sha256Hex(bytes);
			const response = await send("put", key, {
				headers: {
					"content-type": "application/octet-stream",
					"x-amz-meta-sha256": meta.sha256 ?? payloadHash,
					"x-amz-meta-sizebytes": String(meta.sizeBytes),
				},
				payloadHash,
				body: bytes,
			});
			if (!response.ok) {
				throw new S3AssetStoreError(
					"put",
					key,
					response.status,
					`S3 PUT ${key} -> HTTP ${response.status}`,
				);
			}
			return {
				key,
				sizeBytes: meta.sizeBytes,
				...(meta.sha256 ? { sha256: meta.sha256 } : {}),
			};
		},

		async delete(key) {
			// B2's unversioned DELETE creates a hide marker and retains the bytes.
			return versionedDeletes ? deleteB2Versions(key) : deleteObject(key);
		},
	};
}
