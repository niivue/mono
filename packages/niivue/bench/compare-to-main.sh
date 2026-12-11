#!/usr/bin/env bash
# Bench the current working tree vs main, locally.
#
# Usage: bun run bench:compare [-- --warn-pct=N --fail-pct=N --noise-ms=N]
#
# Set BENCH_BACKENDS="webgpu|webgl2|webgpu webgl2" and BENCH_HEADED=1 as needed.
set -euo pipefail

# shellcheck source=_common.sh
source "$(dirname "$0")/_common.sh"

BRANCH=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)
if [ "$BRANCH" = "main" ]; then
  echo "On main: nothing to compare. Switch to a feature branch first." >&2
  exit 1
fi

OUTDIR=$(mktemp -d)
WORKTREE=$(mktemp -d)
PIDFILE=$(mktemp)

cleanup() {
  stop_preview "$PIDFILE"
  if [ -e "$WORKTREE/packages" ]; then
    git -C "$ROOT" worktree remove --force "$WORKTREE" 2>/dev/null || true
  fi
  rm -rf "$OUTDIR" "$PIDFILE" "$WORKTREE"
}
trap cleanup EXIT

URL_PARAMS_BASE="autorun=1&renderer=1&compute=1&sweeps=0&tract=0&frames=${FRAMES}&computeIter=${COMPUTE_ITER}"

bench_at() {
  local dir="$1"
  local label="$2"
  echo
  echo "=== bench: $label ($dir) ==="

  if [ "$label" = "base" ]; then
    # Worktree starts without node_modules.
    (cd "$dir" && bun install --frozen-lockfile)
  fi

  # Bootstrap case: base predates bench/, write schema-less sentinels.
  if [ "$label" = "base" ] && [ ! -d "$dir/packages/niivue/bench" ]; then
    echo "[bench] base side predates perf infrastructure — writing bootstrap sentinels"
    for backend in $BACKENDS; do
      printf '{"reason":"main predates perf-bench infrastructure","backend":"%s"}\n' \
        "$backend" >"$OUTDIR/$label.$backend.json"
    done
    return 0
  fi

  (cd "$dir/packages/niivue" && bun run build:examples)
  start_preview "$dir/packages/niivue" "$OUTDIR/preview-$label.log" "$PIDFILE"

  for backend in $BACKENDS; do
    echo
    echo "--- bench: $label / $backend ---"
    run_bench_backend "$dir/packages/niivue" "$URL_PARAMS_BASE" "$backend" "$OUTDIR/$label.$backend.json"
  done

  stop_preview "$PIDFILE"
}

# Head: current working tree (includes uncommitted changes).
bench_at "$ROOT" head

# Base: main, isolated in a worktree.
git -C "$ROOT" worktree add "$WORKTREE" main
bench_at "$WORKTREE" base

overall_status=0
for backend in $BACKENDS; do
  echo
  echo "=== compare: $backend ==="
  if ! bun run "$PKG/bench/compare-bench.ts" \
    "$OUTDIR/base.$backend.json" \
    "$OUTDIR/head.$backend.json" \
    "$@"; then
    overall_status=1
  fi
done
exit $overall_status
