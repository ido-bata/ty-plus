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
