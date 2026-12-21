import type {
	PackageCreateRequest,
	PackageListResponse,
	PackageRecord,
} from "@ty-plus/catalog";
import { describe, expect, it, vi } from "vitest";
import conflictFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/error.conflict.json";
import forbiddenFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/error.forbidden.json";
import unauthenticatedFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/error.unauthenticated.json";
import packageDraftFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package.draft.json";
import packagePublishedFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package.published.json";
import packageRevokedFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package.revoked.json";
import packageListFixture from "../../../../../docs/architecture/catalog/fixtures/publisher/v1/package-list.response.json";
import { ApiError } from "./http";
import { createPublisherClient } from "./publisher";

const jsonResponse = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});

const CREATE_REQUEST: PackageCreateRequest = {
	contentId: "grain-overlay",
	version: "1.2.0",
	type: "plugin",
	title: "Grain Overlay",
	description: "Subtle film-grain overlay generator.",
	platforms: ["after-effects"],
	license: { id: "MIT" },
};

describe("publisherClient.listPackages", () => {
	it("GETs /publisher/v1/packages with paging params and parses the fixture", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(200, packageListFixture));
		const client = createPublisherClient(fetchImpl);
		const result = await client.listPackages({ limit: 50, offset: 10 });
		expect(result).toEqual(packageListFixture as PackageListResponse);
		expect(result.items[0]?.status).toBe("published");
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages?limit=50&offset=10");
		expect(init.method).toBe("GET");
	});

	it("omits the query string when no paging is given", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(200, packageListFixture));
		const client = createPublisherClient(fetchImpl);
		await client.listPackages();
		const [url] = fetchImpl.mock.calls[0] as unknown as [string];
		expect(url).toBe("/publisher/v1/packages");
	});
});

describe("publisherClient.getPackage", () => {
	it("GETs a single package record by id", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(200, packageDraftFixture));
		const client = createPublisherClient(fetchImpl);
		const record = await client.getPackage("grain-overlay/pack 1");
		expect(record).toEqual(packageDraftFixture as PackageRecord);
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages/grain-overlay%2Fpack%201");
		expect(init.method).toBe("GET");
	});
});

describe("publisherClient.createPackage", () => {
	it("POSTs the create request and returns the draft record", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(201, packageDraftFixture));
		const client = createPublisherClient(fetchImpl);
		const record = await client.createPackage(CREATE_REQUEST);
		expect(record).toEqual(packageDraftFixture as PackageRecord);
		expect(record.status).toBe("draft");
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages");
		expect(init.method).toBe("POST");
		expect(JSON.parse(init.body as string)).toEqual(CREATE_REQUEST);
	});
});

describe("publisherClient.uploadArchive", () => {
	it("PUTs raw ZIP bytes as application/zip", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(200, packageDraftFixture));
		const client = createPublisherClient(fetchImpl);
		const archive = new Blob([new Uint8Array([0x50, 0x4b, 0x05, 0x06])], {
			type: "application/zip",
		});
		const record = await client.uploadArchive("grain-overlay-pack", archive);
		expect(record.packageId).toBe("grain-overlay-pack");
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages/grain-overlay-pack/archive");
		expect(init.method).toBe("PUT");
		expect(init.body).toBe(archive);
		expect((init.headers as Record<string, string>)["Content-Type"]).toBe(
			"application/zip",
		);
	});
});

describe("publisherClient.publishPackage / revokePackage", () => {
	it("POSTs publish and returns the published record", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(200, packagePublishedFixture),
		);
		const client = createPublisherClient(fetchImpl);
		const record = await client.publishPackage("grain-overlay-pack");
		expect(record.status).toBe("published");
		expect(record.archive?.sha256).toMatch(/^[0-9a-f]{64}$/);
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages/grain-overlay-pack/publish");
		expect(init.method).toBe("POST");
	});

	it("POSTs revoke and returns the revoked record", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(200, packageRevokedFixture),
		);
		const client = createPublisherClient(fetchImpl);
		const record = await client.revokePackage("grain-overlay-pack");
		expect(record.status).toBe("revoked");
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages/grain-overlay-pack/revoke");
		expect(init.method).toBe("POST");
	});

	it("surfaces archiveCleanup on publish and revoke responses", async () => {
		const fetchImpl = vi
			.fn()
			.mockResolvedValueOnce(
				jsonResponse(200, {
					...(packagePublishedFixture as object),
					archiveCleanup: "incomplete",
				}),
			)
			.mockResolvedValueOnce(
				jsonResponse(200, {
					...(packageRevokedFixture as object),
					archiveCleanup: "complete",
				}),
			);
		const client = createPublisherClient(fetchImpl);
		const published = await client.publishPackage("grain-overlay-pack");
		expect(published.archiveCleanup).toBe("incomplete");
		const revoked = await client.revokePackage("grain-overlay-pack");
		expect(revoked.archiveCleanup).toBe("complete");
	});
});

describe("publisherClient.registerGitHubSource", () => {
	it("POSTs {repo, tag?} to the source endpoint", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(200, {
				...(packageDraftFixture as object),
				source: {
					kind: "github-release",
					repo: "grain-studio/grain-overlay",
					tag: "v1.3.0",
				},
			}),
		);
		const client = createPublisherClient(fetchImpl);
		const record = await client.registerGitHubSource("grain-overlay-pack", {
			repo: "grain-studio/grain-overlay",
			tag: "v1.3.0",
		});
		expect(record.source).toEqual({
			kind: "github-release",
			repo: "grain-studio/grain-overlay",
			tag: "v1.3.0",
		});
		const [url, init] = fetchImpl.mock.calls[0] as unknown as [
			string,
			RequestInit,
		];
		expect(url).toBe("/publisher/v1/packages/grain-overlay-pack/source/github");
		expect(init.method).toBe("POST");
		expect(JSON.parse(init.body as string)).toEqual({
			repo: "grain-studio/grain-overlay",
			tag: "v1.3.0",
		});
	});
});

describe("publisherClient error contract", () => {
	it("surfaces 401 unauthenticated from the fixture envelope", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(401, unauthenticatedFixture),
		);
		const client = createPublisherClient(fetchImpl);
		await expect(client.listPackages()).rejects.toMatchObject({
			status: 401,
			code: "unauthenticated",
		});
	});

	it("surfaces 403 forbidden", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(403, forbiddenFixture));
		const client = createPublisherClient(fetchImpl);
		await expect(
			client.revokePackage("grain-overlay-pack"),
		).rejects.toMatchObject({ status: 403, code: "forbidden" });
	});

	it("surfaces 409 conflict on publish", async () => {
		const fetchImpl = vi.fn(async () => jsonResponse(409, conflictFixture));
		const client = createPublisherClient(fetchImpl);
		const promise = client.publishPackage("grain-overlay-pack");
		await expect(promise).rejects.toBeInstanceOf(ApiError);
		await promise.catch((error: ApiError) => {
			expect(error.code).toBe("conflict");
		});
	});

	it("surfaces 429 rate_limited", async () => {
		const fetchImpl = vi.fn(async () =>
			jsonResponse(429, {
				error: { code: "rate_limited", message: "slow down" },
			}),
		);
		const client = createPublisherClient(fetchImpl);
		await expect(client.listPackages()).rejects.toMatchObject({
			status: 429,
			code: "rate_limited",
		});
	});
});
