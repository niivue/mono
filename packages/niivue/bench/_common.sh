# Shared helpers for bench/compare-to-main.sh and bench/report.sh.

ROOT=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
PKG="$ROOT/packages/niivue"

PORT="${BENCH_PORT:-4173}"
FRAMES="${BENCH_FRAMES:-200}"
COMPUTE_ITER="${BENCH_COMPUTE_ITER:-100}"
BACKENDS="${BENCH_BACKENDS:-webgpu webgl2}"

start_preview() {
  local pkg_dir="$1"
  local log_file="$2"
  local pid_file="$3"
  rm -f "$pid_file"
  (
    cd "$pkg_dir"
    bunx --bun vite preview \
      --config vite.config.examples.ts \
      --port "$PORT" \
      --strictPort \
      > "$log_file" 2>&1 &
    echo $! > "$pid_file"
  )
  for _ in $(seq 1 60); do
    if curl -sf "http://localhost:$PORT/examples/benchmark.html" > /dev/null; then
      return 0
    fi
    sleep 1
  done
  echo "[bench] vite preview did not become ready on :$PORT" >&2
  return 1
}

stop_preview() {
  local pid_file="$1"
  if [ -s "$pid_file" ]; then
    kill "$(cat "$pid_file")" 2>/dev/null || true
    : > "$pid_file"
  fi
}

run_bench_backend() {
  local pkg_dir="$1"
  local url_params="$2"
  local backend="$3"
  local out_json="$4"
  (
    cd "$pkg_dir"
    bun run bench \
      "http://localhost:$PORT/examples/benchmark.html?${url_params}&backend=${backend}" \
      "$out_json"
  )
}
