## 1.0.0-rc.381 (2027-01-02)

### Fixes

- **niivue:** files dropped together no longer replace each other ([#1123](https://github.com/niivue/mono/pull/1123))

### Thank You

- Chris Rorden

## 1.0.0-rc.380 (2027-01-02)

### Fixes

- **niivue:** voxel lookup, canvas size, events and docs from 1.0 migrations ([#1122](https://github.com/niivue/mono/pull/1122))

### Thank You

- Chris Rorden

## 1.0.0-rc.379 (2027-01-02)

### Features

- **niivue:** volumeLayerDepthFade sets how much depth hides overlays in the 3D render ([#1121](https://github.com/niivue/mono/pull/1121))

### Thank You

- Chris Rorden

## 1.0.0-rc.378 (2027-01-01)

### Features

- **ipyniivue:** scene memory, HTML export and array meshes; version 3.0.0rc6 ([#1118](https://github.com/niivue/mono/pull/1118))

### Thank You

- Chris Rorden
- Claude Opus 5.6

## 1.0.0-rc.377 (2026-12-31)

### Features

- **niivue:** ship a single-file WebGL2 build ([#1114](https://github.com/niivue/mono/pull/1114))

### Thank You

- Chris Rorden

## 1.0.0-rc.376 (2026-12-31)

### Fixes

- **niivue:** return the shown frame from setFrame4D ([#1112](https://github.com/niivue/mono/pull/1112), [#1111](https://github.com/niivue/mono/issues/1111))

### Thank You

- Chris Rorden
- Claude Opus 5.6

## 1.0.0-rc.375 (2026-12-30)

### Features

- ⚠️  **nv-mcp:** sample a point and require a tab when several are open ([#1108](https://github.com/niivue/mono/pull/1108))

### Breaking Changes

- **nv-mcp:** sample a point and require a tab when several are open  ([#1108](https://github.com/niivue/mono/pull/1108))
  nv-mcp calls without tab need use_tab when several tabs are open; AnswerOptions.withTab is removed.
  * fix(niivue): preserve raster editing mode when loading a document
  * fix: keep MCP calls on their own tab and labels on the shown frame
  An unnamed MCP call waits only for the chosen or sole tab, and fails at once when another tab may be reloading, so an edit cannot reach another viewer or be overtaken. Loading a document keeps the raster editing mode for the fill policy and change events. Label centroids follow the shown frame, and gaps in a sparse label table have no name.

### Thank You

- Chris Rorden

## 1.0.0-rc.374 (2026-12-30)

### Features

- **niivue:** let 3D gestures move the camera or the clip plane ([#1107](https://github.com/niivue/mono/pull/1107), [#1104](https://github.com/niivue/mono/issues/1104))

### Thank You

- Chris Rorden

## 1.0.0-rc.373 (2026-12-30)

### Features

- ⚠️  **ipyniivue:** version 3.0.0rc2 with a Python gallery ([#1105](https://github.com/niivue/mono/pull/1105))

### Breaking Changes

- **ipyniivue:** version 3.0.0rc2 with a Python gallery  ([#1105](https://github.com/niivue/mono/pull/1105))
  the ipyniivue 2.x Python API is replaced; the package docs
  have a table for moving from version 2.

### Updated Dependencies

- Updated uikit to 1.0.0-rc.268

### Thank You

- Chris Rorden

## 1.0.0-rc.372 (2026-12-30)

### Features

- **niivue:** hold all calibrated geometry in mm ([#1106](https://github.com/niivue/mono/pull/1106))

### Thank You

- Chris Rorden

## 1.0.0-rc.371 (2026-12-29)

### Features

- **niivue:** checkerboard comparison of two volumes ([#1102](https://github.com/niivue/mono/pull/1102), [#1099](https://github.com/niivue/mono/issues/1099))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.267

### Thank You

- Chris Rorden

## 1.0.0-rc.370 (2026-12-29)

### Features

- **niivue:** read and display dense CIFTI-2 files ([#1101](https://github.com/niivue/mono/pull/1101))

### Thank You

- Chris Rorden

## 1.0.0-rc.369 (2026-12-29)

### Fixes

- **niivue:** 1.0 closeout issues ([#1100](https://github.com/niivue/mono/pull/1100))

### Thank You

- Chris Rorden
- Claude Opus 5.6

## 1.0.0-rc.368 (2026-12-28)

### Features

- **nv-ext-tile:** read RGB JPEG-XL OME-Zarr, and window sparse masks ([#1098](https://github.com/niivue/mono/pull/1098))

### Thank You

- Chris Rorden

## 1.0.0-rc.367 (2026-12-28)

### Features

- **niivue:** refit the scene to moved mesh vertices, and read all GIFTI label tables ([#1097](https://github.com/niivue/mono/pull/1097))

### Thank You

- Chris Rorden

## 1.0.0-rc.366 (2026-12-28)

### Features

- **niivue:** hide mesh layer values above calMax, and negatives below calMin ([#1096](https://github.com/niivue/mono/pull/1096))

### Thank You

- Chris Rorden

## 1.0.0-rc.365 (2026-12-28)

### Performance

- sharper-sooner slide tiles for TIFF, OME-Zarr and DICOM ([#1094](https://github.com/niivue/mono/pull/1094))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.266

### Thank You

- Chris Rorden

## 1.0.0-rc.364 (2026-12-27)

### Fixes

- hero tile settings, the slide demo's Source menu and stale feature docs ([#1093](https://github.com/niivue/mono/pull/1093))

### Thank You

- Chris Rorden

## 1.0.0-rc.363 (2026-12-27)

### Fixes

- **niivue:** viewers destroyed while attaching, wide legends on WebGPU and partial 4D saves ([#1092](https://github.com/niivue/mono/pull/1092))

### Thank You

- Chris Rorden

## 1.0.0-rc.362 (2026-12-27)

### Features

- **niivue:** int64 volumes, custom fetch and smooth overlay reslicing ([#992](https://github.com/niivue/mono/pull/992), [#1091](https://github.com/niivue/mono/pull/1091))

### Thank You

- Chris Rorden

## 1.0.0-rc.361 (2026-12-27)

### Performance

- read slide tiles concurrently in Chromium by bypassing its HTTP cache ([#1089](https://github.com/niivue/mono/pull/1089))

### Thank You

- Chris Rorden

## 1.0.0-rc.360 (2026-12-27)

### Fixes

- follow-ups from the 2026-12-26 post-merge reviews ([#1088](https://github.com/niivue/mono/pull/1088))
- keep real sizes when saving IWI and conforming a volume in micrometers ([#1087](https://github.com/niivue/mono/pull/1087), [#1078](https://github.com/niivue/mono/issues/1078))

### Thank You

- Christopher Drake
- Claude Opus 5.6
- neurolabusc

## 1.0.0-rc.359 (2026-12-27)

### Features

- **niivue:** load NIfTI pairs, formats by name and 4D past 2 GiB; add heroPosition ([#1090](https://github.com/niivue/mono/pull/1090))

### Thank You

- Chris Rorden

## 1.0.0-rc.358 (2026-12-27)

### Fixes

- ⚠️  **niivue:** put multiplanar tiles on whole pixels so WebGL2 and WebGPU match ([#1086](https://github.com/niivue/mono/pull/1086), [#1084](https://github.com/niivue/mono/issues/1084), [#1085](https://github.com/niivue/mono/issues/1085), [#1083](https://github.com/niivue/mono/issues/1083), [#1059](https://github.com/niivue/mono/issues/1059))

### Breaking Changes

- **niivue:** put multiplanar tiles on whole pixels so WebGL2 and WebGPU match  ([#1086](https://github.com/niivue/mono/pull/1086), [#1084](https://github.com/niivue/mono/issues/1084), [#1085](https://github.com/niivue/mono/issues/1085), [#1083](https://github.com/niivue/mono/issues/1083), [#1059](https://github.com/niivue/mono/issues/1059))
  these methods no longer resolve with the NiiVue
  instance, so chained calls must be split.
  Closes #1059
  * chore(release): publish
  - project: niivue 1.0.0-rc.356
  - project: nv-ext-image-processing 1.0.0-rc.358
  - project: nv-ext-microscopy 1.0.0-rc.39
  - project: nv-ext-save-html 1.0.0-rc.357
  - project: nv-web-component 1.0.0-rc.354
  - project: nv-ext-drawing 1.0.0-rc.358
  - project: nv-ext-tile 1.0.0-rc.273
  - project: nv-ext-em 1.0.0-rc.356
  - project: nv-react 1.0.0-rc.357
  - project: nv-ohif 1.0.0-rc.407
  - project: nv-mcp 1.0.0-rc.358
  * fix(nv-ext-tile): harden stripped TIFF stacks, caching and short reads

### Thank You

- Chris Rorden

## 1.0.0-rc.357 (2026-12-27)

### Features

- ⚠️  **nv-ext-tile:** open stripped TIFFs, ImageJ and tifffile stacks, and 16-bit RGB ([#1085](https://github.com/niivue/mono/pull/1085), [#1083](https://github.com/niivue/mono/issues/1083), [#1059](https://github.com/niivue/mono/issues/1059))

### Breaking Changes

- **nv-ext-tile:** open stripped TIFFs, ImageJ and tifffile stacks, and 16-bit RGB  ([#1085](https://github.com/niivue/mono/pull/1085), [#1083](https://github.com/niivue/mono/issues/1083), [#1059](https://github.com/niivue/mono/issues/1059))
  these methods no longer resolve with the NiiVue
  instance, so chained calls must be split.
  Closes #1059
  * chore(release): publish
  - project: niivue 1.0.0-rc.356
  - project: nv-ext-image-processing 1.0.0-rc.358
  - project: nv-ext-microscopy 1.0.0-rc.39
  - project: nv-ext-save-html 1.0.0-rc.357
  - project: nv-web-component 1.0.0-rc.354
  - project: nv-ext-drawing 1.0.0-rc.358
  - project: nv-ext-tile 1.0.0-rc.273
  - project: nv-ext-em 1.0.0-rc.356
  - project: nv-react 1.0.0-rc.357
  - project: nv-ohif 1.0.0-rc.407
  - project: nv-mcp 1.0.0-rc.358
  * fix(nv-ext-tile): harden stripped TIFF stacks, caching and short reads

### Thank You

- Chris Rorden

## 1.0.0-rc.356 (2026-12-27)

### Features

- ⚠️  **niivue:** resolve add methods with the added object ([#1083](https://github.com/niivue/mono/pull/1083), [#1059](https://github.com/niivue/mono/issues/1059))

### Breaking Changes

- **niivue:** resolve add methods with the added object  ([#1083](https://github.com/niivue/mono/pull/1083), [#1059](https://github.com/niivue/mono/issues/1059))
  these methods no longer resolve with the NiiVue
  instance, so chained calls must be split.
  Closes #1059

### Thank You

- Chris Rorden

## 1.0.0-rc.355 (2026-12-26)

### Fixes

- **niivue:** draw in-memory overlays correctly on streamed multi-resolution volumes ([#1082](https://github.com/niivue/mono/pull/1082))

### Thank You

- Chris Rorden

## 1.0.0-rc.354 (2026-12-26)

### Fixes

- **niivue:** report malformed drawings and redact source URLs in document errors ([#1079](https://github.com/niivue/mono/pull/1079))

### Thank You

- Chris Rorden

## 1.0.0-rc.353 (2026-12-26)

### Fixes

- **niivue:** read every frame of an ECAT file with more than 31 ([#1073](https://github.com/niivue/mono/pull/1073))

### Thank You

- Chris Rorden

## 1.0.0-rc.352 (2026-12-26)

### Features

- **nv-ext-tile:** open Olympus VSI slides stored as lossless JPEG ([#1071](https://github.com/niivue/mono/pull/1071))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.265

### Thank You

- Chris Rorden

## 1.0.0-rc.351 (2026-12-26)

### Fixes

- **niivue:** convert volumes to the scene's spatial unit ([#1078](https://github.com/niivue/mono/pull/1078))

### Thank You

- Chris Rorden

## 1.0.0-rc.350 (2026-12-26)

### Features

- **niivue:** hide orientation labels on images that record no orientation ([#1068](https://github.com/niivue/mono/pull/1068))

### Thank You

- Chris Rorden

## 1.0.0-rc.349 (2026-12-26)

### Features

- **nv-ext-tile:** open OME-Zarr multi-well plates ([#1075](https://github.com/niivue/mono/pull/1075))

### Thank You

- Chris Rorden

## 1.0.0-rc.348 (2026-12-26)

### Features

- **demo-ext-tile:** add CZI fluorescence, Harmony 7, spectral LSM and OIR lambda examples ([#1077](https://github.com/niivue/mono/pull/1077))

### Thank You

- Chris Rorden

## 1.0.0-rc.347 (2026-12-26)

### Fixes

- **niivue:** show the channel names a Zeiss LSM records ([#1069](https://github.com/niivue/mono/pull/1069))

### Thank You

- Chris Rorden

## 1.0.0-rc.346 (2026-12-25)

### Features

- **nv-ext-tile:** open ZEN tile sets saved as one CZI per tile ([#1074](https://github.com/niivue/mono/pull/1074))

### Thank You

- Chris Rorden

## 1.0.0-rc.345 (2026-12-25)

### Features

- **nv-ext-tile:** open fluorescence Zeiss CZI slides ([#1067](https://github.com/niivue/mono/pull/1067))

### Thank You

- Chris Rorden

## 1.0.0-rc.344 (2026-12-25)

### Features

- **nv-ext-microscopy:** open Olympus OIR lambda scans and split recordings ([#1066](https://github.com/niivue/mono/pull/1066))

### Thank You

- Chris Rorden

## 1.0.0-rc.343 (2026-12-25)

### Fixes

- **niivue:** resample RGB/RGBA overlays onto the background grid ([#1065](https://github.com/niivue/mono/pull/1065))

### Thank You

- Chris Rorden

## 1.0.0-rc.342 (2026-12-25)

### Fixes

- **niivue:** free overlay textures when a chunked orient pass fails ([#1064](https://github.com/niivue/mono/pull/1064))

### Thank You

- Chris Rorden

## 1.0.0-rc.341 (2026-12-25)

### Features

- **nv-ext-microscopy:** open Harmony 6 and 7 Opera Phenix plates ([#1063](https://github.com/niivue/mono/pull/1063))

### Thank You

- Chris Rorden

## 1.0.0-rc.340 (2026-12-25)

### Fixes

- **niivue:** refuse CIFTI-2 files as mesh layers ([#1062](https://github.com/niivue/mono/pull/1062), [#1042](https://github.com/niivue/mono/issues/1042))

### Thank You

- Chris Rorden

## 1.0.0-rc.339 (2026-12-25)

### Features

- **niivue:** draw the slide minimap from the level nearest its size ([#1055](https://github.com/niivue/mono/pull/1055))

### Thank You

- Chris Rorden

## 1.0.0-rc.338 (2026-12-25)

### Features

- **niivue:** include spatial unit in locationChange event ([#1072](https://github.com/niivue/mono/pull/1072))

### Thank You

- MD Siam Shahariar Khan @Siamkhan121

## 1.0.0-rc.337 (2026-12-25)

### Fixes

- **niivue:** reject unreadable meshes in addMesh and report document load errors ([#1060](https://github.com/niivue/mono/pull/1060), [#1043](https://github.com/niivue/mono/issues/1043))

### Thank You

- neurolabusc
- Steffen Bollmann @stebo85

## 1.0.0-rc.336 (2026-12-25)

### Fixes

- **niivue:** scale ECAT voxel values by the calibration factor ([#1057](https://github.com/niivue/mono/pull/1057))

### Thank You

- Claude Opus 5.6
- Korbinian Eckstein @korbinian90

## 1.0.0-rc.335 (2026-12-24)

### Fixes

- review follow-ups 1222 (niivue core) ([#1054](https://github.com/niivue/mono/pull/1054), [#1036](https://github.com/niivue/mono/issues/1036))

### Thank You

- Christopher Drake
- Claude Opus 5.5
- Claude Opus 5.6
- neurolabusc

## 1.0.0-rc.334 (2026-12-24)

### Fixes

- **niivue:** update voxel sizes when a move rescales a volume ([#1053](https://github.com/niivue/mono/pull/1053), [#1032](https://github.com/niivue/mono/issues/1032), [#1033](https://github.com/niivue/mono/issues/1033), [#1047](https://github.com/niivue/mono/issues/1047), [#1048](https://github.com/niivue/mono/issues/1048), [#1050](https://github.com/niivue/mono/issues/1050), [#1049](https://github.com/niivue/mono/issues/1049), [#1051](https://github.com/niivue/mono/issues/1051), [#1031](https://github.com/niivue/mono/issues/1031), [#1052](https://github.com/niivue/mono/issues/1052), [#1034](https://github.com/niivue/mono/issues/1034), [#1035](https://github.com/niivue/mono/issues/1035), [#1037](https://github.com/niivue/mono/issues/1037), [#1039](https://github.com/niivue/mono/issues/1039), [#1041](https://github.com/niivue/mono/issues/1041))

### Thank You

- Chris Drake
- Chris Rorden
- Christopher Drake
- Claude Opus 5.5
- Claude Opus 5.6
- Steffen Bollmann @stebo85

## 1.0.0-rc.333 (2026-12-24)

### Fixes

- **niivue:** count TIFF timepoints over the requested channels ([#1041](https://github.com/niivue/mono/pull/1041), [#1047](https://github.com/niivue/mono/issues/1047), [#1048](https://github.com/niivue/mono/issues/1048), [#1050](https://github.com/niivue/mono/issues/1050), [#1049](https://github.com/niivue/mono/issues/1049), [#1051](https://github.com/niivue/mono/issues/1051), [#1031](https://github.com/niivue/mono/issues/1031), [#1052](https://github.com/niivue/mono/issues/1052), [#1032](https://github.com/niivue/mono/issues/1032), [#1033](https://github.com/niivue/mono/issues/1033), [#1034](https://github.com/niivue/mono/issues/1034), [#1035](https://github.com/niivue/mono/issues/1035), [#1037](https://github.com/niivue/mono/issues/1037), [#1039](https://github.com/niivue/mono/issues/1039))

### Thank You

- Chris Drake
- Christopher Drake
- Claude Opus 5.5
- Claude Opus 5.6
- neurolabusc
- Steffen Bollmann @stebo85

## 1.0.0-rc.332 (2026-12-24)

### Features

- **nv-ext-microscopy:** open Opera Phenix, Yokogawa and ImageXpress plates ([#1039](https://github.com/niivue/mono/pull/1039), [#1033](https://github.com/niivue/mono/issues/1033), [#1047](https://github.com/niivue/mono/issues/1047), [#1048](https://github.com/niivue/mono/issues/1048), [#1050](https://github.com/niivue/mono/issues/1050), [#1049](https://github.com/niivue/mono/issues/1049), [#1051](https://github.com/niivue/mono/issues/1051), [#1031](https://github.com/niivue/mono/issues/1031), [#1052](https://github.com/niivue/mono/issues/1052), [#1032](https://github.com/niivue/mono/issues/1032), [#1034](https://github.com/niivue/mono/issues/1034), [#1035](https://github.com/niivue/mono/issues/1035), [#1037](https://github.com/niivue/mono/issues/1037))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.264

### Thank You

- Chris Drake
- Chris Rorden
- Christopher Drake
- Claude Opus 5.5
- Claude Opus 5.6
- Steffen Bollmann @stebo85

## 1.0.0-rc.331 (2026-12-24)

### Features

- **nv-ext-tile:** open Zeiss CZI slides, and read JPEG XR ([#1037](https://github.com/niivue/mono/pull/1037))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.263

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.330 (2026-12-24)

### Features

- **nv-ext-tile:** open 3DHISTECH MRXS slides from a folder ([#1034](https://github.com/niivue/mono/pull/1034))

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.329 (2026-12-24)

### Features

- **nv-ext-tile:** open Olympus VSI slides from a folder ([#1033](https://github.com/niivue/mono/pull/1033), [#1047](https://github.com/niivue/mono/issues/1047), [#1048](https://github.com/niivue/mono/issues/1048), [#1050](https://github.com/niivue/mono/issues/1050), [#1049](https://github.com/niivue/mono/issues/1049), [#1051](https://github.com/niivue/mono/issues/1051), [#1031](https://github.com/niivue/mono/issues/1031), [#1052](https://github.com/niivue/mono/issues/1052), [#1032](https://github.com/niivue/mono/issues/1032))

### Thank You

- Chris Drake
- Chris Rorden
- Christopher Drake
- Claude Opus 5.5
- Claude Opus 5.6
- Steffen Bollmann @stebo85

## 1.0.0-rc.328 (2026-12-24)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.262

## 1.0.0-rc.327 (2026-12-24)

### Fixes

- **niivue:** read detached NRRD headers without a trailing blank line ([#1052](https://github.com/niivue/mono/pull/1052))

### Thank You

- Chris Drake
- Claude Opus 5.5
- Claude Opus 5.6
- Steffen Bollmann @stebo85

## 1.0.0-rc.326 (2026-12-24)

### Features

- **nv-ext-microscopy:** read Zeiss CZI, Leica LIF and Olympus OIR stacks ([#1031](https://github.com/niivue/mono/pull/1031))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.261

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.325 (2026-12-23)

### Fixes

- **niivue:** a streamed stack chunk keeps its own blend reading ([#1051](https://github.com/niivue/mono/pull/1051))

### Thank You

- Chris Rorden

## 1.0.0-rc.324 (2026-12-23)

### Features

- **niivue:** draw the color table an MGH/MGZ file carries ([#1049](https://github.com/niivue/mono/pull/1049))

### Thank You

- Chris Rorden

## 1.0.0-rc.323 (2026-12-23)

### Fixes

- **niivue:** slide tiles no longer retry, recurse or prepare without end ([#1050](https://github.com/niivue/mono/pull/1050))

### Thank You

- Chris Rorden

## 1.0.0-rc.322 (2026-12-23)

### Performance

- **niivue:** build only the channel-stack blend the tiles draw ([#1048](https://github.com/niivue/mono/pull/1048))

### Thank You

- Chris Rorden

## 1.0.0-rc.321 (2026-12-23)

### Fixes

- **niivue:** voxel values decide whether FreeSurfer's table applies ([#1047](https://github.com/niivue/mono/pull/1047))

### Thank You

- Chris Rorden

## 1.0.0-rc.320 (2026-12-23)

### Fixes

- **niivue:** give label IDs above 2,097,152 their own colors ([dcaa2b822](https://github.com/niivue/mono/commit/dcaa2b822))

### Thank You

- neurolabusc

## 1.0.0-rc.319 (2026-12-23)

### Features

- **nv-ext-microscopy:** read Nikon ND2 files ([da88e8561](https://github.com/niivue/mono/commit/da88e8561))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.260

### Thank You

- neurolabusc

## 1.0.0-rc.318 (2026-12-23)

### Features

- **niivue:** show any timepoint of a TIFF series ([28f7423c0](https://github.com/niivue/mono/commit/28f7423c0))

### Fixes

- **niivue:** refuse a TIFF timepoint that lacks the requested channel ([53eb24b09](https://github.com/niivue/mono/commit/53eb24b09))

### Thank You

- Claude Opus 5.6
- neurolabusc

## 1.0.0-rc.317 (2026-12-23)

### Features

- open QPTIFF channels, and draw channel stacks linearly ([40ea18686](https://github.com/niivue/mono/commit/40ea18686))

### Fixes

- **nv-ext-tile:** reject mismatched QPTIFF channels when NewSubfileType is absent ([d1858398c](https://github.com/niivue/mono/commit/d1858398c))

### Thank You

- neurolabusc

## 1.0.0-rc.316 (2026-12-23)

### Fixes

- **niivue:** retry failed bricks one by one; keep a caller's overview ([7bb5552a3](https://github.com/niivue/mono/commit/7bb5552a3))

### Performance

- **niivue:** faster first view, panning and label strokes on large volumes ([944e421d4](https://github.com/niivue/mono/commit/944e421d4))

### Thank You

- neurolabusc

## 1.0.0-rc.315 (2026-12-22)

### Fixes

- **niivue:** parse XML attributes without regex lookbehind ([dde221d77](https://github.com/niivue/mono/commit/dde221d77))
- **niivue:** LSM rules follow tifffile; linear-time OME-XML parsing ([ee06ff395](https://github.com/niivue/mono/commit/ee06ff395))
- linked crosshair sync, OHIF first-load crosshair, EM menu, docs check ([9445ce5da](https://github.com/niivue/mono/commit/9445ce5da))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.314 (2026-12-22)

### Fixes

- **niivue:** late loads yield to newer scenes, and retry whole-file range replies ([13fcd0c92](https://github.com/niivue/mono/commit/13fcd0c92))
- **niivue:** show the slide background at missing (NaN) pixels ([f8bf8074d](https://github.com/niivue/mono/commit/f8bf8074d))

### Thank You

- neurolabusc

## 1.0.0-rc.313 (2026-12-21)

### Features

- **niivue:** FreeSurfer segmentations default to FreeSurfer's color table ([#1007](https://github.com/niivue/mono/issues/1007))
- **niivue:** single .label with values loads as a statistical map ([7be7f44aa](https://github.com/niivue/mono/commit/7be7f44aa))
- **niivue:** FreeSurfer .label mesh layers, bound like mris_label2annot ([#1008](https://github.com/niivue/mono/issues/1008))

### Fixes

- **niivue:** an empty label url list is an error, not a blank layer ([b661a58ab](https://github.com/niivue/mono/commit/b661a58ab))
- **niivue:** match FreeSurfer label file names on the base name too ([651923a54](https://github.com/niivue/mono/commit/651923a54))
- **niivue:** match FreeSurfer mask names on the base name, not the path ([7a1bf2f7b](https://github.com/niivue/mono/commit/7a1bf2f7b))
- **niivue:** refuse FreeSurfer label rows with no finite value or a malformed vertex ([7177c4d0d](https://github.com/niivue/mono/commit/7177c4d0d))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.312 (2026-12-21)

### Features

- ⚠️  **niivue:** #992 freeze defaults ([#992](https://github.com/niivue/mono/issues/992))
- open ImageJ and Fiji TIFFs, and window RGB transparency ([66df29304](https://github.com/niivue/mono/commit/66df29304))

### Fixes

- **niivue:** a non-finite ImageJ spacing reads as no spacing, as before ([4f9c91f3f](https://github.com/niivue/mono/commit/4f9c91f3f))
- **niivue:** read two-sample ImageJ channels, and cap LSM channels at the image's samples ([065f19d8d](https://github.com/niivue/mono/commit/065f19d8d))

### Breaking Changes

- **niivue:** #992 freeze defaults  ([#992](https://github.com/niivue/mono/issues/992))
  clip-plane and crosshair/rotation keys are off by default;
  set isKeyboardShortcutEnabled to restore them.
  Claude-Session: https://claude.ai/code/session_01F6ttnTAh6j1YsjrQcSMn5X

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.311 (2026-12-21)

### Fixes

- **niivue,nv-mcp:** distinct kidney cyst codes; document and expose label codes ([#1012](https://github.com/niivue/mono/issues/1012))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.310 (2026-12-21)

### Fixes

- **niivue,nv-mcp:** rank a slow volume add by when it was asked for ([2d3ce8edc](https://github.com/niivue/mono/commit/2d3ce8edc))
- **niivue:** keep the footer readout whole on narrow screens ([f0219eafb](https://github.com/niivue/mono/commit/f0219eafb))
- **niivue:** do not delete a cache-owned gradient twice on destroy ([ba3bd7c26](https://github.com/niivue/mono/commit/ba3bd7c26))
- **niivue:** release a gradient built while a volume goes chunked ([434fc1a01](https://github.com/niivue/mono/commit/434fc1a01))
- **nv-mcp,niivue:** report a volume add a newer load dropped ([1e4f8252e](https://github.com/niivue/mono/commit/1e4f8252e))
- **niivue:** a superseded streamed restore removes only its own volume ([78ea33bf9](https://github.com/niivue/mono/commit/78ea33bf9))

### Thank You

- Chris Drake
- Claude Opus 5.5
- Claude Opus 5.6
- neurolabusc

## 1.0.0-rc.309 (2026-12-21)

### Fixes

- **niivue:** close the gaps in atomic document loading ([a925cbe21](https://github.com/niivue/mono/commit/a925cbe21))
- **niivue:** put a cancelled document's colormaps back when it is aborted ([d330b119c](https://github.com/niivue/mono/commit/d330b119c))
- **niivue:** load a document whole before it replaces the scene ([d08e7eef0](https://github.com/niivue/mono/commit/d08e7eef0))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.308 (2026-12-19)

### Fixes

- **niivue:** lighting skip threshold on raw alpha, independent of sample rate ([50aff2560](https://github.com/niivue/mono/commit/50aff2560))

### Performance

- **niivue:** skip layer lighting for samples that add almost nothing ([82cb9a9e6](https://github.com/niivue/mono/commit/82cb9a9e6))
- **niivue:** stamp connectome templates; color-only tract updates ([99e4a321b](https://github.com/niivue/mono/commit/99e4a321b))
- **niivue:** linear X3D accumulation and byte-scan VTK probe ([27c91c0af](https://github.com/niivue/mono/commit/27c91c0af))
- **niivue:** reuse a scratch Float32Array for WebGPU render params ([0aeb476c6](https://github.com/niivue/mono/commit/0aeb476c6))
- **niivue:** share the source volume and colormap across overlay chunks ([15d99aa44](https://github.com/niivue/mono/commit/15d99aa44))
- **niivue:** mask WebGL2 overlays by background on the GPU ([6b2380bd2](https://github.com/niivue/mono/commit/6b2380bd2))
- **niivue:** return a view of the AFNI .niml.tract vertex buffer ([6b81b4293](https://github.com/niivue/mono/commit/6b81b4293))
- **niivue:** drop duplicate V1 frame copies in loadImgV1 ([48c2f9d7e](https://github.com/niivue/mono/commit/48c2f9d7e))
- **niivue:** stream regionDescriptives with bitset masks and a pen LUT ([41d1603ee](https://github.com/niivue/mono/commit/41d1603ee))
- **niivue:** bitset flood fill and magic wand without per-voxel allocation ([71d30ac57](https://github.com/niivue/mono/commit/71d30ac57))
- **niivue:** fill pen strokes in place within their bounding box ([3a32510c4](https://github.com/niivue/mono/commit/3a32510c4))
- **niivue:** skip the trilinear fetch when WebGPU cubic filtering is on ([3dddda1b1](https://github.com/niivue/mono/commit/3dddda1b1))
- **niivue:** keep orient source textures across colormap changes ([1582864e3](https://github.com/niivue/mono/commit/1582864e3))
- **niivue:** discard WebGPU MSAA color and depth after resolve ([1fe87b5bc](https://github.com/niivue/mono/commit/1fe87b5bc))
- **niivue:** decode TIFF LZW with fixed typed-array tables ([383be6d5c](https://github.com/niivue/mono/commit/383be6d5c))
- **niivue:** concatenate GIfTI scalar frames once ([10dfb5df6](https://github.com/niivue/mono/commit/10dfb5df6))
- **niivue:** extract MZ3 label tables in O(V + K log K) ([81a4c6eac](https://github.com/niivue/mono/commit/81a4c6eac))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.307 (2026-12-19)

### Features

- **niivue:** cinematic labels from a label volume on another grid (nearest-neighbour resample onto the base grid) ([a136c9e3c](https://github.com/niivue/mono/commit/a136c9e3c))
- **niivue:** bundled totalsegmentator label table with SNOMED codes and cinematic materials; bundled LUTs keep codes and cinematic keys ([10a826459](https://github.com/niivue/mono/commit/10a826459))

### Fixes

- **niivue:** totalsegmentator table uses TotalSegmentator v2 total IDs (was alphabetical) ([b6428bd4d](https://github.com/niivue/mono/commit/b6428bd4d))

### Thank You

- neurolabusc

## 1.0.0-rc.306 (2026-12-18)

### Fixes

- **niivue:** fewer, consistent example pages with a one-line status bar ([db8a8d273](https://github.com/niivue/mono/commit/db8a8d273))

### Thank You

- neurolabusc

## 1.0.0-rc.305 (2026-12-18)

### Fixes

- **niivue:** a volume loadImage cancels a pending document before it can apply ([a0437545a](https://github.com/niivue/mono/commit/a0437545a))
- **niivue:** a signal loadImage joins a pending document; late signals keep their ids ([30d61452a](https://github.com/niivue/mono/commit/30d61452a))
- **niivue:** keep a signal loaded during a document load instead of aborting the document ([37c92346f](https://github.com/niivue/mono/commit/37c92346f))
- order overlapping loads and cap streamed reads ([3d3815def](https://github.com/niivue/mono/commit/3d3815def))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.304 (2026-12-18)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.259

## 1.0.0-rc.303 (2026-12-18)

### Fixes

- **niivue:** merge the gradient opacity demos and polish their gallery card ([#1003](https://github.com/niivue/mono/pull/1003))

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.302 (2026-12-18)

### Fixes

- **niivue:** image reader sets 32 bits per voxel for RGBA ([d987fb01e](https://github.com/niivue/mono/commit/d987fb01e))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.301 (2026-12-17)

### Fixes

- **niivue:** paint nothing on a mosaic tile past the volume edge ([034fa2d04](https://github.com/niivue/mono/commit/034fa2d04))
- **niivue:** draw nothing on a mosaic tile past the volume edge ([cad257939](https://github.com/niivue/mono/commit/cad257939))
- **niivue:** measure the out-of-volume snap slack in voxels ([cdc67ea18](https://github.com/niivue/mono/commit/cdc67ea18))
- **niivue:** keep a crosshair on a volume face snapped into the volume ([5b4dd83f8](https://github.com/niivue/mono/commit/5b4dd83f8))
- **niivue:** leave a pick on an out-of-volume mosaic tile unsnapped ([#1000](https://github.com/niivue/mono/issues/1000))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.300 (2026-12-17)

### Features

- **niivue:** copy the canvas as a PNG and a scene; paste a scene or files ([c936908c9](https://github.com/niivue/mono/commit/c936908c9))

### Fixes

- **niivue:** canvas copy/paste audit fixes and size cuts ([efec2c2d9](https://github.com/niivue/mono/commit/efec2c2d9))
- **niivue:** count signal samples in the copy size precheck ([12f62571b](https://github.com/niivue/mono/commit/12f62571b))
- **niivue:** count mesh layer values in the copy size precheck ([e8e589243](https://github.com/niivue/mono/commit/e8e589243))
- **niivue:** count every embedded mesh and tract array before copying ([049edf063](https://github.com/niivue/mono/commit/049edf063))
- **niivue:** copy links a mesh only when it was fetched from its url ([907830a2f](https://github.com/niivue/mono/commit/907830a2f))
- **niivue:** copy links a volume only when it was fetched from its url ([14a022d04](https://github.com/niivue/mono/commit/14a022d04))
- **niivue:** embed a volume whose image data the document cannot link ([1851f184a](https://github.com/niivue/mono/commit/1851f184a))
- **niivue:** link a bare volume name on copy only when it was fetched ([3e9efc435](https://github.com/niivue/mono/commit/3e9efc435))
- **niivue:** link a volume fetched by a bare relative name on copy ([d47e4a3ed](https://github.com/niivue/mono/commit/d47e4a3ed))
- **niivue:** paste skips only a copied picture; count tracts before serializing ([9c76be6d5](https://github.com/niivue/mono/commit/9c76be6d5))
- **niivue:** type the clipboard scene blob; cap the whole scene; skip pasted images ([ce01efe75](https://github.com/niivue/mono/commit/ce01efe75))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.299 (2026-12-17)

### Features

- **niivue:** paint bucket, drawRedo, and drawing pick and undo fixes ([#1000](https://github.com/niivue/mono/pull/1000))

### Thank You

- Chris Rorden

## 1.0.0-rc.298 (2026-12-17)

### Features

- **demo-ext-drawing:** one drawing page with a Tool menu; vox.draw in the same design ([#996](https://github.com/niivue/mono/pull/996))

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.297 (2026-12-17)

### Fixes

- **niivue:** size the slice compass on the unzoomed tile ([#990](https://github.com/niivue/mono/issues/990))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.296 (2026-12-17)

### Features

- **demo-ext-tile:** Visible Human RGBA range source with packed RGB coarse floors ([efd475fd4](https://github.com/niivue/mono/commit/efd475fd4))

### Fixes

- **niivue:** charge RGB24 floors 4 bytes per voxel when staging frames ([977112e41](https://github.com/niivue/mono/commit/977112e41))

### Thank You

- neurolabusc

## 1.0.0-rc.295 (2026-12-16)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.258

## 1.0.0-rc.294 (2026-12-16)

### Updated Dependencies

- Updated uikit to 1.0.0-rc.257

## 1.0.0-rc.293 (2026-12-16)

### Features

- **niivue:** grow zoomed 2D slice tiles into free pane space ([bde270e26](https://github.com/niivue/mono/commit/bde270e26))

### Fixes

- **niivue:** pointer crosshair moves do not pan-follow ([5b988b466](https://github.com/niivue/mono/commit/5b988b466))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.292 (2026-12-16)

### Fixes

- honor refocus during first upload and default demos to fast cinematic rendering ([32bfed59b](https://github.com/niivue/mono/commit/32bfed59b))

### Performance

- **niivue:** optimize cinematic shaders and add deferred lighting mode ([73075a81a](https://github.com/niivue/mono/commit/73075a81a))

### Thank You

- neurolabusc

## 1.0.0-rc.291 (2026-12-16)

### Features

- **niivue:** support OpenNeuro 4D previews ([16e31443a](https://github.com/niivue/mono/commit/16e31443a))

### Thank You

- Taylor Hanayik @hanayik

## 1.0.0-rc.290 (2026-12-15)

### Features

- **annotation:** bezier pen tool ([135785e36](https://github.com/niivue/mono/commit/135785e36))

### Fixes

- **annotation:** pen audit fixes ([4e8118eda](https://github.com/niivue/mono/commit/4e8118eda))
- **annotation:** pen review fixes ([d562dea8a](https://github.com/niivue/mono/commit/d562dea8a))
- **niivue:** keep a moved pen curve intact and bend an erased one with its nodes ([1ded99dc4](https://github.com/niivue/mono/commit/1ded99dc4))
- **niivue:** end a pen handle pull at the release point ([47aa3f8e3](https://github.com/niivue/mono/commit/47aa3f8e3))
- **niivue:** judge an erased bezier against its nodes ([7aa265b83](https://github.com/niivue/mono/commit/7aa265b83))
- **niivue:** clearAnnotations drops a half-placed contour ([c863fe036](https://github.com/niivue/mono/commit/c863fe036))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.256

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.289 (2026-12-15)

### Features

- **niivue:** bounded drawing update and region image read on the extension context ([570101e17](https://github.com/niivue/mono/commit/570101e17))

### Fixes

- **niivue:** undo and merge mark drawing-space boxes ([e55c1e927](https://github.com/niivue/mono/commit/e55c1e927))
- **niivue:** undo after a reshaped background, and consecutive distant undos stay bounded ([249d31661](https://github.com/niivue/mono/commit/249d31661))
- **niivue:** updateRegion stays bounded after the background changes shape ([0a291f737](https://github.com/niivue/mono/commit/0a291f737))
- **niivue:** full drawing upload when edits and the drawing use different grids ([fdd06476a](https://github.com/niivue/mono/commit/fdd06476a))
- **niivue,demo-ext-drawing:** drawing voxel size from the drawing; first unbounded hover waits for the shared worker ([4f2689c0b](https://github.com/niivue/mono/commit/4f2689c0b))
- **niivue,demo-ext-drawing:** audit fixes for #983 (drawing dims, aliased updateRegion, full-grid upload copy, stroke timing) ([#983](https://github.com/niivue/mono/issues/983))

### Performance

- **niivue:** undo snapshots and restores cost the bricks an edit touched ([#984](https://github.com/niivue/mono/pull/984))
- **niivue:** upload only a pen stroke's dirty box to an unchunked drawing texture ([78f502929](https://github.com/niivue/mono/commit/78f502929))
- **niivue:** keep the drawing RGBA and convert only a pen stroke's dirty box ([62a40fa24](https://github.com/niivue/mono/commit/62a40fa24))

### Thank You

- neurolabusc
- Paul Wighton

## 1.0.0-rc.288 (2026-12-15)

### Features

- **niivue:** cortex colormap ([c338c617f](https://github.com/niivue/mono/commit/c338c617f))
- **niivue:** opacity correction setting; cinematic render of streamed volumes ([e83327ddc](https://github.com/niivue/mono/commit/e83327ddc))

### Fixes

- keep the user's colormap on a source without one; correct opacityCorrection doc for CINEMATIC ([557b4a4ea](https://github.com/niivue/mono/commit/557b4a4ea))
- **niivue:** audit fixes for opacity correction, plan switching and docs ([aecc39315](https://github.com/niivue/mono/commit/aecc39315))
- **niivue:** fade the cinematic cut face at near-zero opacity correction ([9f1484774](https://github.com/niivue/mono/commit/9f1484774))
- **niivue:** solid cinematic cut faces for colormaps without an edge alpha ([ecbe15bff](https://github.com/niivue/mono/commit/ecbe15bff))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.287 (2026-12-15)

### Features

- **nv-ext-tile:** open FITS astronomy images ([3619e634a](https://github.com/niivue/mono/commit/3619e634a))

### Thank You

- neurolabusc

## 1.0.0-rc.286 (2026-12-14)

### Features

- **demo-ext-em:** electron microscopy demo and nv-ext-em docs ([a08feb081](https://github.com/niivue/mono/commit/a08feb081))
- ⚠️  **niivue:** images right side up; int8 and large tomograms draw on both backends ([77f6980b1](https://github.com/niivue/mono/commit/77f6980b1))

### Fixes

- **nv-ext-em:** a stacking error names the right slice; cancel does not wait for a deaf fetch ([c20ea8482](https://github.com/niivue/mono/commit/c20ea8482))
- **nv-ext-em,nv-ext-tile,niivue:** audit fixes; slice and gesture menus in the EM demo ([aaa9279f7](https://github.com/niivue/mono/commit/aaa9279f7))
- **niivue:** keep the crosshair on an image much thinner than a pixel ([4c31564d4](https://github.com/niivue/mono/commit/4c31564d4))

### Breaking Changes

- **niivue:** images right side up; int8 and large tomograms draw on both backends  ([77f6980b1](https://github.com/niivue/mono/commit/77f6980b1))
  TIFF, PNG, JPEG, BMP and GIF images were drawn upside down
  and are now upright. Drawings and scenes saved on such images do not line up.
  Claude-Session: https://claude.ai/code/session_01F6ttnUbxRKP2hmVSPHAihc

### Updated Dependencies

- Updated uikit to 1.0.0-rc.255

### Thank You

- neurolabusc

## 1.0.0-rc.285 (2026-12-14)

### Features

- **nv-ext-tile:** open a z stack on its middle plane ([ff1460095](https://github.com/niivue/mono/commit/ff1460095))
- **demo-ext-tile:** merge slides.html into index.html ([c88ebaff6](https://github.com/niivue/mono/commit/c88ebaff6))
- **nv-ext-tile:** open IIIF images, manifests and collections ([2843d4d83](https://github.com/niivue/mono/commit/2843d4d83))
- ⚠️  move DziSource from niivue to nv-ext-tile ([520e7a1e4](https://github.com/niivue/mono/commit/520e7a1e4))

### Fixes

- keep range HUD cache stats live across reloads; clear speculative reads on overlay rebake ([04c61feb1](https://github.com/niivue/mono/commit/04c61feb1))
- ⚠️  **nv-ext-tile:** skip a IIIF canvas of several images; ask for a one-tile image by its canonical size ([299da107e](https://github.com/niivue/mono/commit/299da107e))
- **niivue:** tell sub-nanometre planes apart; never fetch an empty ICC URL ([c22a6e933](https://github.com/niivue/mono/commit/c22a6e933))
- **nv-ext-tile,niivue:** every TIFF plane keeps its credit; no series URL in a saved scene; sub-millisecond plane times ([4c8048b7d](https://github.com/niivue/mono/commit/4c8048b7d))
- **nv-ext-tile:** keep a DICOMweb series' token out of saved scenes; a failed host retrieval still finds the ICC profile ([4764a1724](https://github.com/niivue/mono/commit/4764a1724))
- **nv-ext-tile:** name JSON by its content, and reopen IIIF canvases safely ([5f5767787](https://github.com/niivue/mono/commit/5f5767787))
- **niivue:** give the e2e dev server its own Vite dependency cache ([54e87dea2](https://github.com/niivue/mono/commit/54e87dea2))
- **niivue:** store decoded bytes only from a take that owns a live read ([382cf7eb3](https://github.com/niivue/mono/commit/382cf7eb3))
- **iiif-volumetric-demo:** invalidate reads on rebake, forward abort signals ([bb70b2097](https://github.com/niivue/mono/commit/bb70b2097))
- **iiif-volumetric-demo:** let the renderer own fetched brick bytes ([d364d0394](https://github.com/niivue/mono/commit/d364d0394))

### Breaking Changes

- **nv-ext-tile:** skip a IIIF canvas of several images; ask for a one-tile image by its canonical size  ([299da107e](https://github.com/niivue/mono/commit/299da107e))
  an OME-Zarr or Precomputed z stack that states no default plane opens on its middle plane, not plane 0 (since ff1460095).
  Claude-Session: https://claude.ai/code/session_01F6ttnUbxRKP2hmVSPHAihc
- move DziSource from niivue to nv-ext-tile  ([520e7a1e4](https://github.com/niivue/mono/commit/520e7a1e4))
  @niivue/niivue no longer exports DziSource, buildDziManifest,
  parseDziDescriptor or DziDescriptor; import them from @niivue/nv-ext-tile/url.

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.284 (2026-12-14)

### Fixes

- **niivue:** keep modulation past the chunk limit and on a short modulator frame ([07d9d6e84](https://github.com/niivue/mono/commit/07d9d6e84))
- **niivue:** keep a shared canvas's sibling working after a failed attach ([1c0596cc9](https://github.com/niivue/mono/commit/1c0596cc9))
- **build:** hash dev-tooling's checkStandalone.ts in standalone builds ([2bb8bf469](https://github.com/niivue/mono/commit/2bb8bf469))
- **docs:** list a gallery page's transitive local sources ([f08b0455e](https://github.com/niivue/mono/commit/f08b0455e))
- **niivue:** tear down a view that fails after init on attach ([cca326285](https://github.com/niivue/mono/commit/cca326285))
- **niivue:** document 1-based frames in the dicom-wsi-range-v1 contract ([8931fbaad](https://github.com/niivue/mono/commit/8931fbaad))
- **niivue:** write location strings with textContent in examples ([0d9b7cfdf](https://github.com/niivue/mono/commit/0d9b7cfdf))
- **niivue:** guard optional arrays in cloneNiftiHeader (C-V07) ([c878936d1](https://github.com/niivue/mono/commit/c878936d1))

### Performance

- **niivue:** split modulation RAS and MIF permute loops into functions, restore chunkRGBA loop ([492615967](https://github.com/niivue/mono/commit/492615967))
- **niivue:** restore per-axis drawLine Bresenham loops ([b9f2fdf94](https://github.com/niivue/mono/commit/b9f2fdf94))
- **niivue:** restore specialized loops for RGB24 reorient, drawing RAS swizzle and annotation voxel walk ([a27156c84](https://github.com/niivue/mono/commit/a27156c84))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.283 (2026-12-11)

### Fixes

- review follow-ups to #972 ([#972](https://github.com/niivue/mono/issues/972))
- drop the floor cap; deviceLimit is the chunking option, not the GPU limit ([73fb084a](https://github.com/niivue/mono/commit/73fb084a))
- review follow-ups from #963-#970 ([#963](https://github.com/niivue/mono/issues/963), [#970](https://github.com/niivue/mono/issues/970), [#964](https://github.com/niivue/mono/issues/964), [#965](https://github.com/niivue/mono/issues/965), [#966](https://github.com/niivue/mono/issues/966), [#969](https://github.com/niivue/mono/issues/969), [#968](https://github.com/niivue/mono/issues/968))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.282 (2026-12-10)

### Fixes

- **niivue:** treat a non-positive 'slices' budget as unbounded ([cd19524d](https://github.com/niivue/mono/commit/cd19524d))
- **niivue:** slices plan review fixes ([91b0a4e6](https://github.com/niivue/mono/commit/91b0a4e6))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.281 (2026-12-10)

### Features

- **niivue:** 'slices' budget plan, a steady 3D render over streamed 2D slices ([58e4a097](https://github.com/niivue/mono/commit/58e4a097))
- **niivue:** renderDragMode sets the render tile's left drag apart from the 2D mode ([d1886357](https://github.com/niivue/mono/commit/d1886357))
- **niivue:** roiSelection zooms 2D volume slices; render-only plane outlines ([e42ddbf3](https://github.com/niivue/mono/commit/e42ddbf3))

### Fixes

- **niivue:** a fixed-focus 'slices' plan follows the crosshair's planes ([fa7f9be1](https://github.com/niivue/mono/commit/fa7f9be1))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.280 (2026-12-09)

### Fixes

- **niivue:** a tile inside an ROI's hole does not show its label ([11261285](https://github.com/niivue/mono/commit/11261285))
- **niivue:** cull a closed-shape label by its outline, not its box ([923f1c42](https://github.com/niivue/mono/commit/923f1c42))
- **niivue:** shrink an oversized annotation label into its tile; cull by piece ([ecd91fa8](https://github.com/niivue/mono/commit/ecd91fa8))
- **niivue:** one closed-shape label anchor, fitted into its tile ([ce9da52c](https://github.com/niivue/mono/commit/ce9da52c))
- **niivue:** label freehand annotations below their outline ([bdc36135](https://github.com/niivue/mono/commit/bdc36135))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.279 (2026-12-09)

### Fixes

- **niivue:** keep a lone stack channel's orient cache ([e2f6bc13](https://github.com/niivue/mono/commit/e2f6bc13))

### Performance

- **niivue:** keep 2+ overlay orient caches only once an overlay moves ([00401577](https://github.com/niivue/mono/commit/00401577))
- **niivue:** affine fast path and GPU blend for any overlay count ([f814e434](https://github.com/niivue/mono/commit/f814e434))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.278 (2026-12-09)

### Fixes

- audit follow-ups for #960 ([#960](https://github.com/niivue/mono/issues/960))
- **niivue:** retry a DZI tile with the spelling another tile settled ([dd352e01](https://github.com/niivue/mono/commit/dd352e01))
- **niivue:** keep the DZI tile fallback until a spelling succeeds ([3c310048](https://github.com/niivue/mono/commit/3c310048))
- **niivue:** release DZI tile bodies when the fetch fails ([d86b9a39](https://github.com/niivue/mono/commit/d86b9a39))
- **niivue:** try the other JPEG spelling once on a DZI tile 404 ([45dfd1eb](https://github.com/niivue/mono/commit/45dfd1eb))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.277 (2026-12-09)

### Features

- close out Neuroglancer Precomputed support ([1f33076f](https://github.com/niivue/mono/commit/1f33076f))

### Fixes

- **niivue:** slide channel panel reads a late map and window ([df1c609e](https://github.com/niivue/mono/commit/df1c609e))
- **niivue:** a blank slide window box restores the source window ([89f2a9fd](https://github.com/niivue/mono/commit/89f2a9fd))
- **niivue:** PR #957 audit rounds for annotation edit drags ([#957](https://github.com/niivue/mono/issues/957))
- **niivue:** a drag ended after clearAnnotationHistory records no step ([b1bca44f](https://github.com/niivue/mono/commit/b1bca44f))
- **niivue:** undoing a resize keeps API edits made mid-drag ([ae3eb46f](https://github.com/niivue/mono/commit/ae3eb46f))
- **niivue:** a cancelled edit drag keeps API edits made mid-drag ([#957](https://github.com/niivue/mono/issues/957))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.254

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.276 (2026-12-09)

### Fixes

- **niivue:** wait for Vite's Local line before e2e on CI ([b5671c79](https://github.com/niivue/mono/commit/b5671c79))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.275 (2026-12-08)

### Features

- **nv-ext-tile:** read Neuroglancer Precomputed through a Zarr store adapter ([#951](https://github.com/niivue/mono/issues/951))

### Fixes

- **niivue:** stop building a rejected octree candidate at the budget ([57067c36](https://github.com/niivue/mono/commit/57067c36))

### Thank You

- neurolabusc

## 1.0.0-rc.274 (2026-12-08)

### Features

- **niivue:** tool-centric annotations demo toolbar ([f16c71e2](https://github.com/niivue/mono/commit/f16c71e2))
- **niivue:** drag a shape's body to move it in Edit mode ([7d034f11](https://github.com/niivue/mono/commit/7d034f11))
- **niivue:** annotations demo Selected shape panel ([2d0621a5](https://github.com/niivue/mono/commit/2d0621a5))
- **niivue:** annotations demo Add/Edit/Erase modes and a sidebar layout ([7851cdba](https://github.com/niivue/mono/commit/7851cdba))
- **niivue:** annotationPressMode separates adding shapes from editing them ([cf752d8c](https://github.com/niivue/mono/commit/cf752d8c))

### Fixes

- **niivue:** PR #949 audit rounds 4-6 for annotation press modes ([#949](https://github.com/niivue/mono/issues/949))
- **niivue:** annotations demo shows Reshape handles while navigating ([02fd2897](https://github.com/niivue/mono/commit/02fd2897))
- **niivue:** annotations demo sidebar under the new niivue.css ([#945](https://github.com/niivue/mono/pull/945))
- **niivue:** PR #949 audit fixes for annotation press modes ([#949](https://github.com/niivue/mono/issues/949))
- **niivue:** Edit mode grabs the selected or topmost overlapping shape ([ca92df1f](https://github.com/niivue/mono/commit/ca92df1f))
- **niivue:** moving polygon-free text records an undo step ([749287b0](https://github.com/niivue/mono/commit/749287b0))
- **niivue:** an Edit-mode move ends at the release point ([bc9fb185](https://github.com/niivue/mono/commit/bc9fb185))
- **niivue:** note commit survives Esc deselect; bound huge strokes with a loop ([562d8f14](https://github.com/niivue/mono/commit/562d8f14))
- **niivue:** undoable note edits in the annotations demo; export AnnotationPressMode ([9d430200](https://github.com/niivue/mono/commit/9d430200))
- **niivue:** an edit-mode click without a drag records no move ([68e63dc0](https://github.com/niivue/mono/commit/68e63dc0))
- **niivue:** a union keeps its measurement, with bounds fitted to the outline ([6dba29b3](https://github.com/niivue/mono/commit/6dba29b3))
- **niivue:** a same-label union drops the drawn shape descriptor ([51b4951c](https://github.com/niivue/mono/commit/51b4951c))
- **niivue:** Edit selects freehand strokes; annotations demo mode switch fixes ([5bdcae92](https://github.com/niivue/mono/commit/5bdcae92))
- **niivue:** annotations demo explains each control in the hint line ([7a4600ba](https://github.com/niivue/mono/commit/7a4600ba))
- **niivue:** annotations demo disables shape options while erasing ([5aa189aa](https://github.com/niivue/mono/commit/5aa189aa))
- **niivue:** Two clicks tooltip: dragging still works ([6e202dee](https://github.com/niivue/mono/commit/6e202dee))
- **niivue:** annotations demo shape options say what they do ([b032faf4](https://github.com/niivue/mono/commit/b032faf4))
- **niivue:** only an angle drag ends with cancelAnnotationInProgress ([82088d09](https://github.com/niivue/mono/commit/82088d09))
- **niivue:** cancelAnnotationInProgress ends a secondary-drag angle arm ([99b3b082](https://github.com/niivue/mono/commit/99b3b082))
- **niivue:** Esc in the annotations demo works off the canvas and in the text field ([e15480f2](https://github.com/niivue/mono/commit/e15480f2))
- **niivue:** annotation demo eraser, hints, swatch and tool label ([#949](https://github.com/niivue/mono/issues/949))
- **niivue:** annotation tool hints match the tools ([765b5f5c](https://github.com/niivue/mono/commit/765b5f5c))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.273 (2026-12-07)

### Features

- **niivue:** one mode choice and per-mode controls in annotation examples ([aaf218be](https://github.com/niivue/mono/commit/aaf218be))

### Fixes

- **demo-uikit:** gallery widgets keep the user's work; 940 audit fixes ([c20da009](https://github.com/niivue/mono/commit/c20da009))
- **niivue:** slides Magnify ends an active measure ([cdb0ff79](https://github.com/niivue/mono/commit/cdb0ff79))
- **niivue:** picking a measure in slides.html ends the magnifier ([f4751613](https://github.com/niivue/mono/commit/f4751613))
- **demo-uikit:** 940-r1 review findings ([10467257](https://github.com/niivue/mono/commit/10467257))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.272 (2026-12-07)

### Fixes

- **niivue:** serve e2e on 127.0.0.1 and pipe server stdout ([#953](https://github.com/niivue/mono/pull/953))

### Thank You

- Chris Rorden

## 1.0.0-rc.271 (2026-12-07)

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

### Thank You

- Chris Drake
- Chris Rorden
- Claude Opus 5.5

## 1.0.0-rc.270 (2026-12-07)

### Features

- ⚠️  **niivue:** read Zeiss LSM stacks; unify TIFF module names ([d2dc5c1f](https://github.com/niivue/mono/commit/d2dc5c1f))

### Fixes

- **examples:** TIFF demo counts LSM planes from metadata and opens .lsm ([6d728b54](https://github.com/niivue/mono/commit/6d728b54))

### Breaking Changes

- **niivue:** read Zeiss LSM stacks; unify TIFF module names  ([d2dc5c1f](https://github.com/niivue/mono/commit/d2dc5c1f))
  omeTiff.ts -> tiffMetadata.ts, omeTiffLoader.ts ->
  tiffLoader.ts; loadOmeTiffVolumes -> loadTiffVolumes, omeTiffVolumesFrom ->
  tiffVolumesFrom, fetchOmeTiff -> fetchTiff, omeTiffChannelFile ->
  tiffChannelFile, OmeTiffLoadOptions -> TiffLoadOptions.

### Thank You

- neurolabusc

## 1.0.0-rc.269 (2026-12-07)

### Features

- **nv-ext-tile:** turn OME-Zarr stores without an affine; read RFC-4 axis orientation ([a40e95d6](https://github.com/niivue/mono/commit/a40e95d6))

### Fixes

- OME-Zarr units, translation and 2D placement; MIP colour; range status bar ([61d8a658](https://github.com/niivue/mono/commit/61d8a658))
- octree thin slabs, OME-Zarr 0.6 affine, streamed coarse-floor sync ([a9a90425](https://github.com/niivue/mono/commit/a9a90425))

### Thank You

- neurolabusc

## 1.0.0-rc.268 (2026-12-07)

### Features

- per-mesh material (ambient, specular, shininess) for the phong and flat shaders ([60277570](https://github.com/niivue/mono/commit/60277570))

### Fixes

- accept any finite positive mesh shininess; clamp only for the GPU ([500ad86b](https://github.com/niivue/mono/commit/500ad86b))
- drop redundant mesh material uploads; share material keys ([#944](https://github.com/niivue/mono/issues/944))

### Thank You

- Franco Pestilli
- neurolabusc

## 1.0.0-rc.267 (2026-12-05)

### Fixes

- **niivue:** ROI stats judge an erased shape at the volume's unit ([17e00754](https://github.com/niivue/mono/commit/17e00754))
- **niivue:** shape size cutoffs are mm on metre volumes when drawn, resized or placed ([2ed87bec](https://github.com/niivue/mono/commit/2ed87bec))
- **niivue:** placeAnnotation stores a line's width and outlines small shapes on metre volumes ([a06e1fd2](https://github.com/niivue/mono/commit/a06e1fd2))
- **niivue:** releasing a drag off the slice ends the slice pointer hover ([ceeca8ff](https://github.com/niivue/mono/commit/ceeca8ff))
- **niivue:** annotation hover ends a slice pointer hover with slicePointerLeave ([fec6b1c0](https://github.com/niivue/mono/commit/fec6b1c0))
- placeAnnotation always returns a copy; nv-mcp rejects an infinite shape width ([22519eef](https://github.com/niivue/mono/commit/22519eef))
- **niivue,nv-mcp:** place agent-added annotations in nv-mcp, not in core ([6e38eade](https://github.com/niivue/mono/commit/6e38eade))
- **niivue:** anchor added annotations on the layer shown; nv-mcp adds shapes by corners ([a1ac87df](https://github.com/niivue/mono/commit/a1ac87df))
- **demo-ext-drawing:** cancel an in-flight wand preview on clear ([f6574abd](https://github.com/niivue/mono/commit/f6574abd))
- **niivue:** emit slicePointerLeave when the pointer leaves a bounded instance ([eaedd2c6](https://github.com/niivue/mono/commit/eaedd2c6))
- **niivue:** resolve slice pointer events in instance bounds ([98fff3b6](https://github.com/niivue/mono/commit/98fff3b6))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.266 (2026-12-05)

### Fixes

- **ipyniivue:** one pending-request model for strict props; drawing mark cannot leak ([3d7f89ff](https://github.com/niivue/mono/commit/3d7f89ff))
- a full drawing upload survives later strokes; widget saves see queued palettes ([d96368a5](https://github.com/niivue/mono/commit/d96368a5))
- opacity joins the drawing upload key; widget skips superseded strict values ([5173ac77](https://github.com/niivue/mono/commit/5173ac77))
- full drawing upload after a palette change; widget strict props in order ([44258b02](https://github.com/niivue/mono/commit/44258b02))
- a label 'Draw' restyles drawings; ipyniivue strict props after queue ([eaad3c03](https://github.com/niivue/mono/commit/eaad3c03))
- **niivue:** harden document load; one drawing LUT accessor ([cc7f12da](https://github.com/niivue/mono/commit/cc7f12da))
- **niivue:** drawColormap setter accepts the default name it reports ([66820a20](https://github.com/niivue/mono/commit/66820a20))
- **niivue:** a bad document setting cannot empty the viewer ([a913e86a](https://github.com/niivue/mono/commit/a913e86a))
- cumulative audit of #931, #932, #933, #936 ([#931](https://github.com/niivue/mono/issues/931), [#932](https://github.com/niivue/mono/issues/932), [#933](https://github.com/niivue/mono/issues/933), [#936](https://github.com/niivue/mono/issues/936))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.253

### Thank You

- neurolabusc

## 1.0.0-rc.265 (2026-12-05)

### Fixes

- **nv-mcp:** keep no-volume stats only for a rigidly moved outline measure ([a94f6aa5](https://github.com/niivue/mono/commit/a94f6aa5))
- **nv-mcp:** drop a stale length on a no-volume resize; oblique move e2e ([a35fa530](https://github.com/niivue/mono/commit/a35fa530))
- **niivue:** remeasure moved annotations; oblique SVG export ([aedc7eb4](https://github.com/niivue/mono/commit/aedc7eb4))
- **niivue:** ignore an array ui.graph in a loaded document ([87a589c8](https://github.com/niivue/mono/commit/87a589c8))
- **niivue:** default a non-object ui.graph and normalize meshThicknessOn2D on load ([4e5b3f8b](https://github.com/niivue/mono/commit/4e5b3f8b))
- **niivue:** slice tolerance from the volume's real voxel axes ([44b2dbb8](https://github.com/niivue/mono/commit/44b2dbb8))
- **niivue:** derive an annotation's slice anchor, never store it ([2c7061df](https://github.com/niivue/mono/commit/2c7061df))
- **niivue:** one on-slice test for drawing, picking, stats and SVG export ([2c943377](https://github.com/niivue/mono/commit/2c943377))
- **niivue:** normalize rulerUnits and null graph line keys on load ([a5cc6838](https://github.com/niivue/mono/commit/a5cc6838))
- ⚠️  **niivue:** keep isDragDropEnabled on the controller only ([e687371c](https://github.com/niivue/mono/commit/e687371c))
- **niivue:** clamp constructor options and documents like the setters ([daa7559b](https://github.com/niivue/mono/commit/daa7559b))
- **niivue:** annotation slice tolerance is half a voxel along the tile depth ([1bffa649](https://github.com/niivue/mono/commit/1bffa649))
- **niivue:** name document change events after their setters ([9ca64c74](https://github.com/niivue/mono/commit/9ca64c74))
- **niivue:** share one scheduled render across busy and chunk-pump paths ([f7acebe2](https://github.com/niivue/mono/commit/f7acebe2))
- **niivue:** keep one pending busy render retry per view ([69e6066c](https://github.com/niivue/mono/commit/69e6066c))

### Breaking Changes

- **niivue:** keep isDragDropEnabled on the controller only  ([e687371c](https://github.com/niivue/mono/commit/e687371c))
  InteractionConfig no longer has isDragDropEnabled, and
  documents no longer carry it.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Updated Dependencies

- Updated uikit to 1.0.0-rc.252

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.264 (2026-12-04)

### Features

- **niivue:** store custom app data in documents ([697eae0c](https://github.com/niivue/mono/commit/697eae0c))
- **niivue:** load complex NIfTI as its real part ([c1bfa36c](https://github.com/niivue/mono/commit/c1bfa36c))
- **niivue:** color tracts by a voxel volume ([db6b02ae](https://github.com/niivue/mono/commit/db6b02ae))
- **niivue:** sample a voxel volume onto a mesh layer ([ef15c668](https://github.com/niivue/mono/commit/ef15c668))

### Fixes

- **niivue:** address PR 938 audit ([a96a2c31](https://github.com/niivue/mono/commit/a96a2c31))

### Thank You

- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.263 (2026-12-03)

### Fixes

- **uikit:** shared GPU resource lifecycle ([80c9ab83](https://github.com/niivue/mono/commit/80c9ab83))
- no hover redraw for text labels; text handle visibility checked on hit ([e39aa680](https://github.com/niivue/mono/commit/e39aa680))
- text label audit fixes and reuse ([97beef54](https://github.com/niivue/mono/commit/97beef54))

### Performance

- **uikit:** share programs, pipelines and the default font atlas per context ([24938139](https://github.com/niivue/mono/commit/24938139))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.251

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.262 (2026-12-03)

### Features

- **uikit:** text labels on any canvas; niivue text annotations use them ([a3e31f9d](https://github.com/niivue/mono/commit/a3e31f9d))
- **niivue:** text annotation tool ([d1125067](https://github.com/niivue/mono/commit/d1125067))

### Fixes

- text note audit fixes ([6c5b8dac](https://github.com/niivue/mono/commit/6c5b8dac))
- **niivue:** a text note's handle is grabbable only where it is drawn ([293024b7](https://github.com/niivue/mono/commit/293024b7))
- place a text note by its end; MCP defaults a text shape's start ([b2dbcec9](https://github.com/niivue/mono/commit/b2dbcec9))
- **niivue:** the eraser removes a text note that has no polygons ([67b212d5](https://github.com/niivue/mono/commit/67b212d5))
- **niivue:** a text note with no polygons can be moved by its handle ([b4688962](https://github.com/niivue/mono/commit/b4688962))
- **niivue:** a text note with no polygons is anchored by its shape end ([89680965](https://github.com/niivue/mono/commit/89680965))
- **niivue:** SVG export keeps a text annotation without region polygons ([bd0815c9](https://github.com/niivue/mono/commit/bd0815c9))
- **niivue:** a space is not a visible glyph for the text placeholder check ([9cf68a77](https://github.com/niivue/mono/commit/9cf68a77))
- **niivue:** text with no glyph in the UI atlas shows the placeholder ([9fc102c1](https://github.com/niivue/mono/commit/9fc102c1))
- **niivue:** blank text annotations show the placeholder ([0fbabefa](https://github.com/niivue/mono/commit/0fbabefa))
- **niivue:** shrink a text box larger than its tile; no handles when panned out ([e5d761ed](https://github.com/niivue/mono/commit/e5d761ed))
- **niivue:** text annotation review fixes; move the standalone label overlay out ([#924](https://github.com/niivue/mono/issues/924))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.250

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.261 (2026-12-02)

### Fixes

- **uikit:** one-copy text outlines; inset text quads half a texel ([a24d4f1d](https://github.com/niivue/mono/commit/a24d4f1d))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.249

### Thank You

- neurolabusc

## 1.0.0-rc.260 (2026-12-02)

### Fixes

- PR 925 audit follow-ups; trim tests ([02bdbac5](https://github.com/niivue/mono/commit/02bdbac5))
- keep the cinematic look on a same-series reload; name hidden labels in the tile warning ([19892b2b](https://github.com/niivue/mono/commit/19892b2b))
- **niivue:** an empty drawing still has no cinematic labels ([#911](https://github.com/niivue/mono/issues/911))
- **niivue:** #918-#922 review follow-ups ([#918](https://github.com/niivue/mono/issues/918), [#922](https://github.com/niivue/mono/issues/922), [#919](https://github.com/niivue/mono/issues/919), [#921](https://github.com/niivue/mono/issues/921), [#920](https://github.com/niivue/mono/issues/920))
- **niivue:** cinematic label cut-outs, stale label warning, drawing warning ([#911](https://github.com/niivue/mono/issues/911))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.259 (2026-12-02)

### Features

- **examples:** magnifier tool in vox.gestures and slides; slides tool menu starts at None ([a36f44d9](https://github.com/niivue/mono/commit/a36f44d9))
- **niivue:** bidirectional is one drag; Shift squares box shapes ([dc9fb576](https://github.com/niivue/mono/commit/dc9fb576))

### Thank You

- neurolabusc

## 1.0.0-rc.258 (2026-12-02)

### Fixes

- **niivue:** a slide's first window drag starts from the window on screen ([44b50a39](https://github.com/niivue/mono/commit/44b50a39))

### Thank You

- neurolabusc

## 1.0.0-rc.257 (2026-12-02)

### Features

- **examples:** OHIF-style measurement tools and drag menus in the annotations demo ([fc988e16](https://github.com/niivue/mono/commit/fc988e16))

### Thank You

- neurolabusc

## 1.0.0-rc.256 (2026-12-02)

### Fixes

- **niivue:** bidirectional label beside the axes' crossing; backed measurement labels ([f0ea6594](https://github.com/niivue/mono/commit/f0ea6594))

### Thank You

- neurolabusc

## 1.0.0-rc.255 (2026-12-02)

### Fixes

- **niivue:** live wire snaps and measures on the shown voxel layer ([38b2e2e6](https://github.com/niivue/mono/commit/38b2e2e6))
- **niivue:** float rounding no longer undoes a linked pane's crosshair move ([a018c735](https://github.com/niivue/mono/commit/a018c735))

### Thank You

- neurolabusc

## 1.0.0-rc.254 (2026-12-02)

### Fixes

- **niivue:** reject damaged AFNI .BRIK.gz instead of loading it raw ([85e1b211](https://github.com/niivue/mono/commit/85e1b211))
- **niivue:** AFNI equal-size gzip BRIK; exact MetaImage keys ([26f8fb2d](https://github.com/niivue/mono/commit/26f8fb2d))
- **niivue:** specialize byte swap; fix MIF/MHA/AFNI/signal byte-order paths ([bf1e9569](https://github.com/niivue/mono/commit/bf1e9569))
- **niivue:** byte-swap big-endian NIfTI, NRRD, MetaImage, MIF and AFNI voxels ([c2aeaf29](https://github.com/niivue/mono/commit/c2aeaf29))

### Thank You

- Claude Fable 5.2
- Claude Opus 5.5
- heojunfo
- neurolabusc

## 1.0.0-rc.253 (2026-12-01)

### Features

- **niivue:** rulerLabelStyle 'along' draws shape labels outlined and unboxed ([35072357](https://github.com/niivue/mono/commit/35072357))

### Fixes

- **niivue:** 'along' shape labels size and outline like the ruler text ([87553127](https://github.com/niivue/mono/commit/87553127))
- **niivue:** 'along' shape labels follow rulerFontSize, keep line breaks, centre like 'boxed' ([e75db792](https://github.com/niivue/mono/commit/e75db792))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.252 (2026-12-01)

### Fixes

- **niivue:** mask unused high bits of 9..15-bit raw-gray samples ([da9cb253](https://github.com/niivue/mono/commit/da9cb253))
- review follow-ups from PRs #904-#909 ([#904](https://github.com/niivue/mono/issues/904), [#909](https://github.com/niivue/mono/issues/909), [#906](https://github.com/niivue/mono/issues/906), [#907](https://github.com/niivue/mono/issues/907), [#908](https://github.com/niivue/mono/issues/908))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.251 (2026-12-01)

### Features

- **niivue:** draw the drawing in cinematic renders; volumeCinematic.colormap ([39dd54f6](https://github.com/niivue/mono/commit/39dd54f6))

### Thank You

- neurolabusc

## 1.0.0-rc.250 (2026-12-01)

### Fixes

- **niivue:** mesh.basic demo keeps the selected shader for new meshes ([f44b1956](https://github.com/niivue/mono/commit/f44b1956))

### Thank You

- neurolabusc

## 1.0.0-rc.249 (2026-12-01)

### Features

- **niivue:** a dragged arrow points at where the drag began ([3b663ae9](https://github.com/niivue/mono/commit/3b663ae9))

### Fixes

- **niivue:** keep thin 2D crosshair lines from vanishing ([cc52b3bb](https://github.com/niivue/mono/commit/cc52b3bb))

### Thank You

- neurolabusc

## 1.0.0-rc.248 (2026-12-01)

### Features

- **niivue:** replace the 2D slice cubes with a compass ([08263961](https://github.com/niivue/mono/commit/08263961))
- **niivue:** show slice tilt with a buried crosshair and 2D cubes ([c1501044](https://github.com/niivue/mono/commit/c1501044))
- **niivue:** convert scenes without isSliceMM to image space ([7a86e024](https://github.com/niivue/mono/commit/7a86e024))
- **niivue:** draw image-space slices as rectangles ([4c1cfcac](https://github.com/niivue/mono/commit/4c1cfcac))
- **niivue:** support sliceAlignment in documents, MCP, Python and docs ([c17c6503](https://github.com/niivue/mono/commit/c17c6503))
- **niivue:** refuse new boxes and circles on image-space slices ([65d0ae80](https://github.com/niivue/mono/commit/65d0ae80))
- **niivue:** make slice overlays follow image space ([61074b91](https://github.com/niivue/mono/commit/61074b91))
- **niivue:** add sliceAlignment for image-space slices ([e444e323](https://github.com/niivue/mono/commit/e444e323))
- **niivue:** add the math for image-space slices ([55ad2f2b](https://github.com/niivue/mono/commit/55ad2f2b))

### Fixes

- **niivue:** derive the 2D volume ray from the framed camera ([24290256](https://github.com/niivue/mono/commit/24290256))
- **niivue:** address the second image-space slice review ([44633ce0](https://github.com/niivue/mono/commit/44633ce0))
- **niivue:** address the image-space slice review ([504064b2](https://github.com/niivue/mono/commit/504064b2))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.247 (2026-12-01)

### Features

- **niivue:** add studio mesh shader ([f270a205](https://github.com/niivue/mono/commit/f270a205))
- **niivue:** add harmonics mesh shader ([40229307](https://github.com/niivue/mono/commit/40229307))

### Thank You

- neurolabusc

## 1.0.0-rc.246 (2026-12-01)

### Fixes

- **niivue:** clamp ruler sizes in the constructor and loadDocument ([6c475267](https://github.com/niivue/mono/commit/6c475267))
- **niivue:** ruler size setters reject NaN and negatives ([3ac54af7](https://github.com/niivue/mono/commit/3ac54af7))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.245 (2026-11-30)

### Features

- **uikit:** wide-range Ubuntu atlas and one-copy text outlines ([36ceb535](https://github.com/niivue/mono/commit/36ceb535))

### Fixes

- **uikit:** rebuild the Ubuntu atlas at 40 px with a 0.4 em range ([cf8f3a34](https://github.com/niivue/mono/commit/cf8f3a34))
- **niivue:** keep ruler ticks 2 CSS px clear of each other ([d9503b49](https://github.com/niivue/mono/commit/d9503b49))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.248

### Thank You

- neurolabusc

## 1.0.0-rc.244 (2026-11-30)

### Features

- rulerLabelStyle 'along' and rulerFontSize for measurement rulers ([db669e37](https://github.com/niivue/mono/commit/db669e37))
- **niivue:** rulerTickWidth, rulerTickLength and rulerTickGap ruler settings ([b7d28e19](https://github.com/niivue/mono/commit/b7d28e19))

### Fixes

- **niivue:** size ruler text in pixels and share uikit's ruler text ([bc93e22d](https://github.com/niivue/mono/commit/bc93e22d))
- **niivue:** rulerFontSize sizes boxed ruler text ([4ffcdd84](https://github.com/niivue/mono/commit/4ffcdd84))
- **niivue:** along ruler label on a zero-length ruler; restore moved JSDoc ([5a3fe746](https://github.com/niivue/mono/commit/5a3fe746))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.247

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.243 (2026-11-30)

### Features

- window/level and the contrast box on RGB slides ([#816](https://github.com/niivue/mono/issues/816))

### Fixes

- **niivue:** a window drag starts from the window a half-set channel renders with ([3a7fff50](https://github.com/niivue/mono/commit/3a7fff50))
- an RGB slide's unset window starts at 0..255; a tool switch drops a half-placed ruler ([32894f80](https://github.com/niivue/mono/commit/32894f80))

### Performance

- **niivue:** a text-heavy renderer benchmark scenario ([3c96cc62](https://github.com/niivue/mono/commit/3c96cc62))

### Refactors

- ⚠️  one text renderer, uikit's, for core labels and uikit text ([877e31cf](https://github.com/niivue/mono/commit/877e31cf))

### Breaking Changes

- one text renderer, uikit's, for core labels and uikit text  ([877e31cf](https://github.com/niivue/mono/commit/877e31cf))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.246

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.242 (2026-11-30)

### Features

- **uikit:** UIKitCanvasHost runs uikit on a bare WebGL2 or WebGPU canvas ([81e8788b](https://github.com/niivue/mono/commit/81e8788b))
- µ ° ± ² ³ in the bundled font; unit labels read µm, mm², µm² ([aa1053a8](https://github.com/niivue/mono/commit/aa1053a8))

### Fixes

- **niivue:** a hidden selected annotation draws no handles ([e6902e14](https://github.com/niivue/mono/commit/e6902e14))
- **uikit:** UIKitCanvasHost gives overlays and the clear the whole canvas ([3c4838da](https://github.com/niivue/mono/commit/3c4838da))
- **niivue:** measured lines have no translucent band, and fewer ticks when short ([b76ce911](https://github.com/niivue/mono/commit/b76ce911))
- **niivue:** a measured line's end handle edits it at any length too ([7574bad7](https://github.com/niivue/mono/commit/7574bad7))
- **niivue:** documents saved with mergesOverlaps: false still keep annotations apart ([8737b7c9](https://github.com/niivue/mono/commit/8737b7c9))
- **niivue:** a measured line keeps its length on a tilted slice and at any size ([0c56a54f](https://github.com/niivue/mono/commit/0c56a54f))

### Refactors

- ⚠️  **niivue:** core text reads uikit's font model ([9ace4e65](https://github.com/niivue/mono/commit/9ace4e65))
- ⚠️  NiiVue's uikit widgets move into @niivue/niivue/uikit; uikit drops niivue ([2f1650c3](https://github.com/niivue/mono/commit/2f1650c3))
- ⚠️  **niivue:** neutral names for the overlay hook types ([62a272a7](https://github.com/niivue/mono/commit/62a272a7))
- ⚠️  **niivue:** one live-wire cost, cornerstone's LivewireScissors ([8355b9fe](https://github.com/niivue/mono/commit/8355b9fe))
- ⚠️  drag-mode measurements and angles are annotations ([861807e0](https://github.com/niivue/mono/commit/861807e0))
- ⚠️  **uikit:** stand alone, with root, controls and niivue entries ([8cdb8fde](https://github.com/niivue/mono/commit/8cdb8fde))
- ⚠️  core draws annotations; one annotation event; drop annotationMergesOverlaps ([28eeba2c](https://github.com/niivue/mono/commit/28eeba2c))

### Breaking Changes

- **niivue:** core text reads uikit's font model  ([9ace4e65](https://github.com/niivue/mono/commit/9ace4e65))
  FontMetrics (NVFontData.metrics) is uikit's
  UIKitFontMetrics. Build a custom font's metrics with parseFont from
  @niivue/uikit. ipyniivue drops set_font (a Map cannot cross the JSON
  bridge); use set_font_from_url.
- NiiVue's uikit widgets move into @niivue/niivue/uikit; uikit drops niivue  ([2f1650c3](https://github.com/niivue/mono/commit/2f1650c3))
  import the slide helpers, UIKitSlideMinimapOverlay,
  UIKitDrawingSlices and UIKitSubvolumeSelector from '@niivue/niivue/uikit'
  (was '@niivue/uikit/niivue'). The uikit demo pages are at /demo-uikit/.
- **niivue:** neutral names for the overlay hook types  ([62a272a7](https://github.com/niivue/mono/commit/62a272a7))
- **niivue:** one live-wire cost, cornerstone's LivewireScissors  ([8355b9fe](https://github.com/niivue/mono/commit/8355b9fe))
- drag-mode measurements and angles are annotations  ([861807e0](https://github.com/niivue/mono/commit/861807e0))
- **uikit:** stand alone, with root, controls and niivue entries  ([8cdb8fde](https://github.com/niivue/mono/commit/8cdb8fde))
- core draws annotations; one annotation event; drop annotationMergesOverlaps  ([28eeba2c](https://github.com/niivue/mono/commit/28eeba2c))

### Updated Dependencies

- Updated uikit to 1.0.0-rc.245

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.241 (2026-11-28)

### Features

- **niivue:** gzip NVD documents by default ([feb9ee2c](https://github.com/niivue/mono/commit/feb9ee2c))

### Thank You

- neurolabusc

## 1.0.0-rc.240 (2026-11-27)

### Fixes

- **niivue:** linked-view sync record does not retain unlinked viewers ([421b17bc](https://github.com/niivue/mono/commit/421b17bc))
- **niivue:** linked-view sync tracks what it sent per target, so a receipt does not skip a new target's first sync ([97498ee1](https://github.com/niivue/mono/commit/97498ee1))
- **niivue:** linked-view sync stamps only the fields it sends and compares the crosshair in mm ([b7f45b83](https://github.com/niivue/mono/commit/b7f45b83))
- **niivue:** a linked peer does not echo a received move back ([c18a583a](https://github.com/niivue/mono/commit/c18a583a))
- **niivue:** a linked peer's redraw no longer undoes a newer crosshair, pan or 3D move ([a72cf6ff](https://github.com/niivue/mono/commit/a72cf6ff))

### Thank You

- neurolabusc

## 1.0.0-rc.239 (2026-11-27)

### Fixes

- normalize Windows paths in pages-site dev middleware ([d43328b1](https://github.com/niivue/mono/commit/d43328b1))

### Thank You

- liusheng

## 1.0.0-rc.238 (2026-11-23)

### Features

- **niivue:** linkUrl hook and linked meshes in documents ([59f2a240](https://github.com/niivue/mono/commit/59f2a240))

### Fixes

- **niivue:** keep document mesh order when linked meshes load in parallel ([75ce10e0](https://github.com/niivue/mono/commit/75ce10e0))
- **niivue:** omit layer urls on linked document meshes ([852a56d5](https://github.com/niivue/mono/commit/852a56d5))
- **niivue,uikit:** draw superscript digits missing from the font atlas ([e453e99a](https://github.com/niivue/mono/commit/e453e99a))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.237 (2026-11-22)

### Features

- **niivue,uikit:** report the changed voxel box on drawingChanged ([17cc184e](https://github.com/niivue/mono/commit/17cc184e))

### Fixes

- **niivue:** widen the change box when non-overwrite undo prep restores voxels ([1d4dbf31](https://github.com/niivue/mono/commit/1d4dbf31))
- **niivue:** grow the drawing change box from the clamped pen point ([ed1205c3](https://github.com/niivue/mono/commit/ed1205c3))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.236 (2026-11-22)

### Features

- **nv-ohif:** hydrated RTSTRUCT as editable contours; contour segments overlap ([39aed1e3](https://github.com/niivue/mono/commit/39aed1e3))
- **nv-ohif:** contour interpolation, mirror panes, StackScroll over outputs, livewire scissors ([be361b4c](https://github.com/niivue/mono/commit/be361b4c))
- **nv-ohif:** contour segmentation on NiiVue panes (OHIF contour panel, tools, ops, Sculptor) ([4c20570c](https://github.com/niivue/mono/commit/4c20570c))

### Fixes

- review follow-ups for #875-#877 ([#875](https://github.com/niivue/mono/issues/875), [#877](https://github.com/niivue/mono/issues/877))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.235 (2026-11-21)

### Fixes

- **demos:** ordered subvolume Clear; slides undo matches edits by seq ([90b6e476](https://github.com/niivue/mono/commit/90b6e476))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.234 (2026-11-20)

### Fixes

- **niivue:** only a grab deselects when annotation mode is off ([603d468c](https://github.com/niivue/mono/commit/603d468c))
- **niivue:** clamp a bidirectional's crossing, not its dragged end ([e9bb636b](https://github.com/niivue/mono/commit/e9bb636b))
- #868/#869 review follow-ups ([#868](https://github.com/niivue/mono/issues/868), [#869](https://github.com/niivue/mono/issues/869))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.233 (2026-11-20)

### Fixes

- Codex 870-r1, stale Save and evicted slide undo steps ([ae4a6855](https://github.com/niivue/mono/commit/ae4a6855))
- review follow-ups 1118 (undo discard window, cinematic samplers, demos) ([#861](https://github.com/niivue/mono/issues/861), [#853](https://github.com/niivue/mono/issues/853), [#865](https://github.com/niivue/mono/issues/865), [#862](https://github.com/niivue/mono/issues/862))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.232 (2026-11-20)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.231 (2026-11-19)

### Features

- **niivue:** slide Bidirectional and Arrow tools; drawings load within 0.05 voxel ([b5b3f0c6](https://github.com/niivue/mono/commit/b5b3f0c6))

### Thank You

- neurolabusc

## 1.0.0-rc.230 (2026-11-19)

### Features

- **niivue:** drag any shown shape's handle; editable bidirectional and angles ([954ecf1a](https://github.com/niivue/mono/commit/954ecf1a))

### Thank You

- neurolabusc

## 1.0.0-rc.229 (2026-11-19)

### Fixes

- **niivue:** hidden overlays keep the outline on; slide demo exports point annotations ([aec59bcd](https://github.com/niivue/mono/commit/aec59bcd))
- **niivue:** export the slide annotation helpers from the backend entries ([21d0ba43](https://github.com/niivue/mono/commit/21d0ba43))
- **niivue:** slides demo Undo, Clear and SVG export cover measure annotations ([6f078fb4](https://github.com/niivue/mono/commit/6f078fb4))
- **niivue:** no 2D overlay outline while an overlay keeps its colormap alpha ([af1b509a](https://github.com/niivue/mono/commit/af1b509a))
- **niivue:** setSlide drops the old slide's rulers with its annotations ([c90d8032](https://github.com/niivue/mono/commit/c90d8032))
- **niivue:** slide annotation tools with a fixed point count take exactly it ([3cb3829d](https://github.com/niivue/mono/commit/3cb3829d))
- **niivue:** drawShapeFill on a multiplanar or render view fills an axial shape ([31c2afb6](https://github.com/niivue/mono/commit/31c2afb6))
- **niivue:** persist isColormapAlphaKept in documents ([2fbb3524](https://github.com/niivue/mono/commit/2fbb3524))
- **niivue:** slide undo restores an edit that appended a vertex ([59cc0d68](https://github.com/niivue/mono/commit/59cc0d68))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.228 (2026-11-18)

### Fixes

- **niivue:** a discarded push restores the step it evicted ([23a3cb54](https://github.com/niivue/mono/commit/23a3cb54))
- **niivue:** an abandoned setPoints keeps the redo history ([8a984a83](https://github.com/niivue/mono/commit/8a984a83))
- **niivue:** a live wire without a slice guards coincident clicks ([3a78cb2d](https://github.com/niivue/mono/commit/3a78cb2d))
- **niivue:** an abandoned slide setPoints leaves no undo step ([aa100c8d](https://github.com/niivue/mono/commit/aa100c8d))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.227 (2026-11-18)

### Features

- **nv-ext-tile:** support native DICOM WSI grayscale and RGB ([2e38d1d5](https://github.com/niivue/mono/commit/2e38d1d5))

### Thank You

- neurolabusc

## 1.0.0-rc.226 (2026-11-18)

### Fixes

- release volume sampler before cinematic rendering ([6b4f7799](https://github.com/niivue/mono/commit/6b4f7799))

### Thank You

- neurolabusc

## 1.0.0-rc.225 (2026-11-18)

### Fixes

- **niivue:** live wire counts each placed click, seeded or not ([8c45862b](https://github.com/niivue/mono/commit/8c45862b))
- **niivue:** slide setPoints validates first; a shape pick clears the polygon double-click ([3d82d1fa](https://github.com/niivue/mono/commit/3d82d1fa))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.224 (2026-11-18)

### Fixes

- **niivue:** undo rebuilds selection handles; polygon double-click guard expires ([c0c2ebdd](https://github.com/niivue/mono/commit/c0c2ebdd))
- **niivue:** a double-click that closes a slide polygon starts no new one ([3eaf2f35](https://github.com/niivue/mono/commit/3eaf2f35))
- **niivue:** clearing or undoing away the selected annotation clears the selection ([e3f8fa32](https://github.com/niivue/mono/commit/e3f8fa32))
- **niivue:** a zero-size box (an erased probe) can move ([7086d08e](https://github.com/niivue/mono/commit/7086d08e))
- **niivue:** a sub-pixel slide ellipse or circle keeps its outline ([f39c0477](https://github.com/niivue/mono/commit/f39c0477))
- **niivue:** live wire closes on a click near its start only after three clicks ([125ed7bd](https://github.com/niivue/mono/commit/125ed7bd))
- **niivue:** a double-click on a polygon under three vertices keeps the draft ([13b1c98c](https://github.com/niivue/mono/commit/13b1c98c))
- **niivue:** removing the selected annotation clears the selection ([2400cb5c](https://github.com/niivue/mono/commit/2400cb5c))
- **niivue:** focusAnnotation bounds by loop, not spread ([#836](https://github.com/niivue/mono/issues/836))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.223 (2026-11-18)

### Features

- **niivue:** OHIF parity closeout core ([5d0a933f](https://github.com/niivue/mono/commit/5d0a933f))

### Thank You

- neurolabusc

## 1.0.0-rc.222 (2026-11-17)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.221 (2026-11-17)

### Fixes

- **niivue:** pass each gradient compute entry point only the overrides it reads ([a87896df](https://github.com/niivue/mono/commit/a87896df))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.220 (2026-11-17)

### Fixes

- **niivue:** key the 3D stroke sample cache by displayed frame ([bac2ba14](https://github.com/niivue/mono/commit/bac2ba14))
- sample the displayed 4D frame in 3D strokes; exclusive tile seam in sliceAxisAt ([f85b3e07](https://github.com/niivue/mono/commit/f85b3e07))
- **niivue:** read the displayed 4D frame in place for subvolume copy and depth picks ([30fddc6b](https://github.com/niivue/mono/commit/30fddc6b))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.219 (2026-11-17)

### Features

- **uikit:** a 3D sub-volume corner over empty space takes the first corner's depth ([ee9b442c](https://github.com/niivue/mono/commit/ee9b442c))
- **uikit:** right-click sub-volume selector ([b02264ce](https://github.com/niivue/mono/commit/b02264ce))

### Fixes

- **niivue,uikit:** native-stride depth picks at the shown frame; drop stale picks on reset ([df2f18b7](https://github.com/niivue/mono/commit/df2f18b7))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.218 (2026-11-17)

### Features

- **niivue:** cancel a half-drawn annotation from OHIF's menu or Backspace; measurement jump switches localizer output ([d51221b4](https://github.com/niivue/mono/commit/d51221b4))
- **niivue:** with isClickToPlace a multi-click contour closes on a click near its first point ([d5bf54f0](https://github.com/niivue/mono/commit/d5bf54f0))
- **niivue:** annotationHistoryPush event; undoable removeAnnotation / removeAnnotations ([507f8ef6](https://github.com/niivue/mono/commit/507f8ef6))
- **niivue:** measureAngle, measureCobbAngle; click-to-place bidirectional short axis ([f3b51b62](https://github.com/niivue/mono/commit/f3b51b62))
- **niivue:** export mmToSlice2D and computeAnnotationStats ([e1e33134](https://github.com/niivue/mono/commit/e1e33134))
- **niivue:** measurePoint annotation reads the base value at a clicked voxel ([997005a0](https://github.com/niivue/mono/commit/997005a0))

### Fixes

- **niivue:** hand out copies of slide annotations ([67365320](https://github.com/niivue/mono/commit/67365320))
- **niivue:** cull slide lines that miss the view; keep Draw off a measurement press ([7d4c8bf9](https://github.com/niivue/mono/commit/7d4c8bf9))
- **niivue:** cull off-screen slide line annotations ([4c3401d7](https://github.com/niivue/mono/commit/4c3401d7))
- **niivue:** slide areas below 1 um2 no longer read 0 ([#836](https://github.com/niivue/mono/issues/836))
- **niivue:** any unfinished resize reverts where the drag state resets (pinch, annotation mode off), not only on pointercancel ([b40b5901](https://github.com/niivue/mono/commit/b40b5901))
- **niivue:** R15 round 19 — cancelled probe drag restores its point; pointercancel reverts a resize; a new multi-click shape clears the selection ([460de1fa](https://github.com/niivue/mono/commit/460de1fa))
- **niivue:** recomputed angle stats keep the angle drawing recorded ([#836](https://github.com/niivue/mono/issues/836))
- **niivue:** close-click test in bounds-local pixels; nv-mcp removes several annotations, undoably ([#834](https://github.com/niivue/mono/issues/834))
- **niivue:** slide annotation area at large coordinates; setSlide clears annotations ([#836](https://github.com/niivue/mono/issues/836))
- **niivue:** a cancelled annotation resize records no undo step ([#834](https://github.com/niivue/mono/issues/834))
- **niivue:** focusAnnotation centres a slide circle ([#836](https://github.com/niivue/mono/issues/836))
- **niivue:** an annotation drag is in progress; events sync read-only state ([#834](https://github.com/niivue/mono/issues/834))
- **niivue:** slide shapes end at the release; same tool keeps a draft ([#836](https://github.com/niivue/mono/issues/836), [#837](https://github.com/niivue/mono/issues/837))
- **niivue:** computeAnnotationStats measures angle annotations ([#827](https://github.com/niivue/mono/issues/827))
- **niivue:** probe on a selected ROI handle; fast second angle click ([#824](https://github.com/niivue/mono/issues/824), [#827](https://github.com/niivue/mono/issues/827))
- **niivue:** angle and line measurements never merge with or cut an ROI ([#827](https://github.com/niivue/mono/issues/827))
- **niivue:** probe label shows integer voxel values exactly ([#824](https://github.com/niivue/mono/issues/824))
- **niivue:** R14 audit — history replays only its own step; live-wire closes along its snapped edge; close test uses the clicked tile; spline test at 20 samples ([9a6f2d5a](https://github.com/niivue/mono/commit/9a6f2d5a))
- **niivue:** splines sample 20 points per segment, as cornerstone's SplineROI ([bdd8ba38](https://github.com/niivue/mono/commit/bdd8ba38))
- **niivue:** angles are measured on the drawn plane, not its axis projection ([6d36b27a](https://github.com/niivue/mono/commit/6d36b27a))
- **niivue:** backend entries export mmToSlice2D and computeAnnotationStats too ([223ff9cd](https://github.com/niivue/mono/commit/223ff9cd))
- **niivue:** probes land inside regions, never merge, keep their width; label has 4 significant digits ([ce15e4d9](https://github.com/niivue/mono/commit/ce15e4d9))
- **niivue:** a probe samples the displayed 4D frame and its own voxel plane ([221c659c](https://github.com/niivue/mono/commit/221c659c))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.217 (2026-11-17)

### Features

- **niivue:** public drawingGeneration and cancelDrawingLoad() ([6cbe6fbc](https://github.com/niivue/mono/commit/6cbe6fbc))

### Fixes

- **niivue:** TRX ignores a negative NB_STREAMLINES ([#833](https://github.com/niivue/mono/issues/833))
- **niivue:** TRX falls back to the offsets heuristic on a bad header.json ([#832](https://github.com/niivue/mono/issues/832))
- **niivue:** toggling annotationIsDrawnFromCenter drops a parked start's stale preview ([#817](https://github.com/niivue/mono/issues/817))
- **niivue:** a parked bidirectional axis rubber-bands to the cursor ([#815](https://github.com/niivue/mono/issues/815))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.216 (2026-11-17)

### Fixes

- **niivue:** draw the overlay outline outside supra-threshold voxels ([a9fb0ff2](https://github.com/niivue/mono/commit/a9fb0ff2))
- **niivue:** weight negative modulator values by magnitude ([936a379e](https://github.com/niivue/mono/commit/936a379e))

### Performance

- **niivue:** fill caller's RAS array for two-sided modulation ([17396c80](https://github.com/niivue/mono/commit/17396c80))

### Thank You

- Claude Opus 5.5
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.215 (2026-11-16)

### Fixes

- **niivue:** use TRX NB_STREAMLINES to detect legacy offsets ([#831](https://github.com/niivue/mono/issues/831))
- **niivue:** preserve TRX terminal streamline offsets ([3c057471](https://github.com/niivue/mono/commit/3c057471))
- **niivue:** TRK vox_to_ras applied in the wrong order ([62b888f5](https://github.com/niivue/mono/commit/62b888f5))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.214 (2026-11-16)

### Features

- **niivue:** annotationAreaIsGeometric; exact, faster ROI voxel masks ([e2848da7](https://github.com/niivue/mono/commit/e2848da7))

### Fixes

- **niivue:** measure a stored annotation after the merge, not before ([#818](https://github.com/niivue/mono/issues/818))
- **niivue:** an ROI's geometric area unions its overlapping pieces ([#818](https://github.com/niivue/mono/issues/818))
- **niivue:** a voxel inside any hole is outside the ROI, overlapping holes included ([#818](https://github.com/niivue/mono/issues/818))
- **niivue:** an intact circle's stats use its square-constrained box ([#818](https://github.com/niivue/mono/issues/818))
- **niivue:** geometric area of a self-crossing contour uses its even-odd region ([#818](https://github.com/niivue/mono/issues/818))
- **niivue:** bound an intact ellipse's stats scan by the true curve ([#818](https://github.com/niivue/mono/issues/818))
- **niivue:** ROI stats on the anchor plane, sub-voxel geometric area ([#818](https://github.com/niivue/mono/issues/818))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.213 (2026-11-16)

### Features

- **niivue:** annotationIsDrawnFromCenter draws ellipses and circles from their centre ([ca3c6f2c](https://github.com/niivue/mono/commit/ca3c6f2c))

### Fixes

- **niivue:** redraw when annotationIsDrawnFromCenter changes; expose it in nv-mcp ([#817](https://github.com/niivue/mono/issues/817))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.212 (2026-11-16)

### Features

- **niivue:** annotationIsClickToPlace places two-point shapes click-move-click ([7adbd918](https://github.com/niivue/mono/commit/7adbd918))

### Fixes

- **niivue:** a parked click-to-place rubber band clears off its slice ([#815](https://github.com/niivue/mono/issues/815))
- **niivue:** pointer leave drops a parked click-to-place rubber band ([#815](https://github.com/niivue/mono/issues/815))
- **niivue:** entering eraser mode drops a parked click-to-place start ([#815](https://github.com/niivue/mono/issues/815))
- **niivue:** a parked click start beats a selected control point ([#815](https://github.com/niivue/mono/issues/815))
- **niivue:** click-to-place ends a shape on an oblique slice; turning it off drops the preview ([#815](https://github.com/niivue/mono/issues/815))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.211 (2026-11-16)

### Features

- **niivue:** loadDrawing accepts a voxel-aligned label image on another grid ([b10d9740](https://github.com/niivue/mono/commit/b10d9740))

### Fixes

- **niivue:** refuse a scaled drawing on a one-voxel background axis ([#819](https://github.com/niivue/mono/issues/819))
- **niivue:** compare drawing grids in background voxels ([#819](https://github.com/niivue/mono/issues/819))
- **niivue:** place a one-slice drawing of any thickness by its centre; a new background supersedes a pending loadDrawing ([#819](https://github.com/niivue/mono/issues/819))
- **niivue:** refuse a raw drawing of other dims; document drawing restore supersedes a pending loadDrawing ([#819](https://github.com/niivue/mono/issues/819))
- **niivue:** loadDrawing checks the affine on equal dims; a superseded load installs nothing ([ac419167](https://github.com/niivue/mono/commit/ac419167))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.210 (2026-11-16)

### Features

- **slide:** window RGB bitmap tiles through their channel windows ([a04381a6](https://github.com/niivue/mono/commit/a04381a6))

### Fixes

- **niivue:** window thumbnail bitmap tiles after scaling beside fused tiles ([#816](https://github.com/niivue/mono/issues/816))
- **niivue:** preview serves the examples build in dist-examples ([#822](https://github.com/niivue/mono/issues/822))
- **niivue:** window thumbnail bitmap tiles beside fused tiles ([#816](https://github.com/niivue/mono/issues/816))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.209 (2026-11-16)

### Fixes

- **niivue:** a hidden or opacity-0 volume shows no colorbar ([acbc1897](https://github.com/niivue/mono/commit/acbc1897))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.208 (2026-11-16)

### Features

- **niivue:** windowingStep sets the windowing drag gain and direction ([1df5de4d](https://github.com/niivue/mono/commit/1df5de4d))

### Thank You

- neurolabusc

## 1.0.0-rc.207 (2026-11-16)

### Features

- cull hidden mesh labels, PAQD hidden labels, legend solo ([eac95fd0](https://github.com/niivue/mono/commit/eac95fd0))

### Thank You

- neurolabusc

## 1.0.0-rc.206 (2026-11-16)

### Fixes

- **niivue:** ruler labels clear of ticks, no zero measurements, angle tool rework ([aa3157a5](https://github.com/niivue/mono/commit/aa3157a5))

### Thank You

- neurolabusc

## 1.0.0-rc.205 (2026-11-15)

### Features

- **niivue:** resetSettings, FreeSurfer pointsets and annotations; parity table for 1.0 ([6562c5b5](https://github.com/niivue/mono/commit/6562c5b5))
- **niivue:** microscopy presets for linked views and the clip box ([#402](https://github.com/niivue/mono/pull/402))
- **niivue:** maxTileTextureBytes sets a slide view's GPU tile budget ([07a2294d](https://github.com/niivue/mono/commit/07a2294d))

### Fixes

- resolve drawing reset and slide budget audit findings ([f3fd81d3](https://github.com/niivue/mono/commit/f3fd81d3))
- **docs:** serialize slide budget demo rebuilds ([f4613733](https://github.com/niivue/mono/commit/f4613733))
- **niivue:** redraw crosshair arms the volume render hides faintly ([3272f10f](https://github.com/niivue/mono/commit/3272f10f))

### Documentation

- ⚠️  Plugins section with live niimath and dcm2niix demos; retire nv-ext-niimath ([70072c67](https://github.com/niivue/mono/commit/70072c67))

### Chores

- ⚠️  remove nv-ext-isosurface and the MCP add_isosurface tool ([#757](https://github.com/niivue/mono/issues/757))

### Breaking Changes

- Plugins section with live niimath and dcm2niix demos; retire nv-ext-niimath  ([70072c67](https://github.com/niivue/mono/commit/70072c67))
  @niivue/nv-ext-niimath is removed (deprecated on npm);
  use @niivue/niimath directly.
- remove nv-ext-isosurface and the MCP add_isosurface tool  ([#757](https://github.com/niivue/mono/issues/757))
  @niivue/nv-ext-isosurface is removed, and nv-mcp no longer
  offers add_isosurface or NiiVueHost.isosurface.

### Thank You

- neurolabusc

## 1.0.0-rc.204 (2026-11-14)

### Features

- **uikit:** magnifier overlay widget ([db8d16ef](https://github.com/niivue/mono/commit/db8d16ef))

### Fixes

- **niivue:** bench offscreen target allows scene capture ([04110a0c](https://github.com/niivue/mono/commit/04110a0c))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.203 (2026-11-14)

### Features

- **examples:** clean up the microscopy and atlas demos ([bd6f89bf](https://github.com/niivue/mono/commit/bd6f89bf))

### Fixes

- **niivue:** 3D wheel and pinch keep a yoked zoom past 2 ([898a0b97](https://github.com/niivue/mono/commit/898a0b97))
- **examples:** ome.tiff switches file only once its scene loads ([03679558](https://github.com/niivue/mono/commit/03679558))
- **examples:** allen atlas switches dataset only once its channels load ([d90e2c58](https://github.com/niivue/mono/commit/d90e2c58))
- **examples:** a failed local file or corrupt plane keeps the shown image ([5869a81e](https://github.com/niivue/mono/commit/5869a81e))
- **niivue:** yoked 3D zoom scales the 2D zoom instead of snapping it ([a6ebe0f5](https://github.com/niivue/mono/commit/a6ebe0f5))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.202 (2026-11-14)

### Features

- **pages:** publish the UIKit demo pages and list them in the gallery ([3811aa12](https://github.com/niivue/mono/commit/3811aa12))

### Thank You

- neurolabusc

## 1.0.0-rc.201 (2026-11-13)

### Features

- **niivue:** display the Allen mouse CCF atlas with ontology names and scale ([#402](https://github.com/niivue/mono/issues/402))

### Thank You

- neurolabusc

## 1.0.0-rc.200 (2026-11-13)

### Features

- **niivue:** metre and kilometre steps for the auto ruler ([b767242f](https://github.com/niivue/mono/commit/b767242f))

### Fixes

- **niivue:** a source-backed slide keeps its manifest URL in a document ([47a00b18](https://github.com/niivue/mono/commit/47a00b18))
- **niivue:** a bad saved channel blend keeps the slide plane; no-resolver slide restore uses the embedded manifest ([fe634ace](https://github.com/niivue/mono/commit/fe634ace))
- **niivue, nv-ext-tile:** address audit of slide source restore ([4701d00a](https://github.com/niivue/mono/commit/4701d00a))
- **niivue, nv-ext-tile:** restore a saved slide's source and focal plane ([1f6b8f4f](https://github.com/niivue/mono/commit/1f6b8f4f))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.199 (2026-11-13)

### Features

- **niivue:** export readCapped and settleBy for slide-source extensions ([df86ee0c](https://github.com/niivue/mono/commit/df86ee0c))

### Thank You

- neurolabusc

## 1.0.0-rc.198 (2026-11-13)

### Fixes

- **niivue:** freeze slide channels so liveChannels cannot be mutated ([886d5ba8](https://github.com/niivue/mono/commit/886d5ba8))
- **niivue:** keep WebGL2 per-volume cache textures on the single-volume path ([36ddae84](https://github.com/niivue/mono/commit/36ddae84))
- **niivue:** keep WebGPU per-volume cache textures and drop stale chunked aliases ([88acae06](https://github.com/niivue/mono/commit/88acae06))
- **niivue:** drop the whole-volume bind group when the WebGPU base becomes chunked ([ab92b687](https://github.com/niivue/mono/commit/ab92b687))
- **niivue:** keep a chunked volume's chunk 0 alive when a plain volume becomes the background (WebGPU) ([8f4886f9](https://github.com/niivue/mono/commit/8f4886f9))

### Performance

- **niivue:** drop in-bounds ?? 0 in chunkRGBA and hoist isYAxisUp ([abe4cd18](https://github.com/niivue/mono/commit/abe4cd18))
- **niivue:** fuse slide tiles from the live channel state ([a1a3e0cf](https://github.com/niivue/mono/commit/a1a3e0cf))
- **niivue:** reuse slide tile keys and gutter positions across frames ([9d0540db](https://github.com/niivue/mono/commit/9d0540db))
- **niivue:** drop the frustum explode offset and per-corner allocations ([b3934f13](https://github.com/niivue/mono/commit/b3934f13))
- **niivue:** memoise the unexploded chunk draw order per plan ([d27f2df1](https://github.com/niivue/mono/commit/d27f2df1))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.197 (2026-11-13)

### Fixes

- **niivue:** apply the slide ICC table to the CPU thumbnail ([23f9bc6f](https://github.com/niivue/mono/commit/23f9bc6f))

### Thank You

- neurolabusc

## 1.0.0-rc.196 (2026-11-13)

### Features

- **docs-site:** move the docs site to Astro Starlight ([0dc43a4e](https://github.com/niivue/mono/commit/0dc43a4e))

### Fixes

- **docs-site:** address the branch audit ([54864282](https://github.com/niivue/mono/commit/54864282))
- **examples:** show the statistical overlay's colorbar in vox.atlas.stat ([de225e5e](https://github.com/niivue/mono/commit/de225e5e))
- **examples:** open the tract group pages on a group selection ([17a34191](https://github.com/niivue/mono/commit/17a34191))
- **examples:** keep the slide3d HUD off its toolbar ([139d0a60](https://github.com/niivue/mono/commit/139d0a60))
- **examples:** open the slides page on the DICOM-WSI slide ([e9402f4a](https://github.com/niivue/mono/commit/e9402f4a))
- **examples:** end the benchmark on an opaque mesh ([d350a0fc](https://github.com/niivue/mono/commit/d350a0fc))
- **examples:** report the real platform in the benchmark ([ff16685b](https://github.com/niivue/mono/commit/ff16685b))
- **examples:** open the physio graphs on 15 s from the scan start ([133d5b62](https://github.com/niivue/mono/commit/133d5b62))
- **examples:** open the physio graphs on a 30 s window ([c38ad6e0](https://github.com/niivue/mono/commit/c38ad6e0))

### Thank You

- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.195 (2026-11-13)

### Features

- ⚠️  **niivue,nv-ext-tile:** one core ByteLru for the byte caches ([3523b2c2](https://github.com/niivue/mono/commit/3523b2c2))

### Fixes

- **niivue:** ByteLru.remap tests membership, not undefined values ([08647c8d](https://github.com/niivue/mono/commit/08647c8d))
- **niivue:** ByteLru.remap frees a value displaced by a key collision ([7099a882](https://github.com/niivue/mono/commit/7099a882))
- **niivue:** keep an oversize slide tile as the only cache entry ([170d6f78](https://github.com/niivue/mono/commit/170d6f78))

### Breaking Changes

- **niivue,nv-ext-tile:** one core ByteLru for the byte caches  ([3523b2c2](https://github.com/niivue/mono/commit/3523b2c2))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.194 (2026-11-13)

### Fixes

- **niivue:** detach a slide whose document restore was aborted or misconfigured ([45cc6535](https://github.com/niivue/mono/commit/45cc6535))
- **niivue:** a caller's setSlidePlane/clearSlidePlane supersedes a pending document slide restore ([13ea057e](https://github.com/niivue/mono/commit/13ea057e))
- **niivue:** avoid rendering while destroying slide planes ([599e3a99](https://github.com/niivue/mono/commit/599e3a99))
- **niivue:** cancel superseded slide document restores ([597e13b5](https://github.com/niivue/mono/commit/597e13b5))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.193 (2026-11-13)

### Fixes

- **nv-ext-tile:** decode XML character references in OME TiffData attributes ([#49](https://github.com/niivue/mono/issues/49))
- **niivue:** parseOmeXml keeps inherited entity names and XML noncharacters as written ([77feadcb](https://github.com/niivue/mono/commit/77feadcb))
- **niivue:** parseOmeXml keeps references to XML-forbidden characters as written ([#0](https://github.com/niivue/mono/issues/0))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.192 (2026-11-13)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.191 (2026-11-13)

### Fixes

- **niivue:** one header panel colour on both backends ([9f130f21](https://github.com/niivue/mono/commit/9f130f21))

### Thank You

- neurolabusc

## 1.0.0-rc.190 (2026-11-13)

### Fixes

- **niivue:** keep reoriented slide tiles straight-alpha ([9cb0dd3e](https://github.com/niivue/mono/commit/9cb0dd3e))
- **nv-ext-tile:** tie the placement test to the chunked source; doc touch-ups ([5eb4c2b0](https://github.com/niivue/mono/commit/5eb4c2b0))
- **nv-ext-tile:** place whole OME-Zarr levels like streamed ones ([f609ad8b](https://github.com/niivue/mono/commit/f609ad8b))
- **niivue:** blend WebGL2 alpha as WebGPU does ([98b7246b](https://github.com/niivue/mono/commit/98b7246b))
- **niivue:** keep straight alpha in slide tile bitmaps ([103505ee](https://github.com/niivue/mono/commit/103505ee))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.189 (2026-11-13)

### Fixes

- **niivue:** match the 3D slide-plane annotation across backends ([a07ef397](https://github.com/niivue/mono/commit/a07ef397))

### Refactors

- ⚠️  **niivue:** remove unused slide and streaming options ([e2dafbb3](https://github.com/niivue/mono/commit/e2dafbb3))

### Breaking Changes

- **niivue:** remove unused slide and streaming options  ([e2dafbb3](https://github.com/niivue/mono/commit/e2dafbb3))

### Thank You

- neurolabusc

## 1.0.0-rc.188 (2026-11-13)

### Features

- **nv-ext-tile:** apply DICOM ImageOrientationSlide to WSI slides ([46aef03a](https://github.com/niivue/mono/commit/46aef03a))
- support AFNI binary NIML tractography ([22e2152c](https://github.com/niivue/mono/commit/22e2152c))

### Fixes

- **nv-ext-tile:** keep the persistent tier for a page-relative OME-Zarr URL ([7a926cb2](https://github.com/niivue/mono/commit/7a926cb2))
- **niivue:** keep AFNI bundle tags exact as Int32Array dps ([8d5496e7](https://github.com/niivue/mono/commit/8d5496e7))
- **niivue:** reorient fetchTileSamples tiles per tileOrientation ([70c52c2b](https://github.com/niivue/mono/commit/70c52c2b))
- **niivue:** cap placed tiles by texture, not by piece ([1da61b3b](https://github.com/niivue/mono/commit/1da61b3b))

### Performance

- **niivue:** track kept placed tiles with a stamp array, not a Set ([0a794e39](https://github.com/niivue/mono/commit/0a794e39))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.187 (2026-11-13)

### Fixes

- **niivue:** resolve uikit's @niivue/niivue import in the e2e bundle server ([118af83e](https://github.com/niivue/mono/commit/118af83e))
- **niivue,nv-ext-tile:** cancel lazy-frame prefetch when its volume leaves ([cc9a8884](https://github.com/niivue/mono/commit/cc9a8884))
- **niivue:** weight streamed channel-stack fuse by channel opacity ([5e40e43e](https://github.com/niivue/mono/commit/5e40e43e))

### Thank You

- neurolabusc

## 1.0.0-rc.186 (2026-11-12)

### Features

- **niivue, nv-mcp:** tile lane C slide engine (request owners, LOD, frame plan, memory cap, planes, placement, labels) ([ab973380](https://github.com/niivue/mono/commit/ab973380))

### Fixes

- **niivue:** restore a null unit-2 binding after several label tiles ([3de4c231](https://github.com/niivue/mono/commit/3de4c231))
- **niivue,nv-mcp:** PR 748 review findings ([a8c8c787](https://github.com/niivue/mono/commit/a8c8c787))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.185 (2026-11-12)

### Fixes

- **niivue:** a third finger's lift no longer ends a slide pinch ([75946fdb](https://github.com/niivue/mono/commit/75946fdb))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.184 (2026-11-12)

### Features

- **niivue, nv-ext-tile:** tile lane A slide sources (opener, fetch contract, transport checks, grey/signed, vendor layouts) ([fca4aed8](https://github.com/niivue/mono/commit/fca4aed8))

### Fixes

- **niivue:** a manifest's own origin gets the custom fetch with a cross-origin baseUrl ([c43372a7](https://github.com/niivue/mono/commit/c43372a7))
- **nv-ext-tile:** hold every custom fetch to its signal in slideFetch ([6b12c8d7](https://github.com/niivue/mono/commit/6b12c8d7))
- **niivue:** a disposed ManifestRangeSource settles reads a custom fetch leaves pending, and cancels late bodies ([3c71f665](https://github.com/niivue/mono/commit/3c71f665))
- **niivue:** a ManifestRangeSource read refuses a reply that settles after dispose ([24094525](https://github.com/niivue/mono/commit/24094525))
- **niivue:** a disposed ManifestRangeSource never fetches a whole ICC profile ([eb742908](https://github.com/niivue/mono/commit/eb742908))
- **niivue:** ManifestRangeSource checks the Content-Range end too ([a09602ea](https://github.com/niivue/mono/commit/a09602ea))
- **niivue:** ManifestRangeSource without baseUrl scopes custom fetch to the host manifest origin ([4db2ea5b](https://github.com/niivue/mono/commit/4db2ea5b))
- **nv-ext-tile:** PR 746 review fixes (sub-8-bit grey, Philips regex, capped reads) ([0a9d883f](https://github.com/niivue/mono/commit/0a9d883f))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.183 (2026-11-12)

### Features

- **niivue, nv-mcp, nv-ext-isosurface:** tile lane E volumes (lazy frames, restore, readout, histogram, picking, streamed stacks, isosurface) ([8e60f2b4](https://github.com/niivue/mono/commit/8e60f2b4))

### Fixes

- **niivue:** recalculateCalMinMax rejects a frame a lazy volume does not hold ([e53c92e0](https://github.com/niivue/mono/commit/e53c92e0))
- **niivue:** bounds-check streamed voxel reads; a decoded NaN is exact ([de609051](https://github.com/niivue/mono/commit/de609051))
- **niivue:** the readout never holds a brick larger than readoutBytes ([e79a4f1c](https://github.com/niivue/mono/commit/e79a4f1c))
- **niivue:** a caller that aborts a shared region read rejects ([e3f3dbbe](https://github.com/niivue/mono/commit/e3f3dbbe))
- **niivue:** dispose a lazy restore's source when it is superseded ([b673a095](https://github.com/niivue/mono/commit/b673a095))
- **niivue:** fresh read after an aborted region; release superseded and wrong-kind sources ([c4d05b85](https://github.com/niivue/mono/commit/c4d05b85))
- **niivue:** drop Bearer param values with leading whitespace ([3169fadb](https://github.com/niivue/mono/commit/3169fadb))
- **niivue:** newest frame request wins through the floor wait; drop protocol-relative URL params ([538e70eb](https://github.com/niivue/mono/commit/538e70eb))
- **niivue:** commit a frame switch only between floor installs ([2ec0844c](https://github.com/niivue/mono/commit/2ec0844c))
- **niivue:** PR 747 review findings (frame floor race, credentials, restore) ([bb86fad0](https://github.com/niivue/mono/commit/bb86fad0))
- **niivue:** settle on fused stack chunks; quiet pick abort on destroy ([bdefac9c](https://github.com/niivue/mono/commit/bdefac9c))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.182 (2026-11-12)

### Features

- slide viewer shell (createSlideView) for every NVSlide consumer ([7c86bb87](https://github.com/niivue/mono/commit/7c86bb87))

### Fixes

- **niivue:** tear down a WebGL2 slide renderer whose init failed ([0377013c](https://github.com/niivue/mono/commit/0377013c))
- **niivue:** cancelGesture skips the done callback ([acdf83cf](https://github.com/niivue/mono/commit/acdf83cf))
- **niivue:** retry any backend after a failure on a fresh canvas ([f7448bba](https://github.com/niivue/mono/commit/f7448bba))
- **niivue, uikit:** PR 744 review round 3 ([f6ffd355](https://github.com/niivue/mono/commit/f6ffd355))
- **niivue, uikit:** PR 744 review findings ([48c0805f](https://github.com/niivue/mono/commit/48c0805f))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.181 (2026-11-12)

### Features

- **niivue, nv-ext-tile:** tiled-image P0 foundation (split, shared helpers, contracts, baseline) ([7d843ee1](https://github.com/niivue/mono/commit/7d843ee1))

### Thank You

- neurolabusc

## 1.0.0-rc.180 (2026-11-12)

### Fixes

- **niivue:** a shared render-tile edge picks with the tile hitTest chose ([4029500b](https://github.com/niivue/mono/commit/4029500b))
- **niivue:** SlideRendererGPU.destroy frees the device it requested ([6bcf0dab](https://github.com/niivue/mono/commit/6bcf0dab))
- **niivue:** pick a slide plane with the render tile under the point ([#739](https://github.com/niivue/mono/issues/739))
- **niivue:** double-click on a slide plane places the crosshair ([1573183e](https://github.com/niivue/mono/commit/1573183e))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.179 (2026-11-12)

### Features

- **niivue:** pure cyan and yellow channel ramps ([66b20d23](https://github.com/niivue/mono/commit/66b20d23))

### Thank You

- neurolabusc

## 1.0.0-rc.178 (2026-11-12)

### Features

- lazy OME-Zarr time (VolumeFrameSource) and label stores ([5d13803f](https://github.com/niivue/mono/commit/5d13803f))

### Fixes

- **niivue:** join the volume addVolume produced, not the last one ([e5cdfd79](https://github.com/niivue/mono/commit/e5cdfd79))
- **niivue:** a volume added mid-fetch keeps the frame switch alive ([84708e9e](https://github.com/niivue/mono/commit/84708e9e))
- **niivue:** tie a pending frame fetch to its volumes, not the group key ([70700d3a](https://github.com/niivue/mono/commit/70700d3a))
- **niivue:** PR 737 r7 wrap frame sources and emit after the group commits ([393eeac7](https://github.com/niivue/mono/commit/393eeac7))
- **niivue:** PR 737 r6 frame-source image ownership and scene replacement ([85a9b25d](https://github.com/niivue/mono/commit/85a9b25d))
- **niivue:** PR 737 r5 an NVImage loaded directly gets its own frame state ([2a9fc03f](https://github.com/niivue/mono/commit/2a9fc03f))
- **niivue:** PR 737 r4 a shorter volume joining a frame fetch re-clamps the group ([2117a9ff](https://github.com/niivue/mono/commit/2117a9ff))
- **niivue,nv-ext-tile:** PR 737 review fixes for lazy OME-Zarr frames ([8eb4bf79](https://github.com/niivue/mono/commit/8eb4bf79))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.177 (2026-11-12)

### Features

- **niivue:** GPU window/colormap for scalar slide tiles ([#159](https://github.com/niivue/mono/pull/159))

### Fixes

- **slide:** choose the fuse uniform path by the clamped scale ([feac24da](https://github.com/niivue/mono/commit/feac24da))
- **slide:** normalised fuse uniforms for windows past float32 even scaled ([96d686fa](https://github.com/niivue/mono/commit/96d686fa))
- **slide:** scale fuse uniforms per window by a power of two ([72faff3e](https://github.com/niivue/mono/commit/72faff3e))
- **slide:** keep float32 fuse windows wider than the float max finite ([9ebf8cc9](https://github.com/niivue/mono/commit/9ebf8cc9))
- **niivue:** keep slide fusion finite for float32 windows near the float max ([57fa43c8](https://github.com/niivue/mono/commit/57fa43c8))
- **slide:** keep the fuse shaders from folding the calMin split ([0e4066a2](https://github.com/niivue/mono/commit/0e4066a2))
- **slide:** exact float32 fuse windows at large values; PR 740 review fixes ([2095205e](https://github.com/niivue/mono/commit/2095205e))
- **uikit:** draw the slide minimap on SwiftShader WebGPU ([e0bee49b](https://github.com/niivue/mono/commit/e0bee49b))
- **niivue:** clamp maxRawPoolBytes to 0-64 MiB ([761da8cd](https://github.com/niivue/mono/commit/761da8cd))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.176 (2026-11-12)

### Features

- slide readout in locationChange, slide panes and MCP ([d0bcff89](https://github.com/niivue/mono/commit/d0bcff89))

### Fixes

- **niivue:** slideSampleAt refuses a lone coordinate ([67c382a2](https://github.com/niivue/mono/commit/67c382a2))
- **niivue:** crosshair arms reach a crosshair past the scene extents ([65389ecf](https://github.com/niivue/mono/commit/65389ecf))
- **niivue:** crosshair clamp includes the slide plane ([74d7b46d](https://github.com/niivue/mono/commit/74d7b46d))
- **niivue:** re-emit the slide readout when a channel is renamed ([2366dbb7](https://github.com/niivue/mono/commit/2366dbb7))
- **niivue:** emit locationChange when the slide readout changes or goes away ([0157e440](https://github.com/niivue/mono/commit/0157e440))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.175 (2026-11-12)

### Features

- **nv-ext-tile:** fill DICOM-WSI holes with the recommended absent colour ([454b7a26](https://github.com/niivue/mono/commit/454b7a26))

### Thank You

- neurolabusc

## 1.0.0-rc.174 (2026-11-12)

### Features

- **nv-ext-tile:** 2-98% slide windows and storedToValue for quantized channels ([685750ee](https://github.com/niivue/mono/commit/685750ee))

### Thank You

- neurolabusc

## 1.0.0-rc.173 (2026-11-12)

### Features

- **niivue:** NVSlide pixel readout (sampleAt, loadSampleAt) ([#159](https://github.com/niivue/mono/issues/159))

### Fixes

- **niivue:** loadSampleAt resolves uncached on abort; inactive channel hidden before cache ([4c5480e0](https://github.com/niivue/mono/commit/4c5480e0))
- **niivue:** sampleAt reports hidden by visibility; no tile loads after dispose ([3efcdf0d](https://github.com/niivue/mono/commit/3efcdf0d))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.172 (2026-11-12)

### Features

- **niivue:** slide scale bars (standalone panes and slide planes) ([2040fe8e](https://github.com/niivue/mono/commit/2040fe8e))

### Thank You

- neurolabusc

## 1.0.0-rc.171 (2026-11-11)

### Fixes

- **niivue:** keep WebGPU slide-plane buffers per draw for the whole pass ([1ef0868b](https://github.com/niivue/mono/commit/1ef0868b))
- **niivue:** key slide tile textures by slide, so two slides draw in one frame ([c8471499](https://github.com/niivue/mono/commit/c8471499))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.170 (2026-11-11)

### Features

- **niivue:** slide plane colour management setter; nv-mcp set_slide color_management ([4512a1fd](https://github.com/niivue/mono/commit/4512a1fd))

### Thank You

- neurolabusc

## 1.0.0-rc.169 (2026-11-11)

### Performance

- **niivue:** set the WebGL2 slide isNearest uniform once per shader use ([45dca65d](https://github.com/niivue/mono/commit/45dca65d))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.168 (2026-11-11)

### Refactors

- ⚠️  **niivue:** rename NVSlide plane/setPlane to planeIndex/setPlaneIndex ([9cfc70a4](https://github.com/niivue/mono/commit/9cfc70a4))

### Breaking Changes

- **niivue:** rename NVSlide plane/setPlane to planeIndex/setPlaneIndex  ([9cfc70a4](https://github.com/niivue/mono/commit/9cfc70a4))
  NVSlide.plane is now NVSlide.planeIndex and
  NVSlide.setPlane() is now NVSlide.setPlaneIndex(); no aliases are kept.
  Claude-Session: https://claude.ai/code/session_01F6ttnTMSWvBfPipb4HPyjh

### Thank You

- neurolabusc

## 1.0.0-rc.167 (2026-11-11)

### Performance

- **niivue:** skip slide tile gutter copies under nearest filtering ([#684](https://github.com/niivue/mono/issues/684))

### Thank You

- neurolabusc

## 1.0.0-rc.166 (2026-11-11)

### Features

- slide demos use NVSlideController (zoom box, middle pan) ([c7e66f5b](https://github.com/niivue/mono/commit/c7e66f5b))

### Thank You

- neurolabusc

## 1.0.0-rc.165 (2026-11-11)

### Features

- **niivue:** NVSlide zoom box and middle-button pan ([2417b872](https://github.com/niivue/mono/commit/2417b872))

### Fixes

- **niivue:** end uncaptured slide gestures on leave; skip collapsed zoom box ([#713](https://github.com/niivue/mono/issues/713))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.164 (2026-11-11)

### Features

- **uikit:** slide minimap widget for NVSlide ([3960f0cc](https://github.com/niivue/mono/commit/3960f0cc))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.163 (2026-11-11)

### Fixes

- **niivue:** validate DZI descriptors and cancel superseded descriptor fetches ([d961ea51](https://github.com/niivue/mono/commit/d961ea51))
- **niivue:** keep a DZI descriptor's query on tile URLs ([78c589b4](https://github.com/niivue/mono/commit/78c589b4))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.162 (2026-11-11)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.161 (2026-11-11)

### Fixes

- guard missing OffscreenCanvas; keep tiny native Pixel Data not-tiled ([b308657c](https://github.com/niivue/mono/commit/b308657c))
- **niivue:** draw a placeholder for a slide tile that cannot be scaled ([134914d1](https://github.com/niivue/mono/commit/134914d1))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.160 (2026-11-11)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.159 (2026-11-11)

### Fixes

- **niivue:** attach-failure cleanup removes the failed viewer by identity ([ead26c44](https://github.com/niivue/mono/commit/ead26c44))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.158 (2026-11-11)

### Features

- **niivue:** side-effect-free @niivue/niivue/scene subpath (scene controller, layouts, types) ([f5a8d852](https://github.com/niivue/mono/commit/f5a8d852))

### Fixes

- **niivue:** volumeAdded reports the viewer's current index ([e34dc700](https://github.com/niivue/mono/commit/e34dc700))
- **niivue:** notify viewer creation after attachment starts ([4868616c](https://github.com/niivue/mono/commit/4868616c))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.157 (2026-11-11)

### Fixes

- **nv-ext-tile:** pin the DICOM slide tile cap to NiiVue's MAX_SLIDE_GRID ([efcba196](https://github.com/niivue/mono/commit/efcba196))
- **niivue:** fail when an oversize slide tile has no 2D context to scale it ([63d8df5f](https://github.com/niivue/mono/commit/63d8df5f))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.156 (2026-11-11)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.155 (2026-11-11)

### Fixes

- **niivue:** scale oversize slide tiles, refresh skipped gutters, inset plane UVs by texture ([2449692e](https://github.com/niivue/mono/commit/2449692e))
- **niivue:** keep slide tile gutter copies in bounds and under the texture limit ([5c00d35e](https://github.com/niivue/mono/commit/5c00d35e))
- **niivue:** 1-texel tile gutter to remove slide seams under linear filtering ([f9b9df21](https://github.com/niivue/mono/commit/f9b9df21))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.154 (2026-11-10)

### Fixes

- **niivue:** cap slide level grids and coalesce tile retry events ([76380039](https://github.com/niivue/mono/commit/76380039))

### Thank You

- neurolabusc

## 1.0.0-rc.153 (2026-11-10)

### Fixes

- **niivue:** look-ahead chunk prefetch for multi-LOD octree plans ([ec9b1396](https://github.com/niivue/mono/commit/ec9b1396))

### Thank You

- neurolabusc

## 1.0.0-rc.152 (2026-11-10)

### Features

- **niivue:** annotationChanged carries added/updated/removed ids ([#125](https://github.com/niivue/mono/pull/125))

### Thank You

- neurolabusc

## 1.0.0-rc.151 (2026-11-10)

### Features

- **demo-ext-tile:** anti-aliasing toggle works under WebGPU ([#643](https://github.com/niivue/mono/issues/643))

### Thank You

- neurolabusc

## 1.0.0-rc.150 (2026-11-10)

### Features

- **demo-ext-tile:** OME-Zarr slide menu with store credits ([2238ca69](https://github.com/niivue/mono/commit/2238ca69))

### Thank You

- neurolabusc

## 1.0.0-rc.149 (2026-11-10)

### Features

- ⚠️  **niivue:** remove deprecated NVSlide.setWindow and window getter ([#659](https://github.com/niivue/mono/issues/659))

### Breaking Changes

- **niivue:** remove deprecated NVSlide.setWindow and window getter  ([#659](https://github.com/niivue/mono/issues/659))
  `slide.setWindow(lo, hi)` -> `slide.setChannel(0,
  { calMin: lo, calMax: hi })`; `slide.window` -> `slide.channels[0]`.
  setChannel treats a non-finite bound as the default window instead of
  rejecting it, so callers validate their own input.

### Thank You

- neurolabusc

## 1.0.0-rc.148 (2026-11-10)

### Features

- **niivue,nv-mcp:** slide plane channel API; set_slide sets channels and blend ([#659](https://github.com/niivue/mono/issues/659))

### Thank You

- neurolabusc

## 1.0.0-rc.147 (2026-11-10)

### Fixes

- **niivue:** check inline demo scripts for missing element ids ([d542d90e](https://github.com/niivue/mono/commit/d542d90e))
- **niivue:** cap a one-row NVSlide view at the tile limit ([#666](https://github.com/niivue/mono/issues/666))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.146 (2026-11-10)

### Fixes

- **niivue:** NVSlide loads only the tiles that fit when no level does ([39b191bd](https://github.com/niivue/mono/commit/39b191bd))

### Thank You

- neurolabusc

## 1.0.0-rc.145 (2026-11-10)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.144 (2026-11-10)

### Fixes

- **examples:** static checks on the demos ([#586](https://github.com/niivue/mono/pull/586))

### Thank You

- neurolabusc

## 1.0.0-rc.143 (2026-11-10)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.142 (2026-11-10)

### Features

- **niivue:** multi-channel slides (NVSlide channels, setChannel, channelBlend) ([87e13ad4](https://github.com/niivue/mono/commit/87e13ad4))

### Fixes

- **niivue:** setChannel keeps a field passed as undefined ([c99b5435](https://github.com/niivue/mono/commit/c99b5435))
- **niivue:** slide channel readback copies, known fields, no fetch when all hidden ([73f48b4e](https://github.com/niivue/mono/commit/73f48b4e))
- **niivue:** slide channel audit follow-ups ([1f1fda20](https://github.com/niivue/mono/commit/1f1fda20))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.141 (2026-11-10)

### Features

- ⚠️  **niivue:** default isAntiAlias to true ([#381](https://github.com/niivue/mono/issues/381))

### Fixes

- **niivue:** turn off anti-aliasing on WebKit in the remaining WebGPU-first demos ([#381](https://github.com/niivue/mono/issues/381))

### Breaking Changes

- **niivue:** default isAntiAlias to true  ([#381](https://github.com/niivue/mono/issues/381))
  isAntiAlias defaults to true. Pages that choose the WebGPU
  backend should pass isAntiAlias: false on WebKit (Safari, iOS) to avoid the
  slowdown.

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.140 (2026-11-10)

### Features

- **niivue:** raw-gray slide tile codec ([db5b7f80](https://github.com/niivue/mono/commit/db5b7f80))

### Fixes

- **niivue:** reject raw-gray tiles with bitsStored above 16 ([259b92da](https://github.com/niivue/mono/commit/259b92da))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.139 (2026-11-10)

### Features

- **examples:** display controls on the slide examples; drop TIFF from slides.html ([9a50860c](https://github.com/niivue/mono/commit/9a50860c))

### Fixes

- **examples:** bind slide3d draw listeners to the live canvas after WebGPU fallback ([bf79b96a](https://github.com/niivue/mono/commit/bf79b96a))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.138 (2026-11-09)

### Fixes

- **examples:** use isDragDropEnabled in freesurfer.clip ([71434b59](https://github.com/niivue/mono/commit/71434b59))
- **examples:** pass the option names NiiVue reads ([#586](https://github.com/niivue/mono/issues/586))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.137 (2026-11-09)

### Fixes

- **niivue:** choose slide levels by device pixels, not CSS pixels ([#638](https://github.com/niivue/mono/issues/638))

### Thank You

- neurolabusc

## 1.0.0-rc.136 (2026-11-09)

### Fixes

- **examples, demos:** live-demo punch list batch ([c26c14a5](https://github.com/niivue/mono/commit/c26c14a5))

### Thank You

- neurolabusc

## 1.0.0-rc.135 (2026-11-09)

### Features

- **niivue:** optional 4x MSAA for SlideRendererGPU ([#638](https://github.com/niivue/mono/issues/638))

### Thank You

- neurolabusc

## 1.0.0-rc.134 (2026-11-09)

### Fixes

- **niivue:** explain chunked volumes accurately in the log ([2e48c660](https://github.com/niivue/mono/commit/2e48c660))

### Thank You

- neurolabusc

## 1.0.0-rc.133 (2026-11-09)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.132 (2026-11-09)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.131 (2026-11-09)

### Features

- **nv-ext-tile:** DicomWebWsiSource for DICOMweb whole-slide tiles ([fd930f5a](https://github.com/niivue/mono/commit/fd930f5a))

### Thank You

- neurolabusc

## 1.0.0-rc.130 (2026-11-09)

### Features

- **niivue:** rotate2D and flip2D turn and mirror slice views on screen ([6165dcb8](https://github.com/niivue/mono/commit/6165dcb8))

### Thank You

- neurolabusc

## 1.0.0-rc.129 (2026-11-09)

### Fixes

- **niivue:** record a coarse floor only once it reaches the view ([83e033fa](https://github.com/niivue/mono/commit/83e033fa))
- **niivue:** a failed chunked init undoes only its own floor set ([8c2b1638](https://github.com/niivue/mono/commit/8c2b1638))
- **niivue:** a failed chunked init leaves a newer load's floor alone ([9312a335](https://github.com/niivue/mono/commit/9312a335))
- **niivue:** a failed chunked init restores the prior coarse floor ([0e5daa4d](https://github.com/niivue/mono/commit/0e5daa4d))
- **niivue:** a failed chunked init clears the coarse floor it installed ([0bc2a824](https://github.com/niivue/mono/commit/0bc2a824))
- **niivue:** release a chunked volume whose init fails ([678be3f8](https://github.com/niivue/mono/commit/678be3f8))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.128 (2026-11-09)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.127 (2026-11-09)

### Fixes

- **niivue:** mark MGZ label volumes with the label intent ([0fecc98c](https://github.com/niivue/mono/commit/0fecc98c))

### Thank You

- neurolabusc

## 1.0.0-rc.126 (2026-11-09)

### Performance

- **niivue:** whole-voxel and tiled copies for reoriented chunk extraction ([f9feb6af](https://github.com/niivue/mono/commit/f9feb6af))

### Thank You

- neurolabusc

## 1.0.0-rc.125 (2026-11-09)

### Fixes

- **niivue:** keep the first streamline when reading TCK ([881536a0](https://github.com/niivue/mono/commit/881536a0))

### Thank You

- neurolabusc

## 1.0.0-rc.124 (2026-11-09)

### Features

- **niivue:** 2D rotate and flip for slice views ([4879f84c](https://github.com/niivue/mono/commit/4879f84c))

### Thank You

- neurolabusc

## 1.0.0-rc.123 (2026-11-09)

### Performance

- **niivue:** build the cinematic renderer on first use ([7a5e2b6f](https://github.com/niivue/mono/commit/7a5e2b6f))

### Thank You

- neurolabusc

## 1.0.0-rc.122 (2026-11-09)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.121 (2026-11-09)

### Features

- ⚠️  **niivue:** OME-Zarr exports move to @niivue/nv-ext-tile/zarr ([62b29fdb](https://github.com/niivue/mono/commit/62b29fdb))
- **niivue,nv-ext-tile:** move OME-Zarr from core to @niivue/nv-ext-tile/zarr ([9b428e29](https://github.com/niivue/mono/commit/9b428e29))

### Breaking Changes

- **niivue:** OME-Zarr exports move to @niivue/nv-ext-tile/zarr  ([62b29fdb](https://github.com/niivue/mono/commit/62b29fdb))
  the OME-Zarr names (loadOmeZarrVolumes, fetchOmeZarr,
  fetchOmeZarrChunkedSource, openOmeZarr, omeZarrChunkedSource, ByteLruCache,
  withChunkTiming, the persistent byte cache, ...) are no longer exported from
  '@niivue/niivue'. Import them from '@niivue/nv-ext-tile/zarr' instead; names
  and behaviour are unchanged.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.120 (2026-11-09)

### Fixes

- **niivue:** declare @webgpu/types as a peer dependency ([496ebfda](https://github.com/niivue/mono/commit/496ebfda))
- **niivue:** ship @webgpu/types for the published declarations ([#570](https://github.com/niivue/mono/issues/570))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.119 (2026-11-08)

### Fixes

- **niivue:** a failed attach keeps the hold while another attach is pending or one succeeded ([3fa6964e](https://github.com/niivue/mono/commit/3fa6964e))
- **niivue:** a failed attach lets go of its page worker hold ([b415d9c3](https://github.com/niivue/mono/commit/b415d9c3))
- **niivue:** end page-wide workers when the last viewer is destroyed ([801973b5](https://github.com/niivue/mono/commit/801973b5))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.118 (2026-11-08)

### Fixes

- **niivue:** keep tract scalar metadata for prototype-named scalars ([8d55ef24](https://github.com/niivue/mono/commit/8d55ef24))
- **niivue:** accept visibleGroups null; keep TRK prototype-named scalars ([939a1669](https://github.com/niivue/mono/commit/939a1669))
- **niivue:** keep TRX names that collide with Object.prototype as own keys ([07c00f11](https://github.com/niivue/mono/commit/07c00f11))
- **niivue:** guard tract groups, label IDs, mesh colormaps and focus box ([#572](https://github.com/niivue/mono/issues/572), [#575](https://github.com/niivue/mono/issues/575), [#576](https://github.com/niivue/mono/issues/576))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.117 (2026-11-08)

### Fixes

- **examples:** slides keeps a failed pool's other tiles decoding ([a516870c](https://github.com/niivue/mono/commit/a516870c))
- **nv-ohif:** retry a tile once on a fresh pool after a worker failure ([79c27c0c](https://github.com/niivue/mono/commit/79c27c0c))
- **nv-ohif:** tell an abort rejection from a worker death by its reason ([#595](https://github.com/niivue/mono/issues/595))
- **nv-ohif:** keep the decoder pool when an aborted tile rejects with a plain Error ([#595](https://github.com/niivue/mono/issues/595))
- **nv-ohif:** replace the dcm2niix tile decoder pool when its workers die ([25925f7d](https://github.com/niivue/mono/commit/25925f7d))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.116 (2026-11-07)

### Fixes

- **niivue,uikit:** ruler majors every fifth drawn tick under decimation ([c6a0cb48](https://github.com/niivue/mono/commit/c6a0cb48))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.115 (2026-11-07)

### Fixes

- **examples:** reload with the running backend when attach falls back ([f4ab37ad](https://github.com/niivue/mono/commit/f4ab37ad))
- **examples:** choose the streaming budget from a WebGPU device, not an adapter ([6ad333f0](https://github.com/niivue/mono/commit/6ad333f0))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.114 (2026-11-07)

### Fixes

- **niivue:** abort a timed-out manifest error body, match JSON case-insensitively ([5e6d1c65](https://github.com/niivue/mono/commit/5e6d1c65))
- **niivue:** bound the slide manifest error-body read ([5b52e942](https://github.com/niivue/mono/commit/5b52e942))
- **niivue,iiif-volumetric-server:** refuse an unsupported WSI syntax with 415 and its reason ([7d195c9c](https://github.com/niivue/mono/commit/7d195c9c))
- **niivue:** coalesce slide rewindowing and tighten WSI codec checks ([434175a4](https://github.com/niivue/mono/commit/434175a4))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.113 (2026-11-07)

### Fixes

- **niivue:** getCanvasImage returns null when no frame was drawn ([4b61b9cf](https://github.com/niivue/mono/commit/4b61b9cf))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.112 (2026-11-07)

### Fixes

- **niivue:** bound ITK-Wasm CBOR reads before allocating ([9e313c31](https://github.com/niivue/mono/commit/9e313c31))

### Thank You

- neurolabusc

## 1.0.0-rc.111 (2026-11-07)

### Fixes

- **niivue:** loadMeshes emits meshLoaded only for meshes the model adds ([9c77b1c0](https://github.com/niivue/mono/commit/9c77b1c0))

### Thank You

- neurolabusc

## 1.0.0-rc.110 (2026-11-07)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.109 (2026-11-06)

### Features

- **niivue:** getCanvasImage reads the drawn canvas synchronously ([0f6a5679](https://github.com/niivue/mono/commit/0f6a5679))

### Thank You

- neurolabusc

## 1.0.0-rc.108 (2026-11-06)

### Features

- **niivue:** apply slide ICC profiles through a registered colour transform ([4be73dc9](https://github.com/niivue/mono/commit/4be73dc9))
- **examples:** DICOM-WSI showcase slides in the slides demo ([586c7fe1](https://github.com/niivue/mono/commit/586c7fe1))

### Fixes

- **niivue:** ICC review fixes: null table, size check, LRU caches, no mid-pass destroy ([de7f3a74](https://github.com/niivue/mono/commit/de7f3a74))
- **niivue:** leave grey slides unmanaged; cap colour-table caches; slides demo bakes profiles ([426fc073](https://github.com/niivue/mono/commit/426fc073))
- **nv-ext-wsi,demo-ext-wsi:** rank focal planes; linear nesting test ([6c30eca1](https://github.com/niivue/mono/commit/6c30eca1))

### Thank You

- neurolabusc

## 1.0.0-rc.107 (2026-11-06)

### Features

- **niivue:** per-tile slide files and listed sparse levels ([4dca555f](https://github.com/niivue/mono/commit/4dca555f))
- **niivue:** sparse slide levels with holes ([1558f013](https://github.com/niivue/mono/commit/1558f013))

### Fixes

- **niivue:** place listed sparse tiles by position, without changing the caller's manifest ([3951daf9](https://github.com/niivue/mono/commit/3951daf9))

### Thank You

- neurolabusc

## 1.0.0-rc.106 (2026-11-06)

### Fixes

- **niivue:** keep file label tables on mesh layer reload and re-send ([abdb67f6](https://github.com/niivue/mono/commit/abdb67f6))
- **niivue:** mesh layers look up label colormaps by ID ([5bb425c3](https://github.com/niivue/mono/commit/5bb425c3))

### Thank You

- Brent McPherson @bcmcpher
- Claude Opus 5.5

## 1.0.0-rc.105 (2026-11-06)

### Fixes

- **niivue:** price the planner's lower bound at the plan's bytes per voxel ([993a8ec9](https://github.com/niivue/mono/commit/993a8ec9))
- **niivue:** re-stream lit bricks when a plan swap turns unlit ([2692e129](https://github.com/niivue/mono/commit/2692e129))
- **niivue:** price unlit chunked plans and the decoded tier at 4 bytes per voxel ([#167](https://github.com/niivue/mono/issues/167), [#203](https://github.com/niivue/mono/issues/203))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.104 (2026-11-06)

### Fixes

- **niivue:** keep a combined mirror on the base grid when its own plan is swapped ([c328093b](https://github.com/niivue/mono/commit/c328093b))
- **niivue:** follow a superseding swap instead of evicting the chunked entry ([6fa2e3ac](https://github.com/niivue/mono/commit/6fa2e3ac))
- **niivue:** run chunk plan swaps on one entry one at a time ([847b5ee1](https://github.com/niivue/mono/commit/847b5ee1))
- leave combined mirrors on the newest plan when base swaps overlap ([dad5733b](https://github.com/niivue/mono/commit/dad5733b))
- catch a combined mirror up to a base plan swapped during its rebuild ([be4a47dc](https://github.com/niivue/mono/commit/be4a47dc))
- **niivue:** keep the central chunk over edge fits, move mirrors with base swaps ([f0da60d5](https://github.com/niivue/mono/commit/f0da60d5))
- **niivue:** keep a tile's central chunk and stream mirrors on the base plan ([8547ef90](https://github.com/niivue/mono/commit/8547ef90))
- **niivue:** keep a tile's first chunk, split mirror budgets evenly ([a6d5c304](https://github.com/niivue/mono/commit/a6d5c304))
- **niivue:** cap the frame's union of tile requests, not each tile ([6b355728](https://github.com/niivue/mono/commit/6b355728))
- **niivue:** cap chunked working sets against combined-overlay mirror budgets ([#188](https://github.com/niivue/mono/issues/188))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.103 (2026-11-06)

### Performance

- **niivue:** project world-space box outlines on the GPU per render tile ([#347](https://github.com/niivue/mono/issues/347))

### Thank You

- neurolabusc

## 1.0.0-rc.102 (2026-11-06)

### Features

- **niivue:** visibleGroups shows a subset of tract groups, keeping colorBy ([#340](https://github.com/niivue/mono/issues/340))

### Thank You

- neurolabusc

## 1.0.0-rc.101 (2026-11-06)

### Features

- **examples:** monochrome JPEG-LS test slides in the slides demo ([15df284d](https://github.com/niivue/mono/commit/15df284d))
- **niivue,nv-ohif:** keep the slide ICC profile in DICOM-WSI manifests ([c60bc6d3](https://github.com/niivue/mono/commit/c60bc6d3))
- **examples:** JPEG-LS and a monochrome window in the slides demo ([9c4ac1cf](https://github.com/niivue/mono/commit/9c4ac1cf))
- **nv-ohif,niivue:** JPEG-LS and monochrome DICOM-WSI levels ([93ce9bb0](https://github.com/niivue/mono/commit/93ce9bb0))
- **niivue:** window monochrome slide tiles from kept samples ([5c496bc2](https://github.com/niivue/mono/commit/5c496bc2))

### Fixes

- **niivue,nv-ohif:** audit fixes for monochrome slide windowing ([992b53e6](https://github.com/niivue/mono/commit/992b53e6))
- **niivue:** window and invert monochrome tiles from bitmap-only decoders ([9ebf5f80](https://github.com/niivue/mono/commit/9ebf5f80))
- **niivue:** crop padded monochrome sample frames to their tile ([d02e4b5c](https://github.com/niivue/mono/commit/d02e4b5c))

### Thank You

- neurolabusc

## 1.0.0-rc.100 (2026-11-06)

### Features

- **examples:** WebGPU, anti-aliasing and interpolation controls in the slide demos ([a2562242](https://github.com/niivue/mono/commit/a2562242))
- **examples:** toggle the slide demo HUD panels ([989d999d](https://github.com/niivue/mono/commit/989d999d))

### Fixes

- **examples:** audit fixes for the slide demo controls ([47ba79ef](https://github.com/niivue/mono/commit/47ba79ef))

### Thank You

- neurolabusc

## 1.0.0-rc.99 (2026-11-06)

### Features

- **niivue:** report when a slide level exceeds the tile-cache budget ([5c56ea7f](https://github.com/niivue/mono/commit/5c56ea7f))
- **niivue,nv-ohif:** play JPEG 2000 DICOM-WSI through dcm2niix ([f64aca57](https://github.com/niivue/mono/commit/f64aca57))

### Fixes

- **niivue,nv-ohif:** show DICOM-WSI with row 0 at the top ([48d6cf2e](https://github.com/niivue/mono/commit/48d6cf2e))
- **niivue:** back off before re-requesting a failed slide tile ([121b8393](https://github.com/niivue/mono/commit/121b8393))
- **niivue:** crop padded slide frames to their tile ([9ef1d363](https://github.com/niivue/mono/commit/9ef1d363))
- **niivue:** budget slide levels by full decoded tiles ([35e30ca0](https://github.com/niivue/mono/commit/35e30ca0))
- **niivue:** show a coarser slide level when the chosen one overflows the tile cache ([9fa4143e](https://github.com/niivue/mono/commit/9fa4143e))
- **niivue,nv-ohif:** audit fixes for JPEG 2000 WSI playback ([5480bf7c](https://github.com/niivue/mono/commit/5480bf7c))

### Thank You

- neurolabusc

## 1.0.0-rc.98 (2026-11-06)

### Fixes

- ⚠️  **niivue:** drop rotation and viewport from NVInstance ([#345](https://github.com/niivue/mono/issues/345))

### Breaking Changes

- **niivue:** drop rotation and viewport from NVInstance  ([#345](https://github.com/niivue/mono/issues/345))
  NVInstance no longer has rotation or viewport. Both were
  ignored; remove them from setInstances / opts.instances calls.
  Closes #345
  Claude-Session: https://claude.ai/code/session_01F6ttnRe1rzpJhKCkc8MraG

### Thank You

- neurolabusc

## 1.0.0-rc.97 (2026-11-06)

### Fixes

- **niivue:** refuse CBOR documents whose headers declare more items than the file holds ([#386](https://github.com/niivue/mono/issues/386))

### Thank You

- neurolabusc

## 1.0.0-rc.96 (2026-11-06)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.95 (2026-11-06)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.94 (2026-11-06)

### Fixes

- report micrometer voxels in mm for extensions and clickToSegment; warn on mixed units in loadVolumes ([20c8db12](https://github.com/niivue/mono/commit/20c8db12))
- report micrometer voxel volumes in mm3 and thin ruler ticks in 1/2/5 steps ([532fb356](https://github.com/niivue/mono/commit/532fb356))
- **niivue:** read the world unit from xyzt_units for ruler and labels ([#202](https://github.com/niivue/mono/issues/202))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.93 (2026-11-05)

### Fixes

- **niivue:** unregister a controller whose single-backend attach failed ([c748c527](https://github.com/niivue/mono/commit/c748c527))
- **niivue:** keep a failed thumbnail reload from aborting a single-backend rebuild ([1dcfe5ce](https://github.com/niivue/mono/commit/1dcfe5ce))
- single-backend views restore the drawing and emit viewDestroyed/viewAttached like viewBoth ([8471289a](https://github.com/niivue/mono/commit/8471289a))
- **niivue:** keep the canvas viewport and registry across view recreation ([b596fd2b](https://github.com/niivue/mono/commit/b596fd2b))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.92 (2026-11-05)

### Fixes

- **niivue:** still give a viewless sibling the new backend ([6cf8d971](https://github.com/niivue/mono/commit/6cf8d971))
- **niivue:** limit the antialias refusal to WebGL2, skip destroyed siblings ([d25fada2](https://github.com/niivue/mono/commit/d25fada2))
- **niivue:** publish the recreated single-backend view ([39c19a1e](https://github.com/niivue/mono/commit/39c19a1e))
- **niivue:** recreate the canvas when antialiasing changes ([ca8f605e](https://github.com/niivue/mono/commit/ca8f605e))
- **niivue:** never let a bad thumbnail abort attach or a view rebuild ([1d6bbbd1](https://github.com/niivue/mono/commit/1d6bbbd1))
- **niivue:** keep a failed thumbnail reload from aborting a view rebuild ([faf0f611](https://github.com/niivue/mono/commit/faf0f611))
- **niivue:** finish a shared-canvas backend switch for every controller ([0c9fbb2d](https://github.com/niivue/mono/commit/0c9fbb2d))
- **niivue:** keep rebuilding siblings after one fails on a backend switch ([4a066f0b](https://github.com/niivue/mono/commit/4a066f0b))
- restore siblings when a shared-canvas backend switch fails ([ee90a2b9](https://github.com/niivue/mono/commit/ee90a2b9))
- take sibling handlers off the old shared canvas on a backend switch ([4d8a5f54](https://github.com/niivue/mono/commit/4d8a5f54))
- keep same-backend recreates cloning, and clone a detached canvas WebGPU locked before failing ([fb4410ce](https://github.com/niivue/mono/commit/fb4410ce))
- **niivue:** keep a detached canvas on same-backend recreation, clone it on a backend switch ([5af39862](https://github.com/niivue/mono/commit/5af39862))
- **niivue:** keep shared-canvas siblings in step on backend and ratio restarts ([8cccb858](https://github.com/niivue/mono/commit/8cccb858))
- **niivue:** decide canvas sharing from the registry, not bounds ([067d9838](https://github.com/niivue/mono/commit/067d9838))
- **niivue:** keep a detached canvas on the universal fallback ([c8270aee](https://github.com/niivue/mono/commit/c8270aee))
- **niivue:** keep the canvas viewport and registry across view recreation ([ff250a97](https://github.com/niivue/mono/commit/ff250a97))
- **niivue:** keep the webgl2 and webgpu subpath builds backend-isolated ([#175](https://github.com/niivue/mono/issues/175))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.91 (2026-11-05)

### Fixes

- **niivue:** throw on a PLY header with no vertices or faces ([010005b6](https://github.com/niivue/mono/commit/010005b6))

### Thank You

- neurolabusc

## 1.0.0-rc.90 (2026-11-05)

### Features

- **niivue:** export isAnnotationErased and generateShape ([b331f27b](https://github.com/niivue/mono/commit/b331f27b))

### Fixes

- leave a shape untouched when the eraser misses it ([7f2b0a50](https://github.com/niivue/mono/commit/7f2b0a50))
- **niivue:** judge only rebuildable shapes in isAnnotationErased ([f3c9f363](https://github.com/niivue/mono/commit/f3c9f363))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.89 (2026-11-05)

### Features

- **nv-ext-tiff:** stream tiled/pyramidal TIFF and SVS slides via geotiff ([#179](https://github.com/niivue/mono/issues/179))

### Fixes

- **niivue:** centre a slide when the view is larger than it ([d323d37b](https://github.com/niivue/mono/commit/d323d37b))

### Thank You

- neurolabusc

## 1.0.0-rc.88 (2026-11-05)

### Fixes

- make destroy() idempotent ([dc41eef8](https://github.com/niivue/mono/commit/dc41eef8))

### Thank You

- neurolabusc

## 1.0.0-rc.87 (2026-11-04)

### Features

- **niivue:** corner orientation text option ([3370054c](https://github.com/niivue/mono/commit/3370054c))

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.86 (2026-11-04)

### Fixes

- **niivue:** apply a document volume's id and links only to a volume it added ([71f07944](https://github.com/niivue/mono/commit/71f07944))
- **niivue:** give volumes loaded from the same URL distinct ids ([4928ef52](https://github.com/niivue/mono/commit/4928ef52))

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.85 (2026-11-04)

### Features

- **niivue:** add isSagittalNoseLeft, independent of isRadiological ([93debd5d](https://github.com/niivue/mono/commit/93debd5d))

### Fixes

- **niivue:** pin classic NVD sagittal nose to classic's default ([b07d1dad](https://github.com/niivue/mono/commit/b07d1dad))

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.84 (2026-11-04)

### Features

- **niivue:** ship a self-contained ESM build for bundler-free use ([e75292bf](https://github.com/niivue/mono/commit/e75292bf))
- **niivue:** find the .BRIK for a .HEAD URL automatically ([3717a339](https://github.com/niivue/mono/commit/3717a339))

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.83 (2026-11-04)

### Fixes

- step over JPEG restart markers when reading the size ([897610ea](https://github.com/niivue/mono/commit/897610ea))
- give a window set during streaming to the coarse floor and handle too ([931b9fb7](https://github.com/niivue/mono/commit/931b9fb7))
- size a GIF by its first frame, refuse a JPEG with a DNL height ([2d7aa5f6](https://github.com/niivue/mono/commit/2d7aa5f6))
- **niivue:** skip 0xff fill bytes in the JPEG size scan ([#534](https://github.com/niivue/mono/issues/534))
- **niivue:** refuse an oversized image volume before decoding it ([#472](https://github.com/niivue/mono/issues/472), [#511](https://github.com/niivue/mono/issues/511))
- **niivue:** keep a window set while a chunked volume's sample streams in ([#489](https://github.com/niivue/mono/issues/489))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.82 (2026-11-03)

### Fixes

- **niivue:** FIB/SRC z spacing and MHA without TransformMatrix ([#536](https://github.com/niivue/mono/issues/536))

### Thank You

- neurolabusc

## 1.0.0-rc.81 (2026-11-03)

### Fixes

- **niivue:** map the drawing mask from its own grid ([8789a29d](https://github.com/niivue/mono/commit/8789a29d))
- **niivue:** getDescriptives masks and drawing on another voxel grid ([#337](https://github.com/niivue/mono/issues/337))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.80 (2026-11-03)

### Fixes

- **niivue:** multi-click contours on oblique volumes stay on their slice ([#469](https://github.com/niivue/mono/issues/469))

### Thank You

- neurolabusc

## 1.0.0-rc.79 (2026-11-03)

### Features

- ⚠️  **niivue:** rename alpha blend OVER to UNION ([#358](https://github.com/niivue/mono/issues/358))

### Fixes

- validate layoutInset in setter, options and documents ([#494](https://github.com/niivue/mono/issues/494))
- emit change from loadMatcap and report matcap by name in nv-mcp ([#460](https://github.com/niivue/mono/issues/460), [#462](https://github.com/niivue/mono/issues/462))

### Performance

- **niivue:** skip multi-LOD candidates that cannot fit the budget ([#201](https://github.com/niivue/mono/issues/201))

### Breaking Changes

- **niivue:** rename alpha blend OVER to UNION  ([#358](https://github.com/niivue/mono/issues/358))
  OVERLAY_ALPHA_BLEND.OVER is now OVERLAY_ALPHA_BLEND.UNION,
  and the nv-mcp volumeOverlayAlphaBlend choice 'over' is now 'union'.
  Numeric value 2 still works.
  Claude-Session: https://claude.ai/code/session_01F6ttnQfdKTLt8jfvVRr7i4

### Thank You

- Claude
- neurolabusc

## 1.0.0-rc.78 (2026-11-03)

### Fixes

- **niivue:** whenUpdatesSettle follows a takeover to the rebuild that replaced its pass ([218bafef](https://github.com/niivue/mono/commit/218bafef))
- **niivue:** stop a waiting rebuild at destroy; settle the lock holder with its own pass ([9b370f96](https://github.com/niivue/mono/commit/9b370f96))
- **niivue:** settle each coalesced caller with its own pass ([#466](https://github.com/niivue/mono/issues/466))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.77 (2026-11-03)

### Fixes

- settle post-destroy update callers and document unreported rebuild failures ([1225f424](https://github.com/niivue/mono/commit/1225f424))
- preserve update waiter ownership and report settings timeouts ([8ea97e22](https://github.com/niivue/mono/commit/8ea97e22))
- **niivue:** settle queued GPU-update callers on view takeover and destroy ([#466](https://github.com/niivue/mono/issues/466))
- **nv-mcp:** answer set_options once the GPU rebuild it started settles ([#447](https://github.com/niivue/mono/issues/447))
- **niivue:** settle a coalesced GPU update with the follow-up that carries it ([#447](https://github.com/niivue/mono/issues/447), [#273](https://github.com/niivue/mono/issues/273))

### Thank You

- Chris Drake
- Claude
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.76 (2026-11-03)

### Features

- **niivue:** zarrVersion option skips the OME-Zarr format probe ([e0bb3066](https://github.com/niivue/mono/commit/e0bb3066))
- **niivue:** slide renderers take isNearestInterpolation ([d2cea204](https://github.com/niivue/mono/commit/d2cea204))
- **niivue:** keepUntilCovered swap policy for streamed volumes ([03a309f3](https://github.com/niivue/mono/commit/03a309f3))
- **niivue:** slide rulers and contrast box, planeOutlines for a field of view ([180396f3](https://github.com/niivue/mono/commit/180396f3))
- **niivue:** NVSlideController, primary and secondary gestures for NVSlide ([d5c27040](https://github.com/niivue/mono/commit/d5c27040))
- **dandi-demo:** link the panes' crosshair depth and colour ([e29833b7](https://github.com/niivue/mono/commit/e29833b7))

### Fixes

- union retiree groups as a disjoint set; audit tidy-ups ([9ee5fead](https://github.com/niivue/mono/commit/9ee5fead))
- draw the full segment when a slice crosses outline corners ([948d595a](https://github.com/niivue/mono/commit/948d595a))
- address review findings on slide gestures and streaming ([af729fe9](https://github.com/niivue/mono/commit/af729fe9))
- **niivue:** dev server app files: 404 for folders and paths outside the app ([e1f12462](https://github.com/niivue/mono/commit/e1f12462))
- **niivue:** dev server runs NiiVue from source and generates fixtures ([1394c3da](https://github.com/niivue/mono/commit/1394c3da))
- **niivue:** dev server sends demo app data files as bytes, 404s missing ones ([da0febf6](https://github.com/niivue/mono/commit/da0febf6))
- final audit nits for plane outlines; demo README names the default ([9dfaf579](https://github.com/niivue/mono/commit/9dfaf579))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.75 (2026-11-02)

### Fixes

- **niivue:** refit the scene after tract/connectome retessellation ([95b54ed5](https://github.com/niivue/mono/commit/95b54ed5))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.74 (2026-11-02)

### Fixes

- **niivue:** a resize never collapses a shape to no area ([#504](https://github.com/niivue/mono/issues/504))
- **niivue:** a resize keeps an erased shape's erasure ([#504](https://github.com/niivue/mono/issues/504))
- **niivue:** an abandoned resize restores the polygons as drawn ([#504](https://github.com/niivue/mono/issues/504))
- **niivue:** revert an abandoned control-point resize ([10df76a9](https://github.com/niivue/mono/commit/10df76a9))
- **ipyniivue:** skip @internal members in codegen ([#476](https://github.com/niivue/mono/issues/476))
- **niivue:** a scene change also ends a control-point resize drag ([e988b98a](https://github.com/niivue/mono/commit/e988b98a))
- **niivue:** a scene change ends the annotation drag it abandons ([30764a8b](https://github.com/niivue/mono/commit/30764a8b))
- **niivue:** volume moves and held strokes drop the half-drawn annotation ([a9f423ce](https://github.com/niivue/mono/commit/a9f423ce))
- **niivue:** Escape also ends the drag it interrupts ([40feb84f](https://github.com/niivue/mono/commit/40feb84f))
- **niivue:** drop a half-drawn annotation when the scene is replaced ([#470](https://github.com/niivue/mono/issues/470))
- **niivue:** annotation screen shapes for every tile that shows them ([#116](https://github.com/niivue/mono/issues/116))
- **niivue:** Escape mid-drag cancels the annotation drag too ([#471](https://github.com/niivue/mono/issues/471))
- **niivue:** an erase keeps annotations its brush did not reach ([#486](https://github.com/niivue/mono/issues/486))

### Thank You

- neurolabusc

## 1.0.0-rc.73 (2026-11-02)

### Fixes

- **niivue:** refuse oversized thumbnail and matcap images before decoding ([#385](https://github.com/niivue/mono/issues/385))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.72 (2026-11-02)

### Fixes

- **niivue:** volumeMatcap setter reloads the rendered matcap texture ([#458](https://github.com/niivue/mono/issues/458))
- **niivue:** resolve matcap names in the volumeMatcap setter and loadMatcap ([#442](https://github.com/niivue/mono/issues/442), [#443](https://github.com/niivue/mono/issues/443))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.71 (2026-11-02)

### Fixes

- **niivue:** fontScale and fontMinSize resize the text at once ([#377](https://github.com/niivue/mono/issues/377))

### Thank You

- neurolabusc

## 1.0.0-rc.70 (2026-11-02)

### Features

- **niivue:** layoutInset; demo toolbars, uikit pages and local site fixes ([#488](https://github.com/niivue/mono/issues/488))

### Thank You

- neurolabusc

## 1.0.0-rc.69 (2026-11-02)

### Features

- **niivue:** cinematic demo extracted-T1 preset, clip colour menu ([e983405e](https://github.com/niivue/mono/commit/e983405e))
- **niivue:** cinematic cut face takes a negative clipPlaneColor tint ([#482](https://github.com/niivue/mono/issues/482))

### Thank You

- neurolabusc

## 1.0.0-rc.68 (2026-11-02)

### Fixes

- **niivue:** mesh slab follows the displayed voxel plane ([#451](https://github.com/niivue/mono/issues/451))

### Thank You

- neurolabusc

## 1.0.0-rc.67 (2026-11-02)

### Fixes

- **nv-mcp:** check set_volume's window before changing anything ([e14a4749](https://github.com/niivue/mono/commit/e14a4749))
- audit fixes for the colormap window paths ([#481](https://github.com/niivue/mono/pull/481))
- **niivue:** CT colormap window for streamed volumes, one bound and re-sent maps ([#395](https://github.com/niivue/mono/issues/395))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.66 (2026-11-02)

### Fixes

- **niivue:** draw a hidden legend swatch as one bordered panel ([#478](https://github.com/niivue/mono/issues/478))

### Thank You

- neurolabusc

## 1.0.0-rc.65 (2026-11-02)

### Fixes

- **niivue:** annotation screen shapes and stats cover every polygon ([#115](https://github.com/niivue/mono/issues/115))

### Thank You

- neurolabusc

## 1.0.0-rc.64 (2026-11-01)

### Features

- **niivue:** multi-column scrolling legend for large atlases ([36c75924](https://github.com/niivue/mono/commit/36c75924))
- **niivue:** cinematic isStochasticLighting, one shadow/AO sample per ray ([8ed98530](https://github.com/niivue/mono/commit/8ed98530))
- **niivue:** cinematic demo sample with streamlines; document mesh and legend limits ([7ebbbef7](https://github.com/niivue/mono/commit/7ebbbef7))
- **niivue:** cinematicFrameMs GPU timing; cinematic audit fixes ([f99f2a42](https://github.com/niivue/mono/commit/f99f2a42))
- **niivue:** standard overlays in cinematic mode ([8ad132f5](https://github.com/niivue/mono/commit/8ad132f5))
- **niivue:** WebGL2 cinematic renderer in the render tile loop ([f2b9131e](https://github.com/niivue/mono/commit/f2b9131e))
- **niivue:** MNI152 sample in the cinematic demo (default preset) ([091fc389](https://github.com/niivue/mono/commit/091fc389))
- **niivue:** cinematic demo 'default' preset for scans that are not CT ([3be54ac3](https://github.com/niivue/mono/commit/3be54ac3))
- **niivue:** cinematic demo on the public API ([6496f7ff](https://github.com/niivue/mono/commit/6496f7ff))
- **niivue:** WebGL2 draws CINEMATIC as COMPOSITE until its port lands ([f9baa411](https://github.com/niivue/mono/commit/f9baa411))
- **niivue:** WebGPU cinematic renderer in the render tile loop ([62b25e37](https://github.com/niivue/mono/commit/62b25e37))
- **niivue:** shared cinematic CPU module ([1c7ebf6f](https://github.com/niivue/mono/commit/1c7ebf6f))
- **niivue:** VOLUME_RENDER_MODE.CINEMATIC and volumeCinematic settings ([87e4902b](https://github.com/niivue/mono/commit/87e4902b))
- **niivue:** CT label-modulated preset, default for labelled CTs ([a9ae6205](https://github.com/niivue/mono/commit/a9ae6205))
- **niivue:** index links for Cinematic CT and Cinematic Labeled MR ([95687a41](https://github.com/niivue/mono/commit/95687a41))
- **niivue:** legend hides labels in cinematic mode; label-modulated T1 by default ([855c08be](https://github.com/niivue/mono/commit/855c08be))
- **niivue:** T1 label-modulated preset and CT_AbdoPelvis sample ([16f86c3e](https://github.com/niivue/mono/commit/16f86c3e))
- **niivue:** MRI (SIAM T1) label rendering with label-median calibration ([c40dcae5](https://github.com/niivue/mono/commit/c40dcae5))
- **niivue:** per-label visibility toggled from the legend colour box ([307bfa3f](https://github.com/niivue/mono/commit/307bfa3f))
- **niivue:** darker label albedo, surfaceness floor and stronger AO for labels ([db959e50](https://github.com/niivue/mono/commit/db959e50))
- **niivue:** label-driven materials in the cinematic demo ([560e4df2](https://github.com/niivue/mono/commit/560e4df2))
- **niivue:** background color picker in the cinematic demo ([6ec16b14](https://github.com/niivue/mono/commit/6ec16b14))
- **niivue:** AA checkbox in the cinematic demo (on by default) ([ac6058a8](https://github.com/niivue/mono/commit/ac6058a8))
- **niivue:** cinematic demo status shows mode (backend) at lower right ([845d4c75](https://github.com/niivue/mono/commit/845d4c75))
- **niivue:** cinematic demo keeps NiiVue's orientation cube; backend checkbox ([f8780813](https://github.com/niivue/mono/commit/f8780813))
- **niivue:** cinematic CT rendering prototype (WebGPU example) ([7fedb896](https://github.com/niivue/mono/commit/7fedb896))

### Fixes

- **niivue:** legend scrollbar sits inside its backing ([00ccd4d4](https://github.com/niivue/mono/commit/00ccd4d4))
- **niivue:** legend layout uses the font it draws with ([144c2b53](https://github.com/niivue/mono/commit/144c2b53))
- **niivue:** legend scroll resets when its source changes ([2cfab3a9](https://github.com/niivue/mono/commit/2cfab3a9))
- **niivue:** WebGL2 cinematic detaches its prep framebuffer ([c1dfe1d0](https://github.com/niivue/mono/commit/c1dfe1d0))
- **niivue:** warn that cinematic render tiles omit the drawing layer ([7838814d](https://github.com/niivue/mono/commit/7838814d))
- **niivue:** cinematic draws labels over a hidden background ([98770e20](https://github.com/niivue/mono/commit/98770e20))
- **niivue:** cinematic keeps out-of-range and NaN intensities correct ([f2a4f86c](https://github.com/niivue/mono/commit/f2a4f86c))
- **niivue:** RGB and RGBA backgrounds draw COMPOSITE in cinematic ([6afe5a80](https://github.com/niivue/mono/commit/6afe5a80))
- **niivue:** cinematic geometry follows the volume affine ([08737b2e](https://github.com/niivue/mono/commit/08737b2e))
- **niivue:** cinematic rand() stays below 1 ([9e7861d0](https://github.com/niivue/mono/commit/9e7861d0))
- **niivue:** cinematic cut faces unlit, like the classic renderer ([a409060e](https://github.com/niivue/mono/commit/a409060e))
- **niivue:** cinematic demo adopts a volume dropped on the canvas ([eb63dfc8](https://github.com/niivue/mono/commit/eb63dfc8))
- **niivue:** cinematic view fits NiiVue's render tile; classic fallback without WebGPU ([cc2bc9fb](https://github.com/niivue/mono/commit/cc2bc9fb))
- **niivue:** legend toggle decides from the live hiddenLabels list ([aea72474](https://github.com/niivue/mono/commit/aea72474))
- **niivue:** cinematic cutaway with no planes; cut-face lighting only past the face ([c7d8b9d8](https://github.com/niivue/mono/commit/c7d8b9d8))
- **niivue:** cinematic demo drops CT_Pancreas; AbdoPelvis URLs past a cached 404 ([45359cf9](https://github.com/niivue/mono/commit/45359cf9))
- **niivue:** draw a hidden legend label as an outline that survives transparent canvases ([a56cf886](https://github.com/niivue/mono/commit/a56cf886))
- **niivue:** version the WholeBody label URL past a CDN-cached 404 ([f515a569](https://github.com/niivue/mono/commit/f515a569))
- **niivue:** cinematic demo reports load failures in the status bar ([483bc8ae](https://github.com/niivue/mono/commit/483bc8ae))
- **niivue:** cinematic demo depth-tests the crosshair; backend-aware status text ([7e25b34f](https://github.com/niivue/mono/commit/7e25b34f))

### Thank You

- Claude Opus 5.5
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.63 (2026-11-01)

### Features

- **medgfx:** remove meshes and replace or add on drop ([#109](https://github.com/niivue/mono/issues/109))

### Thank You

- neurolabusc

## 1.0.0-rc.62 (2026-10-31)

### Fixes

- **niivue:** graph double-click keeps its action mid-contour; audit cleanups ([#114](https://github.com/niivue/mono/issues/114), [#111](https://github.com/niivue/mono/issues/111))
- **niivue:** oblique-safe bidirectional slice test, ignore off-slice dblclick mid-contour, loadDocument clears annotation undo ([#111](https://github.com/niivue/mono/issues/111), [#114](https://github.com/niivue/mono/issues/114), [#113](https://github.com/niivue/mono/issues/113))
- **niivue:** keep half-drawn annotations on their own slice and scene ([#111](https://github.com/niivue/mono/issues/111), [#112](https://github.com/niivue/mono/issues/112), [#113](https://github.com/niivue/mono/issues/113), [#114](https://github.com/niivue/mono/issues/114))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.61 (2026-10-30)

### Fixes

- **niivue:** validate document byte arrays before copying ([e95be24b](https://github.com/niivue/mono/commit/e95be24b))
- **niivue:** require a typed array before trusting an embedded image size ([a846faad](https://github.com/niivue/mono/commit/a846faad))
- **niivue:** bound embedded volume headers, slide drawing pixels, and Set/Map contents ([#463](https://github.com/niivue/mono/issues/463))
- **niivue:** walk documents without pushing plain values, and update the medgfx debt note ([#463](https://github.com/niivue/mono/issues/463), [#385](https://github.com/niivue/mono/issues/385), [#386](https://github.com/niivue/mono/issues/386))
- **niivue:** bound document size and drawing allocations in loadDocument ([#383](https://github.com/niivue/mono/issues/383), [#384](https://github.com/niivue/mono/issues/384))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.60 (2026-10-30)

### Features

- **niivue:** expose nv.version and report it in nv-mcp capabilities ([#257](https://github.com/niivue/mono/issues/257))

### Fixes

- **niivue:** keep declaration output rooted at src ([483090b8](https://github.com/niivue/mono/commit/483090b8))
- **niivue:** 'v' hotkey logs package version instead of hardcoded string ([d76ab7fd](https://github.com/niivue/mono/commit/d76ab7fd))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.59 (2026-10-30)

### Fixes

- **niivue:** apply a forced device pixel ratio to every controller on a canvas ([ad3866a0](https://github.com/niivue/mono/commit/ad3866a0))
- **niivue:** every resize path rebuilds instance tiles and redraws ([#465](https://github.com/niivue/mono/issues/465))
- **niivue:** one device pixel ratio rule, and rebuild instance tiles on change ([#200](https://github.com/niivue/mono/issues/200), [#461](https://github.com/niivue/mono/issues/461))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.58 (2026-10-30)

### Fixes

- **niivue:** loadDocument clears volumes and meshes deferred behind a thumbnail ([#388](https://github.com/niivue/mono/issues/388))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.57 (2026-10-30)

### Fixes

- **niivue:** type-check reader registries and fix MGH mesh layers ([#427](https://github.com/niivue/mono/issues/427))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.56 (2026-10-30)

### Fixes

- **niivue:** rebuild overlays when volumeIsBackgroundMasking changes ([#367](https://github.com/niivue/mono/issues/367))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.55 (2026-10-29)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.54 (2026-10-29)

### Features

- **niivue:** draw IMSC channels with baked fluorescence colormaps ([#431](https://github.com/niivue/mono/issues/431))
- **niivue:** lay out the IMSC example like Allen's 3D Cell Viewer ([45c0322f](https://github.com/niivue/mono/commit/45c0322f))
- **niivue:** 3D render mode controls in the IMSC example ([0b4614f7](https://github.com/niivue/mono/commit/0b4614f7))
- **niivue:** clip, clip-overlays and 3D zoom controls in the IMSC example ([e7b9b0a0](https://github.com/niivue/mono/commit/e7b9b0a0))
- add an Allen Integrated Mitotic Stem Cell gallery example ([d7ff8119](https://github.com/niivue/mono/commit/d7ff8119))

### Fixes

- serialize IMSC backend switches with volume updates ([bbbf0bff](https://github.com/niivue/mono/commit/bbbf0bff))
- **niivue:** serialize IMSC channel updates and clear an empty selection ([b6bb44bc](https://github.com/niivue/mono/commit/b6bb44bc))
- **niivue:** keep stale IMSC loads from replacing newer ones ([859ef8b5](https://github.com/niivue/mono/commit/859ef8b5))
- **examples:** use Allen's IMSC windows in the IMSC gallery ([ed21fdf8](https://github.com/niivue/mono/commit/ed21fdf8))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.53 (2026-10-29)

### Features

- **niivue:** crosscut2 mesh shader and meshCrosscutWidth ([#92](https://github.com/niivue/mono/issues/92), [#91](https://github.com/niivue/mono/issues/91))
- **niivue:** add oblique crosscut demo for issue #92 ([#92](https://github.com/niivue/mono/issues/92))

### Fixes

- **niivue:** refresh crosscut2 cluster bounds on a data version bump ([ca38b252](https://github.com/niivue/mono/commit/ca38b252))
- **niivue:** clamp crosscut width on every entry point; guard crosscut2 list buffer size ([70baf55c](https://github.com/niivue/mono/commit/70baf55c))

### Performance

- **niivue:** hash positions on a crosscut2 bounds refresh ([dc2f4a76](https://github.com/niivue/mono/commit/dc2f4a76))
- **niivue:** reuse the crosscut2 word texture when its size is unchanged ([ddb01515](https://github.com/niivue/mono/commit/ddb01515))
- **niivue:** refresh crosscut2 bounds on a data bump only when positions changed ([e6b96db5](https://github.com/niivue/mono/commit/e6b96db5))
- **niivue:** cull crosscut2 triangles by spatial cluster ([15f2a29d](https://github.com/niivue/mono/commit/15f2a29d))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.52 (2026-10-29)

### Features

- **niivue:** export COLORMAP_TYPE from all entry points ([#375](https://github.com/niivue/mono/issues/375))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.51 (2026-10-29)

### Fixes

- **niivue:** honour isInteractionEnabled in the single-backend builds ([#317](https://github.com/niivue/mono/issues/317))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.50 (2026-10-29)

### Fixes

- **niivue:** clamp the other range-checked settings from a document ([#387](https://github.com/niivue/mono/issues/387))
- **niivue:** clamp volume sampleRate and renderMode from a document ([#387](https://github.com/niivue/mono/issues/387))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.49 (2026-10-29)

### Features

- ⚠️  **niivue:** make per-item isLegendVisible work; one legend flag name ([#350](https://github.com/niivue/mono/issues/350), [#376](https://github.com/niivue/mono/issues/376))

### Fixes

- **niivue:** default a restored mesh's isLegendVisible to true ([ffa19c7a](https://github.com/niivue/mono/commit/ffa19c7a))

### Breaking Changes

- **niivue:** make per-item isLegendVisible work; one legend flag name  ([#350](https://github.com/niivue/mono/issues/350), [#376](https://github.com/niivue/mono/issues/376))
  signal display option `showLegend` is renamed
  `isLegendVisible` (loadSignals, addSignal, setSignal).
  Closes #350.
  Closes #376.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.48 (2026-10-28)

### Fixes

- **niivue:** warn on an unknown matcap name and document volumeMatcap ([ff6da670](https://github.com/niivue/mono/commit/ff6da670))
- **niivue:** keep another host's matcap under an assets/matcaps path ([d812b796](https://github.com/niivue/mono/commit/d812b796))
- **niivue:** keep an explicit volumeMatcap option at construction ([#225](https://github.com/niivue/mono/issues/225))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.47 (2026-10-28)

### Features

- load the Allen IMSC atlases from niivue-demo-images-lfs ([a9f75d69](https://github.com/niivue/mono/commit/a9f75d69))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.46 (2026-10-28)

### Fixes

- **niivue:** step-size opacity correction for the 3D overlay pass ([#366](https://github.com/niivue/mono/issues/366))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.45 (2026-10-28)

### Fixes

- **niivue:** cache the WebGPU blend accumulate pipeline by colour mode ([#358](https://github.com/niivue/mono/issues/358))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.44 (2026-10-28)

### Fixes

- **niivue:** free cached textures when the last volume is removed ([c2199e14](https://github.com/niivue/mono/commit/c2199e14))
- **niivue:** give each volume its own texture cache entry ([#346](https://github.com/niivue/mono/issues/346))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.43 (2026-10-28)

### Fixes

- **niivue:** keep document copy demo controls in step with the scene ([1953c209](https://github.com/niivue/mono/commit/1953c209))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.42 (2026-10-28)

### Features

- **niivue:** route linked meshes and the thumbnail through resolveUrl ([d57597ce](https://github.com/niivue/mono/commit/d57597ce))
- **niivue:** let loadDocument resolve or skip linked volume URLs ([cba38d92](https://github.com/niivue/mono/commit/cba38d92))
- **medgfx:** preview NiiVue documents (.nvd) in Quick Look ([#107](https://github.com/niivue/mono/issues/107))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.41 (2026-10-27)

### Fixes

- **niivue:** CT colormaps apply their Hounsfield window ([60132867](https://github.com/niivue/mono/commit/60132867))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.40 (2026-10-27)

### Features

- ⚠️  **niivue:** one colormap per volume, label or continuous ([#69](https://github.com/niivue/mono/issues/69))

### Fixes

- **niivue:** keep streamed label ranges across colormap changes ([546e6bdb](https://github.com/niivue/mono/commit/546e6bdb))
- **nv-mcp:** register an overlay's label table only once its file loads ([#257](https://github.com/niivue/mono/issues/257))
- **niivue:** grow the generated label palette as streamed bricks arrive ([8135f668](https://github.com/niivue/mono/commit/8135f668))
- **niivue:** keep the generated label palette finite and its 0..255 IDs ([e3f295b6](https://github.com/niivue/mono/commit/e3f295b6))
- **niivue:** grow the generated label palette across 4D frames and streamed volumes ([2977df7c](https://github.com/niivue/mono/commit/2977df7c))
- **niivue:** save the label table a volume shows, not the registry's ([df945332](https://github.com/niivue/mono/commit/df945332))
- **niivue:** grow the generated label palette with the data ([5b39e5e5](https://github.com/niivue/mono/commit/5b39e5e5))

### Breaking Changes

- **niivue:** one colormap per volume, label or continuous  ([#69](https://github.com/niivue/mono/issues/69))
  setColormapLabel/setColormapLabelFromUrl are removed;
  `_draw`, `_itksnap` and `_slicer3d` are now `draw`, `itksnap` and
  `slicer3d`; colormapNames() lists both kinds; documents are version 10.
  Closes #69
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01D77vyvTqs1NMFXhaGsw2ZZ

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.39 (2026-10-26)

### Fixes

- **niivue:** judge a gray channel colour relative to its brightness ([1cc77a9b](https://github.com/niivue/mono/commit/1cc77a9b))
- **niivue:** emit meshLoaded for the mesh addMesh added ([bf7f42c1](https://github.com/niivue/mono/commit/bf7f42c1))
- **niivue:** follow-ups from the #362, #368, #369 and #370 reviews ([#362](https://github.com/niivue/mono/issues/362), [#368](https://github.com/niivue/mono/issues/368), [#369](https://github.com/niivue/mono/issues/369), [#370](https://github.com/niivue/mono/issues/370))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.38 (2026-10-26)

### Fixes

- **niivue:** keep a document's custom matcap URL ([dad77c2f](https://github.com/niivue/mono/commit/dad77c2f))
- **niivue:** draw the default matcap when a matcap fails to load ([8819d3fb](https://github.com/niivue/mono/commit/8819d3fb))
- **niivue:** leave the matcap alone when a document does not set one ([608b6534](https://github.com/niivue/mono/commit/608b6534))
- **niivue:** load an unresolvable matcap path as the instance default ([9b32a999](https://github.com/niivue/mono/commit/9b32a999))
- **niivue:** save a document's matcap by name, not by URL ([601bddc3](https://github.com/niivue/mono/commit/601bddc3))

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.37 (2026-10-23)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.36 (2026-10-23)

### Fixes

- ⚠️  **niivue:** default isAntiAlias to false ([#318](https://github.com/niivue/mono/issues/318))

### Breaking Changes

- **niivue:** default isAntiAlias to false  ([#318](https://github.com/niivue/mono/issues/318))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.35 (2026-10-23)

### Features

- **niivue:** fuse volumes[0] with the overlays as a channel stack ([#365](https://github.com/niivue/mono/issues/365))
- **niivue:** add OVERLAY_COLOR_BLEND.MAX channel fusion ([#363](https://github.com/niivue/mono/issues/363))

### Fixes

- **niivue:** ignore placeholder omero windows, add gray channel ramp ([#364](https://github.com/niivue/mono/issues/364))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.34 (2026-10-23)

### Features

- **niivue:** add ordered source-over colour blend for overlays ([#90](https://github.com/niivue/mono/issues/90))

### Fixes

- **niivue:** address PR #354 audit findings ([#354](https://github.com/niivue/mono/issues/354), [#257](https://github.com/niivue/mono/issues/257))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.33 (2026-10-21)

### Features

- ⚠️  **niivue:** remove vestigial isPositionInMM ([36546908](https://github.com/niivue/mono/commit/36546908))

### Breaking Changes

- **niivue:** remove vestigial isPositionInMM  ([36546908](https://github.com/niivue/mono/commit/36546908))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.32 (2026-10-21)

### Fixes

- **niivue:** reveal only arms the slice hides, and only on oblique volumes ([a60b249e](https://github.com/niivue/mono/commit/a60b249e))
- **niivue:** draw the crosshair arms a 2D slice hides faintly ([d207e503](https://github.com/niivue/mono/commit/d207e503))
- **niivue:** fit crosshair arms to each tile's drawn slice plane ([8ddde619](https://github.com/niivue/mono/commit/8ddde619))
- **niivue:** keep 2D crosshair arms on oblique slices ([e3e9abc8](https://github.com/niivue/mono/commit/e3e9abc8))

### Thank You

- Claude Opus 5.5
- Steffen Bollmann

## 1.0.0-rc.31 (2026-10-21)

### Fixes

- **niivue:** resolve the chunk settle wait at once in a hidden tab ([70025e29](https://github.com/niivue/mono/commit/70025e29))
- **niivue:** wait for the cross-fade before the chunk stream counts as settled ([2f006fd6](https://github.com/niivue/mono/commit/2f006fd6))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.30 (2026-10-20)

### Fixes

- **niivue:** stop animated benchmark scenarios rendering an extra frame ([#331](https://github.com/niivue/mono/issues/331))
- **niivue:** report a failed backend switch in the live data example ([#332](https://github.com/niivue/mono/issues/332))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.29 (2026-10-20)

### Fixes

- **niivue:** rebuild cached volume textures when the voxel source changes ([#330](https://github.com/niivue/mono/issues/330))

### Thank You

- Chris Drake
- Claude Opus 5.5

## 1.0.0-rc.28 (2026-10-20)

### Fixes

- **niivue:** hide colorbars and legends of hidden meshes; richer mesh examples ([08a8c045](https://github.com/niivue/mono/commit/08a8c045))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.27 (2026-10-20)

### Features

- **niivue:** restrict a getDescriptives mask volume to chosen labels ([#326](https://github.com/niivue/mono/issues/326))
- **niivue:** animate between scene states with animateTo ([6cc176ae](https://github.com/niivue/mono/commit/6cc176ae))
- **niivue:** anchor labels to an exploded chunked volume ([919d7f0d](https://github.com/niivue/mono/commit/919d7f0d))
- **niivue:** restrict a getDescriptives mask volume to chosen labels ([#326](https://github.com/niivue/mono/issues/326))
- **niivue:** animate between scene states with animateTo ([66e0aa79](https://github.com/niivue/mono/commit/66e0aa79))

### Fixes

- **niivue:** keep an empty instance list in instance mode, and convert V1 afresh ([ce9baf6c](https://github.com/niivue/mono/commit/ce9baf6c))
- **niivue:** rebuild volume textures when setInstances changes mode ([7d6fd735](https://github.com/niivue/mono/commit/7d6fd735))
- **niivue:** report a failed animateTo landing, and stop mid-frame ([8157c6ec](https://github.com/niivue/mono/commit/8157c6ec))
- **niivue:** drop stale bricks when a WebGL2 plan swap follows a display change ([1ab72555](https://github.com/niivue/mono/commit/1ab72555))
- **niivue:** settle the chunk stream when the view needs no more bricks ([2cff5dd7](https://github.com/niivue/mono/commit/2cff5dd7))
- **niivue:** keep the chunked entry when a refresh races a plan swap on WebGPU ([5195521f](https://github.com/niivue/mono/commit/5195521f))
- **niivue:** report a failed animateTo landing, and stop mid-frame ([863fa72a](https://github.com/niivue/mono/commit/863fa72a))

### Thank You

- Chris Drake
- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.26 (2026-10-19)

### Fixes

- **niivue:** report annotation.style whole in load change events ([1e7a8d53](https://github.com/niivue/mono/commit/1e7a8d53))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.25 (2026-10-19)

### Fixes

- **niivue:** reorient loaded drawings using the native dims ([56734439](https://github.com/niivue/mono/commit/56734439))

### Thank You

- Claude Fable 5.1
- Steffen Bollmann

## 1.0.0-rc.24 (2026-10-19)

### Fixes

- **niivue:** skip the CPU chunk pick for a hidden background ([#224](https://github.com/niivue/mono/issues/224))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.23 (2026-10-18)

### Fixes

- **niivue:** only decode a $num tag that has no other keys ([#216](https://github.com/niivue/mono/issues/216))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.22 (2026-10-13)

### Features

- **niivue:** make WebGL2 the default rendering backend ([65d16bc](https://github.com/niivue/mono/commit/65d16bc))
- **medgfx:** redesign inspector, add layers and overlay loading ([eb6d813](https://github.com/niivue/mono/commit/eb6d813))

### Fixes

- **niivue:** show the real backend in example WebGPU checkboxes ([f3bb3c9](https://github.com/niivue/mono/commit/f3bb3c9))

### Thank You

- Claude Opus 5.5
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.21 (2026-10-12)

### Features

- **niivue:** add updateMeshPositions and updateVolumeData live-update fast paths ([9aae6cc](https://github.com/niivue/mono/commit/9aae6cc))

### Fixes

- **niivue:** ignore isDirty on chunkSource volumes ([91db4ec](https://github.com/niivue/mono/commit/91db4ec))
- **niivue:** update a loaded volume passed as the coarse floor ([d2e91b0](https://github.com/niivue/mono/commit/d2e91b0))
- **niivue:** key the coarse floor on everything its orient pass bakes ([5fdf117](https://github.com/niivue/mono/commit/5fdf117))
- **niivue:** show the selected frame of 4D RGB/RGBA volumes ([f12f257](https://github.com/niivue/mono/commit/f12f257))
- **niivue:** recompute modulation when a view is recreated ([f2d2d42](https://github.com/niivue/mono/commit/f2d2d42))
- **niivue:** report chunked volumes first in updateVolumeData and document them ([16a9fca](https://github.com/niivue/mono/commit/16a9fca))
- **niivue:** re-stream chunked volumes after an in-place edit ([0298137](https://github.com/niivue/mono/commit/0298137))
- **niivue:** rebuild multi-instance volume textures on any display change ([ad3d104](https://github.com/niivue/mono/commit/ad3d104))
- **niivue:** rebuild cached volume colormap textures when addColormap re-registers a name ([5225106](https://github.com/niivue/mono/commit/5225106))
- **niivue:** re-upload in-place voxel edits flagged isDirty on any update ([950d1c3](https://github.com/niivue/mono/commit/950d1c3))
- **niivue:** rebuild multi-instance volume textures when their modulator changes ([85b5fd4](https://github.com/niivue/mono/commit/85b5fd4))
- **niivue:** make updateMeshPositions a no-op on a lost GPU context ([796bf89](https://github.com/niivue/mono/commit/796bf89))
- **niivue:** resample the volume+physio time-course after updateVolumeData ([75be85f](https://github.com/niivue/mono/commit/75be85f))
- **niivue:** rebuild a recreated view's GPU resources under the update lock ([322edc7](https://github.com/niivue/mono/commit/322edc7))
- **niivue:** size updateVolumeData's one-frame write by channels per voxel ([770dd2f](https://github.com/niivue/mono/commit/770dd2f))
- **niivue:** record a volume's data version at upload time, not after awaits ([a809e03](https://github.com/niivue/mono/commit/a809e03))

### Performance

- **niivue:** rebuild only the GPU resources a change touches ([#303](https://github.com/niivue/mono/pull/303))
- **niivue:** cheap mesh normals, cached per geometry and reused by live updates ([#302](https://github.com/niivue/mono/pull/302))
- **niivue:** add live-data animation scenarios to the benchmark ([f5596a4](https://github.com/niivue/mono/commit/f5596a4))
- **niivue:** keep caches across modulator edits and unchanged RGBA uploads ([d445e70](https://github.com/niivue/mono/commit/d445e70))
- **niivue:** write RGB/RGBA volume updates into their existing texture ([1007bc7](https://github.com/niivue/mono/commit/1007bc7))
- **niivue:** reuse a staging buffer for updateMeshPositions uploads ([283f143](https://github.com/niivue/mono/commit/283f143))
- **niivue:** limit updateVolumeData's rebuild to the edited volume ([0ca1a57](https://github.com/niivue/mono/commit/0ca1a57))

### Thank You

- Claude Opus 5.5
- Taylor Hanayik @hanayik

## 1.0.0-rc.20 (2026-10-07)

### Fixes

- **niivue:** recompute legend centroids when the volume affine changes ([a878eeb](https://github.com/niivue/mono/commit/a878eeb))

### Performance

- ⚠️  **niivue:** compute legend label centroids lazily ([fe79675](https://github.com/niivue/mono/commit/fe79675))

### Breaking Changes

- **niivue:** compute legend label centroids lazily  ([fe79675](https://github.com/niivue/mono/commit/fe79675))
  LUT.centroids is removed, and LegendEntry.centroid is now
  `() => [number, number, number] | undefined` instead of a precomputed vec3.
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Thank You

- Chris Drake
- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.19 (2026-10-06)

### Features

- **niivue:** overlay alpha and colour blend modes ([307a45b](https://github.com/niivue/mono/commit/307a45b))

### Thank You

- Claude Opus 5.5
- neurolabusc

## 1.0.0-rc.18 (2026-10-06)

### Fixes

- **niivue:** fall back when modulation exceeds texture limits ([7de0545](https://github.com/niivue/mono/commit/7de0545))
- **niivue:** modulate streamed and independent chunked overlays too ([#256](https://github.com/niivue/mono/issues/256))
- **niivue:** keep overlay modulation on the chunked path ([#256](https://github.com/niivue/mono/issues/256))

### Thank You

- Chris Drake
- Claude Fable 5.1

## 1.0.0-rc.17 (2026-10-05)

### Features

- **niivue:** an undo snapshot API for external drawing edits ([813ecf1](https://github.com/niivue/mono/commit/813ecf1))

### Thank You

- Paul Wighton

## 1.0.0-rc.16 (2026-09-24)

### Features

- **niivue:** two-finger pinch zoom on touch screens ([19af1de](https://github.com/niivue/mono/commit/19af1de))

### Thank You

- Claude Opus 5.5 (1M context)
- neurolabusc

## 1.0.0-rc.15 (2026-09-24)

### Fixes

- **niivue:** wheel scrolls 2D slices in slicer3D mode, as in 0.6 ([41aeea6](https://github.com/niivue/mono/commit/41aeea6))
- **niivue:** pick 2D interpolation per volume; keep the 3D render linear ([7c40ccc](https://github.com/niivue/mono/commit/7c40ccc))

### Thank You

- Claude Opus 5.5 (1M context)
- neurolabusc

## 1.0.0-rc.14 (2026-09-23)

### Features

- **niivue:** programmatic measurement add, remove, list and pick ([#155](https://github.com/niivue/mono/issues/155))
- **niivue:** add clientToCanvas so pointer events reach the projection API ([68706c3](https://github.com/niivue/mono/commit/68706c3))
- **niivue:** screen-space projection API for external overlays ([#150](https://github.com/niivue/mono/issues/150))
- **examples:** vox.matcap opens on a sphere at full illumination ([ea902bb](https://github.com/niivue/mono/commit/ea902bb))
- **examples:** vox.matcap, showing the matcap image that does the lighting ([e3d7ad3](https://github.com/niivue/mono/commit/e3d7ad3))
- **examples:** vox.stats-multi, three statistical maps on one threshold ([52e9da3](https://github.com/niivue/mono/commit/52e9da3))
- **examples:** raise the Matcap preset to 0.6 illumination ([f440fb2](https://github.com/niivue/mono/commit/f440fb2))
- **examples:** rename Composite to Volume, add a Matcap preset ([122a092](https://github.com/niivue/mono/commit/122a092))
- **examples:** default the cerebellum to the matte shader ([8371bf9](https://github.com/niivue/mono/commit/8371bf9))
- **examples:** put the rendermode scene in standard space ([759b543](https://github.com/niivue/mono/commit/759b543))
- **niivue:** implement mesh `visible`, and add the cerebellum to the demo ([1f3a316](https://github.com/niivue/mono/commit/1f3a316))
- **niivue:** SLICES honours volumeIsAlphaClipDark, like the 2D tiles ([9003af5](https://github.com/niivue/mono/commit/9003af5))
- **niivue:** orthogonal slices as a third volume render mode ([c47e859](https://github.com/niivue/mono/commit/c47e859))
- **niivue:** let a custom layout tile fill its pane ([#148](https://github.com/niivue/mono/issues/148))
- **control:** optional V hotkey to cycle the view ([dd2de03](https://github.com/niivue/mono/commit/dd2de03))
- **niivue:** opt-in pan follows crosshair when zoomed ([#156](https://github.com/niivue/mono/issues/156))
- **niivue:** per-axis multi-LOD focus radius ([bae3897](https://github.com/niivue/mono/commit/bae3897))
- **niivue:** reserve uniform LOD inside focus bounds ([e497c50](https://github.com/niivue/mono/commit/e497c50))
- **niivue:** resolve NVChunkedVolume refocus when the plan swap applies ([#153](https://github.com/niivue/mono/issues/153))
- **niivue:** pass an AbortSignal to SlideTileSource.fetchTileBytes ([a5ff769](https://github.com/niivue/mono/commit/a5ff769))
- **niivue:** optional pointer-anchored 2D wheel zoom ([#68](https://github.com/niivue/mono/issues/68), [#157](https://github.com/niivue/mono/issues/157))
- **niivue:** add crosshairPan drag mode ([#149](https://github.com/niivue/mono/issues/149))
- **niivue:** emit chunkStreamIdle when streaming settles ([#151](https://github.com/niivue/mono/issues/151))
- **niivue:** add per-axis crosshair colors ([02f431d](https://github.com/niivue/mono/commit/02f431d))
- **niivue:** export the visible-mm-window helper from all three entries ([f9ca3bb](https://github.com/niivue/mono/commit/f9ca3bb))
- **niivue:** report the visible mm window per world axis ([5e046b4](https://github.com/niivue/mono/commit/5e046b4))
- **niivue:** export the screen-space projection surface ([#150](https://github.com/niivue/mono/issues/150))
- **niivue:** add a um ruler step below mm ([#147](https://github.com/niivue/mono/issues/147))
- add circular pen shape option to drawing tools and update drawing app ([dedd17a](https://github.com/niivue/mono/commit/dedd17a))

### Fixes

- **niivue:** wheel steps the clip plane by a fixed notch, as 0.6 did ([9ff9090](https://github.com/niivue/mono/commit/9ff9090))
- **niivue:** harden the circular pen shape option ([fa326fa](https://github.com/niivue/mono/commit/fa326fa))
- **niivue:** make measurement removal re-entrant safe and getMeasurements a snapshot ([814b51c](https://github.com/niivue/mono/commit/814b51c))
- **niivue:** validate measurement indices and pin addMeasurement's return ([8453058](https://github.com/niivue/mono/commit/8453058))
- **niivue:** pick SLICES planes where PAQD or the drawing is drawn over transparent base ([#198](https://github.com/niivue/mono/issues/198), [#197](https://github.com/niivue/mono/issues/197))
- **niivue:** store only a VOLUME_RENDER_MODE member in volumeRenderMode ([8d8dce2](https://github.com/niivue/mono/commit/8d8dce2))
- **niivue:** drop the mat4 import getScreenTiles no longer uses ([87b14c2](https://github.com/niivue/mono/commit/87b14c2))
- **niivue:** make getScreenTiles a deep copy of the layout ([4b45534](https://github.com/niivue/mono/commit/4b45534))
- **niivue:** fold the projection exports into the existing entry lines ([8fec9fa](https://github.com/niivue/mono/commit/8fec9fa))
- **niivue:** two-pass gradient estimator restores smooth normals on both backends ([c5370b5](https://github.com/niivue/mono/commit/c5370b5))
- **niivue:** matcap lookup flips x, not y ([c65c7e3](https://github.com/niivue/mono/commit/c65c7e3))
- **examples:** tint white matter white, so partial volumes ramp smoothly ([ffc1c17](https://github.com/niivue/mono/commit/ffc1c17))
- lint and format caches ignored most of what Biome checks ([8133ef3](https://github.com/niivue/mono/commit/8133ef3))
- **examples:** blend the tissue overlays by fraction, and expose their opacity ([bd7b56f](https://github.com/niivue/mono/commit/bd7b56f))
- **niivue:** audit fixes for the SLICES render mode ([6b4b5a8](https://github.com/niivue/mono/commit/6b4b5a8))
- **niivue:** derive chunkStreamIdle from a settled frame, wire hooks on attach ([#171](https://github.com/niivue/mono/issues/171))
- **examples:** harden the CT and worker demos after review ([94b4b9d](https://github.com/niivue/mono/commit/94b4b9d))
- **cmap:** keep the display window of bundled colormaps ([7730078](https://github.com/niivue/mono/commit/7730078))
- **niivue:** keep a finite tile rect when the in-plane span is zero ([84cf859](https://github.com/niivue/mono/commit/84cf859))
- **control:** send hotkeys only to the viewer under the pointer ([b28ab34](https://github.com/niivue/mono/commit/b28ab34))
- **control:** see focused fields inside shadow roots before hotkeys ([2e062d8](https://github.com/niivue/mono/commit/2e062d8))
- **render:** compile WebGL2 shader variants without stalling a frame ([894704d](https://github.com/niivue/mono/commit/894704d))
- **niivue:** honour the devicePixelRatio option ([3a75147](https://github.com/niivue/mono/commit/3a75147))
- **niivue:** pan-follows-crosshair reads the window off the rendered tiles ([63dfb6f](https://github.com/niivue/mono/commit/63dfb6f))
- **niivue:** copy a per-axis radius on resolve; balance the octree that passed the bound ([17f1b52](https://github.com/niivue/mono/commit/17f1b52))
- **niivue:** re-plan an 'auto' radius when the 2D zoom changes ([a761dac](https://github.com/niivue/mono/commit/a761dac))
- **niivue:** circumscribe the 2D 'auto' focus ellipsoid ([4a6bed4](https://github.com/niivue/mono/commit/4a6bed4))
- **niivue:** skip render centering when a swap settles after dispose ([9757272](https://github.com/niivue/mono/commit/9757272))
- **niivue:** export WheelZoomAnchor from the backend entries too ([ade2f16](https://github.com/niivue/mono/commit/ade2f16))
- **niivue:** use a 1x1x1 placeholder gradient for unlit chunked volumes ([#154](https://github.com/niivue/mono/issues/154))
- **render:** fade the background by its accumulated alpha, not per sample ([678481a](https://github.com/niivue/mono/commit/678481a))
- **niivue:** export DecodedChunkStats from the backend entries too ([a1c023d](https://github.com/niivue/mono/commit/a1c023d))
- **niivue:** export the types named in public signatures ([#171](https://github.com/niivue/mono/issues/171))
- **niivue:** close the entry-point export drift and pin it with a test ([b19e92e](https://github.com/niivue/mono/commit/b19e92e))
- **niivue:** evict a stale chunked entry on the ordinary volume path ([d520f38](https://github.com/niivue/mono/commit/d520f38))
- **niivue:** correct the bind group binding numbers in the evict comment ([efe8713](https://github.com/niivue/mono/commit/efe8713))
- **niivue:** delete the texture cache key when destroying its entry ([#145](https://github.com/niivue/mono/issues/145))

### Performance

- **render:** specialize the volume ray-march shader per draw ([e4b2369](https://github.com/niivue/mono/commit/e4b2369))
- **niivue:** bound budget candidates before balancing them ([254dae3](https://github.com/niivue/mono/commit/254dae3))

### Thank You

- Chris Drake
- Claude Fable 5
- Claude Fable 5.1
- Claude Opus 5
- Claude Opus 5 (1M context)
- Mohannad
- neurolabusc
- Steffen Bollmann
- Taylor Hanayik @hanayik
- yosukey

## 1.0.0-rc.13 (2026-09-02)

### Features

- **niivue:** let a single 2D slice fill the canvas ([#68](https://github.com/niivue/mono/issues/68))
- **niivue:** add the lighting controls to the range streaming demo ([ab556c1](https://github.com/niivue/mono/commit/ab556c1))
- **niivue:** add the gradient examples ([c7b9063](https://github.com/niivue/mono/commit/c7b9063))
- **niivue:** gradient opacity, silhouette, and a shared gradient estimator ([b246878](https://github.com/niivue/mono/commit/b246878))
- **range-demo:** default the budget plan to uniform, and stop counting aborts as failures ([74364c6](https://github.com/niivue/mono/commit/74364c6))
- **niivue:** cache OME-Zarr chunk bytes across sessions ([d6037b6](https://github.com/niivue/mono/commit/d6037b6))
- **niivue:** demote an evicted chunk to a decoded tier instead of dropping it ([e166f92](https://github.com/niivue/mono/commit/e166f92))
- **niivue:** fetch ahead of where the view is travelling ([1281a74](https://github.com/niivue/mono/commit/1281a74))
- **niivue:** cancel chunk reads the view stopped wanting ([70c3dfc](https://github.com/niivue/mono/commit/70c3dfc))
- **niivue:** read OME-Zarr chunks on a worker pool ([46151b9](https://github.com/niivue/mono/commit/46151b9))
- **niivue:** count byte-cache hits, misses and evictions ([fa4e0f0](https://github.com/niivue/mono/commit/fa4e0f0))
- **niivue:** time the streaming phases, and measure what actually stalls ([1a76c7c](https://github.com/niivue/mono/commit/1a76c7c))
- **niivue:** keep coarse slide tiles on screen until finer ones land ([b245524](https://github.com/niivue/mono/commit/b245524))
- **niivue:** pin a chunk plan's brick count with gridDims ([c2749fd](https://github.com/niivue/mono/commit/c2749fd))
- **niivue:** add a streamed OME-Zarr block inspector demo ([69975d8](https://github.com/niivue/mono/commit/69975d8))
- **niivue:** pick an exploded block and open it in its own pane ([d2b61c4](https://github.com/niivue/mono/commit/d2b61c4))
- **dandi-demo:** move the DANDI demo to an app and measure with UIKit ([b621c22](https://github.com/niivue/mono/commit/b621c22))
- **niivue:** read NVSlide tiles straight from a chunked volume ([29a9aae](https://github.com/niivue/mono/commit/29a9aae))
- **examples:** stream DANDI OME-Zarr into the volume and NVSlide at once ([379692d](https://github.com/niivue/mono/commit/379692d))
- **niivue:** give streamed volumes a named budget plan ([aee6572](https://github.com/niivue/mono/commit/aee6572))
- **range-demo:** show a streaming progress badge while blocks load ([1d61aa7](https://github.com/niivue/mono/commit/1d61aa7))
- **niivue:** make the LOD compensation settings introspectable ([bb2bc23](https://github.com/niivue/mono/commit/bb2bc23))
- **niivue:** add opt-in per-level opacity compensation for coarse LOD bricks ([770556b](https://github.com/niivue/mono/commit/770556b))
- **niivue:** compensate coarse-LOD dimness and gamma the 2D slices ([9d0c937](https://github.com/niivue/mono/commit/9d0c937))
- **niivue:** implement scene.gamma in the volume ray-march ([b0b4274](https://github.com/niivue/mono/commit/b0b4274))
- **niivue:** rebuild the view after a GPU context loss ([a1dcf4c](https://github.com/niivue/mono/commit/a1dcf4c))
- **niivue:** add a linear vs cubic B-spline interpolation example ([8808b8d](https://github.com/niivue/mono/commit/8808b8d))
- **range-demo:** add an interp selector and an A/B filter comparison ([9a9863c](https://github.com/niivue/mono/commit/9a9863c))
- **niivue:** opt-in tricubic B-spline volume reconstruction ([5669e52](https://github.com/niivue/mono/commit/5669e52))
- **niivue:** add a samples-per-voxel control to the range example ([005891c](https://github.com/niivue/mono/commit/005891c))
- **niivue:** back streamed chunks with an automatic coarse floor ([403d7ce](https://github.com/niivue/mono/commit/403d7ce))
- **niivue:** add intensity window demo ([ac82361](https://github.com/niivue/mono/commit/ac82361))
- **niivue:** pinnable slide-plane LOD, with a control in slide3d ([fe6be28](https://github.com/niivue/mono/commit/fe6be28))
- **niivue:** view selector in the OME-Zarr demo ([ee5c4cc](https://github.com/niivue/mono/commit/ee5c4cc))
- **niivue:** clip, clip-overlays and 3D zoom controls in the Allen demo ([d0e40b6](https://github.com/niivue/mono/commit/d0e40b6))
- **niivue:** start the Allen atlas demo on the local fixture mirror ([4f26906](https://github.com/niivue/mono/commit/4f26906))
- **niivue:** clip, clip-overlays and 3D zoom controls in the OME-TIFF demo ([4814ba9](https://github.com/niivue/mono/commit/4814ba9))
- **niivue:** promote the OME-Zarr ChunkedVolumeSource into the library ([531859b](https://github.com/niivue/mono/commit/531859b))
- **niivue:** add an OME-Zarr multi-channel demo ([f6769b1](https://github.com/niivue/mono/commit/f6769b1))
- **niivue:** load OME-Zarr channels as per-channel volumes ([1e9aa02](https://github.com/niivue/mono/commit/1e9aa02))
- **niivue:** parse OME-Zarr multiscale and omero metadata ([ad78c71](https://github.com/niivue/mono/commit/ad78c71))
- **niivue:** toggle the 3D crosshair in the range demo ([67f3fad](https://github.com/niivue/mono/commit/67f3fad))
- **niivue:** read OME-Zarr 0.4 and stream the HOA human heart ([b60d9c6](https://github.com/niivue/mono/commit/b60d9c6))
- **range-demo:** drop woodbranch from the store list ([b642ce5](https://github.com/niivue/mono/commit/b642ce5))
- **range-demo:** swap pig heart for chameleon, add a pyramid screening rule ([0d778ee](https://github.com/niivue/mono/commit/0d778ee))
- **niivue:** stream OME-Zarr demo stores from the public bucket ([fdd7107](https://github.com/niivue/mono/commit/fdd7107))
- **niivue:** add a real multi-channel OME-TIFF sample ([3021701](https://github.com/niivue/mono/commit/3021701))
- **niivue:** add an OME-TIFF demo and read real-world unit strings ([60d4cd6](https://github.com/niivue/mono/commit/60d4cd6))
- **niivue:** read TIFF, OME-TIFF and ImageJ stacks ([ee3faad](https://github.com/niivue/mono/commit/ee3faad))
- **niivue:** exercise the new APIs from the demos ([f017ebb](https://github.com/niivue/mono/commit/f017ebb))
- **niivue:** persist isColormapInverted and atlasOutline in documents ([8434a1d](https://github.com/niivue/mono/commit/8434a1d))
- **niivue:** add clearAngles, clearDistanceMeasurements and clearBounds ([5f9e8c8](https://github.com/niivue/mono/commit/5f9e8c8))
- **niivue:** emit clickToSegment after a magic-wand fill ([a1e6628](https://github.com/niivue/mono/commit/a1e6628))
- **niivue:** report region statistics with getDescriptives ([4bec296](https://github.com/niivue/mono/commit/4bec296))
- **niivue:** reverse a volume colormap with isColormapInverted ([1e82064](https://github.com/niivue/mono/commit/1e82064))
- **niivue:** outline atlas regions with setAtlasOutline ([0d38156](https://github.com/niivue/mono/commit/0d38156))
- **niivue:** opt-in colormap alpha on 2D slices ([458b4d2](https://github.com/niivue/mono/commit/458b4d2))
- **niivue:** light the overlay pass and add maximum-intensity projection ([190eec8](https://github.com/niivue/mono/commit/190eec8))
- **niivue:** demo for Allen JSON + PNG atlas datasets ([481f64e](https://github.com/niivue/mono/commit/481f64e))
- **niivue:** load Allen JSON + PNG atlas datasets as multi-channel volumes ([4b5cd92](https://github.com/niivue/mono/commit/4b5cd92))
- **niivue:** parse the Allen JSON + PNG atlas volume format ([10e11fb](https://github.com/niivue/mono/commit/10e11fb))
- **nv-ohif:** unify Length onto the annotation system ([cd0509c](https://github.com/niivue/mono/commit/cd0509c))
- Bidirectional measurement (two perpendicular axes) end to end ([0064166](https://github.com/niivue/mono/commit/0064166))
- user-entered free-text labels for annotations ([3252bed](https://github.com/niivue/mono/commit/3252bed))
- LivewireContour (edge-snapping multi-click ROI) end to end ([7e965cf](https://github.com/niivue/mono/commit/7e965cf))
- **niivue:** live-wire (intelligent scissors) path algorithm ([d0c60a6](https://github.com/niivue/mono/commit/d0c60a6))
- multi-click SplineROI (niivue interaction + nv-ohif wiring) ([fb36c30](https://github.com/niivue/mono/commit/fb36c30))
- **niivue:** spline contour geometry for multi-click ROIs ([ff90664](https://github.com/niivue/mono/commit/ff90664))
- **niivue:** expose annotation screen-geometry seam for external overlays ([6adc823](https://github.com/niivue/mono/commit/6adc823))
- **nv-ohif:** wire OHIF ROI + arrow measurement tools to NiiVue annotations ([66f66be](https://github.com/niivue/mono/commit/66f66be))
- **niivue:** isMeasurementDrawn flag to suppress the built-in measurement ([df129c7](https://github.com/niivue/mono/commit/df129c7))
- **niivue:** expose measurement screen projection for external overlays ([2644d94](https://github.com/niivue/mono/commit/2644d94))
- **niivue:** numbered graduations on the measurement ruler ([452c433](https://github.com/niivue/mono/commit/452c433))
- **niivue:** graduated arrowed measurement ruler (both backends) ([19d1c0f](https://github.com/niivue/mono/commit/19d1c0f))
- **nv-ohif:** UIKit ruler on the WSI viewport with physical-unit measurement ([3fec150](https://github.com/niivue/mono/commit/3fec150))
- measure WSI slides in real physical units (um/mm) ([d030a76](https://github.com/niivue/mono/commit/d030a76))
- **niivue:** overlay hook on the standalone WSI slide viewer ([e9fd75e](https://github.com/niivue/mono/commit/e9fd75e))
- **uikit:** ruler widget with readability guard + demo ([555edc5](https://github.com/niivue/mono/commit/555edc5))
- **uikit:** transformed MSDF text renderer on both backends ([56317c8](https://github.com/niivue/mono/commit/56317c8))
- **uikit:** line renderer on both backends + overlay-hook proof ([2ca8aab](https://github.com/niivue/mono/commit/2ca8aab))
- **niivue:** UIKit overlay lifecycle hook on both backends ([d61b795](https://github.com/niivue/mono/commit/d61b795))
- **niivue:** terminated-line builder (arrow terminator) for UIKit ruler ([2a02a2e](https://github.com/niivue/mono/commit/2a02a2e))

### Fixes

- **niivue:** window streamed volumes from the coarse floor ([7f0da14](https://github.com/niivue/mono/commit/7f0da14))
- **niivue:** clamp dragRelease voxel indices to the volume ([98c3741](https://github.com/niivue/mono/commit/98c3741))
- **niivue:** size the scale ruler from the visible image ([a3f02f0](https://github.com/niivue/mono/commit/a3f02f0))
- **niivue:** decode MGH from a Node Buffer without aliasing its allocation ([7d45649](https://github.com/niivue/mono/commit/7d45649))
- **niivue:** keep the 2D wheel zoom moving after a float32 round-trip ([b2b4e7d](https://github.com/niivue/mono/commit/b2b4e7d))
- **niivue:** build examples with ES-format workers ([#138](https://github.com/niivue/mono/issues/138))
- **niivue:** keep the slide tile cap when given Infinity or NaN ([e21df06](https://github.com/niivue/mono/commit/e21df06))
- **niivue:** reject non-finite chunk loader limits ([a9188a6](https://github.com/niivue/mono/commit/a9188a6))
- **niivue:** escape the NUL separator in the chunk worker cache key ([7704b19](https://github.com/niivue/mono/commit/7704b19))
- **niivue:** revoke the object URL when assigning img.src throws ([839737e](https://github.com/niivue/mono/commit/839737e))
- **niivue:** validate OME-TIFF channel and timepoint selectors ([c7259ca](https://github.com/niivue/mono/commit/c7259ca))
- **niivue:** resolve pinned slide levels by manifest id, not array offset ([727aaf6](https://github.com/niivue/mono/commit/727aaf6))
- **niivue:** default crosshairWidth to 2 canvas pixels ([4f8857d](https://github.com/niivue/mono/commit/4f8857d))
- **niivue:** make crosshairWidth canvas pixels everywhere ([#137](https://github.com/niivue/mono/issues/137))
- **niivue:** honour the background volume's opacity in the 3D render ([#67](https://github.com/niivue/mono/issues/67))
- **niivue:** let the 2D wheel zoom reach the bottom of its range ([0064eec](https://github.com/niivue/mono/commit/0064eec))
- **niivue:** anchor the 2D wheel zoom on the crosshair ([#68](https://github.com/niivue/mono/issues/68))
- **niivue:** forward the persistent cache scope to each worker ([eb66167](https://github.com/niivue/mono/commit/eb66167))
- **niivue:** pick visible tissue on a streamed exploded volume ([95df8d0](https://github.com/niivue/mono/commit/95df8d0))
- **niivue:** map a brick's owned box, not its fetched box, into its texture ([3f2b612](https://github.com/niivue/mono/commit/3f2b612))
- **niivue:** grow the LOD brightness lift per level, not per downsample ([63e7df5](https://github.com/niivue/mono/commit/63e7df5))
- **niivue:** compensate the coarse floor's brightness too ([6931055](https://github.com/niivue/mono/commit/6931055))
- **range-demo:** size the WebGL2 chunk budget so the LRU evicts ([0a4d040](https://github.com/niivue/mono/commit/0a4d040))
- **niivue:** keep drawing a chunked volume when chunk 0 is evicted ([4f7021c](https://github.com/niivue/mono/commit/4f7021c))
- **niivue:** probe one stride past a cube's exit face in the empty-space skip ([a00e6b0](https://github.com/niivue/mono/commit/a00e6b0))
- **niivue:** never reconstruct cubic from clamp-to-edge brick data ([601480c](https://github.com/niivue/mono/commit/601480c))
- **range-demo:** make the A/B divider a slider and free the canvas ([2d7e079](https://github.com/niivue/mono/commit/2d7e079))
- **niivue:** render the coarse floor as volume, not a dark shell ([afa8dfb](https://github.com/niivue/mono/commit/afa8dfb))
- **niivue:** tile ray slabs exactly across LOD brick boundaries ([93a57ae](https://github.com/niivue/mono/commit/93a57ae))
- **niivue:** oversample the 3D ray march to kill render ringing ([6843b5b](https://github.com/niivue/mono/commit/6843b5b))
- **niivue:** pick tissue exposed by a clip plane in chunked volumes ([b1ea40d](https://github.com/niivue/mono/commit/b1ea40d))
- **niivue:** merge chunked MIP cube draws with MAX blending ([b7683fb](https://github.com/niivue/mono/commit/b7683fb))
- **niivue:** re-stream chunked volumes when display state changes ([8ad3c8a](https://github.com/niivue/mono/commit/8ad3c8a))
- **niivue:** harden loaders and close review gaps from the PR sweep ([d94a6a3](https://github.com/niivue/mono/commit/d94a6a3))
- **niivue:** harden the microscopy loaders against real-world metadata ([efca0a8](https://github.com/niivue/mono/commit/efca0a8))
- validate Allen colors, integer metadata, and fetch concurrency ([62220fe](https://github.com/niivue/mono/commit/62220fe))
- **niivue:** rename the slide3d lod variable so codespell stays clean ([d6be590](https://github.com/niivue/mono/commit/d6be590))
- **niivue:** spline double-click no longer appends coincident control points ([5b67844](https://github.com/niivue/mono/commit/5b67844))
- **niivue:** thread clipPlaneOverlay into the WebGPU depth-pick uniforms ([a976186](https://github.com/niivue/mono/commit/a976186))
- **niivue:** depth pick honours clipPlaneOverlay on both backends ([0cb8da3](https://github.com/niivue/mono/commit/0cb8da3))
- **niivue:** enforce the OME-Zarr cache budget, harden image decoding ([6e3e6d3](https://github.com/niivue/mono/commit/6e3e6d3))
- **niivue:** replace the pig-heart demo store with woodbranch ([bf41ffc](https://github.com/niivue/mono/commit/bf41ffc))
- **examples:** report setup failures on the page instead of rejecting ([c795f6b](https://github.com/niivue/mono/commit/c795f6b))
- **niivue:** keep a colormap's alpha in place when inverting it ([bd2ed18](https://github.com/niivue/mono/commit/bd2ed18))
- harden annotation synchronization ([c23d450](https://github.com/niivue/mono/commit/c23d450))
- harden OHIF annotation synchronization ([756cb9c](https://github.com/niivue/mono/commit/756cb9c))
- **nv-ohif:** harden measurement reflection ([3bf0798](https://github.com/niivue/mono/commit/3bf0798))
- **nv-ohif:** harden the annotation/measurement subsystem (PR #76 review) ([#76](https://github.com/niivue/mono/issues/76))
- **niivue:** offset the arrow label off the tail so it does not obscure it ([1c5f14b](https://github.com/niivue/mono/commit/1c5f14b))
- **niivue:** anchor an arrow's text label at its start (the tail) ([ac4d183](https://github.com/niivue/mono/commit/ac4d183))
- **niivue:** rename livewire `nd` to `newDist` (codespell) ([d9977be](https://github.com/niivue/mono/commit/d9977be))
- **niivue:** render annotation free-text in the built-in draw too ([547f77f](https://github.com/niivue/mono/commit/547f77f))
- **niivue:** abandon a half-drawn multi-click contour on tool/mode change ([40e7902](https://github.com/niivue/mono/commit/40e7902))
- correct regressions found reviewing the review-fix commits ([1a6648d](https://github.com/niivue/mono/commit/1a6648d))
- address review findings 5-10 (WSI/DICOM loaders + chunked-volume leak) ([#5](https://github.com/niivue/mono/issues/5), [#6](https://github.com/niivue/mono/issues/6), [#7](https://github.com/niivue/mono/issues/7), [#8](https://github.com/niivue/mono/issues/8), [#9](https://github.com/niivue/mono/issues/9), [#10](https://github.com/niivue/mono/issues/10))
- address second-review findings on the ruler/WSI fixes ([d1027c6](https://github.com/niivue/mono/commit/d1027c6))
- **niivue,uikit:** shrink arrowheads on short lines so buildTerminatedLine can't invert (review finding 2) ([9b3de35](https://github.com/niivue/mono/commit/9b3de35))
- **niivue:** harden the built-in measurement ruler (review findings 4/6/7) ([#7](https://github.com/niivue/mono/issues/7), [#2](https://github.com/niivue/mono/issues/2), [#6](https://github.com/niivue/mono/issues/6), [#4](https://github.com/niivue/mono/issues/4))
- **nv-ohif:** prevent runaway slide rendering ([3bd58da](https://github.com/niivue/mono/commit/3bd58da))
- **niivue:** bound GPU memory in the NVSlide tile pipeline ([0292adf](https://github.com/niivue/mono/commit/0292adf))

### Performance

- **niivue:** drop stale chunk upload requests and reprioritize per frame ([1a9d525](https://github.com/niivue/mono/commit/1a9d525))
- **niivue:** stop re-fetching OME-Zarr chunks already known absent ([9e05015](https://github.com/niivue/mono/commit/9e05015))

### Thank You

- Chris Drake
- Claude Fable 5
- Claude Opus 5
- Claude Opus 5 (1M context)
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.12 (2026-08-10)

### Features

- **medgfx:** redesign display inspector ([97d0d69](https://github.com/niivue/mono/commit/97d0d69))
- **medgfx:** add native image file loading ([4b2665c](https://github.com/niivue/mono/commit/4b2665c))
- **medgfx:** add macOS Quick Look preview extension ([734ff8d](https://github.com/niivue/mono/commit/734ff8d))

### Fixes

- **niivue:** forward the frame limit, the reader name, and loader errors ([f65908f](https://github.com/niivue/mono/commit/f65908f))
- **niivue:** make limitFrames4D bound decoding, not just retention ([d2d3ded](https://github.com/niivue/mono/commit/d2d3ded))
- **niivue:** publish ctrl.view only after init() resolves ([#61](https://github.com/niivue/mono/issues/61))
- **niivue:** preserve computed window for linked NVD volumes ([d5b0ae3](https://github.com/niivue/mono/commit/d5b0ae3))
- preserve typed MGH voxel interpretation ([3b30eba](https://github.com/niivue/mono/commit/3b30eba))
- **niivue:** emit precise keyboard camera changes ([a75f783](https://github.com/niivue/mono/commit/a75f783))

### Thank You

- Claude Opus 5
- Claude Opus 5 (1M context)
- Korbinian Eckstein @korbinian90
- neurolabusc
- Paul Wighton
- Taylor Hanayik @hanayik

## 1.0.0-rc.11 (2026-07-29)

### Features

- **niivue:** sync range-demo zoom slider with external zoom changes ([2e5ac13](https://github.com/niivue/mono/commit/2e5ac13))
- **niivue:** crosshair-focused multi-LOD volume streaming in core ([d364f20](https://github.com/niivue/mono/commit/d364f20))
- **niivue:** crosshair-focused multi-LOD render in the range demo ([1a1d86d](https://github.com/niivue/mono/commit/1a1d86d))
- **niivue:** draw 3D vector SVGs on the clip-plane cut ([c34770d](https://github.com/niivue/mono/commit/c34770d))
- **niivue:** draw 3D vector SVGs on the face of the picked block ([29fa1c3](https://github.com/niivue/mono/commit/29fa1c3))
- **niivue:** converter for classic-NiiVue (legacy) JSON documents ([c3704c1](https://github.com/niivue/mono/commit/c3704c1))
- **niivue:** JSON encoding for NVD documents (export + import) ([ea50068](https://github.com/niivue/mono/commit/ea50068))
- **niivue:** load-time fill policy for sparse NVD settings (defaults by default) ([#2](https://github.com/niivue/mono/issues/2))
- **niivue:** linked NVD documents (reference volumes by URL, don't embed) ([56f2a21](https://github.com/niivue/mono/commit/56f2a21))
- **niivue:** sparse NVD settings that inherit current options on load ([29f943e](https://github.com/niivue/mono/commit/29f943e))
- **niivue:** render-forward hero layout + tool cursor in vox.draw.explode ([8171883](https://github.com/niivue/mono/commit/8171883))
- **niivue:** usability Lows for vox.draw.explode (Tol readout + color swatch) ([995a0fe](https://github.com/niivue/mono/commit/995a0fe))
- **niivue:** contextual hint line in vox.draw.explode ([b42531b](https://github.com/niivue/mono/commit/b42531b))
- **niivue:** consolidate vox.draw.explode into a single Tool selector ([#2](https://github.com/niivue/mono/issues/2))
- **niivue:** magic wand defaults to 2D (in-slice); demo tooltips ([570c662](https://github.com/niivue/mono/commit/570c662))
- **niivue:** Alt+right-drag rotates the clip plane while in a draw mode ([4386ca3](https://github.com/niivue/mono/commit/4386ca3))
- **niivue:** honor ?backend= in the vox.draw.explode demo ([109c3c6](https://github.com/niivue/mono/commit/109c3c6))
- **niivue:** draw vector (SVG) annotations directly on the 3D blocks ([d764e84](https://github.com/niivue/mono/commit/d764e84))
- **niivue:** add a Clip toggle to vox.draw.explode so RMB stays free to draw ([f3e755b](https://github.com/niivue/mono/commit/f3e755b))
- **niivue:** render vector annotations on exploded blocks (explode-aware 3D) ([954580d](https://github.com/niivue/mono/commit/954580d))
- **niivue:** add the "Vector (SVG)" mode to vox.draw.explode too ([cd2bd54](https://github.com/niivue/mono/commit/cd2bd54))
- **niivue:** "Vector (SVG)" drawing mode in vox.draw ([c1c9f75](https://github.com/niivue/mono/commit/c1c9f75))
- **niivue:** add 2D-slice mode to the voxel magic wand ([cb6aaa6](https://github.com/niivue/mono/commit/cb6aaa6))
- **niivue:** magic wand + SVG export for voxel volume drawing ([eb8b214](https://github.com/niivue/mono/commit/eb8b214))
- **niivue:** add drawing-on-exploded-blocks demo (2D + 3D, both backends) ([1104ddb](https://github.com/niivue/mono/commit/1104ddb))
- **niivue:** support all drawing methods on exploded blocks ([3527964](https://github.com/niivue/mono/commit/3527964))
- **niivue:** default the range demo "blocks" toggle to off ([a3216aa](https://github.com/niivue/mono/commit/a3216aa))
- **niivue:** render the range demo exploded while loading (drop the load gate) ([b6f7b6a](https://github.com/niivue/mono/commit/b6f7b6a))
- **niivue:** explode slider (uniform x/y/z brick spacing) in the range demo ([f4edf84](https://github.com/niivue/mono/commit/f4edf84))
- **niivue:** zoom slider + restrictable 3D block outlines in the range demo ([a2898a8](https://github.com/niivue/mono/commit/a2898a8))
- **niivue:** tool-aware slide drawing API + full tool set in slide3d ([d363058](https://github.com/niivue/mono/commit/d363058))
- **niivue:** serialize slide vector annotations in NVDocument + render in 3D ([a8770c4](https://github.com/niivue/mono/commit/a8770c4))
- **niivue:** SVG vector annotation layer for slides + export ([4f844f1](https://github.com/niivue/mono/commit/4f844f1))
- **niivue:** magic-wand drawing mode for slides (color region-grow) ([c4fea0b](https://github.com/niivue/mono/commit/c4fea0b))
- **niivue:** slide drawing modes — bucket fill + filled pen (+ tool selector) ([1e5718c](https://github.com/niivue/mono/commit/1e5718c))
- **niivue:** label-colored slide drawing in slides.html (parity with 3D demo) ([30b1a48](https://github.com/niivue/mono/commit/30b1a48))
- **niivue:** slide-space drawing affordance in the 2D slides viewer + nav links ([010508b](https://github.com/niivue/mono/commit/010508b))
- **niivue:** serialize the slide plane + slide-space drawing in NVDocument (v8) ([136d49f](https://github.com/niivue/mono/commit/136d49f))
- **niivue:** draw on the slide in slide space, reusing the pen tools (both backends) ([ce389d1](https://github.com/niivue/mono/commit/ce389d1))
- **niivue:** camera-distance LOD for the slide plane (both backends) ([1ba9a5e](https://github.com/niivue/mono/commit/1ba9a5e))
- **niivue:** composite NVSlide plane with the volume render (both backends) ([bf259b1](https://github.com/niivue/mono/commit/bf259b1))
- **niivue:** render an NVSlide as a 3D plane in MNI152 space (slide3d demo) ([312264e](https://github.com/niivue/mono/commit/312264e))
- **niivue:** slide-plane 3D geometry foundation (leverages NVSlide) ([7cd79c7](https://github.com/niivue/mono/commit/7cd79c7))
- **niivue:** TIFF/SVS slide source for NVSlide (geotiff) ([28acb33](https://github.com/niivue/mono/commit/28acb33))
- **niivue:** DZI (DeepZoom) slide source on the adapter seam ([f626533](https://github.com/niivue/mono/commit/f626533))
- **niivue:** JPEG 2000 tile decoding for NVSlide (OpenJPEG WASM) ([22dd71a](https://github.com/niivue/mono/commit/22dd71a))
- **niivue:** pluggable tile-codec registry + JP2K manifest tagging ([27f43ca](https://github.com/niivue/mono/commit/27f43ca))
- **niivue:** fetch OpenSlide DICOM-WSI test data for NVSlide ([fc4169e](https://github.com/niivue/mono/commit/fc4169e))
- **niivue:** ensure-samples script to fetch demo data on demand ([2e32469](https://github.com/niivue/mono/commit/2e32469))
- **niivue:** bound + stabilize chunked OME-Zarr streaming in the range demo ([41658aa](https://github.com/niivue/mono/commit/41658aa))
- **niivue:** draggable HUD info panels in the range and slides examples ([4e97202](https://github.com/niivue/mono/commit/4e97202))
- **niivue:** self-contained DICOM-WSI range fetch script + slides source ([993a955](https://github.com/niivue/mono/commit/993a955))
- **niivue:** add pawpawsaurus OME-Zarr source with selectable levels to range demo ([ec7b61b](https://github.com/niivue/mono/commit/ec7b61b))
- **niivue:** port the chunk-streaming demo into the core examples (range.html) ([504bf4c](https://github.com/niivue/mono/commit/504bf4c))
- **niivue:** port the whole-slide tile viewer into the core examples (slides.html) ([a39059c](https://github.com/niivue/mono/commit/a39059c))
- **niivue:** NVSlide whole-slide-image tile viewer (WebGL2 + WebGPU); use it in the tiles demo ([c84440c](https://github.com/niivue/mono/commit/c84440c))

### Fixes

- **niivue:** drive range-demo HUD counts from chunkStreamStats ([9197dce](https://github.com/niivue/mono/commit/9197dce))
- **niivue:** cap range-demo HUD counts to the live plan ([1e06a34](https://github.com/niivue/mono/commit/1e06a34))
- **niivue:** don't serialize transient streamed volumes into NVDocuments ([39d23dc](https://github.com/niivue/mono/commit/39d23dc))
- **niivue:** correct range-demo zoom, HUD telemetry, and reload identity ([e294c5e](https://github.com/niivue/mono/commit/e294c5e))
- **niivue:** close chunked-volume identity and option-validation gaps ([e5fff30](https://github.com/niivue/mono/commit/e5fff30))
- **niivue:** clamp biased focus centre and default deviceLimit from host ([1d59f48](https://github.com/niivue/mono/commit/1d59f48))
- **niivue:** harden range demo streaming paths (review findings 5-10) ([b9338b4](https://github.com/niivue/mono/commit/b9338b4))
- **niivue:** harden core chunked-volume streaming (review findings 1-4) ([af24255](https://github.com/niivue/mono/commit/af24255))
- **niivue:** default the range-demo coarse floor to on ([f54a9f5](https://github.com/niivue/mono/commit/f54a9f5))
- treat zero-valued mesh layer vertices as transparent ([8ed3403](https://github.com/niivue/mono/commit/8ed3403))
- serve streaming demo assets remotely ([4379f6c](https://github.com/niivue/mono/commit/4379f6c))
- **niivue:** harden 3D SVG block drawing (clip index, oblique, normal) ([0c194f0](https://github.com/niivue/mono/commit/0c194f0))
- **niivue:** guard the 3D stroke on polygon area, not its bounding box ([68b0953](https://github.com/niivue/mono/commit/68b0953))
- **niivue:** settingEquals must not duck-type `length` ([0608eb6](https://github.com/niivue/mono/commit/0608eb6))
- **niivue:** commit a 3D vector stroke on pointercancel, reject 1-D strokes ([485a4b5](https://github.com/niivue/mono/commit/485a4b5))
- **niivue:** make the volume-load worker actually work (it never did) ([f2a0e3f](https://github.com/niivue/mono/commit/f2a0e3f))
- harden streaming budget and generated bindings ([577d052](https://github.com/niivue/mono/commit/577d052))
- **niivue:** drop slide3d's dangling stylesheet link (pre-existing 404) ([9a78660](https://github.com/niivue/mono/commit/9a78660))
- **niivue:** review fixes — exception-safe cleanup, SVG geometry + depth-filter ([6c90a2e](https://github.com/niivue/mono/commit/6c90a2e))
- **niivue:** 3D crosshair explode offset uses texture fraction, not scene fraction ([529a2b8](https://github.com/niivue/mono/commit/529a2b8))
- **niivue:** define raster-vs-vector edit-mode priority, stop failing silently ([b3ebd68](https://github.com/niivue/mono/commit/b3ebd68))
- **niivue:** SVG export covers every plane, and hardens untrusted fields ([0c71711](https://github.com/niivue/mono/commit/0c71711))
- **niivue:** never strand drag state when a stroke finalize throws ([e707b72](https://github.com/niivue/mono/commit/e707b72))
- **niivue:** review fixes — stroke sample cache, no-op undo, linkData invariant ([#4](https://github.com/niivue/mono/issues/4), [#5](https://github.com/niivue/mono/issues/5), [#3](https://github.com/niivue/mono/issues/3))
- **niivue:** review-pass fixes for the drawing/exploded-block work ([d59675a](https://github.com/niivue/mono/commit/d59675a))
- **niivue:** demo-hardening for the walkthrough (range H2, slides M3/M4) ([dceeec6](https://github.com/niivue/mono/commit/dceeec6))
- **niivue:** don't streak lines across block gaps in 3D exploded drawing ([6203304](https://github.com/niivue/mono/commit/6203304))
- render physio graph traces continuously ([133cf90](https://github.com/niivue/mono/commit/133cf90))
- **niivue:** clear isDragging on pointercancel so streaming can't stall ([9dfe282](https://github.com/niivue/mono/commit/9dfe282))
- refresh chunk gradients before frame requests ([88ef2c8](https://github.com/niivue/mono/commit/88ef2c8))
- **niivue:** load all blocks when switching the range demo to the render view ([cc93e9c](https://github.com/niivue/mono/commit/cc93e9c))
- **niivue:** gate the range demo's explode on load-settle to avoid a load-time stall ([ae729e3](https://github.com/niivue/mono/commit/ae729e3))
- **niivue:** map slide tiles to base by per-axis level scale (annotation drift) ([2a9ac60](https://github.com/niivue/mono/commit/2a9ac60))
- **niivue:** guard range demo reloads against races ([12421b1](https://github.com/niivue/mono/commit/12421b1))
- **niivue:** stop the "c" key from cycling the clip plane in the slide3d demo ([baf55aa](https://github.com/niivue/mono/commit/baf55aa))
- **niivue:** reset slide renderer texture cache on source switch (ghost tiles) ([58eadbc](https://github.com/niivue/mono/commit/58eadbc))
- **niivue:** hide the zoom focus box too when "blocks" is unchecked ([5bb144f](https://github.com/niivue/mono/commit/5bb144f))
- **niivue:** move the loaded-chunks strip off the 3D render in the range demo ([eafdb16](https://github.com/niivue/mono/commit/eafdb16))
- **niivue:** correctly diagnose Hamamatsu-2 (dicom-parser buffer overrun, not tiling) ([f5a3647](https://github.com/niivue/mono/commit/f5a3647))
- **niivue:** slides links need several clicks — stop capturing the pointer on press ([06e6475](https://github.com/niivue/mono/commit/06e6475))
- **niivue:** wire slide annotation draw + pickFrame into both view loops ([2eb537d](https://github.com/niivue/mono/commit/2eb537d))
- **niivue:** slide-plane lifecycle + decouple slide drawing + tests ([e7b3ea0](https://github.com/niivue/mono/commit/e7b3ea0))
- **niivue:** use uppercase LOD in slides demo label for codespell ([ef49231](https://github.com/niivue/mono/commit/ef49231))

### Performance

- **niivue:** throttle the range demo HUD off the render frame (smoother rotation) ([11ef84d](https://github.com/niivue/mono/commit/11ef84d))
- **niivue:** skip per-chunk gradient pass when unlit (faster chunked loading) ([7783f69](https://github.com/niivue/mono/commit/7783f69))
- **niivue:** pause chunked-volume streaming during drag (smoother rotate/pan) ([1f8bdc4](https://github.com/niivue/mono/commit/1f8bdc4))

### Thank You

- Chris Drake
- Claude Fable 5
- Claude Opus 4.8
- neurolabusc

## 1.0.0-rc.10 (2026-07-01)

### Features

- **niivue:** independent slice/render mesh shader + MRSI packaging, exports, and demo polish ([05778c5](https://github.com/niivue/mono/commit/05778c5))
- **niivue:** promote MRSI scene controller to core; retire nv-ext-mrs ([6d40058](https://github.com/niivue/mono/commit/6d40058))
- **niivue:** graphics-backend fallback + harden >2 GiB partial 4D loading ([#60](https://github.com/niivue/mono/issues/60))
- **niivue:** auto-cap 4D loads to the ArrayBuffer limit; clamp nFrame4D to data ([76cdbb6](https://github.com/niivue/mono/commit/76cdbb6))
- **niivue:** partial 4D load (limitFrames4D) via streaming gzip — avoids the 2 GiB cap ([8755b97](https://github.com/niivue/mono/commit/8755b97))
- **niivue:** renderPivotMM — orbit/zoom the 3D render about a world point ([47e50e0](https://github.com/niivue/mono/commit/47e50e0))
- **niivue:** centerRenderOnMM — rebase the 3D render origin on a world point ([89900d8](https://github.com/niivue/mono/commit/89900d8))
- **niivue:** true-ortho render zoom + tile-clipped focus boxes; multiplanar WYSIWYG clip ([407cbe6](https://github.com/niivue/mono/commit/407cbe6))
- **niivue:** WebGL2 multi-LOD render parity + correct mixed-size chunk ordering ([a827644](https://github.com/niivue/mono/commit/a827644))
- **niivue:** 2:1 balanced multi-LOD octree for smoother LOD transitions ([ec8eb69](https://github.com/niivue/mono/commit/ec8eb69))
- **niivue:** per-brick multi-LOD focus fixes, LOD debug boxes, in-place plan swap ([58e327d](https://github.com/niivue/mono/commit/58e327d))
- **niivue:** 3D crosshair tracks the exploded block ([6d6d764](https://github.com/niivue/mono/commit/6d6d764))
- **niivue:** focus-box overlay + explode-aware chunked depth-pick ([ae54f99](https://github.com/niivue/mono/commit/ae54f99))
- **niivue:** per-brick multi-LOD volumes + chunked depth-pick ([562f45a](https://github.com/niivue/mono/commit/562f45a))
- **niivue:** SLICE_TYPE.NONE - hide slices so the signal graph fills the canvas ([b6a7c3b](https://github.com/niivue/mono/commit/b6a7c3b))
- **niivue:** export nii2volume, writeVolume, makeLabelLut for extensions ([0b6fd4b](https://github.com/niivue/mono/commit/0b6fd4b))
- **niivue:** cross-fade streaming chunks in over the coarse floor (2D + 3D) ([58652d1](https://github.com/niivue/mono/commit/58652d1))
- **niivue:** coarse floor in the 3D render (no pop-in while streaming) ([6f20990](https://github.com/niivue/mono/commit/6f20990))
- **niivue:** smooth WSI deep-zoom level transitions via a coarse floor ([9cb5f32](https://github.com/niivue/mono/commit/9cb5f32))
- **niivue:** coarse LOD floor for smooth 2D deep-zoom streaming ([3c86c36](https://github.com/niivue/mono/commit/3c86c36))
- **niivue:** LOD-aware texture-to-texture resampler (resampleInto) ([d23aff7](https://github.com/niivue/mono/commit/d23aff7))
- **niivue:** clipPlaneOverlay to clip overlays with the base volume ([02f4281](https://github.com/niivue/mono/commit/02f4281))
- **niivue:** rebakeChunkedOverlays() for in-place overlay re-bake ([e3d4b88](https://github.com/niivue/mono/commit/e3d4b88))
- **niivue:** render streamed combined overlays on 2D slices ([2bf7d84](https://github.com/niivue/mono/commit/2bf7d84))
- **niivue:** streamed combined overlays on the base grid (strategy A) ([fdac690](https://github.com/niivue/mono/commit/fdac690))
- **niivue:** independent hi-res chunked overlay layer ([ef1b77d](https://github.com/niivue/mono/commit/ef1b77d))
- **niivue:** draw on exploded blocks with right-click, free left-drag for rotate ([793a061](https://github.com/niivue/mono/commit/793a061))
- **niivue:** draw directly on 3D exploded blocks ([2919265](https://github.com/niivue/mono/commit/2919265))
- **niivue:** incremental per-chunk drawing upload for large volumes ([3708476](https://github.com/niivue/mono/commit/3708476))
- **niivue:** cull clip-plane-hidden chunks from the streaming working set ([2794b17](https://github.com/niivue/mono/commit/2794b17))
- **niivue:** stream chunks center-first, spiralling outward ([2949c96](https://github.com/niivue/mono/commit/2949c96))
- **iiif-volumetric-demo:** stream chunked RGB in the wsi.html OSD viewer ([87a9cfc](https://github.com/niivue/mono/commit/87a9cfc))
- **niivue:** viewport-cull the 2D chunked-slice working set ([f7c0b95](https://github.com/niivue/mono/commit/f7c0b95))
- **iiif-volumetric-demo:** stream DICOM-WSI as chunked RGB in the streaming viewer ([eb1c0d9](https://github.com/niivue/mono/commit/eb1c0d9))
- **niivue:** support RGB/RGBA color in the chunked volume path ([894dfed](https://github.com/niivue/mono/commit/894dfed))
- **iiif-volumetric-demo:** smooth OpenSeadragon-style zoom for WSI viewer ([220f77f](https://github.com/niivue/mono/commit/220f77f))
- **iiif-volumetric-demo:** DICOM-WSI deep-zoom viewer (wsi.html) ([8431cfe](https://github.com/niivue/mono/commit/8431cfe))
- add scivis OME-Zarr fetcher and high-res streaming docs ([575d9a8](https://github.com/niivue/mono/commit/575d9a8))
- add aspect-aware OME-Zarr exploded blocks ([7a34939](https://github.com/niivue/mono/commit/7a34939))
- add exploded OME-Zarr chunk rendering ([59ba931](https://github.com/niivue/mono/commit/59ba931))
- **niivue:** Phase 3d demo chunk-budget control ([f5641b2](https://github.com/niivue/mono/commit/f5641b2))
- **niivue:** Phase 3d configurable chunk residency budget ([5a9fbec](https://github.com/niivue/mono/commit/5a9fbec))
- **niivue:** Phase 3d renderer wiring for chunk eviction ([57fddbf](https://github.com/niivue/mono/commit/57fddbf))
- **niivue:** Phase 3d LRU eviction in ChunkResidencyManager ([b6d2139](https://github.com/niivue/mono/commit/b6d2139))
- **niivue:** Phase 3c visibility-driven chunk working set ([2258910](https://github.com/niivue/mono/commit/2258910))
- **niivue:** Phase 3c on-demand chunk uploader and streaming pump ([c5b2828](https://github.com/niivue/mono/commit/c5b2828))
- **niivue:** Phase 3a-3c chunk residency manager and visibility math ([2a327df](https://github.com/niivue/mono/commit/2a327df))
- **niivue:** tiled rendering for volumes exceeding maxTextureDimension3D ([20f0cd0](https://github.com/niivue/mono/commit/20f0cd0))
- **niivue:** renderPan API, atomic loadVolumes swap, worker-based load ([b87f09b](https://github.com/niivue/mono/commit/b87f09b))
- **niivue:** port opts.instances and global3d tile space to WebGPU ([6f8e1d6](https://github.com/niivue/mono/commit/6f8e1d6))
- **niivue:** per-volume GPU texture cache for multi-instance scenes ([db2b2b8](https://github.com/niivue/mono/commit/db2b2b8))
- **niivue:** mirror niivuegpu pan/zoom + instancing ([ff25cb2](https://github.com/niivue/mono/commit/ff25cb2))
- **niivue:** expose volumeTransmittanceCutoff as renderer uniform ([af5117a](https://github.com/niivue/mono/commit/af5117a))

### Fixes

- **niivue:** persist urlImageData for detached-format deferred 4D reload ([#3](https://github.com/niivue/mono/issues/3), [#59](https://github.com/niivue/mono/issues/59), [#1](https://github.com/niivue/mono/issues/1), [#2](https://github.com/niivue/mono/issues/2))
- **niivue:** MRSI crosshair spectrum averages transients to match maps ([8cd8f08](https://github.com/niivue/mono/commit/8cd8f08))
- **niivue:** guard DOMException for non-browser runtimes ([#59](https://github.com/niivue/mono/issues/59))
- **niivue:** address Copilot review (overlay placement, File names, malformed headers) ([#60](https://github.com/niivue/mono/issues/60))
- **niivue:** audit round 8 — isBusy try/finally, deferred ownership guard, RGB partial gate ([#60](https://github.com/niivue/mono/issues/60))
- **niivue:** audit round 7 — deferred-reload conversion, graph/backend hardening ([#60](https://github.com/niivue/mono/issues/60))
- **niivue:** 4D-volume time-course graph fills the canvas on SLICE_TYPE.NONE ([#60](https://github.com/niivue/mono/issues/60))
- **niivue:** cap vox_offset for header read to MAX_HEADER_BYTES (64 KiB) ([798b5b1](https://github.com/niivue/mono/commit/798b5b1))
- **niivue:** address Copilot review (URL fragment ext, vox_offset, swiftshader caution) ([#60](https://github.com/niivue/mono/issues/60))
- **niivue:** robustness LOWs from the PR review ([1f8b79e](https://github.com/niivue/mono/commit/1f8b79e))
- **niivue:** don't composite a whole-volume overlay in the chunked 2D path (render M2) ([512fab1](https://github.com/niivue/mono/commit/512fab1))
- **niivue:** cull multi-LOD bricks per slice by voxel extent (chunking M3) ([fe8622f](https://github.com/niivue/mono/commit/fe8622f))
- **niivue:** average MRSI crosshair FID over transients ([82e672b](https://github.com/niivue/mono/commit/82e672b))
- **niivue:** wrap GL per-volume updateVolume in try/catch (WebGPU parity) ([a24519e](https://github.com/niivue/mono/commit/a24519e))
- **niivue:** backend-parity and graph-cache correctness fixes ([79b2b5a](https://github.com/niivue/mono/commit/79b2b5a))
- **niivue:** enforce maxBricks by coarsening the multi-LOD root grid ([2dc448e](https://github.com/niivue/mono/commit/2dc448e))
- **niivue:** guard chunk upload against a stale plan swap ([7f87f2b](https://github.com/niivue/mono/commit/7f87f2b))
- **niivue:** exact BSP back-to-front order for mixed-size chunks ([4695056](https://github.com/niivue/mono/commit/4695056))
- **niivue:** wire modulation placeholder into the chunked orient path ([01fd6df](https://github.com/niivue/mono/commit/01fd6df))
- **niivue:** drop unused import and sort exports after merge (lint) ([13addf6](https://github.com/niivue/mono/commit/13addf6))
- bypass linter for makeLabelLut re-export ([e4575ba](https://github.com/niivue/mono/commit/e4575ba))
- stop "missing image data" crash on rapid overlay-option changes ([9e83564](https://github.com/niivue/mono/commit/9e83564))
- **niivue:** land exploded-block drawing on the visible tissue, not air or clipped voxels ([b7064a1](https://github.com/niivue/mono/commit/b7064a1))
- **niivue:** don't draw on exploded blocks the clip plane has hidden ([089f1dd](https://github.com/niivue/mono/commit/089f1dd))
- **iiif-volumetric-demo:** correct WSI minimap + drag Y orientation ([eb93b6d](https://github.com/niivue/mono/commit/eb93b6d))
- **iiif-volumetric-demo:** smooth, drift-free WSI zoom/pan ([ce73b70](https://github.com/niivue/mono/commit/ce73b70))
- **niivue:** keep exploded chunks resident during rotation ([b223deb](https://github.com/niivue/mono/commit/b223deb))
- address codespell gate ([a0a4657](https://github.com/niivue/mono/commit/a0a4657))
- eliminate streamed volume seam artifacts ([8be40df](https://github.com/niivue/mono/commit/8be40df))
- stabilize streamed OME-Zarr chunk rendering ([90ed416](https://github.com/niivue/mono/commit/90ed416))
- smooth tiled volume rendering ([004f567](https://github.com/niivue/mono/commit/004f567))
- **niivue:** request adapter's max 3D texture limit on WebGPU ([042fdad](https://github.com/niivue/mono/commit/042fdad))
- **iiif-volumetric:** address PR #42 review ([#42](https://github.com/niivue/mono/issues/42))
- **niivue:** correct fan-out and hit-test for shared-canvas multi-instance ([052f4a5](https://github.com/niivue/mono/commit/052f4a5))

### Performance

- **niivue:** stream partial 4D image into one pre-sized buffer ([#60](https://github.com/niivue/mono/issues/60))
- route background volume through the orient-texture cache, cache matcap ([a4982d2](https://github.com/niivue/mono/commit/a4982d2))
- **niivue:** split residency budget between base and chunked overlay ([184f068](https://github.com/niivue/mono/commit/184f068))
- **niivue:** parallel-prefetch chunk source fetches ahead of upload ([b6480bd](https://github.com/niivue/mono/commit/b6480bd))
- **niivue:** time-budgeted round-robin chunk upload pump + stream stats ([edde445](https://github.com/niivue/mono/commit/edde445))

### Thank You

- Chris Drake
- Claude Opus 4.7
- Claude Opus 4.8
- Claude Opus 4.8 (1M context)
- Massny
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.9 (2026-06-12)

### Features

- **niivue:** trigger rug uses the measure-specific <name>_trigger column ([4558b8c](https://github.com/niivue/mono/commit/4558b8c))
- **niivue:** trigger rug at top of signal graph; address PR review + codespell ([f3d33f1](https://github.com/niivue/mono/commit/f3d33f1))
- **niivue:** signal-graph range/zoom interaction (auto-reset + reactive sync) ([#1](https://github.com/niivue/mono/issues/1), [#2](https://github.com/niivue/mono/issues/2))
- **niivue:** signal-graph pan/zoom, missing-data rug, long-physio demo ([fc8db6a](https://github.com/niivue/mono/commit/fc8db6a))
- **niivue:** modulate scalar and background volumes via setModulationImage ([fe0eaca](https://github.com/niivue/mono/commit/fe0eaca))
- **niivue:** add MRSI (MR spectroscopic imaging) support ([bf07b72](https://github.com/niivue/mono/commit/bf07b72))
- **niivue:** annotate signal graphs and add spectroscopy MRI/MRS/voxel demo ([0a68aee](https://github.com/niivue/mono/commit/0a68aee))
- **niivue:** volume+physio association, signal graph UX, audit fixes ([1361053](https://github.com/niivue/mono/commit/1361053))
- **niivue:** add Signal data class (physio + spectroscopy) ([a26b4b3](https://github.com/niivue/mono/commit/a26b4b3))
- **niivue:** bench:report — add fps head-to-head table ([8de6492](https://github.com/niivue/mono/commit/8de6492))
- **niivue:** bench:report — backend-specific tables, real-GPU only ([301794d](https://github.com/niivue/mono/commit/301794d))
- **niivue:** bench:report — self-contained HTML perf report (WebGPU + WebGL2) ([b5a17c7](https://github.com/niivue/mono/commit/b5a17c7))
- **niivue:** dual-backend bench (WebGPU + WebGL2) with GPU timer queries ([fde4c8f](https://github.com/niivue/mono/commit/fde4c8f))
- **niivue:** nv.perf API for per-frame interaction metrics ([876cb52](https://github.com/niivue/mono/commit/876cb52))
- **niivue:** replace CI perf gate with local bench:compare script ([7c6c322](https://github.com/niivue/mono/commit/7c6c322))
- **niivue:** perf gate — handle bootstrap (main predates infra) ([2fb4fae](https://github.com/niivue/mono/commit/2fb4fae))
- **niivue:** perf-regression CI gate (compare PR vs main) ([d92d018](https://github.com/niivue/mono/commit/d92d018))
- **niivue:** add Playwright bench runner ([e492b21](https://github.com/niivue/mono/commit/e492b21))
- **niivue:** add autorun mode to benchmark suite ([ea42a63](https://github.com/niivue/mono/commit/ea42a63))
- **niivue:** minimal perf example + benchmark guardrails ([cc38632](https://github.com/niivue/mono/commit/cc38632))
- **niivue:** gate perf instrumentation on __NIIVUE_PERF__ build flag ([df61452](https://github.com/niivue/mono/commit/df61452))
- **niivue:** port perf harness from niivuegpu ([b648895](https://github.com/niivue/mono/commit/b648895))

### Fixes

- **niivue:** audit round - per-series triggers, default trigger exclusion, doc restore ([d6725ad](https://github.com/niivue/mono/commit/d6725ad))
- **niivue:** audit round - MRS dwell sidecar-first, trigger guards, label, frame index ([5383dca](https://github.com/niivue/mono/commit/5383dca))
- **niivue:** restrict graph double-click reset to the zoom-out button; format sidecars ([8fa900f](https://github.com/niivue/mono/commit/8fa900f))
- **npy:** set trailing pixDims to 0 for NIfTI consistency ([ea071aa](https://github.com/niivue/mono/commit/ea071aa))
- **niivue:** 4D wheel scroll, frame-aware contrast, DPR-change resize ([a4ef65f](https://github.com/niivue/mono/commit/a4ef65f))
- **niivue:** address perf-harness review feedback ([5354456](https://github.com/niivue/mono/commit/5354456))

### Performance

- **niivue:** reduce bench variance + fix asymmetric fps comparison ([b1e0592](https://github.com/niivue/mono/commit/b1e0592))

### Thank You

- Chris Drake
- Claude Opus 4.7
- Claude Opus 4.7 (1M context)
- Claude Opus 4.8
- Claude Opus 4.8 (1M context)
- Matt McCormick @thewtex
- neurolabusc

## 1.0.0-rc.8 (2026-05-13)

### Features

- **niivue:** port legacy colormaps ([06902e0](https://github.com/niivue/mono/commit/06902e0))

### Fixes

- **niivue:** validate colormap channel bounds ([27b3882](https://github.com/niivue/mono/commit/27b3882))

### Thank You

- Taylor Hanayik @hanayik

## 1.0.0-rc.7 (2026-05-12)

### Fixes

- **niivue:** update README package reference ([9f1ffe0](https://github.com/niivue/mono/commit/9f1ffe0))

### Thank You

- Taylor Hanayik @hanayik

## 1.0.0-rc.6 (2026-05-12)

### Fixes

- **niivue:** correct package import examples ([7e4567c](https://github.com/niivue/mono/commit/7e4567c))

### Thank You

- Taylor Hanayik @hanayik

## 1.0.0-rc.5 (2026-05-12)

### Fixes

- **niivue:** sort imports after merge conflict resolution ([aa6a73d](https://github.com/niivue/mono/commit/aa6a73d))
- **niivue:** clean up overlay texture transitions ([a3b861f](https://github.com/niivue/mono/commit/a3b861f))
- address Copilot second-round PR review ([53651fb](https://github.com/niivue/mono/commit/53651fb))
- **niivue:** repair loadDeferred4DVolumes after limitFrames4D ([#28](https://github.com/niivue/mono/issues/28))
- **niivue:** address affine review feedback ([185c5f5](https://github.com/niivue/mono/commit/185c5f5))
- **niivue:** invalidate label colormap texture cache ([3808d90](https://github.com/niivue/mono/commit/3808d90))

### Performance

- **niivue:** cache affine overlay rebakes ([2717694](https://github.com/niivue/mono/commit/2717694))

### Thank You

- Claude Opus 4.7 (1M context)
- hanayik @hanayik
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.4 (2026-05-01)

### Features

- extract NiiVue <-> WKWebView bridge into reusable packages ([4a929a1](https://github.com/niivue/mono/commit/4a929a1))
- **nv-ext-dcm2niix:** add DICOM-to-NIfTI extension and demo ([04a3898](https://github.com/niivue/mono/commit/04a3898))

### Fixes

- **niivue:** extend default drawing colormap to 8 colors ([#8](https://github.com/niivue/mono/issues/8))
- **niivue:** tolerate VTK files missing the title line ([c4d9b49](https://github.com/niivue/mono/commit/c4d9b49))
- **ipyniivue:** suppress JupyterLab cell context menu on canvas right-click ([a58bd8c](https://github.com/niivue/mono/commit/a58bd8c))

### Thank You

- Claude Opus 4.7 (1M context)
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.3 (2026-04-27)

This was a version bump only for niivue to align it with other projects, there were no code changes.

## 1.0.0-rc.2 (2026-04-27)

### Features

- add vox.torso.html link to examples index page ([280c831](https://github.com/niivue/mono/commit/280c831))
- **niivue:** drawing matcap lighting and bench modularization ([d0e6e7f](https://github.com/niivue/mono/commit/d0e6e7f))
- **niivue:** drawing labels, loadDrawing fix, and render bench harness ([3334824](https://github.com/niivue/mono/commit/3334824))
- **medgfx:** add native macOS/iOS app with embedded NiiVue web view ([38d7a70](https://github.com/niivue/mono/commit/38d7a70))

### Fixes

- **niivue:** inline asset images as base64 data URIs in lib build ([#10](https://github.com/niivue/mono/issues/10))

### Thank You

- Claude Opus 4.7 (1M context)
- hanayik @hanayik
- neurolabusc
- Taylor Hanayik @hanayik

## 1.0.0-rc.1 (2026-04-22)

### 🚀 Features

- **niivue:** add custom layout support ([26f23c5](https://github.com/niivue/mono/commit/26f23c5))

### 🩹 Fixes

- **ci:** use bunx --bun to force Bun runtime for vite commands ([19e1df2](https://github.com/niivue/mono/commit/19e1df2))
- **ci:** use bunx for vite commands and resolve typecheck errors ([6e637db](https://github.com/niivue/mono/commit/6e637db))
- **niivue:** preserve aspect ratio in custom layout tiles ([aa418c8](https://github.com/niivue/mono/commit/aa418c8))
- **nv-react:** update to new niivue API and switch dev server to Vite ([5c90bc4](https://github.com/niivue/mono/commit/5c90bc4))
- **niivue:** resolve TypeScript strict null check errors across codebase ([f3936c3](https://github.com/niivue/mono/commit/f3936c3))

### ❤️ Thank You

- Taylor Hanayik @hanayik