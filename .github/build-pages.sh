#!/usr/bin/env bash
# Build the GitHub Pages site locally for testing or in CI.
#
# Usage:
#   .github/build-pages.sh          # build into _site/
#   .github/build-pages.sh --serve  # build then start a local server
#
# The site is published at https://niivue.com/. BASE_PATH sets the URL prefix
# (default: /).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

BASE_PATH="${BASE_PATH:-/}"

# Ensure BASE_PATH ends with /
[[ "$BASE_PATH" == */ ]] || BASE_PATH="${BASE_PATH}/"

echo "==> Building with BASE_PATH=$BASE_PATH"

# Demo apps to include (folder names under apps/; the niivue dev server reads
# the same list). bash 3.2 (macOS) has no mapfile.
APPS=()
while IFS= read -r app || [[ -n "$app" ]]; do APPS+=("$app"); done < .github/pages/apps.txt

STREAMING_ASSET_BASE="https://data.niivue.com/streaming/"

# 1. Build the niivue library (required by all apps)
echo "==> Building niivue library"
bunx nx build niivue

# 2. Build demo apps (each gets its own sub-path)
for app in "${APPS[@]}"; do
  echo "==> Building $app"
  VITE_BASE="${BASE_PATH}${app}/" VITE_IMAGES_BASE="$BASE_PATH" \
    VITE_STREAMING_ASSET_BASE="$STREAMING_ASSET_BASE" \
    VITE_OMEZARR_ASSET_BASE="https://ome-zarr-scivis.s3.amazonaws.com/v0.5/96x2/" \
    bunx nx build "$app"
done

# 3. Build the docs site.
# Its demos fetch volumes and embed example pages from this same deployment.
echo "==> Building docs site"
DOCS_BASE_URL="${BASE_PATH}docs/" \
  DOCS_EXAMPLES_BASE="https://niivue.com${BASE_PATH}" \
  bunx nx build docs-site

# 4. Build niivue examples
echo "==> Building niivue examples"
rm -rf packages/niivue/dist-examples
(cd packages/niivue \
  && bun run codegen:assets \
  && bun run gen-fixtures \
  && DEV_IMAGES_EMIT=1 VITE_BASE="$BASE_PATH" \
    bunx --bun vite build --config vite.config.examples.ts --mode production)

# 5. Assemble site
# GitHub Pages (actions/deploy-pages) maps the artifact root to BASE_PATH,
# so files go directly into _site/ — no subdirectory nesting needed.

echo "==> Assembling _site/"
rm -rf _site
mkdir -p _site

# Examples build forms the site root (includes shared dev-images)
cp -r packages/niivue/dist-examples/* _site/

# Landing page
cp .github/pages/index.html _site/index.html

# Each demo app in its own subfolder
for app in "${APPS[@]}"; do
  mkdir -p "_site/$app"
  cp -r "apps/$app/dist/"* "_site/$app/"
done

# Moved pages: keep old links working (query and hash kept).
redirect() {
  mkdir -p "$(dirname "_site/$1")"
  echo "<!doctype html><script>location.replace(\"$2\"+location.search+location.hash)</script>" > "_site/$1"
}
redirect demo-ext-wsi/index.html ../demo-ext-tile/
redirect examples/slides.html ../demo-ext-tile/index.html
for page in ome.zarr range vox.block.pick.zarr; do
  redirect "examples/$page.html" "../demo-ext-tile/$page.html"
done
for page in index buttons volume subvolume standalone; do
  redirect "uikit/$page.html" "../demo-uikit/$page.html"
done
# The uikit slide pages were retired: demo-ext-tile and slide3d.html cover them.
for dir in uikit demo-uikit; do
  redirect "$dir/slide-wsi.html" ../demo-ext-tile/index.html
  redirect "$dir/slide.html" ../examples/slide3d.html
done
# The calipers page was retired: volume.html shows the same ruler.
redirect uikit/calipers.html ../demo-uikit/volume.html
redirect demo-uikit/calipers.html volume.html
# The magic wand page merged into drawing.html.
redirect demo-ext-drawing/magic-wand.html drawing.html

# Documentation site
mkdir -p _site/docs
cp -r apps/docs/dist/* _site/docs/
# Agents look for llms.txt at the project root too; its links are absolute.
cp apps/docs/dist/llms.txt _site/llms.txt

echo "==> Done. Site is in _site/ ($(du -sh _site | cut -f1))"

# Optional: serve locally with the correct base path
if [[ "${1:-}" == "--serve" ]]; then
  echo "==> Serving at http://localhost:8080${BASE_PATH}"
  # Nest _site/ under the base path so local preview matches production URLs
  SERVE_DIR=$(mktemp -d)
  SUB_DIR="${BASE_PATH#/}"
  SUB_DIR="${SUB_DIR%/}"
  if [[ -n "$SUB_DIR" ]]; then
    mkdir -p "$SERVE_DIR/$SUB_DIR"
    cp -r _site/* "$SERVE_DIR/$SUB_DIR/"
  else
    cp -r _site/* "$SERVE_DIR/"
  fi
  bunx http-server "$SERVE_DIR" -p 8080 --cors -c-1
fi
