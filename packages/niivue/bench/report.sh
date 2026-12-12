#!/usr/bin/env bash
# Generate a self-contained HTML performance report in a headed browser window.
#
# Usage:
#   bun run bench:report              # writes ./perf-report.html
#   bun run bench:report custom.html  # custom output path
set -euo pipefail

# Force headed mode for real-GPU rendering fidelity.
export BENCH_HEADED=1

# shellcheck source=_common.sh
source "$(dirname "$0")/_common.sh"

OUT_HTML="${1:-$PKG/perf-report.html}"
case "$OUT_HTML" in
  /*) ;;
  *) OUT_HTML="$PWD/$OUT_HTML" ;;
esac

OUTDIR=$(mktemp -d)
PIDFILE=$(mktemp)

cleanup() {
  stop_preview "$PIDFILE"
  rm -rf "$OUTDIR" "$PIDFILE"
}
trap cleanup EXIT

URL_PARAMS_BASE="autorun=1&renderer=1&compute=1&sweeps=0&tract=0&paced=1&frames=${FRAMES}&computeIter=${COMPUTE_ITER}"

echo "[report] building examples"
(cd "$PKG" && bun run build:examples)

echo "[report] starting vite preview on :$PORT"
start_preview "$PKG" "$OUTDIR/preview.log" "$PIDFILE"

INPUT_FILES=()
for backend in $BACKENDS; do
  out="$OUTDIR/$backend.json"
  echo
  echo "--- bench: $backend ---"
  run_bench_backend "$PKG" "$URL_PARAMS_BASE" "$backend" "$out"
  INPUT_FILES+=("$out")
done

stop_preview "$PIDFILE"

echo
echo "[report] generating $OUT_HTML"
bun run "$PKG/bench/build-report.ts" "$OUT_HTML" "${INPUT_FILES[@]}"

echo "[report] done: $OUT_HTML"
