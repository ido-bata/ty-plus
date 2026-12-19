/**
 * Installs the repository pre-commit hook (`scripts/git-hooks/pre-commit`)
 * that wraps `guard check` with Rust toolchain PATH hardening.
 *
 * Why this exists: the global guard shim (`~/.config/guard/hooks`, reached
 * through the global `core.hooksPath`) runs `guard check` with the caller's
 * environment unchanged. On shells whose PATH lacks the rustup proxies
 * (`~/.cargo/bin`) or resolves `cargo` to a mise shim first, the clippy
 * adapter cannot run `cargo metadata` inside guard's materialized index and
 * every commit fails with a `cargo metadata` diagnostic, forcing
 * `--no-verify`.
 *
 * A repo-local `core.hooksPath` is the only mechanism that controls the hook
 * environment: the global shim chains `<git-common-dir>/hooks/<name>` as a
 * child process, so environment fixes there cannot propagate back to the
 * `guard check` invocation. Pointing `core.hooksPath` at
 * `<git-common-dir>/ty-plus-hooks/` keeps the hook stable across every
 * worktree and branch of this clone — the directory lives outside any
 * worktree, so branches that do not contain `scripts/git-hooks/` yet still
 * get the same enforcement.
 *
 * The hook preserves the global shim's contract: it chains a real hook at
 * the default location `<git-common-dir>/hooks/pre-commit` first, then runs
 * `guard check` with `GUARD_INVOCATION_SOURCE=pre-commit-hook`, failing
 * closed when `guard` is not on PATH. Other hook names get forwarding shims
 * so hooks installed at the default location keep working.
 *
 * Run:    `bun run scripts/git-hooks/install.ts`
 * Undo:   `bun run scripts/git-hooks/install.ts --uninstall`
 */

import { spawnSync } from "node:child_process";
import {
	accessSync,
	chmodSync,
	constants,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Directory inside the common git dir that hosts this repo's hooks. */
const HOOKS_DIR_NAME = "ty-plus-hooks";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CANONICAL_HOOK = path.join(SCRIPT_DIR, "pre-commit");

/** Forward any other default-location hook so the hooksPath override loses nothing. */
function forwarderScript(hookName: string): string {
	return `#!/bin/sh
# Forward to the default-location hook shadowed by ty-plus core.hooksPath.
common_dir="$(git rev-parse --git-common-dir 2>/dev/null)" || exit 0
case "$common_dir" in
    /*) ;;
    "") exit 0 ;;
    *) common_dir="$PWD/$common_dir" ;;
esac
target="$common_dir/hooks/${hookName}"
if [ -x "$target" ] && ! [ "$target" -ef "$0" ]; then
    exec "$target" "$@"
fi
exit 0
`;
}

function git(args: readonly string[]): string {
	const result = spawnSync("git", [...args], { encoding: "utf8" });
	if (result.status !== 0) {
		throw new Error(
			`git ${args.join(" ")} failed: ${(result.stderr || "").trim()}`,
		);
	}
	return (result.stdout || "").trim();
}

function writeHook(dir: string, name: string, content: string): void {
	const target = path.join(dir, name);
	writeFileSync(target, content, "utf8");
	if (process.platform !== "win32") {
		chmodSync(target, 0o755);
	}
}

export function main(argv: readonly string[] = process.argv.slice(2)): number {
	const uninstall = argv.includes("--uninstall");

	let repoRoot: string;
	let commonDir: string;
	try {
		repoRoot = git(["rev-parse", "--show-toplevel"]);
		commonDir = path.resolve(repoRoot, git(["rev-parse", "--git-common-dir"]));
	} catch (err) {
		process.stderr.write(
			`[guard-hook] could not resolve the repository layout: ${(err as Error).message}\n`,
		);
		return 1;
	}

	const hooksDir = path.join(commonDir, HOOKS_DIR_NAME);
	const defaultHooksDir = path.join(commonDir, "hooks");

	if (uninstall) {
		const configured = git(["config", "--get", "core.hooksPath"]);
		if (configured !== hooksDir) {
			process.stderr.write(
				`[guard-hook] core.hooksPath is '${configured || "(unset)"}', not ${hooksDir}; leaving it alone.\n`,
			);
			return 1;
		}
		git(["config", "--unset", "core.hooksPath"]);
		rmSync(hooksDir, { recursive: true, force: true });
		process.stdout.write(
			`[guard-hook] removed ${hooksDir} and unset core.hooksPath; the global guard shim applies again.\n`,
		);
		return 0;
	}

	if (!existsSync(CANONICAL_HOOK)) {
		process.stderr.write(
			`[guard-hook] canonical hook not found: ${CANONICAL_HOOK}\n`,
		);
		return 1;
	}

	mkdirSync(hooksDir, { recursive: true });
	writeHook(hooksDir, "pre-commit", readFileSync(CANONICAL_HOOK, "utf8"));

	// Forward every other hook that exists at the default location so the
	// hooksPath override does not silently drop repo hooks (e.g. the pre-push
	// quality gate installed by scripts/install-git-hooks.ts).
	if (existsSync(defaultHooksDir)) {
		for (const entry of readdirSync(defaultHooksDir)) {
			if (entry.endsWith(".sample") || entry === "pre-commit") continue;
			const target = path.join(defaultHooksDir, entry);
			try {
				accessSync(target, constants.X_OK);
			} catch {
				continue;
			}
			const installed = path.join(hooksDir, entry);
			if (!existsSync(installed)) {
				writeHook(hooksDir, entry, forwarderScript(entry));
			}
		}
	}

	git(["config", "core.hooksPath", hooksDir]);

	process.stdout.write(
		`[guard-hook] installed pre-commit at ${hooksDir}/pre-commit\n` +
			`[guard-hook] core.hooksPath = ${git(["config", "--get", "core.hooksPath"])}\n` +
			"[guard-hook] PATH hardening covers ~/.cargo/bin, ~/.local/bin, mise shims, Homebrew.\n",
	);
	return 0;
}

if (import.meta.main) {
	process.exit(main());
}
