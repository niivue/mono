/**
 * The part of a NiiVue instance the tools drive.
 *
 * Nothing here imports NiiVue: `View` names the members the handlers
 * touch, by NiiVue's own names and signatures, so the app passes its
 * instance and a test passes a fake. What the first tools needed is
 * required; everything after is optional, and a handler whose member is
 * missing refuses in words rather than failing, so a page whose NiiVue
 * lacks a feature still answers every other tool. NiiVue 1.0 has all
 * of them.
 */

import type { RegionSummary } from '../protocol'
import type { SlideAnnotationTool } from '../views'
import type { HostedControls } from './controls'
import type { DataPalette } from './data'

/** Three numbers by index: a plain array, a typed array, or gl-matrix's vec3. */
export type Triple = { [index: number]: number; readonly length: number }

/** A typed array of voxel values: NiiVue keeps a volume's `img` in one. */
export interface VoxelArray {
  readonly length: number
  readonly BYTES_PER_ELEMENT: number
  [index: number]: number
}

/**
 * A label table as NiiVue reads one: a colour per label, each for the
 * value in `I` at the same place, and the labels' names. `fetchLabelTable`
 * fills `I` and `A` in as NiiVue would when a table leaves them out.
 */
export interface LabelTable {
  R: number[]
  G: number[]
  B: number[]
  A: number[]
  I: number[]
  labels?: string[]
}

/** A volume as `View.loadVolumes` and `View.addVolume` take it: NiiVue's `ImageFromUrlOptions`, in part. */
export interface VolumeToLoad {
  limitFrames4D?: number
  isLazy4D?: boolean
  urlIndex?: string | File
  /** An address, or a `File` such as the TIFF and OME-Zarr loaders build. */
  url: string | File
  name?: string
  colormap?: string
  colormapNegative?: string
  opacity?: number
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
}

/** What `View.setVolume` can change about a volume: NiiVue's `VolumeUpdate`. */
export interface VolumeUpdate {
  colormap?: string
  colormapNegative?: string
  opacity?: number
  visible?: boolean
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  colormapType?: number
  isTransparentBelowCalMin?: boolean
  frame4D?: number
  isColormapInverted?: boolean
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
  isNearestInterpolation?: boolean
  isColormapAlphaKept?: boolean
  atlasOutline?: number
  hiddenLabels?: number[]
  selectedLabels?: number[]
  modulateAlpha?: number
}

/** NiiVue's `VolumeHistogram`. */
interface VolumeHistogram {
  counts: ArrayLike<number>
  min: number
  max: number
  voxels: number
  coverage: 'volume' | 'level' | 'sample'
  level?: number
  frame: number
  generation: string
}

/** A volume as NiiVue keeps it once loaded, in the part the tools read. */
export interface ShownVolume {
  name: string
  /** NIfTI code of the unit the file stated; world coordinates are in mm. */
  spatialUnit?: number
  /** Voxel size in mm at 1 to 3, as NiiVue keeps it. */
  pixDimsRAS?: ArrayLike<number>
  /** NiiVue's id for it, which `setModulationImage` and the 4D loaders take. */
  id?: string
  /** Where it was fetched from; absent for a file the person dropped in. */
  url?: string
  colormap?: string
  colormapNegative?: string
  opacity?: number
  /** The display window: the intensities drawn as the darkest and brightest colours. */
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  /** The image's default window, which a NaN bound asks for. */
  robustMin?: number
  robustMax?: number
  /** The intensities the volume actually spans. */
  globalMin?: number
  globalMax?: number
  visible?: boolean
  /** For a 4D volume, the frame shown and how many there are, and how many the file holds. */
  frame4D?: number
  nFrame4D?: number
  nTotalFrame4D?: number
  /** Frames fetched on demand (lazy OME-Zarr time): the frame shown and how many there are. */
  frameSource?: { count: number; frame: number }
  isColormapInverted?: boolean
  colormapType?: number
  isTransparentBelowCalMin?: boolean
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
  isNearestInterpolation?: boolean
  isColormapAlphaKept?: boolean
  atlasOutline?: number
  hiddenLabels?: number[]
  selectedLabels?: number[]
  modulateAlpha?: number
  /** The label table it is drawn with, when it is a label map. */
  colormapLabel?: unknown
  /** The voxel grid, NIfTI style: [ndim, nx, ny, nz, nt, ...]. */
  dims?: ArrayLike<number>
  /**
   * The raw voxel values, every frame, in the file's own datatype; an RGB
   * or RGBA volume holds a byte per channel. Absent once a chunked source
   * streams it.
   */
  img?: VoxelArray | null
  /** The principal diffusion directions a tensor reader kept, x then y then z, for `loadImgV1`. */
  v1?: Float32Array
  /** The brick grid it is rendered through, when it is chunked. */
  chunkPlan?: {
    gridDims: ArrayLike<number>
    chunks?: ArrayLike<unknown>
  } | null
  /** How far its bricks are spread apart in the render, when they are. */
  chunkExplode?: { enabled?: boolean; scale?: ArrayLike<number> } | null
}

