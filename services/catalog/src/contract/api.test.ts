import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { loadContractValidators } from "./api";

/**
 * Contract fixture validation (docs/architecture/catalog/api-contract.md):
 * valid fixtures must satisfy the JSON Schema contract, invalid-`*` fixtures
 * must be rejected by it. The schemas under docs/architecture/catalog/schemas/
 * are the machine-readable source of truth; this test pins implementation and
 * contract together.
 *
 * Note: api-contract.md names the client-side location for this test as
 * `src/management/online/catalog/runtime/contract-fixtures.test.ts`; for #982 the test
 * lives with the service that owns the contract (client-side wiring is #983).
 */

const FIXTURES_DIR = new URL(
	"../../../../docs/architecture/catalog/fixtures/v1",
	import.meta.url,
);
const SCHEMAS_DIR = new URL(
	"../../../../docs/architecture/catalog/schemas",
	import.meta.url,
);

function readFixture(name: string): unknown {
	return JSON.parse(readFileSync(join(FIXTURES_DIR.pathname, name), "utf8"));
}

describe("catalog contract fixtures", () => {
	const validators = loadContractValidators(join(SCHEMAS_DIR.pathname));

	it("accepts the published search-response fixture", () => {
		expect(
			validators.searchResponse(readFixture("search-response.published.json")),
		).toBe(true);
	});

	it("accepts the detail fixture as a catalog entry", () => {
		expect(validators.entry(readFixture("detail.preset.json"))).toBe(true);
	});

	it("accepts the content-not-found error fixture", () => {
		expect(validators.error(readFixture("error.contentNotFound.json"))).toBe(
			true,
		);
	});

	it("rejects the invalid entry fixtures", () => {
		expect(validators.entry(readFixture("invalidEntry.badSha256.json"))).toBe(
			false,
		);
		expect(
			validators.entry(readFixture("invalidEntry.unknownField.json")),
		).toBe(false);
	});

	it("rejects the invalid search-response fixture", () => {
		expect(
			validators.searchResponse(
				readFixture("invalidResponse.missingTotal.json"),
			),
		).toBe(false);
	});
});
