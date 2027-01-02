# Feature Parity: New NiiVue vs Old NiiVue

- **Old NiiVue package**: `~/github/niivue/niivue/packages/niivue`
- **New NiiVue package**: `~/github/niivue/mono/packages/niivue`
- **Old features reference**: `~/github/niivue/niivue/DOCUMENTED_PUBLIC_FEATURES.md`

Tracking which features from the old `niivue` package exist in the new rewrite.

- ✅ = Present (API may differ)
- ❌ = Missing
- ⚠️ = Partial
- ⏳ = Implemented in an open PR (named), not yet on `main`
- Not planned = deliberately left out of 1.0 (reason in Notes)

*Updated: 2026-11-15*

---

## 1. Core Initialization & Lifecycle

| Feature | Status | Notes |
|---------|--------|-------|
| Constructor with options | ✅ | `new NiiVue(options)` |
| `attachTo(id)` / `attachToCanvas(canvas)` | ✅ | |
| WebGPU→WebGL2 init fallback + graphics-unavailable overlay | ✅ | `control/viewBoth.ts` retries WebGL2 when WebGPU `init()` throws (e.g. no GPU adapter); on all-backends-fail `control/canvasMessage.ts` overlays a DOM message with fixes (hardware accel / `#enable-unsafe-swiftshader`). Declined for a shared canvas |
| `cleanup()` | ✅ | Via `removeInteractionListeners` + resource cleanup |
| `setDefaults()` | ✅ | `await nv.resetSettings()`: every setting (scene and the eight config groups) to its built-in default and each volume windowed to its robust range; data, per-volume display and the host's `isDragDropEnabled` kept. Then set any options |

## 2. Volume Loading

| Feature | Status | Notes |
|---------|--------|-------|
| `loadVolumes(list)` | ✅ | |
| `addVolume(volume)` | ✅ | |
| `loadImages()` (mixed volumes+meshes) | ✅ | `loadImage` / `addImage`; `loadFiles(files, { add })` for local `File`s as a drop loads them |
| `loadFromUrl/File/ArrayBuffer` generic loaders | ✅ | Via `useLoader` plugin system |
| DICOM loading | ✅ | Convert in the browser with `@niivue/dcm2niix` (WASM), then load the NIfTI |
| `loadDeferred4DVolumes()` | ✅ | |
| Partial 4D load (`limitFrames4D` option) | ✅ | NIfTI, MGH/MGZ and AFNI stream the header and first N frames from one read (`DecompressionStream` for gzip, `Blob.slice` for a local file). Without a limit, loads every frame, or those that fit in 1.9 GB when the browser cannot allocate them all. |
| 4D frames on demand (`isLazy4D`, `urlIndex` options) | ✅ | New. NIfTI, gzipped or not: reads each frame with Range requests when `setFrame4D` shows it |
| Request `headers` option | ✅ | `fetchImpl` on the volume options: a `fetch` replacement run on the page |
| `getZarrVolume()` / Zarr format | ✅ | `@niivue/nv-ext-tile/zarr`: OME-Zarr multiscale stores via `loadOmeZarrVolumes` / `fetchOmeZarr` (whole level) and `streamOmeZarr` / `fetchOmeZarrChunkedSource` (streamed chunks); see `packages/nv-ext-tile/notes/ome-zarr-format.md` |
| `NVImage` static loaders (`loadFromUrl/File/Base64`) | ✅ | Through the controller: `loadVolumes`/`addVolume` take a URL or `File` (`loadFiles` for dropped files). `NVImage` is plain data, not a class |

## 3. Mesh Loading

| Feature | Status | Notes |
|---------|--------|-------|
| `loadMeshes(list)` | ✅ | |
| `addMesh(mesh)` | ✅ | |
| `addMeshLayer()` / `removeMeshLayer()` | ✅ | |
| `NVMesh` static loaders | ✅ | Through the controller: `loadMeshes`/`addMesh` take a URL or `File`. `NVMesh` is plain data, not a class |

## 4. Connectome & Tractography

| Feature | Status | Notes |
|---------|--------|-------|
| Load connectome (via mesh loading) | ✅ | JCON format reader + `setConnectomeOptions` |
| `loadFreeSurferConnectome` | ✅ | `loadMeshes([{ url: 'points.json' }])`: a FreeSurfer pointset (`data_type: 'fs_pointset'`) reads as a node-only connectome, by content (a JCON in `.json` also reads); dropped files through `loadFiles`. No separate method |
| Tractography: TCK, TRK, TRX, TT | ✅ | |
| Tractography: VTK lines | ✅ | |
| Tractography: TSF scalars | ✅ | |
| Tractography: AFNI .niml.tract | ✅ | Binary little/big endian; bundle IDs as `dps:tract` |

## 5. Document Loading/Saving