/** A mesh's overlay layer as NiiVue keeps it: `NVMeshLayer`, in the part the tools read. */
export interface ShownMeshLayer {
  name?: string
  url?: string | string[]
  colormap?: string
  colormapNegative?: string
  opacity?: number
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  globalMin?: number
  globalMax?: number
  isColormapInverted?: boolean
  isTransparentBelowCalMin?: boolean
  isZeroTransparent?: boolean
  isAdditiveBlend?: boolean
  outlineWidth?: number
  frame4D?: number
  nFrame4D?: number
  isColorbarVisible?: boolean
  hiddenLabels?: number[]
  isHiddenLabelCulled?: boolean
}

/** A mesh as NiiVue keeps it once loaded: `NVMesh`, in the part the tools read. */
export interface ShownMesh {
  name?: string
  url?: string
  kind?: 'mesh' | 'tract' | 'connectome'
  opacity?: number
  color?: ArrayLike<number>
  shaderType?: string
  sliceShaderType?: string
  visible?: boolean
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
  layers?: ReadonlyArray<ShownMeshLayer>
  /** A triangulated mesh's vertices, x, y, z in world millimetres. */
  positions?: ArrayLike<number> | null
  tractOptions?: Record<string, unknown> | null
  connectomeOptions?: Record<string, unknown> | null
  /** A tract's source data: NiiVue's `NVTractData`, in the part the tools read. */
  trx?: ShownTractData | null
}

/** What a tract was loaded with: its groups and its per-vertex and per-streamline scalars, by name. */
interface ShownTractData {
  groups?: Readonly<Record<string, unknown>>
  dpv?: Readonly<Record<string, unknown>>
  dps?: Readonly<Record<string, unknown>>
  dpvMeta?: Readonly<Record<string, { globalMin?: number; globalMax?: number }>>
  dpsMeta?: Readonly<Record<string, { globalMin?: number; globalMax?: number }>>
}

/** A unit a mesh or an old document can be in. */
export const LENGTH_UNITS = ['um', 'mm', 'm'] as const
export type LengthUnit = (typeof LENGTH_UNITS)[number]

/** A mesh as `View.addMesh` takes it: NiiVue's `MeshFromUrlOptions`, in part. */
export interface MeshToLoad {
  url: string
  spatialUnit?: LengthUnit
  name?: string
  opacity?: number
  color?: [number, number, number, number]
  shaderType?: string
  sliceShaderType?: string
  visible?: boolean
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
  /** For matching CIFTI layers when the file states none. */
  anatomicalStructurePrimary?: string
  layers?: MeshLayerToLoad[]
}

/** What `View.setMesh` can change: NiiVue's `MeshUpdate`, in part. */
export type MeshUpdate = Omit<MeshToLoad, 'url' | 'layers'>

/** A layer as `View.addMeshLayer` takes it: NiiVue's `MeshLayerFromUrlOptions`, in part. */
export interface MeshLayerToLoad {
  /** A list is FreeSurfer labels, bound into one label layer. */
  url: string | string[]
  name?: string
  colormap?: string
  colormapNegative?: string
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  opacity?: number
  isColorbarVisible?: boolean
  isColormapInverted?: boolean
  colormapType?: number
  isTransparentBelowCalMin?: boolean
  isZeroTransparent?: boolean
  isAdditiveBlend?: boolean
  outlineWidth?: number
}

/** What `View.setMeshLayerProperty` can change: NiiVue's `NVMeshLayer`, in part. */
export type MeshLayerUpdate = Omit<MeshLayerToLoad, 'url' | 'name'> & {
  hiddenLabels?: number[]
  isHiddenLabelCulled?: boolean
}

/** How a signal is drawn: NiiVue's `NVSignalDisplay`. */
export interface SignalDisplay {
  average?: boolean
  mode?: 'real' | 'imag' | 'magnitude' | 'phase'
  ppmRange?: [number, number] | null
  ppmRef?: number | null
  useHz?: boolean
  halveFirstPoint?: boolean
  apodizeHz?: number
  phase0?: number
  phase1Ms?: number
  selectedColumns?: number[] | null
  isLegendVisible?: boolean
}

/** A note on a signal's graph: NiiVue's `SignalAnnotation`. */
export interface SignalAnnotation {
  text: string
  x: number
  y: number
  color?: [number, number, number, number]
}

/** A signal as NiiVue keeps it: `NVSignal`, in the part the tools read. */
export interface ShownSignal {
  id?: string
  name?: string
  url?: string
  kind?: 'physio' | 'spectroscopy'
  display?: SignalDisplay
  attachedToId?: string
  followsCrosshair?: boolean
  annotations?: SignalAnnotation[]
}

/** A signal as `View.loadSignals` and `View.addSignal` take it: NiiVue's `SignalFromUrlOptions`, in part. */
export interface SignalToLoad {
  url: string
  name?: string
  asSignal?: boolean
  display?: SignalDisplay
  attachToId?: string
  annotations?: SignalAnnotation[]
}

/** What `View.setSignal` takes. */
export interface SignalUpdate {
  display?: SignalDisplay
  attachToId?: string
  annotations?: SignalAnnotation[]
}

