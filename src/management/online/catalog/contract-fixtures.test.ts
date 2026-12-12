import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(
	dirname(fileURLToPath(import.meta.url)),
	"../../../..",
);
const schemaDir = resolve(repoRoot, "docs/architecture/catalog/schema");
const fixtureDir = resolve(repoRoot, "docs/architecture/catalog/fixtures/v1");

type Schema = Record<string, unknown>;

const loadSchema = (name: string): Schema =>
	JSON.parse(
		readFileSync(resolve(schemaDir, `${name}.schema.json`), "utf8"),
	) as Schema;

const readFixture = (name: string): unknown =>
	JSON.parse(
		readFileSync(resolve(fixtureDir, `${name}.json`), "utf8"),
	) as unknown;

const SCHEMA_NAMES = [
	"catalog-entry",
	"search-response",
	"download-descriptor",
	"error",
] as const;

const buildAjv = () => {
	const ajv = new Ajv({ strict: true, allErrors: true });
	addFormats(ajv);
	for (const name of SCHEMA_NAMES) ajv.addSchema(loadSchema(name));
	return ajv;
};

const compile = (name: string) => {
	const schema = loadSchema(name);
	const id = typeof schema.$id === "string" ? schema.$id : undefined;
	const ajv = buildAjv();
	const validate = id ? ajv.getSchema(id) : ajv.compile(schema);
	if (!validate) throw new Error(`schema not registered: ${name}`);
	return validate;
};

describe("catalog contract fixtures", () => {
	it("validates published search responses against the search response schema", () => {
		const validate = compile("search-response");
		expect(validate(readFixture("search-response.published"))).toBe(true);
	});

	it("accepts a published entry", () => {
		const validate = compile("catalog-entry");
		expect(validate(readFixture("detail.preset"))).toBe(true);
	});

	it("rejects entries with a malformed sha256", () => {
		const validate = compile("catalog-entry");
		expect(validate(readFixture("invalid-entry.bad-sha256"))).toBe(false);
	});

	it("rejects entries with unexpected additional properties", () => {
		const validate = compile("catalog-entry");
		expect(validate(readFixture("invalid-entry.unknown-field"))).toBe(false);
	});

	it("rejects responses missing pagination fields", () => {
		const validate = compile("search-response");
		expect(validate(readFixture("invalid-response.missing-total"))).toBe(false);
	});

	it("keeps the error envelope schema closed over known codes", () => {
		const validate = compile("error");
		expect(
			validate({ error: { code: "content_not_found", message: "x" } }),
		).toBe(true);
		expect(validate({ error: { code: "unknown_code", message: "x" } })).toBe(
			false,
		);
	});
});
