import path from "node:path";

/**
 * Evidence output directory contract for the acceptance runner.
 *
 * Raw run artifacts are ephemeral and must stay inside the repository's
 * `.tmp/` scratch tree — never in tracked directories such as
 * `docs/verification/` (#1049). `--out` may redirect the default
 * `.tmp/e2e/<stamp>/` to another scratch dir, but only inside `.tmp/`.
 */
export const resolveEvidenceDir = (
	repoRoot: string,
	out: string | undefined,
	stamp: string,
): string => {
	const root = path.resolve(repoRoot);
	const scratchRoot = path.join(root, ".tmp");
	const candidate = path.resolve(root, out ?? path.join(".tmp", "e2e", stamp));
	const relative = path.relative(scratchRoot, candidate);
	if (
		relative === "" ||
		relative.startsWith("..") ||
		path.isAbsolute(relative)
	) {
		throw new Error(
			`--out must resolve inside the repository scratch dir ${scratchRoot} (got ${candidate}); docs/verification/ and other tracked paths are not allowed (#1049)`,
		);
	}
	return candidate;
};