/** What NiiVue reports of the signal graph's range. */
export interface GraphRange {
  min: number
  max: number
  full: [number, number]
  axisLabel: string
  isWindowed: boolean
}

/** A box NiiVue outlines on the render: corners in mm, colour 0 to 1, edges in pixels. */
export interface FocusBox {
  min: [number, number, number]
  max: [number, number, number]
  color: number[]
  thickness: number
}

/** A flat convex polygon NiiVue outlines: three or more corners in mm, colour 0 to 1, edges in pixels. */
export interface PlaneOutline {
  cornersMM: [number, number, number][]
  color?: number[]
  width?: number
  isSliceVisible?: boolean
}

/** A vector annotation as NiiVue keeps it: `VectorAnnotation`. Passed through as JSON. */
export interface Annotation {
  id: string
  label: number
  group: string
  sliceType: number
  slicePosition: number
  anchorMM?: [number, number, number]
  polygons: unknown[]
  style: Record<string, unknown>
  stats?: Record<string, unknown>
  text?: string
  shape?: Record<string, unknown>
}

/** A tile of a custom layout: NiiVue's `CustomLayoutTile`. */
export interface LayoutTile {
  sliceType: number
  position: [number, number, number, number]
  sliceMM?: number
  fill?: boolean
}

/** Statistics over a volume's voxels: NiiVue's `DescriptiveStats`. */
export interface Descriptives {
  nVox: number
  mean: number
  stdev: number
  min: number
  max: number
  minMM?: Triple | null
  maxMM?: Triple | null
  nVoxNot0: number
  meanNot0: number
  stdevNot0: number
  minNot0: number
  maxNot0: number
  volumeMM3: number
  volumeML: number
}

/** A named volume transform, as NiiVue describes it: `TransformInfo`. */
export interface TransformInfo {
  name: string
  description: string
  options: Array<{
    name: string
    label: string
    type: 'checkbox' | 'select'
    default: unknown
    options?: unknown[]
  }>
}

/** A translation, rotation and scale to apply to a volume: NiiVue's `AffineTransform`. */
export interface AffineTransform {
  translation: [number, number, number]
  rotation: [number, number, number]
  scale: [number, number, number]
}

/** The render camera when it is placed rather than turned: NiiVue's `NVGlobalCamera`. */
export interface GlobalCamera {
  /** In scene units, the units instance positions are in. */
  position: [number, number, number]
  /** Radians, 0 looking down -z. */
  yaw?: number
  /** Radians. */
  pitch?: number
  /** Degrees. */
  fov?: number
  near?: number
  far?: number
}

/**
 * One thing NiiVue draws when it is given instances: NiiVue's `NVInstance`.
 * With `space: 'global3d'` (or a `position`), a volume rendered in a 3D
 * scene the global camera looks at; otherwise a tile of the canvas.
 */
export interface Instance {
  id: string
  /** Normalized canvas bounds, `[[x1, y1], [x2, y2]]`, y up. */
  bounds?: [[number, number], [number, number]]
  space?: 'canvas' | 'global3d'
  /** Where it sits in the scene, in scene units. */
  position?: [number, number, number]
  /** How wide it is in scene units: the volume's longest side spans this. */
  scale?: number | [number, number, number]
  /** Its rotation about x, y and z, in radians. */
  orientation?: [number, number, number]
  /** The volume it draws, by name or address; the base when none matches. */
  volumeId?: string
}

/** What NiiVue was built with and keeps: the instances and the global camera. */
export interface InfrastructureOptions {
  instances?: Instance[]
  globalCamera?: GlobalCamera
  /** Matcap name to URL, so a matcap is reported by name. */
  matcaps?: Record<string, string>
}

/** The 2D pan and zoom of the canvas: NiiVue's `CanvasViewport`. */
export interface Viewport {
  pan: [number, number]
  zoom: number
}

/** What is under a canvas point: NiiVue's `ViewHitTest`. */
export interface HitTest {
  isRender: boolean
  sliceType: number
  normalizedX: number
  normalizedY: number
  tileIndex: number
}

/** A canvas point in a tile: NiiVue's `CanvasTilePoint`. */
export interface TilePoint {
  tileIndex: number
  x: number
  y: number
}

/** A volume a named transform made: NiiVue's `NVImage`, which `addVolume` takes as it is. */
/** A transform of a loaded volume into a new one, as `View.volumeTransform` keeps them. */
export type VolumeTransform = {
  transform(
    volume: ShownVolume,
    options?: Record<string, unknown>,
  ): Promise<TransformedVolume>
}['transform']

export interface TransformedVolume {
  name?: string
  hdr?: unknown
  img?: unknown
}

/** A colormap as `View.addColormap` takes it. */
export interface ColormapToAdd {
  R: number[]
  G: number[]
  B: number[]
  A?: number[]
  I?: number[]
  labels?: string[]
  codes?: string[]
}

/** What a document's settings do on save or load. */
export interface DocumentOptions {
  settings?: { neverSave?: string[]; alwaysSave?: string[] }
  format?: 'json' | 'cbor'
}

