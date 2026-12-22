#!/usr/bin/env bash
# Local workerd HTTP smoke of the built web preview (web-deploy.yml).
#
# Starts `vite preview` in the current directory (the workflow step runs
# with working-directory: web), waits for readiness, curls the public
# routes, and always stops the server on EXIT.
#
# Cleanup contract: an already-exited server is normal; a live server that
# refuses to die is a real cleanup failure and fails the step. The trap
# never masks the smoke's own exit status — a failed route check stays
# non-zero, and a cleanup failure on top of it still reports non-zero.
#
# The preview pid and kill command are overridable so the cleanup contract
# can be exercised locally without a real server (TY_PLUS_SMOKE_PID /
# TY_PLUS_SMOKE_KILL).
set -euo pipefail

port="${1:-4173}"
logfile="${2:-/tmp/ty-plus-web-preview.log}"
routes="${TY_PLUS_SMOKE_ROUTES:-/ /features /download /docs /changelog /support /sitemap.xml}"
kill_cmd="${TY_PLUS_SMOKE_KILL:-kill}"

preview_pid=""

cleanup_preview() {
  if [[ -z "$preview_pid" ]]; then
    return 0
  fi
  # Already exited on its own: nothing to clean up.
  if ! "$kill_cmd" -0 "$preview_pid" 2>/dev/null; then
    return 0
  fi
  if ! "$kill_cmd" "$preview_pid" 2>/dev/null; then
    echo "::error::Failed to stop vite preview (pid $preview_pid)"
    exit 1
  fi
  # SIGTERM was delivered; the step is ending, so there is nothing left to
  # reap here.
}

main() {
  if [[ -n "${TY_PLUS_SMOKE_PID:-}" ]]; then
    preview_pid="$TY_PLUS_SMOKE_PID"
  else
    npm exec --no -- vite preview --host 127.0.0.1 --port "$port" \
      >"$logfile" 2>&1 &
    preview_pid=$!
  fi
  trap cleanup_preview EXIT

  ready=0
  for _attempt in $(seq 1 45); do
    if curl --fail --silent --max-time 3 "http://127.0.0.1:${port}/" -o /dev/null; then
      ready=1
      break
    fi
    sleep 1
  done
  if [[ "$ready" != 1 ]]; then
    cat "$logfile"
    exit 1
  fi
  for route in $routes; do
    code=$(curl --silent --show-error --location --max-time 45 \
      -o /dev/null -w '%{http_code}' "http://127.0.0.1:${port}${route}")
    if [[ "$code" != 200 ]]; then
      echo "::error::Local preview ${route}: HTTP ${code}"
      cat "$logfile"
      exit 1
    fi
  done
}

# Sourced by scripts/verify/web-preview-smoke.test.ts; only run main when
# executed directly.
if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then
  main "$@"
fi
