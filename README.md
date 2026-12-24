# NiiVue Monorepo

Monorepo for the [NiiVue](https://github.com/niivue) ecosystem — browser-based medical image visualization.

## Packages

<table>
  <thead>
    <tr>
      <th width="260">Package</th>
      <th>Description</th>
      <th>npm</th>
    </tr>
  </thead>
  <tbody>
    <tr><td><a href="packages/niivue"><code>@niivue/niivue</code></a></td><td>Core WebGPU/WebGL2 medical image viewer</td><td><a href="https://www.npmjs.com/package/@niivue/niivue"><img src="https://img.shields.io/npm/v/@niivue/niivue/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-react"><code>@niivue/nvreact</code></a></td><td>React bindings for NiiVue</td><td><a href="https://www.npmjs.com/package/@niivue/nvreact"><img src="https://img.shields.io/npm/v/@niivue/nvreact/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/uikit"><code>@niivue/uikit</code></a></td><td>Canvas drawing primitives, measuring widgets (rulers, crosshairs, magnifier) and an on-canvas control layer (buttons, menus, sliders, text fields, dialogs), for NiiVue or a bare WebGL2/WebGPU canvas</td><td><a href="https://www.npmjs.com/package/@niivue/uikit"><img src="https://img.shields.io/npm/v/@niivue/uikit/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ohif"><code>@niivue/nv-ohif</code></a></td><td>NiiVue viewport extension for the OHIF Viewer</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ohif"><img src="https://img.shields.io/npm/v/@niivue/nv-ohif/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-web-component"><code>@niivue/nv-web-component</code></a></td><td>Lit-based Web Components for NiiVue</td><td><a href="https://www.npmjs.com/package/@niivue/nv-web-component"><img src="https://img.shields.io/npm/v/@niivue/nv-web-component/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ext-drawing"><code>@niivue/nv-ext-drawing</code></a></td><td>Drawing interpolation and segmentation tools</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ext-drawing"><img src="https://img.shields.io/npm/v/@niivue/nv-ext-drawing/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ext-image-processing"><code>@niivue/nv-ext-image-processing</code></a></td><td>Image processing (Otsu thresholding, haze removal, etc.)</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ext-image-processing"><img src="https://img.shields.io/npm/v/@niivue/nv-ext-image-processing/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ext-em"><code>@niivue/nv-ext-em</code></a></td><td>Electron microscopy formats: MRC/CCP4 maps, Gatan DM3/DM4 images and stacks of slices</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ext-em"><img src="https://img.shields.io/npm/v/@niivue/nv-ext-em/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ext-microscopy"><code>@niivue/nv-ext-microscopy</code></a></td><td>Microscope file formats: Nikon ND2, Zeiss CZI, Leica LIF and Olympus OIR stacks and time series, and multi-well plates</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ext-microscopy"><img src="https://img.shields.io/npm/v/@niivue/nv-ext-microscopy/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ext-save-html"><code>@niivue/nv-ext-save-html</code></a></td><td>Export a NiiVue scene as a self-contained HTML file</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ext-save-html"><img src="https://img.shields.io/npm/v/@niivue/nv-ext-save-html/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-ext-tile"><code>@niivue/nv-ext-tile</code></a></td><td>Tiled formats: <code>/tiff</code> streams tiled/pyramidal TIFF, OME-TIFF and SVS slides (geotiff-rs; JPEG 2000 via dcm2niix) by HTTP Range; <code>/dicom</code> opens DICOM-WSI folders, hosted manifests or DICOMweb series (JPEG 2000 / JPEG-LS via dcm2niix); <code>/zarr</code> loads or streams OME-Zarr volumes; <code>/url</code> reads Deep Zoom and IIIF images; <code>/open</code> opens any of these slides and FITS astronomy images</td><td><a href="https://www.npmjs.com/package/@niivue/nv-ext-tile"><img src="https://img.shields.io/npm/v/@niivue/nv-ext-tile/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/nv-mcp"><code>@niivue/nv-mcp</code></a></td><td>MCP server and page client so an agent can drive a NiiVue scene</td><td><a href="https://www.npmjs.com/package/@niivue/nv-mcp"><img src="https://img.shields.io/npm/v/@niivue/nv-mcp/next" alt="npm"></a></td></tr>
    <tr><td><a href="packages/niivue-web-bridge"><code>@niivue/web-bridge</code></a></td><td>Typed two-way JSON-envelope bridge between a NiiVue web view and a native (WKWebView) host</td><td>—</td></tr>
    <tr><td><a href="packages/niivue-swift"><code>NiiVueKit</code></a></td><td>Swift package (<code>BridgeCore</code> + <code>NiiVueKit</code>) pairing with <code>@niivue/web-bridge</code> to embed NiiVue in SwiftUI apps via <code>WKWebView</code></td><td>—</td></tr>
    <tr><td><a href="packages/dev-images"><code>@niivue/dev-images</code></a></td><td>Shared test volumes, meshes, and tractography files (Git LFS)</td><td>—</td></tr>
    <tr><td><a href="packages/dev-tooling"><code>@niivue/dev-tooling</code></a></td><td>Private: standalone-build check and dev process runner for workspace scripts</td><td>—</td></tr>
    <tr><td><a href="packages/demo-kit"><code>@niivue/demo-kit</code></a></td><td>Private: shared demo UI helpers and stylesheets</td><td>—</td></tr>
    <tr><td><a href="packages/ipyniivue"><code>ipyniivue</code></a></td><td>Jupyter widget wrapping NiiVue (anywidget) — Python wheel</td><td><a href="https://pypi.org/project/ipyniivue/"><img src="https://img.shields.io/pypi/v/ipyniivue" alt="PyPI"></a></td></tr>
  </tbody>
</table>

## Apps

<table>
  <thead>
    <tr>
      <th width="260">App</th>
      <th>Description</th>
    </tr>
  </thead>
  <tbody>
    <tr><td><a href="apps/demo-ext-drawing"><code>demo-ext-drawing</code></a></td><td>Demo app for the drawing extension</td></tr>
    <tr><td><a href="apps/demo-ext-image-processing"><code>demo-ext-image-processing</code></a></td><td>Demo app for the image processing extension</td></tr>
    <tr><td><a href="apps/demo-ext-em"><code>demo-ext-em</code></a></td><td>Protein maps and surfaces, a Gatan image, stacked slices and a streamed whole cell</td></tr>
    <tr><td><a href="apps/demo-ext-microscopy"><code>demo-ext-microscopy</code></a></td><td>Nikon ND2, Zeiss CZI, Leica LIF and Olympus OIR files: channels, time series, measurements; volume and 2D slide views</td></tr>
    <tr><td><a href="apps/demo-ext-save-html"><code>demo-ext-save-html</code></a></td><td>Demo app for the save-to-HTML extension</td></tr>
    <tr><td><a href="apps/demo-ext-fullstack"><code>demo-ext-fullstack</code></a></td><td>Fullstack demo wiring NiiVue to a Bun server that runs the <code>niimath</code> native binary</td></tr>
    <tr><td><a href="apps/demo-uikit"><code>demo-uikit</code></a></td><td>Demo pages for <code>@niivue/uikit</code> and NiiVue's uikit widgets</td></tr>
    <tr><td><a href="apps/demo-ext-tile"><code>demo-ext-tile</code></a></td><td>Pan/zoom a tiled TIFF / SVS, DICOM-WSI or OME-Zarr slide streamed by HTTP Range, a DICOMweb, Deep Zoom, IIIF or FITS image, or local files, via <code>@niivue/nv-ext-tile</code>; plus OME-Zarr pages (<code>ome.zarr.html</code>, <code>range.html</code>, <code>vox.block.pick.zarr.html</code>) and a multi-well plate viewer (<code>plate.html</code>)</td></tr>
    <tr><td><a href="apps/demo-mcp"><code>demo-mcp</code></a></td><td>Demo page and Bun server for the MCP package, drivable from Claude Code</td></tr>
    <tr><td><a href="apps/demo-nv-web-component"><code>demo-nv-web-component</code></a></td><td>Demo app for the Web Components package</td></tr>
    <tr><td><a href="apps/iiif-volumetric-server"><code>iiif-volumetric-server</code></a></td><td>IIIF Image API + Presentation API server for volumetric NIfTI and OME-Zarr fixtures</td></tr>
    <tr><td><a href="apps/iiif-volumetric-demo"><code>iiif-volumetric-demo</code></a></td><td>Browser demos for the IIIF volumetric server, including slices, volume sheets, fly-through, desktop, and OME-Zarr views</td></tr>
    <tr><td><a href="apps/medgfx"><code>medgfx</code></a></td><td>Native macOS/iOS SwiftUI app embedding NiiVue in a WebView</td></tr>
  </tbody>
</table>

## Getting Started

Use the hot-reloadable live demos for local development—they provide the fastest feedback loop while working on the project.

```bash
git clone git@github.com:niivue/mono.git
cd mono
bun install
bunx nx build niivue
git lfs install
git lfs pull
bun run dev
```

Core commands include

```bash
bun install                # Install all dependencies
bunx nx build <project>    # Build a single project (builds deps first)
bunx nx run-many -t build  # Build all projects
bunx nx run-many -t test   # Run all tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed setup, tooling, and development instructions.

## Releasing and Publishing

Packages are versioned and published using [Nx Release](https://nx.dev/features/manage-releases) via the Release GitHub workflow:

- **Release candidates** are published automatically on every push to `main`. Each merged PR that contains releasable conventional commits produces new `x.y.z-rc.N` versions on the npm `next` dist-tag.
- **Stable releases** are manual. Run the Release workflow from the Actions tab on `main` with the "release candidate" box unchecked to publish `x.y.z` versions on the npm `latest` dist-tag.

See the Releases section of [CONTRIBUTING.md](CONTRIBUTING.md) for details. To publish by hand instead, ensure you are logged in to npm (`npm login`) and have publish access to the `@niivue` scope:

```bash
# 1. Version — bumps package.json and updates workspace deps
#    Use --first-release if no git tags exist yet for the project
bunx nx release version <version> --projects=<project>

# 2. Changelog (optional) — generate from conventional commits
bunx nx release changelog <version> --projects=<project>

# 3. Build
bunx nx run-many -t build --projects=<project1>,<project2>

# 4. Publish — run from each package directory
#    bun publish resolves workspace:* dependencies automatically
cd packages/<project> && bun publish --tag next --access public
```

Use `--tag next` for prerelease versions (e.g. `1.0.0-rc.1`). Omit `--tag` for stable releases (defaults to `latest`). The `--access public` flag is required for scoped `@niivue/*` packages.

## GitHub Pages

Pushing to `main` automatically builds and deploys all examples and demo apps to GitHub Pages. To preview the site locally:

```bash
.github/build-pages.sh --serve   # build and serve at http://localhost:8080/
```
