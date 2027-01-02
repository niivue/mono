## 1.0.0-rc.383 (2027-01-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.381

## 1.0.0-rc.382 (2027-01-02)

### Fixes

- **niivue:** voxel lookup, canvas size, events and docs from 1.0 migrations ([#1122](https://github.com/niivue/mono/pull/1122))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.380

### Thank You

- Chris Rorden

## 1.0.0-rc.381 (2027-01-02)

### Features

- **niivue:** volumeLayerDepthFade sets how much depth hides overlays in the 3D render ([#1121](https://github.com/niivue/mono/pull/1121))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.379

### Thank You

- Chris Rorden

## 1.0.0-rc.380 (2027-01-01)

### Features

- **ipyniivue:** scene memory, HTML export and array meshes; version 3.0.0rc6 ([#1118](https://github.com/niivue/mono/pull/1118))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.378

### Thank You

- Chris Rorden
- Claude Opus 5.6

## 1.0.0-rc.379 (2026-12-31)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.377

## 1.0.0-rc.378 (2026-12-31)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.376

## 1.0.0-rc.377 (2026-12-30)

### Features

- ⚠️  **nv-mcp:** sample a point and require a tab when several are open ([#1108](https://github.com/niivue/mono/pull/1108))

### Breaking Changes

- **nv-mcp:** sample a point and require a tab when several are open  ([#1108](https://github.com/niivue/mono/pull/1108))
  nv-mcp calls without tab need use_tab when several tabs are open; AnswerOptions.withTab is removed.
  * fix(niivue): preserve raster editing mode when loading a document
  * fix: keep MCP calls on their own tab and labels on the shown frame
  An unnamed MCP call waits only for the chosen or sole tab, and fails at once when another tab may be reloading, so an edit cannot reach another viewer or be overtaken. Loading a document keeps the raster editing mode for the fill policy and change events. Label centroids follow the shown frame, and gaps in a sparse label table have no name.

### Updated Dependencies

- Updated niivue to 1.0.0-rc.375

### Thank You

- Chris Rorden

## 1.0.0-rc.376 (2026-12-30)

### Features

- **niivue:** let 3D gestures move the camera or the clip plane ([#1107](https://github.com/niivue/mono/pull/1107), [#1104](https://github.com/niivue/mono/issues/1104))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.374

### Thank You

- Chris Rorden

## 1.0.0-rc.375 (2026-12-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.373
- Updated uikit to 1.0.0-rc.268

## 1.0.0-rc.374 (2026-12-30)

### Features

- **niivue:** hold all calibrated geometry in mm ([#1106](https://github.com/niivue/mono/pull/1106))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.372

### Thank You

- Chris Rorden

## 1.0.0-rc.373 (2026-12-29)

### Features

- **niivue:** checkerboard comparison of two volumes ([#1102](https://github.com/niivue/mono/pull/1102), [#1099](https://github.com/niivue/mono/issues/1099))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.371
- Updated uikit to 1.0.0-rc.267

### Thank You

- Chris Rorden

## 1.0.0-rc.372 (2026-12-29)

### Features

- **niivue:** read and display dense CIFTI-2 files ([#1101](https://github.com/niivue/mono/pull/1101))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.370

### Thank You

- Chris Rorden

## 1.0.0-rc.371 (2026-12-29)

### Fixes

- **niivue:** 1.0 closeout issues ([#1100](https://github.com/niivue/mono/pull/1100))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.369

### Thank You

- Chris Rorden
- Claude Opus 5.6

## 1.0.0-rc.370 (2026-12-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.368

## 1.0.0-rc.369 (2026-12-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.367

## 1.0.0-rc.368 (2026-12-28)

### Features

- **niivue:** hide mesh layer values above calMax, and negatives below calMin ([#1096](https://github.com/niivue/mono/pull/1096))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.366

### Thank You

- Chris Rorden

## 1.0.0-rc.367 (2026-12-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.365
- Updated uikit to 1.0.0-rc.266

## 1.0.0-rc.366 (2026-12-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.364

## 1.0.0-rc.365 (2026-12-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.363

## 1.0.0-rc.364 (2026-12-27)

### Features

- **niivue:** int64 volumes, custom fetch and smooth overlay reslicing ([#992](https://github.com/niivue/mono/pull/992), [#1091](https://github.com/niivue/mono/pull/1091))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.362

### Thank You

- Chris Rorden

## 1.0.0-rc.363 (2026-12-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.361

## 1.0.0-rc.362 (2026-12-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.360

## 1.0.0-rc.361 (2026-12-27)

### Features

- **niivue:** load NIfTI pairs, formats by name and 4D past 2 GiB; add heroPosition ([#1090](https://github.com/niivue/mono/pull/1090))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.359

### Thank You

- Chris Rorden

## 1.0.0-rc.360 (2026-12-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.358

## 1.0.0-rc.359 (2026-12-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.357

## 1.0.0-rc.358 (2026-12-27)

### Features

- ⚠️  **niivue:** resolve add methods with the added object ([#1083](https://github.com/niivue/mono/pull/1083), [#1059](https://github.com/niivue/mono/issues/1059))

### Breaking Changes

- **niivue:** resolve add methods with the added object  ([#1083](https://github.com/niivue/mono/pull/1083), [#1059](https://github.com/niivue/mono/issues/1059))
  these methods no longer resolve with the NiiVue
  instance, so chained calls must be split.
  Closes #1059

### Updated Dependencies

- Updated niivue to 1.0.0-rc.356

### Thank You

- Chris Rorden

## 1.0.0-rc.357 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.355

## 1.0.0-rc.356 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.354

## 1.0.0-rc.355 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.353

## 1.0.0-rc.354 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.352
- Updated uikit to 1.0.0-rc.265

## 1.0.0-rc.353 (2026-12-26)

### Fixes

- **niivue:** convert volumes to the scene's spatial unit ([#1078](https://github.com/niivue/mono/pull/1078))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.351

### Thank You

- Chris Rorden

## 1.0.0-rc.352 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.350

## 1.0.0-rc.351 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.349

## 1.0.0-rc.350 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.348

## 1.0.0-rc.349 (2026-12-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.347

## 1.0.0-rc.348 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.346

## 1.0.0-rc.347 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.345

## 1.0.0-rc.346 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.344

## 1.0.0-rc.345 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.343

## 1.0.0-rc.344 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.342

## 1.0.0-rc.343 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.341

## 1.0.0-rc.342 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.340

## 1.0.0-rc.341 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.339

## 1.0.0-rc.340 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.338

## 1.0.0-rc.339 (2026-12-25)

### Fixes

- **niivue:** reject unreadable meshes in addMesh and report document load errors ([#1060](https://github.com/niivue/mono/pull/1060), [#1043](https://github.com/niivue/mono/issues/1043))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.337

### Thank You

- neurolabusc
- Steffen Bollmann @stebo85

## 1.0.0-rc.338 (2026-12-25)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.336

## 1.0.0-rc.337 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.335

## 1.0.0-rc.336 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.334

## 1.0.0-rc.335 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.333

## 1.0.0-rc.334 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.332
- Updated uikit to 1.0.0-rc.264

## 1.0.0-rc.333 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.331
- Updated uikit to 1.0.0-rc.263

## 1.0.0-rc.332 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.330

## 1.0.0-rc.331 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.329

## 1.0.0-rc.330 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.328
- Updated uikit to 1.0.0-rc.262

## 1.0.0-rc.329 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.327

## 1.0.0-rc.328 (2026-12-24)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.326
- Updated uikit to 1.0.0-rc.261

## 1.0.0-rc.327 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.325

## 1.0.0-rc.326 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.324

## 1.0.0-rc.325 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.323

## 1.0.0-rc.324 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.322

## 1.0.0-rc.323 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.321

## 1.0.0-rc.322 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.320

## 1.0.0-rc.321 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.319
- Updated uikit to 1.0.0-rc.260

## 1.0.0-rc.320 (2026-12-23)

### Features

- **niivue:** show any timepoint of a TIFF series ([28f7423c0](https://github.com/niivue/mono/commit/28f7423c0))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.318

### Thank You

- neurolabusc

## 1.0.0-rc.319 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.317

## 1.0.0-rc.318 (2026-12-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.316

## 1.0.0-rc.317 (2026-12-22)

### Features

- **nv-ext-tile:** open zipped OME-Zarr stores (.ozx, .zip) ([de9d59b44](https://github.com/niivue/mono/commit/de9d59b44))

### Thank You

- neurolabusc

## 1.0.0-rc.316 (2026-12-22)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.315

## 1.0.0-rc.315 (2026-12-22)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.314

## 1.0.0-rc.314 (2026-12-21)

### Features

- **niivue:** single .label with values loads as a statistical map ([7be7f44aa](https://github.com/niivue/mono/commit/7be7f44aa))
- **niivue:** FreeSurfer .label mesh layers, bound like mris_label2annot ([#1008](https://github.com/niivue/mono/issues/1008))

### Fixes

- **nv-mcp:** load_volume sends no colormap unless asked ([1ec820eb5](https://github.com/niivue/mono/commit/1ec820eb5))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.313

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.313 (2026-12-21)

### Features

- ⚠️  **niivue:** #992 freeze defaults ([#992](https://github.com/niivue/mono/issues/992))
- open ImageJ and Fiji TIFFs, and window RGB transparency ([66df29304](https://github.com/niivue/mono/commit/66df29304))

### Breaking Changes

- **niivue:** #992 freeze defaults  ([#992](https://github.com/niivue/mono/issues/992))
  clip-plane and crosshair/rotation keys are off by default;
  set isKeyboardShortcutEnabled to restore them.
  Claude-Session: https://claude.ai/code/session_01F6ttnTAh6j1YsjrQcSMn5X

### Updated Dependencies

- Updated niivue to 1.0.0-rc.312

### Thank You

- neurolabusc

## 1.0.0-rc.312 (2026-12-21)

### Fixes

- **niivue,nv-mcp:** distinct kidney cyst codes; document and expose label codes ([#1012](https://github.com/niivue/mono/issues/1012))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.311

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.311 (2026-12-21)

### Fixes

- **niivue,nv-mcp:** rank a slow volume add by when it was asked for ([2d3ce8edc](https://github.com/niivue/mono/commit/2d3ce8edc))
- **nv-mcp,niivue:** report a volume add a newer load dropped ([1e4f8252e](https://github.com/niivue/mono/commit/1e4f8252e))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.310

### Thank You

- Chris Drake
- Claude Opus 5.5
- Claude Opus 5.6
- neurolabusc

## 1.0.0-rc.310 (2026-12-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.309

## 1.0.0-rc.309 (2026-12-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.308

## 1.0.0-rc.308 (2026-12-19)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.307

## 1.0.0-rc.307 (2026-12-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.306

## 1.0.0-rc.306 (2026-12-18)

### Fixes

- order overlapping loads and cap streamed reads ([3d3815def](https://github.com/niivue/mono/commit/3d3815def))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.305

### Thank You

- neurolabusc

## 1.0.0-rc.305 (2026-12-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.304
- Updated uikit to 1.0.0-rc.259

## 1.0.0-rc.304 (2026-12-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.303

## 1.0.0-rc.303 (2026-12-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.302

## 1.0.0-rc.302 (2026-12-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.301

## 1.0.0-rc.301 (2026-12-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.300

## 1.0.0-rc.300 (2026-12-17)

### Features

- **niivue:** paint bucket, drawRedo, and drawing pick and undo fixes ([#1000](https://github.com/niivue/mono/pull/1000))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.299

### Thank You

- Chris Rorden

## 1.0.0-rc.299 (2026-12-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.298

## 1.0.0-rc.298 (2026-12-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.297

## 1.0.0-rc.297 (2026-12-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.296

## 1.0.0-rc.296 (2026-12-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.295
- Updated uikit to 1.0.0-rc.258

## 1.0.0-rc.295 (2026-12-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.294
- Updated uikit to 1.0.0-rc.257

## 1.0.0-rc.294 (2026-12-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.293

## 1.0.0-rc.293 (2026-12-16)

### Performance

- **niivue:** optimize cinematic shaders and add deferred lighting mode ([73075a81a](https://github.com/niivue/mono/commit/73075a81a))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.292

### Thank You

- neurolabusc

## 1.0.0-rc.292 (2026-12-16)

### Features

- **niivue:** support OpenNeuro 4D previews ([16e31443a](https://github.com/niivue/mono/commit/16e31443a))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.291

### Thank You

- Taylor Hanayik @hanayik

## 1.0.0-rc.291 (2026-12-15)

### Features

- **annotation:** bezier pen tool ([135785e36](https://github.com/niivue/mono/commit/135785e36))

### Fixes

- **annotation:** pen audit fixes ([4e8118eda](https://github.com/niivue/mono/commit/4e8118eda))
- **annotation:** pen review fixes ([d562dea8a](https://github.com/niivue/mono/commit/d562dea8a))
- **niivue:** judge an erased bezier against its nodes ([7aa265b83](https://github.com/niivue/mono/commit/7aa265b83))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.290
- Updated uikit to 1.0.0-rc.256

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.290 (2026-12-15)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.289

## 1.0.0-rc.289 (2026-12-15)

### Features

- **niivue:** opacity correction setting; cinematic render of streamed volumes ([e83327ddc](https://github.com/niivue/mono/commit/e83327ddc))

### Fixes

- **niivue:** audit fixes for opacity correction, plan switching and docs ([aecc39315](https://github.com/niivue/mono/commit/aecc39315))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.288

### Thank You

- neurolabusc

## 1.0.0-rc.288 (2026-12-15)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.287

## 1.0.0-rc.287 (2026-12-14)

### Features

- ⚠️  **niivue:** images right side up; int8 and large tomograms draw on both backends ([77f6980b1](https://github.com/niivue/mono/commit/77f6980b1))

### Breaking Changes

- **niivue:** images right side up; int8 and large tomograms draw on both backends  ([77f6980b1](https://github.com/niivue/mono/commit/77f6980b1))
  TIFF, PNG, JPEG, BMP and GIF images were drawn upside down
  and are now upright. Drawings and scenes saved on such images do not line up.
  Claude-Session: https://claude.ai/code/session_01F6ttnUbxRKP2hmVSPHAihc

### Updated Dependencies

- Updated niivue to 1.0.0-rc.286
- Updated uikit to 1.0.0-rc.255

### Thank You

- neurolabusc

## 1.0.0-rc.286 (2026-12-14)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.285

## 1.0.0-rc.285 (2026-12-14)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.284

## 1.0.0-rc.284 (2026-12-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.283

## 1.0.0-rc.283 (2026-12-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.282

## 1.0.0-rc.282 (2026-12-10)

### Features

- **niivue:** renderDragMode sets the render tile's left drag apart from the 2D mode ([d1886357](https://github.com/niivue/mono/commit/d1886357))
- **niivue:** roiSelection zooms 2D volume slices; render-only plane outlines ([e42ddbf3](https://github.com/niivue/mono/commit/e42ddbf3))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.281

### Thank You

- neurolabusc

## 1.0.0-rc.281 (2026-12-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.280

## 1.0.0-rc.280 (2026-12-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.279

## 1.0.0-rc.279 (2026-12-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.278

## 1.0.0-rc.278 (2026-12-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.277
- Updated uikit to 1.0.0-rc.254

## 1.0.0-rc.277 (2026-12-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.276

## 1.0.0-rc.276 (2026-12-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.275

## 1.0.0-rc.275 (2026-12-08)

### Features

- **niivue:** annotationPressMode separates adding shapes from editing them ([cf752d8c](https://github.com/niivue/mono/commit/cf752d8c))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.274

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.274 (2026-12-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.273

## 1.0.0-rc.273 (2026-12-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.272

## 1.0.0-rc.272 (2026-12-07)

### Features

- ⚠️  align loadTiffVolumes with loadOmeZarrVolumes; nv-mcp load_tiff ([#946](https://github.com/niivue/mono/pull/946))

### Breaking Changes

- align loadTiffVolumes with loadOmeZarrVolumes; nv-mcp load_tiff  ([#946](https://github.com/niivue/mono/pull/946))
  omeTiff.ts -> tiffMetadata.ts, omeTiffLoader.ts ->
  tiffLoader.ts; loadOmeTiffVolumes -> loadTiffVolumes, omeTiffVolumesFrom ->
  tiffVolumesFrom, fetchOmeTiff -> fetchTiff, omeTiffChannelFile ->
  tiffChannelFile, OmeTiffLoadOptions -> TiffLoadOptions.
  * fix(examples): TIFF demo counts LSM planes from metadata and opens .lsm
  * feat: align loadTiffVolumes with loadOmeZarrVolumes; nv-mcp load_tiff
  - loadTiffVolumes accepts channels: 'all' and validates channel and
    timepoint up front for every TIFF dialect, even for an empty channel list.
  - ImageJ: an omitted slices count means one slice (two-frame 2D stacks
    returned both frames as depth); contiguous stacks are refused instead of
    silently returning one plane.
  - nv-mcp: load_tiff tool (url, channel, timepoint) with loaders injected as
    host.tiff, like host.omeZarr; VolumeToLoad.url is string | File.
  * fix(niivue): ImageJ hyperstacks without slices, truncated stacks; test load_tiff
  A missing slices= now comes from images / (channels x frames) rather than 1,
  and a truncated hyperstack yields the planes it has, as before this PR. Only a
  one-directory file is called contiguous. Adds nv-mcp load_tiff handler tests.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01Ds8jy92rx2SjMUZRXrzWrp

### Updated Dependencies

- Updated niivue to 1.0.0-rc.271

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.271 (2026-12-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.270

## 1.0.0-rc.270 (2026-12-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.269

## 1.0.0-rc.269 (2026-12-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.268

## 1.0.0-rc.268 (2026-12-05)

### Fixes

- **nv-mcp:** an outlined shape keeps new given polygons; shape match allows a retyped float ([15890d3b](https://github.com/niivue/mono/commit/15890d3b))
- **nv-mcp:** add keeps given polygons; a replace that changes a shape outlines it afresh ([f76c7faa](https://github.com/niivue/mono/commit/f76c7faa))
- **nv-mcp:** an outlined shape's polygons follow its shape; width is in world units ([d4dd3e94](https://github.com/niivue/mono/commit/d4dd3e94))
- **nv-mcp:** a replace that keeps a shape keeps its stored outline and holes ([3ab1fae8](https://github.com/niivue/mono/commit/3ab1fae8))
- **nv-mcp:** reject a non-finite annotation slicePosition ([bb9a5b51](https://github.com/niivue/mono/commit/bb9a5b51))
- placeAnnotation always returns a copy; nv-mcp rejects an infinite shape width ([22519eef](https://github.com/niivue/mono/commit/22519eef))
- **nv-mcp:** drop a stale listed anchor before placing a moved shape ([#935](https://github.com/niivue/mono/issues/935))
- **nv-mcp:** treat a replace within 0.01 mm as the same slice ([#935](https://github.com/niivue/mono/issues/935))
- **niivue,nv-mcp:** place agent-added annotations in nv-mcp, not in core ([6e38eade](https://github.com/niivue/mono/commit/6e38eade))
- **niivue:** anchor added annotations on the layer shown; nv-mcp adds shapes by corners ([a1ac87df](https://github.com/niivue/mono/commit/a1ac87df))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.267

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.267 (2026-12-05)

### Fixes

- **niivue:** harden document load; one drawing LUT accessor ([cc7f12da](https://github.com/niivue/mono/commit/cc7f12da))
- cumulative audit of #931, #932, #933, #936 ([#931](https://github.com/niivue/mono/issues/931), [#932](https://github.com/niivue/mono/issues/932), [#933](https://github.com/niivue/mono/issues/933), [#936](https://github.com/niivue/mono/issues/936))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.266
- Updated uikit to 1.0.0-rc.253

### Thank You

- neurolabusc

## 1.0.0-rc.266 (2026-12-05)

### Fixes

- **nv-mcp:** a batch replace drops unmatched stats; roundoff scales with coordinates ([ebefebb8](https://github.com/niivue/mono/commit/ebefebb8))
- **nv-mcp:** no-volume stats: roundoff-only rigid test; a bulk append keeps its stats ([07816735](https://github.com/niivue/mono/commit/07816735))
- **nv-mcp:** keep no-volume stats only for a rigidly moved outline measure ([a94f6aa5](https://github.com/niivue/mono/commit/a94f6aa5))
- **nv-mcp:** drop a stale length on a no-volume resize; oblique move e2e ([a35fa530](https://github.com/niivue/mono/commit/a35fa530))
- **nv-mcp:** keep stats with no volume to remeasure; quarter-voxel anchor match ([d97fe9e7](https://github.com/niivue/mono/commit/d97fe9e7))
- **nv-mcp:** move a listed anchor along the axis instead of rebuilding it ([aecf6b54](https://github.com/niivue/mono/commit/aecf6b54))
- **niivue:** remeasure moved annotations; oblique SVG export ([aedc7eb4](https://github.com/niivue/mono/commit/aedc7eb4))
- **nv-mcp:** drop the stale anchor of a shape renamed and moved in a replace ([d46892a1](https://github.com/niivue/mono/commit/d46892a1))
- **nv-mcp:** reject an anchorMM that is not three finite numbers ([f2ca0db4](https://github.com/niivue/mono/commit/f2ca0db4))
- **nv-mcp:** list anchors again; a moving replace drops a stale one ([84f960e6](https://github.com/niivue/mono/commit/84f960e6))
- **nv-mcp:** a retyped slicePosition keeps the stored anchor ([f72af188](https://github.com/niivue/mono/commit/f72af188))
- **nv-mcp:** a replace on the same slice keeps the stored anchor ([a2a1f934](https://github.com/niivue/mono/commit/a2a1f934))
- **nv-mcp:** list annotations without their stored anchor ([f63f9a77](https://github.com/niivue/mono/commit/f63f9a77))
- **nv-mcp:** match setting bounds to NiiVue's clamps ([05bc5d39](https://github.com/niivue/mono/commit/05bc5d39))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.265
- Updated uikit to 1.0.0-rc.252

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.265 (2026-12-04)

### Features

- **niivue:** store custom app data in documents ([697eae0c](https://github.com/niivue/mono/commit/697eae0c))
- **niivue:** color tracts by a voxel volume ([db6b02ae](https://github.com/niivue/mono/commit/db6b02ae))
- **niivue:** sample a voxel volume onto a mesh layer ([ef15c668](https://github.com/niivue/mono/commit/ef15c668))

### Fixes

- **niivue:** address PR 938 audit ([a96a2c31](https://github.com/niivue/mono/commit/a96a2c31))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.264

### Thank You

- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.264 (2026-12-03)

### Fixes

- text label audit fixes and reuse ([97beef54](https://github.com/niivue/mono/commit/97beef54))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.263
- Updated uikit to 1.0.0-rc.251

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.263 (2026-12-03)

### Features

- **niivue:** text annotation tool ([d1125067](https://github.com/niivue/mono/commit/d1125067))

### Fixes

- text note audit fixes ([6c5b8dac](https://github.com/niivue/mono/commit/6c5b8dac))
- place a text note by its end; MCP defaults a text shape's start ([b2dbcec9](https://github.com/niivue/mono/commit/b2dbcec9))
- **nv-mcp:** a text note added with no polygons gets the text tool's dot ([9c632889](https://github.com/niivue/mono/commit/9c632889))
- **nv-mcp:** add and replace accept a text note with no polygons ([8b83e787](https://github.com/niivue/mono/commit/8b83e787))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.262
- Updated uikit to 1.0.0-rc.250

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.262 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.261
- Updated uikit to 1.0.0-rc.249

## 1.0.0-rc.261 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.260

## 1.0.0-rc.260 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.259

## 1.0.0-rc.259 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.258

## 1.0.0-rc.258 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.257

## 1.0.0-rc.257 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.256

## 1.0.0-rc.256 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.255

## 1.0.0-rc.255 (2026-12-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.254

## 1.0.0-rc.254 (2026-12-01)

### Fixes

- **niivue:** 'along' shape labels size and outline like the ruler text ([87553127](https://github.com/niivue/mono/commit/87553127))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.253

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.253 (2026-12-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.252

## 1.0.0-rc.252 (2026-12-01)

### Features

- **niivue:** draw the drawing in cinematic renders; volumeCinematic.colormap ([39dd54f6](https://github.com/niivue/mono/commit/39dd54f6))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.251

### Thank You

- neurolabusc

## 1.0.0-rc.251 (2026-12-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.250

## 1.0.0-rc.250 (2026-12-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.249

## 1.0.0-rc.249 (2026-12-01)

### Features

- **niivue:** replace the 2D slice cubes with a compass ([08263961](https://github.com/niivue/mono/commit/08263961))
- **niivue:** show slice tilt with a buried crosshair and 2D cubes ([c1501044](https://github.com/niivue/mono/commit/c1501044))
- **niivue:** draw image-space slices as rectangles ([4c1cfcac](https://github.com/niivue/mono/commit/4c1cfcac))
- **niivue:** support sliceAlignment in documents, MCP, Python and docs ([c17c6503](https://github.com/niivue/mono/commit/c17c6503))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.248

### Thank You

- neurolabusc

## 1.0.0-rc.248 (2026-12-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.247

## 1.0.0-rc.247 (2026-12-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.246

## 1.0.0-rc.246 (2026-11-30)

### Fixes

- **niivue:** keep ruler ticks 2 CSS px clear of each other ([d9503b49](https://github.com/niivue/mono/commit/d9503b49))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.245
- Updated uikit to 1.0.0-rc.248

### Thank You

- neurolabusc

## 1.0.0-rc.245 (2026-11-30)

### Features

- rulerLabelStyle 'along' and rulerFontSize for measurement rulers ([db669e37](https://github.com/niivue/mono/commit/db669e37))
- **niivue:** rulerTickWidth, rulerTickLength and rulerTickGap ruler settings ([b7d28e19](https://github.com/niivue/mono/commit/b7d28e19))

### Fixes

- **niivue:** size ruler text in pixels and share uikit's ruler text ([bc93e22d](https://github.com/niivue/mono/commit/bc93e22d))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.244
- Updated uikit to 1.0.0-rc.247

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.244 (2026-11-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.243
- Updated uikit to 1.0.0-rc.246

## 1.0.0-rc.243 (2026-11-30)

### Fixes

- **nv-mcp:** edit_measurements refuses ends in no common slice ([9c402076](https://github.com/niivue/mono/commit/9c402076))

### Refactors

- ⚠️  **niivue:** neutral names for the overlay hook types ([62a272a7](https://github.com/niivue/mono/commit/62a272a7))
- ⚠️  **niivue:** one live-wire cost, cornerstone's LivewireScissors ([8355b9fe](https://github.com/niivue/mono/commit/8355b9fe))
- ⚠️  drag-mode measurements and angles are annotations ([861807e0](https://github.com/niivue/mono/commit/861807e0))
- ⚠️  **uikit:** stand alone, with root, controls and niivue entries ([8cdb8fde](https://github.com/niivue/mono/commit/8cdb8fde))
- ⚠️  core draws annotations; one annotation event; drop annotationMergesOverlaps ([28eeba2c](https://github.com/niivue/mono/commit/28eeba2c))

### Breaking Changes

- **niivue:** neutral names for the overlay hook types  ([62a272a7](https://github.com/niivue/mono/commit/62a272a7))
- **niivue:** one live-wire cost, cornerstone's LivewireScissors  ([8355b9fe](https://github.com/niivue/mono/commit/8355b9fe))
- drag-mode measurements and angles are annotations  ([861807e0](https://github.com/niivue/mono/commit/861807e0))
- **uikit:** stand alone, with root, controls and niivue entries  ([8cdb8fde](https://github.com/niivue/mono/commit/8cdb8fde))
- core draws annotations; one annotation event; drop annotationMergesOverlaps  ([28eeba2c](https://github.com/niivue/mono/commit/28eeba2c))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.242
- Updated uikit to 1.0.0-rc.245

### Thank You

- neurolabusc

## 1.0.0-rc.242 (2026-11-28)

### Features

- **niivue:** gzip NVD documents by default ([feb9ee2c](https://github.com/niivue/mono/commit/feb9ee2c))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.241
- Updated uikit to 1.0.0-rc.244

### Thank You

- neurolabusc

## 1.0.0-rc.241 (2026-11-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.240
- Updated uikit to 1.0.0-rc.243

## 1.0.0-rc.240 (2026-11-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.239
- Updated uikit to 1.0.0-rc.242

## 1.0.0-rc.239 (2026-11-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.238
- Updated uikit to 1.0.0-rc.241

## 1.0.0-rc.238 (2026-11-23)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.240

## 1.0.0-rc.237 (2026-11-23)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.239

## 1.0.0-rc.236 (2026-11-23)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.238

## 1.0.0-rc.235 (2026-11-23)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.237

## 1.0.0-rc.234 (2026-11-22)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.237
- Updated uikit to 1.0.0-rc.236

## 1.0.0-rc.233 (2026-11-22)

### Features

- **nv-ohif:** contour interpolation, mirror panes, StackScroll over outputs, livewire scissors ([be361b4c](https://github.com/niivue/mono/commit/be361b4c))
- **nv-ohif:** contour segmentation on NiiVue panes (OHIF contour panel, tools, ops, Sculptor) ([4c20570c](https://github.com/niivue/mono/commit/4c20570c))

### Fixes

- **nv-ohif): each pane hides contour segments by its own representation; docs(nv-mcp:** edit_annotations replace ([bb513cd1](https://github.com/niivue/mono/commit/bb513cd1))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.236
- Updated uikit to 1.0.0-rc.235

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.232 (2026-11-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.235
- Updated uikit to 1.0.0-rc.234

## 1.0.0-rc.231 (2026-11-20)

### Fixes

- #868/#869 review follow-ups ([#868](https://github.com/niivue/mono/issues/868), [#869](https://github.com/niivue/mono/issues/869))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.234
- Updated uikit to 1.0.0-rc.233

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.230 (2026-11-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.233
- Updated uikit to 1.0.0-rc.232

## 1.0.0-rc.229 (2026-11-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.232
- Updated uikit to 1.0.0-rc.231

## 1.0.0-rc.228 (2026-11-19)

### Features

- **niivue:** slide Bidirectional and Arrow tools; drawings load within 0.05 voxel ([b5b3f0c6](https://github.com/niivue/mono/commit/b5b3f0c6))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.231
- Updated uikit to 1.0.0-rc.230

### Thank You

- neurolabusc

## 1.0.0-rc.227 (2026-11-19)

### Features

- **niivue:** drag any shown shape's handle; editable bidirectional and angles ([954ecf1a](https://github.com/niivue/mono/commit/954ecf1a))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.230
- Updated uikit to 1.0.0-rc.229

### Thank You

- neurolabusc

## 1.0.0-rc.226 (2026-11-19)

### Fixes

- **niivue:** slide annotation tools with a fixed point count take exactly it ([3cb3829d](https://github.com/niivue/mono/commit/3cb3829d))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.229
- Updated uikit to 1.0.0-rc.228

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.225 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.228
- Updated uikit to 1.0.0-rc.227

## 1.0.0-rc.224 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.227
- Updated uikit to 1.0.0-rc.226

## 1.0.0-rc.223 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.226
- Updated uikit to 1.0.0-rc.225

## 1.0.0-rc.222 (2026-11-18)

### Features

- **nv-mcp:** edit_drawing fill drives drawShapeFill ([ab416eda](https://github.com/niivue/mono/commit/ab416eda))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.225
- Updated uikit to 1.0.0-rc.224

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.221 (2026-11-18)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.224
- Updated uikit to 1.0.0-rc.223

## 1.0.0-rc.220 (2026-11-18)

### Features

- **niivue:** OHIF parity closeout core ([5d0a933f](https://github.com/niivue/mono/commit/5d0a933f))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.223
- Updated uikit to 1.0.0-rc.222

### Thank You

- neurolabusc

## 1.0.0-rc.219 (2026-11-18)

### Features

- **nv-mcp:** tools for a slide viewer's annotations ([dcf83428](https://github.com/niivue/mono/commit/dcf83428))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.218 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.222
- Updated uikit to 1.0.0-rc.221

## 1.0.0-rc.217 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.221
- Updated uikit to 1.0.0-rc.220

## 1.0.0-rc.216 (2026-11-17)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.219

## 1.0.0-rc.215 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.220
- Updated uikit to 1.0.0-rc.218

## 1.0.0-rc.214 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.219
- Updated uikit to 1.0.0-rc.217

## 1.0.0-rc.213 (2026-11-17)

### Features

- **niivue:** measureAngle, measureCobbAngle; click-to-place bidirectional short axis ([f3b51b62](https://github.com/niivue/mono/commit/f3b51b62))
- **niivue:** measurePoint annotation reads the base value at a clicked voxel ([997005a0](https://github.com/niivue/mono/commit/997005a0))

### Fixes

- **niivue:** close-click test in bounds-local pixels; nv-mcp removes several annotations, undoably ([#834](https://github.com/niivue/mono/issues/834))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.218
- Updated uikit to 1.0.0-rc.216

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.212 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.217
- Updated uikit to 1.0.0-rc.215

## 1.0.0-rc.211 (2026-11-17)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.216
- Updated uikit to 1.0.0-rc.214

## 1.0.0-rc.210 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.215
- Updated uikit to 1.0.0-rc.213

## 1.0.0-rc.209 (2026-11-16)

### Fixes

- **niivue:** ROI stats on the anchor plane, sub-voxel geometric area ([#818](https://github.com/niivue/mono/issues/818))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.214
- Updated uikit to 1.0.0-rc.212

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.208 (2026-11-16)

### Fixes

- **niivue:** redraw when annotationIsDrawnFromCenter changes; expose it in nv-mcp ([#817](https://github.com/niivue/mono/issues/817))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.213
- Updated uikit to 1.0.0-rc.211

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.207 (2026-11-16)

### Fixes

- **niivue:** click-to-place ends a shape on an oblique slice; turning it off drops the preview ([#815](https://github.com/niivue/mono/issues/815))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.212
- Updated uikit to 1.0.0-rc.210

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.206 (2026-11-16)

### Fixes

- **niivue:** refuse a raw drawing of other dims; document drawing restore supersedes a pending loadDrawing ([#819](https://github.com/niivue/mono/issues/819))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.211
- Updated uikit to 1.0.0-rc.209

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.205 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.210
- Updated uikit to 1.0.0-rc.208

## 1.0.0-rc.204 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.209
- Updated uikit to 1.0.0-rc.207

## 1.0.0-rc.203 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.208
- Updated uikit to 1.0.0-rc.206

## 1.0.0-rc.202 (2026-11-16)

### Features

- cull hidden mesh labels, PAQD hidden labels, legend solo ([eac95fd0](https://github.com/niivue/mono/commit/eac95fd0))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.207
- Updated uikit to 1.0.0-rc.205

### Thank You

- neurolabusc

## 1.0.0-rc.201 (2026-11-16)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.206
- Updated uikit to 1.0.0-rc.204

## 1.0.0-rc.200 (2026-11-15)

### Chores

- ⚠️  remove nv-ext-isosurface and the MCP add_isosurface tool ([#757](https://github.com/niivue/mono/issues/757))

### Breaking Changes

- remove nv-ext-isosurface and the MCP add_isosurface tool  ([#757](https://github.com/niivue/mono/issues/757))
  @niivue/nv-ext-isosurface is removed, and nv-mcp no longer
  offers add_isosurface or NiiVueHost.isosurface.

### Updated Dependencies

- Updated niivue to 1.0.0-rc.205
- Updated uikit to 1.0.0-rc.203

### Thank You

- neurolabusc

## 1.0.0-rc.199 (2026-11-14)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.204
- Updated uikit to 1.0.0-rc.202

## 1.0.0-rc.198 (2026-11-14)

### Features

- **examples:** clean up the microscopy and atlas demos ([bd6f89bf](https://github.com/niivue/mono/commit/bd6f89bf))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.203
- Updated uikit to 1.0.0-rc.201

### Thank You

- neurolabusc

## 1.0.0-rc.197 (2026-11-14)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.202
- Updated uikit to 1.0.0-rc.200

## 1.0.0-rc.196 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.201
- Updated uikit to 1.0.0-rc.199

## 1.0.0-rc.195 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.200
- Updated uikit to 1.0.0-rc.198

## 1.0.0-rc.194 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.199
- Updated uikit to 1.0.0-rc.197

## 1.0.0-rc.193 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.198
- Updated uikit to 1.0.0-rc.196

## 1.0.0-rc.192 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.197
- Updated uikit to 1.0.0-rc.195

## 1.0.0-rc.191 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.196
- Updated uikit to 1.0.0-rc.194

## 1.0.0-rc.190 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.195
- Updated uikit to 1.0.0-rc.193

## 1.0.0-rc.189 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.194
- Updated uikit to 1.0.0-rc.192

## 1.0.0-rc.188 (2026-11-13)

### Features

- **nv-ext-tile:** add a labels option to streamOmeZarr ([f8467f4f](https://github.com/niivue/mono/commit/f8467f4f))

### Fixes

- **nv-ext-tile:** stream a segmentation in its image-label colours ([dea03573](https://github.com/niivue/mono/commit/dea03573))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.193
- Updated uikit to 1.0.0-rc.191

### Thank You

- neurolabusc

## 1.0.0-rc.187 (2026-11-13)

### Features

- **nv-mcp:** show OME-Zarr label colours and add an isosurface tool ([e97ddd45](https://github.com/niivue/mono/commit/e97ddd45))

### Fixes

- **nv-mcp:** add_isosurface leaves the timepoint to the store, names the chosen channel ([aed19aa6](https://github.com/niivue/mono/commit/aed19aa6))
- **nv-mcp:** add_isosurface surfaces the frame shown and names its channel ([8a13500e](https://github.com/niivue/mono/commit/8a13500e))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.192
- Updated uikit to 1.0.0-rc.190

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.186 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.191
- Updated uikit to 1.0.0-rc.189

## 1.0.0-rc.185 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.190
- Updated uikit to 1.0.0-rc.188

## 1.0.0-rc.184 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.189
- Updated uikit to 1.0.0-rc.187

## 1.0.0-rc.183 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.188
- Updated uikit to 1.0.0-rc.186

## 1.0.0-rc.182 (2026-11-13)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.187
- Updated uikit to 1.0.0-rc.185

## 1.0.0-rc.181 (2026-11-12)

### Features

- **niivue, nv-mcp:** tile lane C slide engine (request owners, LOD, frame plan, memory cap, planes, placement, labels) ([ab973380](https://github.com/niivue/mono/commit/ab973380))

### Fixes

- **niivue,nv-mcp:** PR 748 review findings ([a8c8c787](https://github.com/niivue/mono/commit/a8c8c787))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.186
- Updated uikit to 1.0.0-rc.184

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.180 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.185
- Updated uikit to 1.0.0-rc.183

## 1.0.0-rc.179 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.184
- Updated uikit to 1.0.0-rc.182

## 1.0.0-rc.178 (2026-11-12)

### Features

- **niivue, nv-mcp, nv-ext-isosurface:** tile lane E volumes (lazy frames, restore, readout, histogram, picking, streamed stacks, isosurface) ([8e60f2b4](https://github.com/niivue/mono/commit/8e60f2b4))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.183
- Updated uikit to 1.0.0-rc.181

### Thank You

- neurolabusc

## 1.0.0-rc.177 (2026-11-12)

### Features

- slide viewer shell (createSlideView) for every NVSlide consumer ([7c86bb87](https://github.com/niivue/mono/commit/7c86bb87))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.182
- Updated uikit to 1.0.0-rc.180

### Thank You

- neurolabusc

## 1.0.0-rc.176 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.181
- Updated uikit to 1.0.0-rc.179

## 1.0.0-rc.175 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.180
- Updated uikit to 1.0.0-rc.178

## 1.0.0-rc.174 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.179
- Updated uikit to 1.0.0-rc.177

## 1.0.0-rc.173 (2026-11-12)

### Features

- lazy OME-Zarr time (VolumeFrameSource) and label stores ([5d13803f](https://github.com/niivue/mono/commit/5d13803f))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.178
- Updated uikit to 1.0.0-rc.176

### Thank You

- neurolabusc

## 1.0.0-rc.172 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.177
- Updated uikit to 1.0.0-rc.175

## 1.0.0-rc.171 (2026-11-12)

### Features

- slide readout in locationChange, slide panes and MCP ([d0bcff89](https://github.com/niivue/mono/commit/d0bcff89))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.176
- Updated uikit to 1.0.0-rc.174

### Thank You

- neurolabusc

## 1.0.0-rc.170 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.175
- Updated uikit to 1.0.0-rc.173

## 1.0.0-rc.169 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.174
- Updated uikit to 1.0.0-rc.172

## 1.0.0-rc.168 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.173
- Updated uikit to 1.0.0-rc.171

## 1.0.0-rc.167 (2026-11-12)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.172
- Updated uikit to 1.0.0-rc.170

## 1.0.0-rc.166 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.171
- Updated uikit to 1.0.0-rc.169

## 1.0.0-rc.165 (2026-11-11)

### Fixes

- **nv-mcp:** return the screenshot crop size so a scaled bounded capture maps back ([69a638c8](https://github.com/niivue/mono/commit/69a638c8))
- **nv-mcp:** report the screenshot's crop origin for map_point ([7b1c73e8](https://github.com/niivue/mono/commit/7b1c73e8))
- **nv-mcp:** take screenshots through NiiVue's getCanvasImage ([#594](https://github.com/niivue/mono/issues/594))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.164 (2026-11-11)

### Features

- **niivue:** slide plane colour management setter; nv-mcp set_slide color_management ([4512a1fd](https://github.com/niivue/mono/commit/4512a1fd))

### Fixes

- **nv-mcp:** set_slide checks every setter before a change; Codex 727-r1 ([5aded1e8](https://github.com/niivue/mono/commit/5aded1e8))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.170
- Updated uikit to 1.0.0-rc.168

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.163 (2026-11-11)

### Fixes

- **nv-mcp:** ignore edge spaces when set_slide matches a channel name ([c0a1dfbd](https://github.com/niivue/mono/commit/c0a1dfbd))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.169
- Updated uikit to 1.0.0-rc.167

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.162 (2026-11-11)

### Features

- **nv-ext-tile:** honour omero active channels for OME-Zarr volumes and slides ([39a3ef34](https://github.com/niivue/mono/commit/39a3ef34))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.168
- Updated uikit to 1.0.0-rc.166

### Thank You

- neurolabusc

## 1.0.0-rc.161 (2026-11-11)

### Features

- **nv-mcp:** address slide channels by name in set_slide ([881feab1](https://github.com/niivue/mono/commit/881feab1))

### Thank You

- neurolabusc

## 1.0.0-rc.160 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.167
- Updated uikit to 1.0.0-rc.165

## 1.0.0-rc.159 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.166
- Updated uikit to 1.0.0-rc.164

## 1.0.0-rc.158 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.165
- Updated uikit to 1.0.0-rc.163

## 1.0.0-rc.157 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.164
- Updated uikit to 1.0.0-rc.162

## 1.0.0-rc.156 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.163
- Updated uikit to 1.0.0-rc.161

## 1.0.0-rc.155 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.162
- Updated uikit to 1.0.0-rc.160

## 1.0.0-rc.154 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.161
- Updated uikit to 1.0.0-rc.159

## 1.0.0-rc.153 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.160
- Updated uikit to 1.0.0-rc.158

## 1.0.0-rc.152 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.159
- Updated uikit to 1.0.0-rc.157

## 1.0.0-rc.151 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.158
- Updated uikit to 1.0.0-rc.156

## 1.0.0-rc.150 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.157
- Updated uikit to 1.0.0-rc.155

## 1.0.0-rc.149 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.156
- Updated uikit to 1.0.0-rc.154

## 1.0.0-rc.148 (2026-11-11)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.155
- Updated uikit to 1.0.0-rc.153

## 1.0.0-rc.147 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.154
- Updated uikit to 1.0.0-rc.152

## 1.0.0-rc.146 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.153
- Updated uikit to 1.0.0-rc.151

## 1.0.0-rc.145 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.152
- Updated uikit to 1.0.0-rc.150

## 1.0.0-rc.144 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.151
- Updated uikit to 1.0.0-rc.149

## 1.0.0-rc.143 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.150
- Updated uikit to 1.0.0-rc.148

## 1.0.0-rc.142 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.149
- Updated uikit to 1.0.0-rc.147

## 1.0.0-rc.141 (2026-11-10)

### Features

- **niivue,nv-mcp:** slide plane channel API; set_slide sets channels and blend ([#659](https://github.com/niivue/mono/issues/659))

### Fixes

- **nv-mcp:** set_slide checks every requested op before changing the slide ([#672](https://github.com/niivue/mono/issues/672))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.148
- Updated uikit to 1.0.0-rc.146

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.140 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.147
- Updated uikit to 1.0.0-rc.145

## 1.0.0-rc.139 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.146
- Updated uikit to 1.0.0-rc.144

## 1.0.0-rc.138 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.145
- Updated uikit to 1.0.0-rc.143

## 1.0.0-rc.137 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.144
- Updated uikit to 1.0.0-rc.142

## 1.0.0-rc.136 (2026-11-10)

### Fixes

- **nv-mcp:** mesh-layer bindings and refused control writes ([8485c4fa](https://github.com/niivue/mono/commit/8485c4fa))

### Thank You

- neurolabusc

## 1.0.0-rc.135 (2026-11-10)

### Features

- **nv-ext-tile,nv-mcp:** streamOmeZarr frees its manager and workers ([e8f06ff1](https://github.com/niivue/mono/commit/e8f06ff1))
- **nv-mcp:** load OME-Zarr through nv-ext-tile/zarr ([b5c237b6](https://github.com/niivue/mono/commit/b5c237b6))

### Fixes

- **nv-mcp:** name the store on an unparsable OME-Zarr url; OME-Zarr in the data palette ([efb6b015](https://github.com/niivue/mono/commit/efb6b015))
- **nv-ext-tile,nv-mcp:** free a stream removed while it initializes ([2d4cf206](https://github.com/niivue/mono/commit/2d4cf206))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.143
- Updated uikit to 1.0.0-rc.141

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.134 (2026-11-10)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.140

## 1.0.0-rc.133 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.142
- Updated uikit to 1.0.0-rc.139

## 1.0.0-rc.132 (2026-11-10)

### Fixes

- **nv-mcp:** set_volume can show and hide a volume ([f616be34](https://github.com/niivue/mono/commit/f616be34))

### Thank You

- neurolabusc

## 1.0.0-rc.131 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.141
- Updated uikit to 1.0.0-rc.138

## 1.0.0-rc.130 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.140
- Updated uikit to 1.0.0-rc.137

## 1.0.0-rc.129 (2026-11-10)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.139
- Updated uikit to 1.0.0-rc.136

## 1.0.0-rc.128 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.138
- Updated uikit to 1.0.0-rc.135

## 1.0.0-rc.127 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.137
- Updated uikit to 1.0.0-rc.134

## 1.0.0-rc.126 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.136
- Updated uikit to 1.0.0-rc.133

## 1.0.0-rc.125 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.135
- Updated uikit to 1.0.0-rc.132

## 1.0.0-rc.124 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.134
- Updated uikit to 1.0.0-rc.131

## 1.0.0-rc.123 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.133
- Updated uikit to 1.0.0-rc.130

## 1.0.0-rc.122 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.132
- Updated uikit to 1.0.0-rc.129

## 1.0.0-rc.121 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.131
- Updated uikit to 1.0.0-rc.128

## 1.0.0-rc.120 (2026-11-09)

### Features

- **nv-mcp:** set_view rotates and flips slice views ([f1524171](https://github.com/niivue/mono/commit/f1524171))

### Fixes

- **nv-mcp:** set_view checks every value before it writes any ([7afba0c5](https://github.com/niivue/mono/commit/7afba0c5))
- **nv-mcp:** set_view checks rotate and flip before any write ([c2e42b61](https://github.com/niivue/mono/commit/c2e42b61))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.119 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.130
- Updated uikit to 1.0.0-rc.127

## 1.0.0-rc.118 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.129
- Updated uikit to 1.0.0-rc.126

## 1.0.0-rc.117 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.128
- Updated uikit to 1.0.0-rc.125

## 1.0.0-rc.116 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.127
- Updated uikit to 1.0.0-rc.124

## 1.0.0-rc.115 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.126
- Updated uikit to 1.0.0-rc.123

## 1.0.0-rc.114 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.125
- Updated uikit to 1.0.0-rc.122

## 1.0.0-rc.113 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.124
- Updated uikit to 1.0.0-rc.121

## 1.0.0-rc.112 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.123
- Updated uikit to 1.0.0-rc.120

## 1.0.0-rc.111 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.122
- Updated uikit to 1.0.0-rc.119

## 1.0.0-rc.110 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.121
- Updated uikit to 1.0.0-rc.118

## 1.0.0-rc.109 (2026-11-09)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.120
- Updated uikit to 1.0.0-rc.117

## 1.0.0-rc.108 (2026-11-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.119
- Updated uikit to 1.0.0-rc.116

## 1.0.0-rc.107 (2026-11-08)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.115

## 1.0.0-rc.106 (2026-11-08)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.114

## 1.0.0-rc.105 (2026-11-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.118
- Updated uikit to 1.0.0-rc.113

## 1.0.0-rc.104 (2026-11-08)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.117
- Updated uikit to 1.0.0-rc.112

## 1.0.0-rc.103 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.116
- Updated uikit to 1.0.0-rc.111

## 1.0.0-rc.102 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.115
- Updated uikit to 1.0.0-rc.110

## 1.0.0-rc.101 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.114
- Updated uikit to 1.0.0-rc.109

## 1.0.0-rc.100 (2026-11-07)

### Fixes

- **nv-mcp:** refuse a screenshot while NiiVue has no render backend ([b5fee5ce](https://github.com/niivue/mono/commit/b5fee5ce))
- **nv-mcp:** screenshot refuses a stale canvas when NiiVue draws nothing ([2e66eeb9](https://github.com/niivue/mono/commit/2e66eeb9))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.113
- Updated uikit to 1.0.0-rc.108

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.99 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.112
- Updated uikit to 1.0.0-rc.107

## 1.0.0-rc.98 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.111
- Updated uikit to 1.0.0-rc.106

## 1.0.0-rc.97 (2026-11-07)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.110
- Updated uikit to 1.0.0-rc.105

## 1.0.0-rc.96 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.109
- Updated uikit to 1.0.0-rc.104

## 1.0.0-rc.95 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.108
- Updated uikit to 1.0.0-rc.103

## 1.0.0-rc.94 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.107
- Updated uikit to 1.0.0-rc.102

## 1.0.0-rc.93 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.106
- Updated uikit to 1.0.0-rc.101

## 1.0.0-rc.92 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.105
- Updated uikit to 1.0.0-rc.100

## 1.0.0-rc.91 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.104
- Updated uikit to 1.0.0-rc.99

## 1.0.0-rc.90 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.103
- Updated uikit to 1.0.0-rc.98

## 1.0.0-rc.89 (2026-11-06)

### Features

- **niivue:** visibleGroups shows a subset of tract groups, keeping colorBy ([#340](https://github.com/niivue/mono/issues/340))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.102
- Updated uikit to 1.0.0-rc.97

### Thank You

- neurolabusc

## 1.0.0-rc.88 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.101
- Updated uikit to 1.0.0-rc.96

## 1.0.0-rc.87 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.100
- Updated uikit to 1.0.0-rc.95

## 1.0.0-rc.86 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.99
- Updated uikit to 1.0.0-rc.94

## 1.0.0-rc.85 (2026-11-06)

### Fixes

- **nv-mcp:** drop viewport and rotation from the Instance mirror ([f8afde2d](https://github.com/niivue/mono/commit/f8afde2d))
- ⚠️  **niivue:** drop rotation and viewport from NVInstance ([#345](https://github.com/niivue/mono/issues/345))

### Breaking Changes

- **niivue:** drop rotation and viewport from NVInstance  ([#345](https://github.com/niivue/mono/issues/345))
  NVInstance no longer has rotation or viewport. Both were
  ignored; remove them from setInstances / opts.instances calls.
  Closes #345
  Claude-Session: https://claude.ai/code/session_01F6ttnRe1rzpJhKCkc8MraG

### Updated Dependencies

- Updated niivue to 1.0.0-rc.98
- Updated uikit to 1.0.0-rc.93

### Thank You

- neurolabusc

## 1.0.0-rc.84 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.97
- Updated uikit to 1.0.0-rc.92

## 1.0.0-rc.83 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.96
- Updated uikit to 1.0.0-rc.91

## 1.0.0-rc.82 (2026-11-06)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.95
- Updated uikit to 1.0.0-rc.90

## 1.0.0-rc.81 (2026-11-06)

### Fixes

- **nv-mcp:** name the unit of instance positions ([6992cb16](https://github.com/niivue/mono/commit/6992cb16))
- **demo-mcp:** name the scene unit and skip the atlas on a micrometre scan ([257f1109](https://github.com/niivue/mono/commit/257f1109))
- **nv-mcp:** refuse atlas regions on a volume not in millimetres; meshThicknessOn2D is world units ([82d694e0](https://github.com/niivue/mono/commit/82d694e0))
- **nv-mcp:** name the unit for measurements, boxes, annotations, labels and the camera ([bd707bd2](https://github.com/niivue/mono/commit/bd707bd2))
- **nv-mcp:** name the unit in map_point and animate, say world units throughout ([08567440](https://github.com/niivue/mono/commit/08567440))
- **nv-mcp:** report the world unit beside every coordinate ([e2bce052](https://github.com/niivue/mono/commit/e2bce052))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.94
- Updated uikit to 1.0.0-rc.89

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.80 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.93
- Updated uikit to 1.0.0-rc.88

## 1.0.0-rc.79 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.92
- Updated uikit to 1.0.0-rc.87

## 1.0.0-rc.78 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.91
- Updated uikit to 1.0.0-rc.86

## 1.0.0-rc.77 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.90
- Updated uikit to 1.0.0-rc.85

## 1.0.0-rc.76 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.89
- Updated uikit to 1.0.0-rc.84

## 1.0.0-rc.75 (2026-11-05)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.83

## 1.0.0-rc.74 (2026-11-05)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.88
- Updated uikit to 1.0.0-rc.82

## 1.0.0-rc.73 (2026-11-04)

### Features

- **niivue:** corner orientation text option ([3370054c](https://github.com/niivue/mono/commit/3370054c))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.87
- Updated uikit to 1.0.0-rc.81

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.72 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.86
- Updated uikit to 1.0.0-rc.80

## 1.0.0-rc.71 (2026-11-04)

### Features

- **niivue:** add isSagittalNoseLeft, independent of isRadiological ([93debd5d](https://github.com/niivue/mono/commit/93debd5d))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.85
- Updated uikit to 1.0.0-rc.79

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.70 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.84
- Updated uikit to 1.0.0-rc.78

## 1.0.0-rc.69 (2026-11-04)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.83
- Updated uikit to 1.0.0-rc.77

## 1.0.0-rc.68 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.82
- Updated uikit to 1.0.0-rc.76

## 1.0.0-rc.67 (2026-11-03)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.75

## 1.0.0-rc.66 (2026-11-03)

### Fixes

- **niivue:** getDescriptives masks and drawing on another voxel grid ([#337](https://github.com/niivue/mono/issues/337))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.81
- Updated uikit to 1.0.0-rc.74

### Thank You

- neurolabusc

## 1.0.0-rc.65 (2026-11-03)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.80
- Updated uikit to 1.0.0-rc.73

## 1.0.0-rc.64 (2026-11-03)

### Features

- ⚠️  **niivue:** rename alpha blend OVER to UNION ([#358](https://github.com/niivue/mono/issues/358))

### Fixes

- validate layoutInset in setter, options and documents ([#494](https://github.com/niivue/mono/issues/494))
- emit change from loadMatcap and report matcap by name in nv-mcp ([#460](https://github.com/niivue/mono/issues/460), [#462](https://github.com/niivue/mono/issues/462))

### Breaking Changes

- **niivue:** rename alpha blend OVER to UNION  ([#358](https://github.com/niivue/mono/issues/358))
  OVERLAY_ALPHA_BLEND.OVER is now OVERLAY_ALPHA_BLEND.UNION,
  and the nv-mcp volumeOverlayAlphaBlend choice 'over' is now 'union'.
  Numeric value 2 still works.
  Claude-Session: https://claude.ai/code/session_01F6ttnQfdKTLt8jfvVRr7i4

### Updated Dependencies

- Updated niivue to 1.0.0-rc.79
- Updated uikit to 1.0.0-rc.72

### Thank You

- Claude
- neurolabusc

## 1.0.0-rc.63 (2026-11-03)

### Fixes

- **niivue:** stop a waiting rebuild at destroy; settle the lock holder with its own pass ([9b370f96](https://github.com/niivue/mono/commit/9b370f96))
- **niivue:** settle each coalesced caller with its own pass ([#466](https://github.com/niivue/mono/issues/466))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.78
- Updated uikit to 1.0.0-rc.71

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.62 (2026-11-03)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.70

## 1.0.0-rc.61 (2026-11-03)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.69

## 1.0.0-rc.60 (2026-11-03)

### Fixes

- settle post-destroy update callers and document unreported rebuild failures ([1225f424](https://github.com/niivue/mono/commit/1225f424))
- preserve update waiter ownership and report settings timeouts ([8ea97e22](https://github.com/niivue/mono/commit/8ea97e22))
- **niivue:** settle queued GPU-update callers on view takeover and destroy ([#466](https://github.com/niivue/mono/issues/466))
- **nv-mcp:** answer set_options once the GPU rebuild it started settles ([#447](https://github.com/niivue/mono/issues/447))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.77
- Updated uikit to 1.0.0-rc.68

### Thank You

- Chris Drake
- Claude
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.59 (2026-11-03)

### Features

- **nv-mcp:** set_plane_outlines drives nv.planeOutlines ([b487c135](https://github.com/niivue/mono/commit/b487c135))

### Fixes

- union retiree groups as a disjoint set; audit tidy-ups ([9ee5fead](https://github.com/niivue/mono/commit/9ee5fead))
- final audit nits for plane outlines; demo README names the default ([9dfaf579](https://github.com/niivue/mono/commit/9dfaf579))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.76
- Updated uikit to 1.0.0-rc.67

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.58 (2026-11-02)

### Fixes

- **nv-mcp:** review fixes for non-finite states ([c21a45b5](https://github.com/niivue/mono/commit/c21a45b5))
- **nv-mcp:** carry NiiVue's non-finite states over JSON ([#493](https://github.com/niivue/mono/issues/493))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.57 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.75
- Updated uikit to 1.0.0-rc.66

## 1.0.0-rc.56 (2026-11-02)

### Fixes

- **nv-mcp:** drawNow sizes the canvas by NiiVue's pixel ratio ([#464](https://github.com/niivue/mono/issues/464))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.74
- Updated uikit to 1.0.0-rc.65

### Thank You

- neurolabusc

## 1.0.0-rc.55 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.73
- Updated uikit to 1.0.0-rc.64

## 1.0.0-rc.54 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.72
- Updated uikit to 1.0.0-rc.63

## 1.0.0-rc.53 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.71
- Updated uikit to 1.0.0-rc.62

## 1.0.0-rc.52 (2026-11-02)

### Features

- **niivue:** layoutInset; demo toolbars, uikit pages and local site fixes ([#488](https://github.com/niivue/mono/issues/488))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.70
- Updated uikit to 1.0.0-rc.61

### Thank You

- neurolabusc

## 1.0.0-rc.51 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.69
- Updated uikit to 1.0.0-rc.60

## 1.0.0-rc.50 (2026-11-02)

### Fixes

- **niivue:** mesh slab follows the displayed voxel plane ([#451](https://github.com/niivue/mono/issues/451))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.68
- Updated uikit to 1.0.0-rc.59

### Thank You

- neurolabusc

## 1.0.0-rc.49 (2026-11-02)

### Fixes

- **nv-mcp:** check set_volume's window before changing anything ([e14a4749](https://github.com/niivue/mono/commit/e14a4749))
- audit fixes for the colormap window paths ([#481](https://github.com/niivue/mono/pull/481))
- **niivue:** CT colormap window for streamed volumes, one bound and re-sent maps ([#395](https://github.com/niivue/mono/issues/395))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.67
- Updated uikit to 1.0.0-rc.58

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.48 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.66
- Updated uikit to 1.0.0-rc.57

## 1.0.0-rc.47 (2026-11-02)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.65
- Updated uikit to 1.0.0-rc.56

## 1.0.0-rc.46 (2026-11-01)

### Features

- **niivue:** cinematic isStochasticLighting, one shadow/AO sample per ray ([8ed98530](https://github.com/niivue/mono/commit/8ed98530))
- **niivue:** cinematicFrameMs GPU timing; cinematic audit fixes ([f99f2a42](https://github.com/niivue/mono/commit/f99f2a42))
- **niivue:** standard overlays in cinematic mode ([8ad132f5](https://github.com/niivue/mono/commit/8ad132f5))
- **nv-mcp:** cinematic render mode and volumeCinematic setting ([7cd777f4](https://github.com/niivue/mono/commit/7cd777f4))
- **nv-mcp:** set_volume hidden_labels and isLegendToggleEnabled setting ([bc425897](https://github.com/niivue/mono/commit/bc425897))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.64
- Updated uikit to 1.0.0-rc.55

### Thank You

- neurolabusc

## 1.0.0-rc.45 (2026-11-01)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.63
- Updated uikit to 1.0.0-rc.54

## 1.0.0-rc.44 (2026-10-31)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.62
- Updated uikit to 1.0.0-rc.53

## 1.0.0-rc.43 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.61
- Updated uikit to 1.0.0-rc.52

## 1.0.0-rc.42 (2026-10-30)

### Features

- **niivue:** expose nv.version and report it in nv-mcp capabilities ([#257](https://github.com/niivue/mono/issues/257))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.60
- Updated uikit to 1.0.0-rc.51

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.41 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.59
- Updated uikit to 1.0.0-rc.50

## 1.0.0-rc.40 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.58
- Updated uikit to 1.0.0-rc.49

## 1.0.0-rc.39 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.57
- Updated uikit to 1.0.0-rc.48

## 1.0.0-rc.38 (2026-10-30)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.56
- Updated uikit to 1.0.0-rc.47

## 1.0.0-rc.37 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.55
- Updated uikit to 1.0.0-rc.46

## 1.0.0-rc.36 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.54
- Updated uikit to 1.0.0-rc.45

## 1.0.0-rc.35 (2026-10-29)

### Features

- **niivue:** crosscut2 mesh shader and meshCrosscutWidth ([#92](https://github.com/niivue/mono/issues/92), [#91](https://github.com/niivue/mono/issues/91))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.53
- Updated uikit to 1.0.0-rc.44

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.34 (2026-10-29)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.43

## 1.0.0-rc.33 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.52
- Updated uikit to 1.0.0-rc.42

## 1.0.0-rc.32 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.51
- Updated uikit to 1.0.0-rc.41

## 1.0.0-rc.31 (2026-10-29)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.50
- Updated uikit to 1.0.0-rc.40

## 1.0.0-rc.30 (2026-10-29)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.39

## 1.0.0-rc.29 (2026-10-29)

### Features

- ⚠️  **niivue:** make per-item isLegendVisible work; one legend flag name ([#350](https://github.com/niivue/mono/issues/350), [#376](https://github.com/niivue/mono/issues/376))

### Breaking Changes

- **niivue:** make per-item isLegendVisible work; one legend flag name  ([#350](https://github.com/niivue/mono/issues/350), [#376](https://github.com/niivue/mono/issues/376))
  signal display option `showLegend` is renamed
  `isLegendVisible` (loadSignals, addSignal, setSignal).
  Closes #350.
  Closes #376.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Updated Dependencies

- Updated niivue to 1.0.0-rc.49
- Updated uikit to 1.0.0-rc.38

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.28 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.48
- Updated uikit to 1.0.0-rc.37

## 1.0.0-rc.27 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.47
- Updated uikit to 1.0.0-rc.36

## 1.0.0-rc.26 (2026-10-28)

### Fixes

- **niivue:** step-size opacity correction for the 3D overlay pass ([#366](https://github.com/niivue/mono/issues/366))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.46
- Updated uikit to 1.0.0-rc.35

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.25 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.45
- Updated uikit to 1.0.0-rc.34

## 1.0.0-rc.24 (2026-10-28)

### Fixes

- **niivue:** give each volume its own texture cache entry ([#346](https://github.com/niivue/mono/issues/346))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.44
- Updated uikit to 1.0.0-rc.33

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.23 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.43
- Updated uikit to 1.0.0-rc.32

## 1.0.0-rc.22 (2026-10-28)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.42
- Updated uikit to 1.0.0-rc.31

## 1.0.0-rc.21 (2026-10-28)

### Fixes

- **uikit:** let the browser file picker offer .nii.gz files on macOS ([#341](https://github.com/niivue/mono/issues/341))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.30

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.20 (2026-10-28)

### Fixes

- **nv-mcp:** refuse set_mesh before changing anything ([34a7fd21](https://github.com/niivue/mono/commit/34a7fd21))
- **nv-mcp:** translate set_mesh colorBy direction and refuse unknown modes ([#339](https://github.com/niivue/mono/issues/339))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.19 (2026-10-28)

### Fixes

- **nv-mcp:** say why describe_volume has no statistics ([#338](https://github.com/niivue/mono/issues/338))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.18 (2026-10-27)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.41
- Updated uikit to 1.0.0-rc.29

## 1.0.0-rc.17 (2026-10-27)

### Features

- **nv-mcp:** draw label tables through the unified colormap API ([48ebfe88](https://github.com/niivue/mono/commit/48ebfe88))

### Fixes

- **nv-mcp:** register an overlay's label table only once its file loads ([#257](https://github.com/niivue/mono/issues/257))
- **nv-mcp:** register a fetched label table only once add_overlay is accepted ([8958fe00](https://github.com/niivue/mono/commit/8958fe00))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.40
- Updated uikit to 1.0.0-rc.28

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.16 (2026-10-26)

### Fixes

- **nv-mcp:** refuse options a read-back cannot tell apart ([9b890cdc](https://github.com/niivue/mono/commit/9b890cdc))
- **nv-mcp:** follow-ups from the #357, #359 and #361 reviews ([#357](https://github.com/niivue/mono/issues/357), [#359](https://github.com/niivue/mono/issues/359), [#361](https://github.com/niivue/mono/issues/361))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.39
- Updated uikit to 1.0.0-rc.27

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.15 (2026-10-26)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.38
- Updated uikit to 1.0.0-rc.26

## 1.0.0-rc.14 (2026-10-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.37
- Updated uikit to 1.0.0-rc.25

## 1.0.0-rc.13 (2026-10-23)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.36
- Updated uikit to 1.0.0-rc.24

## 1.0.0-rc.12 (2026-10-23)

### Features

- **nv-mcp:** bind controls to mesh layers and mesh colour ([63c6b07e](https://github.com/niivue/mono/commit/63c6b07e))

### Fixes

- **nv-mcp:** say a mesh could not be read instead of a kind error ([c2d308fd](https://github.com/niivue/mono/commit/c2d308fd))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.11 (2026-10-23)

### Features

- **niivue:** fuse volumes[0] with the overlays as a channel stack ([#365](https://github.com/niivue/mono/issues/365))
- **niivue:** add OVERLAY_COLOR_BLEND.MAX channel fusion ([#363](https://github.com/niivue/mono/issues/363))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.35
- Updated uikit to 1.0.0-rc.23

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.10 (2026-10-23)

### Features

- **nv-mcp:** let a select control write numeric values to its binding ([8233f630](https://github.com/niivue/mono/commit/8233f630))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.9 (2026-10-23)

### Fixes

- **nv-mcp:** announce where an animate move of the crosshair or cut ends ([fcd51c7f](https://github.com/niivue/mono/commit/fcd51c7f))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.8 (2026-10-23)

### Features

- **niivue:** add ordered source-over colour blend for overlays ([#90](https://github.com/niivue/mono/issues/90))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.34
- Updated uikit to 1.0.0-rc.22

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.7 (2026-10-21)

### Features

- ⚠️  **niivue:** remove vestigial isPositionInMM ([36546908](https://github.com/niivue/mono/commit/36546908))

### Breaking Changes

- **niivue:** remove vestigial isPositionInMM  ([36546908](https://github.com/niivue/mono/commit/36546908))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.33
- Updated uikit to 1.0.0-rc.21

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.6 (2026-10-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.32
- Updated uikit to 1.0.0-rc.20

## 1.0.0-rc.5 (2026-10-21)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.31
- Updated uikit to 1.0.0-rc.19

## 1.0.0-rc.4 (2026-10-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.30
- Updated uikit to 1.0.0-rc.18

## 1.0.0-rc.3 (2026-10-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.29
- Updated uikit to 1.0.0-rc.17

## 1.0.0-rc.2 (2026-10-20)

### Updated Dependencies

- Updated niivue to 1.0.0-rc.28
- Updated uikit to 1.0.0-rc.16

## 1.0.0-rc.1 (2026-10-20)

### Features

- **nv-mcp:** draw a vector field as direction colours with set_volume v1 ([8f8f643b](https://github.com/niivue/mono/commit/8f8f643b))
- **nv-mcp:** outline boxes on the render with set_boxes ([70fbe7a9](https://github.com/niivue/mono/commit/70fbe7a9))
- **nv-mcp:** set the style annotations drawn by hand take ([46cb02a9](https://github.com/niivue/mono/commit/46cb02a9))
- **nv-mcp:** add set_instances so an agent can build a global3d scene ([#342](https://github.com/niivue/mono/issues/342))
- **nv-mcp:** count labels of a mask volume in describe_volume ([#326](https://github.com/niivue/mono/issues/326))
- **nv-mcp:** animate the scene to a target state through the tools ([93cf3775](https://github.com/niivue/mono/commit/93cf3775))
- **nv-mcp:** write voxel values and vertex positions through the tools ([cb04cd12](https://github.com/niivue/mono/commit/cb04cd12))
- **nv-mcp:** let an agent add, list, change and remove page controls ([2e386df3](https://github.com/niivue/mono/commit/2e386df3))
- **nv-mcp:** label bricks of an exploded volume from an agent ([80f3ada9](https://github.com/niivue/mono/commit/80f3ada9))
- **nv-mcp:** add a data palette an agent loads from by id ([a544f6bf](https://github.com/niivue/mono/commit/a544f6bf))
- **nv-mcp:** bind controls to mesh, tract and connectome options ([60806d48](https://github.com/niivue/mono/commit/60806d48))
- **nv-mcp:** draw agent controls on the canvas with UIKit ([a922912b](https://github.com/niivue/mono/commit/a922912b))
- **nv-mcp:** bind controls to settings, the view, volumes, dialogs and actions ([039ac48e](https://github.com/niivue/mono/commit/039ac48e))
- **demo-mcp:** add a demo app for nv-mcp and a guide to connecting agents ([e05ce384](https://github.com/niivue/mono/commit/e05ce384))
- **nv-mcp:** add viewport, slide, chunk and document tools ([666873ab](https://github.com/niivue/mono/commit/666873ab))
- **nv-mcp:** add signal and graph tools ([35006afa](https://github.com/niivue/mono/commit/35006afa))
- **nv-mcp:** add drawing, annotation and measurement tools ([ce119946](https://github.com/niivue/mono/commit/ce119946))
- **nv-mcp:** add mesh tools ([6e72d718](https://github.com/niivue/mono/commit/6e72d718))
- **nv-mcp:** add add_colormap, set_font and set_custom_layout ([4e7b2aa0](https://github.com/niivue/mono/commit/4e7b2aa0))
- **nv-mcp:** add get_options, set_options and capabilities ([1002a0cc](https://github.com/niivue/mono/commit/1002a0cc))
- **nv-mcp:** add the settings table ([d42368d6](https://github.com/niivue/mono/commit/d42368d6))
- **nv-mcp:** add tools to step, transform, remove, reorder and describe volumes ([ed4ece46](https://github.com/niivue/mono/commit/ed4ece46))
- **nv-mcp:** add overlays and change how a volume is drawn ([ddbb9450](https://github.com/niivue/mono/commit/ddbb9450))
- **nv-mcp:** find and go to atlas regions ([fffae82b](https://github.com/niivue/mono/commit/fffae82b))
- **nv-mcp:** move the crosshair to a point and cut the clip plane ([28382068](https://github.com/niivue/mono/commit/28382068))
- **nv-mcp:** drive the camera and the view, and take a screenshot ([d11caa41](https://github.com/niivue/mono/commit/d11caa41))
- **nv-mcp:** load a volume and read the scene ([d760f77d](https://github.com/niivue/mono/commit/d760f77d))
- **nv-mcp:** name planes and view layouts ([fd76049c](https://github.com/niivue/mono/commit/fd76049c))
- **nv-mcp:** add the browser client and view adapter ([e781be7f](https://github.com/niivue/mono/commit/e781be7f))
- **nv-mcp:** add the MCP server, HTTP end and tab tools ([0e1fd59d](https://github.com/niivue/mono/commit/0e1fd59d))
- **nv-mcp:** add the package, wire protocol and tab bridge ([7d9ca08b](https://github.com/niivue/mono/commit/7d9ca08b))

### Fixes

- **nv-mcp:** keep a volume control bound to its volume, not its index ([92a4494c](https://github.com/niivue/mono/commit/92a4494c))
- **nv-mcp:** refuse instances NiiVue would draw from another volume ([e63f0ab8](https://github.com/niivue/mono/commit/e63f0ab8))
- **nv-mcp:** keep only the annotation style fields NiiVue reads ([45db52bc](https://github.com/niivue/mono/commit/45db52bc))
- **nv-mcp:** drop canvas tile angles NiiVue never draws, clear with no volume ([1bfcad8f](https://github.com/niivue/mono/commit/1bfcad8f))
- **nv-mcp:** check before writing in set_camera and set_volume v1 ([6c451749](https://github.com/niivue/mono/commit/6c451749))
- **nv-mcp:** keep a later spread when set_volume also untiles ([7cc780af](https://github.com/niivue/mono/commit/7cc780af))
- **nv-mcp:** keep the latest spread across controls and set_volume ([471e1b5c](https://github.com/niivue/mono/commit/471e1b5c))
- **nv-mcp:** keep the latest spread across controls bound to one volume ([da16daeb](https://github.com/niivue/mono/commit/da16daeb))
- **nv-mcp:** keep the latest spread when a slider moves during tiling ([c1400103](https://github.com/niivue/mono/commit/c1400103))
- **nv-mcp:** let a control bind how far a volume's bricks are spread ([67e59677](https://github.com/niivue/mono/commit/67e59677))
- **nv-mcp:** show what the target holds after an agent write, and time it out ([#273](https://github.com/niivue/mono/issues/273))
- **nv-mcp:** report a late NiiVue write failure in the control tool result ([#271](https://github.com/niivue/mono/issues/271))

### Updated Dependencies

- Updated niivue to 1.0.0-rc.27
- Updated uikit to 1.0.0-rc.15

### Thank You

- Chris Drake
- Claude Opus 5.5
- Taylor Hanayik @hanayik