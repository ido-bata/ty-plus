import { readFileSync } from "node:fs";

function caseIds(markdown: string, source: string) {
	const ids = new Set<string>();
	for (const line of markdown.split("\n")) {
		const id = line.trimStart().split("|", 2)[1]?.trim();
		if (!id?.startsWith("UC-") || !line.trimStart().startsWith("|")) continue;
		if (!/^UC-[A-Z]\d+$/.test(id) || !/^\s*\|[^|]+\|/.test(line))
			throw new Error(`${source}: malformed ID row ${id}`);
		if (ids.has(id)) throw new Error(`${source}: duplicate ${id}`);
		ids.add(id);
	}
	if (!ids.size) throw new Error(`${source}: no use cases`);
	return ids;
}

const matrix = readFileSync(
	new URL(
		"../../docs/verification/e2e-acceptance/use-case-matrix.md",
		import.meta.url,
	),
	"utf8",
);
export const cases = [...caseIds(matrix, "matrix")];

export function checkParity(parity: string, current = matrix) {
	const expected = caseIds(current, "matrix");
	const actual = caseIds(parity, "parity");
	const missing = [...expected].filter((id) => !actual.has(id));
	const unknown = [...actual].filter((id) => !expected.has(id));
	if (missing.length || unknown.length) {
		throw new Error(
			`UC mismatch: missing [${missing.join(", ")}], unknown [${unknown.join(", ")}]`,
		);
	}
	return expected.size;
}
