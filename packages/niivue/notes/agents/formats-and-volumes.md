# Formats and volume loading

Moved from `packages/niivue/AGENTS.md`; read it when working on a reader or writer, partial 4D loading, RGB vectors, modulation or overlay blending. Paths are relative to `packages/niivue`. A section named here but not found lives in another file of this folder (see the topic list in `AGENTS.md`).

## Format extensibility

Each format directory lists its modules in a hand-maintained `_registry.ts` (plain
imports, so the registries load under Bun as well as Vite). To add a new reader:
1. Create a module in the appropriate `readers/` directory
2. Export `extensions` array and `read` function
3. Add it to that directory's `_registry.ts`. `src/registry.test.ts` fails when a
   module file is missing from its registry, or a registry lists a missing file.

A reader must not import the module that registers it (e.g. a connectome reader
importing `connectome/index.ts`): that module builds its extension map from the
registry at load time, so the cycle leaves the registry uninitialized when the
registry is imported first. Put shared helpers in a leaf module
(`connectome/fileData.ts`).

Shared utilities: `NVLoader.buildExtensionMap()` (extension→module maps), `NVGz.maybeDecompress()` (transparent gzip).

**A reader's input may be a Node `Buffer`, whose `slice()` is `subarray()`.** Take
`.buffer` only from a fresh copy (`new Uint8Array(raw.subarray(a, b)).buffer`), or
the caller receives the whole underlying allocation instead of the slice (and, for
a small pooled Buffer, at a non-zero `byteOffset`). Browser loads never hit this —
fetch yields offset-0 buffers — so `mgh.test.ts` passes a `Buffer` explicitly.

**Readers return voxels in host byte order.** Downstream typed views ignore
`hdr.littleEndian`, so a reader of a foreign-order file calls
`swapToNativeEndian(hdr, img)` (`volume/utils.ts`) on the raw bytes, after
decompression and before any typed view reads them (a foreign-order float
copied through a `Float32Array` can lose NaN-pattern bits, see `mif.ts`).

Same pattern for: mesh readers (`mesh/readers/`), volume readers (`volume/readers/`), tract readers (`mesh/tracts/readers/`), connectome readers (`mesh/connectome/readers/`), layer readers (`mesh/layers/readers/`), signal readers (`signal/readers/`), volume and mesh writers (`volume/writers/`, `mesh/writers/`), volume transforms (`volume/transforms/`, shared by the main thread and the transform worker) and colormap LUTs (`cmap/luts/`).

### Partial 4D loading (`limitFrames4D`)

Every frame loads by default, past 2 GiB too: Chromium, Firefox and WebKit all
allocate a single 8 GB `ArrayBuffer` (measured 2026-12; Chromium refuses 12 GB).
Only when the allocation throws does `readFrames` cut the series to
`FALLBACK_BYTES` (1.9 GB) and warn, with `console.warn` rather than the
level-gated `log.*`: silent data loss must always surface. Chromium cannot transfer 2 GiB out of a
worker, so the worker declines a larger image from its header
(`VolumeTooLargeError`) and the main thread streams it. An allocation that succeeds can still exhaust
a small device, so `limitFrames4D` is not just a speed-up.

**Streamed loads.** NIfTI (1 or 2, either byte order), MGH/MGZ and AFNI
(`.HEAD` + `.BRIK`) always load through `NVVolume.streamVolume`, with or without
`limitFrames4D`. `codecs/NVByteStream.ByteStream` reads one source forward: one GET,
or a `File` (by `Blob.slice`, so an uncompressed file can exceed 2 GiB). Gzip is
detected by its magic bytes, not the name, and inflated with the native
`DecompressionStream` as it is read (about 6x faster than fflate in Chromium, 15x
in WebKit). A read never allocates past what the source can hold (its size, or
1032x a gzip's compressed size; unbounded for a CORS reply, whose Content-Length
may be compressed), so a header claiming more cannot force a huge buffer. The
format's header parse (`streamHeaders`: NIfTI up to `vox_offset`, so extensions
are parsed; MGH's 284 bytes; AFNI's separate `.HEAD`) is followed by
`readFrames`, which reads only the frames wanted into one presized buffer, then
`close()` cancels the download and the inflate. The ORIGINAL header is kept (its
dims describe the full extent), so `nii2volume` reports `nFrame4D` "N of
`nTotalFrame4D`". Any failure (a detached `ni1` pair, a raw BRIK that starts with
the gzip magic, a decode error) returns null, and the format's whole-file reader
loads it and reports the error. AFNI's `vox_offset` describes the NIfTI it would
save as; its BRIK voxels start at byte 0.