/** What `View.animateTo` moves to: NiiVue's `AnimationTarget`. */
export interface AnimationTarget {
  azimuth?: number
  elevation?: number
  scaleMultiplier?: number
  renderPan?: [number, number]
  pan2Dxyzmm?: [number, number, number, number]
  crosshairMM?: [number, number, number]
  clipPlanes?: Record<number, [number, number, number]>
  volumes?: Record<
    number,
    { calMin?: number; calMax?: number; opacity?: number; frame4D?: number }
  >
  meshes?: Record<number, { opacity?: number }>
}

/** How `View.animateTo` runs: NiiVue's `AnimationOptions`, in part. */
export interface AnimationOptions {
  duration?: number
  easing?: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'
  angles?: 'shortest' | 'literal'
  interruptOnInput?: boolean
}

/** How a move ended: NiiVue's `AnimationResult`. */
export interface AnimationResult {
  completed: boolean
  reason:
    | 'finished'
    | 'stalled'
    | 'failed'
    | 'superseded'
    | 'input'
    | 'stopped'
    | 'destroyed'
  elapsedMs: number
  /** With `failed`: the parts whose final write failed, as `azimuth`, `volumes[1]`. */
  failed?: string[]
}

export interface View {
  canvas: HTMLCanvasElement | null
  /** The volumes on show, the base first. NiiVue keeps how each was loaded on it. */
  volumes: ReadonlyArray<ShownVolume>
  azimuth: number
  elevation: number
  /**
   * The crosshair as fractions of the volume. Read live; moved by assigning
   * three numbers, which NiiVue's setter turns into its events (`change`,
   * `locationChange`) and its pan-follows-crosshair, as a click would.
   */
  crosshairPos: Triple
  /** The crosshair in world millimetres. */
  getCrosshairPos(): Triple
  /** RAS voxel indices to world millimetres; null with no volume. */
  vox2mm?(vox: Triple): Triple | null
  /** Every volume's value at a point in mm. */
  sampleVolumes?(mm: [number, number, number]): ReadonlyArray<object>
  /** The nearest vertex of every triangulated mesh to a point in mm. */
  sampleMeshes?(mm: [number, number, number]): ReadonlyArray<object>
  getClipPlaneDepthAziElev(index: number): [number, number, number]
  setClipPlane(plane: number[]): void
  /** Replaces every volume on show with these. */
  loadVolumes(volumes: VolumeToLoad[]): Promise<unknown>
  /** Adds one volume over those on show, keeping them: one to fetch, or one a transform made. Gives it as shown, or null if a newer load dropped it. */
  addVolume(
    volume: VolumeToLoad | TransformedVolume,
  ): Promise<ShownVolume | null>
  /** @internal Called before slow work whose result is then added; the check it gives is false once a newer load supersedes that. */
  _claimVolumeAdd?(): () => boolean
  /** Fetches a volume without adding it, for `addVolume` to take later. */
  prepareVolume?(
    volume: VolumeToLoad,
  ): Promise<TransformedVolume & { colormap?: string }>
  /** Changes how a loaded volume is drawn, keeping the rest as it is. */
  setVolume?(
    volumeIndex: number,
    update: VolumeUpdate,
  ): Promise<unknown> | unknown
  /**
   * The view layout, by NiiVue's numbers (`views.ts` names them). Each is
   * read live and set by assignment, which NiiVue 1.0 turns into its
   * `change` event and a redraw. A page whose NiiVue has none of them
   * cannot answer `set_view`.
   */
  sliceType?: number
  multiplanarType?: number
  mosaicString?: string
  showRender?: number
  isRadiological?: boolean
  /** Sagittal nose direction; null follows `isRadiological`. Absent before NiiVue had it. */
  isSagittalNoseLeft?: boolean | null
  /** Where 2D tiles draw orientation text. Absent before NiiVue had it. */
  orientationTextPosition?: 'edges' | 'corner'
  /** What 2D slices line up with. Absent before NiiVue had it. */
  sliceAlignment?: 'world' | 'image'
  /** Clockwise 2D turn (0/90/180/270) and on-screen flips. Absent before NiiVue had them. */
  rotation2D?: 0 | 90 | 180 | 270
  isFlipped2DHorizontal?: boolean
  isFlipped2DVertical?: boolean
  isColorbarVisible?: boolean
  /** Schedules a frame. NiiVue 1.0 draws it on the next animation frame, not now. */
  drawScene(): unknown
  /** Fits the canvas's drawing buffer to its box; NiiVue 1.0 has it. */
  resize?(): void
  /** The pixel ratio NiiVue sizes the canvas by, honouring forceDevicePixelRatio. */
  effectiveDevicePixelRatio?: number
  /**
   * NiiVue 1.0's render backend, whose `render()` draws a frame now, and
   * which skips frames while `isBusy`: during an async texture upload, as
   * after a 4D frame change. Null while NiiVue creates or recreates it.
   * `render` returns false when it drew nothing (before #596 it returns
   * nothing).
   */
  view?: {
    render(): unknown
    isBusy?: boolean
    /** Top-left of this instance's drawn rect on the canvas, in pixels. */
    boundsOffsetX?: number
    boundsOffsetY?: number
  } | null
  /**
   * NiiVue 1.0's capture: renders a frame now and returns this instance's
   * drawn region, or null when no frame could be drawn.
   */
  getCanvasImage?(): ImageData | null
  model: {
    mm2scene(mm: number[]): Triple
    scene2mm(frac: number[]): Triple
  }