| Feature | Status | Notes |
|---------|--------|-------|
| `loadDocument()` / `loadDocumentFromUrl()` | ✅ | `loadDocument(source)` |
| `saveDocument()` | ✅ | Gzips the CBOR `.nvd` by default (`.json` stays plain text); `loadDocument` gunzips any gzipped document |
| `saveScene()` | ✅ | 0.x saved a screenshot: `saveBitmap()`. Scene documents: `saveDocument()` (NVD) |
| `saveHTML()` / `generateHTML()` | ✅ | `@niivue/nv-ext-save-html` extension package |
| `json()` — serialize state | ✅ | `serializeDocument()` returns a `Uint8Array` (CBOR by default) |
| `document.customData` | ✅ | `nv.customData`: any JSON value, saved in CBOR and JSON documents and restored by `loadDocument` (a document without it clears it); `convert:legacy` keeps the classic string. MCP: `get_custom_data` / `set_custom_data`. Demo: `examples/document.copy.html` |
| JSON document (export + import) | ✅ (new) | `serializeDocument({ format: 'json' })` / `saveDocument('x.json')` writes a human-readable/portable JSON NVD (typed arrays base64-tagged); `loadDocument` sniffs JSON vs CBOR and reads either. Same document structure as the CBOR `.nvd`. `documentJson.ts`. |
| Import classic-NiiVue (legacy) JSON `.nvd` | ✅ via converter | Offline converter (`bun run convert:legacy <in> <out.nvd\|.json>`, `documentLegacy.ts`): maps the classic `opts`/`sceneData`/`imageOptionsArray`/`meshesString` to our format, LINKING volumes/meshes by their URL (embedded base64 blobs are not decoded — the URLs must be reachable). Not a runtime loader; a one-shot translation to a new-format document. |
| Sparse SETTINGS (omit defaults; fill on load) | ✅ (new) | v9: `serialize()` omits any setting equal to its default (all 8 config groups). On load a specified setting always wins; an omitted setting is filled per a **fill policy** — DEFAULT resets it to its built-in default (a document is a complete scene), `'current'` keeps the instance value. Save control: `nv.settingsSavePolicy` (`neverSave`/`alwaysSave`); load control: `nv.settingsFillPolicy` / `loadDocument(src, { fill })` (group or `'group.key'`). Crosshair persistence = `{ 'scene.crosshairPos': 'current' }`. `documentSettings.ts` (`sparsifyGroup`/`fillGroup`). A mono addition. |
| Sparse / dataless document (link volumes and meshes by URL) | ✅ | `serializeDocument({ linkData: true })` (or `saveDocument(name, { linkData: true })`) emits a document that references each volume and mesh by `url` instead of embedding its bytes; one with no linkable URL (drag-drop, `blob:`/`data:`), or whose URL would reload differently (an explicit `urlImageData` other than the first sibling, a rename that hides the format), still embeds so it always round-trips. `linkUrl` rewrites each linked URL (e.g. to a bundle id that `loadDocument`'s `resolveUrl` maps back) or returns `null` to embed. `resolveUrl` may return a `File`, or a promise. A linked mesh keeps its layer values and connectome options embedded; tracts always embed (scalars merged from separate TSF/TXT files at load are not recorded). Verified: a linked mni152 doc is ~1 KB vs ~11 MB embedded. |
| Hydrate linked volumes on load | ✅ | `prepareVolume`'s `else if (v.url)` branch fetches from the URL when embedded `data` is absent (pre-existing), so a linked document rehydrates on open — verified end-to-end with `linkData` saves. |

## 6. Volume Management

| Feature | Status | Notes |
|---------|--------|-------|
| Remove volume (by index) | ✅ | Via `model.removeVolume(index)` |
| `removeAllVolumes()` | ✅ | |
| `removeVolumeByUrl()` | Not planned | Index-based API: `removeVolume(nv.volumes.findIndex((v) => v.url === url))`. No URL identity contract |
| `moveVolumeUp/Down/ToTop/ToBottom` | ✅ | Index-based API on controller |
| `setVolume()` — update volume properties | ✅ | `setVolume(idx, options)` |
| `setOpacity(volIdx, opacity)` | ✅ | Via `setVolume` |
| `cloneVolume()` | Not planned | No clone API for 1.0 |
| `getVolumeIndexByID` / `getOverlayIndexByID` | Not planned | `nv.volumes.findIndex((v) => v.id === id)` |
| `volumes` property | ✅ | Via `model.volumes` |

## 7. Mesh Management

| Feature | Status | Notes |
|---------|--------|-------|
| `removeMesh(idx)` | ✅ | |
| `removeMeshByUrl()` | Not planned | Index-based API: `removeMesh(nv.meshes.findIndex((m) => m.url === url))` |
| `setMesh()` — update properties | ✅ | |
| `setMeshLayerProperty()` | ✅ | |
| `meshThicknessOn2D` | ✅ | Property getter/setter |
| `getMeshIndexByID()` | Not planned | `nv.meshes.findIndex((m) => m.id === id)` |
| `reverseFaces()` | Not planned | Not planned for 1.0 (scope decision) |
| `meshes` property | ✅ | Via `model.meshes` |

## 8. Colormaps

| Feature | Status | Notes |
|---------|--------|-------|
| List available colormaps | ✅ | Via `NVCmaps` |
| `setColormap` (via `setVolume`) | ✅ | |
| `setColormapNegative` / negative colormap option | ✅ | Via `colormapNegative` in volume, mesh layer, tract, and connectome options; API differs from old setter |
| `addColormap(name, cmap)` | ✅ | |
| `addColormapFromUrl()` | ✅ | |
| `setColormapLabel` / `setColormapLabelFromUrl` | ✅ | Replaced (issue #69): register a table with `addColormap`/`addColormapFromUrl` (a `labels` array makes it a label map) and select it with `setVolume({ colormap })`. NIFTI_INTENT_LABEL volumes default to the generated `Random` palette, as old NiiVue drew labels without a call |
| `colormapInvert` | ✅ | Per-volume `isColormapInverted` (also a load/`setVolume` option); reverses the LUT where it is built, so 2D slices, the ray-march, and the colorbar all follow. Mesh layers already had `isColormapInverted` |
| `setDrawColormap` | ✅ | `drawColormap` property |
| Custom colormap format `{R,G,B,A,I}` | ✅ | |
| Colormap-specified display window (`min`/`max`, e.g. `ct_bones` 180..600 HU) | ✅ | Applied when a URL or streamed load names the colormap, and by `setVolume` when the colormap changes; a given bound wins, the map fills the other (#395). Also returned by `lookupColorMap(name)` |

## 9. Display Options

| Feature | Status | Notes |
|---------|--------|-------|
| Crosshair: width, color, gap | ✅ | Properties |
| Background/font color | ✅ | Properties |
| Font scale | ✅ | `fontScale` property |
| Colorbar visibility | ✅ | `isColorbarVisible` |
| Ruler visibility | ✅ | `isRulerVisible` (2D tiles, mosaic render tiles; not `global3d`, whose camera is perspective); `rulerUnits` fixes the unit |
| Orient cube visibility | ✅ | `isOrientCubeVisible` (3D render). New: `sliceCompassSize` adds a compass to each 2D slice, off (0) by default |
| 3D crosshair visibility | ✅ | `is3DCrosshairVisible`, render tiles only, as 0.x. Arms a volume render or mesh hides are redrawn at 15% opacity, as 0.x (`hiddenArmAlpha`) |
| Radiological convention | ✅ | `isRadiological` |
| Sagittal nose left (`sagittalNoseLeft`) | ✅ | `isSagittalNoseLeft`, independent of `isRadiological` as in the old package. Default `null` follows `isRadiological` (radiological: nose left), so unset scenes and documents render as before; `true`/`false` override. Classic NVD `opts.sagittalNoseLeft` is mapped |
| 2D rotate / flip | ✅ | New (not in the old package; for OHIF viewport rotate/flip): `rotation2D`, `isFlipped2DHorizontal`, `isFlipped2DVertical`. `rotate2D(quarterTurns)` / `flip2D(axis)` act on screen. Slice tiles only, both backends; labels, ruler and picking follow |
| Nearest interpolation | ✅ | `volumeIsNearestInterpolation`, or per volume `isNearestInterpolation`. Otherwise continuous overlays are resliced onto the background grid trilinearly, labels and RGB by nearest voxel |
| Multiplanar equal size | ✅ | `isEqualSize` |
| Mosaic string | ✅ | `mosaicString` property |
| Drag mode | ✅ | `primaryDragMode` / `secondaryDragMode` / `middleDragMode` |
| Drawing enabled | ✅ | `drawIsEnabled` |
| Pen value/size/fill | ✅ | Properties |
| Selection box color | ✅ | Property |
| Show bounds border | ✅ | `showBoundsBorder` with `boundsBorderColor`/`boundsBorderThickness` draws the border of a sub-canvas instance (`setBounds`), both backends |

## 10. View/Layout Control

| Feature | Status | Notes |
|---------|--------|-------|
| `sliceType` (axial/coronal/sagittal/multiplanar/render) | ✅ | Property |
| `multiplanarType` (auto/column/grid/row) | ✅ | Property |
| View mode hotkey (V cycles slice type) | ✅ | `isViewModeHotKeyEnabled` (off by default; old was on). Key fixed to V, not configurable like `viewModeHotKey`. Like 0.6, all hotkeys act only on the viewer under the pointer |
| `setCustomLayout` / `clearCustomLayout` / `getCustomLayout` | ✅ | `customLayout` property + `clearCustomLayout()` |
| `heroFraction` / `heroSliceType` / `heroPosition` | ✅ | Properties |
| Mosaic view | ✅ | `mosaicString` property |
| `setBounds()` | ✅ | |
| `clearBounds()` | ✅ | Equivalent to `setBounds([0, 0, 1, 1])` |
| Orientation text visible | ✅ | `isOrientationTextVisible` |
| Corner orientation text | ✅ | `orientationTextPosition = 'corner'` (default `'edges'`): one label, left letter then top letter (e.g. `RS`), at each 2D tile's top-left corner, on both backends. Follows `isRadiological` and `isSagittalNoseLeft`; obeys `isOrientationTextVisible` and the mosaic `L` tag like edge labels. Classic NVD `opts.isCornerOrientationText` is mapped. Demo: `examples/layout.html` |
| Show all orientation markers | Not planned | Not planned for 1.0 (scope decision) |
| Tile margin/padding | ✅ | `tileMargin` |
| Reserved canvas strip for in-canvas controls | ✅ | New, no old-package equivalent: `layoutInset` ([left, top, right, bottom] CSS px); overlays keep the whole canvas |
| HiDPI/retina support | ✅ | Built-in |
| Multi-instance scenes (`opts.instances`, `setInstances`) | ✅ | Per-tile `volumeId` / `bounds`; the canvas viewport (`setViewport`) pans and zooms all tiles together. Supported on both WebGL2 and WebGPU backends. |
| Shared-camera 3D space (`tile.space === 'global3d'`, `globalCamera`, `setGlobalCamera`) | ✅ | One camera spans every tile so adjacent volumes line up in world space. Supported on both backends; WebGPU uses a per-volume texture cache to keep multi-volume draws cheap. |

## 11. Navigation & Crosshair

| Feature | Status | Notes |
|---------|--------|-------|
| `moveCrosshairInVox(dx,dy,dz)` | ✅ | |
| `pan2Dxyzmm` | ✅ | Property |
| `crosshairPos` | ✅ | Property. Scene fraction, [0,1] per axis across the scene bounding box (not mm); stored as given, no snapping or clamping. Same units as `NiiVueOptions.crosshairPos` and `vox2frac()` |
| `setCrosshairPos(mm)` / `getCrosshairPos()` | ✅ | RAS world millimetres. `setCrosshairPos` snaps to the nearest background-volume voxel centre when `isSnapToVoxelCenters` is true, then clamps to the scene bounding box. 0.6x `nv.scene.crosshairPos = nv.mm2frac(mm)` -> `nv.setCrosshairPos(mm)`; 0.6x `nv.frac2mm(nv.scene.crosshairPos)` -> `nv.getCrosshairPos()`. `AnimationTarget.crosshairMM` is also in mm. See `notes/api.md` (Crosshair units) |
| World-space 2D slices (`isSliceMM: true`) | ✅ | `sliceAlignment = 'world'`, the default: slices are viewed along the world (mm) axes, so voxels of a sheared or oblique image can appear rhomboidal |
| Image-space 2D slices (`isSliceMM: false`, `isPositionInMM`) | ⚠️ | `sliceAlignment = 'image'` lines slices up with the voxel grid, so sheared voxels are rectangles. Like 0.6x, but not pixel-identical. Meshes, tracts and annotations are straightened with the volume. `convert:legacy` maps `isSliceMM` (missing means `false`). `isPositionInMM` was vestigial and is removed. New rectangle, ellipse and circle annotations cannot be drawn on image-space slices yet. 0.6x demo: https://niivue.com/demos/features/worldspace.html |

## 12. 3D Rendering

| Feature | Status | Notes |
|---------|--------|-------|
| Azimuth/elevation | ✅ | Properties |
| Volume illumination | ✅ | `volumeIllumination`; matcap shading is applied to the background, overlay, and drawing passes |
| Gradient opacity | ✅ | `volumeGradientOpacity` (both backends). Modulates the background pass alpha by the precomputed gradient magnitude, `a *= magnitude ^ (amount * 8)`, so homogeneous interior fades and edges survive. The old package indexes a 192-entry LUT of exactly that power function; this evaluates it analytically, so there is no buffer to upload and 0 is a no-op by construction. Demo: `examples/vox.gradopacity.html` |
| Silhouette enhancement | ✅ | `volumeSilhouette` (both backends). The Fresnel companion to gradient opacity: `a *= (1 - abs(dot(normal, rayDir))) ^ amount`, plus a hard cull where `abs(dot) > 1 - amount`, fading material whose normal faces the camera and leaving the rim. Old-package equivalent is the second argument of `setGradientOpacity` |
| Layer gradient estimator | ✅ | `volumeLayerGradientMode` (both backends). Selects the in-shader normal estimator for the overlay/drawing passes, which carry no precomputed gradient texture: central difference (legacy), Gaussian blob, or the old package's 8-corner Sobel. No old-package equivalent — it only had the central difference. Demo: `examples/vox.blobgrad.html` |
| Layer depth fade | ✅ | `volumeLayerDepthFade` (both backends, COMPOSITE only), [0, 1]. Scales how much a layer fades with depth behind the background surface. Default 1 hides a layer half the volume deep; 0.69 matches the old package to that depth |
| Custom gradient texture | Not planned | No `setCustomGradientTexture` / `getGradientTextureData`: 1.0 renders through paired WGSL/GLSL paths and its rendering settings |
| MatCap texture | ✅ | `loadMatcap()` / `volumeMatcap`. A document saves a matcap from `opts.matcaps` by name and resolves it against the loading instance's `matcaps` (an older saved path to a built-in in `assets/matcaps/` by its file name; an unknown bare name loads as the instance default; any other URL is kept). A document that sets no matcap leaves the current one. An image that fails to load draws the default matcap, then white, instead of blanking the volume |
| Maximum-intensity projection | ✅ | `volumeRenderMode = VOLUME_RENDER_MODE.MAXIMUM` (both backends). Not the old `setAdditiveBlend` API — the ray-march combines samples with a component-wise max instead of OVER, and it applies to every volume pass (base, overlay, PAQD, drawing) |
| Orthogonal slices in the 3D render | ✅ | `volumeRenderMode = VOLUME_RENDER_MODE.SLICES` (both backends). The old package reached the same view through a negative `setVolumeRenderIllumination` (`fragRenderSliceShader`, niivue issue 679); this is an explicit enum member. Two deliberate differences: the up-to-three plane hits are COMPOSITED front to back rather than only the nearest one being drawn, and overlays, PAQD and the drawing are sampled ON the planes rather than ray-marched volumetrically over them — which is what keeps it at three samples per ray with layers loaded. Whether a plane is a solid slab or a cutout follows `volumeIsAlphaClipDark`, exactly as the 2D tiles do: off (the default) air is painted and the nearest plane wins, which is what 0.6 always drew; on, only tissue is drawn and the planes behind show through. Clip planes are ignored, as in 0.6. Demo: `examples/rendermode.html`. Follow-ups: overlay outlines, drawing rim opacity, V1 fiber lines, `volumeIsColormapAlphaOn2D`, tricubic sampling on the planes |
| Cinematic rendering | ✅ | New, no old-package equivalent: `volumeRenderMode = VOLUME_RENDER_MODE.CINEMATIC` with `volumeCinematic` settings (both backends; WebGL2 needs `EXT_color_buffer_float`, else COMPOSITE with one warning). Progressive path tracing (2D transfer function from the volume's colormap or `volumeCinematic.colormap`, soft shadows, ambient occlusion (optional `isStochasticLighting`: one shadow/AO sample per ray per frame), label materials from a same-grid label volume or the drawing, or standard statistical overlays: classic overlay texture, colormaps/thresholds/opacity, depth-aware unlit march, `clipPlaneOverlay`, gamma, per-voxel opacity correction; drawn even when the background is hidden; a negative `clipPlaneColor` alpha tints the cut face, a positive one, the classic translucent sheet, is not drawn); meshes composite by depth. PAQD atlases draw with either. Not drawn: overlays mixed with a label volume, streamed overlays, channel stacks, and a drawing with a visible overlay or label volume (one warning; 2D tiles still show it); a streamed background is traced only under a `'slices'` budget plan (its whole-volume floor, without overlays), else it and RGB/RGBA backgrounds fall back to COMPOSITE. Demo: `examples/cinematic.html` |
| Gamma correction | ✅ | `gamma` property (both backends), applied to the 3D ray-march AND the 2D slice tiles. Scope differs from the old package: the shaders raise the classified RGB to `1/gamma` at draw time (alpha untouched, so `gamma > 1` brightens) instead of baking the exponent into the colormap LUT, so a slider retunes a streaming volume with no re-upload. It reaches intensity-derived layers only (background + colormapped overlay); categorical label colour (the drawing layer, PAQD) and V1 fiber directions are left alone |
| Volume alpha shader | ✅ | `volumeAlphaShader` |

## 13. Clip Planes

| Feature | Status | Notes |
|---------|--------|-------|
| Clip plane color | ✅ | `clipPlaneColor` property |
| Clip plane cutaway | ✅ | `isClipPlaneCutaway` property |
| `setClipPlane` / `setClipPlanes` (up to 6) | ✅ | `setClipPlane`, `setClipPlanes`, `setClipPlaneDepthAziElev` |
| Keyboard/mouse clip plane interaction | ✅ | `C` cycles the active plane through presets, as 0.x. With `renderDragMode = 'clipPlane'` a drag turns the plane and the wheel or a pinch moves its depth; otherwise they move the camera (0.x moved a visible plane with the wheel and a right drag). The next plane is `A` (0.x `P`), and the keys are fixed (0.x `clipPlaneHotKey`/`cycleClipPlaneHotKey` were configurable). The keys, and H/J/K/L and Ctrl+U/D, need `isKeyboardShortcutEnabled` (off by default; 0.x was on) |

## 14. Drawing & Segmentation

| Feature | Status | Notes |
|---------|--------|-------|
| Drawing enabled toggle | ✅ | `drawIsEnabled` |
| Pen value / size / fill | ✅ | Properties |
| Draw opacity | ✅ | `drawOpacity` |
| Create empty drawing | ✅ | Via `drawingVolume` setter |
| Load drawing | ✅ | `loadDrawing()` |
| Close/discard drawing | ✅ | `closeDrawing()` |
| Draw undo | ✅ | `drawUndoBitmaps` ring; `drawRedo()` steps forward through it (new) |
| Paint bucket | ✅ (new) | `drawTool = 'bucket'` / `drawBucketFill(mm, sliceType)`: scanline fill of the clicked label's connected region, 2D or 3D |
| Save drawing | ✅ | `saveDrawing()` |
| `drawGrowCut()` — GPU grow-cut segmentation | Not planned | Not planned for 1.0 (scope decision) |
| `drawOtsu()` — Otsu thresholding | ✅ | `@niivue/nv-ext-image-processing` exports `otsu`; API is a volume transform rather than legacy drawing method |
| `drawingBinaryDilationWithSeed()` | Not planned | Not planned for 1.0 (scope decision) |
| `findDrawingBoundarySlices()` | ✅ | `@niivue/nv-ext-drawing` package |
| `interpolateMaskSlices()` | ✅ | `@niivue/nv-ext-drawing` package |
| Click-to-segment (magic wand) | ✅ | Built into the core drawing (`drawTool = 'wand'` + `drawClickToSegmentTolerance`): a 2D-slice click or a 3D exploded-block right-click grows a region of intensity-similar voxels (`magicWand3D`). `drawClickToSegmentIs2D` (default on) confines a slice click to its plane; off grows the whole connected 3D structure (the block right-click is always 3D). Also available worker-side via `@niivue/nv-ext-drawing` (`magicWand`, `magicWandFromBitmap`, `MagicWandShared`) |
| Draw rim opacity | ✅ | `drawRimOpacity` |
| 2D slice drawing methods (pen point, drag stroke, filled polygon, eraser) | ✅ | Left-drag on any slice; `drawPenFilled` flood-fills a closed loop |
| 3D drawing on exploded blocks (render tile) | ✅ | New in the rewrite (old NiiVue drew on 2D slices only): right-button pen/eraser stroke, 3D flood fill, and magic-wand click-to-segment directly on exploded chunked blocks, on both backends. Demo `vox.draw.explode.html` |
| Export drawing slice as SVG | ✅ | `drawingToSVG(sliceType?, sliceIndex?)` traces the current slice's painted voxels into run-length `<rect>`s per label color (sized in voxels). Mirrors the slide vector layer's `toSVG` for volume drawings |
| Vector annotation drawing + SVG export | ✅ | The core annotation layer draws freehand vector polygons on slices (`annotationTool`, `annotationIsEnabled`); `annotationsToSVG(sliceType?, slicePosition?)` serializes them to `<path>`s in slice mm coordinates. Shapes can also be drawn **directly on the 3D exploded blocks** (right-drag on the render picks block points, fit to the best plane) and render explode-aware. Demos: `annotations.html` (vector tools); `vox.draw.explode.html` ("Vector (SVG)" tool with SVG export) |

## 15. Image Processing

| Feature | Status | Notes |
|---------|--------|-------|
| `removeHaze()` — dehaze/bias correction | ✅ | `@niivue/nv-ext-image-processing` exports `removeHaze` volume transform |
| `binarize()` | ✅ | `@niivue/niimath`: `niimath.image(file).args(['-abs', '-bin'])` masks nonzero voxels (`-bin` alone keeps only positive). niimath works on calibrated values where 0.x tested stored samples. Connected-label returns component IDs instead |
| `conform()` — 1mm isotropic | ✅ | Volume transform |
| `createConnectedLabelImage()` | ✅ | Volume transform |
| `setModulationImage()` | ✅ | Scalar overlays/background: RGB + alpha via GPU prepass (both backends), `examples/vox.modulate.scalar.html`. RGB/RGBA (V1) volumes: RGB only (alpha preserved for sign bits). `modulationImage` + `modulateAlpha` persisted to NVD. Backend parity verified manually (no Playwright). |
| `isAlphaClipDark` | ✅ | `volumeIsAlphaClipDark` |
| `setAtlasOutline()` | ✅ | `setAtlasOutline(outline, volumeIndex?)`; per-volume `atlasOutline` is the neighbour probe distance in the atlas's own voxels. Baked in the orient prepass on both backends. Not applied on the chunked path (a chunk's probes would read the neighbouring tile's edge) |
| `overlayOutlineWidth` | ✅ | `volumeOutlineWidth`. The band lies wholly outside the supra-threshold voxels and every such voxel is outlined; the old package started it half a voxel further in, at the voxel centres, so its width 1 reaches as far as 0.5 here |

## 16. Statistical Thresholding

| Feature | Status | Notes |
|---------|--------|-------|
| `cal_min` / `cal_max` | ✅ | Via `setVolume` / `recalculateCalMinMax` |
| Negative thresholds (`cal_minNeg` / `cal_maxNeg`) | ✅ | Supported on volume and mesh layer options |
| `colormapType` threshold modes | ✅ | Per-volume `colormapType` (`COLORMAP_TYPE`), baked by the orient prepass on both backends, serialized in NVD |
| Colormap alpha on 2D slices | ✅ (new) | `volumeIsColormapAlphaOn2D` (default **off**). 2D slices historically replaced the background volume's baked colormap alpha with the flat volume opacity, so a palette carrying structure in alpha (constant RGB, ramped A) rendered as a flat wash and `colormapType`'s below-threshold fade was invisible on the background; the 3D ray-march has always used it. Off by default because many built-in colormaps ramp alpha and would gain a 2D fade they never had. Overlays are unaffected (their alpha is baked + blended already). A mono addition. |

## 17. Measurements

| Feature | Status | Notes |
|---------|--------|-------|
| Distance measurement | ✅ | `NVMeasurement` view component |
| `clearMeasurements()` | ✅ | Measurements are `measureLine` annotations: `removeAnnotations` the ones to drop |
| Angle measurements | ✅ | `DRAG_MODE.angle` adds a `measureAngle` annotation |
| `clearAngles()` | ✅ | `removeAnnotations` the `measureAngle` annotations |
| `getDescriptives()` — ROI statistics | ✅ | `getDescriptives({ volumeIndex, masks, isDrawingMask, drawPenValues })`; a mask is a volume index (non-zero voxels) or `{ index, values }` (only those calibrated label values, e.g. one atlas region); calibrated values, non-finite voxels excluded; masks and the drawing may be on another voxel grid (looked up at each target voxel, nearest neighbour); `null` on an empty label list; `minMM` / `maxMM` locate the extremes |

## 18. Registration / Affine Transforms

| Feature | Status | Notes |
|---------|--------|-------|
| `getVolumeAffine` / `setVolumeAffine` | ✅ | Public controller methods; async setters update render state |
| `applyVolumeTransform` | ✅ | Applies translation/rotation/scale in world space |
| `resetVolumeAffine` | ✅ | Restores the affine captured at volume load |
| Affine utilities (`copyAffine`, `multiplyAffine`, etc.) | ✅ | Implemented in `NVTransforms`; public API is controller-first |

## 19. 4D Volumes (Timeseries)

| Feature | Status | Notes |
|---------|--------|-------|
| `setFrame4D(vol, frame)` | ✅ | `isFrameHotKeyEnabled` enables left/right arrow stepping |
| Graph display for 4D | ✅ | `isGraphVisible`, `graphPosition` (right or multiplanar tile), `graphNormalizeValues`, `graphIsRangeCalMinMax` |
| Large/partial 4D volumes (>2 GiB) | ✅ | `limitFrames4D` supports local and remote NIfTI, MGH/MGZ and AFNI files, gzipped or not. Use `loadDeferred4DVolumes` to fetch the rest when they fit. See §2 |

## 20. Synchronization

| Feature | Status | Notes |
|---------|--------|-------|
| `broadcastTo(instances)` | ✅ | |

## 21. Events

| Feature | Status | Notes |
|---------|--------|-------|
| EventTarget API (`addEventListener` / `removeEventListener`) | ✅ | Typed overloads |
| `volumeLoaded` / `meshLoaded` | ✅ | |
| `volumeRemoved` / `meshRemoved` | ✅ | |
| `volumeUpdated` / `meshUpdated` | ✅ | |
| `azimuthElevationChange` | ✅ | |
| `clipPlaneChange` | ✅ | |
| `sliceTypeChange` | ✅ | |
| `frameChange` | ✅ | |
| `drawingChanged` / `drawingEnabled` | ✅ | |
| `penValueChanged` | ✅ | |
| `pointerUp` / `doubleClick` | ✅ | Both carry `hit`, the tile under the pointer |
| `canvasResize` | ✅ | |
| `propertyChange` | ✅ | Typed `change` event with `{ property, value }` |
| `locationChange` / `intensityChange` | ✅ | `locationChange`; window changes emit `volumeUpdated` with `calMin`/`calMax`, from `setVolume`, the windowing drag and the contrast box (`NvSceneController` also emits `intensityChanged`) |
| `dragRelease` | ✅ | |
| `clickToSegment` event | ✅ | Fires after a magic-wand fill with the seed voxel, pen value, voxel count, `mm3`/`mL`, and whether the grow hit the voxel cap or was confined to one slice |
| `measurementCompleted` / `angleCompleted` | ✅ | `annotationChanged` (action `draw`) with the new `measureLine` / `measureAngle` |
| `documentLoaded` | ✅ | |
| `volumeOrderChanged` | ✅ | |
| `customMeshShaderAdded` / `meshShaderChanged` | Not planned | No custom mesh shaders in 1.0 |
| Legacy callback properties | ✅ | Events (`addEventListener`) replace the callback properties, which are retired |

## 22. Options Watching

| Feature | Status | Notes |
|---------|--------|-------|
| `watchOptsChanges()` / `unwatchOptsChanges()` | ✅ | The `change` event; the watch methods are retired |

## 23. Shaders

| Feature | Status | Notes |
|---------|--------|-------|
| `createCustomMeshShader()` | Not planned | No custom mesh shaders: 1.0 uses paired WGSL/GLSL paths; pick a built-in with `setMesh(i, { shaderType })` |
| `setCustomMeshShader()` / `setCustomMeshShaderFromUrl()` | Not planned | As above |
| `setMeshShader()` | ✅ | `setMesh(i, { shaderType })`, read with `getMeshShader(i)` |
| `meshShaderNames()` | Not planned | Legacy listing retired; built-in shader types are documented |
| Built-in mesh shaders + per-mesh selection | ✅ | phong/flat/harmonics/matte/studio/toon/outline/rim/silhouette/crevice/vertexColor/crosscut/crosscut2, chosen per-mesh via `shaderType`; `sliceShaderType` (default `''` = inherit) selects a different shader for 2D slice tiles than the 3D render view |
| Built-in volume render shaders | ✅ | `volumeAlphaShader` |

## 24. Gestures / Input Configuration

| Feature | Status | Notes |
|---------|--------|-------|
| `primaryDragMode` / `secondaryDragMode` / `middleDragMode` | ✅ | Properties |
| `setMouseEventConfig` / `getMouseEventConfig` | Not planned | Retired: drag modes are properties (`primaryDragMode`, `secondaryDragMode`, ...) |
| `setTouchEventConfig` / `getTouchEventConfig` | Not planned | Retired, as for mouse: drag-mode properties |
| Selection box color | ✅ | Property |

## 25. Saving / Export

| Feature | Status | Notes |
|---------|--------|-------|
| `saveVolume()` | ✅ | |
| `saveDrawing()` | ✅ | |
| `saveMesh()` | ✅ | |
| `saveBitmap()` — screenshot | ✅ | |
| `saveDocument()` | ✅ | |
| `saveHTML()` / `generateHTML()` | ✅ | `@niivue/nv-ext-save-html` extension |
| `saveScene()` | ✅ | 0.x saved a screenshot: `saveBitmap()` |
| Mesh writers: STL, MZ3, OBJ, IWM | ✅ | |

## 26. Fonts

| Feature | Status | Notes |
|---------|--------|-------|
| `setFont()` / `setFontFromUrl()` | ✅ | |
| `fontScale` | ✅ | |
| Built-in font (Ubuntu) | ✅ | |

## 27. Atlases

| Feature | Status | Notes |
|---------|--------|-------|
| Voxel-based atlas labels | ✅ | A label `colormap`. FreeSurfer segmentations (aseg, aparc+aseg, wmparc, synthseg) default to the full `freesurfer` table with names; the legend lists labels present. Demo: `examples/freesurfer.clip.html` |
| PAQD probabilistic atlas | ✅ | `volumePaqdUniforms` |
| Allen mouse CCFv3 atlas (NRRD template + annotation) | ✅ | Example-level, not public API: `src/volume/ccf.ts` supplies the unstated micrometre unit and PIR axes, remaps sparse uint32 IDs to compact uint16 before display, and builds the ontology colormap (labels carry acronym, name, Allen ID). Demo `examples/allen.ccf.html`. Not the Vol-E JSON+PNG loader (section 31) |
| Mesh-based atlases | ✅ | GIfTI, CIFTI, MZ3, FreeSurfer `.annot` and `.label` load as label layers (`colormapLabel`); a single `.label` with values loads as a statistical map |
| `addLabel()` | ✅ | `@niivue/uikit`'s `UIKitPointLabelOverlay`: a text label with a leader line to a world-mm point on the render tile (`mmToRenderCanvas()` / `explodedMM()`). No labels in core |

## 28. Plugin System

| Feature | Status | Notes |
|---------|--------|-------|
| `useLoader()` — custom format loader | ✅ | |
| External reader registration | ✅ | `registerExternalReader` on NVVolume |
| DICOM loader plugin | ✅ | `@niivue/dcm2niix` (conversion to NIfTI) |
| Other loader plugins (itkwasm, minc, vox, cbor) | Not planned | The legacy plugin API is retired. Built in: ITK-Wasm CBOR (`.iwi.cbor`, `.iwm.cbor`). MINC and VOX are not supported. Custom formats: `useLoader` |
| TIFF loader | ✅ | Built in, not a plugin — see `notes/ome-tiff-format.md`. Streaming tiled/pyramidal slides (SVS, OME-TIFF, JPEG tiles) and local DICOM-WSI folders into `NVSlide`: `@niivue/nv-ext-tile` (`/tiff`, `/dicom`) |

## 29. NVImage Public API

| Feature | Status | Notes |
|---------|--------|-------|
| Coordinate conversion (frac↔mm↔vox) | ⚠️ | Controller `vox2mm`/`mm2vox` (any volume, by index) and `vox2frac` (base volume); `nv.model.scene2mm`/`mm2scene` (scene fractions). No `nv.frac2mm` |
| `getValue()` / `getValues()` / `getVolumeData()` / `setVolumeData()` | ⚠️ | Read `volume.img` (plain data); write with `updateVolumeData`. One point: `nv.sampleVolumes(mm)`. No `getValues` |
| `getImageMetadata()` / `hdr` / `dims` | ✅ | Plain fields: `hdr`, `dimsRAS`, `pixDimsRAS` |
| `calMinMax()` / `calculateRAS()` | ✅ | Internal utilities in `volume/utils.ts` |
| `intensityRaw2Scaled()` / `intensityScaled2Raw()` | Not planned | No helpers: `hdr.scl_slope`/`scl_inter` are plain fields |
| `clone()` / `zeroImage()` | Not planned | No clone or empty-image API for 1.0 |
| Format readers | ✅ | All major formats, including OME-Zarr |

## 30. NVMesh Public API

| Feature | Status | Notes |
|---------|--------|-------|
| `setProperty()` / `setLayerProperty()` | ✅ | Via controller |
| `decimateFaces()` / `decimateHierarchicalMesh()` | Not planned | Outside core scope; no replacement |
| `linesToCylinders()` | Not planned | Outside core scope |
| `createFiberDensityMap()` | Not planned | Outside core scope |
| `indexNearestXYZmm()` | Not planned | Outside core scope |
| `unloadMesh()` | ✅ | Via `removeMesh` |
| Connectome re-extrusion | ✅ | `setConnectomeOptions` / `reextrudeConnectome` |

## 31. Supported File Formats

### Volumes

| Format | Status |
|--------|--------|
| NIfTI (.nii/.nii.gz, .hdr/.img), Analyze 7.5 pairs | ✅ |
| Complex NIfTI (COMPLEX64/128, not MRSI) | ✅ real part, as 0.6. Demo: `examples/vox.basic.html` (complex) |
| NRRD | ✅ |
| MRtrix MIF | ✅ |
| AFNI HEAD/BRIK | ✅ |
| MGH/MGZ | ✅ |
| ITK MHD/MHA | ✅ |
| ECAT7 | ✅ |
| DSI Studio FIB/SRC | ✅ |
| BMP | ✅ |
| V16 | ✅ |
| VMR | ✅ |
| NPY/NPZ | ✅ |
| Allen JSON+PNG atlas (Vol-E; CCF display: section 27) | ✅ |
| Zarr (OME-Zarr, extension: `@niivue/nv-ext-tile/zarr`, no longer exported from `@niivue/niivue`) | ✅ |
| MRC/CCP4, Gatan DM3/DM4 (extension: `@niivue/nv-ext-em`) | ✅ |
| Nikon ND2, Zeiss CZI, Leica LIF/LOF, Olympus OIR, multi-well plates (extension: `@niivue/nv-ext-microscopy`) | ✅ |
| DICOM (extension) | ✅ |
| MINC (plugin) | Not planned |
| TIFF / OME-TIFF / ImageJ stack / Zeiss LSM | ✅ |
| VOX (plugin) | Not planned |

### Meshes

| Format | Status |
|--------|--------|
| GIfTI | ✅ |
| FreeSurfer | ✅ |
| PLY, STL, OBJ, VTK | ✅ |
| MZ3, OFF, GEO/BYU | ✅ |
| BrainSuite DFS | ✅ |
| ICO | ✅ |
| BrainNet NV | ✅ |
| BrainVoyager SRF | ✅ |
| X3D | ✅ |
| ASC | ✅ |
| WRL (VRML) | ✅ |
| IWM | ✅ |

### Mesh Overlays/Layers

| Format | Status |
|--------|--------|
| FreeSurfer CURV | ✅ |
| SMP | ✅ |
| STC | ✅ |
| GIfTI overlay | ✅ |
| CIFTI-2 | Partial: dense scalar, label and series maps on surfaces and voxel grids; no connectivity or parcel axes. Demo: `examples/cifti.html` |
| MZ3 overlay | ✅ |
| FreeSurfer ANNOT | ✅ Demo: `examples/mesh.atlas.html` |
| FreeSurfer LABEL | ✅ New: not in 0.6. One label with values is a statistical map; without, a region. A `url` list binds labels into one label layer (`mris_label2annot`). Demo: `examples/mesh.atlas.html` |
| Voxel volume (NIfTI, MGH, ...) sampled at vertices | ✅ when its voxels form a 3D grid, not one per vertex: each vertex takes the neighbouring voxel farthest from zero, as 0.6; every frame. Demo: `examples/mesh.layers.html` |

### Tractography

| Format | Status |
|--------|--------|
| TCK, TRK, TRX, TT | ✅ |
| TSF (scalars) | ✅ |
| Voxel volume as per-vertex scalars | ✅ neighbouring voxel farthest from zero at each vertex, as 0.6; first frame. Demo: `examples/tract.trk.html` |
| VTK lines | ✅ |
| AFNI .niml.tract | ✅ |

## 32. Exported Enums/Constants

| Feature | Status | Notes |
|---------|--------|-------|
| `DRAG_MODE` | ✅ | |
| `SLICE_TYPE` | ✅ | |
| `MULTIPLANAR_TYPE` | ✅ | |
| `SHOW_RENDER` | ✅ | |
| `NiiDataType` | ✅ | |
| `OVERLAY_ALPHA_BLEND`, `OVERLAY_COLOR_BLEND` | ✅ | New in the rewrite; `volumeOverlayAlphaBlend` / `volumeOverlayColorBlend` (old NiiVue: MAX alpha + additive colour only); alpha `UNION` + colour `OVER` gives ordered source-over stacking; alpha `MAX` + colour `MAX` gives fluorescence channel fusion, and `volumeIsChannelStack` fuses volumes[0] too (streamed stacks fuse per brick, weighted by each channel's opacity) |
| `NiiIntentCode` | Not planned | Internal to NVConstants; no public use case |

## 33. Miscellaneous

| Feature | Status | Notes |
|---------|--------|-------|
| `isRadiological` | ✅ | Property |
| `volumeIsNearestInterpolation` | ✅ | Property |
| Crosshair color/width | ✅ | Properties |
| `broadcastTo` sync | ✅ | |
| `volScaleMultiplier` | ✅ | `scaleMultiplier` property |
| `niftiArray2NVImage()` | Not planned | No public constructor from raw arrays |
| `decimateHierarchicalMesh()` on Niivue | Not planned | Outside core scope |
| Thumbnail / placeholder | ✅ | `isThumbnailVisible`, `thumbnailUrl`, `placeholderText` |
| Legend visibility | ✅ | `isLegendVisible`; large tables wrap into columns, then scroll (wheel, scrollbar track click); per-label hide/show via volume or mesh layer `hiddenLabels` (a mesh layer removes hidden triangles unless `isHiddenLabelCulled` is false) and the opt-in `isLegendToggleEnabled` legend click (double-click solos a label); PAQD volumes honour `hiddenLabels` |
| Annotation system (vector) | ✅ | New feature not in old package |

---

## 34. Signals (physio / spectroscopy)

New non-spatial data class (no equivalent in the old package), rendered as 2-D
line plots. Source in `src/signal/`; architecture documented in `AGENTS.md`.

| Feature | Status | Notes |
|---------|--------|-------|
| Signal data class (`NVModel.signals`) | ✅ | `physio` (BIDS TSV) and `spectroscopy` (NIfTI-MRS complex FID) |
| Readers (`tsv`, `nii`) | ✅ | Listed in `signal/readers/_registry.ts`; gz-aware; NaN gaps; `scl_slope`/`scl_inter` applied for real NIfTI |
| BIDS/MRS sidecar | ✅ | Sibling `.json` fetched by URL or paired on drag-drop; `SpectrometerFrequency`/`ResonantNucleus` |
| NIfTI signal-vs-volume routing | ✅ | `detect.ts`: dims-only (non-spatial: dim1-3==1 & dim4>1); MRS fields do NOT route here; `asSignal` override |
| Processing (FFT/avg/ppm) | ✅ | Radix-2 FFT; non-pow2 zero-filled to next pow2; transient averaging; ppm/Hz axis; windowed y |
| Controller API | ✅ | `loadSignals`/`addSignal`/`removeSignal`/`removeAllSignals`/`setSignal`/`setSignalCursorFraction` |
| Events | ✅ | `signalLoaded`, `signalRemoved`, `signalLocationChange` |
| Graph rendering (`NVGraph` signal mode) | ✅ | Multi-color series, legend (capped), reversible/windowed x-axis, full-canvas when signal-only, dense-series decimation, derived-plot cache; on-graph pan/zoom buttons with wheel/frame follow (`graphZoom`/`graphPan`), relative line width/opacity (`graphLineWidth`/`graphLineAlpha`), and a missing-data rug for NaN gaps |
| Annotations (`SignalAnnotation`) | ✅ | Data-space text labels (`{text,x,y,color?}`) that pan/zoom with the window and hide when out of range; `y` of `±Infinity` pins to plot bottom/top; set via load options or `setSignal`, persisted in NVD. Render on the signal graph only (not the volume+physio association view) |
| Persistence (NVD) | ✅ | Document version 12 (`NVConstants.NVD_DOCUMENT_VERSION`); v11 and older documents are converted on load |
| Demos | ✅ | `examples/svs.html`, `examples/physio.bold.html` |
| Volume + physio association | ✅ | `collectAssociatedTimeGraphData`: BOLD time-course + attached physio on a shared Time(s) axis at native rates, clamped to the imaging window, normalized, with a current-frame marker (`attachToId`); per-trace show/hide — BOLD via `graphShowVolumeTimecourse`, physio via `setSignal` `selectedColumns` |

---

## 35. MRSI (MR spectroscopic imaging)

Spatial spectroscopic imaging (MRSI/CSI): a complex 4-D NIfTI where dim1-3 are
space and dim4 is the FID. Core enablers live in `src/volume/mrsi.ts`,
`src/signal/processing.ts`, and `src/signal/mrs.ts`; the FSL-MRS workflow
(navigation, manipulation, range-to-map) is provided by the core `MrsScene` controller (`src/mrs/MrsScene.ts`) with a demo
at `examples/mrsi.html`. Ports algorithms from fsleyes-plugin-mrs (BSD-3) — see
`PORTING.md`.

| Feature | Status | Notes |
|---------|--------|-------|
| Complex MRSI volume load | ✅ | `isMrsiVolume`/`prepareMrsiVolume` in `volume/mrsi.ts`: complex spatial 4-D NIfTI **with NIfTI-MRS ecode-44 metadata** retains raw FID + spectral metadata (`NVImage.complexFID`/`mrsMeta`) and shows a derived total-signal map (GPU never sees the complex buffer). The MRS-metadata gate prevents non-MRS complex 4-D volumes from being rewritten. Geometry is clamped to the bytes present (truncation-safe). The derived scalar overlay does NOT set `isImaginary` (the readout treats it as a plain scalar) |
| Shared complex/ecode-44 decode | ✅ | `signal/mrs.ts` (`isComplexDatatype`/`decodeComplexFID`/`mrsFromHeaderExtensions`) used by both signal (SVS) and volume (MRSI) paths |
| Crosshair-voxel spectrum | ✅ | A plain MRSI load attaches it (#992); `addMrsiSignal(volumeId)` + `NVSignal.followsCrosshair`: the graph extracts the crosshair voxel's FID (`extractVoxelFid`) and re-derives the spectrum on every crosshair move. When the FID can't be resolved (volume removed / off-grid / NVD reload without the buffer) the signal is dropped from the graph rather than drawing a fake flat placeholder |
| NVD persistence of MRSI | ⚠ partial | `followsCrosshair` signals serialize, but the volume's `complexFID` is NOT written to NVD (only the derived scalar `img`). On reload the crosshair spectrum is unavailable (graph drops it, no fake line) until the MRSI volume is re-added. Persisting the 18 MiB complex buffer is deferred by design |
| Sampled-voxel marker | ✅ | `MrsScene.enableVoxelSnap`: crosshair snaps to the MRSI voxel-grid centre (`context.mrs.voxelCenterMm`) within the slab, marking the coarse cell being read; free over the surrounding anatomy |
| FSL-MRS spectral transforms | ✅ | `halveFirstPoint`, `apodize` (exp line-broadening), `phaseCorrection` (0/1-order); off by default so the `svs.html` baseline is unchanged; parity-tested vs fsleyes |
| Nucleus constants | ✅ | `GYRO_MAG_RATIO`, `PPM_SHIFT`, `PPM_RANGE` ported verbatim |
| ppm-band metabolite map | ✅ | `integratePpmBandMap` + `makeMetaboliteMap` / `MrsScene.makeMap` (core): integrate `|spectrum|`/`real` over a ppm band across all voxels -> `SpecSum_{lo}_{hi}` overlay |
| Extension context exposure | ✅ | `context.mrs` (`MrsVolumeAccess`): read-only complex buffer + metadata + `makeScalarOverlay` |
| Demo (`mrsi.html`) | ✅ | T1 + MRSI grid + mask, crosshair->spectrum, component/apodize/phase/ppm controls, make-map |
| Fit-results overlay | ⛔ Deferred | fit/baseline/residual spectra + concentration/QC maps (`tools.py`); blocked on a `fsl_mrsi` results directory |
| Interactive Ctrl/Shift-drag phasing | ⛔ Deferred | demo uses sliders |

---

## 36. Tiled volumes + multi-resolution (LOD)

Render volumes larger than the GPU's `maxTextureDimension3D` by tiling them into
chunks, and render multi-GB pyramids (OME-Zarr) with per-brick level-of-detail
focused on a point. Chunk math is shared (`volume/chunking.ts`,
`volume/ChunkVisibility.ts`, `volume/ChunkResidency.ts`); GPU resources are
per-backend. Design: `notes/tiled-volumes.md`. Demo: `apps/iiif-volumetric-demo`
(`omezarr.html`).

| Feature | Status | Notes |
|---------|--------|-------|
| Chunked single-level volume | ✅ | `chunkVolume`/`chunkVolumeGrid`: tile to fit the device limit (on WebGL2 also 1 GiB per texture), 1-voxel halo for seam-free trilinear. 3D ray-march + 2D slice, both backends |
| Chunk streaming + LRU residency | ✅ | `ChunkResidencyManager` (index-keyed, byte-budgeted, frustum/slice working set); per-frame upload pump; coarse-floor cross-fade so the view never blanks |
| Per-brick multi-LOD plan | ✅ | `chunkVolumeMultiLOD`: heterogeneous `ChunkPlan` with per-brick `sourceLevel`; common-grid (placement) vs level-grid (texture) coordinate split |
| 2:1 balanced octree | ✅ | Scale-relative refinement (`detail`) + explicit balance post-pass: face-adjacent bricks differ by ≤1 level. Budget pass shrinks `detail`, then raises a floor, then respects `maxBricks` (< `MAX_CHUNKS_PER_TILE`) |
| Per-brick ray step + opacity correction | ✅ | `rayStepTexVox` uniform + `1 − pow(1−a, stepRatio)`; coarse bricks step at their own density without rendering dimmer. Both backends (`render.wgsl` / `renderShader.ts`) |
| Per-level LOD brightness/opacity compensation | ✅ | `lodGammaExponent` (colour, default `0.08` per level) folds into the display-gamma exponent per brick; `lodOpacityScale` (alpha, default `0` — measured worse on dense structure) scales the step-size opacity exponent. Both backends; colour also on 2D slice tiles, opacity is ray-march only. Neither applies in `VOLUME_RENDER_MODE.SLICES`, which takes one sample per plane whatever the level. `lodCompensation()` reports whether either applies, why not, and the exact per-level numbers |
| Mixed-size back-to-front order | ✅ | `chunksBackToFront` BSP clean-plane recursive sort — exact compositing order for mixed brick sizes at any angle (`depthFunc ALWAYS` relies on it); a pairwise comparator left rare mis-ordered opaque bricks as stray bright blocks |
| In-place plan swap (refocus) | ✅ | `swapChunkedVolumePlan` + residency `remap`: unchanged bricks keep their GPU textures; only changed bricks stream, from the decoded tier if it still holds them. `swapPolicy: 'keepUntilCovered'` draws replaced bricks until their replacements are resident (3D render only; drawn without overlay/drawing/PAQD layers, like the coarse floor); see `notes/budget-plans.md` |
| Focus box / per-brick LOD boxes | ✅ | `nv.focusBox` (single AABB) and `nv.lodBoxes` (set, e.g. coloured per level) drawn on 3D render tiles, both backends |
| Cross-LOD blending (geomorph) | ⛔ Deferred | Different-level boundaries show a one-level brightness/blockiness step; smooth fade between a brick's level and the next coarser is the real fix (needs a 2nd texture bound per brick, both shaders) |
| Streamed channel-stack opacity | ✅ | #761. Per-channel `opacity` on a chunked channel stack, matching whole volumes in slices (both backends; 3D colours can differ) |
| Lazy-frame prefetch lifetime | ✅ | #761. `VolumeFrameSource.cancel()` stops an OME-Zarr `lazyTime` prefetch when its volume leaves the viewer |

## 37. Whole-slide images (`NVSlide`, new in the rewrite)

No old-package equivalent. Formats via `@niivue/nv-ext-tile` (`/tiff`, `/dicom`, `/zarr`, `/url`, `/open`); demo `apps/demo-ext-tile`. Close-out PRs that change no feature (tests, CI, demo UI, refactors: #756, #763-#766, #768, #769) are not listed.

| Feature | Status | Notes |
|---------|--------|-------|
| Pyramidal TIFF/SVS/OME-TIFF, DICOM-WSI (files, hosted manifest, DICOMweb), 2D OME-Zarr, DZI, IIIF (Image API, manifests), Olympus VSI, 3DHISTECH MRXS, Zeiss CZI, FITS | ✅ | Both backends; per-channel colour, window and visibility, slide-wide channel blend; ICC; label colormaps |
| One opener (`@niivue/nv-ext-tile/open`) in the demo | ✅ | #759. Also fixes associated images from repeated file names |
| Vendor tile placement on by default (Ventana, Trestle, Leica; iScan padded levels) | ✅ | #762 |
| DICOM `ImageOrientationSlide` | ✅ | #760 |
| DICOMweb auth through `fetch` (no `headers`) | ✅ | #758. nv-ohif migrates; `headers` removed |
| TIFF scale bars (vendor/OME/resolution-tag spacing), metre/km ruler steps | ✅ | #770 |
| Superseded slide document restore cancelled; viewer owns restored slides | ✅ | #753 |
| Saved slide reopens its own source and focal/time plane | Present | TIFF/Zarr/DICOM sources and focal/time planes restored (#755) |
| MCP: OME-Zarr label colours | ✅ | #757 |
| One core `ByteLru` for byte, decoded-chunk and tile caches | Present | Public `ByteLru` export |
| Slide annotations (point, line, arrow, bidirectional, rectangle, ellipse, circle, polygon, freehand; stats, labels, edit handles, point-edit undo) | ✅ | #836 (`NVSlideAnnotations`, `NVSlideController.annotationTool`). Adds and removes are not undo steps |
| MCP: slide annotation tools (`list_slide_annotations`, `edit_slide_annotations`) | Present | #859. No page wires `slideAnnotations` yet; no point-edit, undo or select actions |
