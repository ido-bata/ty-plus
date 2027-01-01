import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";

import { loadContractValidators, loadServiceContractValidators } from "./api";
import type {
	AuthSessionResponse,
	CatalogEntry,
	CreatorPrincipal,
	PackageCreateRequest,
	PackageRecord,
	PublisherError,
	ReportCreateRequest,
	ReportRecord,
	TyPlusManifest,
} from "./types";

/**
 * ADR-0009 contract fixtures: package manifest, /auth/v1 session, and
 * /publisher/v1 package/report payloads. Schemas under
 * docs/architecture/catalog/schemas/ are the source of truth; this test
 * pins the shared types and fixtures to them.
 */

const FIXTURES_DIR = new URL(
	"../../../../docs/architecture/catalog/fixtures",
	import.meta.url,
);
const SCHEMAS_DIR = new URL(
	"../../../../docs/architecture/catalog/schemas",
	import.meta.url,
);

function readFixture(...segments: string[]): unknown {
	return JSON.parse(
		readFileSync(join(FIXTURES_DIR.pathname, ...segments), "utf8"),
	);
}

const validators = loadServiceContractValidators(join(SCHEMAS_DIR.pathname));
const readValidators = loadContractValidators(join(SCHEMAS_DIR.pathname));

describe("ty-plus.manifest.json fixtures", () => {
	it("accepts the valid manifest", () => {
		expect(
			validators.manifest(readFixture("package", "manifest.valid.json")),
		).toBe(true);
	});

	it("rejects a non-semver version", () => {
		expect(
			validators.manifest(
				readFixture("package", "manifest.invalid-version.json"),
			),
		).toBe(false);
	});

	it("rejects an install rootPath with traversal", () => {
		expect(
			validators.manifest(
				readFixture("package", "manifest.invalidInstallPath.json"),
			),
		).toBe(false);
	});
});

describe("auth v1 fixtures", () => {
	it("accepts the session principal response", () => {
		const fixture = readFixture("auth-v1", "session.principal.json");
		expect(validators.authSession(fixture)).toBe(true);
		expect(validators.creatorPrincipal(fixture)).toBe(false);
		const session = fixture as AuthSessionResponse;
		expectTypeOf(session.principal.role).toEqualTypeOf<"creator" | "admin">();
	});

	it("rejects a session response without principal", () => {
		expect(validators.authSession({})).toBe(false);
	});

	it("accepts the unauthenticated error envelope", () => {
		expect(
			validators.authError(
				readFixture("auth-v1", "error.unauthenticated.json"),
			),
		).toBe(true);
	});

	it("rejects an unknown auth error code", () => {
		expect(
			validators.authError({ error: { code: "not_a_code", message: "x" } }),
		).toBe(false);
	});
});

describe("publisher v1 fixtures", () => {
	it("accepts draft, published and revoked package records", () => {
		for (const name of [
			"package.draft.json",
			"package.published.json",
			"package.revoked.json",
		]) {
			const fixture = readFixture("publisher-v1", name);
			expect(validators.packageRecord(fixture), name).toBe(true);
			const record = fixture as PackageRecord;
			expectTypeOf(record.status).toEqualTypeOf<
				"draft" | "published" | "revoked"
			>();
		}
	});

	it("accepts the package list response", () => {
		expect(
			validators.packageListResponse(
				readFixture("publisher-v1", "package-list.response.json"),
			),
		).toBe(true);
	});

	it("validates listing metadata on a package record", () => {
		const fixture = readFixture(
			"publisher-v1",
			"package.draft.json",
		) as PackageRecord;
		const listingMeta = {
			description: "Listing description",
			category: "effects",
			tags: ["video"],
			platforms: ["premiere-pro"],
			compatibility: { minAppVersion: "24.0" },
		};
		expect(validators.packageRecord({ ...fixture, listingMeta })).toBe(true);
		const { platforms: _platforms, ...missingPlatforms } = listingMeta;
		expect(
			validators.packageRecord({ ...fixture, listingMeta: missingPlatforms }),
		).toBe(false);
	});

	it("accepts report create request shape and created report", () => {
		const request: ReportCreateRequest = {
			contentId: "grain-overlay",
			reason: "spam",
		};
		expect(validators.reportCreateRequest(request)).toBe(true);
		expect(
			validators.report(readFixture("publisher-v1", "report.created.json")),
		).toBe(true);
		const report = readFixture(
			"publisher-v1",
			"report.created.json",
		) as ReportRecord;
		expectTypeOf(report.reason).toEqualTypeOf<
			"spam" | "illegal" | "malware" | "impersonation" | "other"
		>();
	});

	it("accepts permission-denied and conflict error envelopes", () => {
		for (const name of [
			"error.forbidden.json",
			"error.conflict.json",
			"error.unauthenticated.json",
		]) {
			expect(
				validators.publisherError(readFixture("publisher-v1", name)),
				name,
			).toBe(true);
		}
		const forbidden = readFixture(
			"publisher-v1",
			"error.forbidden.json",
		) as PublisherError;
		expect(forbidden.error.code).toBe("forbidden");
	});

	it("rejects a package record with an unknown status", () => {
		expect(
			validators.packageRecord({
				packageId: "p1",
				contentId: "c1",
				creatorId: "cr1",
				version: "1.0.0",
				status: "pending_review",
				title: "t",
				type: "plugin",
				createdAt: "2026-12-01T00:00:00Z",
				updatedAt: "2026-12-01T00:00:00Z",
			}),
		).toBe(false);
	});
});

describe("catalog v1 backward compatibility", () => {
	it("accepts a community entry carrying optional creatorId", () => {
		const fixture = readFixture("v1", "detail.community.json");
		expect(readValidators.entry(fixture)).toBe(true);
		const entry = fixture as CatalogEntry;
		expect(entry.creatorId).toBe("grain-studio");
	});

	it("still accepts official entries without creatorId", () => {
		const fixture = readFixture("v1", "detail.preset.json");
		expect(readValidators.entry(fixture)).toBe(true);
		expect((fixture as CatalogEntry).creatorId).toBeUndefined();
	});

	it("rejects a revoked-equivalent lookup as content_not_found", () => {
		expect(
			readValidators.error(readFixture("v1", "error.contentNotFound.json")),
		).toBe(true);
	});
});

describe("shared type alignment", () => {
	it("manifest type matches the wire fixture", () => {
		const fixture = readFixture("package", "manifest.valid.json");
		expect(validators.manifest(fixture)).toBe(true);
		const manifest = fixture as TyPlusManifest;
		expectTypeOf(manifest.manifestVersion).toEqualTypeOf<1>();
		expectTypeOf(manifest.install.rootPath).toEqualTypeOf<string | undefined>();
	});

	it("package create request type matches required fields", () => {
		const request: PackageCreateRequest = {
			contentId: "grain-overlay",
			version: "1.2.0",
			type: "plugin",
			title: "Grain Overlay",
			description: "Subtle film-grain overlay generator.",
			platforms: ["after-effects"],
			license: { id: "MIT" },
		};
		expect(validators.packageCreateRequest(request)).toBe(true);
	});

	it("creator principal type carries the fixed role union", () => {
		const principal: CreatorPrincipal = {
			creatorId: "grain-studio",
			provider: "github",
			subject: "12345678",
			githubUserId: 12345678,
			handle: "grain-studio",
			role: "admin",
		};
		expect(validators.creatorPrincipal(principal)).toBe(true);
	});
});