  // Volumes beyond the first tools.
  removeVolume?(index: number): Promise<unknown>
  removeAllVolumes?(): Promise<unknown>
  moveVolumeUp?(index: number): Promise<unknown>
  moveVolumeDown?(index: number): Promise<unknown>
  moveVolumeToTop?(index: number): Promise<unknown>
  moveVolumeToBottom?(index: number): Promise<unknown>
  getDescriptives?(options: {
    volumeIndex?: number
    masks?: Array<number | { index: number; values: number[] }>
    isDrawingMask?: boolean
    drawPenValues?: number[]
  }): Descriptives | null
  /** `percentiles` is [low, high] in percent of all the data; by default NiiVue uses [2, 98] of the central half of each axis. */
  recalculateCalMinMax?(
    volumeIndex: number,
    frame?: number,
    percentiles?: readonly [number, number],
  ): Promise<unknown>
  /** NiiVue's cached intensity histogram; null when nothing is in memory to count, or RGB. */
  volumeHistogram?(
    volumeIndex: number,
    options?: { bins?: number; frame?: number },
  ): VolumeHistogram | null
  /** Depth-picks canvas device pixel (x, y) as a double-click does: the world point drawn there, or null. */
  pickAt?(
    x: number,
    y: number,
    options?: { moveCrosshair?: boolean },
  ): Promise<Triple | null>
  /** Draw a 3-frame float vector field (or a volume's stored V1) as direction colours; false when it has none. */
  loadImgV1?(
    volumeIndex: number,
    isFlipX?: boolean,
    isFlipY?: boolean,
    isFlipZ?: boolean,
  ): Promise<boolean>
  loadDeferred4DVolumes?(id: string): Promise<unknown>
  setModulationImage?(
    targetId: string,
    modulatorId: string,
    modulateAlpha?: number,
  ): Promise<unknown>
  setAtlasOutline?(outline: number, volumeIndex?: number): unknown
  getVolumeAffine?(index: number): number[][]
  setVolumeAffine?(index: number, affine: number[][]): Promise<unknown>
  resetVolumeAffine?(index: number): Promise<unknown>
  applyVolumeTransform?(
    index: number,
    transform: AffineTransform,
  ): Promise<unknown>
  volumeTransforms?: readonly string[]
  getVolumeTransformInfo?(name: string): TransformInfo | undefined
  /**
   * Each named transform as a function of a loaded volume, giving a new
   * one. A method signature, so a NiiVue whose transforms take its own
   * volume class fits: the handler only ever passes a volume of this view.
   */
  volumeTransform?: Record<string, VolumeTransform>
  vox2frac?(vox: [number, number, number]): [number, number, number]
  moveCrosshairInVox?(di: number, dj: number, dk: number): unknown
  /**
   * Writes new raw voxel values into a loaded volume and re-uploads them:
   * every frame, or the frame shown. Resolves once queued, not drawn.
   */
  updateVolumeData?(
    volumeIndex: number,
    data?: ArrayLike<number>,
  ): Promise<unknown>

  // Meshes.
  meshes?: ReadonlyArray<ShownMesh>
  meshShaders?: readonly string[]
  /** Gives the mesh added, or null if a newer load dropped it. */
  addMesh?(mesh: MeshToLoad): Promise<ShownMesh | null>
  removeMesh?(index: number): Promise<unknown>
  removeAllMeshes?(): Promise<unknown>
  setMesh?(index: number, update: MeshUpdate): Promise<unknown>
  /** Gives the layer added, or null if its mesh is gone. */
  addMeshLayer?(
    index: number,
    layer: MeshLayerToLoad,
  ): Promise<ShownMeshLayer | null>
  removeMeshLayer?(index: number, layer: number): Promise<unknown>
  setMeshLayerProperty?(
    index: number,
    layer: number,
    update: MeshLayerUpdate,
  ): Promise<unknown>
  setMeshLayerFrame4D?(
    index: number,
    layer: number,
    frame: number,
  ): Promise<unknown> | unknown
  setTractOptions?(
    index: number,
    options: Record<string, unknown>,
  ): Promise<unknown>
  setConnectomeOptions?(
    index: number,
    options: Record<string, unknown>,
  ): Promise<unknown>
  getTractGroups?(index: number): string[]
  /** Writes new vertex positions into a triangulated mesh and re-uploads them. */
  updateMeshPositions?(
    meshIndex: number,
    positions?: ArrayLike<number>,
  ): unknown

