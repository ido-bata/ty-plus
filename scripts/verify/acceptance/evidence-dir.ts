import fs from "node:fs";
import path from "node:path";

/**
 * Evidence output directory contract for the acceptance runner.
 *
 * Raw run artifacts are ephemeral and must stay inside the repository's
 * `.tmp/` scratch tree — never in tracked directories such as
 * `docs/verification/` (#1049). `--out` may redirect the default
 * `.tmp/e2e/<stamp>/` to another scratch dir, but only inside `.tmp/`.
 *
 * The check is done on the real (symlink-resolved) path: a lexical `..`-free
 * path such as `.tmp/link-out/x` must not escape when `.tmp/link-out` is a
 * symlink to a directory outside the repository (#1052).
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

	// Resolve symlinks on the deepest existing ancestor, then re-append the
	// not-yet-existing tail, so the boundary holds even when `.tmp` or a
	// descendant is a symlink.
	const rest: string[] = [];
	let ancestor = candidate;
	let realAncestor: string | null = null;
	for (;;) {
		try {
			fs.lstatSync(ancestor);
			break;
		} catch {
			const parent = path.dirname(ancestor);
			if (parent === ancestor) break;
			rest.push(path.basename(ancestor));
			ancestor = parent;
		}
	}
	try {
		realAncestor = fs.realpathSync(ancestor);
	} catch {
		realAncestor = null;
	}
	let realRepo: string;
	try {
		realRepo = fs.realpathSync(root);
	} catch {
		realRepo = root;
	}
	if (realAncestor === null) {
		throw new Error(
			`--out could not be verified inside the repository scratch dir ${scratchRoot} (got ${candidate}); refusing to write to an unresolvable path (#1052)`,
		);
	}
	const realCandidate = path.join(realAncestor, ...rest.reverse());
	const realRelative = path.relative(
		path.join(realRepo, ".tmp"),
		realCandidate,
	);
	if (
		realRelative === "" ||
		realRelative.startsWith("..") ||
		path.isAbsolute(realRelative)
	) {
		throw new Error(
			`--out resolves outside the repository scratch dir through a symlink (got ${candidate} -> ${realCandidate}); only real paths inside .tmp/ are allowed (#1052)`,
		);
	}
	return realCandidate;
};
