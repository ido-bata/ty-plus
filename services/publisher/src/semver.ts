import { PACKAGE_SEMVER_PATTERN } from "@ty-plus/catalog";

/**
 * SemVer 2.0 comparison for the publish ordering rule (ADR-0009 §4:
 * "semverが現行publishedより大きいことを検証"). Build metadata is ignored
 * per spec; prerelease identifiers follow the semver precedence rules.
 */

interface ParsedSemver {
	core: [number, number, number];
	prerelease: string[];
}

export function parseSemver(version: string): ParsedSemver | null {
	if (!PACKAGE_SEMVER_PATTERN.test(version)) {
		return null;
	}
	// Strip build metadata, then split core from prerelease at the first "-"
	// (prerelease identifiers may themselves contain dashes).
	const withoutBuild = version.split("+")[0];
	const dashIndex = withoutBuild.indexOf("-");
	const corePart =
		dashIndex === -1 ? withoutBuild : withoutBuild.slice(0, dashIndex);
	const prerelease =
		dashIndex === -1 ? [] : withoutBuild.slice(dashIndex + 1).split(".");
	const core = corePart.split(".");
	return {
		core: [Number(core[0]), Number(core[1]), Number(core[2])],
		prerelease,
	};
}

function compareIdentifier(a: string, b: string): number {
	const aNum = /^\d+$/.test(a);
	const bNum = /^\d+$/.test(b);
	if (aNum && bNum) {
		const diff = Number(a) - Number(b);
		return diff === 0 ? 0 : diff < 0 ? -1 : 1;
	}
	// Numeric identifiers have lower precedence than alphanumeric.
	if (aNum) {
		return -1;
	}
	if (bNum) {
		return 1;
	}
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Returns <0 / 0 / >0 like a comparator. */
export function compareSemver(a: string, b: string): number {
	const pa = parseSemver(a);
	const pb = parseSemver(b);
	if (!pa || !pb) {
		// Both inputs are validated against PACKAGE_SEMVER_PATTERN before
		// reaching this point; treat unparsable as equal rather than throw.
		return a < b ? -1 : a > b ? 1 : 0;
	}
	for (let i = 0; i < 3; i++) {
		if (pa.core[i] !== pb.core[i]) {
			return pa.core[i] < pb.core[i] ? -1 : 1;
		}
	}
	// A version without prerelease has higher precedence.
	if (pa.prerelease.length === 0 && pb.prerelease.length === 0) {
		return 0;
	}
	if (pa.prerelease.length === 0) {
		return 1;
	}
	if (pb.prerelease.length === 0) {
		return -1;
	}
	const length = Math.min(pa.prerelease.length, pb.prerelease.length);
	for (let i = 0; i < length; i++) {
		const cmp = compareIdentifier(pa.prerelease[i], pb.prerelease[i]);
		if (cmp !== 0) {
			return cmp;
		}
	}
	if (pa.prerelease.length === pb.prerelease.length) {
		return 0;
	}
	return pa.prerelease.length < pb.prerelease.length ? -1 : 1;
}
