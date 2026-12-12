# DICOM Whole-Slide Imaging (WSI) rendering

How a gigapixel pathology slide stored as DICOM is served and rendered by the
same machinery that handles OME-Zarr. The server side and the browser deep-zoom
viewer are both implemented and verified, including chunked RGB streaming of the
2.66-gigapixel base level (see sections 3 and 6).

---

## 1. Strategy in one line

A WSI is a 2D multi-resolution image, so model each pyramid level as a
**depth-1 RGB volume** `[W, H, 1]` (`dtype: 'rgb24'`). Then the OME-Zarr
pyramid + bbox-subvolume streaming path (`probeLevels` / `loadLevel` /
`loadSubvolume`, LRU chunk residency, coarse-first LOD) serves whole slides
**unchanged** — no new server route and no new render path.

---

## 2. What a DICOM WSI series actually is

A series is a set of multi-frame instances, one instance per pyramid level,
plus ancillary images. Ground truth from the tracked CPTAC-BRCA fixture
(`fetch-dicom-wsi` default series `37cb2625`, ~487 MB):

| Instance role | Total matrix (W×H) | Tiles | Codec |
| --- | --- | ---: | --- |
| VOLUME (L0 base) | 53783 × 49534 (2.66 GP) | 46575 | JPEG baseline |
| VOLUME (L1) | 13445 × 12383 | 2964 | JPEG baseline |
| VOLUME (L2) | 3361 × 3095 | 195 | JPEG baseline |
| VOLUME (L3) | 1680 × 1547 | 49 | JPEG baseline |
| LABEL / OVERVIEW / THUMBNAIL | small | 1 | uncompressed |

Key DICOM tags (all read before PixelData, so a header-only chunk read probes
even the 422 MB base instance):

- `TotalPixelMatrixColumns/Rows` (0048,0006 / 0048,0007) — level size in px.
- `Columns/Rows` (0028,0011 / 0028,0010) — tile size (240×240 here).
- `NumberOfFrames` (0028,0008) — tile count.
- `DimensionOrganizationType` (0020,9311) = **TILED_FULL** — implicit raster
  tile order, **column index fastest then row**, so a tile's frame index is
  pure arithmetic; no Per-Frame Functional Groups read needed.
- `PhotometricInterpretation` (0028,0004) — authoritative color space.
- `TransferSyntaxUID` (0002,0010) — drives codec / encapsulation detection.

The TILED_FULL invariant (verified against all 4 levels in
`dicomWsi.test.ts`): `tilesAcross = ceil(W / tileW)`,
`tilesDown = ceil(H / tileH)`, `tilesAcross * tilesDown == NumberOfFrames`,
and `frame(col, row) = row * tilesAcross + col`.

That invariant holds only for **one optical path and one focal plane**. TILED_FULL
frames run through every column × row for each plane and path in turn, so a
multi-channel or multi-depth level has `paths × planes` times as many frames, and
laying them out as one grid puts tiles in the wrong places. nv-ext-tile's index (used by `scripts/build-manifest.ts`, the IIIF server route and nv-ohif) therefore makes one slide per path and plane, and its manifests state `opticalPaths: 1`, `focalPlanes: 1` and the slide's own `frames`. Other producers should copy `NumberOfFrames`, `NumberOfOpticalPaths` (0048,0302) and `TotalPixelMatrixFocalPlanes` (0048,0303), leaving absent tags unset. NVSlide (`assertSingleSlidePlane`) then refuses any `dicom-wsi*` level unless:
- an absent tag is inferred as 1 only when `frames` equals the grid
- `frames == grid × paths × planes`
- both are 1

Unknown is never treated as 1.

**Sparse levels (TILED_SPARSE).** Frames are placed by per-frame position, so the frame
count says nothing about paths or planes: a level with `sparse: true` must state
`opticalPaths: 1` and `focalPlanes: 1`, or NVSlide refuses it.
- `tiles` is row-major `columns × rows`, with `null` for a hole.
- A sparse level may instead list only its present tiles. NVSlide places them by `x`, `y`
  (listing order is not trusted; off-grid and duplicate tiles are dropped) into a copy;
  the caller's manifest is not changed.
