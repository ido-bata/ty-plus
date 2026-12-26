import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { mapCatalogSearchItem } from "../../runtime-gateway";

/**
 * The shared contract fixtures under docs/architecture/catalog/fixtures/v1
 * are the cross-layer test data for #983: the Rust DTO parser (serde) and the
 * TS gateway mapper must both accept the same wire responses.
 */
const FIXTURES_DIR = resolve(
	dirname(fileURLToPath(import.meta.url)),
	"../../../../../docs/architecture/catalog/fixtures/v1",
);

const readFixture = (name: string): unknown =>
	JSON.parse(readFileSync(resolve(FIXTURES_DIR, name), "utf8")) as unknown;

describe("TS gateway mapper accepts the shared v1 contract fixtures", () => {
	it("maps every entry of the published search-response fixture", () => {
		const response = readFixture("search-response.published.json") as {
			items: Parameters<typeof mapCatalogSearchItem>[0][];
		};
		const mapped = response.items.map(mapCatalogSearchItem);
		expect(mapped.map((item) => item.presetId)).toEqual([
			"vintage-film-look",
			"lower-third-pack",
		]);
		expect(mapped[0]?.platforms).toEqual(["after-effects"]);
		expect(mapped[0]?.license.id).toBe("MIT");
	});
});
