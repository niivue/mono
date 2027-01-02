# NiiVue Public API Features

Reference for the `@niivue/niivue` public surface, aimed at planning a SwiftUI
host app (iOS / iPadOS / macOS) that embeds NiiVue inside a `WKWebView`. Each
feature is mapped to the JavaScript access pattern you'd invoke from the Swift
side via `evaluateJavaScript` or a `WKScriptMessageHandler` bridge.

- **Kind** — how the feature is exposed: **Prop** (sync getter/setter on the
  controller), **Method** (call a function), **Ctor** (constructor option),
  **Event** (async callback via `addEventListener`), **Type/Enum** (exported
  symbol).
- **Async** — `Yes` means the call returns a `Promise`. From Swift, you must
  await a response message rather than reading a synchronous return.
- **Bridge pattern** — suggested SwiftUI ↔ WebView interaction.

Source of truth: `packages/niivue/src/index.ts` (package exports),
`NVControlBase.ts` (controller), `NVTypes.ts` (types), `NVEvents.ts` (events),
`NVConstants.ts` (enums).

---

## 1. Lifecycle & Attachment

| Feature | Kind | Async | Signature / Notes | Bridge pattern |
|---|---|---|---|---|
| `new NiiVue(options)` | Ctor | No | Flat `NiiVueOptions` — see §13 | Inject JS on page load |
| `attachTo(elementId)` | Method | Yes | Binds to a canvas by DOM id | Call once after WKWebView loads the HTML |
| `attachToCanvas(canvas, isAntiAlias?)` | Method | Yes | Binds to a `HTMLCanvasElement` | Alt. to `attachTo` |
| `destroy()` | Method | No | Releases GPU resources + listeners | Call before tearing down view |
| `resize()` | Method | No | Force canvas resize | Call on SwiftUI size-class change |
| `reinitializeView(options)` | Method | Yes | Recreate view (e.g. backend swap); `ReinitializeOptions` | Rare; advanced |
| `backend` | Prop (get) | No | `'webgpu' \| 'webgl2' \| undefined` | Read for UI capability gating |
| `isAntiAlias` | Prop (get) | No | Read-only; default `true` (pass `false` for WebKit WebGPU, #381) | — |
| `devicePixelRatio` / `forceDevicePixelRatio` | Prop | No | Override DPR | Tune for Retina/ProMotion |
| `isDragDropEnabled` | Prop | No | Allow file drag-drop and canvas copy/paste; not saved in documents | Usually disable in native shell |

## 2. Volume Loading & Management

| Feature | Kind | Async | Signature / Notes | Bridge pattern |
|---|---|---|---|---|
| `loadVolumes(list)` | Method | Yes | `[{ url, ... }]` — see `ImageFromUrlOptions` | Primary load path |
| `addVolume(volOrOptions)` | Method | Yes | Append a single volume; resolves with it, or `null` if a newer load dropped it | |
| `loadImage(opts)` / `addImage(opts)` | Method | Yes | Mixed volume-or-mesh variant | |
| `loadDeferred4DVolumes(id)` | Method | Yes | Pull remaining 4D frames on demand | |
| `removeAllVolumes()` | Method | Yes | | Wrap in Swift "Close all" |
| `moveVolumeUp / Down / ToTop / ToBottom(index)` | Method | Yes | Re-order layers | Drag-reorder UI |
| `setVolume(index, VolumeUpdate)` | Method | Yes | Per-layer props: `calMin`, `calMax`, `colormap`, `opacity`, `colormapNegative`, `modulationImage`, … | Slider/picker bindings |
| `setModulationImage(targetId, modulatorId)` | Method | Yes | Modulate overlay brightness by another volume | |
| `loadImgV1(volumeIndex, flipX?, flipY?, flipZ?)` | Method | Yes | Convert to V1 RGB vector | |
| `recalculateCalMinMax(volumeIndex, frame?, percentiles?)` | Method | Yes | Reset window/level from data; `percentiles` `[low, high]` of the whole frame (default: 2 to 98 of the central half of each axis) | "Auto window" button |
| `volumeHistogram(volumeIndex, { bins?, frame? })` | Method | No | Counts with `coverage` (`volume`, a streamed volume's coarsest `level`, or a `sample` crop), cached per generation | Histogram widget |
| `setVolume(i, { selectedLabels })` | Method | Yes | Highlight label IDs; the other labels draw at a quarter alpha (2D, 3D, cinematic) | |
| `setVolume(i, { isColormapAlphaKept })` | Method | Yes | Overlay keeps its colormap's per-entry alpha (an opacity ramp) instead of opaque; 2D and 3D, both backends | |
| Streamed readout | — | — | A streamed volume reads exact values from its decoded bricks; where none is decoded it reads the coarse floor, flagged `approximate` in `locationChange` values (`~` in the string) | |
| `volumes` | Prop (get) | No | `readonly NVImage[]` | Observable list for SwiftUI |
| `useLoader(…)` | Method | No | Register custom format reader | Usually unused from native |

Supported built-in volume formats: NIfTI (`.nii`/`.nii.gz`, `.hdr`+`.img`, Analyze 7.5 pairs), NRRD, MRtrix MIF,
AFNI HEAD/BRIK, MGH/MGZ, ITK MHD/MHA, ECAT7, DSI Studio FIB/SRC, BMP, V16, VMR,
NPY/NPZ. TIFF (incl. OME-TIFF, ImageJ stacks) is built in. OME-Zarr loads through `@niivue/nv-ext-tile/zarr`, DICOM through `@niivue/dcm2niix`, MRC/CCP4 and Gatan DM3/DM4 through `@niivue/nv-ext-em`, Nikon ND2, Zeiss CZI, Leica LIF and Olympus OIR stacks and multi-well plates through `@niivue/nv-ext-microscopy`; MINC is not ported.

## 3. Mesh, Tract & Connectome Loading

| Feature | Kind | Async | Signature / Notes |
|---|---|---|---|
| `loadMeshes(list)` | Method | Yes | `[{ url, ... }]` |
| `addMesh(meshOrOptions)` | Method | Yes | Resolves with the mesh, or `null` if a newer load dropped it |
| `removeMesh(index)` | Method | Yes | |
| `removeAllMeshes()` | Method | Yes | |
| `setMesh(index, MeshUpdate)` | Method | Yes | Per-mesh props |
| `addMeshLayer(meshIndex, opts)` | Method | Yes | Scalar overlay from a file or a prepared `NVMeshLayer` (as `readCifti` makes); resolves with the layer, or `null` if its mesh is gone |
| `removeMeshLayer(meshIndex, layerIndex)` | Method | Yes | |
| `setMeshLayerProperty(…)` | Method | Yes | |
| `setMeshLayerFrame4D(…)` | Method | Yes | |
| `setTractOptions(meshIndex, NVTractOptions)` | Method | Yes | Radius, sides, decimation, scalars |
| `getTractGroups(meshIndex)` | Method | No | `string[]` |
| `setConnectomeOptions(meshIndex, NVConnectomeOptions)` | Method | Yes | Node/edge scale, thresholds |
| `getMeshShader(meshIndex)` | Method | No | `'phong' \| 'flat' \| 'harmonics' \| 'matte' \| 'studio' \| 'toon' \| 'outline' \| 'rim' \| 'silhouette' \| 'crevice' \| 'vertexColor' \| 'crosscut' \| 'crosscut2'` |
| `meshes` | Prop (get) | No | `readonly NVMesh[]` |
| `meshShaders` | Prop (get) | No | Available shader names |
| `meshExtensions` / `meshWriteExtensions` | Prop (get) | No | Supported file formats |

Mesh formats: GIfTI, FreeSurfer, PLY, STL, OBJ, VTK, MZ3, OFF, GEO/BYU, DFS,
ICO, BrainNet NV, BrainVoyager SRF, X3D, ASC, WRL, IWM. Tracts: TCK, TRK,
TRX, TT, TSF (scalars), VTK lines, AFNI .niml.tract (binary).

Dense CIFTI-2 maps (`.dscalar.nii`, `.dlabel.nii`, `.dtseries.nii`) load as
layers on a matching surface and as volumes. `readCifti` extracts both from one
map.

## 4. Scene (Camera, Clipping, Background)

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `azimuth`, `elevation` | Prop | No | 3D camera angles |
| `crosshairPos` | Prop | No | `vec3` in scene fraction |
| `pan2Dxyzmm` | Prop | No | 2D pan/zoom state |
| `scaleMultiplier` | Prop | No | Global zoom |
| `gamma` | Prop | No | |
| `backgroundColor` | Prop | No | `[r,g,b,a]` 0–1 |
| `clipPlaneColor` | Prop | No | Alpha sign controls cutaway vs tint |
| `isClipPlaneCutaway` | Prop | No | |
| `setClipPlane([depth,azi,elev])` | Method | No | Single active plane |
| `setClipPlanes([[…], …])` | Method | No | Up to 6 planes |
| `getClipPlaneDepthAziElev(i)` | Method | No | |
| `setClipPlaneDepthAziElev(i, d, a, e)` | Method | No | |
| `activeClipPlaneIndex`, `currentClipPlaneIndex` | Prop | No | |
| `focusBox` | Prop (get/set) | No | `FocusBox \| null`; world-mm AABB outlined as 12 edges on the 3D render tile(s). Assigning redraws; `null` clears. Not serialized |
| `planeOutlines` | Prop (get/set) | No | `PlaneOutline[]`: world-mm polygons of three or more corners (e.g. an NVSlide pane's field of view), a frame in 3D and projected onto each 2D slice. Entries without three finite corners are dropped. Not serialized |
| `lodBoxes` | Prop (get/set) | No | `FocusBox[] \| null`; the same outline for a set of boxes, e.g. one per streamed LOD brick coloured by level |
| `animateTo(target, options)` | Method | Yes | Tweens camera, pan/zoom, crosshair, clip planes, volume window/opacity/4D frame and mesh opacity to an `AnimationTarget`. Resolves an `AnimationResult` (`finished`, `stalled`, `failed`, `superseded`, `input`, `stopped`, `destroyed`); the target lands on a finish or stall, and a setter that throws or rejects while writing it ends the run as `failed` with the parts named in `failed`. Azimuth turns the short way unless `angles: 'literal'`. Volume window/opacity steps rebuild GPU state each frame, so they are paced rather than queued |
| `stopAnimation()` | Method | No | Stops the running animation where it is |
| `isAnimating` | Prop (get) | No | |

## 5. Layout & View Mode

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `sliceType` | Prop | No | Use `SLICE_TYPE` enum: `AXIAL=0`, `CORONAL=1`, `SAGITTAL=2`, `MULTIPLANAR=3`, `RENDER=4` |
| `multiplanarType` | Prop | No | `AUTO/COLUMN/GRID/ROW` via `MULTIPLANAR_TYPE` |
| `showRender` | Prop | No | `SHOW_RENDER.NEVER/ALWAYS/AUTO` |
| `mosaicString` | Prop | No | DSL: e.g. `'A -20 0 20 ; S R X 0 S R X -0'` |
| `heroFraction` | Prop | No | 0–1, hero tile share of the canvas |
| `heroSliceType` | Prop | No | |
| `heroPosition` | Prop | No | `'auto'` (default: left on a canvas wider than tall unless `multiplanarType` is `ROW`, else top), `'left'` or `'top'` |
| `isEqualSize` | Prop | No | |
| `isMosaicCentered` | Prop | No | |
| `tileMargin` | Prop | No | |
| `isRadiological` | Prop | No | Flip left/right |
| `isSagittalNoseLeft` | Prop | No | Sagittal nose direction: `true` left, `false` right, `null` (default) follows `isRadiological` |
| `sliceAlignment` | Prop | No | What 2D slices line up with: `'world'` (default) or `'image'`, the background volume's voxel grid. Mosaic, custom, multi-instance, 3D and mesh-only views stay in world space |
| `rotation2D` | Prop | No | Clockwise turn of 2D slice tiles, rounded to the nearest quarter turn and stored as 0/90/180/270 |
| `isFlipped2DHorizontal` / `isFlipped2DVertical` | Prop | No | Mirror 2D slice tiles on screen, after `rotation2D` (view from behind: meshes show their far side) |
| `rotate2D(quarterTurns)` / `flip2D(axis)` | Method | No | Turn (positive = clockwise) or mirror (`'horizontal'` / `'vertical'`) 2D slice tiles relative to the current screen view |
| `customLayout` | Prop | No | `CustomLayoutTile[]` — explicit tile list. Per tile: `sliceType`, normalized `position`, optional `sliceMM`, optional `fill` (fill the pane instead of letterboxing to the slice aspect; default false) |
| `clearCustomLayout()` | Method | No | |
| `setBounds([x1,y1,x2,y2])` | Method | No | Shared-canvas bounds |

## 6. UI Chrome

| Feature | Kind | Notes |
|---|---|---|
| `isColorbarVisible`, `isOrientCubeVisible`, `isOrientationTextVisible` | Prop | Toggles |
| `orientationTextPosition` | Prop | `'edges'` (default): a letter mid-left and mid-top of each 2D tile; `'corner'`: one combined label (e.g. `RS`) at the tile's top-left corner |
| `isColorbarDiverging` | Prop | One bar, negative to positive, for a map with a negative colormap; hidden values in gray |
| `is3DCrosshairVisible`, `isCrossLinesVisible` | Prop | `is3DCrosshairVisible` affects render tiles only |
| `isGraphVisible` (4D), `isRulerVisible`, `isLegendVisible` | Prop | `isRulerVisible` also draws over a `setSlidePlane` render when no 2D tile is shown, and on mosaic render tiles; NVSlide panes take it as a `slideOverlayContent` style option (scale bar from `pixelSpacingMM`) |
| `rulerUnits` | Prop | `'auto'` (default), `'nm'`, `'um'`, `'mm'`, `'cm'`: the scale bar's unit, volumes and slide panes; no ruler on `global3d` tiles (perspective) |
| `isMeasureUnitsVisible` | Prop | |
| `isThumbnailVisible`, `thumbnailUrl`, `placeholderText` | Prop | Load-time preview |
| `crosshairColor`, `crosshairGap`, `crosshairWidth` | Prop | |
| `crosshairColorPerAxis` | Prop | `[xColor, yColor, zColor]` RGBA; `[]` (default) uses `crosshairColor` for every axis |
| `sliceCompassSize` | Prop | Compass on 2D slices; 0 (default) hides it |
| `fontColor`, `fontScale`, `fontMinSize` | Prop | |
| `selectionBoxColor`, `measureLineColor`, `measureTextColor` | Prop | |
| `rulerWidth` | Prop | |
| `rulerTickWidth`, `rulerTickLength`, `rulerTickGap` | Prop | measurement ruler ticks |
| `rulerLabelStyle`, `rulerFontSize` | Prop | measurement ruler text: boxed or along the line, and its size |
| `graphNormalizeValues`, `graphIsRangeCalMinMax` | Prop | 4D graph styling |

## 7. Volume Rendering (global)

| Feature | Kind | Notes |
|---|---|---|
| `volumeIllumination` | Prop | 0–1; matcap lighting for 3D render |
| `volumeRenderMode` | Prop | `VOLUME_RENDER_MODE`: `COMPOSITE` (0), `MAXIMUM` (1, MIP), `SLICES` (2, the three crosshair planes in the 3D tile), `CINEMATIC` (3, progressive path tracing of a scalar background volume, streamed only under a `'slices'` budget plan; any other streamed or RGB/RGBA background, or WebGL2 without `EXT_color_buffer_float`, draws COMPOSITE) |
| `volumeCinematic` | Prop | `CinematicOptions` for `CINEMATIC`: light, `shadow`, `ao`, `exposure`, `stepVoxels`, `maxFrames`, `labelMode`, `colormap`, `isStochasticLighting`, `isDeferredLighting`. Setter merges a partial object and restarts refinement |
| `cinematicFrameMs` | Prop (read-only) | Mean GPU ms of the cinematic ray march (not the whole frame) over the first 10 frames after a restart, fewer if refinement ends first; null until measured, outside `CINEMATIC`, or without a GPU timer |
| `volumeOpacityCorrection` | Prop | 0–1 (default 1); scales the background's step-size opacity correction in `COMPOSITE` and `CINEMATIC`. Lower it when a high-resolution volume renders dark |
| `volumeOutlineWidth` | Prop | Overlay outline thickness |
| `volumeCheckerboardSize` | Prop | 2D checkerboard of volumes[0] and the overlay, square size in mm (0 = off, blend); full strength whatever their opacities (0 still hides). Tint with colormaps |
| `volumeIsCheckerboardSwapped` | Prop | Base and overlay trade checkerboard squares (default false) |
| `volumeAlphaShader` | Prop | Selects ray-march variant |
| `volumeIsBackgroundMasking` | Prop | |
| `volumeIsAlphaClipDark` | Prop | |
| `volumeIsNearestInterpolation` | Prop | Force nearest 2D sampling and overlay reslicing for all volumes; otherwise per-volume `isNearestInterpolation` (default: nearest for label intent/colormap) |
| `volumeIsV1SliceShader` | Prop | Treat overlay as fiber direction |
| `volumeOverlayAlphaBlend` | Prop | `OVERLAY_ALPHA_BLEND`: `MAX` (0, default), `ADDITIVE` (1, opacities sum capped at 1; for fractions summing to 1, e.g. tissue maps), `UNION` (2, 1-prod(1-a), order-free). Only with 2+ overlays |
| `volumeOverlayColorBlend` | Prop | `OVERLAY_COLOR_BLEND`: `ADDITIVE` (0, default, opacity-weighted sum), `MEAN` (1, opacity-weighted average), `OVER` (2, composited in volume order, later overlays on top; with alpha `UNION` this is source-over), `MAX` (3, per-component max of the opacity-weighted colours; with alpha `MAX` this is Vol-E's channel fusion). Only with 2+ overlays |
| `volumeIsChannelStack` | Prop | Blend volumes[0] with the overlays as an equal channel instead of an opaque base (default false); pair with colour `MAX` for fluorescence fusion. With colour `MAX` or `ADDITIVE`, slices draw a colormap that ramps up from black linearly (intensity x opacity); other colormaps are also weighted by their alpha. 3D density follows the alpha ramp and opacity. Over a chunked base only when every volume is streamed (per-chunk fuse, weighted by each channel's opacity) |
| `volumeMatcap` | Prop | Matcap image URL (`loadMatcap` resolves an `opts.matcaps` name to it). An image that fails to load draws the instance default (first `matcaps` entry), then plain white, with a console warning |
| `volumePaqdUniforms` | Prop | PAQD atlas tuning |
| `loadMatcap(nameOrUrl)` | Method (async) | Register matcap at runtime |

**Channel blending: slides vs volumes.** An `NVSlide` blends its channels with one per-slide `channelBlend` (`setSlideChannelBlend`, default `'max'`; an RGB slide is always additive). Volumes load one `NVImage` per channel and blend through three global settings. The nearest volume equivalents (slices match for colormaps that ramp up from black; other colormaps, and 3D, are also weighted by the colormap's alpha):

| Slide `channelBlend` | `volumeIsChannelStack` | `volumeOverlayAlphaBlend` | `volumeOverlayColorBlend` |
|---|---|---|---|
| `'max'` (slide default) | `true` | `MAX` (default) | `MAX` |
| `'additive'` | `true` | `MAX` (default) | `ADDITIVE` (default) |

The volume defaults (`volumeIsChannelStack` false, colour `ADDITIVE`) keep volumes[0] as an opaque base under the overlays, which suits neuroimaging; set the first row for fluorescence channel fusion.

**Slide pixel readout.** `NVSlide.sampleAt(x, y, {level?})` returns one `NVSlideSample` per channel at a base-level pixel, from the tile cache only (sync, never fetches; safe on hover). `NVSlide.loadSampleAt(x, y, {level?, signal?})` (async) fetches the covering tile at `level` (default 0) first. A sample's `value` is in data units when the source supplies `storedToValue`, else the stored sample; `exact` is true only at level 0 and unquantized; `missing` (`outside`, `hole`, `uncached`, `hidden`) nulls `value`/`stored`. On a slide plane, `locationChange` carries `slide: {id, name, x, y, samples}` while the crosshair, projected onto the plane, is on the slide (also in a slide-only scene), and re-emits when a tile lands that changes those samples; `nv.slideSampleAt(x?, y?)` / `nv.loadSlideSampleAt(x?, y?)` read it at a point or the crosshair. Standalone panes: `NVSlideController` `onHover(point | null)`, coalesced to one call per frame (latest point); `null` fires at once on leave. MCP: `where_am_i.slide`, `sample_slide`.

`toValue(stored, map)` / `toStored(value, map)` convert through a channel's `storedToValue` (`stored * scale + offset`; `toStored` rounds unless `quantized: false`, so `toStored(toValue(s))` is `s`). A `raw-gray` level's samples are u8 (`bitsStored` <= 8), u16 (default), or `sampleType` `'i16'` / `'f32'`. Single-channel rules: a bytes source (no `fetchTileSamples`) may state `channelInfo` only on a monochrome level, and its tiles fill channel 0 only (several channels warn); an RGB bytes source with `channelInfo` throws.

| Feature | Kind | Notes |
|---|---|---|
| `NVSlideOptions.ownsSource` | Option | `slide.dispose()` also disposes the source (default true). `false` for a shared source, which the caller disposes |
| `ManifestRangeSource(manifest, ManifestRangeSourceOptions)` | Class | A byte-range manifest source; `{ fetch?: SlideFetch, baseUrl? }`: a custom `(url, init?) => Promise<Response>` for reads on `baseUrl`'s origin (elsewhere a plain fetch without credentials) and the base for relative URLs. Once an uncached read gets a 206, Range reads use `cache: 'no-store'` (Chromium runs concurrent cached Range reads of one URL one at a time). A 206 that is not exactly its range is read once more, then refused; a whole-file 200 past 64 MiB is asked for once more, then refused |
| `createSlideView(canvas, opts)` | Export | A standalone slide pane: renderer (WebGPU, WebGL2 fallback), frame loop, resize and pixel-ratio watch, fit, controller and overlay, `addOverlay`, `setSlide`, one `destroy`; bound per entry |
| `linkSlideViews(views)` / `attachSlideLens(main, lens)` | Export | Viewports synced in mm (or slide fractions), echo suppressed, first view leads; the lens shows a linked view through a pointer circle |
| `formatSlideSample(x, y, samples)` / `slideStatsSummary(slide, screen)` | Export | Readout line and HUD rows |
| `NVSlideController` defaults | Class | Without `onWindow` / `onContrast`, a windowing drag or contrast box sets `windowChannel`'s window (`windowDragStep`; the default -1 is red, green and blue together on an RGB slide, channel 0 otherwise); double-click zoom only while the primary mode is `pan`; pinch zoom (`isPinchZoom`); `otherButtonDragMode`, `isWheelDeltaModeScaled`, `cancelGesture()` |
| `NVSlide.setRendererBudget(renderer, budget \| null)` | Method | A renderer's tile texture and raw pool bytes; tile capacity and its warning use the smallest registered. The slide renderers register through `SlideBudgetRegistration` and unregister slides they stop drawing |

## 8. Mesh Rendering (global)

| Feature | Kind | Notes |
|---|---|---|
| `meshXRay` | Prop | 0–1 opacity in 3D |
| `meshThicknessOn2D` | Prop | Clip to ±N mm of slice plane |
| `meshCrosscutWidth` | Prop | Line width (device px) of crosscut/crosscut2 |

## 9. Drawing / Segmentation

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `drawIsEnabled` | Prop | No | Pen on/off |
| `drawPenValue` | Prop | No | Label index |
| `drawPenSize` | Prop | No | |
| `drawPenShape` | Prop | No | `PEN_SHAPE.RECTANGLE` (default), `PEN_SHAPE.CIRCLE` brush footprint, or `PEN_SHAPE.SPHERE` 3D ball (round in mm) |
| `drawIsFillOverwriting` | Prop | No | |
| `drawTool` | Prop | No | `DrawTool`: `'pen' \| 'wand' \| 'bucket'` (default `'pen'`). What a draw click does |
| `drawOpacity`, `drawRimOpacity`, `drawRimWidth` | Prop | No | Rim width in device pixels |
| `drawColormap` | Prop | No | Label colormap with IDs 0..255; throws otherwise |
| `drawingVolume` | Prop (get/set) | No | `NVImage \| null` |
| `drawingColormaps` | Prop (get) | No | Label colormaps with IDs 0..255 |
| `createEmptyDrawing()` | Method | No | |
| `closeDrawing()` | Method | No | Destroys drawingVolume |
| `drawUndo()`, `drawRedo()` | Method | No | Circular undo buffer; undo past the oldest wraps to the newest |
| `drawBucketFill(mm, sliceType?)` | Method | No | Paint bucket: fills the clicked label's connected region (2D in `sliceType`'s plane, else 3D) with the pen value; one undo step; returns voxels filled |
| `drawShapeFill(shape, startMm, endMm, sliceType?)` | Method | No | Circle/rectangle (slice plane) or sphere from mm drag points; one undo step |
| `refreshDrawing()` | Method | No | Force GPU upload |
| `saveDrawing(filename?)` | Method | Yes | Returns `Uint8Array` or triggers download |
| `loadDrawing(…)` | Method | Yes | |
| `drawPenAutoClose`, `drawPenFilled` | Prop | No | |
| `maxDrawUndoBitmaps` | Prop | No | Default 8 |
| `slideTool` | Prop (get/set) | No | `SlideDrawTool`: `'pen' \| 'eraser' \| 'bucket' \| 'filled' \| 'wand' \| 'vector'`. Selects the active tool for slide drawing |

`slideTool` applies to whole-slide (WSI) drawing, which is a separate surface
from the volume pen above: `slideDrawAt`, `slideDrawEnd`, `slideDrawUndo`,
`slideWandTolerance` and `slideVector`. Only the tool selector is listed here.

## 10. Vector Annotations

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `annotationIsEnabled` | Prop | No | |
| `annotationActiveLabel`, `annotationActiveGroup` | Prop | No | |
| `annotationBrushRadius` | Prop | No | |
| `annotationIsErasing` | Prop | No | |
| `annotationIsVisibleIn3D` | Prop | No | |
| `annotationIsGrabbable`, `annotationIsCut` | Prop | No | Host predicates (functions, default `null`): which shapes can be grabbed, erased, merged or cut; which shapes of another label a new shape cuts (false: they overlap). Not saved or serialized |
| `annotationStyle` | Prop | No | `AnnotationStyle` |
| `annotationTool` | Prop | No | `AnnotationTool` union |
| `annotations` | Prop (get) | No | `readonly VectorAnnotation[]` |
| `selectedAnnotation`, `selectAnnotation(id)` | Prop / Method | No | |
| `addAnnotation(a)`, `removeAnnotation(id)`, `clearAnnotations()` | Method | No | |
| `annotationUndo()`, `annotationRedo()`, `clearAnnotationHistory()` | Method | No | `clearAnnotationHistory` forgets the steps (after adding loaded shapes earlier steps lack) |
| `getAnnotationsJSON()` / `loadAnnotationsJSON(json)` | Method | No | Round-trip through Swift |

## 11. Measurements

| Feature | Kind | Notes |
|---|---|---|
| `measureLineColor`, `measureTextColor`, `isMeasureUnitsVisible` | Prop | Style slide-pane rulers; volume measurements take the annotation style |
| Drag modes `measurement` (2) and `angle` (7) | Enum | Set via `primaryDragMode`/`secondaryDragMode`; a finished drag adds a `measureLine` / `measureAngle` annotation |

## 12. Interaction

| Feature | Kind | Notes |
|---|---|---|
| `primaryDragMode`, `secondaryDragMode`, `middleDragMode` | Prop | `DRAG_MODE` enum: `none(0)`, `contrast(1)`, `measurement(2)`, `pan(3)`, `slicer3D(4)`, `callbackOnly(5)`, `roiSelection(6)`, `angle(7)`, `crosshair(8)`, `windowing(9)`, `crosshairPan(10)` (click sets crosshair, drag past 4 CSS px pans), `slice(11)` (vertical drag steps slices like the wheel) |
| `setDragMode(modeOrString)` | Method | Convenience |
| `isSnapToVoxelCenters` | Prop | |
| `windowingStep`, `isWindowingUpperBoundOnly` | Prop | Windowing drag gain `[width, center]`; upper-bound-only moves just calMax (PET) |
| `pickAt(x, y, { moveCrosshair? })` | Method | Depth-pick a canvas pixel as a double-click does; on a channel stack any drawn channel answers |
| `pickRay(x, y)` | Method | World ray `{ origin, dir }` (mm) under a canvas pixel on the 3D render tile, answering over empty space too; null off it. Not an MCP tool (canvas pixels) |
| `isYoked3DTo2DZoom` | Prop | |
| `isViewModeHotKeyEnabled` | Prop | V key cycles `sliceType` of the viewer under the pointer; off by default |
| `isKeyboardShortcutEnabled` | Prop | A/C clip-plane and H/J/K/L, Ctrl+U/D crosshair keys; off by default |
| `isLegendToggleEnabled` | Prop | Legend colour-box click hides/shows a volume label (`hiddenLabels`); hidden labels show as a colour outline; name click still moves the crosshair; off by default |
| `moveCrosshairInVox(di, dj, dk)` | Method | Keyboard/button navigation |
| `getCrosshairPos()` / `setCrosshairPos([x,y,z])` | Method | |
| `sampleVolumes(mm?)` / `sampleMeshes(mm?)` | Method | Values and labels at a point (default: the crosshair) |
| `vox2frac([i,j,k])` | Method | |
| `vox2mm([i,j,k], volumeIndex?)` | Method | RAS voxel to world mm; base volume by default, `null` without that volume |
| `mm2vox([x,y,z], volumeIndex?)` | Method | World mm to a fractional RAS voxel; base volume by default, `null` without that volume |
| `createOnLocationChange(axCorSag?)` | Method | Emit location event |

**Note for touch devices:** There is currently no public
`setTouchEventConfig` / `setMouseEventConfig`. Default drag modes apply to both
pointer and touch. For iOS/iPadOS you'll likely want `primaryDragMode =
DRAG_MODE.crosshair` plus long-press or two-finger gestures wired in SwiftUI
and forwarded through `moveCrosshairInVox` / `pan2Dxyzmm` / `azimuth` / etc.

## 13. Constructor Options (`NiiVueOptions`)

All flat keys; mirrors the prop list above. Grouping (from source):

- **Infrastructure** (set once): `backend`, `isAntiAlias`, `devicePixelRatio`,
  `bounds`, `showBoundsBorder`, `boundsBorderColor`, `boundsBorderThickness`,
  `font`, `matcaps`, `isDragDropEnabled`, `logLevel`, `thumbnail`.
- **Scene**: `azimuth`, `elevation`, `crosshairPos`, `pan2Dxyzmm`,
  `scaleMultiplier`, `gamma`, `backgroundColor`, `clipPlaneColor`,
  `isClipPlaneCutaway`.
- **Layout**: `sliceType`, `mosaicString`, `showRender`, `multiplanarType`,
  `heroFraction`, `heroSliceType`, `heroPosition`, `isEqualSize`, `isMosaicCentered`,
  `tileMargin`, `isRadiological`, `isSagittalNoseLeft`, `sliceAlignment`,
  `rotation2D`,
  `isFlipped2DHorizontal`, `isFlipped2DVertical`, `customLayout`.
- **UI**: all §6 props.
- **Volume**: all §7 props.
- **Mesh**: all §8 props.
- **Draw**: all §9 props (except methods).
- **Interaction**: all §12 props (except methods).
- **Annotation**: all §10 props (except methods and the predicates).

## 14. Fonts, Colormaps, Matcaps

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `setFont(NVFontData)` | Method | Yes | In-memory atlas |
| `setFontFromUrl({ atlas, metrics })` | Method | Yes | Remote atlas + JSON metrics |
| `colormaps` | Prop (get) | No | Registered names (`string[]`) |
| `hasColormap(name)` | Method | No | |
| `colormapWindow(name)` | Method | No | `[min, max]` display window a map brings (e.g. `ct_bones` 180..600), else `null` |
| `lookupColorMap(name)` | Export | No | Returns `ColorMap \| null`; some built-ins (e.g. `ct_bones`) carry a `min`/`max` display window, applied on load and when `setVolume` changes the colormap |
| `lutrgba8(name, invert?)` | Export | No | 256 RGBA entries (`Uint8ClampedArray`) |
| `addColormap(name, ColorMap)` | Method | No | `{ R, G, B, A?, I?, labels? }` |
| `addColormapFromUrl(url, name?)` | Method | Yes | |
| `addChannelColormap(rgb)` | Export | No | Registers a black-to-`rgb` ramp named `#rrggbb` (an exact omero colour) and returns the name |
| `colormapNames(kind?)` | Method | No | `'continuous'` / `'label'` filter |
| `loadMatcap(nameOrUrl)` | Method | Yes | |

## 15. Events (`addEventListener` / `removeEventListener`)

All events are standard `CustomEvent`s on the controller. Detail payload types
are exported from the package.

| Event | Detail type | When |
|---|---|---|
| `locationChange` | `NiiVueLocation` | Crosshair moved or volumes changed (voxel + mm + intensities; `string` names the unit when not mm, e.g. µm) |
| `frameChange` | `{volume, frame}` | 4D frame changed |
| `dragRelease` | `DragReleaseInfo` | End of any drag on a 2D slice; `button` says which |
| `pointerUp` / `doubleClick` | `{x, y, button, hit}` | `hit` is the tile, as `hitTest` |
| `legendLabelClick` | `{label, labelValue?, centroid?}` | Legend entry clicked, unless the click toggled visibility |
| `volumeLoaded` / `meshLoaded` | `{volume}` / `{mesh}` | |
| `volumeRemoved` / `meshRemoved` | `{volume, index}` / `{mesh, index}` | |
| `volumeUpdated` / `meshUpdated` | `{index, …, changes}` | After `setVolume` / `setMesh` |
| `volumeOrderChanged` | `{volumes}` | After reorder |
| `documentLoaded` | `{errors}` | After `loadDocument()` finishes; `errors` lists any scene items that failed to load |
| `viewAttached` / `viewDestroyed` | attach detail / none | |
| `canvasResize` | `{width, height}` | |
| `azimuthElevationChange` | `{azimuth, elevation}` | |
| `clipPlaneChange` | `{clipPlane}` | |
| `sliceTypeChange` | `{sliceType}` | |
| `penValueChanged` | `{penValue}` | |
| `drawingChanged` | `{action}` | stroke/create/close/undo/redo |
| `drawingEnabled` | `{isEnabled}` | |
| `annotationChanged` | `{action, added, updated, removed}` | Every annotation change |
| `colormapAdded` | `{name}` | |
| `change` | `{property, value}` | Generic property-change firehose |

**Bridge pattern:** inside the WebView, attach a listener for each event you
care about, then `window.webkit.messageHandlers.<name>.postMessage(detail)` to
deliver it to a `WKScriptMessageHandler` in Swift. Use `change` as a catch-all
to stay in sync with controller-initiated prop changes (e.g. user rotates with
a drag and `azimuth` updates — Swift state needs to follow).

## 16. Saving & Export

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `saveVolume(index, SaveVolumeOptions)` | Method | Yes | NIfTI download or bytes |
| `saveMesh(index, opts)` | Method | Yes | Formats: STL, MZ3, OBJ, IWM |
| `saveBitmap(opts)` | Method | Yes | Screenshot |
| `saveDrawing(filename?)` | Method | Yes | NIfTI label volume |
| `serializeDocument()` | Method | No | Returns CBOR `Uint8Array` |
| `saveDocument(filename?)` | Method | No | Async; downloads a gzipped CBOR `.nvd` (plain text for `.json`). A matcap from `opts.matcaps` is saved by its name (`'cortex'`), not its URL |
| `copyToClipboard()` / `pasteFromClipboard(files?)` | Method | No | Cmd/Ctrl+C/V over the canvas: a PNG plus (Chromium) a scene that links unedited URL data; gated by `isDragDropEnabled` |
| `loadDocument(urlOrFile)` | Method | Yes | Reverse of save. A matcap saved by name is looked up in this instance's `matcaps`; see §7 |
| `loadDocument(src, { resolveUrl })` | Method | Yes | Maps each linked URL to another URL, a `File`, or `null` to skip it, or a promise of one |
| `loadDocument(src, { resolveSource })` | Method | Yes | Reopens a lazy or streamed volume, or the slide plane (`slide: true`; saved focal plane / time point reselected), from its saved source descriptor (URL without query or credentials) with the host's credentials (a slide's saved `attribution` is passed too); a newer `loadDocument`, `loadVolumes` or `loadImage` aborts a pending restore |
| `loadDocument(src, { spatialUnit })` | Method | Yes | `'um'`, `'mm'` or `'m'`: the unit of positions in a document from before version 12, overriding what its volumes give |
| `volumeWriteExtensions`, `volumeExtensions` | Prop (get) | No | |

For a native shell, prefer `serializeDocument()` + `saveBitmap()` returning the
`Uint8Array`, then hand bytes back to Swift via `postMessage` (ArrayBuffer
serializes as base64 or can be transferred). Avoid the built-in `saveDocument`
auto-download path on iOS.

## 17. Multi-instance / Sync

| Feature | Kind | Notes |
|---|---|---|
| `broadcastTo(targets?, SyncOpts?)` | Method | Sync two controllers sharing a canvas or running in split view |
| `bounds` (ctor) + `setBounds([x1,y1,x2,y2])` | Method | Normalized [0..1] sub-canvas region |

## 18. Extension Context (stable plugin API)

| Feature | Kind | Notes |
|---|---|---|
| `createExtensionContext()` | Method | Returns `NVExtensionContext` |
| `context.backgroundVolume` | Prop (getter) | `{img, hdr, dims, voxelSizeMM, calMin, calMax, robustMin/Max, globalMin/Max, imgRAS, imgRASRegion}` |
| `context.drawing` | Prop (getter) | `{bitmap, dims, voxelSizeMM, update, updateRegion, pushUndo, refresh, acquireSharedBuffer}` |
| `context.volumes` | Prop (getter) | `readonly NVImage[]` |
| `context.on(type, listener)` / `.off(…)` | Method | Supports all `NVEventMap` + slice pointer events |
| `slicePointerMove` / `slicePointerUp` / `slicePointerLeave` | Event | `SlicePointerEvent` with `voxel`, `mm`, `sliceType`, `canvasX/Y`, `pointerEvent` |
| `context.vox2mm` / `context.mm2vox` | Method | Coordinate conversions |
| `context.createEmptyDrawing()` / `closeDrawing()` / `drawUndo()` / `refreshDrawing()` | Method | |
| `context.addVolume(vol)` / `removeAllVolumes()` | Method | |
| `context.registerVolumeTransform(t)` / `applyVolumeTransform(name, vol, opts?)` | Method | |
| `context.dispose()` | Method | Releases listeners |

Exported helpers: `getImageDataRAS(volume)` (RAS voxel-order `Float32Array`,
zero-copy when possible), `getVoxelValue(volume, x, y, z, frame)` (one scaled voxel).

## 19. Volume Transforms

| Feature | Kind | Notes |
|---|---|---|
| `volumeTransforms` | Prop (get) | Registered transform names |
| `volumeTransform` | Prop (get) | Name→function map |
| `getVolumeTransformInfo(name)` | Method | `TransformInfo \| undefined` |
| `registerVolumeTransform(VolumeTransform)` | Method | |
| `applyVolumeTransform(name, vol, opts?)` | Method (via extension context) | |

No transforms are built in. `@niivue/nv-ext-image-processing` ships `conform`
(1mm isotropic), `connectedLabel`, `otsu` and `removeHaze`. Drawing
segmentation / interpolation tools ship in `@niivue/nv-ext-drawing`.

## 20. 4D Volumes

| Feature | Kind | Async | Notes |
|---|---|---|---|
| `getFrame4D(id)` | Method | No | Current frame index |
| `setFrame4D(id, frame)` | Method | Yes | Resolves with the frame shown |
| `NVChunkedVolume` lazy frames | Method | Yes | `loadChunkedVolume(source, { frame, frameGroup })`, `setFrame(t)`: a streamed source with `frames` switches time points, the whole group in one update |
| `loadDeferred4DVolumes(id)` | Method | Yes | Pull remaining frames |
| `isGraphVisible`, `graphNormalizeValues`, `graphIsRangeCalMinMax` | Prop | — | 4D graph overlay |
| `frameChange` event | Event | — | |

## 21. Exported Enums & Types

From the package root (`@niivue/niivue`):

- **Enums/constants:** `DRAG_MODE`, `SLICE_TYPE`, `SHOW_RENDER`, `NiiDataType`.
- **Default export:** `NiiVue` (also named export).
- **Core types:** `NiiVueOptions`, `NiiVueLocation`, `NiiVueLocationValue`,
  `NVImage`, `NVMesh`, `NVMeshLayer`, `NVTractOptions`, `NVConnectomeOptions`,
  `NVFontData`, `ColorMap`, `CustomLayoutTile`, `BackendType`, `NIFTI1`,
  `NIFTI2`, `TypedVoxelArray`, `SyncOpts`, `SaveVolumeOptions`, `ViewHitTest`,
  `DragReleaseInfo`, `FocusBox`, `ImageFromUrlOptions`, `MeshFromUrlOptions`,
  `LengthUnit`, `MeshLayerFromUrlOptions`, `VolumeUpdate`, `MeshUpdate`,
  `ReinitializeOptions`, `SlideDrawTool`, `DrawTool`.
- **Animation:** `AnimationTarget`, `VolumeAnimationTarget`,
  `MeshAnimationTarget`, `AnimationOptions`, `AnimationEasing`,
  `AnimationResult`, `AnimationEndReason`.
- **Events:** `NVEventMap`, `NVEventListener`, `NVEventTarget`, and every
  `*Detail` type.
- **Extension API:** `NVExtensionContext`, `BackgroundVolumeAccess`,
  `DrawingAccess`, `DrawingDims`, `NVExtensionEventMap`, `SharedBufferHandle`,
  `SlicePointerEvent`, `VoxelBox`.
- **Volume transforms:** `OptionField`, `ResultDefaults`, `TransformInfo`,
  `TransformOptions`, `VolumeTransform`.
- **Utilities:** `getImageDataRAS`, `getVoxelValue`, `spatialUnit`, `NVWorker`.
- **Sub-volume:** `extractSubVolume` (scaled Float32 NIfTI), `extractRawRegion`
  (raw typed voxels), `extractChunkBlock`, `subVolumeBox`, `subVolumeAffine`.
- **Writer options:** `WriteOptions`.
- **Logger:** `LogLevel`.

Package subpath entries also ship bundled asset barrels:
`@niivue/niivue/assets/fonts`, `@niivue/niivue/assets/matcaps`, plus explicit
`/webgpu` and `/webgl2` entry points if you want to pin a backend. Those two
pin the API surface, not the bundle: both currently pull a shared chunk that
contains each renderer, so neither is smaller than the universal entry. See
issue #175.

---

## SwiftUI ↔ WebView Bridging Notes

1. **Synchronous property writes** (§4–§10, §12) are fire-and-forget — send a
   tiny `evaluateJavaScript("nv.azimuth = \(value)", …)` from Swift. The
   setter internally triggers `drawScene()` on RAF, so batching multiple sets
   in one JS call coalesces into a single render.
2. **Async methods** (load/save/transform) — use a request-id pattern: Swift
   sends `{ id, method, args }`, JS awaits then posts `{ id, result }` back
   via `WKScriptMessageHandler`.
3. **Controller-initiated state** (user dragged crosshair, rotated 3D, etc.):
   subscribe to `locationChange`, `azimuthElevationChange`, `sliceTypeChange`,
   `frameChange`, `drawingChanged`, `volumeUpdated`, `volumeOrderChanged`,
   and (optionally) the generic `change` event. Forward the detail to Swift
   and update `@Published` state there.
4. **Large binary payloads** (loaded volume bytes, screenshots, serialized
   documents): prefer passing file URLs / `blob:` URLs where possible; when
   sending raw `Uint8Array` across the bridge, base64-encode for
   `postMessage` or use a `fetch`-to-Swift scheme handler
   (`WKURLSchemeHandler`) for larger-than-a-few-MB transfers.
5. **File loading from Swift storage:** register a `WKURLSchemeHandler` (e.g.
   `niivue://volume/<id>`) and pass those URLs to `loadVolumes`. This works
   on iOS where `file://` paths inside the app container are otherwise
   awkward for the WebView.
6. **Gesture ergonomics on iPadOS/iOS:** the WebView already receives
   touch events, but consider mapping Apple Pencil pressure/tilt to
   `drawPenSize` from SwiftUI rather than relying on the DOM's
   `PointerEvent.pressure` inside the WebView. Force-touch and Apple Pencil
   hover events are more reliably handled natively.
7. **Backend selection:** on Apple platforms WebGPU availability varies
   (Safari 17+ macOS, progressive on iOS). Pass `backend: 'webgl2'` in
   `NiiVueOptions` if you need deterministic behavior; otherwise omit and
   let NiiVue auto-select.