  // Signals and their graph.
  signals?: ReadonlyArray<ShownSignal>
  loadSignals?(signals: SignalToLoad[]): Promise<unknown>
  /** Gives the signal added, or null if a document replaced the scene. */
  addSignal?(signal: SignalToLoad): Promise<ShownSignal | null>
  removeSignal?(index: number): unknown
  removeAllSignals?(): unknown
  setSignal?(index: number, update: SignalUpdate): unknown
  setSignalCursorFraction?(fraction: number): unknown
  stepSignalCursor?(direction: number): unknown
  graphZoom?(factor?: number): unknown
  graphPan?(fraction: number): unknown
  graphResetView?(): unknown
  setGraphRange?(range: [number, number] | null): unknown
  getGraphRange?(): GraphRange | null
  /** Whether the graph is drawn at all; NiiVue 1.0 starts with it hidden. */
  isGraphVisible?: boolean

  // The clip planes and the camera beyond the first plane.
  setClipPlanes?(planes: number[][]): unknown
  setClipPlaneDepthAziElev?(
    depth: number,
    azimuth: number,
    elevation: number,
    index?: number,
  ): unknown
  setGlobalCamera?(camera: GlobalCamera): unknown
  /** Replaces the instances it draws; null goes back to the layout, and an empty list draws none. */
  setInstances?(instances: Instance[] | null): unknown
  /** The instances and global camera it holds now. */
  opts?: InfrastructureOptions
  centerRenderOnMM?(mm: [number, number, number]): boolean
  pan2Dxyzmm?: ArrayLike<number>
  renderPan?: ArrayLike<number>
  renderPivotMM?: ArrayLike<number> | null
  /** The render's zoom. */
  scaleMultiplier?: number
  getViewport?(): Viewport
  setViewport?(viewport: Viewport): unknown
  setBounds?(bounds: [number, number, number, number]): unknown
  clearBounds?(): unknown
  hitTest?(x: number, y: number): HitTest | null
  canvasToMM?(x: number, y: number): [number, number, number] | null
  mmToCanvas?(mm: [number, number, number]): TilePoint | null
  customLayout?: LayoutTile[] | null
  clearCustomLayout?(): unknown

  // Transitions.
  /** Moves the scene smoothly to `target`; resolves with how the move ended. */
  animateTo?(
    target: AnimationTarget,
    options?: AnimationOptions,
  ): Promise<AnimationResult>
  /** Ends the move under way where it is. */
  stopAnimation?(): void
  /** Whether a move is under way. */
  isAnimating?: boolean

  // Colormaps and fonts.
  colormaps?: readonly string[]
  colormapNames?(kind?: 'continuous' | 'label'): string[]
  drawingColormaps?: readonly string[]
  hasColormap?(name: string): boolean
  /** The window a colormap brings (the CT maps), which `setVolume` fills a left-out bound from. */
  colormapWindow?(name: string): [number, number] | null
  addColormap?(name: string, colormap: ColormapToAdd): string
  addColormapFromUrl?(url: string, name?: string): Promise<unknown>
  setFontFromUrl?(urls: { atlas: string; metrics: string }): Promise<boolean>

  // The drawing.
  createEmptyDrawing?(): unknown
  drawUndo?(): unknown
  drawRedo?(): unknown
  drawBucketFill?(mm: ArrayLike<number>, sliceType?: number): number
  closeDrawing?(): unknown
  loadDrawing?(url: string): Promise<boolean>
  saveDrawing?(filename?: string): Promise<unknown>
  drawingToSVG?(sliceType?: number, sliceIndex?: number): string | null
  drawShapeFill?(
    shape: number,
    startMm: ArrayLike<number>,
    endMm: ArrayLike<number>,
    sliceType?: number,
  ): boolean

  // Vector annotations.
  annotations?: ReadonlyArray<Annotation>
  selectedAnnotation?: string | null
  addAnnotation?(annotation: Annotation, isUndoable?: boolean): unknown
  removeAnnotation?(id: string, isUndoable?: boolean): unknown
  removeAnnotations?(ids: readonly string[], isUndoable?: boolean): unknown
  replaceAnnotations?(
    ids: readonly string[],
    added: readonly Annotation[],
    isUndoable?: boolean,
  ): unknown
  clearAnnotations?(): unknown
  selectAnnotation?(id: string | null): unknown
  setAnnotationText?(id: string, text: string): unknown
  /** Outline a shape given by its corners and anchor it on the layer the slice at its slicePosition shows. */
  placeAnnotation?(annotation: Annotation): Annotation
  annotationUndo?(): unknown
  annotationRedo?(): unknown
  getAnnotationsJSON?(): string
  loadAnnotationsJSON?(json: string): unknown
  annotationsToSVG?(sliceType?: number, slicePosition?: number): string | null
  /** The style an annotation drawn by hand takes: fillColor, strokeColor, strokeWidth. */
  annotationStyle?: Record<string, unknown>

  // Boxes outlined on the render.
  focusBox?: FocusBox | null
  lodBoxes?: FocusBox[] | null
  planeOutlines?: PlaneOutline[]

  // Documents and saving, each a download the browser makes.
  /** The app's own data, saved in documents. */
  customData?: unknown
  saveDocument?(filename?: string, options?: DocumentOptions): unknown
  loadDocument?(
    url: string,
    options?: { fill?: 'default' | 'current'; spatialUnit?: LengthUnit },
  ): Promise<unknown>
  saveVolume?(options: {
    filename?: string
    isSaveDrawing?: boolean
    volumeByIndex?: number
  }): Promise<unknown>
  saveMesh?(index: number, filename?: string): Promise<unknown>
  saveBitmap?(filename?: string, quality?: number): Promise<unknown>