**Frame count follows the data, not the request.** `nii2volume` clamps `nFrame4D`
to `min(floor(limit)-or-total, framesInImg, nTotalFrame4D)` where `framesInImg` is
the shared `volume/utils.framesInImage(img.byteLength, nVox3D, bpv)` helper (also
used by `loadDeferred4DVolumes`) — so when a capped load supplies fewer frames than
the header advertises, `nFrame4D` reflects the data actually present
(`nTotalFrame4D` keeps the header total). The request is floored so a fractional
`limitFrames4D` can never leak a non-integer `nFrame4D` (which would mis-align the
truncation byte count and the 4D graph / `setFrame4D`). This is essential: without
the clamp the graph plots `nTotalFrame4D` points and reads past the loaded data,
drawing garbage for the unloaded frames. The volume correctly enters the
partial/deferred state (`nFrame4D < nTotalFrame4D` → graph shows the loaded frames +
a deferred indicator). `loadDeferred4DVolumes` re-fetches RAW bytes and rebuilds the
volume through `nii2volume` (NOT by hand-coercing through the stored header) so any
datatype/intent conversion is REAPPLIED — a DT_FLOAT64 4D volume is converted to
Float32 on first load, and reloading raw f64 bytes through the converted header would
corrupt it. It copies only reconstruction-derived fields (img/hdr/nVox3D/frame
counts/intensity stats) and preserves display state (colormap/opacity/`frame4D`). A
dropped `File` has no URL to re-fetch, and a partial `fetchImpl` download needs its
`fetchImpl`, so `prepareVolume` stashes the `File` of a partial load
as runtime-only `_sourceFile` (never serialized — NVDocument allowlists fields) and
the reload re-opens that. A per-volume in-flight guard (`_deferredReloads`) drops
duplicate clicks. When the reload makes **no progress** (the remaining frames still
don't fit in memory), it keeps the frames shown and collapses
`nTotalFrame4D` to their count so the graph stops offering a deferred action the
user can't satisfy. The deferred graph click (`interactions.ts`) is fire-and-forget
with a `.catch` (and the reload rolls CPU state back if `updateGLVolume` throws).

**Frames are time points unless they are not.** `readFrames` treats
`dim4*dim5*dim6` as time frames, but RGB-vector (`intent_code` 2003, dim4=3) and
MRSI (dim4=spectral) volumes are read whole whatever the limit. Their conversions
set `nTotalFrame4D=1`, so the deferred gate never re-reads them. CIFTI is also read
whole (its maps are interleaved on disk); the limit applies when `volume/cifti.ts`
expands the voxel grid. The whole-file
NIfTI reader slices dims 4-6 itself: `nifti.readImage` drops dim6.

**View `isBusy` is try/finally-guarded.** `NVViewGPU.updateBindGroups` /
`NVViewGL._updateBindings` set `isBusy = true` and reset it in a `finally`, so an early
return (no device / no mesh layout) or a thrown upload `await` can't leave the flag
stuck — the render loop skips while busy, so a stuck flag would freeze drawing. The
deferred reload also re-checks `_destroyed` + that the volume is still mounted after its
async re-fetch, so a reload finishing after `destroy()`/`removeAllVolumes`/document
replacement discards its result instead of mutating a detached volume / uploading to a
torn-down view.

**Save/restore of a partial `File` volume.** `_sourceFile` is runtime-only, so a
restored document can't re-open a dropped File. `NVDocument.serialize` therefore
collapses the *saved* header's frame dims (`dims[4]=nFrame4D`, `dims[5..6]=1`) when a
volume is partial AND non-reloadable (`_sourceFile` present) — the document embeds
only the loaded frames, so the restored volume correctly presents as complete-at-N
with no deferred affordance. This is gated strictly on `_sourceFile`, so a partial
volume the worker fetched from a URL (e.g. `mpld_asl` with `limitFrames4D`, no `fetchImpl`) keeps its full dims and
still deferred-reloads on restore. One of several CIFTI label maps has no deferred frames:
`_isUnlinkable` makes a linked document embed it. (Browser-verified; no full NVD round-trip test
yet. The controller now loads under Bun, so one could join `src/loadDocument.*.test.ts`.)

**Known limitations / follow-ups** (from the 2026-06-16 audit; not yet addressed —
all are edge cases or pre-existing, the common paths are verified working):
- **Peak memory on a capped load is now ~1x `imageBytes`** (was ~2x). The image is
  read straight into ONE pre-sized buffer by `ByteStream.readInto` (streamed:
  the header is skipped and each chunk dropped) or `Blob.slice` (uncompressed
  `File`). No
  whole-prefix concat and no header-drop `slice` — the two big synchronous multi-GB
  copies are gone (measured ~550 ms faster + ~1.9 GiB less transient on a 2.5 GiB
  PET). `nii2volume` also skips its truncation slice when `img.byteLength ===
  keepBytes` (always true for the partial path now). NOTE: a ~1 s main-thread freeze remains on a multi-GB
  capped load, but it is the **GPU texture upload** (scales linearly with image
  size: ~190/510/990 ms for 5/15/31 frames), NOT the decompression — addressing it
  needs chunked/frame-by-frame texture upload with yields in the view layer
  (separate from the load path).
- ~~No automated test exercises the real gzip/`DecompressionStream` partial
  path~~ — `e2e/partial-decode-4d.spec.ts` now does, in real Chromium. It asserts
  on a stream TRUNCATED after frame 0 rather than on memory: a bounded read
  succeeds where a full decode cannot, so the outcome is the measurement. (Memory
  is the wrong instrument here — the decode runs in a Worker, whose heap
  `performance.memory` does not report, and that is exactly how the bug below hid
  through review.)
- **Partial 5D/6D `File` save/restore flattens to 4D** (intentional). The serialize
  collapse sets `dims[4]=nFrame4D`, `dims[5..6]=1`: only the first `nFrame4D` frames
  were loaded (not a clean multiple of the higher axes), so a flat 4D count is the
  only faithful representation of what the document contains. 4D time series (the
  common case) are unaffected.
- **Deferred reload is now atomic on GPU-upload failure.** `loadDeferred4DVolumes`
  snapshots the replaced CPU fields (`img`/frame counts/intensity stats) and rolls
  them back if `updateGLVolume()` throws, so the model never ends up ahead of the GPU.
- **GPU texture upload of a multi-GB capped image blocks the main thread** (~1 s on a
  31-frame 1.9 GiB load; scales with size). The load/decompress path now yields
  (streamed reads), so the remaining freeze is in the view layer's texture
  upload. A frame-by-frame / chunked upload with `await` yields between batches would
  fix it; not yet done (touches `wgpu/`/`gl/` upload paths, browser-only).

**Both load paths must FORWARD the limit — this was broken.** `limitFrames4D`
bounded retention only, not decoding, because neither caller reached the fast
path: `workers/volumeLoad.worker.ts` reimplemented `loadVolume` (its own
`fetchFile` + reader dispatch), and `volume/loadBridge.ts`'s main-thread fallback
called `loadVolume(url, paired)` with no third argument, which defaults to
`Infinity`. So every frame was fetched and inflated and then discarded by
`nii2volume`; a 105-frame DWI peaked at 601 MB RSS to show one 1.5 MB frame. The
worker now delegates to `loadVolume` and the fallback forwards the limit. If you add a third
caller, forward it there too.

**`name` is reader metadata, and both paths must forward it.** Some readers are
filename-sensitive (MGH infers label volumes from it, VMR tells `.v16` from
`.vmr`). For URLs with no known volume suffix, `volumeFormat` uses `name` or
the URL's `filename` query parameter to choose the reader and partial loader.
Meshes, tracts, mesh and tract layers, signals and `loadImage`/`addImage` share the rule (`NVLoader.resolveFormat`). Pass the resolved filename to `reader.read` on both paths. See
`e2e/reader-name-override.spec.ts`.

**A bad input is not retried on the main thread.** `loadBridge` falls back to a
main-thread load only for INFRASTRUCTURE failure (no Worker, terminated,
transport) or an image too large to transfer (`VolumeTooLargeError`). A healthy worker that fails on the payload tags the error
`VolumeLoadError`, which the bridge rethrows — otherwise a malformed or missing
file paid for its whole fetch + inflate + parse twice, the second time on the UI
thread.

**Detached-header formats:** AFNI (`.HEAD` + `.BRIK.gz`), NIfTI (`.hdr` + `.img`), NRRD (`.nhdr` + `.*`), MetaImage (`.mhd` + `.*`), MRtrix (`.mih` + `.*`). The `urlImageData` property provides the image data URL alongside the header URL. For an AFNI `.HEAD` or NIfTI `.hdr` URL with no `urlImageData`, `NVModel.prepareVolume` probes for the `.BRIK` or `.img`, then the same with `.gz`, beside it (`volume/pairedImage.ts`; GET with the body cancelled once the status is known, an HTML 200 counts as missing) and stashes the result in `_urlImageData` exactly like an explicit one. An explicit `urlImageData` is never probed. File loads are not paired. A pair without NIfTI magic is Analyze 7.5: `nii.ts` clears the bytes the two formats use differently and marks the volume `isOrientationUnknown`. Packed 1-bit masks and negative (per-slice) image offsets fail with an error. A NIfTI pair is not streamed (`limitFrames4D` still fetches it whole), and its header becomes single-file (`n+1`/`n+2`) for saving. A detached file goes through `inflateDetached`: a gzip can be exactly as long as the raw voxels.

### V1 RGB vector volumes

Float32 RGB vector volumes (NIfTI `intent_code` 2003, `dim4=3`) are auto-converted to RGBA8 at load time by `convertFloat32RGBVector()`. RGB stores absolute magnitude; alpha encodes sign polarity in 3 LSBs (bit 0=x+, bit 1=y+, bit 2=z+).

**Explicit V1 conversion** (`loadImgV1(volumeIndex, isFlipX?, isFlipY?, isFlipZ?)`): For formats like AFNI that lack NIfTI intent codes. Delegates to `volume/TensorProcessing.ts`.

**V1 slice shader** (`volume.isV1SliceShader` config option): Interprets overlay RGBA as fiber direction data, renders colored lines with smoothstep falloff. Implemented in both `wgpu/slice.wgsl` and `gl/sliceShader.ts`.

### Volume modulation

`setModulationImage(targetId, modulatorId, modulateAlpha = 0)` scales a target
volume's brightness (RGB) or opacity (alpha) by another volume's windowed scalar
values. Works for **both** pre-baked RGB/RGBA volumes (V1 tensors) **and** plain
colormapped scalar overlays — but `modulateAlpha` means different things per type:

- **Scalar overlays:** `modulateAlpha === 0` modulates RGB; non-zero modulates
  ALPHA with exponent `max(1, |modulateAlpha|)` (matching the original NiiVue).
- **RGB/RGBA (V1) volumes:** **RGB only, always** — alpha is preserved for V1
  sign-polarity bits, so a non-zero `modulateAlpha` does NOT alpha-modulate them.

The two code paths are mutually exclusive by target datatype (each compute
function early-returns for the other's datatype, so only one of `_modulationData`
/ `_modulationWeight` is built per target). Both window by the modulator's own
`calMin/calMax`. When the modulator has a `colormapNegative`, a negative value
is weighted by its magnitude within the negative window (`calMinNeg/calMaxNeg`,
else the mirrored positive window), as in NiiVue 0.x, so a two-sided threshold
map (AFNI's QC viewer) keeps both tails:

- **RGB/RGBA (V1) path:** `computeModulationData()` -> `_modulationData`
  (`Float32Array`, RAS order), applied CPU-side in `prepareRGBAData()`. Only RGB
  is scaled.
- **Scalar overlay path:** `computeModulationWeights()` -> `_modulationWeight`
  (`Float32Array`, **modulator native order**, already raised to the
  `modulateAlpha` exponent, cached by `_modulationWeightKey` — keyed on the
  modulator's buffer identity + offset + datatype + dims + scaling + frame +
  window + exponent, so a swapped/rescaled/re-windowed modulator invalidates the
  cached weight and its GPU texture). The scalar
  colormap GPU prepass (`gl/orientOverlay.ts` / `wgpu/orient.ts` + `orient.wgsl`)
  uploads it as an **R32F weight texture** and samples it through the modulator's
  overlay transform matrix (`buildModulationParams` -> `calculateOverlayTransformMatrix(baseVol, modVol)`)
  — the same mechanism used for the intensity volume, so the modulator may live
  on **any co-registered grid** (it does not need to match the target or
  background dims). Inside the prepass, `modulation == 1` does `rgb *= w`,
  `modulation == 2` does `a *= w`, applied before the overlay-opacity bake.

The prepass texture cache key includes the modulation state
(`modKey`/`_modulationWeightKey`), so toggling/repointing the modulator or
changing its window correctly re-uploads. The weight texture binds to WebGL2
texture unit 4 and WebGPU bind-group binding 6; a 1x1x1 placeholder is bound when
modulation is inactive. Modulation applies to **both overlays and the background
volume** — `updateVolume(...)` threads the full volume list so the background's
prepass (`overlay2Texture`/`volume2Texture`) can resolve and sample the
modulator. Alpha-modulating the background only *shows* as transparency when
`volumeIsAlphaClipDark` is on (the per-voxel background-alpha clip path); RGB
modulation of the background needs no flag.

Demo: `examples/vox.modulate.scalar.html` — grayscale MNI152 + a binary mask
(`mni152_mask.nii.gz`), with a `volume / mask / volume + mask / volume * mask
(modulate)` selector and a background-colour picker. The "modulate" mode
alpha-modulates the **background** by the mask (`volumeIsAlphaClipDark` on) so
anatomy outside the mask becomes transparent and the canvas colour shows through
(2D + 3D), WebGPU+WebGL2 parity. The MRSI mask can now use `setModulationImage`
instead of the bake workaround (see the MRSI invariant below).

**Volume ids are unique per instance.** A volume's `id` defaults to its `name`
(the URL), but `NVModel.addVolume` and `loadVolumes` suffix a repeat `-2`, `-3`,
... (`volume/volumeIds.ts`), so the same file loaded twice (AFNI's QC viewer
loads a stats dataset as the overlay and again, hidden, as its threshold) gets
two ids and `setModulationImage(vols[1].id, vols[2].id)` cannot modulate a
volume by itself. `name` stays the display label. A chunked volume whose explicit
id was suffixed adopts the scene's id after `init()`.

**NVD persistence:** both `modulateAlpha` and `modulationImage` (the modulator
volume-id link) are serialized and restored — the link is reapplied in the
post-load pass (find-by-id at render time), so it survives even if the modulator
volume is restored later in the document. Each volume's `id` is saved too and
restored after its volume is added, so links (including a signal's
`attachedToId`) keep their target when the saved scene held one URL twice; a
document without ids re-derives them from names in volume order. The `_modulationData`/`_modulationWeight`
arrays are derived (never serialized).

**Edge cases / invariants (keep these true):**
- **Label/atlas targets are NOT modulated** — their colormap prepass returns
  before the modulation block, so `buildModulationParams`/`computeModulationWeights`
  early-return for `colormapLabel` targets (no wasted setup).
- **NaN-safe weights** — both compute loops map a NaN/`<=0` window AND any NaN
  modulator voxel (finite window) to weight 0 (transparent), never NaN.
- **Cache key = modulator buffer identity** (WeakMap id) + offset + data
  version (`_dataVersion`) + datatype + dims + scaling + frame + window +
  exponent. An in-place edit reported through `updateVolumeData` or the
  modulator's `isDirty` bumps the version and invalidates it; an unreported
  in-place mutation of `mod.img` is invisible.
- **Affine fast path** (`updateAffineOverlays`, any overlay count) re-runs each
  overlay's kept orient cache (`overlayOrientCaches`, one per resliced overlay;
  with 2+ built by the first move, which re-uploads them) and re-blends, leaving the background alone. It bails to a full update when
  `vols[0].modulationImage` is set (a modulated background's baked modulator
  matrix would go stale), and for RGBA, PAQD, streamed or chunked overlays,
  channel stacks, background masking and a moved background.
- **NVD volume order** is preserved by reconstructing volumes sequentially
  (`addVolume` pushes on async-prepare completion; a parallel restore would
  reorder background vs overlays).

### Overlay blending

With 2+ overlays, `volumeOverlayAlphaBlend` (`OVERLAY_ALPHA_BLEND`) and
`volumeOverlayColorBlend` (`OVERLAY_COLOR_BLEND`) set how they combine before
compositing over the background. GL blends in fragment passes
(`gl/blendOverlays.ts` `blendOverlaysGL`; the CPU `volume/overlayBlend.ts`
`blendOverlayData` only for more than eight overlays without float render
targets); WebGPU in a compute pass (`wgpu/blendOverlays.ts`
`blendOverlaysGPU`, mode via override constants). Colour `OVER` composites
in volume order (later overlays on top); colour `MAX` keeps the per-component
max of the premultiplied colours; every mode but `OVER` is commutative.
`volumeIsChannelStack` blends volumes[0] in as one more overlay (both views'
`_updateOverlayStack` pass every volume, the base draws at opacity 0); 2D
slices draw the fused channels on opaque black (`isChannelStack` in both
slice shaders), so the canvas background never shows through. The bundled
channel ramps rise in RGB and in alpha, so weighting colour by alpha would
square the intensity: with colour `MAX` or `ADDITIVE`, `stackColorWeights`
weights a gradual ramp from black by opacity instead, and slices draw that
blend's colour unscaled (`isChannelStack` 2). A whole-volume stack keeps it in a
second texture (`sliceOverlayTexture`), so 3D draws the alpha-weighted blend.
Each is built only while a tile draws it (`_fitStackBlends`, before the frame
target): a layout that needs the other holds the last frame and asks the
controller for an overlay pass (`onStackBlendMissing`). A
streamed stack has one fused texture per chunk: its 3D colours shift where
channels overlap, below opacity 1, and dim for a channel that is not a ramp. The stack is ignored with one volume, in
multi-instance mode, and while volumes[0] is chunked unless every volume is
streamed (`chunkSource`): then both renderers fuse each base chunk's drawn
bricks in the upload pump (`view/chunkStackFuse.ts` `pump`; GL
`blendOverlaysGL` in `gl/blendOverlays.ts`, WebGPU `blendOverlaysGPU` in
`wgpu/blendOverlays.ts`, the same blend paths; GL reads back and
`blendOverlayData`s only for more than eight channels without float render
targets) into the overlay slot (`e2e/render-streamed.spec.ts`). A chunk fuses once all its drawn
channels' bricks are resident, keeps its old fused texture until the new one
lands, follows its brick region across plan swaps, re-fuses when a blend mode
changes, and never draws under another source generation (a frame switch), so
a switch never shows old and new time points side by side. Bricks leave
opacity out; the fuse weights each channel's alpha by it (`stackWeights`, a
per-overlay weight in both GPU blends, `weightAlpha` before the CPU one) and
keys on it, so an opacity change re-fuses without re-uploading bricks.
The GL blend matches `blendOverlayData` exactly. Depth picks on a stack
skip the base march (`backOpacity` 0 in the pick shaders) and answer from any
drawn channel; the CPU chunked pick uses `stackPickSampler`. Hidden (or opacity 0) and
PAQD volumes do not join as channels. Stacked channels keep their colormap's
alpha ramp in the orient bake (`modFlags.z` in `orient.wgsl`,
`keepColormapAlpha` in `gl/orientOverlay.ts`);
other overlays get `step(0.00001, a)`. The overlay ray-march takes the
background's step-size correction (`volumeIsOverlayOpacityCorrected`, default
on), so 3D density is independent of `sampleRate`; the drawing and PAQD passes
are not corrected, and a `chunkOverlayOf` overlay (marched by the background
pass) is always corrected. The `overlay-density` scene of `e2e/render-volume.spec.ts` pins it.
Setters rebuild via `updateGLVolume`. For self-modulated fraction maps (`vox.tissues.html`) set
`calMin` 0: the alpha weight is `(f-calMin)/(calMax-calMin)`, so a nonzero
`calMin` breaks alpha == fraction and ADDITIVE no longer sums to 1.
Unknown mode values fall back to MAX / ADDITIVE on both backends. The WebGPU
accumulate pass runs in z-slabs sized so the 24 B/voxel f32 accumulator fits
min(`maxStorageBufferBindingSize`, `maxBufferSize`); typical volumes and chunks
are one slab. The chunking threshold is capped at floor(sqrt(that min / 24)) so
one z-slice always fits (2364 at 128 MiB, above the usual 2048 3D limit). Its
per-device pipeline cache holds at most four accumulate pipelines (keyed by
colour mode, the only override that shader reads) and twelve normalise and
twelve fused pipelines (alpha x colour), and as many again with colour weights.
- `e2e/streamed-stack-switch.spec.ts` compares both GPU blends with the CPU
  `blendOverlayData` in all 12 modes, with and without colour weights, in one
  pass (three overlays) and several (nine).
- Up to eight overlays blend in one fused pass on both backends (`blendFused`:
  accumulators in registers, one dispatch, or one draw per z slice); more use
  the accumulate passes above.
