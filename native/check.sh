#!/usr/bin/env bash
# Run only portable components here. Plugin builds require a Mac and the AE SDK.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tmp/runs/native
export TMPDIR="$PWD/.tmp/runs/native"
export CARGO_INCREMENTAL=0
export CARGO_PROFILE_DEV_DEBUG=0
for crate in workspace commands tiles operations delivery; do
    (
        cd "native/$crate"
        cargo +stable fmt --check
        cargo +stable clippy --locked --all-targets -- -D warnings
        results="$TMPDIR/$crate.log"
        cargo +stable test --locked | tee "$results"
        grep -Eq 'test result: ok\. [1-9][0-9]* passed' "$results" || {
            echo "No tests ran for $crate" >&2
            exit 1
        }
    )
done
(
    cd native/tiles
    cargo +stable test --locked --features installed --test installed
    cargo +stable test --locked --features installed --test components \
        an_unidentified_plugin_cannot_open_a_workspace_in_the_dock -- --exact
    results="$TMPDIR/installed.log"
    cargo +stable test --locked --features installed --lib workspace::installed:: | tee "$results"
    grep -Eq 'test result: ok\. [1-9][0-9]* passed' "$results" || {
        echo "No installed workspace tests ran" >&2
        exit 1
    }
)
bun run tsc -p native/workspace/tsconfig.json
bun test ./native/workspace/tests/compatibility.test.ts
bun run tsc -p native/acceptance/tsconfig.json
bun test ./native/acceptance
bun run tsc -p native/delivery/tsconfig.json
bun test ./native/delivery
bun native/acceptance/assess.ts --check-parity docs/verification/native-parity.md
(
    cd native/panel
    bun install --frozen-lockfile --ignore-scripts
    bun run tsc -p tsconfig.json
    bun test tests
)