  // The slide plane, for a whole-slide image.
  setSlidePlaneLevel?(level?: number): unknown
  /** Null without a slide plane. */
  readonly slidePlaneIndex?: { z: number; t: number } | null
  /** Focal plane and time point counts; null without a slide plane. */
  readonly slidePlanes?: { z: number; t: number } | null
  setSlidePlaneIndex?(index: { z: number; t: number }): Promise<boolean>
  setSlidePlaneInterpolation?(isNearest: boolean): unknown
  clearSlidePlane?(): unknown
  createSlideDrawing?(options?: { maxRaster?: number }): unknown
  clearSlideDrawing?(): unknown
  slideDrawUndo?(): unknown
  slideDrawEnd?(): unknown
  /** Null without a slide plane. */
  readonly slideChannels?: readonly Readonly<SlideChannel>[] | null
  setSlideChannel?(index: number, update: Partial<SlideChannel>): unknown
  readonly slideChannelBlend?: SlideChannelBlend | null
  setSlideChannelBlend?(blend: SlideChannelBlend): unknown
  readonly slideColorManagement?: boolean | null
  setSlideColorManagement?(on: boolean): unknown
  /** Cache only; at the crosshair without a point. Null without a plane (or the crosshair off it). */
  slideSampleAt?(x?: number, y?: number): SlideLocation | null
  /** slideSampleAt, fetching the level-0 tile first. */
  loadSlideSampleAt?(x?: number, y?: number): Promise<SlideLocation | null>

  // Chunked volumes.
  /** Tile a volume into a grid of bricks (or `null` to make it one texture again). */
  setVolumeChunkGrid?(
    index: number,
    grid: [number, number, number] | null,
  ): Promise<unknown>
  /** Spread a chunked volume's bricks apart in the render, or `null` to close them up. */
  setVolumeChunkExplode?(
    index: number,
    explode: { enabled?: boolean; scale?: [number, number, number] } | null,
  ): unknown
  /** The brick of the base volume holding a world-mm point, or -1 outside it. */
  chunkBrickIndexAt?(mm: ArrayLike<number>): number
  /** That brick's eight world-mm corners, where the render draws them, or null. */
  chunkBrickCornersAt?(
    mm: ArrayLike<number>,
  ): Array<[number, number, number]> | null
  /** An opacity multiplier per brick, or `null` to draw every brick alike. */
  setVolumeBrickOpacity?(
    index: number,
    opacity: ArrayLike<number> | null,
  ): unknown
  /** Resolves once the GPU rebuilds running or queued at the call have finished; NiiVue 1.0 has it. */
  whenUpdatesSettle?(): Promise<unknown>
  /** Resolves once every brick the render asked for is resident and drawn. */
  whenChunkStreamSettles?(): Promise<unknown>
  // Each report is NiiVue's own snapshot object, passed through as it is.
  chunkStreamStats?(): object | null
  chunkTimingStats?(): object
  resetChunkTiming?(): unknown
  lodCompensation?(): object
  rebakeChunkedOverlays?(): unknown

  // What the page's NiiVue is.
  backend?: string
  version?: string
  volumeExtensions?: readonly string[]
  meshExtensions?: readonly string[]
  volumeWriteExtensions?: readonly string[]
  meshWriteExtensions?: readonly string[]
}

/** A region as an atlas keeps it: what `list_regions` reports plus its voxel value. */
export interface AtlasRegion extends RegionSummary {
  value: number
}

/** What the core needs of an atlas: four questions over millimetre coordinates. */
export interface AtlasLike {
  regions(): readonly AtlasRegion[]
  regionAt(mm: readonly number[]): string | null
  valueAt(mm: readonly number[]): number
  nearestIn(
    value: number,
    mm: readonly number[],
  ): [number, number, number] | null
}

export interface LoadedVolume {
  url: string
  name: string
  /** Whether the volume is taken to be in MNI space. */
  mni: boolean
}

/** A label pinned to a point of the scene, as `set_labels` hands them to the page. */
export interface PointLabel {
  text: string
  /** The labelled point in world millimetres. */
  mm: [number, number, number]
  /**
   * The eight world-mm corners of the brick holding the point, where the
   * render draws them, when the volume is chunked: the page outlines it.
   */
  boxMM?: Array<[number, number, number]>
}

