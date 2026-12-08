# iiif-volumetric-server

Proof-of-concept IIIF server for NIfTI and other volumetric formats. Implements the IIIF Presentation 4.0 alpha (draft 3D) spec and IIIF Image API 3.0 for 2D slice tiles, plus volume bytestream endpoints (NIfTI/RAW/RLE) and an occupancy grid for sparse subvolume prefetch.

## Quick start

Run these commands from the repo root.

For the NIfTI-backed demos:

```bash
bun install
git lfs install
git lfs pull
bunx nx build niivue
bunx nx run iiif-volumetric-server:fetch-fixtures
bunx nx dev iiif-volumetric-server
```

In a second terminal:

```bash
bunx nx dev iiif-volumetric-demo
```

Then open `http://127.0.0.1:8087/index.html`. The server listens on
`http://127.0.0.1:8080`; the demo app proxies `/api`, `/iiif`, and
`/volumes` to that server.

For the OME-Zarr demo, fetch an OME-Zarr fixture before starting or
restart the server after fetching so the registry sees the new files:

```bash
bunx nx run iiif-volumetric-server:fetch-omezarr
bunx nx dev iiif-volumetric-server
```

Then visit `http://127.0.0.1:8087/omezarr.html`. The page prefers
`pawpawsaurus.ome.zarr` when that fixture exists; the tracked
`fetch-omezarr` script downloads `fibsem-uint8.zarr`, so a fresh
checkout falls back to that volume. You can also open it directly with
`http://127.0.0.1:8087/omezarr.html?id=fibsem-uint8.zarr`.

## Demo pages

The browser UI lives in [`../iiif-volumetric-demo`](../iiif-volumetric-demo).
Use the shared nav in the header, or open pages directly:

- `http://127.0.0.1:8087/index.html` — 2D IIIF slices plus a 3D volume render.
- `http://127.0.0.1:8087/sheet.html` — 3x3 sheet of independent volumes.
- `http://127.0.0.1:8087/osd-volume-desktop.html` — deep-zoom 2D desktop with a selected 3D volume.
- `http://127.0.0.1:8087/omezarr.html` — OME-Zarr pyramid and subvolume streaming demo.

Add `?backend=webgpu` or `?backend=webgl2` on NiiVue pages to pick the
renderer. WebGL2 is the default.

## Layout

- `src/adapters/` — per-format readers (NIfTI, NRRD, OME-Zarr, DICOM,
  Allen JSON + PNG atlas).
- `src/iiif/` — IIIF Image API + Presentation API document builders.
- `src/routes/` — Express route modules.
- `src/util/` — encoders (PNG, RLE, NIfTI), occupancy/downsample helpers.
- `src/registry.ts` — volume discovery + cache.
- `src/server.ts` — Express app bootstrap.
- `scripts/fetch-fixtures.ts` — downloads OpenNeuro fixture data into `fixtures/`.

## Fixtures

Fixture volumes are **not** committed.

The demo app also serves shared meshes and the `chris_t1.nii.gz`
headline volume from `@niivue/dev-images`, which is Git LFS-backed.
Run `git lfs install && git lfs pull` once after cloning so those files
are real binaries instead of pointer files.

- `bunx nx run iiif-volumetric-server:fetch-fixtures` downloads a small
  OpenNeuro NIfTI sample set into `fixtures/`.
- `bunx nx run iiif-volumetric-server:fetch-omezarr` downloads the
  default FIB-SEM OME-Zarr sample into `fixtures/omezarr/`.
- `bunx nx run iiif-volumetric-server:fetch-allen` downloads an Allen
  JSON + PNG atlas dataset (32-channel microscopy, ~2.5 MB) into
  `fixtures/allen/`, by default from the copy in
  [niivue-demo-images-lfs](https://github.com/niivue/niivue-demo-images-lfs/tree/main/Allen/IMSC)
  (Allen Institute noncommercial terms, see the LICENSE there).

To customise the NIfTI dataset, OME-Zarr level, or atlas URL, run the
scripts from `apps/iiif-volumetric-server`:

```bash
bun scripts/fetch-fixtures.ts --dataset=ds002336 --max=10
bun scripts/fetch-omezarr.ts --level=s3 --max-mb=4000
bun scripts/fetch-allen.ts --url=https://host/path/foo_atlas.json
```

Restart the server after adding fixtures; the volume registry is built
when the server starts.

## Neuroglancer Precomputed

`to-precomputed` turns a 2D image (JPEG, PNG, TIFF) into an unsharded
Precomputed pyramid (uint8, 3 channels, 512 px JPEG chunks) under
`fixtures/precomputed/<name>`, served with CORS at `/precomputed/<name>`:

```bash
bunx nx run iiif-volumetric-server:to-precomputed --args="path/to/carina.jpg"
```

libvips (through `sharp`) streams the pyramid, so a 1.3 gigapixel JPEG
converts in about 12 s. Rerunning over an existing output needs
`--replace`. Open it with `fetchPrecomputedChunkedSource`
(`@niivue/nv-ext-tile/precomputed`) and `rgb: true`. The `carina` dataset of
`precomputed.html` in `apps/demo-ext-tile` reads a copy hosted in
[niivue-demo-images](https://github.com/niivue/niivue-demo-images)
(`precomputed/carina`, quality 80); paste `http://127.0.0.1:8080/precomputed/carina`
into its Source field to read the local one.

The Deep Zoom pyramid libvips writes stays beside it as `<name>.dzi` +
`<name>_files` (the Precomputed chunks are hardlinks to its tiles, so it costs
no extra disk). NVSlide opens it directly, with the UIKit minimap, in the
`apps/demo-ext-tile` index page:
`?url=http://127.0.0.1:8080/precomputed/carina.dzi`.

## Multi-channel sources

An Allen atlas or an OME-Zarr with a `c` axis holds several independent
image channels. The registry splits those into **one entry per channel**
(`<source>_<channelName>`, e.g. `COMP_crop_M1-M2_DNA_raw`), so every
route — IIIF Image, manifests, raw NIfTI, occupancy — works per channel
with no channel parameter anywhere. Each entry reports its origin as
`channel` / `channelName` in `/api`, plus `dataset` — the id the source
would have had if it were single-channel, shared by all of its channels.
Group by `dataset`; ids cannot be split back apart reliably, since a
channel name may itself contain an underscore.

Channel names come from the atlas sidecar's `channel_names` or the
OME-Zarr `omero.channels[].label`, falling back to `c<index>`. A source
with no channel axis (or one of length 1) stays a single entry under its
plain name.
