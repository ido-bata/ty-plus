/**
 * Suggest the next patch version for an update (`1.2.3` → `1.2.4`),
 * dropping any prerelease/build suffix. Falls back to "1.0.0" when the
 * recorded version does not parse — the server still enforces the
 * greater-than-current rule.
 */
export function suggestNextVersion(version: string): string {
	const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
	if (!match) return "1.0.0";
	return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

/**
 * SemVer 2.0 precedence for the listing version editor (Issue #1208):
 * mirrors the publisher's ordering rule so the form can require a
 * correction reason exactly when the server will. Build metadata is
 * ignored; unparsable input compares lexically and never throws — the
 * server remains the authority.
 */
export function compareSemver(a: string, b: string): number {
	const parse = (version: string) => {
		const withoutBuild = version.split("+")[0];
		const dash = withoutBuild.indexOf("-");
		const corePart = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
		const prerelease =
			dash === -1 ? [] : withoutBuild.slice(dash + 1).split(".");
		const core = corePart.split(".").map(Number);
		if (core.length !== 3 || core.some((n) => Number.isNaN(n))) return null;
		return { core: core as [number, number, number], prerelease };
	};
	const pa = parse(a);
	const pb = parse(b);
	if (!pa || !pb) return a < b ? -1 : a > b ? 1 : 0;
	for (let i = 0; i < 3; i++) {
		if (pa.core[i] !== pb.core[i]) return pa.core[i] < pb.core[i] ? -1 : 1;
	}
	if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
	if (pa.prerelease.length === 0) return 1;
	if (pb.prerelease.length === 0) return -1;
	const compareId = (x: string, y: string) => {
		const xNum = /^\d+$/.test(x);
		const yNum = /^\d+$/.test(y);
		if (xNum && yNum) return Number(x) - Number(y);
		if (xNum) return -1;
		if (yNum) return 1;
		return x < y ? -1 : x > y ? 1 : 0;
	};
	const length = Math.min(pa.prerelease.length, pb.prerelease.length);
	for (let i = 0; i < length; i++) {
		const cmp = compareId(pa.prerelease[i], pb.prerelease[i]);
		if (cmp !== 0) return cmp < 0 ? -1 : 1;
	}
	if (pa.prerelease.length === pb.prerelease.length) return 0;
	return pa.prerelease.length < pb.prerelease.length ? -1 : 1;
}