/** A NiiVue instance and the hooks an app fills in. Every hook is optional. */
export interface NiiVueHost {
  view: View
  /** The atlas, fetched if it has not been. Throws in words when it cannot be. */
  atlas?(): Promise<AtlasLike>
  /** Whether the atlas applies to the loaded volume. Taken as yes when absent. */
  atlasApplies?(): boolean
  /** Called before any answer is read off the scene: a page that sizes its canvas lazily does so here. */
  beforeAnswer?(): void
  /** Called with the new position after the core moves the crosshair. */
  moved?(frac: readonly number[]): void
  /** The place in words, as the app would say it to a person. May look something up first. */
  describe?(): string | Promise<string>
  /** Tells the person something changed that they did not do. */
  announce?(text: string): void
  /** Called after `load_volume`, `load_ome_zarr` or `load_tiff` has loaded one. */
  loaded?(volume: LoadedVolume): void
  /** State of the app's own the server should watch between calls. */
  extraState?(): Record<string, unknown>
  /** The name of the plane cut now, when the app has its own names. */
  planeName?(): string
  /** Draws these labels on the scene, replacing any drawn before; an empty list clears them. */
  labels?(labels: PointLabel[]): void
  /** How long a screenshot waits, in milliseconds, for bricks to arrive and for the render backend to free up. */
  screenshotWaits?: { settleMs?: number; busyMs?: number }
  /** The controls the page hosts for an agent; a page without one declines the control tools. */
  controls?: HostedControls
  /** The data the page can load by id; a page without one declines the data tools. */
  data?: DataPalette
  /** `@niivue/nv-ext-tile/zarr`, typically `() => import('@niivue/nv-ext-tile/zarr')`; a page without it declines `load_ome_zarr`. */
  omeZarr?: () => Promise<OmeZarrLoaders>
  /** `{ loadTiffVolumes }` from `@niivue/niivue`; a page without it declines `load_tiff`. */
  tiff?: TiffLoaders
  /** A slide viewer's annotations (NiiVue's `NVSlideController.annotations`); a page without them declines the slide annotation tools. */
  slideAnnotations?: SlideAnnotations
}

/** A slide annotation, as NiiVue's `SlideAnnotation`: points in slide base pixels. */
export interface SlideAnnotation {
  id: string
  tool: SlideAnnotationTool
  points: { x: number; y: number }[]
  label: string
  stats: { unit: string; length?: number; area?: number; perimeter?: number }
}

/** NiiVue's `NVSlideAnnotations`, as the tools use it. */
interface SlideAnnotations {
  list(): SlideAnnotation[]
  add(
    tool: SlideAnnotationTool,
    points: readonly { x: number; y: number }[],
    label?: string,
  ): SlideAnnotation | null
  remove(id: string): boolean
  setLabel(id: string, label: string): boolean
  clear(): void
}

/** A slide plane channel, as NiiVue's `NVChannel`; a default bound is NaN. */
export interface SlideChannel {
  name: string
  colormap: string
  calMin: number
  calMax: number
  visible: boolean
}

/** One channel's value at a slide pixel, as NiiVue's `NVSlideSample`. */
export interface SlideSample {
  channel: number
  name: string
  /** Null when missing; NaN (null in JSON) for a stored NaN. */
  value: number | null
  stored: number | null
  level: number | null
  /** Level 0 and not quantized. */
  exact: boolean
  missing?: 'outside' | 'hole' | 'uncached' | 'hidden'
  clipped?: true
}

/** A slide plane's samples at a base-level pixel, as NiiVue's `NiiVueLocationSlide`. */
export interface SlideLocation {
  id: string
  name: string
  x: number
  y: number
  samples: SlideSample[]
}

/** How a slide's visible channels combine. */
export type SlideChannelBlend = 'max' | 'additive'

/** The `@niivue/niivue` function `load_tiff` drives. */
export interface TiffLoaders {
  /** Volume options for `loadVolumes`, one per channel, at one timepoint. */
  loadTiffVolumes(
    url: string,
    options?: { channels?: number[]; timepoint?: number },
  ): Promise<VolumeToLoad[]>
}

/** The `@niivue/nv-ext-tile/zarr` functions `load_ome_zarr` drives. */
export interface OmeZarrLoaders {
  /** Opens the store's metadata once. */
  fetchOmeZarr(url: string): Promise<{ info: unknown }>
  /** Volume options for `loadVolumes`, one per channel, from one whole pyramid level of an opened store. */
  omeZarrVolumesFrom(
    source: { info: unknown },
    options?: {
      level?: number
      channels?: number[]
      timepoint?: number
      lazyTime?: boolean
      labels?: boolean
    },
  ): Promise<unknown[]>
  /** The store's own label colours, or null when it states none. */
  omeZarrLabelColormap(info: unknown): ColormapToAdd | null
  /** Streams the store into the page's NiiVue (`view`), freeing its workers once the volume is removed or the viewer destroyed. */
  streamOmeZarr(
    view: unknown,
    url: string,
    options?: {
      channel?: number
      timepoint?: number
      labels?: boolean
      replace?: boolean
    },
  ): Promise<unknown>
}

export type Handler = (params: Record<string, unknown>) => unknown
export type Handlers = Record<string, Handler>

/** `mm` in words, to about the voxel size: whole numbers on a head scan. */
export function mmText(
  view: Pick<View, 'volumes'>,
  mm: ArrayLike<number>,
): string {
  const voxel = view.volumes[0]?.pixDimsRAS?.[1] || 1
  const digits = Math.min(9, Math.max(0, Math.ceil(-Math.log10(2 * voxel))))
  return Array.from(mm, (v) => Number(v.toFixed(digits)) + 0).join(', ')
}