- Holes are skipped: nothing is fetched or drawn, as in OpenSlide.
- A level grid over 2^22 tiles is refused (as nv-ext-tile's index refuses one), for any manifest, before anything is allocated.
- A tile's `fileUrl` overrides the level's, for a level split across files (a concatenation).

Producers: nv-ext-tile/dicom's `DicomWsiSource` (local folders) and `manifestFromIndex` (hosted
`dicom-wsi-range-v1`); see `packages/nv-ext-tile/README.md`. Both need a core with sparse levels
and per-tile `fileUrl` (nv-ext-tile's peer floor). Their index places TILED_FULL frames
in implicit order unless per-frame positions are given.
Hosted v1 manifests carry 1-based tile `frame` numbers (informational) and no longer include
`description`, `fileName`, `fileSize` or per-level `spacingMM`; `pixelSpacingMM` is top-level.

**Orientation: DICOM row 0 is the top.** DICOM-WSI manifests use `displayYAxis: 'down'`, as TIFF/SVS and DZI do, so a slide displays as OpenSlide and other viewers show it. Manifests made before 2026-11-05 said `'up'` and displayed vertically flipped.
**ICC colour management.** Manifests record the optical path's ICC profile (`OpticalPathSequence` > `ICCProfile`) as `iccProfile`: a byte range in the level-0 file (nv-ext-tile/dicom and its `build-manifest.ts`, the IIIF server route), plus `colorSpace` when stated. A DICOMweb slide (nv-ohif, nv-ext-tile `DicomWebWsiSource`) has an empty URL: a saved scene holds the manifest, and the URL may carry a token.
- NVSlide asks its source for the profile bytes (`SlideTileSource.fetchIccProfile`). The default source reads the manifest's byte range or URL; nv-ohif's (`DicomWebWsiSource`) reads it inline or from bulk data.
- The registered transform (`NVSlide.registerIccTransform`, before slides are opened) bakes the profile into an n^3 RGBA8 sRGB table of any size. nv-ext-tile/dicom registers @niivue/dcm2niix's LittleCMS (perceptual intent, 33^3); the core ships no colour engine.
- The slide and slide-plane shaders apply the table once per pixel, after decoding and windowing, for every codec.
- `colorManagement` (option and property, default on) switches the table off without re-decoding. No table applies, and the shader skips the lookup, for: no profile; a `colorSpace` of `SRGB`; a `MONOCHROME*` slide (its window is the display mapping, so its profile is never fetched); no transform; or a profile the transform rejects.
- Slides without a table use a shader variant with no lookup: the 3D fetch costs about 45% of a full-canvas draw in SwiftShader.
- Why not the browser's colour engine: Chrome's skcms disagrees with LittleCMS and ColorSync on scanner LUT profiles. Measured on a 17^3 grid: Chrome turns Leica's white glass grey 188, where LittleCMS keeps it white; all three engines agree on matrix profiles such as Hamamatsu's.
- Effect on corpus profiles: none for sRGB and 3DHISTECH's sRGB-appearance profile; moderate for Aperio ScanScope and Leica; large for Hamamatsu's linear-light profile (grey 128 shows as 188).

**JPEG 2000 colour follows the codestream.** With MCT (ICT/RCT) the codec has already
produced RGB, so a `YBR_ICT`/`YBR_RCT` label must not trigger a second conversion
(OpenSlide 4.0.0 does, and renders those slides magenta). Without MCT, `YBR_FULL[_422]`
is converted after decoding, with subsampled chroma repeated. NVSlide passes each
level (and so its `photometric`) to the registered `image/jp2` decoder; nv-ext-tile's
`registerDcm2niixDecoders` and nv-ohif use `@niivue/dcm2niix`'s `createFrameDecoder`.

**JPEG-LS and monochrome.** JPEG-LS (`.4.80`/`.4.81`) levels use the `image/jls` codec, decoded
by the same dcm2niix pool. Samples are 8-16-bit unsigned; manifests carry DICOM `bitsStored`.
- Colour above 8 bits is scaled to 8 by `round(v * 255 / (2^bitsStored - 1))`.
- Monochrome tiles are decoded to samples, not RGBA. NVSlide windows them with one
  `{ calMin, calMax }` for the whole slide (`slide.setChannel(0, { calMin, calMax })`; default `0..2^bitsStored - 1`),
  inverts MONOCHROME1 after windowing, and keeps only the samples (2 bytes per pixel at
  16 bits): the renderers window them on the GPU, so a new window re-renders cached tiles
  without re-decoding or re-uploading.
  A decoder that returns only a bitmap (the browser's baseline JPEG) is read back to 8-bit
  samples for monochrome levels, so monochrome JPEG windows and inverts the same way. The
  read-back needs a 2D OffscreenCanvas (without one, Safari < 16.4, such tiles show
  unwindowed), and anti-fingerprinting browsers may perturb it by about 1 grey level.
- nv-mcp: `set_slide` sets a slide plane channel's window (`cal_min`, `cal_max`) through
  the controller's `setSlideChannel` (read back with `slideChannels`); `color_management`
  toggles the ICC table through `setSlideColorManagement` (read back with
  `slideColorManagement`).
- demo-ext-tile's channel panel sets the window of monochrome slides; in OHIF,
  `niivueSetWindowLevel` sets it.

**Uncompressed (native) tiles.** Explicit VR Little Endian levels of unsigned 8-bit or
9-16-bit-in-16 monochrome, or interleaved 8-bit RGB, need no codec: they are `raw-gray` /
`raw-rgb` (`nativeCodec` in nv-ext-tile's `dicomIndex.ts`). Other native layouts (planar
RGB, 16-bit RGB, signed) are skipped as `uncompressed`. Over DICOMweb (PR #906)
`DicomWebWsiSource` requests a native frame as `application/octet-stream` with its
transfer syntax named, and refuses one that is not the exact frame size (plus DICOM's pad
byte). The metadata must state the syntax, as raw bytes cannot be sniffed; when
`AvailableTransferSyntaxUID` lists several, one a codec reads wins, then native.

---

## 3. Server implementation (done)

`apps/iiif-volumetric-server/src/adapters/`

- **`dicomWsi.ts`** — pure, unit-tested: tag keys, `readInstanceMeta`,
  `buildPyramid` (keep VOLUME tiers, sort highest-resolution first, number
  0..N), tile geometry (`tilesAcross` / `frameIndexForTile` /
  `tileRangeForBbox`), `isEncapsulatedTransferSyntax`, `jpegColorTransform`.
- **`dicom.ts`** — the `VolumeAdapter`: `dicom-parser` for encapsulated
  per-frame extraction (`createJPEGBasicOffsetTable` +
  `readEncapsulatedImageFrame`), `jpeg-js` for baseline decode, per-level
  caching of the parsed dataset + basic offset table.
  - `probe` / `probeLevels` — `[W, H, 1]` shapes, header-only.
  - `loadLevel(i)` — decode every tile of a coarse tier into one rgb24
    volume; capped at `MAX_WHOLE_LEVEL_BYTES` (768 MB) so the base tier is
    never materialised whole.
  - `loadSubvolume(i, bbox)` — `tileRangeForBbox` → decode only the covering
    frames → `blitTile` crops/composites them into the requested slab. This
    is the deep-zoom path for L0/L1.

### Two non-obvious correctness points (both cost real debugging)

1. **Encapsulation must come from `TransferSyntaxUID`, not the PixelData
   element.** The header-only metadata read stops *before* PixelData, so
   inferring "compressed" from the pixel element's length is wrong and silently
   sends JPEG bytes down the uncompressed path → pure noise. Detect from the
   transfer syntax (JPEG family `1.2.840.10008.1.2.4.*`, RLE `...1.2.5`).
2. **The JPEG color transform must follow `PhotometricInterpretation`.** These
   CPTAC frames are `RGB` but carry an Adobe APP14 marker that tricks jpeg-js
   into a YCbCr→RGB transform → green cast. Force `colorTransform: false` for
   `RGB`; `true` for any `YBR_*`.

### Verified end to end (against the fixture)

- `/api` surfaces `cptac-brca_dicom` as `dicom-wsi`, `rgb24`, base
  `53783×49534×1`, 4 levels.
- `raw.nii.gz?level=3` → correct H&E thumbnail of the whole slide.
- `raw.nii.gz?level=0&bbox=...` → a 2048-cube of cellular detail (nuclei,
  adipocytes, stroma) pulled from the 2.66 GP base in tens of ms.

---

## 4. Download + registration

```sh
bun apps/iiif-volumetric-server/scripts/fetch-dicom-wsi.ts \
  --series=<SeriesInstanceUID> --name=<slug>
```

Defaults to the CPTAC-BRCA pyramid above. Pulls from the public NCI Imaging
Data Commons (`idc-open-data` S3); the series UUID is the bucket prefix. The
script drops a top-level symlink `fixtures/<slug>_dicom -> dicom-wsi/<slug>_dicom`
because the registry scan only reads the top level (mirrors how the OME-Zarr
fixtures are surfaced). Grab other series UUIDs from
<https://portal.imaging.datacommons.cancer.gov/>; thousands of SM (slide
microscopy) series exist across `cptac_*`, `tcga_*`, `htan_*`, `cmb_*`, `gtex`.

---

## 5. Why depth-1 RGB volume (vs a dedicated 2D deep-zoom viewer)

- `VolumeHandle` already has an `rgb24` dtype and the streaming endpoints
  already speak levels + bbox — zero new server surface.
- The client already has coarse-first LOD, chunk residency, and the exploded
  view. A slide is just a volume that happens to be one voxel deep.
- The natural WSI view is the **2D axial slice** (= the slide face) with
  pan/zoom driving LOD — exactly the pathology deep-zoom UX, reusing the slice
  path rather than the 3D ray-march.

---

## 6. Browser viewer (done) — `wsi.html`

`apps/iiif-volumetric-demo/wsi.html` + `src/wsi.ts` is a deep-zoom slide
viewer built on niivue's RGB volume support — a single texture for the
whole-slide overview, a chunked RGB **streaming window** for deep zoom:

- niivue loads each level as a depth-1 `rgb24` volume (datatype 128 → uploaded
  straight to `rgba8unorm` via `rgba2Texture`) drawn as a 2D axial slice — the
  slide face. Verified that niivue accepts `[W,H,1]` RGB volumes for both a
  whole coarse level and a bbox subvolume.
- **Smooth OpenSeadragon-style zoom/pan**: the view is tracked as a viewport
  over the slide — a centre and a span, both in base-level pixels — which the
  wheel (centred zoom) and drag (pan) handlers own directly, re-aiming niivue's
  2D pan/zoom (`pan2Dxyzmm`) each frame via `setNiivueView`. We drive it
  ourselves rather than using niivue's built-in wheel zoom because that anchors
  on the crosshair and, for a window volume whose mm origin isn't at its centre,
  drifts the view — so `primaryDragMode` is `none` and the viewport state is
  authoritative (no mm round-trip, no drift).
- **Auto-LOD with a margin window**: a window `MARGIN`× larger than the viewport
  is loaded, so small zooms/pans stay within the texture. A debounced settle
  pass swaps the pyramid level (and reloads the window, scale-matched and
  recentred so the framing is preserved) only when a texel would grow past
  `TEXEL_BLUR` / shrink below `TEXEL_WASTE` screen pixels, or the view nears the
  window edge — picking the level whose pixels are ~1:1 with the screen. The
  dead-band stops levels thrashing during a continuous zoom.
- **Whole-slide overview**: the coarsest level fits one texture and loads whole.
- **Deep zoom**: finer levels exceed the 2048 texture limit, so the viewer
  streams a chunked window of the level and uploads only the on-screen tiles
  (see "Chunked RGB streaming" below) — the 2.66-gigapixel base level is never
  materialised.
- Controls: scroll to zoom (centred), drag to pan, a log-scaled zoom slider, a
  level dropdown, double-click / "zoom in" to dive at centre, a "whole slide"
  reset, and a minimap with a viewport box and click-to-jump. Navigation math
  (level pick with the texture-fit guard, margin-window placement,
  viewport→niivue mapping) is in `wsi.ts`.
- **Axial Y orientation**: the window NIfTI carries no affine, so niivue orients
  it by pixdim — `frac2mm` Y is **positive** and the view is **not**
  radiological, i.e. axial is **+Y up** (data row 0 at the bottom). The IIIF
  thumbnail used by the minimap has row 0 at the top, so the minimap is flipped
  `scaleY(-1)` to match, the minimap click inverts Y, and the drag-pan adds
  `+dy` on Y (it subtracts `dx` on X, which is not flipped).

### Chunked RGB streaming — niivue support landed

niivue's **chunked** orient path now accepts RGB/RGBA color. Color sources skip
the orient/colormap shader and upload their chunk bytes straight into an RGBA8
texture via the per-chunk `chunkRGBA` + `rgba2TextureChunk` (WebGL2) /
`writeTexture` (WebGPU) bypass — the chunked analogue of the single-texture
`rgba2Texture`. The shared `chunkRGBA` helper (RGB24→RGBA8 expand, RGBA32
pass-through) lives in `volume/orientChunked.ts` and is unit-tested; per-chunk
residency already counts RGBA8 + gradient (8 bytes/voxel). Verified end to end:
loading the WSI L2 (3361×3095, dt 128) tiles into 4 chunks and uploads without
the old "RGB not supported" throw.

**Demo wiring (done):** both viewers now stream the WSI as chunked RGB.

- `omezarr.html` lists and streams `dicom-wsi` volumes through the same
  multiscale + bbox pipeline; the 3D render tile's frustum cull bounds streaming
  to the viewport.
- `wsi.html` (the 2D OSD viewer) loads the LOD-selected level as a chunked RGB
  **streaming window** (`createStreamingRGBVolume`): `img` is null and a
  `chunkSource` fetches tiles via `raw.bin`. The new **2D-slice viewport cull**
  (`requestVisibleChunksInView`, both backends) intersects the slice-crossing
  set with the tile's ortho frustum, so only on-screen tiles stream. Verified: a
  base-level (53783×49534) view fetches ~6 tiles, not the whole level. The
  window is bounded to niivue's 256-chunk-per-volume cap and reloads only on a
  pan to its edge or a zoom-level swap. Visible tiles are requested
  **centre-first, spiralling outward** (`orderByViewCenter`, both backends), so
  the middle of what you are looking at sharpens first.
- The streaming volume's `url`/`name` (niivue's per-volume chunk-cache key)
  encodes the window rect, and mid-drag window reloads are suppressed — without
  both, a pan to a new window of the same level reuses the old window's chunks
  and the view **snaps back** to where the pan started.

### Other nice-to-haves

- Surface the LABEL / OVERVIEW ancillary images (currently dropped from the
  pyramid) as a slide thumbnail.
- Lazy per-frame range reads of the base instance instead of buffering all
  422 MB into the per-level cache.
- WSI `PixelSpacing` is often absent (then `[1,1]`, square pixels). If a slide
  carries real spacing, confirm coarse-level spacing scales so levels register.

---

## 7. niivue integration contract (no niivue changes)

The OSD-style WSI navigation required **zero changes to niivue source** — it is
entirely demo code (`apps/iiif-volumetric-demo/src/wsi.ts`) driving niivue's
existing public API. This section pins down exactly which niivue behaviours the
viewer depends on, so a future niivue change that breaks one is recognised as
breaking WSI navigation.

### API surface the viewer relies on

| niivue API | How the WSI viewer uses it |
| --- | --- |
| `new NiiVue({ primaryDragMode: DRAG_MODE.none, backend })` | Disables niivue's own drag/zoom so the viewer fully owns pan/zoom (see the quirk below). |
| `nv.loadVolumes([{ url }])` | Loads each pyramid level / window — an `rgb24` NIfTI from the server — as an ordinary volume. |
| RGB volume support (`datatypeCode` 128 → `rgba8unorm` via `rgba2Texture`) | A WSI level is a depth-1 **RGB** volume; niivue uploads it straight to an RGBA8 texture (`wgpu/orient.ts` / `gl/orientOverlay.ts`), no colormap. |
| Depth-1 volume + `nv.sliceType = SLICE_TYPE.AXIAL` | A `[W, H, 1]` volume's axial slice **is** the slide face. |
| `nv.pan2Dxyzmm` (`vec4` `[panX_mm, panY_mm, panZ_mm, zoom]`) | The viewer writes this every frame to aim the 2D view; it is the entire camera. |
| `nv.drawScene()` | Repaint after the viewer changes `pan2Dxyzmm`. |

### The 2D ortho contract we invert

`setNiivueView()` depends on the exact 2D-ortho math in
`math/NVTransforms.ts:calculateMvpMatrix2D` (and the pan mapping in
`view/NVSliceLayout.ts:slicePanUV`):

- **visible width** on screen = `volumeWidthMM / zoom`
- **screen-centre** (mm) = `volumeCentreMM - panU`

Expressed relative to the volume centre (which maps to the window centre
regardless of the affine origin), that inverts to the `setNiivueView` /
viewport formulas in `wsi.ts`. WSI volumes carry spacing `[1,1,1]`, so
`base-px-per-mm = level downsample factor`. If niivue's 2D pan/zoom convention
changes, these formulas must change with it.

### The quirk we used to work around (fixed upstream)

niivue's built-in 2D **wheel zoom anchors on the crosshair**
(`control/interactions.ts`, the `isPanZoomMode` branch). It used to compensate
with `pan2Dxyzmm[i] += (zoom - newZoom) * scene2mm(crosshairPos)[i]`, which is
wrong twice over: the ortho window scales about the extent CENTRE, not the world
origin, and holding a point across a zoom change takes a RATIO of the two zooms,
not their difference. For a volume whose mm origin is not at its centre — which
our server-built window volumes are — the view **drifted toward a corner** as you
zoomed. That is now fixed (issue #68): the branch calls
`NVTransforms.zoomPan2DAbout`, the exact inverse of `calculateMvpMatrix2D`'s
window, and the crosshair holds still on any volume. An opt-in
`wheelZoomAnchor: 'pointer'` (default `'crosshair'`, unchanged) can instead
anchor the wheel zoom at the pointer, OpenSeadragon-style.

The viewer is unaffected either way. It sets `primaryDragMode: none`, which
disables that branch outright, and drives a **centred** wheel zoom and a drag pan
itself, writing `pan2Dxyzmm` directly. Keep it that way: OSD owns the navigation
state, so the built-in handler must stay out of it regardless of how it anchors.

### Streaming path — the niivue features it added

The OSD *navigation* above is zero-niivue-change, but the chunked **streaming**
the viewer now uses (§6) did extend niivue — all landed, on both backends:

- **RGB/RGBA chunks**: the chunked orient path uploads color straight to RGBA8
  via `chunkRGBA` (`gl/orientChunked.ts` / `wgpu/orientChunked.ts`), so a WSI
  level can be a chunked RGB volume fed by a tile-fetching `chunkSource`.
- **2D-slice viewport cull** (`requestVisibleChunksInView`): the slice-crossing
  set is intersected with the tile's ortho frustum, so only on-screen tiles
  stream — the 2.66-gigapixel base pans at full resolution fetching ~6 tiles.
- **Centre-first chunk order** (`orderByViewCenter`): visible tiles are requested
  nearest-the-view-centre first, spiralling outward, so the middle sharpens
  first.

`wsi.html` drives all three through a chunked RGB streaming window — see §6. The
remaining nice-to-haves are listed there (ancillary thumbnails, lazy base-frame
reads, real `PixelSpacing`).

---

## 8. Files

| File | Role |
| --- | --- |
| `apps/iiif-volumetric-server/src/adapters/dicomWsi.ts` | pure WSI metadata + tile geometry |
| `apps/iiif-volumetric-server/src/adapters/dicomWsi.test.ts` | unit tests (ground-truth pyramid + tile math) |
| `apps/iiif-volumetric-server/src/adapters/dicom.ts` | the `VolumeAdapter` (decode + assemble) |
| `apps/iiif-volumetric-server/scripts/fetch-dicom-wsi.ts` | IDC fetch + registration symlink |
| `packages/niivue/notes/high-res-streaming.md` | the client/server streaming architecture this reuses |
