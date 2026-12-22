#!/bin/bash
# Fast test runner - executes a curated set of unit test files with vitest.
# Fails non-zero when a pattern is missing or the vitest run fails/times out.

set -e

COVERAGE=${COVERAGE:-0}
VITEST="bun run vitest run --project=unit"
[ "$COVERAGE" = "1" ] && VITEST="$VITEST --coverage"

PATTERNS=(
  "src/management/catalog/json-files.test.ts"
  "src/management/storage/file.test.ts"
  "src/management/storage/stores/jsonFileStore.test.ts"
  "src/management/storage/stores/cache-store.test.ts"
  "src/management/storage/file-operations.test.ts"
  "src/management/storage/read/scoped-directory.test.ts"
  "src/management/online/notification/store.test.ts"
  "src/management/online/catalog/runtime/cloudGateway.test.ts"
  "src/management/setting/models/settings.test.ts"
  "src/management/setting/models/workspaceUiSettings.test.ts"
  "src/management/setting/onboarding/init.test.ts"
  "src/management/setting/onboarding/locatorHostFolder.test.ts"
  "src/management/setting/persistence/path-safety.test.ts"
  "src/management/setting/persistence/locations/mergeSettingsPaths.test.ts"
  "src/management/setting/persistence/roots/relocateSupportRoot.test.ts"
  "src/management/setting/persistence/roots/tyPlusManagedRoot.test.ts"
  "src/management/setting/persistence/locations/pathsChangeFlow.test.ts"
  "src/management/setting/dialog/popup/settingsContextMenuBuild.test.ts"
  "src/management/ae/cep/entry/id.test.ts"
  "src/management/ae/jsx/host-bundle.test.ts"
  "src/management/ae/cep/gateway/host-executor.test.ts"
  "src/management/ae/cep/runtime.test.ts"
  "src/management/workspace/layout/document/types.test.ts"
  "src/management/workspace/undo/history.test.ts"
  "src/management/workspace/placement/geometry/columnBandPack.test.ts"
  "src/management/workspace/placement/gateway.test.ts"
  "src/management/workspace/surface/openerPanelId.test.ts"
  "src/management/preset/icon/normalize.test.ts"
  "src/management/preset/tool-shell/context-menu.test.ts"
  "src/management/preset/onboarding/directory.test.ts"
  "src/management/preset/onboarding/import.test.ts"
  "src/management/preset/execution/pipeline.test.ts"
  "src/management/preset/images/sibling-thumbnail.test.ts"
  "src/management/preset/requests/addDialogPool.test.ts"
  "src/function/preset/animation/operation.test.ts"
  "src/function/preset/code/operation.test.ts"
  "src/function/preset/layer-comp/operation.test.ts"
  "src/function/preset/execute.test.ts"
  "src/function/onboarding/data/completion-input.test.ts"
  "src/management/preset/flows/edit.test.ts"
  "src/management/preset/flows/update.test.ts"
  "src/management/widget/record/types.test.ts"
  "src/management/widget/persistence/records-file.test.ts"
  "src/function/widget/utility/font-viewer/faces/local-fonts.test.ts"
  "src/function/widget/utility/directory-browser/catalog/build.test.ts"
  "src/management/debug/console/store/message.test.ts"
  "src/management/debug/console/middleware/interceptor.test.ts"
  "src/management/debug/console/ui/overlays/dialog-root.test.ts"
  "src/management/dialog/popup/context-menu.test.ts"
  "src/management/dialog/modeless/boot.test.ts"
  "src/management/dialog/modeless/surface-id.test.ts"
  "src/management/storage/services/fileBrowserService.test.ts"
  "src/management/i18n/preference/storage.test.ts"
  "tools/check/boundaries/import-boundary.test.ts"
  "tools/check/health/sensors/ids.test.ts"
  "tools/sign-zxp.test.ts"
)

# An empty plan would make vitest run unfiltered; refuse before launching.
if [ "${#PATTERNS[@]}" -eq 0 ]; then
  echo "test-fast: empty test plan; refusing to run unfiltered vitest."
  exit 1
fi

MISSING=0
for pattern in "${PATTERNS[@]}"; do
  if [ ! -f "$pattern" ]; then
    MISSING=$((MISSING + 1))
    echo "MISSING: $pattern"
  fi
done
if [ "$MISSING" -gt 0 ]; then
  echo "test-fast: $MISSING pattern(s) do not exist; fix the list before running."
  exit 1
fi

echo "Running ${#PATTERNS[@]} test files via vitest (project=unit)..."
START=$(date +%s)

# Single vitest invocation: filename filters select exactly these files.
# SKIP_OPERATION_WORKER_VERIFICATION matches ci:unit. `timeout` bounds the
# whole run so a hang cannot pass silently (exit 124 -> non-zero below).
rc=0
SKIP_OPERATION_WORKER_VERIFICATION=1 \
  timeout 600 $VITEST "${PATTERNS[@]}" || rc=$?

END=$(date +%s)
echo ""
echo "Done in $((END - START))s. vitest exit: $rc"

exit "$rc"
