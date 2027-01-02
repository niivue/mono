import type { UIKitFontMetrics } from '@niivue/uikit'
import { vec2, vec3, vec4 } from 'gl-matrix'
import * as Annotation from '@/annotation'
import { annotationsToSVG } from '@/annotation/annotationSvg'
import { annotationDelta } from '@/annotation/delta'
import type { LivewireSlice } from '@/annotation/livewireSlice'
import { polygonDistance } from '@/annotation/pointInRing'
import { getAnnotationSelection } from '@/annotation/selection'
import { AnnotationUndoStack } from '@/annotation/undoRedo'
import { ubuntu } from '@/assets/fonts'
import { cortex } from '@/assets/matcaps'
import * as NVCmaps from '@/cmap/NVCmaps'
import * as NVGz from '@/codecs/NVGz'
import { Animation, planAnimation } from '@/control/animate'
import { applyPanFollowsCrosshair } from '@/control/cameraEvents'
import {
  clearCanvasMessage,
  GRAPHICS_LOST_MESSAGE,
  GRAPHICS_RECOVERING_MESSAGE,
  showCanvasMessage,
} from '@/control/canvasMessage'
import {
  computeBoundsPixelRect,
  getCanvasInstances,
  getCanvasViewport,
  setCanvasViewport,
} from '@/control/canvasRegistry'
import { ChunkStreamEmitter } from '@/control/chunkStreamEvents'
import { nativeZoom2D } from '@/control/dragModes'
import { applyInstances } from '@/control/instances'
import {
  clientToBoundsPixel,
  commitAnnotation,
  type ExplodedBlockPick,
  minShapeMM,
  pickExplodedBlock,
  removeInteractionListeners,
  renderPickRay,
  resetDragState,
} from '@/control/interactions'
import { buildLocationMessage } from '@/control/locationTracking'
import { sampleMeshes, sampleVolumes } from '@/control/sampling'
import type {
  ReinitializeOptions,
  ViewLifecycle,
} from '@/control/viewLifecycle'
import { effectiveDevicePixelRatio } from '@/devicePixelRatio'
import { renameColormaps } from '@/documentColormaps'
import {
  changePropertyName,
  type SettingsGroupName,
  type SettingsSnapshot,
  settingsChangeEvents,
  snapshotSettings,
} from '@/documentEvents'
import { bytesToBase64 } from '@/documentJson'
import { isTransientStreamedVolume } from '@/documentLinkData'
import { type DocumentUrlResolver, resolveLinkedEntry } from '@/documentLinks'
import { defaultMatcap, matcapFromName } from '@/documentMatcap'
import type { SettingsFillPolicy, SettingsSavePolicy } from '@/documentSettings'
import {
  attachFrameSource,
  checkedSource,
  type DocumentSourceResolver,
  dispose as disposeSource,
  openSlideSource,
  openStreamedSource,
  restoreStreamedVolume,
  type SourceRestore,
  savedDescriptor,
} from '@/documentSources'
import { scaleAnnotation, scaleDocumentWorld } from '@/documentUnits'
import {
  createDrawingVolume,
  getDrawingBitmap,
  validateDrawingDimensions,
} from '@/drawing/drawingManager'
import { drawingSliceToSVG } from '@/drawing/drawingSvg'
import { bucketFill, clampToDimension, drawShapeFill } from '@/drawing/penTool'
import { decodeRLE, encodeRLE, rleLength } from '@/drawing/rle'
import {
  applyDrawUndo,
  type DrawUndoDirty,
  type DrawUndoEntry,
  emptyDrawUndo,
  encodeDrawUndo,
} from '@/drawing/undoBricks'
import { clampVoxelBox, growVoxelBox, type VoxelBox } from '@/drawing/voxelBox'
import { NVExtensionContext } from '@/extension/context'
import { type LogLevel, log } from '@/logger'
import * as NVTransforms from '@/math/NVTransforms'
import { isFsPointset } from '@/mesh/connectome/readers/fsPointset'
import * as NVMeshLayers from '@/mesh/layers'
import { invalidMaterialKeys, MESH_MATERIAL_KEYS } from '@/mesh/meshMaterial'
import * as NVMesh from '@/mesh/NVMesh'
import { clearMeshClusters } from '@/mesh/triangleClusters'
import { packColor } from '@/mesh/vertexFormat'
import type { WriteOptions } from '@/mesh/writers'
import {
  clampCinematicOptions,
  clampCrosscutWidth,
  clampFinite,
  clampPenSize,
  clampRulerSize,
  clampSampleRate,
  DRAG_MODE,
  DRAW_DEFAULTS,
  GAMMA_RANGE,
  GRAPH_LINE_WIDTH_RANGE,
  LOD_BRIGHTNESS_RANGE,
  LOD_OPACITY_RANGE,
  lodGammaExponent,
  lodOpacityScale,
  MESH_DEFAULTS,
  NiiIntentCode,
  NUM_CLIP_PLANE,
  normalizeInset,
  normalizeRotation2D,
  normalizeSliceAlignment,
  normalizeThicknessOn2D,
  normalizeVolumeRenderMode,
  type OVERLAY_ALPHA_BLEND,
  type OVERLAY_COLOR_BLEND,
  type PEN_SHAPE,
  RULER_UNITS,
  SCENE_DEFAULTS,
  SLICE_TYPE,
  sliceTypeDim,
  VOLUME_DEFAULTS,
  VOLUME_RENDER_MODE,
} from '@/NVConstants'
import * as NVDocument from '@/NVDocument'
import type {
  ChunkStreamCounts,
  ChunkStreamDetail,
  DocumentLoadError,
  DocumentLoadErrorKind,
  DrawingChangedDetail,
  GraphRangeChangeDetail,
  NVEventListener,
  NVEventMap,
} from '@/NVEvents'
import * as NVLoader from '@/NVLoader'
import NVModel from '@/NVModel'
import type {
  AffineMatrix,
  AffineTransform,
  AnimationOptions,
  AnimationResult,
  AnimationTarget,
  AnnotationCalibration,
  AnnotationPoint,
  AnnotationPressMode,
  AnnotationScreenShape,
  AnnotationStyle,
  AnnotationTool,
  BackendType,
  BezierNode,
  CanvasViewport,
  CinematicOptions,
  ColorMap,
  CustomLayoutTile,
  DrawTool,
  FocusBox,
  HeroPosition,
  ImageFromUrlOptions,
  LengthUnit,
  LodCompensationLevel,
  LodCompensationReport,
  LUT,
  MeshFromUrlOptions,
  MeshLayerFromUrlOptions,
  MeshUpdate,
  NiiVueLocationSlide,
  NiiVueMeshSample,
  NiiVueOptions,
  NiiVueVolumeSample,
  NVBounds,
  NVConnectomeOptions,
  NVFontData,
  NVGlobalCamera,
  NVImage,
  NVInstance,
  NVMeshLayer,
  NVMesh as NVMeshType,
  NVSignalDisplay,
  NVSignal as NVSignalType,
  NVTractOptions,
  OrientationTextPosition,
  PlaneOutline,
  PolygonWithHoles,
  RenderDragMode,
  Rotation2D,
  RulerLabelStyle,
  RulerUnits,
  SaveVolumeOptions,
  SignalAnnotation,
  SignalSidecar,
  SliceAlignment,
  SyncOpts,
  VectorAnnotation,
  ViewHitTest,
  VolumeChunkExplode,
  VolumeFrameSource,
  VolumeHistogram,
  VolumeUpdate,
  WheelZoomAnchor,
} from '@/NVTypes'
import { niftiIsSignal } from '@/signal/detect'
import type { SignalFromUrlOptions } from '@/signal/NVSignal'
import * as NVSignal from '@/signal/NVSignal'
import { defaultSignalDisplay } from '@/signal/processing'
import { fetchSidecar, parseSidecar, siblingJsonUrl } from '@/signal/sidecar'
import {
  type NVChannel,
  NVSlide,
  type NVSlideChannelBlend,
  type NVSlidePlaneIndex,
  type NVSlideSample,
} from '@/slide/NVSlide'
import { defaultSlideChannels, isRgbSlide } from '@/slide/slideChannels'
import {
  isSlideDrawingSizeValid,
  SlideDrawing,
  slideDrawingSize,
} from '@/slide/slideDrawing'
import {
  pickSlidePixel,
  releaseSlidePlane,
  type SlidePlaneState,
  slideExtentCorners,
  worldToSlidePixel,
} from '@/slide/slidePlane'
import { SlideVectorLayer } from '@/slide/slideVector'
import { crosshairExplodeOffset } from '@/view/crosshairExplode'
import { type MeshRebuild, mergeMeshRebuild } from '@/view/meshGpuSync'
import { computeTolerance } from '@/view/NVAnnotation'
import {
  drawingBitmapToRGBA,
  drawingBitmapToRGBAInto,
  drawingLut,
} from '@/view/NVDrawingTexture'
import { getFontMetrics } from '@/view/NVFont'
import {
  type GraphData,
  type GraphLayout,
  signalFracAtXValue,
  signalValuesAt,
  signalXValueAtFrac,
} from '@/view/NVGraph'
import type { LegendLayout } from '@/view/NVLegend'
import type { OverlayFrame, OverlayRenderer } from '@/view/NVOverlayHook'
import {
  arePerfMarksEnabled,
  setNextActionTag,
  setPerfMarksEnabled,
  subscribeFrameReports,
} from '@/view/NVPerfMarks'
import type { CanvasTilePoint, SliceTile } from '@/view/NVSliceLayout'
import {
  cloneSliceTile,
  insetRect,
  projectMMToNearestTile,
  projectMMToRenderTile,
  screenSlicePick,
  validateCustomLayout,
} from '@/view/NVSliceLayout'
import type { UpdateBindGroupsOptions } from '@/view/volumeUpdateScope'
import type { ExplodedBlockFace } from '@/volume/ChunkExplode'
import {
  chunkIndexAtFrac,
  explodedChunkCornersMM,
  renderedExplode,
} from '@/volume/ChunkExplode'
import type { ChunkedVolumeSource } from '@/volume/ChunkedVolumeSource'
import { chunksOverlappingVoxelBox } from '@/volume/ChunkVisibility'
import {
  type ChunkPlan,
  CUBIC_MIN_HALO,
  chunkVolumeGrid,
  dimsDownsample,
  type Vec3i,
} from '@/volume/chunking'
import {
  type ChunkTimingSnapshot,
  chunkTimingSnapshot,
  resetChunkTiming as clearChunkTiming,
} from '@/volume/chunkTiming'
import {
  commitDirtyVolumes,
  markVolumeDataChanged,
  objectId,
} from '@/volume/dataVersion'
import type { DescriptiveStats } from '@/volume/descriptives'
import {
  computeModulationData,
  computeModulationWeights,
} from '@/volume/modulation'
import {
  type ChunkedVolumeOptions,
  NVChunkedVolume,
} from '@/volume/NVChunkedVolume'
import * as NVVolume from '@/volume/NVVolume'
import { regionDescriptives } from '@/volume/regionDescriptives'
import * as NVTensorProcessing from '@/volume/TensorProcessing'
import type {
  TransformInfo,
  TransformOptions,
  VolumeTransform,
} from '@/volume/transforms'
import * as NVVolumeTransforms from '@/volume/transforms'
import {
  adoptSpatialUnits,
  affineColumnSpacing,
  calculateWorldExtents,
  calMinMaxFrame,
  cloneNiftiHeader,
  dimsForFrames,
  exportHeader,
  frameHistogram,
  headerInDisplayOrder,
  impliedUnit,
  initVolumeGeometry,
  isSameGrid,
  remapDrawingToRAS,
  reorientDrawingToNative,
  reorientDrawingToRAS,
  repairGeometry,
  scaleAffine,
  shownFrame,
  spatialCode,
  spatialUnit,
  strokeUnitMM,
  transformFields,
  volumeTR,
  voxelsInDisplayOrder,
} from '@/volume/utils'
import { assignUniqueVolumeIds, uniqueVolumeId } from '@/volume/volumeIds'
import { releasePageWorkers, retainPageWorkers } from '@/workers/pageWorker'
import { version } from '../package.json'

/** MeshUpdate options read only while drawing: setMesh just redraws. */
const MESH_REDRAW_OPTIONS = new Set<string>([
  'name',
  'opacity',
  'visible',
  ...MESH_MATERIAL_KEYS,
])

/**
 * MeshUpdate options that leave vertex data alone (shader choice, colorbar and
 * legend): setMesh rebuilds without re-uploading the mesh.
 */
const MESH_DRAW_TIME_OPTIONS = new Set([
  ...MESH_REDRAW_OPTIONS,
  'shaderType',
  'sliceShaderType',
  'isColorbarVisible',
  'isLegendVisible',
])

type SyncedState = { view3d: number[]; crosshair: number[]; pan: number[] }

/** The scene values broadcastTo syncs. The crosshair
 * is compared in world mm, the unit sent: an affine change moves it there. */
function syncedState(nv: NiiVue): SyncedState {
  const scene = nv.model.scene
  return {
    view3d: [scene.azimuth, scene.elevation, scene.scaleMultiplier],
    crosshair: Array.from(nv.model.scene2mm(scene.crosshairPos)),
    pan: Array.from(scene.pan2Dxyzmm),
  }
}

/** Mark a mesh's vertex data as edited in place so the GPU re-uploads it. */
function markMeshDataChanged(m: NVMeshType): void {
  m._dataVersion = (m._dataVersion ?? 0) + 1
}

type ViewBackend = {
  init: () => Promise<void>
  resize: () => void
  /** Draw a frame; false when none was drawn (not ready, busy, lost, detached). */
  render: () => boolean
  /** Drawn rect in canvas pixels (top-left origin), after bounds and viewport. */
  readonly boundsOffsetX: number
  readonly boundsOffsetY: number
  readonly boundsWidth: number
  readonly boundsHeight: number
  readonly isBusy: boolean
  /** The UI font, whose metrics measure exported text. */
  readonly fontRenderer: { readonly metrics: UIKitFontMetrics | null }
  updateBindGroups: (opts?: UpdateBindGroupsOptions) => Promise<void>
  updateMeshVertices: (mesh: NVMeshType) => boolean
  readonly meshUploadErrors: WeakMap<NVMeshType, { error: RangeError }>
  updateAffineOverlays?: () => Promise<boolean>
  /** False: a stack blend the layout needs is being built or queued. */
  ensureStackBlends?: () => boolean
  onStackBlendMissing?: (() => void) | null
  setCoarseFloor?: (coarseVol: NVImage | null) => Promise<void>
  swapChunkedVolumePlan?: (
    vol: NVImage,
    plan: ChunkPlan,
    keepUntilCovered?: boolean,
  ) => Promise<void>
  hitTest: (x: number, y: number) => ViewHitTest | null
  depthPick: (x: number, y: number) => Promise<[number, number, number] | null>
  loadThumbnail: (url: string) => Promise<void>
  screenSlices: SliceTile[]
  legendLayout: LegendLayout | null
  graphLayout: GraphLayout | null
  getAvailableShaders: () => string[]
  slidePlane: SlidePlaneState | null
  refreshDrawing: (
    rgba: Uint8Array,
    dims: number[],
    plan?: ChunkPlan,
    dirtyChunks?: readonly number[],
    dirtyBox?: VoxelBox,
  ) => void
  clearDrawing: () => void
  destroy: () => void
  forceDevicePixelRatio: number
  chunkStreamStats: () => ChunkStreamDetail
  rebakeChunkedOverlays: () => void
  /**
   * Voxel dims of the whole-volume coarse floor texture, or null when none is
   * installed. Renderer-owned state (the floor is not a member of
   * `plan.chunks`), surfaced so `lodCompensation()` can report it.
   */
  coarseFloorDims: () => [number, number, number] | null
  cinematicRenderer: { frameMs: number | null }
  overlayDraw: ((frame: OverlayFrame) => void) | null
  onContextLost: (() => void) | null
  onChunkStream:
    | ((
        counts: ChunkStreamCounts,
        settled: boolean,
        snapshot: () => ChunkStreamDetail,
      ) => void)
    | null
}

export type { NiiVueOptions }
export type DistributionBackend = 'both' | 'webgpu' | 'webgl2'
/** Slide drawing tools (see `slideTool`). */
export type SlideDrawTool =
  | 'pen'
  | 'eraser'
  | 'bucket'
  | 'filled'
  | 'wand'
  | 'vector'

type InfrastructureOpts = {
  backend?: BackendType
  isAntiAlias?: boolean
  isDragDropEnabled?: boolean
  isInteractionEnabled?: boolean
  instances?: NVInstance[]
  globalCamera?: NVGlobalCamera
  forceDevicePixelRatio?: number
  logLevel?: LogLevel
  thumbnail?: string
  font?: NVFontData
  matcaps?: Record<string, string>
  bounds?: NVBounds
  showBoundsBorder?: boolean
  boundsBorderColor?: [number, number, number, number]
  boundsBorderThickness?: number
  maxTextureDimension3D?: number
  maxChunkResidencyBytes?: number
  chunkFadeMs?: number
}
const DEFAULT_MATCAPS: Record<string, string> = { cortex }

/**
 * How many times a lost GPU context is automatically rebuilt before giving up.
 * A scene that genuinely does not fit in VRAM loses the context again as soon as
 * it re-streams, so an uncapped retry would loop forever.
 */
const MAX_CONTEXT_LOSS_RECOVERIES = 2
// Web custom clipboard format (Chromium); the `web ` prefix is required.
const CLIPBOARD_SCENE_TYPE = 'web application/x-niivue-document'

type EventHandler = ((e: Event) => void) | ((e: Event) => Promise<void>)

/**
 * Public render-perf API surface accessed via `nv.perf`. Setting
 * `enabled = true` arms `performance.mark`/`measure` instrumentation
 * in the renderer and starts emitting a `perfFrame` event on the
 * controller after every render. Tag the next frame with
 * `tagFrame('myAction')` before mutating state so the frame report
 * carries an action source.
 */
class NiiVuePerf {
  private _frameUnsub: (() => void) | null = null

  constructor(private readonly _controller: NiiVue) {}

  get enabled(): boolean {
    return arePerfMarksEnabled()
  }
  set enabled(value: boolean) {
    if (value === arePerfMarksEnabled()) return
    setPerfMarksEnabled(value)
    if (value) {
      this._frameUnsub?.()
      this._frameUnsub = subscribeFrameReports((report) => {
        this._controller.emit('perfFrame', report)
      })
    } else {
      this._frameUnsub?.()
      this._frameUnsub = null
    }
  }

  /**
   * Tag the next frame with an action source. Cleared after the next
   * `render()`, so each call applies to exactly one frame. No-op when
   * `enabled` is false.
   */
  tagFrame(tag: string): void {
    setNextActionTag(tag)
  }
}

/** Value-equality for an optional [low, high] range (null = autoscale). */
function sameRange(
  a: [number, number] | null | undefined,
  b: [number, number] | null | undefined,
): boolean {
  if (!a || !b) return !a && !b
  return a[0] === b[0] && a[1] === b[1]
}

/** Whether two slide readouts read the same samples from the same levels. */
function sameSlideSamples(
  a: NVSlideSample[] | null,
  b: NVSlideSample[] | null,
): boolean {
  if (!a || !b) return !a && !b
  return (
    a.length === b.length &&
    a.every(
      (s, i) =>
        s.level === b[i].level &&
        s.missing === b[i].missing &&
        s.name === b[i].name &&
        Object.is(s.stored, b[i].stored),
    )
  )
}

// The customLayout and drawColormap setters' checks, also applied to
// constructor options; loadDocument falls back instead.
function assertCustomLayout(v: CustomLayoutTile[] | null | undefined): void {
  if (!v) return
  if (!Array.isArray(v)) throw new Error('customLayout: not an array')
  const result = validateCustomLayout(v)
  if (!result.valid) throw new Error(result.error as string)
}

function assertDrawColormap(v: string): void {
  if (!NVCmaps.isDrawingColormap(v))
    throw new Error(
      `drawColormap: '${v}' is not a label colormap with IDs in 1..255`,
    )
}

/** A caller queued behind the GPU update lock. */
type UpdateWaiter = { resolve: () => void; reject: (err: unknown) => void }
/** Settles a follow-up's callers once its own pass is done (see `_runFollowUp`). */
type SettlePass = (failed: boolean, err?: unknown) => void

/** A floor waiting for (or in) an update pass; see `_queueBaseCoarseFloor`. */
interface NVQueuedFloor {
  floor: NVImage | null
  onInstall?: (set: number, replaced: NVImage | null) => void
  /** Its `_floorWrites` number, taken when queued (kept across retries). */
  write: number
}

/** `joined`: the later files of a drop whose first is `items`. */
type Deferred<T> = { items: T[]; seq: number; joined?: T[] } | null

/** A document volume loaded but not yet in the scene; null when skipped. */
type PreparedDocumentVolume = {
  index: number
  entry: NVDocument.NVDocumentVolume
  image?: NVImage
  /** What `resolveUrl` gave for its link, when a file. */
  file?: File
  /** Its source, when streamed: it then has no `image`. */
  stream?: ChunkedVolumeSource
} | null

/**
 * Before v12 a document's world positions were in the unit of its scene: that of
 * its first volume that states one, which may be one that failed to load.
 */
function documentSpatialUnit(
  saved: readonly NVDocument.NVDocumentVolume[],
  volumes: PreparedDocumentVolume[],
): number {
  for (const [i, v] of saved.entries()) {
    const { image, stream, entry, file } = volumes[i] ?? {}
    const xyzt =
      v.data?.hdr?.xyzt_units ?? (stream ? (stream.xyztUnits ?? 10) : 0)
    const code = v.spatialUnit ?? image?.spatialUnit ?? spatialCode(xyzt)
    // The NRRD reader used to convert um to mm where there were directions.
    if (code === 3 && image?.hdr.sform_code && !v.spatialUnit && !v.data) {
      const { url = '', name } = entry ?? v
      const { ext } = NVVolume.volumeFormat(file ?? url, name)
      if (ext === 'NRRD' || ext === 'NHDR') return 2
    }
    if (code) return code
    if (!volumes[i] && !v.data?.hdr)
      log.warn(
        'loadDocument: the unit of a volume that did not load is unknown; pass `spatialUnit` if positions are off',
      )
  }
  return 0
}

const DOCUMENT_ERROR_ORDER: Record<DocumentLoadErrorKind, number> = {
  volume: 0,
  mesh: 1,
  signal: 2,
  drawing: 3,
  slidePlane: 4,
}

function compareDocumentLoadErrors(
  a: DocumentLoadError,
  b: DocumentLoadError,
): number {
  const byKind = DOCUMENT_ERROR_ORDER[a.kind] - DOCUMENT_ERROR_ORDER[b.kind]
  if (byKind !== 0) return byKind
  return (a.index ?? 0) - (b.index ?? 0)
}

/** A document entry, as its load error names it. */
type DocumentEntryMeta = {
  index?: number
  name?: unknown
  url?: unknown
  resolvedUrl?: unknown
}

function documentLoadError(
  kind: DocumentLoadErrorKind,
  error: unknown,
  meta: DocumentEntryMeta = {},
): DocumentLoadError {
  const message = NVLoader.safeErrorMessage(error, meta.url, meta.resolvedUrl)
  const rawUrl = typeof meta.url === 'string' ? meta.url : undefined
  const url = rawUrl === undefined ? undefined : NVLoader.bareUrl(rawUrl)
  const name =
    typeof meta.name === 'string'
      ? NVLoader.bareName({ name: meta.name })
      : undefined
  return {
    kind,
    ...(meta.index !== undefined ? { index: meta.index } : {}),
    ...(name !== undefined ? { name } : {}),
    ...(url !== undefined ? { url } : {}),
    message,
    error,
  }
}

export default class NiiVue extends EventTarget {
  activeClipPlaneIndex: number
  currentClipPlaneIndex: number
  canvas: HTMLCanvasElement | null = null
  opts: InfrastructureOpts
  private _isDraggingFlag = false
  /**
   * True during an active pointer drag. Mirrored to `model._isDragging` so the
   * view can pause expensive per-frame work (e.g. the chunked-volume upload
   * pump) during interaction and keep rotation/pan smooth.
   */
  get isDragging(): boolean {
    return this._isDraggingFlag
  }
  set isDragging(value: boolean) {
    const was = this._isDraggingFlag
    this._isDraggingFlag = value
    this.model._isDragging = value
    // Resuming from a drag: the chunk upload pump was paused while dragging, and
    // pointerup does not itself redraw, so kick a render to resume streaming and
    // drain the working set queued during the drag.
    if (was && !value) this.drawScene()
  }
  lastPointerX: number
  lastPointerY: number
  framePending: boolean
  activeTileHit: ViewHitTest | null
  activeButton?: number
  model: NVModel
  view: ViewBackend | null = null
  /** Privileged UIKit overlay renderers, drawn at the end of every frame. */
  private _overlayRenderers: OverlayRenderer[] = []
  /** Busy/idle transition tracking behind `chunkStreamProgress`/`chunkStreamIdle`. */
  private _chunkStreamEmitter = new ChunkStreamEmitter()
  /** The view instance `_onChunkStream` was last wired onto. When
   *  `_wireViewHooks` sees a different instance (attach, or a recreate after a
   *  backend switch or context loss), the emitter is reset first so the old
   *  view's busy episode cannot leak a spurious idle into — or swallow the
   *  first progress of — the new view. */
  private _chunkStreamWiredView: ViewBackend | null = null
  /** View hook: both backends call this once per drawn frame (see
   *  `ChunkStreamEmitter`). Bound so `_wireViewHooks` can re-point it at a
   *  recreated view, like `overlayDraw` and `onContextLost`. */
  // Under the update lock, so a burst of layout changes coalesces and the last
  // one is built. The overlay pass alone: volumes[1] is always in it.
  private _onStackBlendMissing = (): void => {
    this._updateGL('none', this.model.volumes.slice(1, 2)).catch((e) =>
      log.error('stack blend failed', e),
    )
  }

  private _onChunkStream = (
    counts: ChunkStreamCounts,
    settled: boolean,
    snapshot: () => ChunkStreamDetail,
  ): void => {
    for (const waiter of this._chunkFrameWaiters) waiter(settled)
    this._chunkStreamEmitter.observe(this, counts, settled, snapshot)
  }
  /** `whenChunkStreamSettles` waiters, each fed the settled verdict of every
   *  frame drawn after it registered. Called with `true` on teardown, since
   *  no frame will follow. */
  private _chunkFrameWaiters = new Set<(settled: boolean) => void>()
  // Which settings saved documents include (transient; not serialized). Default
  // {} = omit any setting equal to its default. See `settingsSavePolicy`.
  private _settingsSavePolicy: SettingsSavePolicy = {}
  // How a loaded document's OMITTED settings are filled (transient). Default
  // undefined = reset each to its built-in default. See `settingsFillPolicy`.
  private _settingsFillPolicy: SettingsFillPolicy | undefined
  private _slidePlane: SlidePlaneState | null = null
  private _ownsSlidePlane = false
  private _slidePlaneSlide: NVSlide | null = null
  private _slidePlaneOnChange: (() => void) | null = null
  // The slide samples the last locationChange carried, to re-emit only when they change.
  private _slideLocationSamples: NVSlideSample[] | null = null
  private _slideDrawing: SlideDrawing | null = null
  private _slideVector: SlideVectorLayer | null = null
  private _slideLastRasterPt: [number, number] | null = null
  private _slideTool: SlideDrawTool = 'pen'
  private _slideWandTolerance = 40
  private _slideFillPts: Array<[number, number]> = []
  private _slideVecPts: Array<[number, number]> = []
  resizeObserver: ResizeObserver | null
  _dprMediaQuery: {
    mql: MediaQueryList
    handler: (event: MediaQueryListEvent) => void
  } | null = null
  _eventListeners: Record<string, EventHandler | null>
  private _updating = false
  /** Identifies the current holder of `_updating` (see `_beginUpdate`). */
  private _updateToken: object | null = null
  /** The view the current lock holder is rebuilding. */
  private _updatingView: ViewBackend | null = null
  /** Resolves when the update holding `_updating` releases it. */
  private _updateIdle: Promise<void> = Promise.resolve()
  private _resolveUpdateIdle: (() => void) | null = null
  /** A taken-over lock token mapped to the token of the rebuild that took it. */
  private _takenOverBy = new WeakMap<object, object>()
  private _pendingUpdate = false
  /** Callers queued behind `_updating`, settled by the follow-up carrying their change. */
  private _pendingWaiters: UpdateWaiter[] = []
  /** Callers whose follow-up is running (see `_rebuildViewResources`). */
  private _servingWaiters = new Map<UpdateWaiter, object>()
  /** A full (not affine-only) update is queued behind `_updating`. */
  private _pendingFull = false
  /** volumes[0]'s affine changed: the next affine update must reslice it too. */
  private _baseAffineMoved = false
  /** The mesh rebuild covering every update queued behind `_updating`. */
  private _pendingMeshes: MeshRebuild = 'none'
  /** Whether any update queued behind `_updating` needs every volume rebuilt. */
  private _pendingAllVolumes = false
  /** Volumes whose data changed, for queued scoped (updateVolumeData) updates. */
  private _pendingVolumes = new Set<NVImage>()
  /** Whether any update queued behind `_updating` needs the colorbars rebuilt. */
  private _pendingColorbars = false
  /** Volume ids with an in-flight deferred 4D reload (guards rapid ellipsis clicks
   *  from launching duplicate multi-GB re-fetches and racing rollbacks). */
  private _deferredReloads = new Set<string>()
  /** Set once `destroy()` runs, so an in-flight async op (e.g. a deferred reload)
   *  can detect a torn-down controller and not mutate/upload against it. */
  private _destroyed = false
  private _sceneSeq = 0 // a paste loads only if no newer scene load started
  /** Per kind. `volumes` is the newest claimed ticket: a loadImage takes one
   * at its call and claims it once the file proves a volume, not a signal.
   * `scene` moves only on a whole-scene replace (document, destroy). */
  private _loadSeq = { volumes: 0, meshes: 0, scene: 0 }
  /** @internal Read when an add is asked for, to pass to {@link _addVolume}. */
  _volumeTickets = 0
  /** The spectrum a plain NIfTI-MRS load attached (#992) and its volume. */
  private _autoMrsi: { signal: NVSignalType; volume: NVImage } | null = null
  /** An automatic spectrum turned the graph on; it goes off with the last signal. */
  private _autoShowedGraph = false
  /** The host set isGraphVisible (option or setter): automatic spectra leave it. */
  private _isGraphVisibleSet = false

  /** `scene`: a document (a pasted scene included) or destroy replaces all. */
  private _supersedeScene(
    kind: 'volumes' | 'meshes' | 'scene' | 'none' = 'scene',
  ): void {
    this._sceneSeq++
    if (kind === 'scene') this._loadSeq.scene++
    if (kind === 'volumes' || kind === 'scene')
      this._loadSeq.volumes = ++this._volumeTickets
    if (kind === 'meshes' || kind === 'scene') this._loadSeq.meshes++
    this._documentLoad?.abort()
    if (kind === 'scene') this._documentTail?.abort()
  }
  /** Holds the page workers while attached (see _holdPageWorkers). */
  private _holdsPageWorkers = false
  private _attachesPending = 0
  /** The update lock held while attaches are pending. */
  private _attachToken: object | null = null
  private _attachSucceeded = false
  private _contextLossRecoveries = 0
  /** Live streamed-volume handles, so a setting that changes the required brick
   *  halo (currently only `volumeIsCubicInterpolation`) can re-plan them. Each
   *  handle adds itself on construction and removes itself on `dispose()`. */
  private _chunkedVolumes = new Set<NVChunkedVolume>()
  /** @internal The floor last passed to setBaseCoarseFloor, so a failed
   *  {@link NVChunkedVolume} init can put back the floor it replaced. */
  _baseCoarseFloor: NVImage | null = null
  /** @internal Counts floors that reached the view: tells two equal floors (two nulls) apart. */
  _baseCoarseFloorSets = 0
  /** A {@link _setBaseCoarseFloor} still reaching the view. */
  private _floorInstall: Promise<void> | null = null
  /** @internal The floor that install brings. */
  _installingFloor: NVImage | null = null
  /**
   * Floor writes (explicit installs, queued frame floors), numbered when
   * requested: one a newer request superseded neither reaches the GPU nor is
   * recorded. In-place re-bakes take no number.
   */
  private _floorWrites = 0
  /**
   * The last queued floor (a frame switch's) until some floor write commits:
   * a failed explicit install restores it, while superseded requests that
   * committed nothing leave it owed.
   */
  private _floorOwed: NVQueuedFloor | null = null
  /** A scene window change the base floor has not been re-baked for yet. */
  private _floorRebakePending = false
  /** @internal A floor the next update pass installs (see {@link _queueBaseCoarseFloor}). */
  _queuedCoarseFloor: NVQueuedFloor | null = null

  /**
   * @internal Install `floor` in the next GPU update pass, before its volumes
   * rebuild, so a streamed frame switch shows the new floor and bricks
   * together (see `UpdateBindGroupsOptions.coarseFloor`).
   */
  _queueBaseCoarseFloor(
    floor: NVImage | null,
    onInstall?: (set: number, replaced: NVImage | null) => void,
  ): void {
    this._queuedCoarseFloor = { floor, onInstall, write: ++this._floorWrites }
    this._floorOwed = this._queuedCoarseFloor
  }

  /** @internal Registration hook for {@link NVChunkedVolume}. */
  _registerChunkedVolume(chunked: NVChunkedVolume): void {
    this._chunkedVolumes.add(chunked)
    // The readouts share one cap: a new handle shrinks every share.
    for (const c of this._chunkedVolumes) c._trimReadout()
  }

  /** @internal Live streamed-volume handles (their readouts share one cap). */
  get _chunkedVolumeCount(): number {
    return this._chunkedVolumes.size
  }

  /** @internal How many streamed volumes switch frames with `group`. */
  _chunkedVolumesIn(group: object | undefined): number {
    let n = 0
    for (const c of this._chunkedVolumes)
      if (c.volume.frameSource?.group === group) n++
    return n
  }

  /** @internal Deregistration hook for {@link NVChunkedVolume}. */
  _unregisterChunkedVolume(chunked: NVChunkedVolume): void {
    this._chunkedVolumes.delete(chunked)
  }

  /**
   * True once {@link destroy} has run. Lets external holders (e.g. an
   * NVChunkedVolume handle listening for `viewDestroyed`) distinguish a real
   * controller teardown from a transient view recreation (backend switch /
   * init fallback), which also emits `viewDestroyed` but leaves the controller
   * and its volumes alive.
   */
  get isDestroyed(): boolean {
    return this._destroyed
  }
  /** Loads held while the thumbnail shows, with the ticket each was called
   * under, so a newer request or document still wins after the replay. */
  private _deferredVolumes: Deferred<ImageFromUrlOptions | NVImage> = null
  private _deferredMeshes: Deferred<MeshFromUrlOptions> = null
  private _viewLifecycle: ViewLifecycle
  private _distributionBackend: DistributionBackend
  // Drawing transient state (controller-owned, not serialized)
  _drawPenLocation: number[] = [NaN, NaN, NaN]
  _drawPenAxCorSag = -1
  _drawPenFillPts: number[][] = []
  // 3D drawing on exploded blocks: active during a right-button stroke on the
  // render tile, with the last painted voxel so drag motion connects (no gaps).
  // The last painted chunk gates that connection: successive picks are only
  // joined when they land in the SAME block, so a drag that crosses to another
  // block (whose voxels are far away in data space) starts a fresh stamp instead
  // of streaking a line through the volume.
  _draw3DActive = false
  _draw3DLastVoxel: [number, number, number] | null = null
  _draw3DLastChunk: number | null = null
  // True from a 3D stroke's pointer-down until its first successful paint, so the
  // undo snapshot is taken when tissue is first hit — not skipped when the stroke
  // starts on a ray-miss (press off-block, then drag on).
  _draw3DNeedsUndo = false
  // RAS-ordered sample array of the picked volume, cached for the duration of a
  // 3D draw/vector stroke so pickExplodedDraw doesn't re-reorder the whole volume
  // on every pointermove. Keyed by volume and displayed frame; cleared on
  // pointerup/cancel.
  _draw3DSampleCache: {
    vol: NVImage
    frame: number
    data: Float32Array
  } | null = null
  _drawLut: LUT | null = null
  _drawLutKey = ''
  // The palette (colormapKey) and opacity the drawing texture was last built
  // with: a pen stroke's dirty box may narrow the upload only while unchanged.
  _drawUploadedKey = ''
  // The drawing as RGBA, kept between flushes so a pen stroke converts only its
  // dirty box. Reallocated when the drawing's size changes, dropped on close.
  _drawRgba: Uint8Array | null = null
  _drawingDirty = false
  // Inclusive voxel AABB of pen strokes since the last drawing flush. When set
  // on a chunked background, only the chunks overlapping it are re-uploaded;
  // null means a full upload (first build, undo, clear, colormap change, …).
  _drawDirtyBox: VoxelBox | null = null
  // Set by markDrawDirty: the next refreshDrawing is a bounded stroke.
  _drawStrokeMarked = false
  // The same box since the last `drawingChanged`, reported with it.
  _drawChangeBox: VoxelBox | null = null
  // Bumped by every drawing install or close, so a loadDrawing still reading
  // its file when another drawing call lands gives way to it.
  _drawingGeneration = 0
  drawPenAutoClose = false
  drawPenFilled = false
  // Undo state (controller-owned — not persisted in documents)
  drawUndoBitmaps: DrawUndoEntry[] = []
  // The entry undo/redo stands on, and the newest entry (an edit drops the
  // entries between them).
  currentDrawUndoBitmap = -1
  _drawUndoHead = -1
  maxDrawUndoBitmaps = 8
  private _drawUndoCap = 8
  // The last entry pushed or restored; the drawing equals it outside
  // _drawUndoDirty, so the next snapshot or undo touches only those bricks.
  _drawUndoBase: DrawUndoEntry | null = null
  _drawUndoDirty: DrawUndoDirty = null
  // Drag mode state (controller-owned, not serialized)
  dragStartXY: [number, number] = [0, 0]
  dragEndXY: [number, number] = [0, 0]
  _activeDragMode: number = DRAG_MODE.none
  /** The drag modes' live measurement while it is the annotation preview. */
  _dragPreview: VectorAnnotation | null = null
  _angleState: 'none' | 'drawing_first_line' | 'drawing_second_line' = 'none'
  /** The open angle's first arm in mm and the tile it was drawn on. */
  _angleArm: {
    mm: [[number, number, number], [number, number, number]]
    hit: ViewHitTest
  } | null = null
  _pan2DxyzmmAtDragStart: [number, number, number, number] | null = null
  /** True once a `crosshairPan` gesture has crossed the drag threshold. */
  _crosshairPanDidDrag = false
  // Annotation transient state (controller-owned, not serialized)
  _annotationUndoStack = Object.assign(new AnnotationUndoStack(), {
    onPush: (seq: number) => this.emit('annotationHistoryPush', { seq }),
  })
  _annotationBrushPath: AnnotationPoint[] = []
  _frozenLoopPoints: AnnotationPoint[] | null = null
  _annotationSliceType = 0
  _annotationSlicePosition = 0
  _annotationAnchorMM: [number, number, number] = [0, 0, 0]
  // Freehand vector drawing directly on the 3D exploded blocks: active during a
  // right-button stroke on the render tile, accumulating picked block points in
  // mm (un-exploded). On pointer-up they are fit to an axis-aligned plane and
  // committed as a slice annotation.
  _annotation3DActive = false
  _annotation3DMMPath: [number, number, number][] = []
  // The front face of the picked block, as an axis-aligned mm plane. The whole
  // stroke is projected onto this one plane, so the committed SVG is a flat
  // axis-aligned polygon on the block face. null until the first successful pick.
  _annotation3DFace: ExplodedBlockFace | null = null
  _annotationShapeStart: AnnotationPoint | null = null
  /** Start parked by a click when annotation.isClickToPlace (survives the drag reset). */
  _annotationClickStart: {
    start: AnnotationPoint
    sliceType: number
    slicePosition: number
    anchorMM: [number, number, number]
  } | null = null
  /** This press resumed a parked click start: its release always commits. */
  _annotationClickResumed = false
  /** Client px of the shape-starting press: a release within CLICK_PX of it is a click. */
  _annotationPressClient: [number, number] = [0, 0]
  // Multi-click contour (spline / livewire): control points accumulated in
  // slice-2D coords across clicks until the contour is closed (double-click) or
  // cancelled (Escape). null when no multi-click contour is in progress.
  _annotationPolyPoints: AnnotationPoint[] | null = null
  _annotationPolySliceType = 0
  _annotationPolySlicePosition = 0
  _annotationPolyAnchorMM: [number, number, number] = [0, 0, 0]
  /** A bezier contour's out handles, one per placed anchor (slice-2D). */
  _bezierHandles: AnnotationPoint[] = []
  /** The press that placed the last bezier anchor is pulling its handle. */
  _isBezierPull = false
  // Live-wire (intelligent scissors) state: the current slice's cost grid, the
  // Dijkstra predecessor field from the last committed seed, and that seed in
  // grid pixels. Rebuilt when a contour starts / each seed is committed.
  _livewireSlice: LivewireSlice | null = null
  _livewireField: Int32Array | null = null
  _livewireSeed: { x: number; y: number } | null = null
  // Clicks placed on the live wire contour: its points are the snapped path.
  _livewireClicks = 0
  // Last pointer position over the canvas (client px); hotkeys only act when
  // it lies within this instance's bounds, as in NiiVue 0.6.
  _pointerClient: [number, number] | null = null
  /**
   * An annotation edit under way: a control-point resize, or (`cpIdx` -1) an
   * Edit-mode body move. `original` holds what a drag edits: it is put back
   * on cancel and is the undo step on release, so a label or text set
   * mid-drag (setAnnotationText) stays.
   */
  _editDrag: {
    ann: VectorAnnotation
    original: Pick<
      VectorAnnotation,
      'shape' | 'polygons' | 'anchorMM' | 'stats'
    >
    cpIdx: number
    /** Client px of the last pointer position applied: a release elsewhere is applied too. */
    lastXY: [number, number]
    /** Polygons differ from the outline the bounds draw: mapped, not redrawn. */
    isErased: boolean
    /** Client px of the press: a move released this close is a click. */
    pressXY: [number, number]
    /** The pressed point, and the slice plane (normal, point) a move is picked on. */
    from?: { mm: [number, number, number]; plane: [vec3, vec3] | null }
    /** A resize's last picked point: back on the pressed one, nothing changed. */
    toMM?: [number, number, number]
    /** clearAnnotationHistory ran mid-drag: the release records no step. */
    isHistoryCleared?: boolean
    /** An erased bezier's polygons bent to new nodes (built on the first move). */
    bend?: (to: readonly BezierNode[]) => PolygonWithHoles[]
  } | null = null
  // Sync/broadcast state
  private _syncTargets: NiiVue[] = []
  private _syncOpts: SyncOpts = {}
  private _syncDirty = false
  // What _sync last sent each target: a redraw for another reason (a cine
  // frame, a load) must not push stale values over a peer's newer move. Per
  // target, so a receipt suppresses only the echo to those that hold the value
  // too (its sender and the sender's other targets) and a newly linked target
  // still gets a full first sync.
  private _syncSent = new WeakMap<NiiVue, Partial<SyncedState>>()
  private _rafId: number | null = null
  // The transition animateTo is running, if any
  private _animation: Animation | null = null
  // Render-perf API — see NiiVuePerf docstring
  private _perf: NiiVuePerf | null = null

  constructor(
    options: NiiVueOptions = {},
    viewLifecycle: ViewLifecycle,
    distributionBackend: DistributionBackend = 'both',
  ) {
    super()
    this._isGraphVisibleSet = options.isGraphVisible !== undefined
    // Set log level early, before any other initialization that might log
    log.setLogLevel(options.logLevel ?? 'info')
    this.activeClipPlaneIndex = 0
    this.currentClipPlaneIndex = 0
    const backend = options.backend ?? 'webgl2'
    this.opts = {
      backend,
      isAntiAlias: options.isAntiAlias ?? true,
      isDragDropEnabled: options.isDragDropEnabled ?? true,
      isInteractionEnabled: options.isInteractionEnabled ?? true,
      instances: options.instances,
      globalCamera: options.globalCamera,
      forceDevicePixelRatio: options.devicePixelRatio ?? -1,
      logLevel: options.logLevel ?? 'info',
      thumbnail: options.thumbnail,
      font: options.font ?? ubuntu,
      matcaps: options.matcaps ?? DEFAULT_MATCAPS,
      bounds: options.bounds ?? [
        [0, 0],
        [1, 1],
      ],
      showBoundsBorder: options.showBoundsBorder ?? false,
      boundsBorderColor: options.boundsBorderColor ?? [1, 1, 1, 1],
      boundsBorderThickness: options.boundsBorderThickness ?? 2,
      maxTextureDimension3D: options.maxTextureDimension3D,
      maxChunkResidencyBytes: options.maxChunkResidencyBytes,
      chunkFadeMs: options.chunkFadeMs,
    }
    // Public properties (controller-level). isDragging defaults false via its
    // backing field; setting it here would run its model-mirroring setter before
    // this.model exists, so it is intentionally omitted.
    this.lastPointerX = 0
    this.lastPointerY = 0
    this.framePending = false
    this.activeTileHit = null // Track which tile the mouse was pressed on
    // Event listener references for cleanup
    this._eventListeners = {
      contextmenu: null,
      pointerdown: null,
      pointerup: null,
      pointercancel: null,
      pointermove: null,
      wheel: null,
      keydown: null,
      dragover: null,
      drop: null,
    }
    this._viewLifecycle = viewLifecycle
    this._distributionBackend = distributionBackend
    // Instances
    assertCustomLayout(options.customLayout)
    if (options.drawColormap !== undefined)
      assertDrawColormap(options.drawColormap)
    this.model = new NVModel(options)
    // An explicit volumeMatcap (a name or URL) wins over the first matcap.
    this.model.volume.matcap =
      options.volumeMatcap === undefined
        ? defaultMatcap(this.opts.matcaps)
        : matcapFromName(options.volumeMatcap, this.opts.matcaps)
    this.resizeObserver = null
  }

  // Typed addEventListener/removeEventListener overloads
  addEventListener<K extends keyof NVEventMap>(
    type: K,
    listener: NVEventListener<K>,
    options?: boolean | AddEventListenerOptions,
  ): void
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ): void
  addEventListener(
    type: string,
    listener:
      | EventListenerOrEventListenerObject
      | NVEventListener<keyof NVEventMap>,
    options?: boolean | AddEventListenerOptions,
  ): void {
    super.addEventListener(
      type,
      listener as EventListenerOrEventListenerObject,
      options,
    )
  }

  removeEventListener<K extends keyof NVEventMap>(
    type: K,
    listener: NVEventListener<K>,
    options?: boolean | EventListenerOptions,
  ): void
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions,
  ): void
  removeEventListener(
    type: string,
    listener:
      | EventListenerOrEventListenerObject
      | NVEventListener<keyof NVEventMap>,
    options?: boolean | EventListenerOptions,
  ): void {
    super.removeEventListener(
      type,
      listener as EventListenerOrEventListenerObject,
      options,
    )
  }

  /** Emit a typed event. Uses CustomEvent with detail for events that carry data. */
  emit<K extends keyof NVEventMap>(
    type: K,
    ...args: NVEventMap[K] extends undefined ? [] : [detail: NVEventMap[K]]
  ): void {
    const event =
      args.length === 0
        ? new Event(type)
        : new CustomEvent(type, { detail: args[0] })
    if (this._heldEvents) this._heldEvents.push(event)
    else this.dispatchEvent(event)
  }

  /**
   * Render-perf API. Set `nv.perf.enabled = true` to start receiving
   * `perfFrame` events with `{ tag, cpuMs, submitMs, totalMs, phases }`
   * after every render. Use `nv.perf.tagFrame('myAction')` before
   * mutating state to label the resulting frame.
   */
  get perf(): NiiVuePerf {
    if (!this._perf) this._perf = new NiiVuePerf(this)
    return this._perf
  }

  // --- Scene Properties ---

  get azimuth(): number {
    return this.model.scene.azimuth
  }
  set azimuth(v: number) {
    this.model.scene.azimuth = v
    this.emit('azimuthElevationChange', {
      azimuth: v,
      elevation: this.model.scene.elevation,
    })
    this.emit('change', { property: 'azimuth', value: v })
    this.drawScene()
  }

  get elevation(): number {
    return this.model.scene.elevation
  }
  set elevation(v: number) {
    this.model.scene.elevation = v
    this.emit('azimuthElevationChange', {
      azimuth: this.model.scene.azimuth,
      elevation: v,
    })
    this.emit('change', { property: 'elevation', value: v })
    this.drawScene()
  }

  /**
   * Crosshair position as a **scene fraction**, not millimetres: each
   * component is in [0,1] across the scene bounding box (the union of all
   * loaded volume and mesh extents, in RAS world space), so `[0.5, 0.5, 0.5]`
   * is the scene centre. Setting it moves the crosshair as given: no voxel
   * snapping and no clamping. It still emits `change` and `locationChange` and
   * redraws. The getter returns the live vector; assign a new value rather than
   * mutating it.
   *
   * To work in world millimetres use {@link setCrosshairPos} /
   * {@link getCrosshairPos}; for voxel indices use {@link vox2frac}.
   * @example nv1.crosshairPos = [0.5, 0.5, 0.5] // scene centre
   */
  get crosshairPos(): vec3 {
    return this.model.scene.crosshairPos
  }
  set crosshairPos(v: vec3) {
    this.model.scene.crosshairPos = v
    applyPanFollowsCrosshair(this)
    this.emit('change', { property: 'crosshairPos', value: v })
    // Mirror the interaction/setCrosshairPos paths so a programmatic crosshair
    // move also yields a locationChange (with voxel/intensity readout).
    this.createOnLocationChange()
    this.drawScene()
  }

  /**
   * Resolve a pointer position over the 3D render onto one exploded brick of a
   * chunked volume, or null when the point misses every visible brick.
   *
   * Pass `event.clientX` / `event.clientY` from a click handler: the hit test
   * runs here, so no drag needs to be in progress. Pair with
   * `extractChunkBlock(vol, pick.chunkIndex)` to copy the picked brick out as a
   * standalone volume, and with `focusBox` (using `explodedMin`/`explodedMax`) to
   * outline it in place.
   */
  pickExplodedBlock(
    clientX: number,
    clientY: number,
  ): ExplodedBlockPick | null {
    return pickExplodedBlock(this, clientX, clientY)
  }

  /**
   * Transient world-space box outlined as 12 edges on the 3D render view (e.g. a
   * focused subvolume). `min`/`max` are in the scene's world-mm space. Set null
   * to clear. Not serialized. One box, last writer wins: UIKit's subvolume
   * selector and nv-mcp `set_boxes` both set it.
   */
  get focusBox(): FocusBox | null {
    return this.model._focusBox
  }
  set focusBox(box: FocusBox | null) {
    this.model._focusBox = box
    this.drawScene()
  }

  /** Set of world-space boxes drawn on 3D render tiles (e.g. per-brick LOD). */
  get lodBoxes(): FocusBox[] | null {
    return this.model._lodBoxes
  }
  set lodBoxes(boxes: FocusBox[] | null) {
    this.model._lodBoxes = boxes
    this.drawScene()
  }

  get pan2Dxyzmm(): vec4 {
    return this.model.scene.pan2Dxyzmm
  }
  set pan2Dxyzmm(v: vec4) {
    this.model.scene.pan2Dxyzmm = v
    this.emit('change', { property: 'pan2Dxyzmm', value: v })
    this.drawScene()
  }

  get scaleMultiplier(): number {
    return this.model.scene.scaleMultiplier
  }
  set scaleMultiplier(v: number) {
    this.model.scene.scaleMultiplier = v
    this.emit('change', { property: 'scaleMultiplier', value: v })
    this.drawScene()
  }

  get renderPan(): vec2 {
    return this.model.scene.renderPan
  }
  set renderPan(v: vec2) {
    this.model.scene.renderPan = v
    this.emit('change', { property: 'renderPan', value: v })
    this.drawScene()
  }

  /**
   * World-mm pivot the 3D render orbits/zooms about. Null = volume centre. Set
   * to the crosshair to keep a focused point framed through rotation and zoom
   * (an alternative to the renderPan-offset centring).
   */
  get renderPivotMM(): vec3 | null {
    return this.model._renderPivotMM
  }
  set renderPivotMM(v: vec3 | null) {
    this.model._renderPivotMM = v
    this.drawScene()
  }

  /**
   * Project a world-mm point to the 3D render tile's NDC ([-1,1], y up), using
   * the MVP the renderer cached on its last draw (so it reflects the current
   * camera, zoom, and renderPan exactly). Returns null if no render tile has been
   * drawn yet or the point is at/behind the camera.
   */
  mm2renderNDC(mm: [number, number, number]): [number, number] | null {
    const tile = this.view?.screenSlices?.find(
      (t) => t.axCorSag === SLICE_TYPE.RENDER && t.mvpMatrix,
    )
    const mvp = tile?.mvpMatrix
    if (!mvp) return null
    const clip = vec4.transformMat4(
      vec4.create(),
      vec4.fromValues(mm[0], mm[1], mm[2], 1),
      mvp,
    )
    const w = clip[3]
    if (!(Math.abs(w) > 1e-6)) return null
    return [clip[0] / w, clip[1] / w]
  }

  /**
   * Pan the 3D render so a given world-mm point sits at the centre of the render
   * tile, by adjusting `renderPan` (a clip-space translation; no change to the
   * camera, rotation, or zoom). Useful to keep a zoomed/focused region framed.
   * Returns false (no-op) if the render tile hasn't been drawn yet. Because the
   * cached MVP already includes the current renderPan, this converges in one
   * call: newPan = currentPan - ndc(point).
   */
  centerRenderOnMM(mm: [number, number, number]): boolean {
    const ndc = this.mm2renderNDC(mm)
    if (!ndc) return false
    const cur = this.model.scene.renderPan
    this.renderPan = [cur[0] - ndc[0], cur[1] - ndc[1]] as vec2
    return true
  }

  /**
   * Convert a pointer event's client position to the canvas pixel space that
   * {@link hitTest}, {@link canvasToMM}, {@link mmToCanvas} and
   * {@link getScreenTiles} use. This is the exact conversion the built-in
   * pointer handlers apply, so a caller never has to reproduce it:
   * `(client - canvas rect origin) * dpr`, where `dpr` is
   * {@link effectiveDevicePixelRatio}; then, for an instance sharing a
   * canvas via `bounds`, minus the origin of this instance's post-viewport
   * pixel rect.
   *
   * Returns null when the instance has no canvas or, for a `bounds` instance,
   * when the point is outside this instance's rect (a sibling's area) or the
   * rect is offscreen.
   */
  clientToCanvas(clientX: number, clientY: number): [number, number] | null {
    if (!this.canvas) return null
    return clientToBoundsPixel(this, clientX, clientY)
  }

  /**
   * Hit-test a canvas position against the current frame's tiles.
   *
   * Coordinate convention (shared by {@link canvasToMM}, {@link mmToCanvas}
   * and {@link getScreenTiles}): canvas BACKING-STORE pixels — the
   * `canvas.width`/`canvas.height` space the renderer draws into — origin at
   * the top-left, y down. These are NOT CSS pixels, and for an instance
   * sharing one canvas via `bounds` they are bounds-local (the instance's own
   * pixel rect subtracted). Use {@link clientToCanvas} to convert a pointer
   * event; it applies {@link effectiveDevicePixelRatio} and the bounds
   * offset exactly as the built-in pointer handlers do.
   *
   * Returns the tile index, its slice type, whether it is a 3D render tile,
   * and the position normalized to the tile rect (half-open [0,1), y down);
   * null when no
   * tile contains the point or the view is not initialized.
   */
  hitTest(canvasX: number, canvasY: number): ViewHitTest | null {
    return this.view?.hitTest(canvasX, canvasY) ?? null
  }

  /**
   * Convert a canvas position to a world-mm point by picking on the 2D slice
   * tile under it (ray/slice-plane intersection — the same math the built-in
   * crosshair click uses, so the result matches `setCrosshairPos` picking).
   *
   * Input is canvas backing-store pixels — see {@link hitTest} for the exact
   * convention and the CSS-pixel/devicePixelRatio conversion.
   *
   * Returns null when the point misses every tile, lands on a 3D render tile,
   * or nothing is loaded.
   */
  canvasToMM(
    canvasX: number,
    canvasY: number,
  ): [number, number, number] | null {
    const view = this.view
    if (!view) return null
    const hit = view.hitTest(canvasX, canvasY)
    if (!hit || hit.isRender) return null
    return screenSlicePick(view.screenSlices, this.model, canvasX, canvasY, hit)
  }

  /**
   * The 2D zoom (`pan2Dxyzmm[3]`) at which slice tile `tileIndex` shows one
   * native voxel per device pixel, where a zoom box stops; null if none.
   */
  nativeZoom2D(tileIndex: number): number | null {
    return nativeZoom2D(this, tileIndex)
  }

  /**
   * Project a world-mm point to canvas pixels on the best-matching 2D slice
   * tile, using the MVP each tile cached on its last draw (so the result
   * reflects the current pan/zoom exactly). Intended for positioning external
   * overlays (SVG/HTML crosshairs, labels) over slices.
   *
   * Tile selection: the 2D slice tile whose slice plane passes nearest the
   * point (perpendicular distance in mm); ties — e.g. the crosshair, which
   * lies on every plane of a multiplanar layout — resolve to the lowest tile
   * index. 3D render tiles are never selected (use {@link mm2renderNDC} for
   * those).
   *
   * The returned x/y are canvas backing-store pixels (see {@link hitTest});
   * divide by {@link effectiveDevicePixelRatio} to position CSS-pixel-sized
   * overlay elements. The point may project outside the winning tile's rect
   * when panned/zoomed out of view — clip against the tile's
   * `leftTopWidthHeight` if needed. Returns null before the first render or
   * when the layout has no 2D slice tiles.
   */
  mmToCanvas(mm: [number, number, number]): CanvasTilePoint | null {
    return projectMMToNearestTile(this.view?.screenSlices ?? [], mm)
  }

  /**
   * Snapshot of the current frame's tiles for external overlay renderers: each
   * tile's rect (`leftTopWidthHeight`, canvas backing-store pixels — see
   * {@link hitTest}), orientation (`axCorSag`; `SLICE_TYPE.RENDER` marks the
   * 3D tile) and, for 2D slice tiles after their first draw, the cached
   * projection geometry (`mvpMatrix`, `planeNormal`, `planePoint`) used by
   * {@link mmToCanvas}/{@link canvasToMM}. A tile with a `frame` follows the
   * image grid (`sliceAlignment: 'image'`): its `screen` bounds are in the
   * frame's aligned space, not world mm.
   *
   * Each entry is a deep copy (every nested field, including `screen`,
   * `crossLines` and the geometry arrays), so the snapshot stays coherent
   * while the renderer keeps drawing, and mutating it cannot reach renderer
   * state. Recompute per frame if you track a live view; the snapshot does
   * not update.
   */
  getScreenTiles(): readonly SliceTile[] {
    const tiles = this.view?.screenSlices ?? []
    return tiles.map(cloneSliceTile)
  }

  private _set<G extends SettingsGroupName, K extends keyof NVModel[G]>(
    group: G,
    key: K,
    value: NVModel[G][K],
    redraw: 'draw' | 'resize' | 'gl' | 'none' = 'draw',
  ): void {
    this.model[group][key] = value
    const property = changePropertyName(group, key as string)
    this.emit('change', { property, value })
    if (redraw === 'draw') this.drawScene()
    else if (redraw === 'resize') this.resize()
    else if (redraw === 'gl') {
      this._updateGLChanged().catch((e) => log.error(`${property} failed`, e))
    }
  }

  private _setGraph<K extends keyof NVModel['ui']['graph']>(
    key: K,
    value: NVModel['ui']['graph'][K],
  ): void {
    this.model.ui.graph[key] = value
    this.emit('change', { property: changePropertyName('graph', key), value })
    this.drawScene()
  }

  private _setClamped<G extends SettingsGroupName, K extends keyof NVModel[G]>(
    group: G,
    key: K,
    value: number,
    range: readonly [number, number],
    fallback: number,
    redraw: 'draw' | 'none' = 'draw',
  ): number {
    const val = clampFinite(value, range, fallback)
    this._set(group, key, val as NVModel[G][K], redraw)
    return val
  }

  /**
   * Display gamma for volumes, in slices and in 3D. Applied to the colormapped
   * RGB, never to its alpha, so brightening the image does not change how much
   * a ray occludes. Values above 1 brighten, below 1 darken; 1 (the default) is
   * a strict no-op. Clamped to GAMMA_RANGE.
   */
  get gamma(): number {
    return this.model.scene.gamma
  }
  set gamma(v: number) {
    this._setClamped('scene', 'gamma', v, GAMMA_RANGE, 1)
  }

  get backgroundColor(): [number, number, number, number] {
    return this.model.scene.backgroundColor
  }
  set backgroundColor(v: [number, number, number, number]) {
    this._set('scene', 'backgroundColor', v)
  }

  get clipPlaneColor(): number[] {
    return this.model.scene.clipPlaneColor
  }
  set clipPlaneColor(v: number[]) {
    this._set('scene', 'clipPlaneColor', v)
  }

  get isClipPlaneCutaway(): boolean {
    return this.model.scene.isClipPlaneCutaway
  }
  set isClipPlaneCutaway(v: boolean) {
    this._set('scene', 'isClipPlaneCutaway', v)
  }

  get clipPlaneOverlay(): boolean {
    return this.model.scene.clipPlaneOverlay
  }
  set clipPlaneOverlay(v: boolean) {
    this._set('scene', 'clipPlaneOverlay', v)
  }

  // --- Layout Properties ---

  get sliceType(): number {
    return this.model.layout.sliceType
  }
  set sliceType(v: number) {
    this.model.layout.sliceType = v
    this.emit('sliceTypeChange', { sliceType: v })
    this.emit('change', { property: 'sliceType', value: v })
    this.drawScene()
  }

  get mosaicString(): string {
    return this.model.layout.mosaicString
  }
  set mosaicString(v: string) {
    this._set('layout', 'mosaicString', v)
  }

  get showRender(): number {
    return this.model.layout.showRender
  }
  set showRender(v: number) {
    this._set('layout', 'showRender', v)
  }

  get multiplanarType(): number {
    return this.model.layout.multiplanarType
  }
  set multiplanarType(v: number) {
    this._set('layout', 'multiplanarType', v)
  }

  get heroFraction(): number {
    return this.model.layout.heroFraction
  }
  set heroFraction(v: number) {
    this._set('layout', 'heroFraction', v)
  }

  get heroSliceType(): number {
    return this.model.layout.heroSliceType
  }
  set heroSliceType(v: number) {
    this._set('layout', 'heroSliceType', v)
  }

  /**
   * Where the hero tile sits, with the slices in the rest of the canvas:
   * `'left'`, `'top'`, or `'auto'`, which picks left on a canvas wider than
   * tall, else top. A `ROW` of slices suits the full width, so `'auto'` puts
   * the hero above it.
   * @default 'auto'
   * @example nv1.heroPosition = 'top'
   */
  get heroPosition(): HeroPosition {
    return this.model.layout.heroPosition
  }
  set heroPosition(v: HeroPosition) {
    this._set('layout', 'heroPosition', v)
  }

  get isEqualSize(): boolean {
    return this.model.layout.isEqualSize
  }
  set isEqualSize(v: boolean) {
    this._set('layout', 'isEqualSize', v)
  }

  get isMosaicCentered(): boolean {
    return this.model.layout.isMosaicCentered
  }
  set isMosaicCentered(v: boolean) {
    this._set('layout', 'isMosaicCentered', v)
  }

  get tileMargin(): number {
    return this.model.layout.margin
  }
  set tileMargin(v: number) {
    this._set('layout', 'margin', v)
  }

  /**
   * Canvas kept clear of tiles, colorbar, legend and graph: [left, top, right,
   * bottom] in CSS px. Overlay renderers (e.g. @niivue/uikit controls) still
   * draw on the whole canvas, so they can own the reserved strip. A missing,
   * non-finite or negative side is stored as 0.
   * @default `[0, 0, 0, 0]`
   * @example nv1.layoutInset = [340, 0, 0, 0] // a 340 px panel on the left
   */
  get layoutInset(): [number, number, number, number] {
    // A copy: an edit in place would change the layout with no redraw.
    const [l, t, r, b] = this.model.layout.inset
    return [l, t, r, b]
  }
  set layoutInset(v: [number, number, number, number]) {
    this.model.layout.inset = normalizeInset(v)
    this.emit('change', { property: 'layoutInset', value: this.layoutInset })
    if (this.opts.instances) this.updateTilesFromInstances()
    this.drawScene()
  }

  /**
   * Control whether 2D slices use radiological or neurological convention.
   * @default `false` (neurological)
   * @example nv1.isRadiological = true
   * @see {@link https://niivue.github.io/mono/examples/freesurfer.clip.html | live demo usage}
   */
  get isRadiological(): boolean {
    return this.model.layout.isRadiological
  }
  set isRadiological(v: boolean) {
    this._set('layout', 'isRadiological', v)
  }

  /**
   * Which way the nose points on sagittal slices, independent of
   * `isRadiological`: `true` draws the nose (anterior) on the left, `false` on
   * the right. `null` follows `isRadiological` (radiological puts the nose
   * left, neurological right), which is how sagittal tiles have always been
   * drawn. Axial and coronal tiles are unaffected.
   * @default `null` (follow `isRadiological`)
   * @example nv1.isSagittalNoseLeft = true
   * @see {@link https://niivue.github.io/mono/examples/layout.html | live demo usage}
   */
  get isSagittalNoseLeft(): boolean | null {
    return this.model.layout.isSagittalNoseLeft
  }
  set isSagittalNoseLeft(v: boolean | null) {
    this._set('layout', 'isSagittalNoseLeft', v ?? null)
  }

  /**
   * What 2D slice tiles line up with. `'world'` looks along a world axis, so
   * the slices of an oblique volume look turned and foreshortened. `'image'`
   * lines up with the background volume's voxel grid: slices and voxels are
   * rectangles of their physical size, and slices stay in place while
   * scrolling. If the grid is sheared (e.g. a gantry-tilted CT), this straightens
   * it, so angles and diagonal distances on sheared slices are not true on
   * screen. Measured values still are. Mosaic, custom, multi-instance, 3D and
   * mesh-only views ignore this. New rectangle, ellipse and circle annotations
   * cannot be drawn on image-space slices yet; existing ones keep their world
   * shape and can still be edited.
   * @default 'world'
   * @example nv1.sliceAlignment = 'image'
   */
  get sliceAlignment(): SliceAlignment {
    return this.model.layout.sliceAlignment
  }
  set sliceAlignment(v: SliceAlignment) {
    const value = normalizeSliceAlignment(v)
    // A shape started in one space must not be finished in the other
    if (value !== this.model.layout.sliceAlignment) {
      this._abandonForNewScene()
    }
    this.model.layout.sliceAlignment = value
    this.emit('change', { property: 'sliceAlignment', value })
    this.drawScene()
  }

  /**
   * Clockwise screen rotation of 2D slice tiles in degrees, applied after
   * `isRadiological` and `isSagittalNoseLeft`. A tile shows H^h V^v R(theta) of
   * that view (the flips act on screen, after the turn), so (theta, h, v) looks
   * the same as (theta + 180, !h, !v). Values are rounded to the nearest
   * quarter turn (-90 is stored as 270). Render tiles and NVSlide are
   * unaffected; not animated.
   * @default `0`
   * @example nv1.rotation2D = 90
   */
  get rotation2D(): Rotation2D {
    return this.model.layout.rotation2D
  }
  set rotation2D(v: number) {
    this._set('layout', 'rotation2D', normalizeRotation2D(v))
  }

  /**
   * Mirror 2D slice tiles left-right on screen, after `rotation2D` (see there
   * for the convention). Drawn as the view from behind the slice, so meshes
   * show their far side, as with `isRadiological`.
   * @default `false`
   * @example nv1.isFlipped2DHorizontal = true
   */
  get isFlipped2DHorizontal(): boolean {
    return this.model.layout.isFlipped2DHorizontal
  }
  set isFlipped2DHorizontal(v: boolean) {
    this._set('layout', 'isFlipped2DHorizontal', v)
  }

  /**
   * Mirror 2D slice tiles top-bottom on screen, after `rotation2D`. Drawn as
   * the view from behind the slice, so meshes show their far side.
   * @default `false`
   * @example nv1.isFlipped2DVertical = true
   */
  get isFlipped2DVertical(): boolean {
    return this.model.layout.isFlipped2DVertical
  }
  set isFlipped2DVertical(v: boolean) {
    this._set('layout', 'isFlipped2DVertical', v)
  }

  /**
   * Turn 2D slice tiles by quarter turns on screen (positive = clockwise),
   * whatever the flips. With exactly one flip set, the stored `rotation2D`
   * runs the other way, since the turn applies before the flips.
   * @example nv1.rotate2D(-1) // counterclockwise
   */
  rotate2D(quarterTurns: number): void {
    const step =
      this.isFlipped2DHorizontal !== this.isFlipped2DVertical ? -90 : 90
    this.rotation2D = this.rotation2D + step * quarterTurns
  }

  /**
   * Toggle the on-screen mirror of 2D slice tiles: 'horizontal' swaps left and
   * right, 'vertical' top and bottom.
   * @example nv1.flip2D('vertical')
   */
  flip2D(axis: 'horizontal' | 'vertical'): void {
    if (axis === 'horizontal')
      this.isFlipped2DHorizontal = !this.isFlipped2DHorizontal
    else if (axis === 'vertical')
      this.isFlipped2DVertical = !this.isFlipped2DVertical
  }

  /**
   * Let a single 2D slice (axial, coronal or sagittal alone) use the whole
   * canvas rather than a tile letterboxed to the slice's aspect ratio. The
   * slice draws at the same scale and position either way; filling only means a
   * zoomed view spends the margins on image instead of clipping them away.
   * @default `true`
   * @example nv1.isSingleViewFillCanvas = false
   */
  get isSingleViewFillCanvas(): boolean {
    return this.model.layout.isSingleViewFillCanvas
  }
  set isSingleViewFillCanvas(v: boolean) {
    this._set('layout', 'isSingleViewFillCanvas', v)
  }

  /**
   * Get or set a custom tile layout. When set to a non-empty array this
   * overrides all built-in layout modes (multiplanar, mosaic, hero).
   * Each tile specifies a slice type (AXIAL, CORONAL, SAGITTAL or RENDER) and
   * a normalized [left, top, width, height] position within the canvas (0–1).
   *
   * Set to `null` to revert to built-in layouts.
   *
   * @example
   * // Left half: sagittal, top-right: coronal, bottom-right: axial
   * nv.customLayout = [
   *   { sliceType: 2, position: [0, 0, 0.5, 1.0] },
   *   { sliceType: 1, position: [0.5, 0, 0.5, 0.5] },
   *   { sliceType: 0, position: [0.5, 0.5, 0.5, 0.5] },
   * ];
   */
  get customLayout(): CustomLayoutTile[] | null {
    return this.model.layout.customLayout
  }
  set customLayout(v: CustomLayoutTile[] | null) {
    assertCustomLayout(v)
    this._set('layout', 'customLayout', v)
  }

  /** Clear any custom layout and revert to built-in layout modes. */
  clearCustomLayout(): void {
    this.customLayout = null
  }

  // --- UI Properties ---

  get isColorbarVisible(): boolean {
    return this.model.ui.isColorbarVisible
  }
  set isColorbarVisible(v: boolean) {
    this._set('ui', 'isColorbarVisible', v)
  }

  /**
   * Draw the colorbar of a volume or mesh layer that has a negative colormap as
   * one bar, from negative to positive, with the values the threshold hides in
   * gray. Off draws two bars, positive first.
   * @default `false`
   * @example nv1.isColorbarDiverging = true
   */
  get isColorbarDiverging(): boolean {
    return this.model.ui.isColorbarDiverging
  }
  set isColorbarDiverging(v: boolean) {
    this._set('ui', 'isColorbarDiverging', v, 'gl')
  }

  /**
   * Control whether the orientation cube is shown on the 3D render view.
   * Each face of the cube is labeled with an anatomical direction: Anterior (A), Posterior (P), Left (L), Right (R), Superior (S), Inferior (I).
   * @default `true`
   * @example nv1.isOrientCubeVisible = false
   * @see {@link https://niivue.github.io/mono/examples/vox.basic.html | live demo usage}
   */
  get isOrientCubeVisible(): boolean {
    return this.model.ui.isOrientCubeVisible
  }
  set isOrientCubeVisible(v: boolean) {
    this._set('ui', 'isOrientCubeVisible', v)
  }

  /**
   * Size of the ball compass at the top right of each 2D slice; 0 hides it. At
   * 1, its rings are as wide as 5% of the shorter side of the smallest tile
   * that shows one, kept to 24-40 CSS px. Other sizes multiply that, up to half
   * that side. All compasses are the same size. Mosaics, custom tiles with
   * `sliceMM`, tiles with a side under 120 CSS px and scenes without volumes
   * have none.
   *
   * The compass shows the world axes: a letter at each end and a ring in each
   * world plane. The slice cuts through its center, and like the crosshair, the
   * parts behind the slice are faint, so a tilted slice shows which way it
   * leans. The near letter is the side the slice is seen from: usually `I` for
   * radiological axial slices and `S` for neurological ones; a single flip
   * swaps them. On a sheared volume, image space (see `sliceAlignment`) skews
   * the compass as it does the slice.
   * @default `0`
   * @example nv1.sliceCompassSize = 2
   */
  get sliceCompassSize(): number {
    return this.model.ui.sliceCompassSize
  }
  set sliceCompassSize(v: number) {
    this._set('ui', 'sliceCompassSize', v)
  }

  get isOrientationTextVisible(): boolean {
    return this.model.ui.isOrientationTextVisible
  }
  set isOrientationTextVisible(v: boolean) {
    this._set('ui', 'isOrientationTextVisible', v)
  }

  /**
   * Where 2D tiles draw their orientation text: `'edges'` puts the left letter
   * at the middle of the left edge and the top letter at the middle of the top
   * edge; `'corner'` puts one combined label, left letter then top letter (`RS`
   * for a radiological coronal tile, `AS` for a nose-left sagittal one), at
   * the tile's top-left corner. Corner text keeps the letters off the brain on
   * short, wide tiles. Follows `isRadiological` and `isSagittalNoseLeft`, and
   * draws only where `isOrientationTextVisible` (or a mosaic `L` tag) allows.
   * @default 'edges'
   * @example nv1.orientationTextPosition = 'corner'
   * @see {@link https://niivue.github.io/mono/examples/layout.html | live demo usage}
   */
  get orientationTextPosition(): OrientationTextPosition {
    return this.model.ui.orientationTextPosition
  }
  set orientationTextPosition(v: OrientationTextPosition) {
    this._set('ui', 'orientationTextPosition', v)
  }

  /**
   * Whether the 3D render draws the crosshair. Slices keep theirs; set
   * `crosshairWidth` to 0 to hide it there too.
   * @default `true`
   * @example nv1.is3DCrosshairVisible = false
   */
  get is3DCrosshairVisible(): boolean {
    return this.model.ui.is3DCrosshairVisible
  }
  set is3DCrosshairVisible(v: boolean) {
    this._set('ui', 'is3DCrosshairVisible', v)
  }

  get isGraphVisible(): boolean {
    return this.model.ui.isGraphVisible
  }
  set isGraphVisible(v: boolean) {
    this._isGraphVisibleSet = true
    this._autoShowedGraph = false
    this._set('ui', 'isGraphVisible', v)
  }

  get isRulerVisible(): boolean {
    return this.model.ui.isRulerVisible
  }
  set isRulerVisible(v: boolean) {
    this._set('ui', 'isRulerVisible', v)
  }

  get isCrossLinesVisible(): boolean {
    return this.model.ui.isCrossLinesVisible
  }
  set isCrossLinesVisible(v: boolean) {
    this._set('ui', 'isCrossLinesVisible', v)
  }

  get isLegendVisible(): boolean {
    return this.model.ui.isLegendVisible
  }
  set isLegendVisible(v: boolean) {
    this._set('ui', 'isLegendVisible', v)
  }

  get isMeasureUnitsVisible(): boolean {
    return this.model.ui.isMeasureUnitsVisible
  }
  set isMeasureUnitsVisible(v: boolean) {
    this._set('ui', 'isMeasureUnitsVisible', v)
  }

  /**
   * When false, NiiVue's built-in 2D vector-annotation shapes are not drawn, so
   * an external overlay can render them from `annotationScreenShapes`. The brush
   * cursor and selection handles are unaffected.
   */
  get isAnnotationDrawn(): boolean {
    return this.model.ui.isAnnotationDrawn
  }
  set isAnnotationDrawn(v: boolean) {
    this._set('ui', 'isAnnotationDrawn', v)
  }

  get isThumbnailVisible(): boolean {
    return this.model.ui.isThumbnailVisible
  }
  set isThumbnailVisible(v: boolean) {
    const wasVisible = this.model.ui.isThumbnailVisible
    this.model.ui.isThumbnailVisible = v
    this.emit('change', { property: 'isThumbnailVisible', value: v })
    if (wasVisible && !v) {
      this._loadDeferredData()
    } else {
      this.drawScene()
    }
  }

  get thumbnailUrl(): string {
    return this.model.ui.thumbnailUrl
  }
  set thumbnailUrl(v: string) {
    this._set('ui', 'thumbnailUrl', v)
  }

  /**
   * The app's own data, saved in and restored from documents
   * (`saveDocument` / `loadDocument`). Any JSON-serializable value; NiiVue
   * never reads it, and loading a document without it clears it.
   */
  get customData(): unknown {
    return this.model.customData
  }
  set customData(v: unknown) {
    this.model.customData = v
    this.emit('change', { property: 'customData', value: v })
  }

  get placeholderText(): string {
    return this.model.ui.placeholderText
  }
  set placeholderText(v: string) {
    this._set('ui', 'placeholderText', v)
  }

  get crosshairColor(): number[] {
    return this.model.ui.crosshairColor
  }
  set crosshairColor(v: number[]) {
    this._set('ui', 'crosshairColor', v)
  }

  /**
   * Flat convex polygons (often rectangles) outlined in world mm, e.g. an
   * NVSlide pane's field of view: a frame in the 3D render; on a 2D slice, the
   * whole polygon where it lies in the slice, the crossing segment where the
   * slice cuts it, nothing where it misses (`isSliceVisible: false` keeps it to
   * the 3D render). An outline needs three or more finite corners; one without
   * is dropped.
   */
  get planeOutlines(): PlaneOutline[] {
    return this.model.planeOutlines
  }
  set planeOutlines(v: PlaneOutline[]) {
    this.model.planeOutlines = v.filter(
      (o) =>
        o.cornersMM.length >= 3 &&
        o.cornersMM.every((c) => c.length === 3 && c.every(Number.isFinite)),
    )
    this.emit('change', {
      property: 'planeOutlines',
      value: this.model.planeOutlines,
    })
    this.drawScene()
  }

  get crosshairColorPerAxis(): number[][] {
    return this.model.ui.crosshairColorPerAxis
  }
  /**
   * Per-axis crosshair colors as `[xColor, yColor, zColor]` (each RGBA, 0..1).
   * Set to 3 colors to tint each crosshair segment by the world axis it extends
   * along (X = left-right, Y = anterior-posterior, Z = superior-inferior).
   * Set to `[]` to fall back to the single {@link crosshairColor} for all axes.
   */
  set crosshairColorPerAxis(v: number[][]) {
    this._set('ui', 'crosshairColorPerAxis', v)
  }

  get crosshairGap(): number {
    return this.model.ui.crosshairGap
  }
  set crosshairGap(v: number) {
    this._set('ui', 'crosshairGap', v)
  }

  get crosshairWidth(): number {
    return this.model.ui.crosshairWidth
  }
  set crosshairWidth(v: number) {
    this._set('ui', 'crosshairWidth', v)
  }

  get fontColor(): number[] {
    return this.model.ui.fontColor
  }
  set fontColor(v: number[]) {
    this._set('ui', 'fontColor', v)
  }

  get fontScale(): number {
    return this.model.ui.fontScale
  }
  set fontScale(v: number) {
    // The views size their font in resize(); a redraw alone keeps the old size (#377).
    this._set('ui', 'fontScale', v, 'resize')
  }

  get fontMinSize(): number {
    return this.model.ui.fontMinSize
  }
  set fontMinSize(v: number) {
    this._set('ui', 'fontMinSize', v, 'resize')
  }

  get selectionBoxColor(): number[] {
    return this.model.ui.selectionBoxColor
  }
  set selectionBoxColor(v: number[]) {
    this._set('ui', 'selectionBoxColor', v)
  }

  get measureLineColor(): number[] {
    return this.model.ui.measureLineColor
  }
  set measureLineColor(v: number[]) {
    this._set('ui', 'measureLineColor', v)
  }

  get measureTextColor(): number[] {
    return this.model.ui.measureTextColor
  }
  set measureTextColor(v: number[]) {
    this._set('ui', 'measureTextColor', v)
  }

  /**
   * Vector annotations projected to the last frame's canvas pixels (one per tile
   * showing each), as NiiVue draws them. An overlay can draw them itself with
   * `isAnnotationDrawn = false`.
   */
  get annotationScreenShapes(): readonly AnnotationScreenShape[] {
    return this.model._persistedAnnotationScreenShapes
  }

  /**
   * The annotation drawn under canvas point `x, y` (device px, as
   * clientToCanvas returns): inside its outline, or within `tolerancePx` CSS px
   * of an edge. The nearest wins; ties go to the earlier annotation. Shapes the
   * host hides and a shape being drawn are never picked.
   */
  pickAnnotation(
    x: number,
    y: number,
    opts: {
      tolerancePx?: number
      accept?: (annotation: VectorAnnotation) => boolean
    } = {},
  ): { annotation: VectorAnnotation; distance: number } | null {
    const limit = (opts.tolerancePx ?? 8) * this.effectiveDevicePixelRatio
    const byId = new Map(this.model.annotations.map((a) => [a.id, a]))
    let best: { annotation: VectorAnnotation; distance: number } | null = null
    for (const shape of this.model._persistedAnnotationScreenShapes) {
      const annotation = byId.get(shape.id)
      if (!annotation || (opts.accept && !opts.accept(annotation))) continue
      const distance = Math.min(
        ...shape.polygons.map((p) => polygonDistance(x, y, p)),
      )
      if (distance <= limit && (!best || distance < best.distance))
        best = { annotation, distance }
    }
    return best
  }

  /**
   * True for an annotation the host hides: not drawn (2D or 3D), picked or
   * grabbed, but still stored, exported and saved. A function, so not a saved
   * setting.
   */
  get annotationIsHidden(): ((annotation: VectorAnnotation) => boolean) | null {
    return this.model.annotationIsHidden
  }
  set annotationIsHidden(v:
    | ((annotation: VectorAnnotation) => boolean)
    | null) {
    this.model.annotationIsHidden = v
    this.drawScene()
  }

  /**
   * Calibrate annotation labels (a host's user calibration): lengths times
   * `scale` in `lengthUnit`, areas times scale² in `areaUnit`. Presentation
   * only: annotation geometry and stats stay in mm. null: the background's unit.
   */
  get annotationCalibration(): AnnotationCalibration | null {
    return this.model.annotationCalibration
  }
  set annotationCalibration(v: AnnotationCalibration | null) {
    this.model.annotationCalibration = v
    this.emit('change', { property: 'annotationCalibration', value: v })
    this.drawScene()
  }

  get rulerWidth(): number {
    return this.model.ui.rulerWidth
  }
  set rulerWidth(v: number) {
    this._set('ui', 'rulerWidth', clampRulerSize('rulerWidth', v))
  }

  get rulerTickWidth(): number {
    return this.model.ui.rulerTickWidth
  }
  set rulerTickWidth(v: number) {
    this._set('ui', 'rulerTickWidth', clampRulerSize('rulerTickWidth', v))
  }

  get rulerTickLength(): number {
    return this.model.ui.rulerTickLength
  }
  set rulerTickLength(v: number) {
    this._set('ui', 'rulerTickLength', clampRulerSize('rulerTickLength', v))
  }

  get rulerTickGap(): number {
    return this.model.ui.rulerTickGap
  }
  set rulerTickGap(v: number) {
    this._set('ui', 'rulerTickGap', clampRulerSize('rulerTickGap', v))
  }

  /**
   * Ruler text: 'boxed' (upright on a backing box) or 'along' (turned along
   * the line and outlined, uikit's look). 'along' also draws shape labels
   * outlined and unboxed, at rulerFontSize.
   * @example nv1.rulerLabelStyle = 'along'
   */
  get rulerLabelStyle(): RulerLabelStyle {
    return this.model.ui.rulerLabelStyle
  }
  set rulerLabelStyle(v: RulerLabelStyle) {
    this._set('ui', 'rulerLabelStyle', v)
  }

  /** Ruler length-label size in CSS pixels (tick numbers half); 0 follows the UI font. */
  get rulerFontSize(): number {
    return this.model.ui.rulerFontSize
  }
  set rulerFontSize(v: number) {
    this._set('ui', 'rulerFontSize', clampRulerSize('rulerFontSize', v))
  }

  /**
   * The scale ruler's unit: 'auto' (cm, mm or um by the field of view), 'nm',
   * 'um', 'mm' or 'cm'. An unknown value is ignored with a warning.
   * @example nv1.rulerUnits = 'um'
   */
  get rulerUnits(): RulerUnits {
    return this.model.ui.rulerUnits
  }
  set rulerUnits(v: RulerUnits) {
    if (!RULER_UNITS.includes(v)) {
      log.warn(`rulerUnits: unknown unit '${v}'`)
      return
    }
    this._set('ui', 'rulerUnits', v)
  }

  /** The 4D or signal graph uses the right edge or replaces the multiplanar render tile. */
  get graphPosition(): 'right' | 'multiplanar' {
    return this.model.ui.graph.position ?? 'right'
  }
  set graphPosition(v: 'right' | 'multiplanar') {
    this._setGraph('position', v)
  }

  get graphNormalizeValues(): boolean {
    return this.model.ui.graph.normalizeValues
  }
  set graphNormalizeValues(v: boolean) {
    this._setGraph('normalizeValues', v)
  }

  /**
   * Volume+physio association graph: whether the crosshair BOLD/volume
   * time-course is shown as a series (default true). Set false to plot only the
   * attached physio traces (a "show fMRI trace" toggle).
   */
  get graphShowVolumeTimecourse(): boolean {
    return this.model.ui.graph.showVolumeTimecourse !== false
  }
  set graphShowVolumeTimecourse(v: boolean) {
    this.model.ui.graph.showVolumeTimecourse = v
    this.emit('change', { property: 'graphShowVolumeTimecourse', value: v })
    this.drawScene()
    // The set of visible series changed, so the windowed readout may now report a
    // hidden trace until the next crosshair/frame event — refresh it immediately.
    this.refreshSignalLocation()
  }

  /**
   * Graph data-line thickness multiplier (relative to the DPI-scaled default,
   * 1). <1 thins lines so dense/overlapping traces separate; grid lines unchanged.
   */
  get graphLineWidth(): number {
    return this.model.ui.graph.lineWidth ?? 1
  }
  set graphLineWidth(v: number) {
    this._setGraph('lineWidth', clampFinite(v, GRAPH_LINE_WIDTH_RANGE, 1))
  }

  /**
   * Opacity (0..1) of the multi-series graph data lines (default 1). Below 1,
   * overlapping traces are translucent so intersections are visible.
   */
  get graphLineAlpha(): number {
    return this.model.ui.graph.lineAlpha ?? 1
  }
  set graphLineAlpha(v: number) {
    this._setGraph('lineAlpha', clampFinite(v, [0, 1], 1))
  }

  get graphIsRangeCalMinMax(): boolean {
    return this.model.ui.graph.isRangeCalMinMax
  }
  set graphIsRangeCalMinMax(v: boolean) {
    this._setGraph('isRangeCalMinMax', v)
  }

  // --- Volume Properties ---

  get volumeIllumination(): number {
    return this.model.volume.illumination
  }
  set volumeIllumination(v: number) {
    this._set('volume', 'illumination', v)
  }

  get volumeTransmittanceCutoff(): number {
    return this.model.volume.transmittanceCutoff
  }
  set volumeTransmittanceCutoff(v: number) {
    this._set('volume', 'transmittanceCutoff', v)
  }

  /**
   * What the 3D render tile draws: `VOLUME_RENDER_MODE.COMPOSITE` (default, the
   * OVER ray-march), `VOLUME_RENDER_MODE.MAXIMUM` (maximum-intensity
   * projection), `VOLUME_RENDER_MODE.SLICES` (no march at all -- the three
   * crosshair planes, composited front to back, with overlays sampled on them
   * as the 2D tiles do), or `VOLUME_RENDER_MODE.CINEMATIC` (progressive path
   * tracing of the background volume with the drawing, or PAQD atlases with
   * one label volume or standard overlays, see {@link volumeCinematic}). 2D slices draw a single plane and are unaffected.
   *
   * Only those four values are stored: a fractional value rounds to the
   * nearest mode and anything else falls back to COMPOSITE (see
   * {@link normalizeVolumeRenderMode}), because the shaders test the mode by
   * proximity while the CPU tests it exactly, and a value in between would have
   * the depth pick land on a plane the render never drew. The `change` event
   * carries the stored value.
   */
  get volumeRenderMode(): number {
    return this.model.volume.renderMode
  }
  set volumeRenderMode(v: number) {
    this._set('volume', 'renderMode', normalizeVolumeRenderMode(v))
  }

  /**
   * Which stencil estimates the in-shader LAYER gradient used to light the
   * overlay and drawing ray-march passes from their own normals:
   * `LAYER_GRADIENT_MODE.CENTRAL` (default), `BLOB`, or `SOBEL8`. The
   * background volume is unaffected -- its gradient is precomputed into a
   * texture. Only matters when `volumeIllumination` is above 0, which is what
   * turns layer shading on. An out-of-range value falls back to CENTRAL in the
   * shader. See LAYER_GRADIENT_MODE for the accuracy measurements.
   */
  get volumeLayerGradientMode(): number {
    return this.model.volume.layerGradientMode
  }
  set volumeLayerGradientMode(v: number) {
    this._set('volume', 'layerGradientMode', v)
  }

  /**
   * How strongly overlays, PAQD atlases and the drawing fade with their depth
   * behind the background's surface in the 3D render, [0, 1]. At 1 (the
   * default) a layer half the volume deep is hidden; lower it to see buried
   * activation through the brain (0.69 matches NiiVue 0.6x to that depth).
   * COMPOSITE mode only. In a streamed volume it acts within each brick, and
   * not on overlays streamed separately.
   */
  get volumeLayerDepthFade(): number {
    return this.model.volume.layerDepthFade
  }
  set volumeLayerDepthFade(v: number) {
    this._setClamped(
      'volume',
      'layerDepthFade',
      v,
      [0, 1],
      VOLUME_DEFAULTS.layerDepthFade,
    )
  }

  /** See VolumeRenderConfig.isOverlayOpacityCorrected. */
  get volumeIsOverlayOpacityCorrected(): boolean {
    return this.model.volume.isOverlayOpacityCorrected
  }
  set volumeIsOverlayOpacityCorrected(v: boolean) {
    this._set('volume', 'isOverlayOpacityCorrected', v)
  }

  /**
   * Samples per voxel along the ray in the 3D render. Higher values converge the
   * ray integral at a proportional fragment cost. Clamped to [1, 4]. This does
   * NOT remove concentric banding on smooth structures; for the reconstruction
   * filter see volumeIsCubicInterpolation.
   */
  get volumeSampleRate(): number {
    return this.model.volume.sampleRate
  }
  set volumeSampleRate(v: number) {
    this._set('volume', 'sampleRate', clampSampleRate(v))
  }

  /**
   * Reconstruct the volume with a tricubic B-spline instead of hardware
   * trilinear in the 3D ray-march, removing the blocky texel staircase that C0
   * trilinear leaves on band edges. 2D slices are unaffected. Costs 8 fetches
   * per sample instead of 1. Chunked volumes need a brick halo of at least 2.
   * See VolumeRenderConfig.isCubicInterpolation.
   */
  get volumeIsCubicInterpolation(): boolean {
    return this.model.volume.isCubicInterpolation
  }
  set volumeIsCubicInterpolation(v: boolean) {
    this.model.volume.isCubicInterpolation = v
    // The cubic kernel reads two voxels past a brick face, so a streamed volume
    // planned with the default trilinear halo would reconstruct from
    // clamp-to-edge data and seam. Re-plan every live streamed volume with the
    // larger halo; the renderer independently refuses cubic on any plan that
    // still cannot feed the kernel (a hand-built chunkPlan, say), and warns.
    if (v) {
      for (const chunked of this._chunkedVolumes) {
        void chunked.raiseHaloTo(CUBIC_MIN_HALO)
      }
    }
    this.emit('change', {
      property: 'volumeIsCubicInterpolation',
      value: v,
    })
    this.drawScene()
  }

  /**
   * Both LOD compensation settings are exact no-ops unless a multi-LOD chunked
   * volume is loaded, and nothing on screen says so. Surface that at the moment
   * the setting is made rather than leaving the caller to wonder. Silent when
   * no volume is loaded at all: setting these before `loadVolumes` is normal.
   */
  private _warnIfLodCompensationInert(property: string, value: number): void {
    if (value <= 0 || !this.model.volumes.length) return
    const multiLod = this.model.volumes.some(
      (v) => (v.chunkPlan?.levelDims?.length ?? 0) > 1,
    )
    if (multiLod) return
    log.warn(
      `${property} = ${value} has no effect: no loaded volume is a multi-LOD chunked volume. It only changes bricks fetched from a coarse pyramid level. Call lodCompensation() to see what applies.`,
    )
  }

  /**
   * COARSE BRICKS LOOK TOO DARK next to fine ones -> raise this. (Too
   * TRANSPARENT rather than too dark -> `volumeLodOpacityCompensation`.)
   *
   * Coefficient for the per-level brightness compensation applied to coarse
   * multi-LOD bricks; 0 disables it, clamped to [0, 1]. Useful magnitudes are
   * small: the default is 0.08 per pyramid level and 0.2 is already strong.
   *
   * A coarse brick integrates darker than the fine data it stands in for
   * (averaging voxels destroys the colour/opacity correlation that front-to-back
   * compositing weights by), which reads as a brightness step at a LOD boundary.
   * The correction is one fixed step per pyramid level (`1 - coefficient *
   * log2(k)`). Empirical: sparse material loses more per level than dense.
   *
   * No-op on any volume that is not a multi-LOD chunked volume, and on the 3D
   * render in `VOLUME_RENDER_MODE.SLICES` (one sample per plane whatever the
   * level). Call `lodCompensation()` to see whether it applies and what each
   * level gets. See VolumeRenderConfig.lodBrightnessCompensation.
   */
  get volumeLodBrightnessCompensation(): number {
    return this.model.volume.lodBrightnessCompensation
  }
  set volumeLodBrightnessCompensation(v: number) {
    const val = this._setClamped(
      'volume',
      'lodBrightnessCompensation',
      v,
      LOD_BRIGHTNESS_RANGE,
      VOLUME_DEFAULTS.lodBrightnessCompensation,
    )
    this._warnIfLodCompensationInert('volumeLodBrightnessCompensation', val)
  }

  /**
   * COARSE BRICKS LOOK TOO TRANSPARENT next to fine ones -> raise this. (Too
   * DARK rather than too transparent -> `volumeLodBrightnessCompensation`,
   * which is the one to try first.)
   *
   * Coefficient for the per-level OPACITY compensation applied to coarse
   * multi-LOD bricks in the 3D ray-march; 0 disables it (the default), clamped
   * to [0, 1], the same range as `volumeLodBrightnessCompensation`. The march's
   * step-size correction assumes a coarse voxel is homogeneous; where it is not,
   * the brick renders too see-through. This scales that exponent by
   * `1 + c * (k - 1)`.
   *
   * Measured off by default: it makes dense structure worse (the alpha there is
   * already correct, and inflating it front-loads the march onto nearer, dimmer
   * samples).
   *
   * No-op on any volume that is not a multi-LOD chunked volume, and on 2D slice
   * tiles (one sample, no accumulation). Call `lodCompensation()` to see whether
   * it applies and what each level gets. See
   * VolumeRenderConfig.lodOpacityCompensation.
   */
  get volumeLodOpacityCompensation(): number {
    return this.model.volume.lodOpacityCompensation
  }
  set volumeLodOpacityCompensation(v: number) {
    const val = this._setClamped(
      'volume',
      'lodOpacityCompensation',
      v,
      LOD_OPACITY_RANGE,
      VOLUME_DEFAULTS.lodOpacityCompensation,
    )
    this._warnIfLodCompensationInert('volumeLodOpacityCompensation', val)
  }

  /**
   * Scale of the background volume's step-size opacity correction in the 3D
   * render, [0, 1]; 1 (the default) is the full correction. Lower it when a
   * high-resolution volume renders dark: rays then pass the dim rim of a surface
   * instead of saturating in it. COMPOSITE and CINEMATIC only. See
   * VolumeRenderConfig.opacityCorrection.
   */
  get volumeOpacityCorrection(): number {
    return this.model.volume.opacityCorrection
  }
  set volumeOpacityCorrection(v: number) {
    this._setClamped(
      'volume',
      'opacityCorrection',
      v,
      [0, 1],
      VOLUME_DEFAULTS.opacityCorrection,
    )
  }

  /**
   * Gradient-magnitude opacity modulation for the BACKGROUND volume's 3D
   * ray-march, [0, 1]; 0 (the default) is a no-op. Raising it suppresses
   * homogeneous interior while leaving edges intact: each sample's alpha is
   * scaled by `magnitude ^ (gradientOpacity * 8)`, and the magnitude is near 0
   * wherever the data is flat.
   *
   * Reads the magnitude from the precomputed background gradient texture, so it
   * does nothing to overlays or the drawing layer (those estimate a gradient
   * in-shader -- see `volumeLayerGradientMode`) and nothing on 2D slices, which
   * show one sample with no accumulation. Independent of `volumeIllumination`:
   * this changes opacity, that changes lighting, and either works alone.
   * See `volumeSilhouette` for the companion rim effect.
   */
  get volumeGradientOpacity(): number {
    return this.model.volume.gradientOpacity
  }
  set volumeGradientOpacity(v: number) {
    this._setClamped(
      'volume',
      'gradientOpacity',
      v,
      [0, 1],
      VOLUME_DEFAULTS.gradientOpacity,
    )
  }

  /**
   * Silhouette (Fresnel rim) enhancement for the BACKGROUND volume's 3D
   * ray-march, [0, 1]; 0 (the default) is a no-op.
   *
   * Alpha is scaled by `(1 - |dot(normal, rayDir)|) ^ silhouette`, fading
   * material that faces the camera and keeping material seen edge-on, so a
   * surface reads as an outline; samples more view-aligned than `1 - silhouette`
   * are culled outright. Same background-only, 3D-only scope as
   * `volumeGradientOpacity`, and the two are independent.
   */
  get volumeSilhouette(): number {
    return this.model.volume.silhouette
  }
  set volumeSilhouette(v: number) {
    this._setClamped(
      'volume',
      'silhouette',
      v,
      [0, 1],
      VOLUME_DEFAULTS.silhouette,
    )
  }

  /**
   * Settings of `VOLUME_RENDER_MODE.CINEMATIC` (light, shadows, ambient
   * occlusion, exposure, step, frame count, label mode, colormap). The setter merges a
   * partial object over the current settings and restarts refinement.
   */
  get volumeCinematic(): CinematicOptions {
    return this.model.volume.cinematic
  }
  set volumeCinematic(v: Partial<CinematicOptions>) {
    // Replace, never mutate: the initial object may be shared with a document.
    this._set(
      'volume',
      'cinematic',
      clampCinematicOptions({ ...this.model.volume.cinematic, ...v }),
    )
  }

  /**
   * Mean GPU time (ms) of a cinematic refinement frame, over the first 10
   * frames after the last restart. Null until measured, outside CINEMATIC, or
   * when the GPU offers no timer (WebGPU 'timestamp-query',
   * EXT_disjoint_timer_query_webgl2).
   */
  get cinematicFrameMs(): number | null {
    if (this.model.volume.renderMode !== VOLUME_RENDER_MODE.CINEMATIC)
      return null
    return this.view?.cinematicRenderer.frameMs ?? null
  }

  /** Black outline around 2D overlay voxels above threshold (0 = off). Not
   * drawn while an overlay has `isColormapAlphaKept`. */
  get volumeOutlineWidth(): number {
    return this.model.volume.outlineWidth
  }
  set volumeOutlineWidth(v: number) {
    this._set('volume', 'outlineWidth', v)
  }

  /**
   * Compare two volumes on 2D slices as a checkerboard: squares this many mm
   * wide alternate between the base and the overlay, each at full strength
   * (opacity only hides, at 0). 0, the default, blends them as usual. For a
   * tint per volume, give each its own colormap. The 3D render, a channel stack
   * and `volumeIsV1SliceShader` lines are unaffected.
   */
  get volumeCheckerboardSize(): number {
    return this.model.volume.checkerboardSize
  }
  set volumeCheckerboardSize(v: number) {
    this._set('volume', 'checkerboardSize', v)
  }

  /** Trade the squares of `volumeCheckerboardSize`: the overlay is drawn where
   * the base was. Toggle it on a timer to flicker between the two. */
  get volumeIsCheckerboardSwapped(): boolean {
    return this.model.volume.isCheckerboardSwapped
  }
  set volumeIsCheckerboardSwapped(v: boolean) {
    this._set('volume', 'isCheckerboardSwapped', v)
  }

  get volumeAlphaShader(): number {
    return this.model.volume.alphaShader
  }
  set volumeAlphaShader(v: number) {
    this._set('volume', 'alphaShader', v)
  }

  get volumeIsBackgroundMasking(): boolean {
    return this.model.volume.isBackgroundMasking
  }
  set volumeIsBackgroundMasking(v: boolean) {
    this._set('volume', 'isBackgroundMasking', v, 'gl')
  }

  get volumeIsAlphaClipDark(): boolean {
    return this.model.volume.isAlphaClipDark
  }
  set volumeIsAlphaClipDark(v: boolean) {
    this._set('volume', 'isAlphaClipDark', v)
  }

  /**
   * Honour the background volume's per-voxel colormap alpha on 2D slices,
   * the way the 3D ray-march always has. Default false, because most neuro
   * colormaps ramp alpha near the low end and would gain a fade they never
   * had in 2D. Turn it on for a colormap that carries structure in alpha
   * (constant RGB, ramped A) or to make COLORMAP_TYPE's below-threshold
   * fade visible on the background in 2D.
   */
  get volumeIsColormapAlphaOn2D(): boolean {
    return this.model.volume.isColormapAlphaOn2D
  }
  set volumeIsColormapAlphaOn2D(v: boolean) {
    this._set('volume', 'isColormapAlphaOn2D', v)
  }

  /**
   * Draw label/atlas volumes as region outlines rather than filled regions.
   *
   * `outline` is the neighbour probe distance in the atlas's own voxels: 0 (the
   * default) fills every region, 1 keeps a one-voxel border, larger values give
   * a thicker border. Only the interior is dropped, so the parcellation stays
   * readable over the anatomy underneath. Non-label volumes ignore it.
   *
   * Applies to every loaded label volume when `volumeIndex` is omitted, or to
   * one volume when it is given. It is a per-volume property, so
   * `setVolume(i, { atlasOutline })` and the load options reach it too.
   *
   * ```js
   * nv1.setAtlasOutline(1)     // outline every atlas
   * nv1.setAtlasOutline(0, 1)  // fill volume 1 again
   * ```
   */
  setAtlasOutline(outline: number, volumeIndex?: number): void {
    const val = Number.isFinite(outline) ? Math.max(0, outline) : 0
    const volumes = this.model.getVolumes()
    if (volumeIndex === undefined) {
      for (const vol of volumes) vol.atlasOutline = val
    } else {
      if (!this._checkBounds(volumes, volumeIndex, 'Volume')) return
      volumes[volumeIndex].atlasOutline = val
    }
    // The outline is baked by the orient prepass, so the textures must be
    // rebuilt. Fire-and-forget (this is sync); route a GPU rejection so it
    // isn't an unhandled promise rejection.
    this._updateGLChanged().catch((e) => log.error('setAtlasOutline failed', e))
  }

  /**
   * Force nearest-neighbour 2D sampling for every volume, and nearest-neighbour
   * reslicing of overlays onto the background grid. When false (the default),
   * each volume's `isNearestInterpolation` decides, which defaults to nearest
   * for label data and linear otherwise. The 3D render always samples linearly.
   */
  get volumeIsNearestInterpolation(): boolean {
    return this.model.volume.isNearestInterpolation
  }
  set volumeIsNearestInterpolation(v: boolean) {
    // Resliced overlays bake the choice into their texture.
    this._set('volume', 'isNearestInterpolation', v, 'gl')
  }

  /**
   * How overlapping overlays combine opacity: `OVERLAY_ALPHA_BLEND.MAX`
   * (default), `ADDITIVE` (for maps whose values sum to 1, e.g. tissue
   * fractions), or `UNION` (1 - prod(1 - a)). Only matters with two or more
   * overlays.
   */
  get volumeOverlayAlphaBlend(): OVERLAY_ALPHA_BLEND {
    return this.model.volume.overlayAlphaBlend
  }
  set volumeOverlayAlphaBlend(v: OVERLAY_ALPHA_BLEND) {
    this._set('volume', 'overlayAlphaBlend', v, 'gl')
  }

  /**
   * Blend volumes[0] with the overlays as an equal channel instead of drawing
   * it as an opaque base; slices draw the fused channels on black.
   * Pair with volumeOverlayColorBlend = OVERLAY_COLOR_BLEND.MAX for
   * fluorescence-style fusion. See VolumeRenderConfig.isChannelStack for how
   * colormap and opacity weigh in. Ignored with a single volume, while
   * volumes[0] is chunked unless every volume is streamed, and in
   * multi-instance mode. A hidden or
   * opacity-0 volume drops out of the blend, and a PAQD volume keeps its own
   * atlas path rather than joining as a channel.
   */
  get volumeIsChannelStack(): boolean {
    return this.model.volume.isChannelStack
  }
  set volumeIsChannelStack(v: boolean) {
    this._set('volume', 'isChannelStack', v, 'gl')
  }
  /**
   * How overlapping overlays combine colour: `OVERLAY_COLOR_BLEND.ADDITIVE`
   * (default), `MEAN`, `OVER` (later overlays cover earlier ones), or `MAX`
   * (each component's brightest weighted value, as fluorescence viewers fuse
   * channels). Only matters with two or more overlays. `OVER` sets the colour
   * only: pair it with alpha `UNION` for source-over opacity.
   */
  get volumeOverlayColorBlend(): OVERLAY_COLOR_BLEND {
    return this.model.volume.overlayColorBlend
  }
  set volumeOverlayColorBlend(v: OVERLAY_COLOR_BLEND) {
    this._set('volume', 'overlayColorBlend', v, 'gl')
  }

  get volumeIsV1SliceShader(): boolean {
    return this.model.volume.isV1SliceShader
  }
  set volumeIsV1SliceShader(v: boolean) {
    this._set('volume', 'isV1SliceShader', v)
  }

  get volumeMatcap(): string {
    return this.model.volume.matcap
  }
  set volumeMatcap(v: string) {
    this._set('volume', 'matcap', matcapFromName(v, this.opts.matcaps), 'gl')
  }

  get volumePaqdUniforms(): [number, number, number, number] {
    return this.model.volume.paqdUniforms
  }
  set volumePaqdUniforms(v: [number, number, number, number]) {
    this._set('volume', 'paqdUniforms', v)
  }

  // --- Mesh Properties ---

  get meshXRay(): number {
    return this.model.mesh.xRay
  }
  set meshXRay(v: number) {
    this._setClamped('mesh', 'xRay', v, [0, 1], MESH_DEFAULTS.xRay)
  }

  /**
   * On 2D slices, draw only mesh within this distance (mm, either side) of the displayed
   * voxel plane, over the slice. 0 or Infinity (the default) draws all mesh
   * in front of the slice.
   */
  get meshThicknessOn2D(): number {
    return this.model.mesh.thicknessOn2D
  }
  set meshThicknessOn2D(v: number) {
    this._set('mesh', 'thicknessOn2D', normalizeThicknessOn2D(v))
  }

  /** Line width, in device pixels, of the `crosscut` and `crosscut2` mesh shaders. */
  get meshCrosscutWidth(): number {
    return this.model.mesh.crosscutWidth
  }
  set meshCrosscutWidth(v: number) {
    this._set('mesh', 'crosscutWidth', clampCrosscutWidth(v))
  }

  // --- Draw Properties ---

  get drawIsEnabled(): boolean {
    return this.model.draw.isEnabled
  }
  /**
   * Enable the raster drawing tools (pen/eraser/fill/magic wand). Mutually
   * exclusive with {@link annotationIsEnabled} in practice: with both on, raster
   * drawing intercepts the pointer and vector annotation editing is inert (the
   * first such interaction warns). Turn one off before turning the other on.
   * `false` stops editing but keeps the drawing visible; see `closeDrawing()`.
   */
  set drawIsEnabled(v: boolean) {
    this.model.draw.isEnabled = v
    this.emit('drawingEnabled', { isEnabled: v })
    this.emit('change', { property: 'drawIsEnabled', value: v })
  }

  get drawPenValue(): number {
    return this.model.draw.penValue
  }
  set drawPenValue(v: number) {
    this.model.draw.penValue = v
    this.emit('penValueChanged', { penValue: v })
    this.emit('change', { property: 'drawPenValue', value: v })
  }

  get drawPenSize(): number {
    return this.model.draw.penSize
  }
  set drawPenSize(v: number) {
    this._set('draw', 'penSize', clampPenSize(v), 'none')
  }

  get drawPenShape(): PEN_SHAPE {
    return this.model.draw.penShape
  }
  /**
   * Footprint of the pen when `drawPenSize` is greater than one: a square
   * (`PEN_SHAPE.RECTANGLE`, the default), a round brush (`PEN_SHAPE.CIRCLE`) or
   * a 3D ball across slices (`PEN_SHAPE.SPHERE`, round in mm).
   */
  set drawPenShape(v: PEN_SHAPE) {
    this._set('draw', 'penShape', v, 'none')
  }

  get drawIsFillOverwriting(): boolean {
    return this.model.draw.isFillOverwriting
  }
  set drawIsFillOverwriting(v: boolean) {
    this._set('draw', 'isFillOverwriting', v, 'none')
  }

  get drawTool(): DrawTool {
    return this.model.draw.tool
  }
  /** What a draw click does: see {@link DrawTool}. */
  set drawTool(v: DrawTool) {
    this._set('draw', 'tool', v, 'none')
  }

  get drawClickToSegmentTolerance(): number {
    return this.model.draw.clickToSegmentTolerance
  }
  set drawClickToSegmentTolerance(v: number) {
    this._setClamped(
      'draw',
      'clickToSegmentTolerance',
      v,
      [0, 1],
      DRAW_DEFAULTS.clickToSegmentTolerance,
      'none',
    )
  }

  get drawClickToSegmentIs2D(): boolean {
    return this.model.draw.clickToSegmentIs2D
  }
  set drawClickToSegmentIs2D(v: boolean) {
    this._set('draw', 'clickToSegmentIs2D', v, 'none')
  }

  get drawOpacity(): number {
    return this.model.draw.opacity
  }
  set drawOpacity(v: number) {
    const val = clampFinite(v, [0, 1], DRAW_DEFAULTS.opacity)
    this.model.draw.opacity = val
    this.emit('change', { property: 'drawOpacity', value: val })
    // Not refreshDrawing: the voxels are unchanged, so cinematic keeps its labels.
    if (this.model.drawingVolume) {
      this._drawingDirty = true
      this.drawScene()
    }
  }

  get drawRimOpacity(): number {
    return this.model.draw.rimOpacity
  }
  set drawRimOpacity(v: number) {
    this._set('draw', 'rimOpacity', v)
  }

  /** Drawing rim width in device pixels (default 1); shown while {@link drawRimOpacity} >= 0. */
  get drawRimWidth(): number {
    return this.model.draw.rimWidth
  }
  set drawRimWidth(v: number) {
    this._set('draw', 'rimWidth', v)
  }

  get drawColormap(): string {
    return this.model.draw.colormap
  }
  set drawColormap(v: string) {
    assertDrawColormap(v)
    this.model.draw.colormap = v
    this._drawLut = null
    this.emit('change', { property: 'drawColormap', value: v })
    this._recolorDrawing()
  }

  // A new drawing LUT recolours every voxel (_flushDrawing uploads it all).
  private _recolorDrawing(): void {
    this.refreshDrawing()
    this._refreshSlideAnnotation()
  }

  get drawingVolume(): NVImage | null {
    return this.model.drawingVolume
  }

  set drawingVolume(vol: NVImage | null) {
    if (vol === null) {
      this.closeDrawing()
      return
    }
    const volumes = this.model.getVolumes()
    if (volumes.length === 0) {
      log.warn('drawingVolume: no background volume loaded')
      return
    }
    const back = volumes[0]
    if (!back.dimsRAS) {
      log.warn('drawingVolume: background volume has no dimsRAS')
      return
    }
    if (!vol.dimsRAS) NVTransforms.calculateRAS(vol)
    if (!validateDrawingDimensions(vol.dimsRAS as number[], back.dimsRAS)) {
      log.warn('drawingVolume dims do not match background volume')
      return
    }
    if (!(vol.img instanceof Uint8Array)) {
      log.warn('drawingVolume: img must be a Uint8Array')
      return
    }
    const expectedVoxels = back.dimsRAS[1] * back.dimsRAS[2] * back.dimsRAS[3]
    if (vol.img.length !== expectedVoxels) {
      log.warn(
        `drawingVolume: img length ${vol.img.length} does not match expected ${expectedVoxels}`,
      )
      return
    }
    this._drawingGeneration++
    this.model.drawingVolume = vol
    this.model.draw.isEnabled = true
    this._clearDrawUndo()
    this._drawUndoBase = null
    this._drawLut = null
    this.refreshDrawing()
  }

  // --- Interaction Properties ---

  get primaryDragMode(): number {
    return this.model.interaction.primaryDragMode
  }
  set primaryDragMode(v: number) {
    this._set('interaction', 'primaryDragMode', v, 'none')
  }

  get secondaryDragMode(): number {
    return this.model.interaction.secondaryDragMode
  }
  set secondaryDragMode(v: number) {
    this._set('interaction', 'secondaryDragMode', v, 'none')
  }

  get middleDragMode(): number {
    return this.model.interaction.middleDragMode
  }
  set middleDragMode(v: number) {
    this._set('interaction', 'middleDragMode', v, 'none')
  }

  get isSnapToVoxelCenters(): boolean {
    return this.model.interaction.isSnapToVoxelCenters
  }
  set isSnapToVoxelCenters(v: boolean) {
    this._set('interaction', 'isSnapToVoxelCenters', v, 'none')
  }

  /**
   * Yokes the 2D slice zoom and the 3D render zoom: a wheel, drag or pinch
   * zoom on either sets both to the same value. Default false.
   */
  get isYoked3DTo2DZoom(): boolean {
    return this.model.interaction.isYoked3DTo2DZoom
  }
  set isYoked3DTo2DZoom(v: boolean) {
    this._set('interaction', 'isYoked3DTo2DZoom', v, 'none')
  }

  /**
   * Anchor for the 2D wheel zoom: 'crosshair' (default) holds the crosshair
   * still; 'pointer' holds the point under the mouse pointer still, falling
   * back to the crosshair when the pointer picks no slice.
   */
  get wheelZoomAnchor(): WheelZoomAnchor {
    return this.model.interaction.wheelZoomAnchor
  }
  set wheelZoomAnchor(v: WheelZoomAnchor) {
    this._set('interaction', 'wheelZoomAnchor', v, 'none')
  }

  /**
   * What gestures on a 3D render tile move: the camera ('match', the default,
   * 'rotate', 'pan' or 'zoom') or the active clip plane ('clipPlane'). See
   * RenderDragMode.
   */
  get renderDragMode(): RenderDragMode {
    return this.model.interaction.renderDragMode
  }
  set renderDragMode(v: RenderDragMode) {
    this._set('interaction', 'renderDragMode', v, 'none')
  }

  get isViewModeHotKeyEnabled(): boolean {
    return this.model.interaction.isViewModeHotKeyEnabled
  }
  set isViewModeHotKeyEnabled(v: boolean) {
    this._set('interaction', 'isViewModeHotKeyEnabled', v, 'none')
  }

  /** Step 4D frames with the left and right arrows while hovering the viewer. */
  get isFrameHotKeyEnabled(): boolean {
    return this.model.interaction.isFrameHotKeyEnabled
  }
  set isFrameHotKeyEnabled(v: boolean) {
    this._set('interaction', 'isFrameHotKeyEnabled', v, 'none')
  }

  /**
   * Clip-plane keys (A, C) and crosshair or rotation keys (H/J/K/L, Ctrl+U/D)
   * while hovering the viewer. Off by default so a host can own those keys.
   */
  get isKeyboardShortcutEnabled(): boolean {
    return this.model.interaction.isKeyboardShortcutEnabled
  }
  set isKeyboardShortcutEnabled(v: boolean) {
    this._set('interaction', 'isKeyboardShortcutEnabled', v, 'none')
  }

  /**
   * Opt-in: clicking a legend entry's colour box hides or shows that label
   * (the volume's or mesh layer's `hiddenLabels`); clicking its name still
   * moves the crosshair to the label. Double-clicking a colour box shows only
   * that label (again, when it is the only one shown, shows all). Default
   * false: every click moves the crosshair. Connectome legend entries do not
   * toggle.
   */
  get isLegendToggleEnabled(): boolean {
    return this.model.interaction.isLegendToggleEnabled
  }
  set isLegendToggleEnabled(v: boolean) {
    this._set('interaction', 'isLegendToggleEnabled', v, 'none')
  }

  get isPanFollowingCrosshair(): boolean {
    return this.model.interaction.isPanFollowingCrosshair
  }
  /**
   * Opt-in: when the 2D views are zoomed in ({@link pan2Dxyzmm}`[3] > 1`) and
   * the crosshair moves on its own — keyboard step, {@link setCrosshairPos},
   * or a linked instance — pan just enough that it stays inside every tile's
   * visible window. Off by default (the window stays put and the crosshair may
   * leave it), and explicit pan/zoom gestures are never fought. Enabling also
   * applies immediately against the last rendered layout, so an already
   * off-window crosshair is brought back.
   */
  set isPanFollowingCrosshair(v: boolean) {
    this.model.interaction.isPanFollowingCrosshair = v
    this.emit('change', { property: 'isPanFollowingCrosshair', value: v })
    if (v && applyPanFollowsCrosshair(this)) this.drawScene()
  }

  get windowingStep(): [number, number] {
    return this.model.interaction.windowingStep
  }
  /** Windowing drag gain; see {@link InteractionConfig.windowingStep}. */
  set windowingStep(v: [number, number]) {
    this._set('interaction', 'windowingStep', v, 'none')
  }

  get isWindowingUpperBoundOnly(): boolean {
    return this.model.interaction.isWindowingUpperBoundOnly
  }
  /** See {@link InteractionConfig.isWindowingUpperBoundOnly}. */
  set isWindowingUpperBoundOnly(v: boolean) {
    this._set('interaction', 'isWindowingUpperBoundOnly', v, 'none')
  }

  // --- Annotation Properties ---

  get annotationIsEnabled(): boolean {
    return this.model.annotation.isEnabled
  }
  /**
   * Enable vector annotation editing. Mutually exclusive with
   * {@link drawIsEnabled} in practice: with both on, raster drawing intercepts
   * the pointer and vector annotation editing is inert (the first such
   * interaction warns). Turn one off before turning the other on. Does not
   * affect whether annotations *render* — they always do.
   */
  set annotationIsEnabled(v: boolean) {
    this.model.annotation.isEnabled = v
    // Leaving annotation mode abandons any half-drawn multi-click contour so its
    // preview does not linger.
    if (!v) this._abandonAnnotationInProgress()
    this.emit('change', { property: 'annotationIsEnabled', value: v })
    this.drawScene()
  }

  get annotationActiveLabel(): number {
    return this.model.annotation.activeLabel
  }
  set annotationActiveLabel(v: number) {
    this._set('annotation', 'activeLabel', v, 'none')
  }

  get annotationActiveGroup(): string {
    return this.model.annotation.activeGroup
  }
  set annotationActiveGroup(v: string) {
    this._set('annotation', 'activeGroup', v, 'none')
  }

  get annotationBrushRadius(): number {
    return this.model.annotation.brushRadius
  }
  set annotationBrushRadius(v: number) {
    this._set('annotation', 'brushRadius', v, 'none')
  }

  get annotationIsClickToPlace(): boolean {
    return this.model.annotation.isClickToPlace
  }
  /** See {@link AnnotationConfig.isClickToPlace}. */
  set annotationIsClickToPlace(v: boolean) {
    this.model.annotation.isClickToPlace = v
    if (!v && this._annotationClickStart) {
      this._abandonAnnotationInProgress()
      this.drawScene()
    }
    this.emit('change', { property: 'annotationIsClickToPlace', value: v })
  }

  get annotationIsDrawnFromCenter(): boolean {
    return this.model.annotation.isDrawnFromCenter
  }

  /** See {@link AnnotationConfig.isDrawnFromCenter}. */
  set annotationIsDrawnFromCenter(v: boolean) {
    this.model.annotation.isDrawnFromCenter = v
    // A parked start's rubber band was built the other way; the next move redraws it.
    if (this._annotationClickStart) this.model._annotationPreview = null
    this.emit('change', { property: 'annotationIsDrawnFromCenter', value: v })
    this.drawScene()
  }

  /**
   * False for a shape a press must not grab, resize or select, and that no
   * merge, cut or erase may change (one an overlay hides, a locked segment).
   * A function, so not a saved setting.
   */
  annotationIsGrabbable: ((annotation: VectorAnnotation) => boolean) | null =
    null

  /**
   * False for a shape of another label that a new shape in its group overlaps
   * without cutting (segments that may overlap). A function, so not a saved
   * setting.
   */
  annotationIsCut: ((annotation: VectorAnnotation) => boolean) | null = null

  get annotationMergedGroups(): string[] | null {
    return this.model.annotation.mergedGroups
  }

  /** See {@link AnnotationConfig.mergedGroups}. */
  set annotationMergedGroups(v: string[] | null) {
    this._set('annotation', 'mergedGroups', v, 'none')
  }

  get annotationIsHandleGrab(): boolean {
    return this.model.annotation.isHandleGrab
  }

  /** See {@link AnnotationConfig.isHandleGrab}. */
  set annotationIsHandleGrab(v: boolean) {
    this._set('annotation', 'isHandleGrab', v, 'none')
  }

  get annotationPressMode(): AnnotationPressMode {
    return this.model.annotation.pressMode
  }

  /** See {@link AnnotationConfig.pressMode}. */
  set annotationPressMode(v: AnnotationPressMode) {
    const prev = this.model.annotation.pressMode
    this.model.annotation.pressMode = v
    // Edit draws nothing, so a half-drawn shape would never finish.
    if (
      v === 'edit' &&
      (this._annotationPolyPoints || this._annotationClickStart)
    )
      this._abandonAnnotationInProgress()
    // Add never selects: drop the handles of the shape selected before, and
    // revert a resize or move under way, which pointer-up would no longer commit.
    // Re-setting 'add' (a settings echo) must not end a handle grab.
    if (v === 'add' && prev !== 'add') {
      this._cancelEditDrag()
      this.model._annotationSelection = null
    }
    this.emit('change', { property: 'annotationPressMode', value: v })
    this.drawScene()
  }

  get annotationAreaIsGeometric(): boolean {
    return this.model.annotation.isAreaGeometric
  }

  /** See {@link AnnotationConfig.isAreaGeometric}. Applies to ROIs measured from now on. */
  set annotationAreaIsGeometric(v: boolean) {
    this._set('annotation', 'isAreaGeometric', v, 'none')
  }

  get annotationIsErasing(): boolean {
    return this.model.annotation.isErasing
  }
  set annotationIsErasing(v: boolean) {
    this.model.annotation.isErasing = v
    // A parked click-to-place start would otherwise resume on the next shape
    // press, and a pending contour would close on a double-click.
    if (v && (this._annotationClickStart || this._annotationPolyPoints)) {
      this._abandonAnnotationInProgress()
      this.drawScene()
    }
    this.emit('change', { property: 'annotationIsErasing', value: v })
  }

  get annotationIsVisibleIn3D(): boolean {
    return this.model.annotation.isVisibleIn3D
  }
  set annotationIsVisibleIn3D(v: boolean) {
    this._set('annotation', 'isVisibleIn3D', v)
  }

  get annotationStyle(): AnnotationStyle {
    return this.model.annotation.style
  }
  set annotationStyle(v: AnnotationStyle) {
    this._set('annotation', 'style', v)
  }

  get annotationTool(): AnnotationTool {
    return this.model.annotation.tool
  }
  set annotationTool(v: AnnotationTool) {
    // Re-selecting the current tool (e.g. an app mirroring its toolbar) must
    // not wipe a half-drawn contour (#112).
    if (v === this.model.annotation.tool) return
    this.model.annotation.tool = v
    this.model._annotationSelection = null
    // Switching tools abandons any half-drawn multi-click shape.
    if (this._annotationPolyPoints || this._annotationClickStart)
      this._abandonAnnotationInProgress()
    this.emit('change', { property: 'annotationTool', value: v })
    this.drawScene()
  }

  /**
   * A multi-click contour, click-placed shape or drag-mode
   * angle is half-drawn, or an annotation is being dragged.
   */
  get isAnnotationInProgress(): boolean {
    return Boolean(
      this._angleState !== 'none' ||
        this._annotationPolyPoints ||
        this._annotationClickStart ||
        this._isAnnotationDrag,
    )
  }

  /** Drop the half-drawn annotation (as Escape does); false if there was none. */
  cancelAnnotationInProgress(): boolean {
    if (!this.isAnnotationInProgress) return false
    this._abandonForNewScene()
    this.drawScene()
    return true
  }

  /** Drop a half-drawn multi-click contour or click-placed shape. */
  _abandonAnnotationInProgress(): void {
    // A half-placed angle belongs to the old scene too.
    this._cancelAngle()
    // A drag in progress too: pointer-up would otherwise commit it, e.g. a
    // half-drawn shape on the old scene (#471).
    this._annotationShapeStart = null
    this._annotationClickStart = null
    // A freehand or 3D stroke held mid-drag would commit on pointer-up (#470).
    this._annotationBrushPath = []
    this._frozenLoopPoints = null
    this._annotation3DActive = false
    this._annotation3DMMPath = []
    this._annotation3DFace = null
    // A resize or move would write into the old annotation: put it back.
    this._revertEditDrag()
    this._annotationPolyPoints = null
    this._bezierHandles = []
    this._isBezierPull = false
    this.model._annotationPreview = null
    this._livewireSlice = null
    this._livewireField = null
    this._livewireSeed = null
    this._livewireClicks = 0
  }
  /**
   * End a resize or body move under way, before a history step or an
   * undoable edit: a snapshot now would hold its uncommitted shape, and its
   * pointer-up would push a step that clears redo.
   */
  _cancelEditDrag(): void {
    if (this._editDrag) this.cancelAnnotationInProgress()
  }
  /** Put back the shape of an edit drag not released (cancel, pointercancel, pinch). */
  _revertEditDrag(): void {
    const drag = this._editDrag
    if (!drag) return
    this._editDrag = null
    // Only what a drag writes: an API edit made mid-drag (text, style) stays.
    // Every key is set, so stats or anchorMM a drag gave a shape go too.
    Object.assign(drag.ann, drag.original)
    if (this.model._annotationSelection)
      this.model._annotationSelection = getAnnotationSelection(drag.ann)
    // A handle grab outside annotation mode deselects as it ends (#868).
    if (drag.cpIdx >= 0 && !this.model.annotation.isEnabled)
      this.model._annotationSelection = null
  }
  /**
   * A change that replaces the scene's geometry drops the annotation in
   * progress and, when it was being dragged, ends that drag too, so moves
   * before the release do not fall through to the camera orbit (#470). Other
   * drags (crosshair, contrast) are left alone.
   */
  private get _isAnnotationDrag(): boolean {
    return (
      this._annotationShapeStart !== null ||
      this._annotationBrushPath.length > 0 ||
      this._annotation3DActive ||
      this._isBezierPull ||
      this._editDrag !== null
    )
  }
  private _abandonForNewScene(): void {
    // A drag-mode angle arm is a drag too (secondary drag), as Esc ends it;
    // an orbit while an angle waits for its second arm is not.
    const isAnnotationDrag =
      this._isAnnotationDrag || this._activeDragMode === DRAG_MODE.angle
    this._abandonAnnotationInProgress()
    if (isAnnotationDrag && this.isDragging) resetDragState(this)
  }

  get selectedAnnotation(): string | null {
    return this.model._annotationSelection?.annotationId ?? null
  }

  selectAnnotation(id: string | null): void {
    // Selecting away from a shape mid-drag would leave its edit uncommitted.
    if (id !== this._editDrag?.ann.id) this._cancelEditDrag()
    if (id === null) {
      this.model._annotationSelection = null
    } else {
      const ann = this.model.annotations.find((a) => a.id === id)
      if (ann) {
        this.model._annotationSelection = getAnnotationSelection(ann)
      }
    }
    this.drawScene()
  }

  get annotations(): readonly VectorAnnotation[] {
    return this.model.annotations
  }

  /** Add an annotation; `isUndoable` records an annotationUndo step first. */
  addAnnotation(annotation: VectorAnnotation, isUndoable = false): void {
    if (isUndoable) {
      this._cancelEditDrag()
      this._annotationUndoStack.push(this.model.annotations)
    }
    this.model.annotations.push(annotation)
    this.emit('annotationChanged', {
      action: 'add',
      added: [annotation.id],
      updated: [],
      removed: [],
    })
    this.drawScene()
  }

  /**
   * Set (or clear, with an empty string) the free-text label on an annotation by
   * id. The text shows above the annotation's stats via the overlay seam.
   */
  setAnnotationText(id: string, text: string): void {
    const ann = this.model.annotations.find((a) => a.id === id)
    if (!ann) return
    ann.text = text.length > 0 ? text : undefined
    this.emit('annotationChanged', {
      action: 'text',
      added: [],
      updated: [id],
      removed: [],
    })
    this.drawScene()
  }

  /** Remove an annotation; `isUndoable` records an annotationUndo step first. */
  removeAnnotation(id: string, isUndoable = false): void {
    this._replaceAnnotations([id], [], isUndoable, 'delete')
  }

  /**
   * Remove several annotations as one change (one annotationUndo step when
   * `isUndoable`); emits annotationChanged with action 'delete'.
   */
  removeAnnotations(ids: readonly string[], isUndoable = false): void {
    this._replaceAnnotations(ids, [], isUndoable, 'delete')
  }

  /**
   * Replace annotations `ids` with `added` as one change (one annotationUndo
   * step when `isUndoable`), as a host's edit of several shapes at once (a
   * segment operation); emits annotationChanged with action 'replace'.
   */
  replaceAnnotations(
    ids: readonly string[],
    added: readonly VectorAnnotation[],
    isUndoable = false,
  ): void {
    this._replaceAnnotations(ids, added, isUndoable, 'replace')
  }

  /**
   * A copy of `annotation` placed as a drawn one is, for a script or an agent to
   * add: a rectangle, ellipse, circle, line or arrow given only by its shape
   * is outlined (no polygons when too small to draw), and one without
   * anchorMM is anchored on the volume layer the slice at its slicePosition
   * shows through the crosshair. On an oblique volume that layer is tilted,
   * so slicePosition alone falls off the slices. addAnnotation and
   * replaceAnnotations store what they are given.
   */
  placeAnnotation(annotation: VectorAnnotation): VectorAnnotation {
    const { shape } = annotation
    let ann = { ...annotation }
    if (annotation.polygons.length === 0 && shape && shape.type !== 'text') {
      const width =
        shape.width ?? annotation.style.strokeWidth * strokeUnitMM(this.volumes)
      const polygons = Annotation.generateShape(
        shape.type,
        shape.start,
        shape.end,
        width,
        minShapeMM(this.model),
      )
      // Selection puts a line's width handle at shape.width (2 when unset).
      const isLine = ['line', 'arrow', 'measureLine'].includes(shape.type)
      ann = {
        ...annotation,
        polygons,
        ...(isLine ? { shape: { ...shape, width } } : {}),
      }
    }
    const { tex2mm } = this.model
    // A text or probe is placed at its end (as drawn), not its dot's rim.
    const type = ann.shape?.type
    const pt =
      type === 'text' || type === 'measurePoint'
        ? ann.shape?.end
        : ann.polygons[0]?.outer[0]
    if (ann.anchorMM || !tex2mm || !pt) return ann
    const depthDim = sliceTypeDim(ann.sliceType)
    const plane = NVTransforms.slicePlaneEquation(
      tex2mm,
      ann.sliceType,
      this.model.getSliceTexFracAtMM(depthDim, ann.slicePosition),
    )
    if (!plane) return ann
    return {
      ...ann,
      anchorMM: Annotation.slice2DToMMOnPlane(
        pt,
        ann.sliceType,
        plane.normal,
        plane.point,
      ),
    }
  }

  // The shared mutation: drop `ids` (survivors keep their order), append
  // `added`, clear a dropped selection, emit once and redraw. A no-op emits
  // nothing and records no undo step.
  private _replaceAnnotations(
    ids: readonly string[],
    added: readonly VectorAnnotation[],
    isUndoable: boolean,
    action: 'delete' | 'replace',
  ): void {
    const drop = new Set(ids)
    const removed = this.model.annotations
      .filter((a) => drop.has(a.id))
      .map((a) => a.id)
    if (removed.length === 0 && added.length === 0) return
    if (isUndoable) {
      this._cancelEditDrag()
      this._annotationUndoStack.push(this.model.annotations)
    }
    // A measure shape given without stats (an MCP edit drops stale ones) is
    // measured where it now lies, as a drawn one is. Without its anchor it lies
    // at slicePosition under its own mark, as the viewer draws one.
    const vol = this.model.getVolumes()[0]
    const measured = added.map((a) =>
      vol &&
      !a.stats &&
      a.shape &&
      (Annotation.isMeasureTool(a.shape.type) ||
        Annotation.isTwoLineShape(a.shape.type))
        ? {
            ...a,
            stats:
              Annotation.computeAnnotationStats(
                a,
                vol,
                this.model.annotation.isAreaGeometric,
              ) ?? undefined,
          }
        : a,
    )
    this.model.annotations = [
      ...this.model.annotations.filter((a) => !drop.has(a.id)),
      ...measured,
    ]
    if (drop.has(this.selectedAnnotation ?? ''))
      this.model._annotationSelection = null
    this.emit('annotationChanged', {
      action,
      added: added.map((a) => a.id),
      updated: [],
      removed,
    })
    this.drawScene()
  }

  clearAnnotations(): void {
    // A half-placed contour or held stroke (an eraser's preview) belongs to
    // the cleared annotations.
    this._abandonForNewScene()
    const removed = this.model.annotations.map((a) => a.id)
    this.model.annotations.length = 0
    this._annotationUndoStack.clear()
    this.model._annotationSelection = null
    this.emit('annotationChanged', {
      action: 'clear',
      added: [],
      updated: [],
      removed,
    })
    this.drawScene()
  }

  /**
   * Serialize the vector annotations to a standalone SVG string (`<path>` per
   * polygon, one `<g>` panel per slice plane). `sliceType` defaults to the current
   * single-slice view; in render/multiplanar/none (no single plane on screen)
   * every plane is exported, each panel laid out left-to-right, so shapes drawn
   * directly on the 3D blocks all export rather than only those sharing the first
   * annotation's plane.
   *
   * Path coordinates are panel-local at mm scale; each `<g>` carries
   * `data-origin-mm="minX maxY"` to convert back (`mmX = xLocal + minX`,
   * `mmY = maxY - yLocal`).
   *
   * `slicePosition` restricts the export to one slice and requires a single plane
   * — a depth is measured along that plane's own axis, so it cannot select across
   * planes. Passing it with no single plane (and no explicit `sliceType`) warns
   * and is ignored. Returns null when there are no annotations.
   */
  annotationsToSVG(sliceType?: number, slicePosition?: number): string | null {
    if (this.model.annotations.length === 0) return null
    const type = sliceType ?? this.model.layout.sliceType
    const isSlicePlane =
      type === SLICE_TYPE.AXIAL ||
      type === SLICE_TYPE.CORONAL ||
      type === SLICE_TYPE.SAGITTAL
    // On a tilted volume the slice at a depth is oblique, as the viewer places shapes.
    const plane =
      isSlicePlane && slicePosition !== undefined && this.model.tex2mm
        ? NVTransforms.slicePlaneEquation(
            this.model.tex2mm,
            type,
            this.model.getSliceTexFracAtMM(sliceTypeDim(type), slicePosition),
          )
        : null
    return annotationsToSVG({
      annotations: this.model.annotations,
      // undefined => every plane present
      sliceType: isSlicePlane ? type : undefined,
      slicePosition: slicePosition,
      plane,
      ...(plane
        ? { tolerance: computeTolerance(this.model, plane.normal) }
        : {}),
      metrics: this.view?.fontRenderer.metrics ?? undefined,
      unitMM: strokeUnitMM(this.volumes),
    })
  }

  /** Sequence number of the step annotationUndo would revert (annotationHistoryPush). */
  get annotationUndoTop(): number | undefined {
    return this._annotationUndoStack.undoTop
  }

  /** Sequence number of the step annotationRedo would reapply. */
  get annotationRedoTop(): number | undefined {
    return this._annotationUndoStack.redoTop
  }

  /**
   * Withdraw undo step `seq` while it is still the top one (a host dropping a
   * step it just caused), restoring the redo steps that push cleared.
   */
  discardAnnotationStep(seq: number): void {
    this._annotationUndoStack.discard(seq)
  }

  // The selected id may survive with a different shape: rebuild its handles.
  private _reselectAfterRestore(restored: VectorAnnotation[]): void {
    const kept = restored.find((a) => a.id === this.selectedAnnotation)
    this.model._annotationSelection = kept ? getAnnotationSelection(kept) : null
  }

  /**
   * Forget the annotation undo/redo steps: after a load whose shapes earlier
   * steps lack (undoing one would drop them), as loadAnnotationsJSON does.
   */
  clearAnnotationHistory(): void {
    this._annotationUndoStack.clear()
    if (this._editDrag) this._editDrag.isHistoryCleared = true
  }

  private _stepAnnotationHistory(dir: 'undo' | 'redo'): void {
    this._cancelEditDrag()
    const restored = this._annotationUndoStack[dir](this.model.annotations)
    if (!restored) return
    const delta = annotationDelta(this.model.annotations, restored)
    this.model.annotations = restored
    this._reselectAfterRestore(restored)
    this.emit('annotationChanged', { action: dir, ...delta })
    this.drawScene()
  }

  annotationUndo(): void {
    this._stepAnnotationHistory('undo')
  }

  annotationRedo(): void {
    this._stepAnnotationHistory('redo')
  }

  getAnnotationsJSON(): string {
    return JSON.stringify(this.model.annotations)
  }

  loadAnnotationsJSON(json: string): void {
    const removed = this.model.annotations.map((a) => a.id)
    this.model.annotations = JSON.parse(json) as VectorAnnotation[]
    // A half-drawn shape and the selection belong to the replaced set (#470).
    this._abandonForNewScene()
    this.model._annotationSelection = null
    this._annotationUndoStack.clear()
    this.emit('annotationChanged', {
      action: 'load',
      added: this.model.annotations.map((a) => a.id),
      updated: [],
      removed,
    })
    this.drawScene()
  }

  protected enforceBackendAvailability(): void {
    if (this._distributionBackend === 'both') {
      if (this.opts.backend === 'webgpu' && !navigator.gpu) {
        log.warn('WebGPU not available, falling back to WebGL2')
        this.opts.backend = 'webgl2'
      }
      return
    }
    if (this.opts.backend === 'webgpu' && !navigator.gpu) {
      throw new Error(
        'This niivue WebGPU-only distribution requires browser WebGPU support.',
      )
    }
    if (this._distributionBackend === 'webgpu') {
      if (this.opts.backend === 'webgl2') {
        throw new Error(
          "This niivue distribution includes only WebGPU. Requested backend 'webgl2' is unavailable.",
        )
      }
      this.opts.backend = 'webgpu'
      return
    }
    if (this.opts.backend === 'webgpu') {
      throw new Error(
        "This niivue distribution includes only WebGL2. Requested backend 'webgpu' is unavailable.",
      )
    }
    this.opts.backend = 'webgl2'
  }

  /**
   * Register an external format loader.
   * The converter function receives raw file bytes and returns bytes in a known format.
   * @param converter - function that converts from the source format to the target format
   * @param fromExt - source file extension without dot (e.g. 'vox', 'glb')
   * @param toExt - target format extension without dot: 'nii' for volumes, 'mz3' for meshes
   */
  useLoader(
    converter: (
      buffer: ArrayBuffer,
    ) => ArrayBuffer | Uint8Array | Promise<ArrayBuffer | Uint8Array>,
    fromExt: string,
    toExt: string,
  ): void {
    const to = toExt.toUpperCase()
    const volumeExts = NVVolume.volumeExtensions()
    const meshExts = NVMesh.meshExtensions()
    if (volumeExts.includes(to)) {
      NVVolume.registerExternalReader(fromExt, toExt, converter)
    } else if (meshExts.includes(to)) {
      NVMesh.registerExternalReader(fromExt, toExt, converter)
    } else {
      throw new Error(
        `Unsupported target format "${toExt}". Use a known volume format (e.g. "nii") or mesh format (e.g. "mz3").`,
      )
    }
  }

  private _checkBounds<T>(array: T[], index: number, name: string): boolean {
    if (index < 0 || index >= array.length) {
      log.warn(`${name} index ${index} out of bounds (${array.length} loaded).`)
      return false
    }
    return true
  }

  async attachTo(id: string, isAntiAlias = null): Promise<this> {
    await this._attachHoldingWorkers(() =>
      this._viewLifecycle.attachTo(this, id, isAntiAlias),
    )
    return this
  }

  /**
   * Bind to a canvas. Resolves once the GPU is ready and the current scene is
   * drawn. A load may start before it resolves: its images are drawn once both
   * have finished. If `destroy()` is called first, it still resolves: check
   * `isDestroyed` before using the viewer.
   */
  async attachToCanvas(
    canvas: HTMLCanvasElement,
    isAntiAlias: boolean | null = null,
  ): Promise<this> {
    await this._attachHoldingWorkers(() =>
      this._viewLifecycle.attachToCanvas(this, canvas, isAntiAlias),
    )
    return this
  }

  // An attached viewer keeps the page workers alive between its loads; destroy()
  // lets them go. Not taken in the constructor: a constructor that throws (e.g.
  // the WebGPU build without WebGPU) leaves no instance to destroy.
  private _holdPageWorkers(): void {
    if (this._holdsPageWorkers || this._destroyed) return
    this._holdsPageWorkers = true
    retainPageWorkers()
  }

  // A failed viewer is often dropped without destroy() (e.g. a WebGPU to WebGL2
  // fallback), so a failed attach lets the hold go, unless an earlier attach
  // succeeded or another is still running.
  private async _attachHoldingWorkers(
    attach: () => Promise<unknown>,
  ): Promise<void> {
    this._holdPageWorkers()
    this._attachesPending++
    try {
      const attaching = attach()
      // attach() has dropped any old view by now, unless it rejected its
      // arguments. The new view reads the model while it starts, so changes
      // made meanwhile queue behind the lock and are uploaded once it is
      // attached. Overlapping attaches share the lock.
      if (!this.view) this._attachToken ??= this._beginUpdate()
      await attaching
      this._attachSucceeded = true
    } catch (err) {
      if (this._attachesPending === 1 && !this._attachSucceeded)
        this._releasePageWorkers()
      throw err
    } finally {
      const token = this._attachToken
      if (--this._attachesPending === 0 && token) {
        this._attachToken = null
        if (this._endUpdate(token)) void this._runPendingUpdate()
      }
    }
  }

  private _releasePageWorkers(): void {
    if (!this._holdsPageWorkers) return
    this._holdsPageWorkers = false
    releasePageWorkers()
  }

  /**
   * Rebuild every GPU resource from the model, re-uploading every mesh. The
   * setters (setVolume, setMesh, addMesh, ...) already rebuild only what they
   * changed; call this after editing loaded data in place yourself (e.g. a
   * mesh's `colors`): a setter does not notice such an edit. Cached volume
   * textures are reused unless something they were built from changed; after
   * editing a volume's `img` in place, set its `isDirty` first so its voxels
   * are re-uploaded (see {@link updateVolumeData} for the faster, scoped
   * path). Distinct meshes must not share their `positions`, `indices` or
   * `colors` arrays (e.g. a `{ ...mesh }` copy): recolouring one through
   * setMesh writes the shared array but re-uploads only that mesh, leaving the
   * other stale on screen. Rejects when a mesh does not fit on the GPU.
   */
  async updateGLVolume() {
    for (const mesh of this.model.getMeshes()) clearMeshClusters(mesh)
    await this._updateGL('all')
    this._checkMeshUploads(this.model.meshes)
  }

  /**
   * Resolves once the GPU updates running or queued at the call have
   * finished. Setters that rebuild
   * GPU resources (such as `volumeIsBackgroundMasking`) start the rebuild
   * without returning it, so a screenshot taken straight after one can show
   * the old scene. It waits for the updates running or queued at the call,
   * not for later ones, so updates that keep arriving (a drag, live data) do
   * not hold it. A failed update is not reported here.
   */
  async whenUpdatesSettle(): Promise<void> {
    await this._currentUpdatesSettle()
    // Those updates may have begun before a layout change that needs another
    // stack blend.
    if (!this._destroyed && this.view?.ensureStackBlends?.() === false)
      await this._currentUpdatesSettle()
  }

  private async _currentUpdatesSettle(): Promise<void> {
    if (!this._updating || this._destroyed) return
    // Queued changes ride the next follow-up: settle with that pass.
    if (this._pendingUpdate)
      return new Promise((resolve) => {
        this._pendingWaiters.push({ resolve, reject: () => resolve() })
      })
    // A takeover wakes _updateIdle before its rebuild finishes: follow it to
    // the rebuild that replaced the pass, but not to later follow-ups.
    let token = this._updateToken
    while (token && !this._destroyed) {
      if (this._updateToken === token) await this._updateIdle
      token = this._takenOverBy.get(token) ?? null
    }
  }

  /**
   * @internal Rebuild GPU resources after a setter changed volumes or scene
   * state: every volume and the colorbars, but only the meshes that are new,
   * removed or whose vertex data changed (see `NVMesh._dataVersion`).
   */
  async _updateGLChanged(): Promise<void> {
    await this._updateGL('changed')
  }

  /** _updateGLChanged after the set of volumes changed, which reads
   * differently at the same crosshair. */
  private async _updateVolumeSet(): Promise<void> {
    await this._updateGLChanged()
    if (!this._destroyed) this._emitLocation(NaN, true)
  }

  /**
   * Rebuild GPU resources after a mesh setter: upload new or edited meshes,
   * free removed ones and rebuild the colorbars (mesh layers and connectomes
   * add colorbars). Volume textures are left alone. Rejects when `edited`
   * does not fit on the GPU.
   */
  private async _updateGLMeshes(edited?: NVMeshType): Promise<void> {
    await this._updateGL('changed', [], true)
    if (edited) this._checkMeshUploads([edited])
  }

  /** Throw why the first of `meshes` that has no GPU buffers was refused. */
  private _checkMeshUploads(meshes: readonly NVMeshType[]): void {
    for (const m of meshes) {
      const failed = this.view?.meshUploadErrors.get(m)
      if (failed) throw failed.error
    }
  }

  /** Remove those of `meshes` the GPU could not take, and say why. */
  private async _removeFailedMeshes(
    meshes: readonly NVMeshType[],
  ): Promise<{ mesh: NVMeshType; error: Error }[]> {
    const errors = this.view?.meshUploadErrors
    const failed: { mesh: NVMeshType; error: Error }[] = []
    for (const mesh of meshes) {
      const error = errors?.get(mesh)?.error
      const index = this.model.meshes.indexOf(mesh)
      if (!error || index < 0) continue
      await this.removeMesh(index)
      failed.push({ mesh, error })
    }
    return failed
  }

  /**
   * Rebuild GPU resources, coalescing calls that arrive while one is in
   * flight into a single follow-up. `meshes` picks which mesh resources to
   * rebuild (see MeshRebuild); `volumes` limits the volume rebuild to those
   * whose data changed (omitted = every volume, [] = none); `colorbars`
   * defaults to rebuilding them for a full volume rebuild only. A queued
   * follow-up takes the union of what the coalesced callers asked for.
   * Volumes flagged `isDirty` get a data-version bump first (so their textures
   * are re-uploaded) and join a scoped rebuild.
   */
  private async _updateGL(
    meshes: MeshRebuild,
    volumes?: readonly NVImage[],
    colorbars = !volumes,
    settle?: SettlePass,
  ): Promise<void> {
    const dirty = this._commitDirtyVolumes()
    const changed = volumes && [
      ...volumes,
      ...dirty.filter((v) => !volumes.includes(v)),
    ]
    if (this._updating) {
      this._pendingUpdate = true
      this._pendingFull = true
      this._pendingMeshes = mergeMeshRebuild(this._pendingMeshes, meshes)
      this._pendingColorbars ||= colorbars
      if (changed) for (const v of changed) this._pendingVolumes.add(v)
      else this._pendingAllVolumes = true
      return this._queueBehindUpdate()
    }
    const token = this._beginUpdate()
    let failed = false
    let error: unknown
    // A window set on a scene volume (setVolume, contrast drag, UIKit) reaches
    // its streamed handle and coarse floor here, whichever path set it.
    // A floor queued by a frame switch lands in this pass, with its bricks.
    // So does one a volume queues on becoming the base (_syncDisplay).
    let floor: NVQueuedFloor | null = null
    try {
      for (const c of this._chunkedVolumes)
        if (c._syncDisplay()) this._floorRebakePending = true
      floor = this._queuedCoarseFloor
      this._queuedCoarseFloor = null
      // Re-baking in place is not an install: no set count, no onInstall, and
      // a floor cleared since (null base) stays cleared. While an explicit
      // install is in flight the re-bake stays pending (_setBaseCoarseFloor
      // runs it after), so the outgoing floor is not baked over the new one.
      if (!this._floorInstall && !this._baseCoarseFloor)
        this._floorRebakePending = false // nothing installed to re-bake
      // A queued floor a newer write superseded (a clear, an install) is dropped.
      const queued = floor?.write === this._floorWrites ? floor : null
      const rebake =
        !queued &&
        this._floorRebakePending &&
        !this._floorInstall &&
        this._baseCoarseFloor
      const coarseFloor = queued ? queued.floor : rebake || undefined
      this._computeModulationData()
      if (this.view)
        await this.view.updateBindGroups({
          meshes,
          volumes: changed,
          colorbars,
          ...(coarseFloor !== undefined && { coarseFloor }),
        })
      if (rebake) this._floorRebakePending = false
      if (queued && queued.write === this._floorWrites) {
        this._floorOwed = null
        this._baseCoarseFloorSets++
        queued.onInstall?.(this._baseCoarseFloorSets, this._baseCoarseFloor)
        this._baseCoarseFloor = queued.floor
      }
      if (this.view) this.drawScene()
    } catch (err) {
      failed = true
      error = err
      // Not on the view: the next pass tries again, unless a newer one came.
      if (floor?.write === this._floorWrites) this._queuedCoarseFloor ??= floor
      throw err
    } finally {
      // This pass's callers settle now, not after the follow-ups chained below.
      settle?.(failed, error)
      // Not awaited: the caller is not held by follow-ups (they never throw).
      if (this._endUpdate(token)) void this._runPendingUpdate()
    }
  }

  /**
   * Take the update lock (`_updating`) for the current view. Returns a token
   * that `_endUpdate` checks, so a holder whose lock was taken over (see
   * `_rebuildViewResources`) cannot release its successor's lock.
   */
  private _beginUpdate(): object {
    // Wake any waiter on the previous holder (only non-null on a takeover).
    this._resolveUpdateIdle?.()
    const token = {}
    if (this._updateToken) this._takenOverBy.set(this._updateToken, token)
    this._updateToken = token
    this._updatingView = this.view
    this._updating = true
    this._updateIdle = new Promise((resolve) => {
      this._resolveUpdateIdle = resolve
    })
    return token
  }

  /**
   * Release the update lock if `token` still holds it and wake anything
   * awaiting `_updateIdle`. Returns false when the lock was taken over, in
   * which case the new holder runs the pending follow-up.
   */
  private _endUpdate(token: object): boolean {
    if (this._updateToken !== token) return false
    this._updateToken = null
    this._updatingView = null
    this._updating = false
    this._resolveUpdateIdle?.()
    this._resolveUpdateIdle = null
    return true
  }

  /** Run the single follow-up for updates coalesced while the lock was held. */
  private async _runPendingUpdate(): Promise<void> {
    // After destroy the view is gone; destroy() already released the waiters.
    if (!this._pendingUpdate || this._destroyed) return
    const pendingMeshes = this._pendingMeshes
    // Only scoped updates were queued: rebuild just the volumes whose data
    // changed (none for mesh-only updates).
    const pendingVolumes = this._pendingAllVolumes
      ? undefined
      : [...this._pendingVolumes]
    const pendingColorbars = this._pendingColorbars || this._pendingAllVolumes
    this._pendingUpdate = false
    this._pendingFull = false
    this._pendingMeshes = 'none'
    this._pendingAllVolumes = false
    this._pendingVolumes.clear()
    this._pendingColorbars = false
    await this._runFollowUp((settle) =>
      this._updateGL(pendingMeshes, pendingVolumes, pendingColorbars, settle),
    )
  }

  /** A promise for a caller queued behind `_updating`: it settles with the follow-up. */
  private _queueBehindUpdate(): Promise<void> {
    // After destroy no follow-up runs, so a queued caller would never settle.
    if (this._destroyed) return Promise.resolve()
    return new Promise((resolve, reject) => {
      this._pendingWaiters.push({ resolve, reject })
    })
  }

  /**
   * Run a follow-up and settle the callers queued for it with its outcome. Its
   * failure goes to them, not to the update whose `finally` started it. `run`
   * calls `settle` once its own pass is done, before the follow-ups it chains,
   * so a caller is not held while later updates keep arriving.
   */
  private async _runFollowUp(
    run: (settle: SettlePass) => Promise<void>,
  ): Promise<void> {
    const waiters = this._pendingWaiters
    this._pendingWaiters = []
    const owner = {}
    for (const w of waiters) this._servingWaiters.set(w, owner)
    const settle: SettlePass = (failed, err) => {
      for (const w of waiters) {
        if (this._servingWaiters.get(w) !== owner) continue
        this._servingWaiters.delete(w)
        if (failed) w.reject(err)
        else w.resolve()
      }
    }
    try {
      await run(settle)
      settle(false)
    } catch (err) {
      settle(true, err)
    }
  }

  /**
   * Rebuild every GPU resource of the current view while holding the update
   * lock. View creation/recreation calls this rather than
   * `view.updateBindGroups()` directly: otherwise an update arriving meanwhile
   * (e.g. a per-frame `updateVolumeData`, or an `updateMeshPositions` falling
   * back to a rebuild because the new view has no buffers yet) runs a second
   * `updateBindGroups` on the same view concurrently. An in-flight update on
   * this same view is waited for. One still running on the view this one
   * replaced cannot touch the new view's resources, and may never settle if
   * that view's device is gone, so the lock is taken over instead of waited
   * for. Updates arriving during the rebuild queue behind it.
   */
  async _rebuildViewResources(): Promise<void> {
    // destroy() resolves _updateIdle but leaves _updating set: stop, or spin.
    while (
      this._updating &&
      this._updatingView === this.view &&
      !this._destroyed
    ) {
      await this._updateIdle
    }
    if (this._destroyed) return
    // Callers of a follow-up still running on a replaced view settle with this
    // rebuild, which takes ownership so the old view cannot settle them. With
    // the lock free, any left are settled by their own finished pass.
    const adopted = this._updating ? [...this._servingWaiters.keys()] : []
    this._commitDirtyVolumes()
    const token = this._beginUpdate()
    for (const w of adopted) this._servingWaiters.set(w, token)
    try {
      // A modulator committed just above must not bake its old weights.
      this._computeModulationData()
      if (this.view) await this.view.updateBindGroups()
      for (const w of adopted)
        if (this._servingWaiters.get(w) === token) w.resolve()
    } catch (err) {
      for (const w of adopted)
        if (this._servingWaiters.get(w) === token) w.reject(err)
      throw err
    } finally {
      for (const w of adopted)
        if (this._servingWaiters.get(w) === token)
          this._servingWaiters.delete(w)
      if (this._endUpdate(token)) void this._runPendingUpdate()
    }
  }

  /**
   * commitDirtyVolumes for this model's volumes, then fit each edited
   * volume's label table to the values it now holds.
   */
  private _commitDirtyVolumes(): NVImage[] {
    const dirty = commitDirtyVolumes(this.model.getVolumes())
    for (const vol of dirty) this._refitLabelTable(vol)
    return dirty
  }

  private async updateVolumeAffineOnly(settle?: SettlePass): Promise<void> {
    // An isDirty volume needs its voxels re-uploaded, which the overlay-only
    // affine fast path below may not do (it can skip the background).
    const hasDirty = this._commitDirtyVolumes().length > 0
    if (this._updating) {
      this._pendingUpdate = true
      // A moved volume needs every volume resliced, not a data-only scope.
      this._pendingAllVolumes = true
      if (hasDirty) this._pendingFull = true
      return this._queueBehindUpdate()
    }
    const token = this._beginUpdate()
    let failed = false
    let error: unknown
    try {
      if (!this.view) return
      // The overlay-only fast path leaves the background texture as it is.
      const baseMoved = this._baseAffineMoved
      this._baseAffineMoved = false
      const handled =
        !hasDirty && !baseMoved && (await this.view.updateAffineOverlays?.())
      if (handled) {
        this.drawScene()
        return
      }
      this._computeModulationData()
      // A moved volume leaves mesh buffers valid; only pick up mesh changes.
      await this.view.updateBindGroups({ meshes: 'changed' })
      this.drawScene()
    } catch (err) {
      failed = true
      error = err
      throw err
    } finally {
      settle?.(failed, error)
      // A takeover (false) leaves the follow-up to the new holder.
      if (this._endUpdate(token) && !this._destroyed) {
        if (this._pendingFull) {
          // A full update queued behind this one is a superset of the
          // affine-only rerun; an affine rerun alone would drop it.
          void this._runPendingUpdate()
        } else if (this._pendingUpdate) {
          this._pendingUpdate = false
          this._pendingAllVolumes = false
          void this._runFollowUp((next) => this.updateVolumeAffineOnly(next))
        }
      }
    }
  }

  /**
   * Set a modulation image for a target volume. The modulator's intensity
   * (windowed by its own calMin/calMax) scales the target volume's brightness
   * (RGB) or opacity (alpha) per voxel.
   *
   * Works for both pre-baked RGB/RGBA volumes (V1 tensors) and plain
   * colormapped SCALAR overlays — for scalar overlays the weight is sampled in
   * the colormap GPU prepass through the modulator's overlay transform matrix,
   * so the modulator may live on any co-registered grid.
   *
   * NOTE: `modulateAlpha` differs by target type. For SCALAR overlays it selects
   * RGB (0) vs alpha (non-zero) modulation. For RGB/RGBA (V1 tensor) volumes,
   * only RGB is ever scaled — alpha is preserved to keep V1 sign-polarity bits
   * intact — so a non-zero `modulateAlpha` does NOT produce alpha modulation
   * there (it only sets the exponent for the unused alpha path). Background-volume
   * alpha modulation additionally needs `volumeIsAlphaClipDark` to show as
   * transparency.
   * @param targetId - ID of the volume to modulate
   * @param modulatorId - ID of the volume providing modulation (empty string to clear)
   * @param modulateAlpha - scalar overlays: 0 modulates RGB, non-zero modulates
   *   ALPHA with exponent `max(1, |modulateAlpha|)` (matching the original
   *   NiiVue). RGB/RGBA volumes always modulate RGB only.
   *
   * Re-invalidation: the scalar weight is cached by the modulator's buffer
   * identity + window + data version. Edit a modulator's voxels through
   * {@link updateVolumeData}, or mutate its `img` in place and set its
   * `isDirty` before the next update, and the weight is recomputed.
   */
  async setModulationImage(
    targetId: string,
    modulatorId: string,
    modulateAlpha = 0,
  ): Promise<void> {
    const target = this.volumes.find((v) => v.id === targetId)
    if (!target) {
      log.warn(`setModulationImage: target volume "${targetId}" not found`)
      return
    }
    target.modulationImage = modulatorId || undefined
    target.modulateAlpha = modulateAlpha
    target._modulationData = null
    target._modulationDataKey = undefined
    target._modulationWeight = null
    target._modulationWeightKey = undefined
    await this._updateGLChanged()
  }

  /**
   * Convert a float32 3-frame volume to V1 (eigenvector) RGBA representation.
   * For formats like AFNI that lack NIfTI intent codes, this provides explicit
   * conversion of vector field data (dim4=3, float32) to sign-encoded RGBA.
   * @param volumeIndex - Index of the volume to convert
   * @param isFlipX - Flip X component (default: false)
   * @param isFlipY - Flip Y component (default: false)
   * @param isFlipZ - Flip Z component (default: false)
   */
  async loadImgV1(
    volumeIndex: number,
    isFlipX = false,
    isFlipY = false,
    isFlipZ = false,
  ): Promise<boolean> {
    const vol = this.volumes[volumeIndex]
    if (!vol) {
      log.warn(`loadImgV1: volume index ${volumeIndex} not found`)
      return false
    }
    const ok = NVTensorProcessing.loadImgV1(vol, isFlipX, isFlipY, isFlipZ)
    if (ok) {
      vol.isDirty = true
      await this._updateGLChanged()
    }
    return ok
  }

  /** Compute modulation data for all volumes that have modulationImage set. */
  private _computeModulationData(): void {
    computeModulationData(this.volumes)
    computeModulationWeights(this.volumes)
  }

  get backend(): BackendType | undefined {
    return this.opts.backend
  }

  /** The `@niivue/niivue` package version, e.g. `1.0.0-rc.55`. */
  get version(): string {
    return version
  }

  get isAntiAlias(): boolean {
    return this.opts.isAntiAlias ?? true
  }

  /** Whether dropped files load, and Cmd/Ctrl+C and Cmd/Ctrl+V over the canvas copy and paste. */
  get isDragDropEnabled(): boolean {
    return this.opts.isDragDropEnabled ?? true
  }

  set isDragDropEnabled(enabled: boolean) {
    this.opts.isDragDropEnabled = enabled
    this.emit('change', { property: 'isDragDropEnabled', value: enabled })
  }

  get devicePixelRatio(): number {
    return this.opts.forceDevicePixelRatio ?? -1
  }

  /** @deprecated Use devicePixelRatio */
  get forceDevicePixelRatio(): number {
    return this.devicePixelRatio
  }

  /**
   * The device pixel ratio the canvas renders at: the `devicePixelRatio`
   * option when it is above 0, else `window.devicePixelRatio`. Client (CSS)
   * pixels times this are canvas pixels.
   */
  get effectiveDevicePixelRatio(): number {
    return effectiveDevicePixelRatio(this.opts.forceDevicePixelRatio)
  }

  set devicePixelRatio(dpr: number) {
    // Controllers sharing a canvas render it at one ratio, so all follow.
    const ctrls = new Set([this, ...(getCanvasInstances(this.canvas) ?? [])])
    for (const ctrl of ctrls) {
      ctrl.opts.forceDevicePixelRatio = dpr
      if (!ctrl.view) continue
      ctrl.view.forceDevicePixelRatio = dpr
      // resize() also rebuilds instance tiles for the new canvas pixel size.
      ctrl.resize()
    }
  }

  /** @deprecated Use devicePixelRatio */
  set forceDevicePixelRatio(dpr: number) {
    this.devicePixelRatio = dpr
  }

  getClipPlaneDepthAziElev(clipPlaneIndex = 0): [number, number, number] {
    return this.model.getClipPlaneDepthAziElev(clipPlaneIndex)
  }

  setClipPlaneDepthAziElev(
    depth: number,
    azimuth: number,
    elevation: number,
    clipPlaneIndex = 0,
  ): void {
    this.model.setClipPlaneDepthAziElev(
      depth,
      azimuth,
      elevation,
      clipPlaneIndex,
    )
    this.emit('clipPlaneChange', { clipPlane: [depth, azimuth, elevation] })
    this.drawScene()
  }

  setClipPlane(depthAzimuthElevation: number[]): void {
    const dae = depthAzimuthElevation
    this.model.setClipPlaneDepthAziElev(
      dae[0],
      dae[1],
      dae[2],
      this.activeClipPlaneIndex,
    )
    this.emit('clipPlaneChange', { clipPlane: [...dae] })
    this.drawScene()
  }

  /**
   * Move the scene to `target` over time instead of in one jump: the camera,
   * zoom and pan, the crosshair, clip planes, and each volume's window,
   * opacity and 4D frame or each mesh's opacity. Anything the target leaves
   * out stays where it is. Every frame writes through the same public
   * setters, so the usual change events fire along the way.
   *
   * Only one transition runs at a time: a new call stops the one running
   * (it resolves with reason `'superseded'`) and starts from wherever that one
   * left the scene. By default pressing on or scrolling the canvas stops it
   * too. The promise resolves, never rejects, once the target is reached or
   * the transition is stopped. If the page stops drawing frames (a hidden
   * tab), the scene jumps to the target shortly after the duration and the
   * reason is `'stalled'`. If a setter throws or rejects while writing the
   * target, the reason is `'failed'` and `failed` names what did not land.
   *
   * A volume's window and opacity go through a GPU rebuild on every write,
   * so on a large or chunked volume those frames are dropped rather than
   * queued; camera, crosshair, clip plane and mesh opacity changes only
   * redraw.
   *
   * @example
   * await nv1.animateTo({ azimuth: 120, elevation: 20 }, { duration: 1000 })
   * await nv1.animateTo({ volumes: { 1: { opacity: 0 } } })
   * await nv1.animateTo({ azimuth: 360 }, { angles: 'literal', duration: 4000 })
   */
  animateTo(
    target: AnimationTarget,
    options: AnimationOptions = {},
  ): Promise<AnimationResult> {
    this._animation?.stop('superseded')
    if (this._destroyed)
      return Promise.resolve({
        completed: false,
        reason: 'destroyed',
        elapsedMs: 0,
      })
    const anim = new Animation(
      planAnimation(this, target, options.angles),
      options,
    )
    this._animation = anim
    const canvas = this.canvas
    const onInput = (): void => anim.stop('input')
    const listen = canvas !== null && options.interruptOnInput !== false
    if (listen) {
      canvas.addEventListener('pointerdown', onInput)
      canvas.addEventListener('wheel', onInput, { passive: true })
    }
    void anim.result.then(() => {
      if (listen) {
        canvas.removeEventListener('pointerdown', onInput)
        canvas.removeEventListener('wheel', onInput)
      }
      if (this._animation === anim) this._animation = null
    })
    return anim.start()
  }

  /** Stop the running transition where it is (reason `'stopped'`). */
  stopAnimation(): void {
    this._animation?.stop('stopped')
  }

  /** True while an animateTo transition is running. */
  get isAnimating(): boolean {
    return this._animation?.running ?? false
  }

  setClipPlanes(depthAziElevs: number[][]): void {
    for (let i = 0; i < NUM_CLIP_PLANE; i++) {
      if (i < depthAziElevs.length) {
        const [depth, azimuth, elevation] = depthAziElevs[i]
        this.model.setClipPlaneDepthAziElev(depth, azimuth, elevation, i)
      } else {
        this.model.setClipPlaneDepthAziElev(2.0, 0, 0, i)
      }
    }
    this.drawScene()
  }

  private async _loadDeferredData(): Promise<void> {
    const vols = this._deferredVolumes
    const meshes = this._deferredMeshes
    this._deferredVolumes = null
    this._deferredMeshes = null
    // Replayed under their own tickets: no new claim, no document abort.
    if (vols?.joined)
      await this._replayDrop(
        [...vols.items, ...vols.joined],
        (v) => this._replaceVolumes([v], vols.seq),
        async (v) =>
          vols.seq === this._loadSeq.volumes && this._addVolume(v, vols.seq),
      )
    else if (vols)
      // Logged, so the held meshes still load.
      await this._replaceVolumes(vols.items, vols.seq).catch((err) =>
        log.error('Failed to load volumes:', err),
      )
    if (meshes?.joined)
      await this._replayDrop(
        [...meshes.items, ...meshes.joined],
        (m) => this._replaceMeshes([m], meshes.seq),
        async (m) => meshes.seq === this._loadSeq.meshes && this.addMesh(m),
      )
    else if (meshes) await this._replaceMeshes(meshes.items, meshes.seq)
    if (!vols && !meshes) this.drawScene()
  }

  /** As loadFiles: the first file that loads replaces, the rest join it. */
  private async _replayDrop<T>(
    items: T[],
    replace: (item: T) => Promise<unknown>,
    add: (item: T) => Promise<unknown>,
  ): Promise<void> {
    let load = replace
    for (const item of items) {
      try {
        await load(item)
        load = add
      } catch (err) {
        log.error('Failed to load file:', err)
      }
    }
  }

  get volumes() {
    return this.model.volumes
  }

  get meshes() {
    return this.model.meshes
  }

  async loadMatcap(matcapName: string): Promise<void> {
    const url = matcapFromName(matcapName, this.opts.matcaps)
    this.model.volume.matcap = url
    this.emit('change', { property: 'volumeMatcap', value: url })
    await this._updateGLChanged()
  }

  /**
   * Fetch and prepare a volume without adding it, so a caller can finish any
   * step that may still fail before changing the scene, then pass the result
   * to `addVolume` (which re-applies its `colormap`). Not exposed through
   * nv-mcp: it returns a live `NVImage`, not serializable state.
   */
  async prepareVolume(volume: ImageFromUrlOptions | NVImage): Promise<NVImage> {
    return NVModel.prepareVolume(volume)
  }

  /**
   * Add a volume. A volume load, document or destroy called while this is still
   * loading drops it.
   * @returns the image added (a copy of an `NVImage` given), or null if dropped.
   */
  async addVolume(
    volume: ImageFromUrlOptions | NVImage,
  ): Promise<NVImage | null> {
    return this._addVolume(volume)
  }

  /** @internal For slow work whose result is then added: call before it, and the
   * returned check tells whether a newer load has superseded it, as addVolume's. */
  _claimVolumeAdd(): () => boolean {
    const ticket = this._volumeTickets
    return () => this._loadSeq.volumes <= ticket
  }

  /** @internal addVolume, giving the image added, or null when it was dropped:
   * by a newer load, or because `isWanted` is false once it is ready. */
  async _addVolume(
    volume: ImageFromUrlOptions | NVImage,
    ticket = this._volumeTickets,
    isWanted = () => true,
  ): Promise<NVImage | null> {
    const prepared = await NVModel.prepareVolume(volume)
    // Dropped only by a replace called after this add.
    if (this._loadSeq.volumes > ticket || !isWanted()) return null
    const { model } = this
    const base = model.volumes[0]
    const was = spatialUnit(base?.spatialUnit ?? 0).mm
    const added = model.addPreparedVolume(prepared)
    const scale = spatialUnit(base?.spatialUnit ?? 0).mm / was
    if (scale !== 1) {
      // It gave the background its unit: what was placed on that follows.
      this._abandonForNewScene()
      const [x, y, z, zoom] = this.pan2Dxyzmm
      this.pan2Dxyzmm = [x * scale, y * scale, z * scale, zoom]
      model.annotations = model.annotations.map((a) =>
        scaleAnnotation(a, scale),
      )
      this._reselectAfterRestore(model.annotations)
      this._annotationUndoStack.clear()
      if (model.annotations.length)
        this.emit('annotationChanged', {
          action: 'replace',
          added: [],
          updated: model.annotations.map((a) => a.id),
          removed: [],
        })
    }
    // Joins its group's pending frame switch; a loadVolumes scene never does.
    const group = added.frameSource?.group
    const pending = group && this._frameRequests.get(group)
    if (pending && !pending.members.includes(added)) pending.members.push(added)
    this.emit('volumeLoaded', { volume: added })
    this._syncAutoMrsi([added])
    await this._updateVolumeSet()
    return added
  }

  /** Replace the volumes. A newer volume load wins even if this one finishes
   * later; mesh and signal loads are independent. */
  async loadVolumes(
    volumes:
      | ImageFromUrlOptions
      | NVImage
      | Array<ImageFromUrlOptions | NVImage>,
  ): Promise<this> {
    // A new scene supersedes a document still restoring or a pending paste.
    this._supersedeScene('volumes')
    return this._replaceVolumes(volumes, this._loadSeq.volumes)
  }

  /** loadVolumes under a volume ticket, which a newer claim supersedes. */
  private async _replaceVolumes(
    volumes:
      | ImageFromUrlOptions
      | NVImage
      | Array<ImageFromUrlOptions | NVImage>,
    seq: number,
  ): Promise<this> {
    if (seq < this._loadSeq.volumes) return this
    this._loadSeq.volumes = seq
    // A committed document keeps what it applied; its volumes, drawing and
    // slide plane still to come yield to these.
    this._documentTail?.abort()
    if (!Array.isArray(volumes)) volumes = [volumes]
    if (this.model.ui.isThumbnailVisible) {
      this._deferredVolumes = { items: volumes, seq }
      return this
    }
    // Fetch + parse new volumes in parallel — the old volumes stay rendered
    // throughout, since prepareVolume only touches local NVImage objects.
    const loaded = await Promise.all(
      volumes.map((v) => NVModel.prepareVolume(v)),
    )
    // A newer load started meanwhile: it owns the scene, whichever finishes first.
    if (seq !== this._loadSeq.volumes) return this
    // The new set replaces the old one, so ids only need to be unique within it
    // (the same URL listed twice gets `<id>` and `<id>-2`).
    assignUniqueVolumeIds(loaded)
    adoptSpatialUnits(loaded)
    // Atomic swap: keep refs to the old volumes so we can release their GPU
    // resources AFTER the new bind groups are live. Replace the model's
    // volume array in place — the view's bind groups still point at the old
    // textures until updateGLVolume rebuilds them, so the canvas keeps
    // showing the previous frame across the swap instead of flashing blank.
    const previous = this.model.getVolumes()
    for (let i = previous.length - 1; i >= 0; i--) {
      this.emit('volumeRemoved', { volume: previous[i], index: i })
    }
    this.model.volumes = loaded
    this._abortOrphanedFrameRequests(previous)
    // A half-drawn shape's points belong to the old background (#470).
    this._abandonForNewScene()
    this.model._setupPivot3D()
    // The volume set changed: drop the associated-graph memo so a same-named 4D
    // reload doesn't reuse the previous volume's sampled BOLD time-course (the
    // cache key is id-based). removeAllVolumes does this; the atomic swap must too.
    this.model.invalidateGraphCache()
    for (const vol of loaded) {
      this.emit('volumeLoaded', { volume: vol })
    }
    this._syncAutoMrsi(loaded)
    await this._updateVolumeSet()
    // New bind groups are live; the old GPU textures are no longer referenced.
    for (const vol of previous) {
      this.model._releaseGPU(vol as unknown as Record<string, unknown>)
      vol.img = null
    }
    return this
  }

  /**
   * Add a mesh. Rejects if it cannot be read (even if superseded while
   * loading, matching `addVolume`); a mesh load, document or destroy called
   * after this, and finished first, drops a mesh that loads cleanly. A mesh too
   * large for the GPU is removed again, and rejects.
   * @returns the mesh added, or null if dropped.
   */
  async addMesh(
    mesh: MeshFromUrlOptions | NVMeshType,
  ): Promise<NVMeshType | null> {
    const seq = this._loadSeq.meshes
    const added = await this.model.addMesh(
      mesh,
      () => seq === this._loadSeq.meshes,
    )
    // Null means a newer mesh load, document or destroy superseded this add.
    if (!added) return null
    // A mesh object refused before may fit now.
    this.view?.meshUploadErrors.delete(added)
    this.emit('meshLoaded', { mesh: added })
    await this._updateGLMeshes()
    const [failed] = await this._removeFailedMeshes([added])
    if (failed) throw failed.error
    return added
  }

  /** Replace the meshes. A newer mesh load wins even if this one finishes
   * later; volume and signal loads are independent. A mesh too large for the
   * GPU is removed again, and rejects; the others stay. */
  async loadMeshes(
    meshes: MeshFromUrlOptions | MeshFromUrlOptions[],
  ): Promise<this> {
    if (!Array.isArray(meshes)) meshes = [meshes]
    this._supersedeScene('meshes')
    return this._replaceMeshes(meshes, this._loadSeq.meshes)
  }

  /** loadMeshes under a mesh sequence number, which a newer load supersedes. */
  private async _replaceMeshes(
    meshes: MeshFromUrlOptions[],
    seq: number,
  ): Promise<this> {
    if (seq !== this._loadSeq.meshes) return this
    if (this.model.ui.isThumbnailVisible) {
      this._deferredMeshes = { items: meshes, seq }
      return this
    }
    await this.removeAllMeshes()
    // Load all meshes in parallel, then add in original order
    const loaded = await Promise.all(meshes.map((m) => NVMesh.loadMesh(m)))
    for (const m of loaded) {
      // Superseded, as in loadVolumes; also by a meshLoaded listener.
      if (seq !== this._loadSeq.meshes) return this
      const added = await this.model.addMesh(m)
      if (added) this.emit('meshLoaded', { mesh: added })
    }
    await this._updateGLMeshes()
    const [failed] = await this._removeFailedMeshes(loaded)
    if (failed) throw failed.error
    return this
  }

  get signals(): NVSignalType[] {
    return this.model.signals
  }

  /**
   * Add a pre-built signal or load one from a URL/File.
   * @returns the signal added, or null if a document or destroy called while it
   * was loading dropped it.
   */
  async addSignal(
    signal: SignalFromUrlOptions | NVSignalType,
  ): Promise<NVSignalType | null> {
    const scene = this._loadSeq.scene
    const sig = 'raw' in signal ? signal : await NVSignal.loadSignal(signal)
    if (scene !== this._loadSeq.scene) return null
    this.model.addSignal(sig)
    this.emit('signalLoaded', { signal: sig })
    this.drawScene()
    return sig
  }

  /** Load one or more signals (physio TSV or NIfTI/NIfTI-MRS). */
  async loadSignals(
    signals: SignalFromUrlOptions | SignalFromUrlOptions[],
  ): Promise<this> {
    if (!Array.isArray(signals)) signals = [signals]
    const scene = this._loadSeq.scene
    const loaded = await Promise.all(signals.map((s) => NVSignal.loadSignal(s)))
    if (scene !== this._loadSeq.scene) return this // a document replaced it
    for (const sig of loaded) {
      this.model.addSignal(sig)
      this.emit('signalLoaded', { signal: sig })
    }
    // A fresh signal set starts at the full x-extent (drop any prior zoom/pan).
    this.model.signalViewWindow = null
    this.drawScene()
    return this
  }

  /**
   * Add a spectroscopy signal whose spectrum is read live from the crosshair
   * voxel of a complex MRSI volume (loaded on the volume path; carries
   * `complexFID` + `mrsMeta`). The graph re-derives the voxel's spectrum on
   * every crosshair move — the core enabler for MRSI navigation. FSL-MRS
   * `halveFirstPoint` is on by default; pass `display` to override or to set a
   * ppm window/component. Throws if `volumeId` is not a loaded MRSI volume.
   */
  addMrsiSignal(
    volumeId: string,
    opts: {
      name?: string
      display?: Partial<NVSignalDisplay>
      annotations?: SignalAnnotation[]
    } = {},
  ): this {
    this._addMrsiSignal(volumeId, opts)
    return this
  }

  /** @internal addMrsiSignal, giving the signal added. */
  _addMrsiSignal(
    volumeId: string,
    opts: Parameters<NiiVue['addMrsiSignal']>[1] = {},
  ): NVSignalType {
    const vol = this.model.volumes.find((v) => v.id === volumeId)
    if (!vol?.complexFID || !vol.mrsMeta) {
      throw new Error(
        `addMrsiSignal: "${volumeId}" is not a loaded complex MRSI volume`,
      )
    }
    // An explicit spectrum for this volume replaces the automatic one, keeping
    // the graph it showed (no release while the swap leaves no signal).
    const auto = this._autoMrsi
    if (auto?.volume === vol) {
      this._autoMrsi = null
      const index = this.model.signals.indexOf(auto.signal)
      const removed = this.model.removeSignal(index)
      if (removed) this.emit('signalRemoved', { signal: removed, index })
    }
    return this._attachMrsi(vol, opts, false)
  }

  /** Add the crosshair spectrum of MRSI `vol`, owning it before listeners run. */
  private _attachMrsi(
    vol: NVImage,
    opts: {
      name?: string
      display?: Partial<NVSignalDisplay>
      annotations?: SignalAnnotation[]
    },
    isAuto: boolean,
  ): NVSignalType {
    const m = vol.mrsMeta as NonNullable<NVImage['mrsMeta']>
    const name = opts.name ?? `${vol.name} spectrum`
    const sig: NVSignalType = {
      id: name,
      name,
      kind: 'spectroscopy',
      // Placeholder FID; the live spectrum is extracted per crosshair voxel.
      raw: {
        kind: 'spectroscopy',
        fid: new Float32Array(m.nPoints * 2),
        nPoints: m.nPoints,
        nTransients: 1,
        dwell: m.dwell,
        spectrometerFreq: m.spectrometerFreq,
        nucleus: m.nucleus,
      },
      display: {
        ...defaultSignalDisplay(),
        average: false,
        halveFirstPoint: true,
        ...(opts.display ?? {}),
      },
      attachedToId: vol.id,
      followsCrosshair: true,
      // Copy so later caller mutation cannot change render state.
      annotations: opts.annotations?.map(NVSignal.cloneAnnotation) ?? [],
    }
    this.model.addSignal(sig)
    if (isAuto) this._autoMrsi = { signal: sig, volume: vol }
    this.emit('signalLoaded', { signal: sig })
    this.drawScene()
    return sig
  }

  /**
   * Retire the automatic spectrum once its volume or signal is gone, then give
   * the first NIfTI-MRS volume among `added` one when no signal is loaded
   * (#992). Runs after a load commits; a superseded load never reaches it.
   */
  private _syncAutoMrsi(added: NVImage[]): void {
    const auto = this._autoMrsi
    if (
      auto &&
      !(
        this.model.volumes.includes(auto.volume) &&
        this.model.signals.includes(auto.signal)
      )
    ) {
      this._autoMrsi = null
      this.removeSignal(this.model.signals.indexOf(auto.signal))
      this._releaseAutoGraph()
    }
    if (this._autoMrsi || this.model.signals.length) return
    // A volumeLoaded listener may already have removed it.
    const vol = added.find(
      (v) => v.complexFID && v.mrsMeta && this.model.volumes.includes(v),
    )
    if (!vol) return
    this._attachMrsi(vol, {}, true)
    // A signalLoaded listener may have removed it or swapped in its own.
    // Cast: TS keeps the null narrowing from above across the listener calls.
    const owned = this._autoMrsi as { signal: NVSignalType } | null
    if (owned && !this.model.signals.includes(owned.signal))
      this._autoMrsi = null
    const hasSpectrum = this.model.signals.some(
      (sig) => sig.followsCrosshair && sig.attachedToId === vol.id,
    )
    // Owned first, so a change listener's own addMrsiSignal replaces it; _set,
    // not the setter, announces it without making it the host's.
    if (
      hasSpectrum &&
      !this._isGraphVisibleSet &&
      !this.model.ui.isGraphVisible
    ) {
      this._autoShowedGraph = true
      this._set('ui', 'isGraphVisible', true)
    }
  }

  /** Turn off a graph an automatic spectrum turned on, once no signal is left. */
  private _releaseAutoGraph(): void {
    if (!this._autoShowedGraph || this.model.signals.length) return
    this._autoShowedGraph = false
    if (!this._isGraphVisibleSet) this._set('ui', 'isGraphVisible', false)
  }

  removeSignal(index: number): this {
    const removed = this.model.removeSignal(index)
    if (removed) {
      this.emit('signalRemoved', { signal: removed, index })
      this._releaseAutoGraph()
      this.drawScene()
    }
    return this
  }

  removeAllSignals(): this {
    for (let i = this.model.signals.length - 1; i >= 0; i--) {
      const removed = this.model.removeSignal(i)
      if (removed) this.emit('signalRemoved', { signal: removed, index: i })
    }
    this._releaseAutoGraph()
    this.drawScene()
    return this
  }

  /** Emit a `signalLocationChange` readout for the given graph data + x value. */
  private emitSignalLocation(data: GraphData, xValue: number): void {
    const values = signalValuesAt(data, xValue)
    const xLabel = data.xAxis?.label ?? ''
    const fmt = (n: number) =>
      Number.isFinite(n)
        ? Number.isInteger(n)
          ? String(n)
          : n.toPrecision(4)
        : 'n/a'
    const parts = values.map((v) => `${v.label}=${fmt(v.value)}`)
    const string = `${xLabel} ${fmt(xValue)}  ${parts.join('  ')}`
    this.emit('signalLocationChange', { xValue, xLabel, values, string })
  }

  /**
   * Set the signal graph cursor from a plot-relative x fraction (0 = left edge,
   * 1 = right edge). Draws a faint marker line and emits `signalLocationChange`
   * with the values of every series at that location (for a status-bar readout).
   * In an associated volume+physio view it also scrubs the 4D volume to the
   * nearest frame.
   */
  setSignalCursorFraction(xFrac: number): this {
    // Use the dispatched graph data so the readout matches what is drawn
    // (signal-only or associated volume+physio time view).
    const data = this.model.collectGraphData()
    if (!data?.series) return this
    return this.setSignalCursorValue(signalXValueAtFrac(data, xFrac))
  }

  /**
   * Set the signal cursor to a data-space x value (the marker). Keeps the marker
   * visible: if it lies outside the current zoom window, the window pans to it
   * (explicit zoom / pan buttons may hide the marker; a wheel-step follows it).
   */
  private setSignalCursorValue(xValue: number): this {
    this.model.signalCursorX = xValue
    if (this.model.panViewWindowTo(xValue)) this.emitGraphRange()
    const vol = this.model.getAssociatedVolume()
    if (vol?.id) {
      const tr = volumeTR(vol)
      const nFrames = vol.nFrame4D ?? 1
      const frame = Math.max(0, Math.min(nFrames - 1, Math.round(xValue / tr)))
      // setFrame4D pans + redraws + emits the readout at the new frame marker.
      // Only fall through to emit here when the frame is unchanged (setFrame4D
      // early-returns without emitting), so the event fires exactly once.
      if (frame !== (vol.frame4D ?? 0)) {
        // Fire-and-forget (this method is sync); route a GPU-upload rejection so
        // it isn't an unhandled promise rejection.
        this.setFrame4D(vol.id, frame).catch((e) =>
          log.error('setFrame4D failed', e),
        )
        return this
      }
    }
    const data = this.model.collectGraphData() // reflects any pan
    if (data?.series) this.emitSignalLocation(data, xValue)
    this.drawScene()
    return this
  }

  /**
   * After the marker moves on its own (e.g. the wheel stepped the 4D frame), pan
   * the zoom window so the marker stays visible. No-op at full extent or when it
   * is already in view.
   */
  ensureGraphCursorVisible(): void {
    const data = this.model.collectGraphData()
    const cx = data?.cursorX
    if (cx === null || cx === undefined) return
    if (this.model.panViewWindowTo(cx)) {
      this.drawScene()
      this.emitGraphRange()
    }
  }

  /**
   * Step the signal cursor along the x-axis by one wheel tick (fraction of the
   * visible window). Fallback scroll gesture for a signal graph with no spatial
   * volume to scrub (when a 4D volume is present, the wheel steps frames
   * instead). Starts from the window centre if no cursor has been set. When the
   * step crosses the visible window edge, the window pans to follow the marker.
   */
  stepSignalCursor(direction: number): this {
    const data = this.model.collectGraphData()
    if (!data?.series) return this
    const cur =
      this.model.signalCursorX !== null
        ? signalFracAtXValue(data, this.model.signalCursorX)
        : 0.5
    // Unclamped fraction: the value may extrapolate beyond the visible window;
    // it is then clamped to the full extent and the window pans to follow.
    let xValue = signalXValueAtFrac(data, cur + 0.02 * (direction > 0 ? 1 : -1))
    const full = data.fullXDomain
    if (full) xValue = Math.max(full[0], Math.min(full[1], xValue))
    return this.setSignalCursorValue(xValue)
  }

  /**
   * Zoom the signal graph's x-axis view window: `factor` > 1 zooms in, < 1 zooms
   * out, centred on the graph cursor when one is set (else the window centre).
   * Zooming out past the full extent restores the full view. No-op unless a
   * (dense) signal graph is shown.
   */
  graphZoom(factor = 2): this {
    this.model.graphZoom(factor)
    this.drawScene()
    this.emitGraphRange()
    return this
  }

  /**
   * Pan the signal graph's x-axis view window by `frac` of its width (negative
   * pans toward earlier x / left). No-op when the full extent is shown.
   */
  graphPan(frac: number): this {
    this.model.graphPan(frac)
    this.drawScene()
    this.emitGraphRange()
    return this
  }

  /**
   * Reset the signal graph's zoom/pan to the full x-extent (clears the view
   * window). The one-click way back from a deep zoom; also bound to a
   * double-click on the graph. No-op when the full extent is already shown.
   */
  graphResetView(): this {
    if (this.model.signalViewWindow !== null) {
      this.model.signalViewWindow = null
      this.drawScene()
      this.emitGraphRange()
    }
    return this
  }

  /**
   * Set the signal graph's visible x-range to an explicit data-unit range
   * (order-insensitive), clamped to the full extent; `null` restores the full
   * view. For a host driving the range reactively (e.g. ppm sliders that mirror
   * the in-graph zoom via the `graphRangeChange` event). Pairs with
   * `graphAutoResetView = false` so the window is host-owned.
   */
  setGraphRange(range: [number, number] | null): this {
    this.model.setGraphRange(range)
    this.drawScene()
    this.emitGraphRange()
    return this
  }

  /**
   * Whether an explicit-range display change (ppm window / ppm<->Hz / ppm ref)
   * resets the transient pan/zoom window so the new range is shown in full
   * (default true — see the `graphRangeChange` event for the reactive
   * alternative). Set false when a host owns the range via `setGraphRange`.
   */
  get graphAutoResetView(): boolean {
    return this.model.ui.graph.autoResetView !== false
  }
  set graphAutoResetView(v: boolean) {
    this.model.ui.graph.autoResetView = v
    this.emit('change', { property: 'graphAutoResetView', value: v })
  }

  /**
   * The signal graph's current visible x-range (the synchronous counterpart to
   * the `graphRangeChange` event): `{ min, max, full, axisLabel, isWindowed }`,
   * or null when no signal graph is shown. Use `full` to drive a "reset to full
   * extent" control (e.g. jump range sliders to the data limits).
   */
  getGraphRange(): GraphRangeChangeDetail | null {
    const data = this.model.collectGraphData()
    const full = data?.fullXDomain
    if (!data?.series || !full) return null
    return {
      min: data.xAxis?.min ?? full[0],
      max: data.xAxis?.max ?? full[1],
      full,
      axisLabel: data.xAxis?.label ?? '',
      isWindowed: this.model.signalViewWindow !== null,
    }
  }

  /**
   * Emit `graphRangeChange` with the signal graph's current visible x-range, so
   * a host UI (range sliders) can track the in-graph pan/zoom. No-op when no
   * signal graph is shown.
   */
  private emitGraphRange(): void {
    const r = this.getGraphRange()
    if (r) this.emit('graphRangeChange', r)
  }

  /**
   * Re-emit the signal readout at the current marker (the associated volume's
   * frame time, else the last clicked cursor). Called on crosshair/frame changes
   * so the status bar reflects the current voxel value without a graph click.
   */
  refreshSignalLocation(): void {
    // Only signals (or an association) produce a readout; skip the work — and a
    // wasteful collectGraphData rebuild — when no signal is loaded.
    if (this.model.signals.length === 0) return
    const data = this.model.collectGraphData()
    if (!data?.series) {
      // Signals are loaded but every trace is hidden (no graph): clear the stale
      // readout rather than leaving the last hidden-trace value in the footer.
      this.emit('signalLocationChange', {
        xValue: Number.NaN,
        xLabel: '',
        values: [],
        string: '',
      })
      return
    }
    const vol = this.model.getAssociatedVolume()
    let xValue: number
    if (vol) {
      xValue = (vol.frame4D ?? 0) * volumeTR(vol)
    } else if (this.model.signalCursorX !== null) {
      xValue = this.model.signalCursorX
    } else {
      return
    }
    this.emitSignalLocation(data, xValue)
  }

  /** Update a loaded signal's display state (drives the on-demand transform). */
  setSignal(
    index: number,
    opts: {
      display?: Partial<NVSignalDisplay>
      attachToId?: string
      annotations?: SignalAnnotation[]
    },
  ): this {
    const sig = this.model.signals[index]
    if (!sig) return this
    let domainMoved = false
    if (opts.display) {
      const prev = sig.display
      const next = { ...prev, ...opts.display }
      // The pan/zoom view window is a sub-range of the current x-domain. If this
      // display change MOVES the domain (an explicit ppm window, a ppm<->Hz
      // switch, or a ppm reference shift), a leftover window is stale and would
      // be clamped against the new domain — making explicit-range controls (e.g.
      // the svs.html ppm sliders) look dead. Reset it so the explicit range is
      // shown in full and zoom/pan restart from there. Compared by value so
      // re-applying the same display (e.g. nudging an unrelated slider) keeps the
      // current zoom.
      domainMoved =
        !sameRange(prev.ppmRange, next.ppmRange) ||
        prev.useHz !== next.useHz ||
        prev.ppmRef !== next.ppmRef
      if (domainMoved && this.model.ui.graph.autoResetView !== false) {
        this.model.signalViewWindow = null
      }
      sig.display = next
    }
    if (opts.attachToId !== undefined) sig.attachedToId = opts.attachToId
    // Copy so later caller mutation cannot silently change render state.
    if (opts.annotations !== undefined)
      sig.annotations = opts.annotations.map(NVSignal.cloneAnnotation)
    this.drawScene()
    // A display change may have shown/hidden a trace; refresh the readout so the
    // footer doesn't keep reporting a now-hidden series.
    if (opts.display) this.refreshSignalLocation()
    // A domain-moving change (explicit range / ppm<->Hz / ref) shifts the visible
    // range — notify reactive hosts (e.g. range sliders).
    if (domainMoved) this.emitGraphRange()
    return this
  }

  async addImage(
    pathOrFile: string | File,
    options: Record<string, unknown> = {},
  ): Promise<void> {
    await this._dispatchImage(pathOrFile, options, false)
  }

  async loadImage(
    pathOrFile: string | File,
    options: Record<string, unknown> = {},
  ): Promise<void> {
    // The kind is known only after dispatch, which claims it.
    this._sceneSeq++
    await this._dispatchImage(pathOrFile, options, true)
  }

  /**
   * Load local files as a drag and drop does: an `.nvd` opens as a document,
   * a FreeSurfer pointset `.json` loads as a connectome, and any other `.json`
   * is not loaded itself but applied as the sidecar of the data file sharing
   * its basename. Without `add`, the first volume replaces the scene's volumes
   * and the first mesh its meshes; the other files join them, in order. A file
   * that fails is logged and the rest still load.
   * @example
   * await nv1.loadFiles(Array.from(event.dataTransfer.files), { add: true })
   */
  async loadFiles(
    files: readonly File[],
    { add = false }: { add?: boolean } = {},
  ): Promise<void> {
    const batch = new Set<'volumes' | 'meshes'>()
    // Keyed by lowercased name so pairing is case-insensitive; the browser
    // cannot fetch a sibling .json it was not given.
    const sidecars = new Map<string, ReturnType<typeof parseSidecar>>()
    const pointsets = new Set<File>()
    // A load or document started elsewhere meanwhile ends the batch.
    let scene = this._sceneSeq
    for (const f of files) {
      if (f.name.toLowerCase().endsWith('.json')) {
        try {
          const json = JSON.parse(await f.text())
          if (isFsPointset(json)) pointsets.add(f)
          else sidecars.set(f.name.toLowerCase(), parseSidecar(json))
        } catch (err) {
          log.error('Failed to parse sidecar:', f.name, err)
        }
      }
    }
    for (const file of files) {
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.json') && !pointsets.has(file)) continue
      if (scene !== this._sceneSeq) return
      try {
        const sidecar = sidecars.get(siblingJsonUrl(lower))
        if (!add) this._sceneSeq++
        const load = lower.endsWith('.nvd')
          ? this.loadDocument(file)
          : this._dispatchImage(file, { sidecar }, !add, batch)
        scene = this._sceneSeq // its own supersede, taken synchronously
        await load
      } catch (err) {
        log.error('Failed to load file:', file.name, err)
      }
    }
  }

  /**
   * Route a file/URL to the signal, mesh, or volume loader.
   *
   * - Signal-only extensions (e.g. TSV) and `asSignal: true` go to signals.
   * - Mesh extensions go to meshes.
   * - NIfTI is ambiguous: unless `asSignal: false`, its header dims are sniffed
   *   (signal only when it has no spatial extent: dim1-3 == 1, dim4 > 1). MRS
   *   sidecar/header fields do NOT affect routing. See {@link niftiIsSignal}.
   * - Everything else is a volume.
   *
   * `replace` selects load-semantics (replace existing volumes/meshes) vs
   * add-semantics; signals always append. `batch` holds the kinds a multi-file
   * load has already replaced, which are added to instead.
   */
  private async _dispatchImage(
    pathOrFile: string | File,
    options: Record<string, unknown>,
    replace: boolean,
    batch?: Set<'volumes' | 'meshes'>,
  ): Promise<void> {
    const name = options.name as string | undefined
    const asSignal = options.asSignal as boolean | undefined
    const sidecar = (options.sidecar as SignalSidecar | undefined) ?? null
    const { asSignal: _as, sidecar: _sc, ...rest } = options

    const meshExts = NVMesh.meshExtensions()
    const signalExts = NVSignal.signalExtensions()
    const volumeExts = NVVolume.volumeExtensions()
    const signalOnly = signalExts.filter(
      (e) => !volumeExts.includes(e) && !meshExts.includes(e),
    )

    const { ext } = NVLoader.resolveFormat(pathOrFile, name, (e) =>
      [meshExts, signalExts, volumeExts].some((exts) => exts.includes(e)),
    )
    const knownSignal = asSignal === true || signalOnly.includes(ext)
    // A pending document applies whole or not at all: anything but a known
    // signal (a .nii is known only after its header read) cancels it now.
    if (replace && !knownSignal) this._documentLoad?.abort()
    if (knownSignal) {
      await this.loadSignals([{ url: pathOrFile, name, sidecar }])
      return
    }
    if (meshExts.includes(ext)) {
      const opts = { url: pathOrFile, ...rest } as MeshFromUrlOptions
      const isJoining = replace && batch?.has('meshes')
      const held = this._deferredMeshes
      if (held && isJoining) {
        held.joined = [...(held.joined ?? []), opts]
        return
      }
      await (replace && !isJoining
        ? this.loadMeshes([opts])
        : this.addMesh(opts))
      batch?.add('meshes')
      return
    }
    // `limitFrames4D` and `fetchImpl` are volume-only options, so setting one is
    // explicit volume intent — skip the sniff's extra header read.
    const wantsVolume =
      Number.isFinite(rest.limitFrames4D as number) || !!rest.fetchImpl
    // Taken before any await: replacing loads rank by call order, not by
    // which header read returns first.
    const ticket = ++this._volumeTickets
    const scene = this._loadSeq.scene
    if (
      (ext === 'NII' || ext === 'NII.GZ') &&
      asSignal !== false &&
      !wantsVolume
    ) {
      // Sniff the header: only NON-SPATIAL NIfTI (dim1-3==1, dim4>1) is a
      // signal. Spatial spectroscopy (MRSI/CSI) stays on the volume path even
      // when it carries MRS fields, since the 1-D signal model cannot represent
      // its spatial dimensions.
      if (await niftiIsSignal(pathOrFile)) {
        let meta = sidecar
        if (!meta && typeof pathOrFile === 'string') {
          meta = await fetchSidecar(pathOrFile)
        }
        if (scene !== this._loadSeq.scene) return // a document replaced it
        await this.loadSignals([{ url: pathOrFile, name, sidecar: meta }])
        return
      }
    }
    const volOpts = { url: pathOrFile, ...rest } as ImageFromUrlOptions
    const isJoining = replace && batch?.has('volumes')
    const held = this._deferredVolumes
    // A newer load's ticket is higher: this file is not part of it.
    if (held && isJoining && held.seq < ticket) {
      held.joined = [...(held.joined ?? []), volOpts]
      return
    }
    await (replace && !isJoining
      ? this._replaceVolumes([volOpts], ticket)
      : this._addVolume(volOpts, ticket))
    batch?.add('volumes')
  }

  async removeMesh(meshIndex: number): Promise<void> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    const mesh = meshes[meshIndex]
    this.model.removeMesh(meshIndex)
    // Emit after the removal, like every other mutation event: the detail
    // carries the removed mesh and its former index; the collection no longer
    // holds it.
    this.emit('meshRemoved', { mesh, index: meshIndex })
    await this._updateGLMeshes()
  }

  async removeAllVolumes(): Promise<void> {
    this._clearVolumes()
    await this._updateVolumeSet()
  }

  /** removeAllVolumes without the GPU update; synchronous. */
  private _clearVolumes(keep: NVImage[] = []): void {
    const vols = this.model.getVolumes().filter((v) => !keep.includes(v))
    this.model.volumes = [...vols]
    // Its body has no await: the clear completes before this returns.
    void this.model.removeAllVolumes()
    this.model.volumes = [...keep]
    this._abortOrphanedFrameRequests(vols)
    this._abandonForNewScene()
    // One event per volume, after the removal, in reverse index order (so
    // each detail's index was valid at the time that volume was removed).
    for (let i = vols.length - 1; i >= 0; i--) {
      this.emit('volumeRemoved', { volume: vols[i], index: i })
    }
    this._syncAutoMrsi([])
  }

  /**
   * Remove a single volume by index, emitting `volumeRemoved`.
   * @param volumeIndex - Index of the volume to remove
   * @example
   * await nv1.removeVolume(1) // remove the first overlay
   */
  async removeVolume(volumeIndex: number): Promise<void> {
    const volumes = this.model.getVolumes()
    if (!this._checkBounds(volumes, volumeIndex, 'Volume')) return
    const volume = volumes[volumeIndex]
    this.model.removeVolume(volumeIndex)
    this._abortOrphanedFrameRequests([volume])
    // Removing the background changes the geometry a half-drawn shape used.
    if (volumeIndex === 0) this._abandonForNewScene()
    // Emit after the removal, like every other mutation event: the detail
    // carries the removed volume and its former index; the collection no
    // longer holds it.
    this.emit('volumeRemoved', { volume, index: volumeIndex })
    this._syncAutoMrsi([])
    await this._updateVolumeSet()
  }

  async removeAllMeshes(): Promise<void> {
    this._clearMeshes()
    await this._updateGLMeshes()
  }

  /** removeAllMeshes without the GPU update. */
  private _clearMeshes(keep: NVMeshType[] = []): void {
    const meshes = this.model.getMeshes().filter((m) => !keep.includes(m))
    this.model.meshes = meshes
    this.model.removeAllMeshes()
    this.model.meshes = [...keep]
    for (let i = meshes.length - 1; i >= 0; i--) {
      this.emit('meshRemoved', { mesh: meshes[i], index: i })
    }
  }

  /**
   * Move a volume up one index position in the stack of loaded volumes (toward the top layer).
   * @param volumeIndex - Index of the volume to move
   * @example
   * await nv1.moveVolumeUp(0) // move the background image up one position
   */
  async moveVolumeUp(volumeIndex: number): Promise<void> {
    await this._moveVolume(volumeIndex, volumeIndex + 1)
  }

  /**
   * Move a volume down one index position in the stack of loaded volumes (toward the background).
   * @param volumeIndex - Index of the volume to move
   * @example
   * await nv1.moveVolumeDown(1) // move the second image down to the background position
   */
  async moveVolumeDown(volumeIndex: number): Promise<void> {
    await this._moveVolume(volumeIndex, volumeIndex - 1)
  }

  /**
   * Move a volume to the top position in the stack of loaded volumes (last index, top layer).
   * @param volumeIndex - Index of the volume to move
   * @example
   * await nv1.moveVolumeToTop(0) // move the background image to the top layer
   */
  async moveVolumeToTop(volumeIndex: number): Promise<void> {
    await this._moveVolume(volumeIndex, this.model.volumes.length - 1)
  }

  private async _moveVolume(from: number, to: number): Promise<void> {
    if (!this._checkBounds(this.model.volumes, from, 'Volume')) return
    const background = this.model.volumes[0]
    if (!this.model.moveVolume(from, to)) return
    // A new background changes the geometry a half-drawn shape used (#470).
    if (this.model.volumes[0] !== background) this._abandonForNewScene()
    this.emit('volumeOrderChanged', { volumes: this.model.volumes })
    await this._updateVolumeSet()
  }

  /**
   * Move a volume to the bottom position in the stack of loaded volumes (index 0, background).
   * @param volumeIndex - Index of the volume to move
   * @example
   * await nv1.moveVolumeToBottom(3) // move the 4th volume to the background position
   */
  async moveVolumeToBottom(volumeIndex: number): Promise<void> {
    await this._moveVolume(volumeIndex, 0)
  }

  getMeshShader(meshIndex: number): string | undefined {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    return meshes[meshIndex].shaderType
  }

  /**
   * Replace a loaded volume's voxel values and re-upload them to the GPU —
   * the fast path for animating or live-editing volume data. Only the edited
   * volume is reprocessed (plus any volume it modulates); meshes, colorbars
   * and unrelated volume layers are left alone.
   *
   * The new voxels are written into the volume's existing textures when it is
   * the background or the only overlay, scalar or RGB/RGBA alike (RGB/RGBA
   * voxels are reordered and padded to RGBA on the CPU first). The same holds
   * for a volume this one modulates: only its weight texture is rewritten,
   * as long as the modulator keeps its grid. These cases still allocate: with two or more overlays, every overlay is re-oriented
   * and blended into a new overlay texture; in multi-instance mode
   * (`instances`) the edited volume's texture is rebuilt; WebGPU background
   * masking writes the masked overlay to a new texture; and the gradient
   * texture is rebuilt when lighting needs one.
   *
   * Pass `data` with either every value of `img` (all frames) or one frame
   * (written into the current `frame4D`): `nVox3D` values for scalar volumes,
   * `nVox3D * 3` / `nVox3D * 4` bytes for RGB / RGBA. Values are RAW, in the
   * volume's native datatype and voxel order, before `scl_slope`/`scl_inter`
   * scaling (the same units as `img`, not as calMin/calMax). They are copied
   * into the existing `img`. Omit `data` after editing `volume.img` in place.
   * (The ordinary update path also picks up an in-place edit when the volume's
   * `isDirty` is set first: `vol.isDirty = true; await setVolume(...)` or
   * `updateGLVolume()`. That re-uploads the same data, but as part of a full
   * rebuild; volumes that are not dirty keep their textures either way.)
   *
   * The display window (calMin/calMax), robust range and other values derived
   * at load are NOT recomputed; call {@link recalculateCalMinMax} if the data's
   * range changed. Volumes streamed in chunks (`chunkPlan`, including volumes
   * the renderer chunked because they exceed the GPU texture limit) are
   * rejected with a warning.
   *
   * This is meant to be called every frame, and it changes no display option
   * the caller set. It emits `volumeUpdated` (colormap) only when the new
   * voxels change an automatic `freesurfer` table choice; checking that choice
   * scans the voxels on every call, for such a volume only.
   *
   * Calls that arrive while another GPU update is running are coalesced into a
   * single follow-up that uploads the latest data. Such a call's promise
   * resolves when it has been queued, before that follow-up runs, so awaiting
   * it does not guarantee the new voxels are on screen yet.
   *
   * @example
   * const vol = nv1.volumes[0]
   * const next = new Float32Array(vol.nVox3D)
   * // ...fill next...
   * await nv1.updateVolumeData(0, next)
   */
  async updateVolumeData(
    volumeIndex: number,
    data?: ArrayLike<number>,
  ): Promise<void> {
    const volumes = this.model.getVolumes()
    if (!this._checkBounds(volumes, volumeIndex, 'Volume')) return
    const vol = volumes[volumeIndex]
    // Checked first: a streamed chunked volume has no img either, and this
    // is the reason that applies to it.
    if (vol.chunkPlan) {
      log.warn('updateVolumeData: chunk-streamed volumes are not supported')
      return
    }
    const img = vol.img
    if (!img) {
      log.warn(`updateVolumeData: volume ${volumeIndex} has no image data`)
      return
    }
    if (data) {
      // One frame's length in img elements: nVox3D for scalar data, but 3x/4x
      // that for RGB/RGBA, whose img holds one byte per channel.
      const frameLength = img.length / Math.max(1, vol.nFrame4D ?? 1)
      if (data.length === img.length) {
        img.set(data)
      } else if (data.length === frameLength) {
        img.set(data, (vol.frame4D ?? 0) * frameLength)
      } else {
        log.warn(
          `updateVolumeData: expected ${img.length} (all frames) or ${frameLength} (one frame) values, got ${data.length}`,
        )
        return
      }
    }
    vol._edited = true
    markVolumeDataChanged(vol)
    this._refitLabelTable(vol)
    await this._updateGL('none', [vol])
  }

  /**
   * Update display properties of a loaded volume.
   * Accepts any subset of volume display options (colormap, opacity, calMin, etc.)
   * and triggers a single GPU update. Note the display-window fields are the
   * camelCase calMin/calMax (matching VolumeUpdate / ImageFromUrlOptions); the
   * snake_case cal_min/cal_max are NIfTI header fields and are ignored here.
   * A `colormap` naming the table a volume's file carries (its current name)
   * keeps that table.
   *
   * @example
   * await nv1.setVolume(0, { colormap: 'hot', opacity: 0.8 })
   * await nv1.setVolume(1, { calMin: 10, calMax: 200, calMinNeg: -200, calMaxNeg: -10 })
   */
  async setVolume(volumeIndex: number, options: VolumeUpdate): Promise<void> {
    const volumes = this.model.getVolumes()
    if (!this._checkBounds(volumes, volumeIndex, 'Volume')) return
    // A frame-source volume holds one frame: its frame goes through the source.
    // The other options apply now, so a failed or slow fetch cannot drop them
    // or land them on a volume that moved into this index meanwhile.
    const source = volumes[volumeIndex].frameSource
    if (source && options.frame4D !== undefined) {
      const { frame4D, ...rest } = options
      await Promise.all([
        this._setSourceFrame(source, frame4D),
        Object.keys(rest).length > 0 && this.setVolume(volumeIndex, rest),
      ])
      return
    }
    // Only a colormap change applies its window: callers that re-send the
    // current colormap with every update keep the user's window (#395).
    if (options.colormap !== volumes[volumeIndex].colormap)
      options = NVCmaps.withColormapWindow(options)
    // Clamp frame4D to valid range
    if (options.frame4D !== undefined) {
      const maxFrame = (volumes[volumeIndex].nFrame4D ?? 1) - 1
      options.frame4D = Math.max(0, Math.min(options.frame4D, maxFrame))
    }
    Object.assign(volumes[volumeIndex], options)
    const drawing = this._drawingOn(volumeIndex)
    if (drawing && 'isOrientationUnknown' in options)
      drawing.isOrientationUnknown = options.isOrientationUnknown
    NVCmaps.resolveDefaultWindow(volumes[volumeIndex])
    if (options.colormap !== undefined) {
      NVModel.applyColormap(volumes[volumeIndex], options.colormap)
      // A streamed volume has no img to scan; its bricks may already be
      // decoded, so its generated palette takes the range they held.
      for (const chunked of this._chunkedVolumes) chunked.growLabelsToObserved()
    }
    // Report the window as resolved (a NaN/null request as the default it
    // took, a colormap's fill included), not as requested.
    const changes = { ...options }
    if (changes.calMin !== undefined)
      changes.calMin = volumes[volumeIndex].calMin
    if (changes.calMax !== undefined)
      changes.calMax = volumes[volumeIndex].calMax
    this.emit('volumeUpdated', {
      volumeIndex,
      volume: volumes[volumeIndex],
      changes,
    })
    await this._updateGLChanged()
  }

  /**
   * Region-of-interest statistics for a loaded volume.
   *
   * Values are calibrated (`scl_slope`/`scl_inter` applied) and non-finite
   * voxels are excluded. Statistics use the target volume's own samples on its
   * own grid, never the resliced display copy. A mask (or the drawing) on
   * another grid is looked up at each target voxel centre through both
   * affines (nearest neighbour, so labels stay exact); target voxels outside
   * it are excluded.
   *
   * @param options.volumeIndex - which volume to measure (default 0, the background)
   * @param options.masks - the volumes that define the region. A volume index
   *   counts that volume's non-zero voxels; `{ index, values }` counts only the
   *   voxels whose calibrated value is one of `values` (label 0 included), to
   *   pick regions of an atlas or segmentation. With several masks, a voxel
   *   counts only where ALL of them keep it
   * @param options.isDrawingMask - also require a non-zero voxel in the drawing bitmap
   * @param options.drawPenValues - when masking by the drawing, restrict to these
   *   pen values (default: any non-zero voxel)
   * @returns the statistics, with `minMM` and `maxMM` the world positions of the
   *   extremes, or `null` when the volume has no data, a mask
   *   index is out of bounds, a label list is empty, or a mask on another grid
   *   has no affine
   *
   * @example
   * const roi = nv1.getDescriptives({ volumeIndex: 0, isDrawingMask: true })
   * console.log(roi.mean, roi.stdev, roi.volumeML)
   * // Centre on the strongest voxel
   * nv1.setCrosshairPos(nv1.getDescriptives({ volumeIndex: 1 }).maxMM)
   * // Statistics of atlas region 17 (the atlas loaded as volume 1)
   * const region = nv1.getDescriptives({ masks: [{ index: 1, values: [17] }] })
   */
  getDescriptives(
    options: {
      volumeIndex?: number
      masks?: Array<number | { index: number; values: number[] }>
      isDrawingMask?: boolean
      drawPenValues?: number[]
    } = {},
  ): DescriptiveStats | null {
    const drawingVol = this.model.drawingVolume
    return regionDescriptives(
      this.model.getVolumes(),
      () =>
        drawingVol
          ? { bitmap: getDrawingBitmap(drawingVol), grid: drawingVol }
          : null,
      options,
    )
  }

  getVolumeAffine(volumeIndex: number): AffineMatrix {
    return NVTransforms.copyAffine(
      this._getVolumeOrThrow(volumeIndex).hdr.affine,
    )
  }

  /** The drawing, when it is on this volume's grid and so moves with it. */
  private _drawingOn(volumeIndex: number): NVImage | null {
    const { drawingVolume, volumes } = this.model
    return volumeIndex === 0 &&
      drawingVolume &&
      validateDrawingDimensions(drawingVolume.hdr.dims, volumes[0].hdr.dims) &&
      String(drawingVolume.hdr.affine) === String(volumes[0].hdr.affine)
      ? drawingVolume
      : null
  }

  private async _applyVolumeAffine(
    volumeIndex: number,
    nextAffine: (volume: NVImage) => number[][],
    restoreForms = false,
  ): Promise<void> {
    const volume = this._getVolumeOrThrow(volumeIndex)
    const drawing = this._drawingOn(volumeIndex)
    const was = drawing ? { ...drawing } : null
    const affine = nextAffine(volume)
    for (const vol of drawing ? [volume, drawing] : [volume]) {
      this._setVolumeAffine(vol, affine)
      // Back where it loaded, so the loaded codes and qform apply again;
      // _setVolumeAffine already restored pixDims[1..3]
      if (restoreForms && volume.originalForms) {
        const { qfac, pixDims: _, ...forms } = volume.originalForms
        Object.assign(vol.hdr, forms)
        vol.hdr.pixDims[0] = qfac
      }
    }
    // The bitmap is in displayed order, which a rotation can change.
    if (drawing && was && String(drawing.permRAS) !== String(was.permRAS)) {
      const native = reorientDrawingToNative(was, getDrawingBitmap(was))
      // In place: an extension can hold the buffer.
      getDrawingBitmap(drawing).set(reorientDrawingToRAS(drawing, native))
      this._clearDrawUndo()
      this._drawUndoBase = null
      this.refreshDrawing()
      this._emitDrawingChanged('update')
    }
    this._emitVolumeAffineUpdate(volumeIndex, volume)
    await this.updateVolumeAffineOnly()
  }

  async setVolumeAffine(
    volumeIndex: number,
    affine: number[][],
  ): Promise<void> {
    await this._applyVolumeAffine(volumeIndex, () => affine)
  }

  async applyVolumeTransform(
    volumeIndex: number,
    transform: AffineTransform,
  ): Promise<void> {
    const transformMatrix = NVTransforms.createAffineTransformMatrix(transform)
    await this._applyVolumeAffine(volumeIndex, (volume) =>
      NVTransforms.multiplyAffine(volume.hdr.affine, transformMatrix),
    )
  }

  async resetVolumeAffine(volumeIndex: number): Promise<void> {
    await this._applyVolumeAffine(
      volumeIndex,
      (volume) => {
        if (!volume.originalAffine)
          throw new Error('Original affine not stored')
        return volume.originalAffine
      },
      true,
    )
  }

  /**
   * Tile a loaded volume into a `gridDims` grid of bricks and render it through
   * the chunked path, whatever its size. This is what makes
   * {@link setVolumeChunkExplode} possible on an ordinary volume. The halo is
   * the voxel overlap between bricks; the default of 3 satisfies cubic
   * interpolation. `deviceLimit` caps each brick's edge in texels and defaults
   * to 4096, which every WebGL2/WebGPU device this renders on accepts. Pass
   * `null` to return the volume to a single texture; this also clears any
   * explode. Reloads the volume's GPU textures, so it resolves once the bricks
   * are resident.
   */
  async setVolumeChunkGrid(
    volumeIndex: number,
    gridDims: Vec3i | null,
    options: { halo?: Vec3i; deviceLimit?: number } = {},
  ): Promise<void> {
    const volume = this._getVolumeOrThrow(volumeIndex)
    if (gridDims === null) {
      volume.chunkPlan = undefined
      volume.chunkExplode = undefined
    } else {
      if (!volume.dimsRAS) NVTransforms.calculateRAS(volume)
      const d = volume.dimsRAS
      if (!d) throw new Error(`Volume ${volume.name} has no RAS dimensions`)
      volume.chunkPlan = chunkVolumeGrid(
        [d[1], d[2], d[3]],
        gridDims,
        options.deviceLimit ?? 4096,
        options.halo ?? [3, 3, 3],
      )
    }
    volume.chunkBrickOpacity = undefined
    await this._updateGLChanged()
    await this.whenChunkStreamSettles()
  }

  /**
   * Resolves once the bricks the view asked for are resident and drawn: the
   * renderer admits one brick when the plan is set and streams the rest over
   * the following frames, and a change that rebuilds the bricks' textures
   * (turning on `volumeIllumination`, say) streams them again, so a
   * screenshot taken straight after {@link setVolumeChunkGrid} or such a
   * change would show a partly-tiled volume. Kicks a draw and resolves on the
   * first frame drawn after it that the view calls settled: nothing queued or
   * mid-upload for the working set that frame asked for, no brick still
   * cross-fading in over the coarse floor, no drag in progress. A 2D plane
   * through resident bricks only settles on that first frame, or once its
   * fade ends. Resolves at once when no volume is chunked or the tab is
   * hidden (it draws no frames, so there is no visible frame to settle), and
   * gives up quietly after `timeoutMs`.
   */
  whenChunkStreamSettles(timeoutMs = 30_000): Promise<void> {
    const stats = this.chunkStreamStats()
    if (!stats || stats.total === 0 || globalThis.document?.hidden)
      return Promise.resolve()
    // Even a fully resident stream waits for a drawn frame: the last verdict
    // on record may predate the change that brought us here, and the brick
    // admitted last may still be fading in.
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      const done = (): void => {
        this._chunkFrameWaiters.delete(onFrame)
        if (timer !== null) clearTimeout(timer)
        timer = null
        resolve()
      }
      const onFrame = (settled: boolean): void => {
        if (settled) done()
      }
      this._chunkFrameWaiters.add(onFrame)
      timer = setTimeout(done, timeoutMs)
      this.drawScene()
    })
  }

  /**
   * Index into `chunkPlan.chunks` of the background volume's brick holding the
   * world-mm point, or -1 when the volume is not chunked or the point lies
   * outside it. The index is stable across explode changes, so it can key a
   * per-brick setting such as {@link setVolumeBrickOpacity}.
   */
  chunkBrickIndexAt(mm: ArrayLike<number>): number {
    const volume = this.volumes[0]
    const mm2tex = this.model.mm2tex
    if (!volume?.chunkPlan || !mm2tex) return -1
    const tex = vec4.transformMat4(
      vec4.create(),
      vec4.fromValues(mm[0], mm[1], mm[2], 1),
      mm2tex,
    )
    return chunkIndexAtFrac(volume.chunkPlan, [tex[0], tex[1], tex[2]])
  }

  /**
   * The eight world-mm corners of the background volume's brick holding the
   * point, where the render draws them (so moved by the explode when one is
   * on), or null when the volume is not chunked or the point is outside it.
   * Corner `c` takes the brick's high edge on x when bit 0 of `c` is set, on
   * y for bit 1 and on z for bit 2, so an edge joins corners whose indices
   * differ in one bit. Project them with {@link mmToRenderCanvas} to outline
   * the brick on the render.
   */
  chunkBrickCornersAt(
    mm: ArrayLike<number>,
  ): Array<[number, number, number]> | null {
    const volume = this.volumes[0]
    const index = this.chunkBrickIndexAt(mm)
    if (index < 0 || !volume?.chunkPlan || !volume.matRAS) return null
    return explodedChunkCornersMM(
      volume.chunkPlan,
      volume.matRAS,
      renderedExplode(volume),
      index,
    )
  }

  /**
   * Give each brick of a chunked volume its own opacity, indexed like
   * `chunkPlan.chunks` (see {@link chunkBrickIndexAt}); entries missing from
   * a short array count as 1. Each scales what that brick draws, colour and
   * coverage together, so the bricks behind a dimmed one show through it and
   * passing 1 for one brick and a small value for the rest keeps that brick
   * in focus. Pass `null` to restore every brick. The volume
   * must be chunked (see {@link setVolumeChunkGrid}); the renderer reads the
   * setting each frame, so this only redraws.
   */
  setVolumeBrickOpacity(
    volumeIndex: number,
    opacity: ArrayLike<number> | null,
  ): void {
    const volume = this._getVolumeOrThrow(volumeIndex)
    if (opacity && !volume.chunkPlan) {
      throw new Error(
        `Volume ${volume.name} is not chunked; call setVolumeChunkGrid first`,
      )
    }
    volume.chunkBrickOpacity = opacity ?? undefined
    this.drawScene()
  }

  /**
   * Spread a chunked volume's bricks apart in the 3D render (an "exploded"
   * view). `scale` is the per-axis factor applied to each brick's offset from
   * the volume centre; 1 is unexploded and the default when `enabled` is set
   * without a scale is 1.5. Pass `null` to remove the explode. The volume must
   * be chunked first (see {@link setVolumeChunkGrid}); the renderer reads the
   * setting each frame, so this only redraws.
   */
  setVolumeChunkExplode(
    volumeIndex: number,
    explode: VolumeChunkExplode | null,
  ): void {
    const volume = this._getVolumeOrThrow(volumeIndex)
    if (explode && !volume.chunkPlan) {
      throw new Error(
        `Volume ${volume.name} is not chunked; call setVolumeChunkGrid first`,
      )
    }
    volume.chunkExplode = explode ?? undefined
    this.drawScene()
  }

  /**
   * Where a world-mm point of the background volume is drawn once the
   * volume's explode (see {@link setVolumeChunkExplode}) has moved its brick.
   * Returns the input unchanged when the volume is not exploded. Overlays that
   * mark anatomy on an exploded render project this, not the raw point.
   */
  explodedMM(mm: [number, number, number]): [number, number, number] {
    const volume = this.model.volumes[0]
    if (!volume?.chunkPlan || !renderedExplode(volume)) return mm
    const off = crosshairExplodeOffset(volume, mm, this.model.mm2tex)
    return [mm[0] + off[0], mm[1] + off[1], mm[2] + off[2]]
  }

  /**
   * Project a world-mm point onto the 3D render tile in canvas backing-store
   * pixels (origin top-left, y down), through the MVP the renderer cached on
   * its last draw. Returns null before the render tile has been drawn or when
   * the point is behind the camera. Unlike {@link mmToCanvas}, which serves
   * the 2D slice tiles, this is the projection an overlay needs to annotate the
   * 3D render.
   */
  mmToRenderCanvas(mm: [number, number, number]): [number, number] | null {
    return projectMMToRenderTile(this.view?.screenSlices ?? [], mm)
  }

  private _getVolumeOrThrow(volumeIndex: number): NVImage {
    const volumes = this.model.getVolumes()
    if (!this._checkBounds(volumes, volumeIndex, 'Volume')) {
      throw new Error(`Volume index ${volumeIndex} out of range`)
    }
    return volumes[volumeIndex]
  }

  /**
   * Fit a volume's label table to its replaced voxels. A new automatic choice is
   * reported like a colormap change, once the table is complete.
   */
  private _refitLabelTable(vol: NVImage): void {
    const isRepicked = NVModel.repickLabelColormap(vol)
    NVModel.growLabelRange(vol)
    if (!isRepicked) return
    this.emit('volumeUpdated', {
      volumeIndex: this.model.getVolumes().indexOf(vol),
      volume: vol,
      changes: { colormap: vol.colormap },
    })
  }

  private _emitVolumeAffineUpdate(volumeIndex: number, volume: NVImage): void {
    this.emit('volumeUpdated', {
      volumeIndex,
      volume,
      changes: { affine: NVTransforms.copyAffine(volume.hdr.affine) },
    })
  }

  /**
   * Voxel sizes follow the affine relative to the loaded pose, statelessly: a
   * column whose norm matches its loaded norm keeps the loaded pixdim exactly
   * (rigid moves and reset are bit-identical, even when a file's pixdim
   * disagrees with its sform); otherwise the loaded pixdim scales by the norm
   * ratio, so many small steps cannot drift. Ratios make units irrelevant.
   */
  private _setVolumeAffine(volume: NVImage, affine: number[][]): void {
    if (volume === this.model.getVolumes()[0]) this._baseAffineMoved = true
    volume._edited = true // a copy must embed the moved volume
    volume.hdr = cloneNiftiHeader(volume.hdr) // another viewer may share it
    const next = NVTransforms.copyAffine(affine) // validates before pixDims change
    const moved = volume.hdr.affine.some((row, i) =>
      row.some((value, j) => value !== next[i][j]),
    )
    const { originalAffine } = volume
    const originalPixDims = volume.originalForms?.pixDims
    if (originalAffine && originalPixDims) {
      const origNorms = affineColumnSpacing(originalAffine)
      const newNorms = affineColumnSpacing(next)
      for (let j = 0; j < 3; j++) {
        // a degenerate column (loaded or new) has no voxel size to give
        if (!(origNorms[j] > 0 && newNorms[j] > 0)) continue
        const ratio = newNorms[j] / origNorms[j]
        // 1e-4: float32 round-off of a stored affine is not a rescale
        volume.hdr.pixDims[j + 1] =
          Math.abs(ratio - 1) <= 1e-4
            ? originalPixDims[j]
            : originalPixDims[j] * ratio
      }
    }
    volume.hdr.affine = next
    if (moved) {
      // The qform still holds the loaded position. Rebuild it from the new
      // affine and voxel sizes with the sform's code, as MRIcroGL and dcm2niix
      // write it, so qform-first readers (ITK with sform_code > 1) see the move
      // too. Shear gets the nearest rotation, so ITK still opens the file. A
      // file whose pixdim never matched its sform gets qform_code 0. A
      // qform-only volume keeps its space code (e.g. MNI) in the sform.
      if (volume.hdr.sform_code < 1)
        volume.hdr.sform_code = volume.hdr.qform_code || 1
      const qform = NVTransforms.affineToQform(next, volume.hdr.pixDims)
      if (qform) {
        const { qfac, ...fields } = qform
        Object.assign(volume.hdr, fields)
        volume.hdr.pixDims[0] = qfac
        volume.hdr.qform_code = volume.hdr.sform_code
      } else volume.hdr.qform_code = 0
    }
    initVolumeGeometry(volume)
    const { extentsMin, extentsMax } = calculateWorldExtents(
      volume.hdr.dims.slice(1, 4),
      new Float32Array(volume.hdr.affine.flat()),
    )
    volume.extentsMin = extentsMin
    volume.extentsMax = extentsMax
    this.model._setupPivot3D()
  }

  /**
   * Replace a triangulated mesh's vertex positions and re-upload them into its
   * existing GPU buffer (normals are regenerated) — the fast path for animating
   * or deforming a mesh. Pass `positions` as x,y,z triples in mm with the same
   * vertex count the mesh already has; it is copied into `mesh.positions`.
   * Omit `positions` after editing `mesh.positions` in place yourself.
   *
   * Vertex normals are cached per mesh and recomputed only when `positions`
   * or `indices` is replaced with a new array or this method is called. If
   * you edit `mesh.positions` in place, call this method (or assign a new
   * array); otherwise later redraws keep the old normals.
   *
   * By default the extents of the mesh and scene are NOT recomputed, so the
   * camera framing stays put while vertices move. For a lasting move (two
   * hemispheres placed side by side, say) set `isExtentsUpdated`: the scene is
   * framed anew, and the crosshair keeps its fraction of the scene, not its mm.
   * Only `kind: 'mesh'` is supported (tract and connectome
   * geometry is regenerated from their source data). No `meshUpdated` event is
   * emitted: this is meant to be called every frame, and it changes no display
   * option. If the mesh has no GPU buffer yet (e.g. while the view is being
   * rebuilt), a GPU update that uploads this mesh is scheduled instead.
   *
   * @example
   * const pts = nv1.meshes[0].positions
   * function frame(t) {
   *   for (let i = 2; i < pts.length; i += 3) pts[i] += Math.sin(t / 300) * 0.05
   *   nv1.updateMeshPositions(0)
   *   requestAnimationFrame(frame)
   * }
   * requestAnimationFrame(frame)
   */
  updateMeshPositions(
    meshIndex: number,
    positions?: ArrayLike<number>,
    options: { isExtentsUpdated?: boolean } = {},
  ): void {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    const m = meshes[meshIndex]
    if (m.kind !== 'mesh') {
      log.warn(
        `updateMeshPositions: only triangulated meshes are supported (got '${m.kind}')`,
      )
      return
    }
    if (positions) {
      if (positions.length !== m.positions.length) {
        log.warn(
          `updateMeshPositions: expected ${m.positions.length} values, got ${positions.length}`,
        )
        return
      }
      m.positions.set(positions)
    }
    m._edited = true
    m._positionsVersion = (m._positionsVersion ?? 0) + 1
    if (options.isExtentsUpdated) {
      Object.assign(m, NVMesh.meshExtents(m.positions))
      this.model._setupPivot3D()
    }
    if (this.view?.updateMeshVertices(m)) {
      this.drawScene()
      return
    }
    // No GPU buffer for this mesh yet (or a mid-rebuild view): a rebuild
    // uploads the new positions (the _positionsVersion bump marks it stale).
    this._updateGLMeshes().catch((e) =>
      log.error('updateMeshPositions failed', e),
    )
  }

  private _validateMeshShader(name: string, label: string): string | null {
    const normalized = name.toLowerCase()
    const validShaders = this.view?.getAvailableShaders() ?? []
    if (!validShaders.includes(normalized)) {
      log.warn(
        `Invalid ${label} type: ${normalized}. Expected one of: ${validShaders.join(', ')}`,
      )
      return null
    }
    return normalized
  }

  private async _commitMeshLayerChange(
    meshIndex: number,
    m: NVMeshType,
  ): Promise<void> {
    NVMeshLayers.compositeLayers(m.perVertexColors, m.color, m.layers, m.colors)
    markMeshDataChanged(m)
    // Layer state is structural (not a MeshUpdate option diff); the mesh
    // reference lets listeners re-read mesh.layers.
    this.emit('meshUpdated', { meshIndex, mesh: m, changes: {} })
    await this._updateGLMeshes(m)
  }

  private async _commitMeshGeometry(m: NVMeshType): Promise<void> {
    // new geometry changes the mesh bounds, so refit the scene to them
    this.model._setupPivot3D()
    markMeshDataChanged(m)
    await this._updateGLMeshes(m)
  }

  /**
   * Update display properties of a loaded mesh.
   * Accepts any subset of mesh display options (opacity, shaderType, color, etc.)
   * and triggers a single GPU update. Only this mesh is re-uploaded, and only
   * when an option changes its vertex data (e.g. `color`); `opacity`,
   * `visible`, `name` and the material (`ambient`, `specular`, `shininess`)
   * just redraw. Meshes must not share their data
   * arrays (see {@link updateGLVolume}). Rejects when the edit makes the mesh
   * too large for the GPU; it stays loaded but is not drawn.
   *
   * @example
   * await nv1.setMesh(0, { shaderType: 'toon', opacity: 0.5 })
   * await nv1.setMesh(1, { color: [1, 0, 0, 1], colorbarVisible: false })
   */
  async setMesh(meshIndex: number, options: MeshUpdate): Promise<void> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    if (options.rgba255) {
      options.color = [
        options.rgba255[0] / 255,
        options.rgba255[1] / 255,
        options.rgba255[2] / 255,
        options.rgba255[3] / 255,
      ]
      delete options.rgba255
    }
    if (options.shaderType) {
      const valid = this._validateMeshShader(options.shaderType, 'shader')
      if (!valid) return
      options.shaderType = valid
    }
    const badMaterial = invalidMaterialKeys(options)
    if (badMaterial.length > 0) {
      log.warn(
        `Invalid mesh material: ${badMaterial.join(', ')}. ambient and specular must be 0 or more, shininess above 0.`,
      )
      return
    }
    // sliceShaderType '' means "inherit shaderType" (yoked); only a non-empty
    // value is validated against the available shaders.
    if (options.sliceShaderType) {
      const valid = this._validateMeshShader(
        options.sliceShaderType,
        'slice shader',
      )
      if (!valid) return
      options.sliceShaderType = valid
    }
    // If color changed on a mesh without per-vertex file colors, recomposite
    if (options.color && !meshes[meshIndex].perVertexColors) {
      const m = meshes[meshIndex]
      if (m.layers.length > 0) {
        NVMeshLayers.compositeLayers(null, options.color, m.layers, m.colors)
      } else {
        m.colors.fill(packColor(options.color))
      }
    }
    Object.assign(meshes[meshIndex], options)
    const keys = Object.keys(options)
    // Anything beyond draw-time options may change vertex data (color is
    // baked into the per-vertex colors), so re-upload this mesh.
    if (keys.some((k) => !MESH_DRAW_TIME_OPTIONS.has(k))) {
      markMeshDataChanged(meshes[meshIndex])
    }
    this.emit('meshUpdated', {
      meshIndex,
      mesh: meshes[meshIndex],
      changes: options,
    })
    if (keys.every((k) => MESH_REDRAW_OPTIONS.has(k))) {
      this.drawScene()
      return
    }
    await this._updateGLMeshes(meshes[meshIndex])
  }

  /**
   * Add a scalar overlay from a file or a prepared mesh layer.
   *
   * A voxel volume whose voxels are not one per vertex is sampled at each
   * vertex (the neighbouring voxel farthest from zero); it must share the
   * mesh's space.
   *
   * @returns the layer added, or null if there is no such mesh or it was removed
   * while the layer loaded.
   *
   * @example
   * await nv1.addMeshLayer(0, { url: 'brain.curv', colormap: 'gray', calMin: 0.3, calMax: 0.5 })
   */
  async addMeshLayer(
    meshIndex: number,
    layerOpts: MeshLayerFromUrlOptions | NVMeshLayer,
  ): Promise<NVMeshLayer | null> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return null
    const m = meshes[meshIndex]
    let newLayer: NVMeshLayer
    if ('values' in layerOpts) {
      if (
        layerOpts.values.length !==
        layerOpts.nFrame4D * (m.positions.length / 3)
      )
        throw new Error('Layer does not match the mesh vertex count')
      newLayer = { ...layerOpts }
    } else {
      ;[newLayer] = await NVMeshLayers.loadLayersFromOptions(
        [layerOpts],
        m.positions,
        m.anatomicalStructurePrimary,
      )
    }
    // The mesh may have moved, or gone, during the load.
    const index = this.model.getMeshes().indexOf(m)
    if (index < 0) return null
    m.layers.push(newLayer)
    await this._commitMeshLayerChange(index, m)
    return newLayer
  }

  /**
   * Remove a scalar overlay layer from a mesh.
   */
  async removeMeshLayer(meshIndex: number, layerIndex: number): Promise<this> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return this
    const m = meshes[meshIndex]
    if (!this._checkBounds(m.layers, layerIndex, 'Layer')) return this
    m.layers.splice(layerIndex, 1)
    await this._commitMeshLayerChange(meshIndex, m)
    return this
  }

  /**
   * Update properties of a mesh layer (colormap, calMin, calMax, opacity, etc.).
   * Triggers recompositing and GPU update.
   *
   * @example
   * await nv1.setMeshLayerProperty(0, 0, { colormap: 'hot', opacity: 0.8 })
   */
  async setMeshLayerProperty(
    meshIndex: number,
    layerIndex: number,
    options: Partial<NVMeshLayer>,
  ): Promise<void> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    const m = meshes[meshIndex]
    if (!this._checkBounds(m.layers, layerIndex, 'Layer')) return
    const previousColormap = m.layers[layerIndex].colormap
    Object.assign(m.layers[layerIndex], options)
    // A changed colormap re-derives the label LUT unless one is given with it.
    // Resending the current colormap (a threshold slider does) keeps the LUT,
    // which may be the label table the layer's file carried.
    if (
      options.colormap !== undefined &&
      options.colormap !== previousColormap &&
      options.colormapLabel === undefined
    )
      NVMeshLayers.applyLayerColormap(m.layers[layerIndex])
    await this._commitMeshLayerChange(meshIndex, m)
  }

  /**
   * Set the current 4D frame for a mesh layer.
   */
  async setMeshLayerFrame4D(
    meshIndex: number,
    layerIndex: number,
    frame: number,
  ): Promise<void> {
    await this.setMeshLayerProperty(meshIndex, layerIndex, { frame4D: frame })
  }

  /**
   * Update tract tessellation/display options and re-tessellate.
   *
   * @example
   * await nv1.setTractOptions(0, { fiberRadius: 0.8, fiberSides: 12 })
   */
  async setTractOptions(
    meshIndex: number,
    options: Partial<NVTractOptions>,
  ): Promise<void> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    const m = meshes[meshIndex]
    if (m.kind !== 'tract' || !m.tractOptions) {
      log.warn(`setTractOptions: mesh ${meshIndex} is not a tract`)
      return
    }
    // When colorBy changes, reset cal_min/cal_max to 0 so auto-compute picks up
    // the new scalar's range (each overlay has a different data range)
    if ('colorBy' in options && options.colorBy !== m.tractOptions.colorBy) {
      if (!('calMin' in options)) options.calMin = 0
      if (!('calMax' in options)) options.calMax = 0
    }
    if (
      options.visibleGroups != null && // null shows every group
      !Array.isArray(options.visibleGroups)
    ) {
      log.warn('setTractOptions: visibleGroups must be an array of names')
      delete options.visibleGroups
    }
    const groups = m.trx?.groups ?? {}
    const unknown = options.visibleGroups?.filter(
      (g) => !Object.hasOwn(groups, g),
    )
    if (unknown?.length) {
      log.warn(`setTractOptions: unknown tract groups ${unknown.join(', ')}`)
    }
    Object.assign(m.tractOptions, options)
    // Auto-toggle colorbar visibility based on scalar coloring mode
    if ('colorBy' in options) {
      const cb = m.tractOptions.colorBy
      m.isColorbarVisible = cb.startsWith('dpv:') || cb.startsWith('dps:')
    }
    const needsGeometry =
      'fiberRadius' in options ||
      'fiberSides' in options ||
      'minLength' in options ||
      'decimation' in options ||
      'visibleGroups' in options ||
      'groupColors' in options
    if (needsGeometry) {
      NVMesh.retessellateTract(m)
    } else {
      NVMesh.recolorTract(m)
    }
    await this._commitMeshGeometry(m)
  }

  /**
   * Get the group names for a tract mesh.
   * Returns an empty array if the mesh is not a tract or has no groups.
   */
  getTractGroups(meshIndex: number): string[] {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return []
    const m = meshes[meshIndex]
    if (m.kind !== 'tract' || !m.trx) return []
    return Object.keys(m.trx.groups)
  }

  /**
   * Update connectome extrusion/display options and re-extrude.
   *
   * @example
   * await nv1.setConnectomeOptions(0, { nodeScale: 5, edgeMin: 3 })
   */
  async setConnectomeOptions(
    meshIndex: number,
    options: Partial<NVConnectomeOptions>,
  ): Promise<void> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    const m = meshes[meshIndex]
    if (m.kind !== 'connectome' || !m.connectomeOptions) {
      log.warn(`setConnectomeOptions: mesh ${meshIndex} is not a connectome`)
      return
    }
    Object.assign(m.connectomeOptions, options)
    NVMesh.reextrudeConnectome(m)
    await this._commitMeshGeometry(m)
  }

  /**
   * Get the current 4D frame index for a volume.
   * @param id - Volume ID (typically the URL or name)
   * @returns Current frame index (0-based), or 0 if volume not found
   */
  getFrame4D(id: string): number {
    const vol = this.volumes.find((v) => v.id === id)
    return vol ? shownFrame(vol) : 0
  }

  /**
   * Set the current 4D frame for a volume.
   *
   * A volume with a `frameSource` (frames fetched on demand) loads the frame
   * for every volume of its source's group and resolves once it is shown; a
   * newer call supersedes a pending one (which then resolves with no change),
   * and a failed load rejects, keeping the frame shown.
   * @param id - Volume ID (typically the URL or name)
   * @param frame - Frame index (0-based, clamped to valid range)
   * @returns The frame shown when the call finishes, or 0 if volume not found.
   *   If a newer call replaced this one, its frame may still be loading.
   */
  async setFrame4D(id: string, frame: number): Promise<number> {
    const vol = this.volumes.find((v) => v.id === id)
    if (!vol) {
      log.warn(`setFrame4D: volume with id "${id}" not found`)
      return 0
    }
    if (vol.frameSource) {
      await this._setSourceFrame(vol.frameSource, frame)
      return this.getFrame4D(id)
    }
    const maxFrame = (vol.nFrame4D ?? 1) - 1
    // frame4D is a frame INDEX: round to an integer and clamp. Guard NaN/Infinity
    // from a public caller (Math.min(NaN, max) is NaN, and NaN === frame4D is
    // false, so an unguarded NaN would be assigned + uploaded); a fractional
    // value like 1.5 is rounded rather than driving a fractional frame.
    const clamped = Number.isFinite(frame)
      ? Math.max(0, Math.min(Math.round(frame), maxFrame))
      : (vol.frame4D ?? 0)
    if (clamped === vol.frame4D) return clamped
    vol.frame4D = clamped
    this.emit('frameChange', { volume: vol, frame: clamped })
    await this._updateGLChanged()
    // A frame change moves the signal-graph marker (frame*TR); pan the window to
    // keep it visible FIRST, so the readout that createOnLocationChange emits is
    // sampled against the new (in-window) marker, not the old window's edge.
    // No-op without a windowed signal graph; covers Back/Forward, wheel, and
    // programmatic frame changes alike.
    this.ensureGraphCursorVisible()
    this.createOnLocationChange()
    return this.getFrame4D(id)
  }

  /**
   * The pending frame request per frame-source group, aborted by the next, and
   * the volumes it switches: it belongs to them, not to the group object, which
   * a replacement scene may reuse.
   */
  /** The running loadDocument until its commit, aborted by the next load. */
  private _documentLoad: AbortController | null = null
  /** Its part after the commit, aborted by a scene or volume load. */
  private _documentTail: AbortController | null = null
  // Bumped by setSlidePlane/clearSlidePlane so a pending document restore yields.
  private _slidePlaneGen = 0

  /** Pending frame switch per source group; `frame` is its target. */
  _frameRequests = new Map<
    object,
    { ctl: AbortController; members: NVImage[]; frame: number }
  >()

  /**
   * Abort every frame fetch none of whose volumes is still loaded, and cancel
   * the background work (prefetch) of the `removed` volumes' frame sources.
   * Streamed volumes a document opened are disposed once removed.
   */
  private _abortOrphanedFrameRequests(removed: readonly NVImage[] = []): void {
    for (const v of removed)
      if (!this.volumes.includes(v)) v.frameSource?.cancel?.()
    for (const c of this._chunkedVolumes)
      if (c._isDocumentOwned && !c.inScene()) c.dispose()
    for (const [group, request] of this._frameRequests) {
      if (request.members.some((v) => this.volumes.includes(v))) continue
      request.ctl.abort()
      this._frameRequests.delete(group)
    }
  }

  /**
   * Switch every volume sharing `source.group` to `frame` (see
   * {@link VolumeFrameSource}): fetch all, then commit together in one upload.
   * A newer request aborts this one, which then resolves without a change; a
   * failed fetch commits nothing and rejects.
   */
  private async _setSourceFrame(
    source: VolumeFrameSource,
    frame: number,
  ): Promise<void> {
    // Grouped stores may differ in length: clamp to the shortest.
    const clampFrame = (members: NVImage[]) => {
      const count = Math.min(...members.map((v) => v.frameSource?.count ?? 1))
      return Number.isFinite(frame)
        ? Math.max(0, Math.min(Math.round(frame), count - 1))
        : source.frame
    }
    let members = this.volumes.filter(
      (v) => v.frameSource?.group === source.group,
    )
    let t = clampFrame(members)
    this._frameRequests.get(source.group)?.ctl.abort()
    if (members.every((v) => v.frameSource?.frame === t)) return
    const request = new AbortController()
    const pending = { ctl: request, members, frame: t }
    this._frameRequests.set(source.group, pending)
    const frames = new Map<NVImage, ArrayLike<number>>()
    try {
      // A volume added to the group during the fetch switches with it; a
      // shorter one lowers the clamp, so the frame is fetched again for all.
      // The request stays registered through the wait, so a newer one aborts it.
      for (;;) {
        if (request.signal.aborted) break
        const missing = members.filter((v) => !frames.has(v))
        if (missing.length) {
          const loaded = await Promise.all(
            missing.map((v) => v.frameSource?.load(t, request.signal) ?? []),
          )
          for (const [i, v] of missing.entries()) frames.set(v, loaded[i])
          // A member removed mid-fetch started a prefetch after its removal.
          for (const v of missing)
            if (!this.volumes.includes(v)) v.frameSource?.cancel?.()
        } else if (this._updating || this._floorInstall) {
          // A pass already running would build the new loaders' bricks before
          // the floor it does not know about: swap only between passes. Nor
          // mid floor install: a frame-0 floor landing after the swap would
          // draw under frame t's bricks.
          await (this._floorInstall?.catch(() => {}) ??
            this.whenUpdatesSettle())
        } else break
        members = pending.members.filter((v) => this.volumes.includes(v))
        const clamped = clampFrame(members)
        if (clamped !== t) {
          t = clamped
          pending.frame = t
          frames.clear()
        }
      }
    } catch (err) {
      if (request.signal.aborted) return
      // The other members' reads are for nothing now; stop them.
      request.abort()
      log.warn(`setFrame4D: frame ${t} could not be loaded`, err)
      throw err
    } finally {
      if (this._frameRequests.get(source.group) === pending)
        this._frameRequests.delete(source.group)
    }
    // Synchronous from here to the commit: no newer request can start between.
    if (request.signal.aborted) return
    const shown = [...frames.keys()].filter((v) => this.volumes.includes(v))
    const switched: NVImage[] = []
    // Every member switches in one synchronous step and one GPU update (which
    // also installs a streamed member's floor), so no drawn frame mixes time
    // points. `commit` must not throw (it only swaps prepared state).
    for (const vol of shown) vol.frameSource?.commit?.(t, vol)
    for (const vol of shown) {
      const img = frames.get(vol)
      if (!vol.frameSource || !img) continue
      if (vol.frameSource.commit) {
        vol.frameSource.frame = t
        switched.push(vol)
        continue
      }
      if (!vol.img) continue
      vol.img.set(img)
      vol.frameSource.frame = t
      markVolumeDataChanged(vol)
      NVModel.growLabelRange(vol)
      switched.push(vol)
    }
    // Emit once the whole group is on t, so a listener never sees it half-switched.
    for (const volume of switched)
      this.emit('frameChange', { volume, frame: t })
    await this._updateGL('none', shown)
    this.createOnLocationChange()
  }

  /**
   * Histogram of a volume's intensities, cached per data generation, so a UI
   * can call it on every redraw but should not call it per hover. `coverage`
   * says what was counted: `'volume'` the whole frame in memory, `'level'` a
   * streamed volume's coarsest pyramid level (its coarse floor), `'sample'` a
   * centred crop of that level (the window probe); `level` and `frame` say
   * which. Null when nothing is in memory to count (a streamed volume with no
   * floor or probe) or the volume is RGB.
   * @param volumeIndex - Index into `volumes`
   * @param options - `bins` (default 256); `frame` (default the one shown):
   *   a frame of a 4D volume, or, for a frame source, the shown frame only
   */
  volumeHistogram(
    volumeIndex: number,
    options: { bins?: number; frame?: number } = {},
  ): VolumeHistogram | null {
    const vol = this.volumes[volumeIndex]
    if (!vol) return null
    const bins = options.bins ?? 256
    if (!Number.isInteger(bins) || bins < 1)
      throw new RangeError(
        `volumeHistogram: bins must be a positive integer, got ${bins}`,
      )
    // `frame` is the source's frame number: a frame source (lazy or
    // streamed) holds only the frame it shows, so only that one counts.
    const f = options.frame
    const held = vol.frameSource?.frame
    if (f !== undefined && held !== undefined && f !== held)
      throw new RangeError(
        `volumeHistogram: ${vol.name} holds only frame ${held}; show frame ${f} first`,
      )
    const frames = vol.nFrame4D ?? 1
    if (
      f !== undefined &&
      held === undefined &&
      !(Number.isInteger(f) && f >= 0 && f < frames)
    )
      throw new RangeError(
        `volumeHistogram: frame ${f} is not one of 0..${frames - 1}`,
      )
    let image = vol
    let frame = vol.frameSource ? 0 : (options.frame ?? vol.frame4D ?? 0)
    let shown = vol.frameSource?.frame ?? frame
    let coverage: VolumeHistogram['coverage'] = 'volume'
    let level: number | undefined
    if (!vol.img) {
      const sample = this._chunkedOf(vol)?.histogramSample
      if (!sample) return null
      ;({ image, coverage, level } = sample)
      frame = 0
      shown = sample.frame
    }
    const generation = [
      objectId(image),
      image._dataVersion ?? 0,
      shown,
      bins,
      frame,
    ].join('|')
    let hist = this._histograms.get(vol)
    if (hist?.generation !== generation) {
      const counted = frameHistogram(image, frame, bins)
      if (!counted) return null
      hist = {
        ...counted,
        coverage,
        ...(level !== undefined && { level }),
        frame: shown,
        generation,
      }
      this._histograms.set(vol, hist)
    }
    // A copy: a caller editing its counts cannot change the cached ones.
    return { ...hist, counts: hist.counts.slice() }
  }

  /** Histograms by volume, keyed by generation (see {@link volumeHistogram}). */
  private _histograms = new WeakMap<NVImage, VolumeHistogram>()

  /** The streamed-volume handle that owns `vol`, if any. */
  private _chunkedOf(vol: NVImage): NVChunkedVolume | undefined {
    // By source: a replacement may reuse the id.
    for (const c of this._chunkedVolumes)
      if (c.volume.chunkSource === vol.chunkSource) return c
    return undefined
  }

  /**
   * Recalculate robust cal_min/cal_max for a specific 4D frame (or the current frame).
   * Updates the volume's calibration range and triggers a GPU update. A
   * streamed volume reads its histogram sample (see {@link volumeHistogram}).
   * A frame-source volume holds only its shown frame; another `frame` throws.
   * @param percentiles - [low, high] in percent, of the whole frame. Omitted:
   *   the default window, 2% to 98% of the central half of each axis. Zeros are
   *   left out of the population either way.
   */
  async recalculateCalMinMax(
    volumeIndex: number,
    frame?: number,
    percentiles?: readonly [number, number],
  ): Promise<void> {
    const vol = this.volumes[volumeIndex]
    if (!vol) {
      log.warn(
        `recalculateCalMinMax: volume index ${volumeIndex} out of bounds`,
      )
      return
    }
    if (
      percentiles &&
      !(
        percentiles[0] >= 0 &&
        percentiles[0] < percentiles[1] &&
        percentiles[1] <= 100
      )
    )
      throw new RangeError(
        `recalculateCalMinMax: percentiles must be 0 <= low < high <= 100, got [${percentiles}]`,
      )
    // A frame-source volume holds only the frame it shows (as volumeHistogram).
    const held = vol.frameSource?.frame
    if (frame !== undefined && held !== undefined && frame !== held)
      throw new RangeError(
        `recalculateCalMinMax: ${vol.name} holds only frame ${held}; show frame ${frame} first`,
      )
    const f = vol.frameSource ? 0 : (frame ?? vol.frame4D ?? 0)
    const sample = vol.img ? null : this._chunkedOf(vol)?.histogramSample
    const image = vol.img ? vol : sample?.image
    // The probe is already a central crop: use all of it.
    if (sample?.coverage === 'sample') percentiles ??= [2, 98]
    if (!image) {
      log.warn(`recalculateCalMinMax: volume ${volumeIndex} has no sample`)
      return
    }
    const [pct2, pct98, mnScale, mxScale] = calMinMaxFrame(
      image,
      image === vol ? f : 0,
      percentiles,
    )
    vol.calMin = pct2
    vol.calMax = pct98
    vol.robustMin = pct2
    vol.robustMax = pct98
    vol.globalMin = mnScale
    vol.globalMax = mxScale
    NVModel.growLabelRange(vol, [mnScale, mxScale])
    await this._updateGLChanged()
  }

  /**
   * Load all remaining frames for a 4D volume that was opened with limitFrames4D.
   * Re-fetches the complete file and replaces the truncated image data.
   * @param id - Volume ID (typically the URL or name)
   */
  async loadDeferred4DVolumes(id: string): Promise<void> {
    const vol = this.volumes.find((v) => v.id === id)
    if (!vol) {
      log.warn(`loadDeferred4DVolumes: volume with id "${id}" not found`)
      return
    }
    const prevFrames = vol.nFrame4D ?? 1
    if ((vol.nTotalFrame4D ?? 1) <= prevFrames) {
      return // Already fully loaded
    }
    // A dropped File has no URL to re-fetch — re-open the retained File instead.
    // The resolved URL keeps the header beside its absolute `_urlImageData`.
    const src = vol._sourceFile ?? vol._fetchedUrl ?? vol.url
    if (!src) {
      log.warn('loadDeferred4DVolumes: no source (url or File) for re-fetch')
      return
    }
    // One reload per volume at a time: rapid ellipsis clicks would otherwise launch
    // duplicate multi-GB re-fetch/decompress passes and a stale rollback could undo
    // a newer success.
    if (this._deferredReloads.has(id)) return
    this._deferredReloads.add(id)
    try {
      // limitFrames4D truncates the IMG via `nii2volume` for every loader (not just
      // the single-stream NII partial path), so `nTotalFrame4D > nFrame4D` is also
      // reachable for detached-header formats — AFNI .HEAD+.BRIK, NRRD .nhdr+.raw,
      // MRtrix detached .mif, MetaImage detached .mha. Those readers REQUIRE
      // `pairedImgData` on every load and throw "pairedImgData not set" without it.
      // `prepareVolume` stashes the original `urlImageData` runtime-only on the
      // NVImage so we can feed it back here. `_urlImageData` is undefined for the
      // common self-contained-NII case, in which case `loadVolume`'s second arg
      // (null) just stays at its default.
      // `name` forwarded: a filename-sensitive reader (MGH label inference,
      // VMR .v16/.vmr) must take the same branch on reload as on first load,
      // whatever the volume has been renamed since.
      const nii = await NVVolume.loadVolume(
        src,
        vol._urlImageData ?? null,
        Infinity,
        vol._sourceName ?? vol.name,
      )
      // Reconstruct through nii2volume so datatype/intent conversions (e.g.
      // DT_FLOAT64 -> DT_FLOAT32) are REAPPLIED. The re-fetched bytes are raw, so
      // coercing them through the already-converted `vol.hdr` would corrupt a
      // converted volume (raw f64 bytes read as f32, wrong bytes-per-voxel, wrong
      // frame count). This yields a fully-converted img + matching header.
      const rebuilt = NVVolume.nii2volume(
        nii.hdr,
        nii.img,
        vol.name ?? '',
        Number.POSITIVE_INFINITY,
        nii.labelTable,
      )
      const loadedFrames = rebuilt.nFrame4D ?? 1
      // The controller may have been destroyed, the volume removed, or the document
      // replaced while the multi-GB re-fetch was in flight — don't mutate a detached
      // volume or upload to a torn-down view.
      if (this._destroyed || this.volumes.find((v) => v.id === id) !== vol) {
        log.warn(
          'loadDeferred4DVolumes: controller destroyed or volume removed during reload; discarding result',
        )
        return
      }
      // No progress: the rest don't fit in memory. Keep the frames shown, which
      // can outnumber those a cut reload returns, and collapse nTotalFrame4D so
      // the graph stops offering an ellipsis the user can never satisfy.
      if (loadedFrames <= prevFrames) {
        log.warn(
          `loadDeferred4DVolumes: only ${prevFrames} of ${vol.nTotalFrame4D} frames fit in memory; remaining frames can't be loaded.`,
        )
        vol.nTotalFrame4D = prevFrames
        vol.hdr = cloneNiftiHeader(vol.hdr, {
          dims: dimsForFrames(vol.hdr.dims, prevFrames),
        })
        this.drawScene()
        return
      }
      // Snapshot the fields we replace so a GPU upload failure rolls them back —
      // otherwise the model would point at an image the GPU never received.
      const prev = {
        img: vol.img,
        hdr: vol.hdr,
        nVox3D: vol.nVox3D,
        nFrame4D: vol.nFrame4D,
        nTotalFrame4D: vol.nTotalFrame4D,
        calMin: vol.calMin,
        calMax: vol.calMax,
        robustMin: vol.robustMin,
        robustMax: vol.robustMax,
        globalMin: vol.globalMin,
        globalMax: vol.globalMax,
        colormap: vol.colormap,
        colormapLabel: vol.colormapLabel,
        _autoColormap: vol._autoColormap,
        _labelTable: vol._labelTable,
      }
      // Adopt the reconstructed image + header + stats (NOT display state like
      // colormap/opacity, nor frame4D — the user may be parked on a frame).
      vol.img = rebuilt.img
      // The file's header has the loaded pose: keep the current one.
      rebuilt.hdr.affine = vol.hdr.affine
      rebuilt.hdr.pixDims.splice(1, 3, ...vol.hdr.pixDims.slice(1, 4))
      rebuilt.hdr.xyzt_units = vol.hdr.xyzt_units
      const { pixDims: _, qfac, ...forms } = transformFields(vol.hdr)
      Object.assign(rebuilt.hdr, forms)
      rebuilt.hdr.pixDims[0] = qfac
      vol.hdr = rebuilt.hdr
      vol._labelTable = rebuilt._labelTable
      NVModel.settleTableHint(vol)
      vol.nVox3D = rebuilt.nVox3D
      // The re-fetch may have been cut to the memory available, so use
      // the frames actually reconstructed — not the header total.
      vol.nFrame4D = Math.min(loadedFrames, vol.nTotalFrame4D ?? loadedFrames)
      vol.calMin = rebuilt.calMin
      vol.calMax = rebuilt.calMax
      vol.robustMin = rebuilt.robustMin
      vol.robustMax = rebuilt.robustMax
      vol.globalMin = rebuilt.globalMin
      vol.globalMax = rebuilt.globalMax
      // The new frames can hold IDs or fractions that rule out the table picked,
      // and the file's own table follows them.
      if (
        vol._autoColormap === vol.colormap &&
        (vol.colormapLabel ||
          vol.hdr.intent_code === NiiIntentCode.NIFTI_INTENT_LABEL)
      ) {
        vol.colormap = NVModel.volumeDefaults.colormap
        NVModel.applyColormap(vol)
      } else NVModel.growLabelRange(vol)
      try {
        await this._updateGLChanged()
      } catch (e) {
        // GPU texture allocation/upload failed — restore the prior CPU state so the
        // model stays consistent with the unchanged GPU texture, then rethrow.
        Object.assign(vol, prev)
        throw e
      }
    } finally {
      // Complete: free the Files kept for this.
      if ((vol.nFrame4D ?? 1) >= (vol.nTotalFrame4D ?? 1)) {
        vol._sourceFile = undefined
        if (vol._urlImageData instanceof File) vol._urlImageData = undefined
      }
      this._deferredReloads.delete(id)
    }
  }

  /** A RAS voxel of a volume (default: the base volume) in world mm, or null
   * without that volume. */
  vox2mm(
    vox: [number, number, number],
    volumeIndex = 0,
  ): [number, number, number] | null {
    const vol = this.volumes[volumeIndex]
    if (!vol?.matRAS) return null
    const mm = NVTransforms.vox2mm(null, vox, vol.matRAS)
    return [mm[0], mm[1], mm[2]]
  }

  /** World mm as a fractional RAS voxel of a volume (default: the base volume),
   * or null without that volume. */
  mm2vox(
    mm: [number, number, number],
    volumeIndex = 0,
  ): [number, number, number] | null {
    const vol = this.volumes[volumeIndex]
    if (!vol?.matRAS) return null
    const vox = NVTransforms.mm2vox(vol, mm, true)
    return [vox[0], vox[1], vox[2]]
  }

  /**
   * Convert RAS voxel coordinates to scene fraction [0,1].
   * Uses the background volume's matRAS for the vox→mm conversion.
   * The result is in the units of the {@link crosshairPos} property, so it can
   * be assigned there directly. Returns the scene centre when no volume (or no
   * matRAS) is loaded.
   * @example nv1.crosshairPos = nv1.vox2frac([64, 64, 32])
   */
  vox2frac(vox: [number, number, number]): [number, number, number] {
    if (this.volumes.length === 0) return [0.5, 0.5, 0.5]
    const vol = this.volumes[0]
    if (!vol.matRAS) return [0.5, 0.5, 0.5]
    const mm = NVTransforms.vox2mm(null, vox, vol.matRAS)
    const frac = this.model.mm2scene(mm)
    return [frac[0], frac[1], frac[2]]
  }

  /**
   * Crosshair position in **RAS world millimetres** (x = right, y = anterior,
   * z = superior), converted from the scene-fraction {@link crosshairPos}.
   * Pairs with {@link setCrosshairPos}, which takes the same units.
   * It is in mm whatever unit the volumes were saved in.
   * @example const [x, y, z] = nv1.getCrosshairPos() // mm
   */
  getCrosshairPos(): [number, number, number] {
    const pos = this.model.scene2mm(this.model.scene.crosshairPos)
    return [pos[0], pos[1], pos[2]]
  }

  /**
   * Every volume's value at a point in world mm (default: the crosshair), the
   * base first. Reads only what is in memory; moves nothing and fires no event.
   * @example nv1.sampleVolumes([-22, -18, -16])[0].value
   */
  sampleVolumes(mm = this.getCrosshairPos()): NiiVueVolumeSample[] {
    return sampleVolumes(this.volumes, mm)
  }

  /**
   * The vertex nearest a point in world mm (default: the crosshair) on each
   * triangulated mesh, with its layers' values. Check `distanceMM`: a far
   * surface still has a nearest vertex, and on a folded cortex it can lie
   * across a sulcus. Scans every vertex, so not for pointer handlers.
   */
  sampleMeshes(mm = this.getCrosshairPos()): NiiVueMeshSample[] {
    return sampleMeshes(this.meshes, mm)
  }

  /**
   * Move the crosshair to a point given in **RAS world millimetres**
   * (x = right, y = anterior, z = superior), not a scene fraction. The point
   * is converted to the scene-fraction {@link crosshairPos} and clamped to the
   * scene bounding box. When `isSnapToVoxelCenters` is true and a volume is
   * loaded, it is first snapped to the nearest voxel centre of the background
   * volume (`volumes[0]`). Emits `locationChange` and redraws.
   *
   * Replaces the 0.6x `nv.scene.crosshairPos = nv.mm2frac(mm)`: pass the mm
   * directly. To set a fraction instead, assign {@link crosshairPos}.
   * It is in mm whatever unit the volumes were saved in.
   * @param pos - [x, y, z] in world mm
   * @example nv1.setCrosshairPos([0, -18, 12]) // mm
   */
  setCrosshairPos(pos: [number, number, number]): void {
    this._setCrosshairPos(pos)
  }

  /**
   * Depth-pick the canvas pixel `[x, y]` (device pixels, as a double-click
   * does): the world point of the first drawn volume voxel or mesh under it.
   * On a channel stack (`volumeIsChannelStack`) any drawn channel answers, not
   * only `volumes[0]`. With `moveCrosshair` the crosshair goes there too.
   * Null on a miss or with no view.
   */
  async pickAt(
    x: number,
    y: number,
    options: { moveCrosshair?: boolean } = {},
  ): Promise<[number, number, number] | null> {
    const mm = (await this.view?.depthPick(x, y)) ?? null
    if (mm && options.moveCrosshair)
      this._setCrosshairPos(mm, SLICE_TYPE.RENDER)
    else this.drawScene()
    return mm
  }

  /**
   * The world ray (mm) under canvas pixel `[x, y]` (device pixels, as
   * {@link pickAt}) on the 3D render tile: `origin` on the near plane, unit
   * `dir` into the scene. Unlike `pickAt` it answers over empty space, so a
   * caller can place a point at a chosen depth. Null off the render tile and
   * on a mosaic render tile.
   */
  pickRay(
    x: number,
    y: number,
  ): {
    origin: [number, number, number]
    dir: [number, number, number]
  } | null {
    const hit = this.view?.hitTest(x, y)
    if (!hit?.isRender) return null
    if (this.view?.screenSlices[hit.tileIndex]?.renderOrientation !== undefined)
      return null
    return renderPickRay(this, hit, this.volumes[0]?.obliqueRAS)
  }

  /**
   * `setCrosshairPos`, reporting the view that placed it as the
   * `locationChange` `axCorSag` (a 3D render depth pick passes
   * `SLICE_TYPE.RENDER`, so a listener can tell it from a slice click).
   * Pointer paths pass `followPan = false`: the point is already under the
   * pointer, and tiles grown into free pane space show different spans of a
   * shared axis, so following would pan the image out from under it.
   */
  _setCrosshairPos(
    pos: [number, number, number],
    axCorSag = NaN,
    followPan = true,
  ): void {
    let mm: [number, number, number] = pos
    // Snap to voxel centers if enabled and volumes are loaded
    if (
      this.model.interaction.isSnapToVoxelCenters &&
      this.volumes.length > 0
    ) {
      const vol = this.volumes[0]
      if (vol.matRAS && vol.dimsRAS) {
        const vox = NVTransforms.mm2vox(vol, mm)
        const snapped = NVTransforms.vox2mm(
          null,
          [vox[0], vox[1], vox[2]],
          vol.matRAS,
        )
        mm = [snapped[0], snapped[1], snapped[2]]
      }
    }
    const sp = this._slidePlane
    let frac: vec3
    if (sp) {
      // The slide can reach past the scene extents (a slide-only scene has
      // only placeholder ones, stored inverted): clamp in mm to their union
      // and keep the fraction unclamped.
      const { width, height } = sp.slide.manifest
      const corners = slideExtentCorners(sp.pixelToWorld, width, height)
      const { extentsMin, extentsMax } = this.model
      const clamped = mm.map((v, i) => {
        const axis = [...corners.map((c) => c[i]), extentsMin[i], extentsMax[i]]
        return Math.max(Math.min(...axis), Math.min(Math.max(...axis), v))
      })
      frac = this.model.mm2scene(clamped)
    } else {
      frac = this.model.mm2scene(mm)
      for (let i = 0; i < 3; i++) {
        frac[i] = Math.max(0, Math.min(1, frac[i]))
      }
    }
    this.model.scene.crosshairPos = frac
    if (followPan) applyPanFollowsCrosshair(this)
    this.createOnLocationChange(axCorSag)
    this.drawScene()
  }

  moveCrosshairInVox(di: number, dj: number, dk: number): void {
    const volumes = this.model.getVolumes()
    if (volumes.length === 0) return
    const vol = volumes[0]
    if (!vol.matRAS || !vol.dimsRAS) return
    const mm = this.model.scene2mm(this.model.scene.crosshairPos)
    const vox = NVTransforms.mm2vox(vol, mm)
    const ni = Math.max(0, Math.min(vol.dimsRAS[1] - 1, vox[0] + di))
    const nj = Math.max(0, Math.min(vol.dimsRAS[2] - 1, vox[1] + dj))
    const nk = Math.max(0, Math.min(vol.dimsRAS[3] - 1, vox[2] + dk))
    const newMM = NVTransforms.vox2mm(null, [ni, nj, nk], vol.matRAS)
    this.setCrosshairPos([newMM[0], newMM[1], newMM[2]])
  }

  createOnLocationChange(axCorSag = NaN): void {
    this._emitLocation(axCorSag)
  }

  /** `always` reports an empty scene too, so a readout can clear. */
  private _emitLocation(axCorSag: number, always = false): void {
    const slide = this.slideSampleAt()
    // A readout that just went away still emits, so listeners can clear it.
    const hadSlide = this._slideLocationSamples !== null
    this._slideLocationSamples = slide?.samples ?? null
    const msg = buildLocationMessage(this, axCorSag, slide, hadSlide || always)
    if (msg) this.emit('locationChange', msg)
    // Refresh the signal readout so the status bar reflects the new voxel value
    // when the crosshair moves or the 4D frame changes (no-op without signals).
    this.refreshSignalLocation()
  }

  /**
   * Update the drawing bounds for this Niivue instance.
   * Coordinates use y=0 at bottom, y=1 at top (GL convention).
   *
   * @param bounds - [x1, y1, x2, y2] in normalized (0-1) coordinates.
   *
   * Example:
   *   nv.setBounds([0,0,0.5,0.5])   // bottom-left quarter
   *   nv.setBounds([0.5,0.5,1,1])   // top-right quarter
   */
  setBounds(bounds: [number, number, number, number]): void {
    if (!Array.isArray(bounds) || bounds.length !== 4) {
      throw new Error('setBounds: expected [x1,y1,x2,y2] array')
    }
    this.opts.bounds = [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ]
    if (this.view) {
      this.view.resize()
      this.drawScene()
    }
  }

  /**
   * Give this instance the whole canvas again, undoing {@link setBounds}.
   * Equivalent to `setBounds([0, 0, 1, 1])`.
   */
  clearBounds(): void {
    this.setBounds([0, 0, 1, 1])
  }

  /**
   * Read the canvas-level viewport (virtual camera) shared with sibling instances.
   * The viewport applies a pan + zoom over the entire canvas before each instance's
   * `bounds` are projected to pixels. Identity is `{pan: [0, 0], zoom: 1}`.
   */
  getViewport(): CanvasViewport {
    return getCanvasViewport(this.canvas)
  }

  /**
   * Streaming stats across all chunked volumes (base + independent overlay) on
   * the active backend: `{ resident, pending, inFlight, total, staleDropped }`
   * brick counts. Returns null before a view is attached. Useful for HUD / debug
   * overlays: `resident < total` with `pending > 0` for many frames indicates the
   * working set exceeds the residency budget (thrashing).
   *
   * To find out when streaming finishes, listen for the `chunkStreamIdle`
   * event (with `chunkStreamProgress` along the way) instead of polling this
   * on a timer — see {@link ChunkStreamDetail}.
   *
   * `staleDropped` is cumulative, not per frame: queued uploads retired because
   * the view moved on before they ran. It climbing during a pan or rotate is the
   * queue working as intended, since that work would otherwise have uploaded
   * bricks for viewports the user had already left.
   *
   * `predicted` is also cumulative: source reads started AHEAD of the working
   * set, from the direction the view is travelling. Those never enter the
   * upload queue, so they show up here and in the source's byte-cache hit rate
   * rather than in `resident`.
   *
   * `decoded` is the decoded-chunk tier summed over every chunked volume: the
   * CPU-side source bytes a brick is demoted to when the GPU evicts it. Its
   * hits are source reads that skipped the network AND the decode entirely,
   * costing only a texture upload; `bytes` / `maxBytes` is how full it is.
   */
  chunkStreamStats(): ChunkStreamDetail | null {
    return this.view?.chunkStreamStats() ?? null
  }

  /**
   * Where a streamed brick's time actually goes: bytes over the wire, the work
   * of turning them into a texture, and how much of that blocked the render
   * loop. Returns the process-wide totals since the last
   * {@link resetChunkTiming} — the recorder is a module-level singleton, so
   * this aggregates every chunked volume on every instance in the page, not
   * just this one.
   *
   * `mainThreadMs` (assemble + upload + gradient) is the figure that decides
   * whether a decode worker is worth building, and `netBusyMs` is network wall
   * clock with overlapping reads counted once. Phase definitions and the
   * accuracy of each number are in `src/volume/chunkTiming.ts`.
   */
  chunkTimingStats(): ChunkTimingSnapshot {
    return chunkTimingSnapshot()
  }

  /** Clear {@link chunkTimingStats} to start a fresh measurement window. */
  resetChunkTiming(): void {
    clearChunkTiming()
  }

  /**
   * What the two LOD compensation settings are actually doing right now.
   *
   * `volumeLodBrightnessCompensation` and `volumeLodOpacityCompensation` only
   * affect bricks fetched from a COARSE level of a multi-LOD chunked volume, so
   * on an ordinary volume they are exact no-ops with nothing on screen to say
   * so. This is the way to check: `isActive` answers "is anything being
   * compensated", `inactiveReason` says why not, and each level reports the
   * exponent and scale being handed to the shader for its bricks.
   *
   * ```js
   * const report = nv.lodCompensation()
   * if (!report.isActive) console.log(report.inactiveReason)
   * for (const each of report.levels) {
   *   console.log(each.level, each.downsample, each.brickCount, each.brightnessExponent)
   * }
   * ```
   *
   * Reads the background volume (`volumes[0]`), which is the volume both
   * settings act on. Cheap enough to call per frame for a debug HUD. In
   * `VOLUME_RENDER_MODE.SLICES` the reported exponent reaches the 2D tiles
   * only: the 3D planes take one sample per level and apply none.
   */
  lodCompensation(): LodCompensationReport {
    const brightness = this.model.volume.lodBrightnessCompensation
    const opacity = this.model.volume.lodOpacityCompensation
    const describe = (
      level: number,
      levelDims: [number, number, number],
      brickCount: number,
      volumeDims: readonly number[],
    ): LodCompensationLevel => {
      const downsample = dimsDownsample(
        [volumeDims[0], volumeDims[1], volumeDims[2]],
        levelDims,
      )
      return {
        level,
        downsample,
        levelDims,
        brickCount,
        brightnessExponent: lodGammaExponent(downsample, brightness),
        opacityScale: lodOpacityScale(downsample, opacity),
      }
    }

    const plan = this.model.volumes[0]?.chunkPlan
    const floorDims = this.view?.coarseFloorDims() ?? null
    const levels: LodCompensationLevel[] = []
    let inactiveReason: string | null = null
    if (!this.model.volumes.length) {
      inactiveReason = 'no volume is loaded'
    } else if (!plan) {
      inactiveReason = 'volume 0 is not a chunked volume'
    } else if (!plan.levelDims || plan.levelDims.length < 2) {
      // A single-level plan (chunkVolumeGrid) tiles the finest data only, so
      // every brick is at downsample 1 and both settings are no-ops.
      inactiveReason = 'the chunked volume has a single resolution level'
    } else {
      const counts = new Map<number, number>()
      for (const chunk of plan.chunks) {
        const level = chunk.sourceLevel ?? 0
        counts.set(level, (counts.get(level) ?? 0) + 1)
      }
      for (let level = 0; level < plan.levelDims.length; level++) {
        const dims = plan.levelDims[level]
        if (!dims) continue
        levels.push(
          describe(
            level,
            [dims[0], dims[1], dims[2]],
            counts.get(level) ?? 0,
            plan.volumeDims,
          ),
        )
      }
    }

    const floor =
      plan && floorDims ? describe(-1, floorDims, 1, plan.volumeDims) : null
    // Active means some drawn brick is being changed: a coarse level has to be
    // present AND a coefficient has to be non-zero. The coefficients are checked
    // first because that is the reason the caller can act on directly.
    if (!inactiveReason && brightness <= 0 && opacity <= 0) {
      inactiveReason = 'both coefficients are 0'
    }
    const hasCoarse =
      levels.some((l) => l.brickCount > 0 && l.downsample > 1) ||
      (floor?.downsample ?? 1) > 1
    if (!inactiveReason && !hasCoarse) {
      inactiveReason = 'no coarse brick is currently drawn'
    }
    return {
      isActive: inactiveReason === null,
      inactiveReason,
      brightnessCompensation: brightness,
      opacityCompensation: opacity,
      levels,
      floor,
    }
  }

  /**
   * Re-bake the streamed/chunked overlays in place: drop their resident bricks so
   * the next frame re-requests and re-bakes only the blocks in the current view
   * frustum, leaving the base volume resident. Use after changing a streamed
   * overlay's `opacity` (or any `chunkSource` whose output changed) to apply it
   * without the cost of a full `loadVolumes` reload. No-op before a view attaches.
   */
  rebakeChunkedOverlays(): void {
    if (!this.view) return
    this.view.rebakeChunkedOverlays()
    this.drawScene()
  }

  /**
   * Set (or clear, with null) a coarse whole-volume "floor" for the streamed
   * base. On 2D slices the floor renders behind the resident fine chunks, so a
   * deep-zoom slice shows coarse detail immediately and never blanks while
   * finer chunks stream in — a smooth level-of-detail transition. `coarseVol`
   * is a small in-memory pyramid level (its own colormap/window); niivue stays
   * level-of-detail-agnostic and the app supplies it. No-op before a view
   * attaches or on a backend that has not implemented it. The level is meant
   * to be a separate volume, not one of `volumes`. Calling it again with the
   * same level re-orients it only when what the floor bakes changed (display
   * options, grid, `img`); after editing its `img` in place, set its `isDirty`
   * first.
   */
  async setBaseCoarseFloor(coarseVol: NVImage | null): Promise<void> {
    await this._setBaseCoarseFloor(coarseVol)
  }

  /**
   * @internal {@link setBaseCoarseFloor}, plus `onInstall`: called once the
   * floor is on the view (a failed upload leaves the old one drawn, so it is not
   * recorded), before drawing, with this install's number and the floor it
   * replaced, so a failed {@link NVChunkedVolume} init can undo exactly its own.
   */
  async _setBaseCoarseFloor(
    coarseVol: NVImage | null,
    onInstall?: (set: number, replaced: NVImage | null) => void,
  ): Promise<void> {
    const write = ++this._floorWrites
    // A queued floor (a frame switch, a failed pass's retry) is superseded;
    // drop it so the queue never names a stale owner (see NVChunkedVolume's
    // frame commit). It stays owed (`_floorOwed`) until a write commits.
    this._queuedCoarseFloor = null
    const install = this._installCoarseFloor(coarseVol, write, onInstall)
    this._floorInstall = install
    this._installingFloor = coarseVol
    let failed = false
    try {
      await install
    } catch (err) {
      failed = true
      // This write failed and nothing newer came: a frame floor no write has
      // committed since is still owed to the view (a committed clear or
      // custom floor would have settled it).
      if (this._floorOwed && write === this._floorWrites)
        this._queuedCoarseFloor ??= { ...this._floorOwed, write }
      throw err
    } finally {
      if (this._floorInstall === install) {
        this._floorInstall = null
        this._installingFloor = null
      }
      // Run what waited on this install once it no longer counts as in flight:
      // the restored frame floor, or a re-bake for a window change made during
      // it (it may have kept its cached bake; the renderer skips a matching
      // key). Awaited on success; a failure is already being thrown.
      if (
        !this._floorInstall &&
        (this._floorRebakePending || (failed && this._queuedCoarseFloor))
      ) {
        const follow = this._updateGLChanged().catch((e) =>
          log.warn('coarse floor follow-up update failed', e),
        )
        if (!failed) await follow
      }
    }
  }

  private async _installCoarseFloor(
    coarseVol: NVImage | null,
    write: number,
    onInstall?: (set: number, replaced: NVImage | null) => void,
  ): Promise<void> {
    if (coarseVol?.isDirty) {
      if (this.model.getVolumes().includes(coarseVol)) {
        // A loaded volume: commit its flag through a scoped update, so its
        // own textures are re-uploaded too, not only the floor.
        await this._updateGL('none', [coarseVol])
      } else {
        commitDirtyVolumes([coarseVol])
      }
    }
    // A newer write (a clear, another floor) owns the view: before the GPU
    // write (the dirty commit above awaited) and after it.
    if (write !== this._floorWrites) return
    await this.view?.setCoarseFloor?.(coarseVol)
    if (write !== this._floorWrites) return
    this._floorOwed = null // this write committed
    // Not inside `onInstall?.(...)`: an absent callback skips its arguments.
    this._baseCoarseFloorSets++
    onInstall?.(this._baseCoarseFloorSets, this._baseCoarseFloor)
    this._baseCoarseFloor = coarseVol
    this.drawScene()
  }

  /**
   * Swap a loaded chunked/streamed volume's tiling plan in place (e.g. a
   * multi-LOD refocus). Unchanged bricks keep their resident GPU textures; only
   * changed/new bricks stream. Far cheaper than reloading the volume, and it
   * doesn't reset the camera/crosshair. The volume must already be loaded with a
   * `chunkSource`; otherwise this is a no-op. With `keepUntilCovered`, replaced
   * bricks keep drawing until the bricks covering them are resident (see
   * `swapPolicy` on {@link loadChunkedVolume}'s options).
   */
  async swapVolumeChunkPlan(
    volumeId: string,
    plan: ChunkPlan,
    options: { keepUntilCovered?: boolean } = {},
  ): Promise<void> {
    const vol = this.model.volumes.find(
      (v) => v.id === volumeId || v.name === volumeId,
    )
    if (!vol) return
    vol.chunkPlan = plan
    await this.view?.swapChunkedVolumePlan?.(
      vol,
      plan,
      options.keepUntilCovered ?? false,
    )
    this.drawScene()
  }

  /**
   * Load a multi-resolution (pyramid) volume from a pluggable
   * {@link ChunkedVolumeSource} and render it with crosshair-focused level of
   * detail: the finest bricks stay around the crosshair while distant regions
   * render coarser, all under a brick/VRAM budget, so a very large finest level
   * (e.g. a 20+ GB whole-slide/OME-Zarr volume) is renderable without ever
   * making it fully resident. Returns an {@link NVChunkedVolume} handle
   * (`setFocus` / `setMaxDetail` / `setBudget` / `dispose`); with the default
   * `focus: 'crosshair'` it follows the crosshair automatically.
   *
   * ADDITIVE: the streamed volume is ADDED to the scene (via `addVolume`), not
   * swapped for the current volumes. To reload/replace a streamed volume, the
   * caller removes the previous one, before or after.
   *
   * Unless the `coarseFloor` option turns it off, the coarsest pyramid level is
   * also installed as the base coarse floor (see
   * {@link NiiVue.setBaseCoarseFloor}) while the volume is the base, so
   * regions whose bricks are not yet resident show coarse detail instead of
   * the scene background. A floor the caller set stays until the caller clears it.
   *
   * A load, document, removal or destroy that drops the volume before init
   * completes resolves this with a disposed handle.
   */
  async loadChunkedVolume(
    source: ChunkedVolumeSource,
    options?: ChunkedVolumeOptions,
  ): Promise<NVChunkedVolume> {
    const chunked = new NVChunkedVolume(this, source, options)
    await chunked.init()
    return chunked
  }

  /**
   * Update the canvas-level viewport (virtual camera). All controllers sharing this
   * canvas resize and redraw together. `pan` is in normalized canvas units (GL convention,
   * y up); `zoom` is a positive scalar around the canvas centre.
   *
   * @param viewport - `{ pan: [x, y], zoom }`. Default identity keeps existing behavior.
   * @example
   *   nv1.setViewport({ pan: [0, 0], zoom: 1 })          // identity (no transform)
   *   nv1.setViewport({ pan: [0.5, 0], zoom: 1 })        // shift world right by half a canvas
   *   nv1.setViewport({ pan: [0, 0], zoom: 2 })          // zoom in 2x around canvas centre
   */
  setViewport(viewport: CanvasViewport): void {
    if (
      !viewport ||
      !Array.isArray(viewport.pan) ||
      viewport.pan.length !== 2
    ) {
      throw new Error('setViewport: expected { pan: [x, y], zoom }')
    }
    if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) {
      throw new Error('setViewport: zoom must be a positive finite number')
    }
    const canvas = this.canvas
    if (!canvas) return
    const changed = setCanvasViewport(canvas, viewport)
    if (!changed) return
    if (this.opts.instances) this.updateTilesFromInstances()
    // Fan out to every sibling sharing this canvas: each needs to re-derive its
    // pixel rect from (bounds × viewport) and redraw.
    const sibs = getCanvasInstances(canvas)
    if (sibs) {
      for (const sib of sibs) {
        if (sib.view) {
          sib.view.resize()
          sib.drawScene(false)
        }
      }
    } else if (this.view) {
      this.view.resize()
      this.drawScene(false)
    }
    this._syncDirty = true
  }

  /**
   * Replace the multi-instance descriptor list (canvas tiling + optional global3d
   * volumes). Triggers a tile rebuild and redraw. `null` leaves instance mode and
   * restores the usual slice layout; an empty list stays in instance mode and
   * draws nothing. Entering or leaving
   * instance mode rebuilds the GPU resources, since the two modes keep volume
   * textures differently (a per-volume cache vs. a background + overlay stack).
   * Supported on both WebGL2 and WebGPU backends.
   */
  async setInstances(instances: NVInstance[] | null): Promise<void> {
    await applyInstances(this, instances)
  }

  /**
   * Update the shared 3D camera used by `space === 'global3d'` instances.
   * Supported on both WebGL2 and WebGPU backends.
   */
  setGlobalCamera(camera: NVGlobalCamera): void {
    this.opts.globalCamera = camera
    if (this.view && this.opts.instances) {
      this.updateTilesFromInstances()
      this.drawScene()
    }
  }

  /** @internal Rebuild the tiles from `opts.instances`; called by {@link applyInstances}. */
  updateTilesFromInstances(): void {
    if (!this.view || !this.opts.instances || !this.canvas) return
    const canvas = this.canvas
    // A tile without bounds takes the canvas minus layoutInset, as the
    // colorbar and legend do; bounds are the caller's own placement.
    const full = insetRect(
      canvas.width,
      canvas.height,
      this.model.layout.inset,
      this.effectiveDevicePixelRatio,
    )

    const tiles: SliceTile[] = this.opts.instances.map((inst) => {
      if (inst.space === 'global3d' || inst.position) {
        return {
          leftTopWidthHeight: [...full],
          axCorSag: 4,
          volumeId: inst.volumeId,
          space: 'global3d',
          position: inst.position ?? [0, 0, 0],
          scale: inst.scale ?? 1,
          orientation: inst.orientation,
          globalCamera: this.opts.globalCamera,
        }
      }
      const b = inst.bounds
      if (!b) {
        return {
          leftTopWidthHeight: [...full],
          axCorSag: 4,
          volumeId: inst.volumeId,
        }
      }
      // Share the bounds→pixel projection with NVViewGPU/NVViewGL so that
      // pan/zoom stays consistent across the renderer and the tile rects.
      const rect = computeBoundsPixelRect(canvas, b)
      return {
        leftTopWidthHeight: [rect.left, rect.top, rect.width, rect.height],
        axCorSag: 4,
        volumeId: inst.volumeId,
      }
    })
    this.view.screenSlices = tiles
  }

  /**
   * Register an NVSlide to render as a textured plane in the 3D render view,
   * laid into the loaded volume's world (mm) space. `pixelToWorld` maps slide
   * base pixels -> world mm (build one with `axialPlaneTransform` for an
   * axis-aligned plane). By default the pyramid level is chosen per-frame from
   * the camera distance (`resolveSlidePlaneTiles`) so the plane sharpens as you
   * zoom in; pass `levelIndex` to pin a fixed level. Tiles stream via NVSlide's
   * cache and the view redraws on its `change` event. Call `clearSlidePlane()`.
   * With `isRulerVisible` and no 2D tile, the scale ruler draws on the render
   * tile at its (orthographic) world-mm scale.
   * Caller-supplied slides remain caller-owned. Slides created by
   * `loadDocument` are viewer-owned and disposed when cleared or replaced.
   */
  setSlidePlane(
    slide: NVSlide,
    opts: {
      pixelToWorld: readonly number[]
      levelIndex?: number
      isNearestInterpolation?: boolean
    },
  ): void {
    this._slidePlaneGen++
    const levels = slide.manifest.levels
    if (levels.length === 0) return
    const pinnedLevel = opts.levelIndex
    const levelIndex =
      pinnedLevel !== undefined &&
      (!Number.isInteger(pinnedLevel) ||
        !levels.some((level) => level.index === pinnedLevel))
        ? undefined
        : pinnedLevel
    if (pinnedLevel !== undefined && levelIndex === undefined) {
      log.warn(`setSlidePlane: unknown level index ${pinnedLevel}`)
    }
    const state: SlidePlaneState = {
      slide,
      pixelToWorld: [...opts.pixelToWorld],
      levelIndex,
      isNearestInterpolation: opts.isNearestInterpolation,
    }
    // The plane's request owners stream its tiles from the first frame.
    if (this._slidePlane) releaseSlidePlane(this._slidePlane)
    this._slidePlane = state
    // A fresh plane registration drops any prior slide drawing (it was sized
    // and positioned for the old plane); the caller re-runs createSlideDrawing.
    this._slideDrawing = null
    this._slideLastRasterPt = null
    this._slideVector = new SlideVectorLayer()
    if (this.view) this.view.slidePlane = state
    // Redraw as tiles stream in.
    if (this._slidePlaneSlide && this._slidePlaneOnChange) {
      this._slidePlaneSlide.removeEventListener(
        'change',
        this._slidePlaneOnChange,
      )
    }
    if (this._slidePlaneSlide !== slide) {
      if (this._ownsSlidePlane) this._slidePlaneSlide?.dispose()
      this._ownsSlidePlane = false
    }
    this._slidePlaneSlide = slide
    this._slidePlaneOnChange = (): void => {
      this.drawScene()
      // A tile that lands under the crosshair re-emits locationChange, once per
      // change of samples (about once per level), never per tile.
      const now = this.slideSampleAt()?.samples ?? null
      if (!sameSlideSamples(now, this._slideLocationSamples))
        this.createOnLocationChange()
    }
    slide.addEventListener('change', this._slidePlaneOnChange)
    // A swapped slide reads differently at the same crosshair.
    this.createOnLocationChange()
    this.drawScene()
  }

  /**
   * Pin the slide plane's pyramid level (0 = finest), or return to the
   * camera-driven choice with undefined. Mutates the registered plane in
   * place, so — unlike re-calling {@link setSlidePlane} — the slide drawing
   * and vector annotations survive the change. No-op without a plane.
   */
  setSlidePlaneLevel(levelIndex?: number): void {
    if (!this._slidePlane) return
    if (
      levelIndex !== undefined &&
      (!Number.isInteger(levelIndex) ||
        !this._slidePlane.slide.manifest.levels.some(
          (level) => level.index === levelIndex,
        ))
    ) {
      log.warn(`setSlidePlaneLevel: unknown level index ${levelIndex}`)
      return
    }
    this._slidePlane.levelIndex = levelIndex
    this.drawScene()
  }

  /** Sample the slide plane nearest-neighbour (true) or linear. No-op without a plane. */
  setSlidePlaneInterpolation(isNearest: boolean): void {
    if (!this._slidePlane) return
    this._slidePlane.isNearestInterpolation = isNearest
    this.drawScene()
  }

  /** The slide plane's focal plane and time point, or null without a plane. */
  get slidePlaneIndex(): NVSlidePlaneIndex | null {
    return this._slidePlane?.slide.planeIndex ?? null
  }

  /** How many focal planes and time points the slide plane has, or null without a plane. */
  get slidePlanes(): NVSlidePlaneIndex | null {
    const p = this._slidePlane?.slide.planes
    return p ? { z: p.z, t: p.t } : null
  }

  /**
   * Show focal plane `z`, time point `t` of the slide plane (`NVSlide.setPlaneIndex`):
   * the old plane stays on screen until the new one is ready. Resolves false
   * when a newer call superseded it or there is no plane; rejects on failure.
   */
  setSlidePlaneIndex(index: NVSlidePlaneIndex): Promise<boolean> {
    return (
      this._slidePlane?.slide.setPlaneIndex(index) ?? Promise.resolve(false)
    )
  }

  /** The slide plane's channels (see `NVSlide.channels`), or null without a plane. */
  get slideChannels(): readonly Readonly<NVChannel>[] | null {
    return this._slidePlane?.slide.channels ?? null
  }

  /**
   * Update a slide plane channel (see `NVSlide.setChannel`, which throws a
   * RangeError for a bad index, colormap or window). The slide's `change`
   * event redraws. No-op without a plane.
   */
  setSlideChannel(index: number, update: Partial<NVChannel>): void {
    this._slidePlane?.slide.setChannel(index, update)
  }

  /** How the slide plane's channels blend (see `NVSlide.channelBlend`), or null without a plane. */
  get slideChannelBlend(): NVSlideChannelBlend | null {
    return this._slidePlane?.slide.channelBlend ?? null
  }

  /** Set {@link slideChannelBlend}; ignored on an RGB slide. No-op without a plane. */
  setSlideChannelBlend(blend: NVSlideChannelBlend): void {
    this._slidePlane?.slide.setChannelBlend(blend)
  }

  /** Whether the slide plane applies its ICC colour management (see `NVSlide.colorManagement`), or null without a plane. */
  get slideColorManagement(): boolean | null {
    return this._slidePlane?.slide.colorManagement ?? null
  }

  /** Set {@link slideColorManagement}; redraws only. No-op without a plane. */
  setSlideColorManagement(on: boolean): void {
    if (this._slidePlane) this._slidePlane.slide.colorManagement = on
  }

  /** Remove a slide plane registered with {@link setSlidePlane}. */
  clearSlidePlane(): void {
    this._slidePlaneGen++
    if (this._slidePlaneSlide && this._slidePlaneOnChange) {
      this._slidePlaneSlide.removeEventListener(
        'change',
        this._slidePlaneOnChange,
      )
    }
    if (this._slidePlane) releaseSlidePlane(this._slidePlane)
    if (this._ownsSlidePlane) this._slidePlaneSlide?.dispose()
    this._ownsSlidePlane = false
    this._slidePlaneSlide = null
    this._slidePlaneOnChange = null
    this._slidePlane = null
    this._slideDrawing = null
    this._slideVector = null
    this._slideLastRasterPt = null
    if (this.view) this.view.slidePlane = null
    if (this._destroyed) return
    // Listeners drop the readout of the removed slide.
    if (this._slideLocationSamples) this.createOnLocationChange()
    this.drawScene()
  }

  /**
   * @internal Re-push the registered slide plane (and its annotation) to a
   * freshly (re)created view — called from the view-lifecycle recreate paths
   * so a backend switch / reinitialize doesn't drop the slide.
   */
  restoreSlidePlaneView(): void {
    if (this.view) this.view.slidePlane = this._slidePlane
  }

  /**
   * Create a drawing surface in *slide* space for the registered slide plane.
   * The annotation is a label raster covering the whole slide (sized to the
   * slide aspect, long edge capped at `maxRaster`, default 4096, and at most
   * 4096 x 4096 pixels in total so a saved drawing always loads) and is painted
   * with the existing pen tools (slideDrawAt / slideDrawUndo reuse drawPoint,
   * drawLine and the RLE undo stack), so it stays in slide coordinates and is
   * compatible with the volume drawing functions. Requires {@link setSlidePlane}.
   */
  createSlideDrawing(opts?: { maxRaster?: number }): void {
    const sp = this._slidePlane
    if (!sp) {
      log.warn('createSlideDrawing: no slide plane registered')
      return
    }
    const [w, h] = slideDrawingSize(
      sp.slide.manifest.width,
      sp.slide.manifest.height,
      opts?.maxRaster ?? 4096,
    )
    this._attachSlideDrawing(new SlideDrawing(w, h))
  }

  // Wire a SlideDrawing into the active plane: build its annotation overlay
  // (one quad over the slide extent) and refresh. Shared by createSlideDrawing
  // and document restore.
  private _attachSlideDrawing(drawing: SlideDrawing): void {
    const sp = this._slidePlane
    if (!sp) return
    this._slideDrawing = drawing
    this._slideLastRasterPt = null
    sp.annotation = {
      corners: slideExtentCorners(
        sp.pixelToWorld,
        sp.slide.manifest.width,
        sp.slide.manifest.height,
      ),
      rgba: new Uint8Array(drawing.width * drawing.height * 4),
      width: drawing.width,
      height: drawing.height,
      version: 0,
    }
    this._refreshSlideAnnotation()
  }

  /**
   * The slide plane's samples at base pixel `x`, `y` (cache only, as
   * `NVSlide.sampleAt`), or, with no point given, at the crosshair projected
   * onto the plane. Null without a plane, or with the crosshair off it.
   * Throws when only one of `x`, `y` is given.
   */
  slideSampleAt(x?: number, y?: number): NiiVueLocationSlide | null {
    const p = this._slideSamplePoint(x, y)
    return p && this._slideLocation(p, p.slide.sampleAt(p.x, p.y))
  }

  /** {@link slideSampleAt}, fetching the level-0 tile first (`NVSlide.loadSampleAt`). */
  async loadSlideSampleAt(
    x?: number,
    y?: number,
  ): Promise<NiiVueLocationSlide | null> {
    const p = this._slideSamplePoint(x, y)
    return p && this._slideLocation(p, await p.slide.loadSampleAt(p.x, p.y))
  }

  private _slideSamplePoint(x?: number, y?: number) {
    if ((x === undefined) !== (y === undefined))
      throw new Error('slideSampleAt: give both x and y, or neither')
    const sp = this._slidePlane
    if (!sp) return null
    const p =
      x === undefined || y === undefined
        ? worldToSlidePixel(
            sp,
            this.model.scene2mm(this.model.scene.crosshairPos),
          )
        : { x, y }
    return p && { slide: sp.slide, x: p.x, y: p.y }
  }

  private _slideLocation(
    p: { slide: NVSlide; x: number; y: number },
    samples: NVSlideSample[],
  ): NiiVueLocationSlide {
    return { id: p.slide.id, name: p.slide.name, x: p.x, y: p.y, samples }
  }

  /** Map a canvas CSS pixel to slide base-pixel coords, or null off-plane. */
  slidePlanePick(cssX: number, cssY: number): { x: number; y: number } | null {
    if (!this._slidePlane) return null
    const dpr = this.effectiveDevicePixelRatio
    return pickSlidePixel(this._slidePlane, cssX * dpr, cssY * dpr)
  }

  // Map slide base-pixel -> annotation raster pixel.
  private _slideToRaster(p: { x: number; y: number }): [number, number] | null {
    const sp = this._slidePlane
    const dr = this._slideDrawing
    if (!sp || !dr) return null
    return [
      (p.x / sp.slide.manifest.width) * dr.width,
      (p.y / sp.slide.manifest.height) * dr.height,
    ]
  }

  /** Active slide drawing tool. */
  get slideTool(): SlideDrawTool {
    return this._slideTool
  }
  set slideTool(tool: SlideDrawTool) {
    this._slideTool = tool
  }

  /** Magic-wand color tolerance (Euclidean RGB distance). */
  get slideWandTolerance(): number {
    return this._slideWandTolerance
  }
  set slideWandTolerance(v: number) {
    this._slideWandTolerance = Math.max(1, v)
  }

  /**
   * Draw on the slide at a canvas CSS pixel with the active {@link slideTool}.
   * `begin` starts a stroke (pen/eraser/filled), a single action (bucket/wand),
   * or a new polygon (vector); subsequent calls extend it. Call slideDrawEnd on
   * pointer-up. Returns false if the point misses the slide. Uses the model's
   * pen value/size (eraser = penValue 0).
   */
  slideDrawAt(cssX: number, cssY: number, begin: boolean): boolean {
    const dr = this._slideDrawing
    if (!dr) return false
    const tool = this._slideTool
    const hit = this.slidePlanePick(cssX, cssY)
    if (!hit) return false
    // Vector annotations are stored in slide coords (resolution-independent).
    if (tool === 'vector') {
      if (begin) this._slideVecPts = []
      this._slideVecPts.push([hit.x, hit.y])
      return true
    }
    const raster = this._slideToRaster(hit)
    if (!raster) return false
    const rx = Math.round(raster[0])
    const ry = Math.round(raster[1])
    const penValue = this.model.draw.penValue
    const penSize = this.model.draw.penSize
    const penShape = this.model.draw.penShape
    const overwrite = this.model.draw.isFillOverwriting
    if (begin) dr.beginStroke() // snapshot for undo (all raster tools)
    if (tool === 'bucket') {
      if (begin) dr.bucketFill(rx, ry, penValue)
    } else if (tool === 'wand') {
      if (begin) {
        const ref = this._buildSlideWandReference()
        if (ref)
          dr.magicWand(
            ref,
            rx,
            ry,
            this._slideWandTolerance,
            penValue,
            overwrite,
          )
      }
    } else {
      // pen / eraser / filled
      const pv = tool === 'eraser' ? 0 : penValue
      if (begin) {
        dr.point(rx, ry, pv, penSize, overwrite, penShape)
        if (tool === 'filled') this._slideFillPts = [[rx, ry]]
      } else if (this._slideLastRasterPt) {
        const [px, py] = this._slideLastRasterPt
        dr.line(px, py, rx, ry, pv, penSize, overwrite, penShape)
        if (tool === 'filled') this._slideFillPts.push([rx, ry])
      } else {
        dr.point(rx, ry, pv, penSize, overwrite, penShape)
        if (tool === 'filled') this._slideFillPts.push([rx, ry])
      }
      this._slideLastRasterPt = [rx, ry]
    }
    this._refreshSlideAnnotation()
    this._emitDrawingChanged('stroke')
    return true
  }

  /** End the current slide stroke; commits filled-pen / vector polygons. */
  slideDrawEnd(): void {
    const dr = this._slideDrawing
    if (dr && this._slideTool === 'filled' && this._slideFillPts.length >= 2) {
      dr.fillPen(
        this._slideFillPts,
        this.model.draw.penValue,
        this.model.draw.isFillOverwriting,
      )
      this._refreshSlideAnnotation()
      this._emitDrawingChanged('stroke')
    }
    if (
      this._slideTool === 'vector' &&
      this._slideVecPts.length >= 3 &&
      this._slideVector
    ) {
      this._slideVector.addPolygon(this._slideVecPts, this._slideVectorColor())
      this._refreshSlideAnnotation()
    }
    this._slideLastRasterPt = null
    this._slideFillPts = []
    this._slideVecPts = []
  }

  /** Undo the last slide action (vector tool removes the last polygon). */
  slideDrawUndo(): void {
    if (this._slideTool === 'vector') {
      if (this._slideVector?.removeLast()) this._refreshSlideAnnotation()
      return
    }
    if (this._slideDrawing?.undo()) this._refreshSlideAnnotation()
  }

  // CSS hex for a drawing label from the active draw colormap, or null when the
  // label is 0 / out of range / fully transparent (so callers can skip it).
  private _drawLabelColor(label: number): string | null {
    // Guard against 0 and a non-finite label (e.g. an out-of-range bitmap read):
    // the LUT-index bound checks are all false for NaN, so `lut[NaN]` would be
    // undefined and `.toString(16)` would throw.
    if (!Number.isFinite(label) || label === 0) return null
    const { lut, min = 0 } = drawingLut(this, this.model.draw.colormap)
    const i = (label - min) * 4
    if (i < 0 || i + 3 >= lut.length) return null
    if (lut[i + 3] === 0) return null // transparent label
    const hex = (n: number): string => n.toString(16).padStart(2, '0')
    return `#${hex(lut[i])}${hex(lut[i + 1])}${hex(lut[i + 2])}`
  }

  // CSS hex for the current pen label (vector stroke color); falls back to red.
  private _slideVectorColor(): string {
    return this._drawLabelColor(this.model.draw.penValue) ?? '#e62d37'
  }

  /**
   * Serialize one slice of the voxel drawing to a standalone SVG string
   * (run-length `<rect>`s per label color, sized in voxels). `sliceType` selects
   * the plane (AXIAL/CORONAL/SAGITTAL); it defaults to the current single-slice
   * view, or AXIAL for render/multiplanar/none. `sliceIndex` defaults to the
   * crosshair voxel on that axis. Returns null when no drawing is open.
   */
  drawingToSVG(sliceType?: number, sliceIndex?: number): string | null {
    if (!this.model.drawingVolume) return null
    const bgVol = this.model.getVolumes()[0]
    const dims = bgVol?.dimsRAS
    if (!dims) return null
    const type = sliceType ?? this.model.layout.sliceType
    // Depth axis: sliceTypeDim gives 2/1/0 for AXIAL/CORONAL/SAGITTAL; anything
    // else (render, multiplanar, none) has no single plane, so default to axial.
    const sliceAxis =
      type === SLICE_TYPE.AXIAL ||
      type === SLICE_TYPE.CORONAL ||
      type === SLICE_TYPE.SAGITTAL
        ? sliceTypeDim(type)
        : 2
    let index = sliceIndex
    if (index === undefined) {
      const mm = this.model.scene2mm(this.model.scene.crosshairPos)
      const vox = NVTransforms.mm2vox(bgVol, mm)
      index = Math.round(vox[sliceAxis])
    }
    return drawingSliceToSVG({
      bitmap: getDrawingBitmap(this.model.drawingVolume),
      dims: dims as number[],
      sliceAxis,
      sliceIndex: index,
      colorForLabel: (label) => this._drawLabelColor(label),
    })
  }

  // Composite the slide's most-detailed level that fits the raster into an RGBA
  // color reference (raster resolution) for the magic wand. Whatever is cached
  // is used; tiles are requested so a later wand click is sharper.
  private _buildSlideWandReference(): Uint8ClampedArray | null {
    const sp = this._slidePlane
    const dr = this._slideDrawing
    if (!sp || !dr || typeof OffscreenCanvas === 'undefined') return null
    const levels = sp.slide.manifest.levels
    let level = levels[levels.length - 1]
    for (const lv of levels) {
      if (lv.width <= dr.width && lv.width > level.width) level = lv
    }
    if (!level) return null
    const oc = new OffscreenCanvas(dr.width, dr.height)
    const ctx = oc.getContext('2d')
    if (!ctx) return null
    // Requests the level's missing tiles; scalar tiles are composited on the CPU.
    const bmp = sp.slide.thumbnailBitmap(level, Math.max(dr.width, dr.height))
    if (bmp) ctx.drawImage(bmp, 0, 0, dr.width, dr.height)
    return ctx.getImageData(0, 0, dr.width, dr.height).data
  }

  /** Clear all slide annotation pixels. */
  clearSlideDrawing(): void {
    if (!this._slideDrawing) return
    this._slideDrawing.clear()
    this._refreshSlideAnnotation()
  }

  /** Vector annotation layer for the registered slide plane (slide-pixel coords). */
  get slideVector(): SlideVectorLayer | null {
    return this._slideVector
  }

  /** Rebuild the slide annotation overlay (raster + vector) and redraw. Call
   * after mutating `slideVector`. */
  refreshSlideAnnotation(): void {
    this._refreshSlideAnnotation()
  }

  // Rebuild the annotation RGBA from the slide raster (via the draw LUT), then
  // composite the vector polygons on top, bump its version, and redraw.
  private _refreshSlideAnnotation(): void {
    const sp = this._slidePlane
    const dr = this._slideDrawing
    if (!sp?.annotation || !dr) return
    const lut = drawingLut(this, this.model.draw.colormap)
    const rgba = drawingBitmapToRGBA(
      dr.img,
      lut.lut,
      lut.min ?? 0,
      this.model.draw.opacity,
    )
    sp.annotation.rgba = this._compositeSlideVectors(rgba, dr.width, dr.height)
    sp.annotation.version++
    this.drawScene()
  }

  // Stroke the vector polygons (slide-pixel coords) over the label RGBA at raster
  // resolution, so both raster and vector annotations share the one plane overlay.
  private _compositeSlideVectors(
    rgba: Uint8Array,
    w: number,
    h: number,
  ): Uint8Array {
    const sp = this._slidePlane
    const vec = this._slideVector
    if (
      !sp ||
      !vec ||
      vec.shapes.length === 0 ||
      typeof OffscreenCanvas === 'undefined'
    ) {
      return rgba
    }
    const oc = new OffscreenCanvas(w, h)
    const ctx = oc.getContext('2d')
    if (!ctx) return rgba
    const sw = sp.slide.manifest.width || 1
    const sh = sp.slide.manifest.height || 1
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0)
    for (const s of vec.shapes) {
      if (s.points.length < 2) continue
      ctx.beginPath()
      s.points.forEach(([x, y], i) => {
        const rx = (x / sw) * w
        const ry = (y / sh) * h
        if (i === 0) ctx.moveTo(rx, ry)
        else ctx.lineTo(rx, ry)
      })
      if (s.kind === 'polygon') ctx.closePath()
      ctx.lineWidth = Math.max(1, (s.strokeWidth / sw) * w)
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.strokeStyle = s.color
      ctx.stroke()
    }
    return new Uint8Array(ctx.getImageData(0, 0, w, h).data)
  }

  /**
   * Point the current view's controller hooks (UIKit overlay, GPU-context
   * recovery, chunk-streaming observer) at this controller. The view lifecycle
   * calls this the moment a view is published (attach, and every recreate
   * path), BEFORE the `resize()` that draws its first frame: a preloaded
   * chunked volume streams from that very first frame, and every frame after
   * it is self-driven (`view.render()`, not `drawScene()`), so a hook wired
   * only from `drawScene` would miss the whole episode. `drawScene` re-wires
   * on every controller-driven frame as well, which is harmless.
   *
   * Wiring the chunk-streaming observer onto a NEW view instance first resets
   * the emitter, so a mid-stream recreation cannot carry the old view's busy
   * episode into the new one; the old view's own hook is detached by its
   * `destroy()`.
   */
  _wireViewHooks(): void {
    const view = this.view
    if (!view) return
    view.overlayDraw =
      this._overlayRenderers.length > 0 ? this._dispatchOverlay : null
    view.onContextLost = this._onGpuContextLost
    if (view !== this._chunkStreamWiredView) {
      this._chunkStreamEmitter.reset()
      this._chunkStreamWiredView = view
    }
    view.onChunkStream = this._onChunkStream
    view.onStackBlendMissing = this._onStackBlendMissing
  }

  /** Drop the chunk-stream wiring of a view being torn down. */
  _unwireViewHooks(): void {
    this._chunkStreamEmitter.reset()
    this._chunkStreamWiredView = null
  }

  drawScene(needsSync = true): void {
    if (needsSync) this._syncDirty = true
    if (!this.framePending) {
      this.framePending = true
      this._rafId = requestAnimationFrame(() => {
        this._rafId = null
        this.framePending = false
        this._renderNow()
      })
    }
  }

  // One controller-driven frame, also run synchronously by canvas capture.
  // False when the view drew nothing.
  private _renderNow(): boolean {
    if (this._drawingDirty) {
      this._drawingDirty = false
      this._flushDrawing()
    }
    this._sync()
    if (this.view) {
      // Re-wire the view hooks every controller-driven frame so a change
      // in what they should point at (an overlay renderer registered or
      // removed) is picked up. Self-driven frames (streaming/fade) keep the
      // last-set values on the same view instance.
      this._wireViewHooks()
      return this.view.render()
    }
    return false
  }

  /**
   * Register a privileged overlay renderer (e.g. a @niivue/uikit widget). It is
   * called at the end of every frame, on whichever backend is live, to draw into
   * the same frame in screen space. Returns an unsubscribe function; you may also
   * call {@link unregisterOverlayRenderer}. See view/NVOverlayHook.ts.
   */
  registerOverlayRenderer(renderer: OverlayRenderer): () => void {
    if (!this._overlayRenderers.includes(renderer)) {
      this._overlayRenderers.push(renderer)
    }
    this.drawScene()
    return () => this.unregisterOverlayRenderer(renderer)
  }

  /** Remove a previously registered overlay renderer. */
  unregisterOverlayRenderer(renderer: OverlayRenderer): void {
    const i = this._overlayRenderers.indexOf(renderer)
    if (i < 0) return
    this._overlayRenderers.splice(i, 1)
    if (this._overlayRenderers.length === 0 && this.view) {
      this.view.overlayDraw = null
    }
    this.drawScene()
  }

  /**
   * Automatic recovery from a lost GPU context (WebGL2 'webglcontextrestored',
   * or a WebGPU device-lost that isn't our own teardown). Everything the view
   * owned died with the context, so the view is rebuilt wholesale; volumes and
   * meshes live on the model and re-upload, and a streamed volume re-plans from
   * its `chunkPlan` on the next frame.
   *
   * Capped: if the cause is that this scene simply does not fit in VRAM, an
   * uncapped retry would loop lose -> rebuild -> lose forever. After the cap we
   * leave the message up and stop.
   */
  private _onGpuContextLost = (): void => {
    if (this._destroyed) return
    // The canvas is captured now because recreateView swaps in a fresh one, and
    // the overlay is keyed by the canvas it was shown for.
    const canvas = this.canvas
    if (this._contextLossRecoveries >= MAX_CONTEXT_LOSS_RECOVERIES) {
      log.error(
        `GPU context lost ${this._contextLossRecoveries} times; not rebuilding again.`,
      )
      if (canvas) showCanvasMessage(canvas, GRAPHICS_LOST_MESSAGE)
      return
    }
    this._contextLossRecoveries += 1
    if (canvas) showCanvasMessage(canvas, GRAPHICS_RECOVERING_MESSAGE)
    void this._recreateView()
      .then(() => {
        if (canvas) clearCanvasMessage(canvas)
        if (this.canvas && this.canvas !== canvas) {
          clearCanvasMessage(this.canvas)
        }
        this.drawScene()
      })
      .catch((e) => {
        log.error(`Failed to rebuild the view after a GPU context loss: ${e}`)
        if (canvas) showCanvasMessage(canvas, GRAPHICS_LOST_MESSAGE)
      })
  }

  /** Stable dispatcher fanned out to every registered overlay renderer. */
  private _dispatchOverlay = (frame: OverlayFrame): void => {
    for (const renderer of this._overlayRenderers) {
      renderer.drawOverlay(frame)
    }
  }

  /** Every registered colormap name, both kinds. */
  get colormaps(): string[] {
    return NVCmaps.colormapNames()
  }

  /**
   * Registered colormap names, sorted; `kind` narrows to continuous ramps or
   * label tables (a colormap with a `labels` array).
   */
  colormapNames(kind?: NVCmaps.ColormapKind): string[] {
    return NVCmaps.colormapNames(kind)
  }

  /**
   * Case-insensitive existence check for a registered colormap. Accepts
   * whatever casing the caller has on hand (e.g. a lowercased `<select>`
   * value) and compares against the canonical stored name. Prefer this
   * over `nv1.colormaps.includes(...)` — it handles the first-letter
   * canonicalization that `addColormap` and the filesystem auto-loader
   * apply internally.
   */
  hasColormap(name: string): boolean {
    if (!name) return false
    const canonical = name.charAt(0).toUpperCase() + name.slice(1)
    return NVCmaps.lookupColorMap(canonical) !== null
  }

  /**
   * The display window a colormap brings with it (the `ct_*` maps, e.g.
   * `ct_bones` 180..600), or null. A load naming the colormap, and `setVolume`
   * when the colormap changes, fill a bound left out from it.
   */
  colormapWindow(name: string): [number, number] | null {
    return NVCmaps.colormapWindow(name)
  }

  get meshExtensions(): string[] {
    return NVMesh.meshExtensions()
  }

  get meshWriteExtensions(): string[] {
    return NVMesh.meshWriteExtensions()
  }

  async saveMesh(
    meshIndex: number,
    filename = 'mesh.mz3',
    options?: WriteOptions,
  ): Promise<void> {
    const meshes = this.model.getMeshes()
    if (!this._checkBounds(meshes, meshIndex, 'Mesh')) return
    const ext = NVLoader.getFileExt(filename)
    const mesh = meshes[meshIndex]
    const scale = NVMesh.unitMM(mesh.spatialUnit)
    const buffer = await NVMesh.writeMesh(
      ext,
      scale === 1 ? mesh.positions : mesh.positions.map((v) => v / scale),
      mesh.indices,
      options,
    )
    NVDocument.downloadBlob(
      new Blob([buffer], { type: 'application/octet-stream' }),
      filename,
    )
  }

  /**
   * The drawn canvas as pixels: the region this instance draws (its `bounds`
   * under the canvas viewport), top-left origin, device pixels. Synchronous:
   * renders a frame and copies it in the same task, which is what makes it
   * work on WebGPU and on WebGL2 without `preserveDrawingBuffer`. It shows
   * whatever is resident now, so wait for streaming or GPU uploads first
   * (`whenChunkStreamSettles`, `whenUpdatesSettle`). Null without a canvas or
   * view, after `destroy()`, when the view cannot draw a frame now (busy, GPU
   * context lost, canvas detached), or for a rect panned off-canvas.
   * Do not call it from an overlay renderer: it draws a frame, which calls the
   * overlay again.
   */
  getCanvasImage(): ImageData | null {
    const ctx = this._captureCanvas()
    return ctx?.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height) ?? null
  }

  // Render now and copy this instance's drawn rect into a 2D canvas, in one
  // task. Null when no frame can be drawn, rather than a blank image.
  private _captureCanvas(): CanvasRenderingContext2D | null {
    const view = this.view
    // The canvas would otherwise still hold an older frame (WebGPU skips a
    // detached canvas, and both backends skip while busy or lost).
    if (!this.canvas || !view || this._destroyed || !this._renderNow()) {
      log.warn('canvas capture: no view ready to draw')
      return null
    }

    // The view's rect already applies bounds and the canvas viewport; clip it.
    const { width: cw, height: ch } = this.canvas
    const sx = Math.max(0, view.boundsOffsetX)
    const sy = Math.max(0, view.boundsOffsetY)
    const sw = Math.min(cw, view.boundsOffsetX + view.boundsWidth) - sx
    const sh = Math.min(ch, view.boundsOffsetY + view.boundsHeight) - sy
    if (sw <= 0 || sh <= 0) return null

    const exportCanvas = document.createElement('canvas')
    exportCanvas.width = sw
    exportCanvas.height = sh
    const context = exportCanvas.getContext('2d')
    if (!context) {
      log.warn('canvas capture: failed to create 2D context')
      return null
    }
    context.drawImage(this.canvas, sx, sy, sw, sh, 0, 0, sw, sh)
    return context
  }

  async saveBitmap(
    filename = 'myBitmap.png',
    quality = 0.92,
  ): Promise<boolean> {
    if (this._updating || this.view?.ensureStackBlends?.() === false)
      await this.whenUpdatesSettle()
    const exportCanvas = this._captureCanvas()?.canvas
    if (!exportCanvas) return false

    let outputName = filename.trim() || 'myBitmap.png'
    const lowerName = outputName.toLowerCase()
    let mimeType = 'image/png'
    if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
      mimeType = 'image/jpeg'
    } else if (!lowerName.endsWith('.png')) {
      outputName += '.png'
    }

    const jpgQuality = Math.max(0, Math.min(1, quality))
    const blob = await new Promise<Blob | null>((resolve) => {
      exportCanvas.toBlob(
        resolve,
        mimeType,
        mimeType === 'image/jpeg' ? jpgQuality : undefined,
      )
    })

    if (!blob) {
      log.warn('saveBitmap: failed to generate image blob')
      return false
    }

    NVDocument.downloadBlob(blob, outputName)
    return true
  }

  /**
   * Copy this view as a PNG and, in Chromium, as a scene a NiiVue canvas
   * pastes. The scene links unedited volumes and meshes fetched from a URL
   * (written in full, query token included), embeds the rest, and is left out
   * over 64 MB. Call from a user gesture. Resolves false with no clipboard or
   * frame; rejects when the browser refuses the write.
   * @example canvas.addEventListener('dblclick', () => nv1.copyToClipboard())
   */
  async copyToClipboard(): Promise<boolean> {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write)
      return false
    const exportCanvas = this._captureCanvas()?.canvas
    if (!exportCanvas) return false
    // Blob promises, not blobs: awaiting before write() spends the user gesture.
    const items: Record<string, Promise<Blob>> = {
      'image/png': new Promise((resolve, reject) =>
        exportCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))),
          'image/png',
        ),
      ),
    }
    // Link an unedited volume or mesh to the absolute URL it was fetched from;
    // one url shared by entries from different sources embeds.
    const links = new Map<string, string | null>()
    const mark = (key: string, href: string | undefined) =>
      links.set(
        key,
        links.has(key) && links.get(key) !== href ? null : (href ?? null),
      )
    const vols = this.model.getVolumes()
    for (const v of vols)
      if (v.url) mark(`volume:${v.url}`, v._edited ? undefined : v._fetchedUrl)
    for (const m of this.model.meshes)
      if (m.url) mark(`mesh:${m.url}`, m._edited ? undefined : m._fetchedUrl)
    const linkUrl = (url: string, kind: 'volume' | 'mesh') =>
      links.get(`${kind}:${url}`) ?? null
    const cap = 64 * 1024 * 1024
    // A streamed volume needs its source to restore: a pasted scene would lose it.
    if (
      ClipboardItem.supports?.(CLIPBOARD_SCENE_TYPE) &&
      !vols.some(isTransientStreamedVolume)
    ) {
      let scene: Uint8Array | null = null
      try {
        scene = this.serializeDocument({
          linkData: true,
          linkUrl,
          maxBytes: cap,
        })
      } catch (err) {
        log.debug('copyToClipboard: scene left out', err)
      }
      if (scene && scene.byteLength <= cap)
        items[CLIPBOARD_SCENE_TYPE] = NVGz.compress(scene).then(
          // Chromium rejects the whole item when a blob's type differs from its key.
          (gz) =>
            new Blob([gz as Uint8Array<ArrayBuffer>], {
              type: CLIPBOARD_SCENE_TYPE,
            }),
        )
    }
    await navigator.clipboard.write([new ClipboardItem(items)])
    return true
  }

  /**
   * Paste a scene copied by {@link copyToClipboard} (replacing this one), else
   * load `files` (a paste event's `clipboardData.files`) as a drop does,
   * skipping the browser's copied `image.png`. May prompt for clipboard access.
   */
  async pasteFromClipboard(files: readonly File[] = []): Promise<void> {
    const seq = ++this._sceneSeq
    let blob: Blob | undefined
    try {
      if (ClipboardItem.supports?.(CLIPBOARD_SCENE_TYPE))
        for (const item of await navigator.clipboard.read())
          if (item.types.includes(CLIPBOARD_SCENE_TYPE)) {
            blob = await item.getType(CLIPBOARD_SCENE_TYPE)
            break
          }
    } catch (err) {
      // No clipboard API or permission denied: the files need neither.
      log.debug('pasteFromClipboard: no clipboard scene', err)
    }
    // A later paste or document, or destroy(), overtook a slow clipboard read.
    if (seq !== this._sceneSeq) return
    if (blob) return this.loadDocument(new File([blob], 'clipboard.nvd'))
    // shortcut: a file manager PNG named image.png is skipped too; paste by drop then.
    const data = files.filter(
      (f) => !(f.name === 'image.png' && f.type === 'image/png'),
    )
    if (data.length > 0) await this.loadFiles(data)
  }

  get volumeWriteExtensions(): string[] {
    return NVVolume.volumeWriteExtensions()
  }

  /**
   * Save voxel-based image to disk. A 4D volume that is partly loaded saves only
   * the frames it holds: load its deferred frames first to save them all.
   *
   * @param options - configuration object with the following fields:
   *   - `filename`: name of the NIfTI image to create. If empty, returns data only.
   *   - `isSaveDrawing`: whether to save the drawing layer or the background image
   *   - `volumeByIndex`: which image layer to save (0 for background)
   * @returns `true` if successful when writing to disk, or a `Uint8Array` if exported as binary data
   *
   * @example
   * niivue.saveVolume({ filename: "myimage.nii.gz", isSaveDrawing: true });
   * niivue.saveVolume({ filename: "myimage.nii" });
   */
  async saveVolume(
    options: SaveVolumeOptions = {},
  ): Promise<boolean | Uint8Array> {
    const { filename = '', isSaveDrawing = false, volumeByIndex = 0 } = options
    const volumes = this.model.getVolumes()
    if (volumes.length === 0) {
      log.debug('No voxelwise image open')
      return false
    }
    if (!this._checkBounds(volumes, volumeByIndex, 'Volume')) return false
    // A drawing keeps its own grid when another volume becomes the background.
    const volume = isSaveDrawing
      ? this.model.drawingVolume
      : volumes[volumeByIndex]
    if (!volume) {
      log.debug('No drawing open')
      return false
    }
    const outName = filename || 'image.nii'
    // Readers ignore the affine of a NIfTI with both transform codes 0, so a
    // picture stored top row first would reopen upside down.
    const isDisplayOrder =
      !!volume.isOrientationUnknown && /\.nii(\.gz)?$/i.test(outName)
    let { hdr } = volume
    let imgBuffer: ArrayBuffer
    if (isSaveDrawing) {
      hdr = cloneNiftiHeader(hdr)
      hdr.datatypeCode = 2 // DT_UINT8
      hdr.numBitsPerVoxel = 8
      hdr.scl_slope = 1.0
      hdr.scl_inter = 0.0
      hdr.cal_max = 0
      hdr.cal_min = 0
      // The header is the background's: a drawing over an aseg must not
      // reload with FreeSurfer's names unless it was drawn with them, and
      // one drawn with them over an intensity image needs the label intent.
      hdr.intent_name = ''
      if (this.drawColormap.toLowerCase() === 'freesurfer') {
        hdr.intent_code = NiiIntentCode.NIFTI_INTENT_LABEL
        hdr.intent_name = 'freesurfer'
      }
      // The bitmap is in displayed (RAS) order.
      const bitmap = getDrawingBitmap(volume)
      // Copied: the bitmap can be a view of a larger buffer.
      imgBuffer = new Uint8Array(
        isDisplayOrder ? bitmap : reorientDrawingToNative(volume, bitmap),
      ).buffer
    } else {
      if (!volume.img) {
        log.debug('Volume has no image data')
        return false
      }
      // Convert TypedArray to ArrayBuffer (slice to avoid including header bytes)
      imgBuffer = (volume.img.buffer as ArrayBuffer).slice(
        volume.img.byteOffset,
        volume.img.byteOffset + volume.img.byteLength,
      )
      const { nFrame4D = 1, nTotalFrame4D = 1 } = volume
      if (nFrame4D < nTotalFrame4D) {
        log.warn(`saveVolume: saving ${nFrame4D} of ${nTotalFrame4D} frames`)
        hdr = cloneNiftiHeader(hdr, {
          dims: dimsForFrames(hdr.dims, nFrame4D),
        })
      }
      if (isDisplayOrder)
        imgBuffer = voxelsInDisplayOrder(
          volume,
          hdr.numBitsPerVoxel / 8,
          imgBuffer,
        )
    }
    if (isDisplayOrder) hdr = headerInDisplayOrder(volume, hdr)
    hdr = exportHeader(volume, hdr)
    const buffer = await NVVolume.writeVolume(outName, hdr, imgBuffer, {
      isOrientationUnknown: isDisplayOrder,
    })
    const outBytes = new Uint8Array(buffer)
    if (!filename) {
      return outBytes
    }
    NVDocument.downloadBlob(
      new Blob([buffer], { type: 'application/octet-stream' }),
      filename,
    )
    return true
  }

  get volumeExtensions(): string[] {
    return NVVolume.volumeExtensions()
  }

  get meshShaders() {
    if (!this.view || typeof this.view.getAvailableShaders !== 'function') {
      return []
    }
    return this.view.getAvailableShaders()
  }

  /**
   * Get list of available volume transform names.
   */
  get volumeTransforms(): string[] {
    return NVVolumeTransforms.transformNames()
  }

  /**
   * Namespace for volume transform operations.
   * Each transform takes an NVImage and returns a new NVImage.
   * Transforms are auto-discovered plugins — no hardcoded knowledge of specific transforms.
   */
  get volumeTransform(): Record<
    string,
    (volume: NVImage, options?: TransformOptions) => Promise<NVImage>
  > {
    const result: Record<
      string,
      (volume: NVImage, options?: TransformOptions) => Promise<NVImage>
    > = {}
    for (const name of NVVolumeTransforms.transformNames()) {
      result[name] = async (
        volume: NVImage,
        options?: TransformOptions,
      ): Promise<NVImage> => {
        if (!volume.hdr || !volume.img) {
          throw new Error('Volume must have hdr and img data')
        }
        const { hdr, img } = await NVVolumeTransforms.applyTransform(
          name,
          volume.hdr,
          volume.img,
          options,
        )
        const result = NVVolume.nii2volume(
          hdr,
          img,
          volume.name ? `${volume.name}_${name}` : name,
          Infinity,
          undefined,
          volume.isOrientationUnknown,
        )
        result.spatialUnit = volume.spatialUnit
        result._isUnitGuess = volume._isUnitGuess
        return result
      }
    }
    return result
  }

  /**
   * Get metadata for a specific volume transform (options, description, resultDefaults).
   */
  getVolumeTransformInfo(name: string): TransformInfo | undefined {
    return NVVolumeTransforms.getTransformInfo(name)
  }

  /**
   * Register an external volume transform at runtime.
   * External transforms manage their own Web Worker execution internally.
   */
  registerVolumeTransform(transform: VolumeTransform): void {
    NVVolumeTransforms.registerTransform(transform)
  }

  /**
   * Create an extension context for interacting with this NiiVue instance.
   *
   * The context provides a stable API surface for extensions: live data
   * accessors, event subscriptions (including high-level slice pointer events),
   * safe write-back actions, and coordinate transform utilities.
   *
   * Call `context.dispose()` when the extension is deactivated to remove all
   * event listeners registered through the context.
   *
   * Multiple contexts can coexist — each tracks its own subscriptions.
   */
  createExtensionContext(): NVExtensionContext {
    return new NVExtensionContext(this)
  }

  setDragMode(mode: string | number): void {
    if (typeof mode === 'string') {
      const map: Record<string, number> = {
        none: DRAG_MODE.none,
        contrast: DRAG_MODE.contrast,
        measurement: DRAG_MODE.measurement,
        pan: DRAG_MODE.pan,
        slicer3D: DRAG_MODE.slicer3D,
        callbackOnly: DRAG_MODE.callbackOnly,
        roiSelection: DRAG_MODE.roiSelection,
        angle: DRAG_MODE.angle,
        crosshair: DRAG_MODE.crosshair,
        windowing: DRAG_MODE.windowing,
        crosshairPan: DRAG_MODE.crosshairPan,
        slice: DRAG_MODE.slice,
      }
      const val = map[mode]
      if (val !== undefined) this.model.interaction.secondaryDragMode = val
      else log.warn(`Unknown drag mode: ${mode}`)
    } else {
      this.model.interaction.secondaryDragMode = mode
    }
  }

  /**
   * Store a finished annotation as the annotation tools do (undo step,
   * annotationChanged). For control/dragModes, which interactions imports.
   */
  _commitAnnotation(ann: VectorAnnotation): void {
    commitAnnotation(this, ann)
  }

  /** Drop a half-placed angle (its first arm and the following second arm). */
  _cancelAngle(): void {
    if (this._angleState === 'none') return
    this._angleState = 'none'
    this._angleArm = null
    if (this._activeDragMode === DRAG_MODE.angle)
      this._activeDragMode = DRAG_MODE.none
    this.model._dragOverlay = null
    if (this.model._annotationPreview === this._dragPreview)
      this.model._annotationPreview = null
    this._dragPreview = null
    this.drawScene()
  }

  // --- Broadcast / Sync API ---

  /**
   * Sync the scene controls (orientation, crosshair location, etc.) from one NiiVue instance to others.
   * A value is sent when it changes in this instance, not on every redraw, and a
   * value received from a peer is not sent back.
   * @param targets - the other NiiVue instance(s) to broadcast to, or omit to clear sync
   * @param opts - which properties to sync (default: { '2d': true, '3d': true })
   * @example
   * nv1.broadcastTo(nv2)
   * nv1.broadcastTo([nv2, nv3])
   * nv1.broadcastTo() // clear sync
   */
  broadcastTo(
    targets?: NiiVue | NiiVue[],
    opts: SyncOpts = { '2d': true, '3d': true, clipPlane: true },
  ): void {
    if (!targets) {
      this._syncTargets = []
      this._syncOpts = {}
      this._syncDirty = false
      return
    }
    this._syncTargets = Array.isArray(targets) ? targets : [targets]
    this._syncOpts = opts
    this._syncDirty = false
    this._syncSent = new WeakMap()
  }

  /** Record that `peer` holds the fields of `state`, limited to those in `shared`. */
  private _markSent(
    peer: NiiVue,
    state: Partial<SyncedState>,
    shared: Partial<SyncedState>,
  ): void {
    const sent = { ...this._syncSent.get(peer) }
    for (const k of ['view3d', 'crosshair', 'pan'] as const)
      if (state[k] && shared[k]) sent[k] = state[k]
    this._syncSent.set(peer, sent)
  }

  private _sync(): void {
    if (!this._syncDirty || this._syncTargets.length === 0) return
    this._syncDirty = false
    const opts = this._syncOpts
    const src = this.model.scene
    const now = syncedState(this)
    // A resized scene box keeps the crosshair's mm only to float32 rounding
    // (~1e-5 mm): within 1e-6 of the span it is not a move to send. An emptied
    // scene's box is inverted (min > max), hence the 0.
    const { extentsMin: lo, extentsMax: hi } = this.model
    const crosshairTol =
      1e-6 * Math.max(0, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
    const sentKeys: (keyof SyncedState)[] = []
    if (opts['3d']) sentKeys.push('view3d')
    if (opts['2d'] || opts.crosshair) sentKeys.push('crosshair')
    if (opts['2d']) sentKeys.push('pan')
    const holders = new Map<NiiVue, Partial<SyncedState>>([[this, now]])
    for (const target of this._syncTargets) {
      if (target === this) continue
      const sent = this._syncSent.get(target)
      const moved = (k: keyof SyncedState) => {
        const prev = sent?.[k]
        const tol = k === 'crosshair' ? crosshairTol : 0
        // Not `>`: a change to or from NaN counts as moved; NaN to NaN does not.
        return (
          !prev ||
          !now[k].every(
            (v, i) => Math.abs(v - prev[i]) <= tol || Object.is(v, prev[i]),
          )
        )
      }
      const dst = target.model.scene
      let changed = false
      let panSynced = false
      let sliceTypeSynced = false
      if (opts['3d'] && moved('view3d')) {
        if (
          dst.azimuth !== src.azimuth ||
          dst.elevation !== src.elevation ||
          dst.scaleMultiplier !== src.scaleMultiplier
        ) {
          dst.azimuth = src.azimuth
          dst.elevation = src.elevation
          dst.scaleMultiplier = src.scaleMultiplier
          changed = true
        }
      }
      if (opts['2d'] || opts.crosshair) {
        const mm = this.model.scene2mm(src.crosshairPos)
        const frac = target.model.mm2scene(mm)
        let crosshairMoved = false
        if (
          moved('crosshair') &&
          (dst.crosshairPos[0] !== frac[0] ||
            dst.crosshairPos[1] !== frac[1] ||
            dst.crosshairPos[2] !== frac[2])
        ) {
          dst.crosshairPos = frac
          crosshairMoved = true
          changed = true
        }
        if (opts['2d'] && moved('pan')) {
          const sp = src.pan2Dxyzmm
          const dp = dst.pan2Dxyzmm
          if (
            dp[0] !== sp[0] ||
            dp[1] !== sp[1] ||
            dp[2] !== sp[2] ||
            dp[3] !== sp[3]
          ) {
            dst.pan2Dxyzmm = vec4.clone(sp)
            panSynced = true
            changed = true
          }
        }
        // "By a linked instance" is one of the crosshair-moved-on-its-own
        // paths: the target's own opt-in keeps the synced crosshair inside its
        // visible window (after any pan copy, since extents may differ).
        if (crosshairMoved && applyPanFollowsCrosshair(target)) {
          changed = true
        }
      }
      if (opts.clipPlane) {
        const srcClips = this.model.clipPlanes
        const dstClips = target.model.clipPlanes
        for (let i = 0; i < srcClips.length; i++) {
          if (srcClips[i] !== dstClips[i]) {
            for (let j = 0; j < srcClips.length; j++) {
              dstClips[j] = srcClips[j]
            }
            changed = true
            break
          }
        }
      }
      if (
        opts.sliceType &&
        target.model.layout.sliceType !== this.model.layout.sliceType
      ) {
        target.model.layout.sliceType = this.model.layout.sliceType
        sliceTypeSynced = true
        changed = true
      }
      if (opts.calMin && this.volumes.length > 0 && target.volumes.length > 0) {
        if (this.volumes[0].calMin !== target.volumes[0].calMin) {
          target.volumes[0].calMin = this.volumes[0].calMin
          target._updateGLChanged().catch((e) => log.error('sync failed', e))
          changed = true
        }
      }
      if (opts.calMax && this.volumes.length > 0 && target.volumes.length > 0) {
        if (this.volumes[0].calMax !== target.volumes[0].calMax) {
          target.volumes[0].calMax = this.volumes[0].calMax
          target._updateGLChanged().catch((e) => log.error('sync failed', e))
          changed = true
        }
      }
      if (opts.viewport && target.canvas && target.canvas !== this.canvas) {
        const srcVp = getCanvasViewport(this.canvas)
        const dstVp = getCanvasViewport(target.canvas)
        if (
          dstVp.pan[0] !== srcVp.pan[0] ||
          dstVp.pan[1] !== srcVp.pan[1] ||
          dstVp.zoom !== srcVp.zoom
        ) {
          target.setViewport(srcVp)
          changed = true
        }
      }
      // What the target received is not its own move: it must not echo it
      // back, converted through its own grid, over the move it came from.
      // Only the fields these options send: another pending change of the
      // target's own (a pan, with crosshair-only sync) still goes out.
      const keys = sentKeys.filter(moved)
      if (keys.length) {
        const state = syncedState(target)
        const got: Partial<SyncedState> = {}
        for (const k of keys) got[k] = state[k]
        // The others that received it hold it too. Unrecorded, the target's
        // next redraw would send it over a newer move of theirs, and its own
        // move back to what it last sent them would look like none. A field
        // within tolerance stays as last sent, so a slow drag adds up.
        for (const [peer, theirs] of holders) {
          target._markSent(peer, got, theirs)
          peer._markSent(target, theirs, got)
        }
        holders.set(target, got)
      }
      if (changed) {
        // Listeners (a 'slices' plan) re-plan on these, as the setters emit.
        if (panSynced)
          target.emit('change', {
            property: 'pan2Dxyzmm',
            value: dst.pan2Dxyzmm,
          })
        if (sliceTypeSynced) {
          const sliceType = target.model.layout.sliceType
          target.emit('sliceTypeChange', { sliceType })
          target.emit('change', { property: 'sliceType', value: sliceType })
        }
        target.drawScene(false)
        target.createOnLocationChange()
      }
    }
  }

  // --- Drawing API ---

  get drawingColormaps(): string[] {
    return NVCmaps.drawingColormapNames()
  }

  private _installDrawing(
    dv: ReturnType<typeof createDrawingVolume>,
    action: 'create' | 'load',
    opts?: { emitFirst?: boolean },
  ): void {
    this.model.drawingVolume = dv
    this._clearDrawUndo()
    this._drawLut = null
    // Seed the undo base so the first snapshot encodes only what is edited.
    // A new drawing is empty; a loaded one pays its encode here, not at
    // pen-down. The install's own refresh changes no voxel: keep bricks clean.
    const d = dv.dimsRAS as number[]
    const dims = [d[1], d[2], d[3]] as const
    this._drawUndoBase =
      action === 'create'
        ? emptyDrawUndo(dims)
        : encodeDrawUndo(getDrawingBitmap(dv), dims, null, 'all')
    this._drawUndoDirty = null
    const refresh = () => {
      const dirty = this._drawUndoDirty
      this.refreshDrawing()
      this._drawUndoDirty = dirty
    }
    if (opts?.emitFirst) {
      this._emitDrawingChanged(action)
      refresh()
    } else {
      refresh()
      this._emitDrawingChanged(action)
    }
  }

  createEmptyDrawing(): void {
    this._drawingGeneration++
    const volumes = this.model.getVolumes()
    if (volumes.length === 0) {
      log.warn('createEmptyDrawing: no background volume loaded')
      return
    }
    if (!volumes[0].dimsRAS) {
      log.warn('createEmptyDrawing: background volume has no dimsRAS')
      return
    }
    this.model.draw.isEnabled = true
    this._installDrawing(createDrawingVolume(volumes[0]), 'create', {
      emitFirst: true,
    })
  }

  /**
   * Bumped by every drawing load, install or close: compare two reads to tell
   * whether any drawing call happened in between.
   */
  // Not in nv-mcp: it coordinates in-flight loads, not scene state.
  get drawingGeneration(): number {
    return this._drawingGeneration
  }

  /** A loadDrawing still reading gives way; the current drawing stays. */
  cancelDrawingLoad(): void {
    this._drawingGeneration++
  }

  closeDrawing(): void {
    this._drawingGeneration++
    this.model.drawingVolume = null
    this.model.draw.isEnabled = false
    this.drawUndoBitmaps = []
    this.currentDrawUndoBitmap = this._drawUndoHead = -1
    this._drawUndoBase = null
    this._drawPenLocation = [NaN, NaN, NaN]
    this._drawPenAxCorSag = -1
    this._drawPenFillPts = []
    this._drawLut = null
    this._drawRgba = null
    this.view?.clearDrawing()
    this._emitDrawingChanged('close')
    this.drawScene()
  }

  /**
   * Push the current drawing bitmap onto the undo stack, so the next
   * `drawUndo()` restores it. The built-in pen, fill and magic wand do this
   * before each edit; call it yourself before an edit made through the
   * extension context (`ctx.drawing.update(bitmap)`: an extension's wand,
   * slice interpolation, ...) so that edit is undoable too. Push once per
   * committed edit, not per hover preview. No-op without a drawing. Write
   * the bitmap directly only with a `refreshDrawing()` before the next
   * snapshot: only voxels refreshed or marked dirty are re-encoded.
   * @example nv1.drawAddUndoBitmap(); ctx.drawing.update(bitmap)
   */
  drawAddUndoBitmap(): void {
    const entry = this._drawUndoSnapshot()
    if (entry) this._storeDrawUndo(entry)
  }

  // The drawing as an undo entry, or null when it equals the current entry:
  // nothing written since, or only writes that changed no brick (a wand
  // preview put in and taken out).
  private _drawUndoSnapshot(): DrawUndoEntry | null {
    const dv = this.model.drawingVolume
    const d = dv?.dimsRAS
    if (!dv || !d) return null
    const shown = this.drawUndoBitmaps[this.currentDrawUndoBitmap]
    const isAtShown = shown !== undefined && shown === this._drawUndoBase
    if (isAtShown && this._drawUndoDirty === null) return null
    const entry = encodeDrawUndo(
      getDrawingBitmap(dv),
      [d[1], d[2], d[3]],
      this._drawUndoBase,
      this._drawUndoDirty,
    )
    if (!isAtShown || entry.some((b, i) => b !== shown[i])) return entry
    this._drawUndoDirty = null
    return null
  }

  // An empty ring of `maxDrawUndoBitmaps` slots, fixed until the next clear
  // (a new or loaded drawing). At least 2: one slot holds the latest state.
  private _clearDrawUndo(): void {
    const cap = Math.max(2, Math.round(this.maxDrawUndoBitmaps) || 8)
    this._drawUndoCap = cap
    this.drawUndoBitmaps = Array.from({ length: cap }, () => [])
    this.currentDrawUndoBitmap = this._drawUndoHead = cap
  }

  // Drop the redo states ahead of the current entry (an edit abandons them),
  // then append `entry` as the newest.
  private _storeDrawUndo(entry: DrawUndoEntry): void {
    const max = this._drawUndoCap
    const entries = this.drawUndoBitmaps
    let cur = this.currentDrawUndoBitmap
    for (let j = cur; j !== this._drawUndoHead; ) {
      j = (j + 1) % max
      entries[j] = []
    }
    cur = cur + 1 < max ? cur + 1 : 0
    entries[cur] = entry
    this._drawUndoBase = entry
    this._drawUndoDirty = null
    this.currentDrawUndoBitmap = this._drawUndoHead = cur
  }

  /**
   * Copy the current undo entry's labels back over voxels an edit since
   * overwrote (a non-overwriting pen fill), reading only the bricks it touched.
   */
  _mergeDrawUndoLabels(): void {
    const dv = this.model.drawingVolume
    const d = dv?.dimsRAS
    const entry = this.drawUndoBitmaps[this.currentDrawUndoBitmap]
    if (!dv || !d || !entry?.length) return
    const box = applyDrawUndo(
      entry,
      getDrawingBitmap(dv),
      [d[1], d[2], d[3]],
      this._drawUndoBase,
      this._drawUndoDirty,
      true,
    )
    if (box) {
      this._markDrawDirtyVoxel(...box.min)
      this._markDrawDirtyVoxel(...box.max)
    }
  }

  /**
   * Fill a shape in the drawing with `drawPenValue` as one undo step, honouring
   * `drawIsFillOverwriting`. World-mm geometry, as from a drag:
   * `PEN_SHAPE.CIRCLE` and `PEN_SHAPE.SPHERE` take the centre and a point on the
   * edge (radius in mm, round on anisotropic voxels); `PEN_SHAPE.RECTANGLE`
   * takes opposite corners. A circle or rectangle lies in the `sliceType` plane
   * through `startMm` (axial for a multiplanar or render `sliceType`). Emits
   * `drawingChanged` (`update`); false without a drawing.
   * @example nv1.drawShapeFill(PEN_SHAPE.SPHERE, [0, 0, 0], [0, 0, 20])
   */
  drawShapeFill(
    shape: PEN_SHAPE,
    startMm: ArrayLike<number>,
    endMm: ArrayLike<number>,
    sliceType: number = SLICE_TYPE.AXIAL,
  ): boolean {
    const drawingVol = this.model.drawingVolume
    const vol = this.model.getVolumes()[0]
    if (!drawingVol || !vol?.dimsRAS || !vol.pixDimsRAS) return false
    const a = NVTransforms.mm2vox(vol, startMm, true)
    const b = NVTransforms.mm2vox(vol, endMm, true)
    this.drawAddUndoBitmap()
    const radius = drawShapeFill({
      shape,
      a,
      b,
      sliceType,
      penValue: this.model.draw.penValue,
      drawBitmap: getDrawingBitmap(drawingVol),
      dims: vol.dimsRAS,
      pixDims: vol.pixDimsRAS,
      penOverwrites: this.model.draw.isFillOverwriting,
    })
    this.markDrawDirty(
      Math.round(a[0]),
      Math.round(a[1]),
      Math.round(a[2]),
      radius,
    )
    this.markDrawDirty(Math.round(b[0]), Math.round(b[1]), Math.round(b[2]))
    this.refreshDrawing()
    this._emitDrawingChanged('update', true)
    return true
  }

  /**
   * Paint bucket at `mm`, as one undo step: fill the connected voxels sharing
   * that voxel's label with `drawPenValue`. An empty voxel fills up to any
   * label; a labelled one recolours its region (pen value 0 erases it). An
   * axial, coronal or sagittal `sliceType` keeps the fill in that plane
   * (4-connected); otherwise it grows in 3D (6-connected). Ignores
   * `drawIsFillOverwriting`. Returns the number of voxels filled.
   * @example nv1.drawBucketFill([0, 0, 0], SLICE_TYPE.AXIAL)
   */
  drawBucketFill(mm: ArrayLike<number>, sliceType?: number): number {
    const vol = this.model.getVolumes()[0]
    if (!vol?.matRAS) return 0
    const v = NVTransforms.mm2vox(vol, mm)
    const inPlane = sliceType !== undefined && sliceType >= 0 && sliceType <= 2
    return this._drawBucketFillVoxel(
      [v[0], v[1], v[2]],
      inPlane ? sliceTypeDim(sliceType) : undefined,
    )
  }

  /** `drawBucketFill` at a RAS voxel; `plane` is the axis held fixed. */
  _drawBucketFillVoxel(
    voxel: [number, number, number],
    plane?: number,
  ): number {
    const dv = this.model.drawingVolume
    const d = dv?.dimsRAS
    if (!dv || !d) return 0
    const before = this._drawUndoSnapshot()
    const r = bucketFill(
      getDrawingBitmap(dv),
      d,
      voxel,
      this.model.draw.penValue,
      plane,
    )
    if (r.filled > 0) {
      if (before) this._storeDrawUndo(before)
      this._markDrawDirtyVoxel(...r.min)
      this._markDrawDirtyVoxel(...r.max)
      this.refreshDrawing()
      this._emitDrawingChanged('stroke', true)
    }
    return r.filled
  }

  /**
   * Step back one drawing state. The states form a ring of
   * `maxDrawUndoBitmaps`: undo past the oldest wraps to the newest.
   */
  drawUndo(): void {
    this._drawUndoStep(-1)
  }

  /** Step forward one drawing state (wraps from the newest to the oldest). */
  drawRedo(): void {
    this._drawUndoStep(1)
  }

  private _drawUndoStep(dir: 1 | -1): void {
    const dv = this.model.drawingVolume
    const d = dv?.dimsRAS
    const max = this._drawUndoCap
    if (!dv || !d || !this.drawUndoBitmaps[this.currentDrawUndoBitmap]?.length)
      return
    const latest = this._drawUndoSnapshot()
    if (latest) {
      // Edited since: nothing ahead to redo. Store the latest state first, so
      // redo and the wrap can return to it.
      if (dir > 0) return
      this._storeDrawUndo(latest)
    }
    // The next stored state, skipping empty slots.
    const from = this.currentDrawUndoBitmap
    let i = from
    do i = (i + dir + max) % max
    while (i !== from && !this.drawUndoBitmaps[i]?.length)
    if (i === from) return
    const entry = this.drawUndoBitmaps[i]
    const box = applyDrawUndo(
      entry,
      getDrawingBitmap(dv),
      [d[1], d[2], d[3]],
      this._drawUndoBase,
      this._drawUndoDirty,
      false,
    )
    this.currentDrawUndoBitmap = i
    // Marks only the upload and event: the drawing now equals the entry, so
    // no brick is dirty (a box grown over consecutive distant undos would be).
    if (box) {
      this._markDrawDirtyVoxel(...box.min)
      this._markDrawDirtyVoxel(...box.max)
    }
    this._drawUndoBase = entry
    this._drawUndoDirty = null
    const action = dir < 0 ? 'undo' : 'redo'
    if (!box) {
      this._emitDrawingChanged(action)
      return
    }
    this._emitDrawingChanged(action, true)
    this.refreshDrawing()
  }

  /**
   * Mark the drawing texture as dirty and schedule a redraw.
   * The expensive bitmap→RGBA conversion and GPU upload are deferred to
   * the next animation frame, so rapid pointermove events only pay the
   * cost once per frame.
   */
  refreshDrawing(): void {
    const drawing = this.model.drawingVolume
    const isMarked = this._drawStrokeMarked
    this._drawStrokeMarked = false
    // A refresh no stroke marked (clear, an extension's update) may change any
    // voxel: upload and snapshot everything, whatever strokes follow.
    if (!isMarked) this._drawUndoDirty = 'all'
    if (!drawing || !this.view) return
    if (!isMarked) this._drawDirtyBox = null
    markVolumeDataChanged(drawing)
    this._drawingDirty = true
    this.drawScene()
  }

  /**
   * Expand the pending pen-stroke dirty box by a voxel and its pen radius, so
   * the next drawing flush re-uploads only the chunks that region touches. Call
   * this right before `refreshDrawing()` at each pen-stroke site; whole-bitmap
   * changes (undo, clear) skip it and fall back to a full upload, and a new
   * palette or opacity uploads in full whatever the box. Call it only with that
   * refresh, or the next refresh is treated as bounded.
   */
  markDrawDirty(x: number, y: number, z: number, radius = 0): void {
    // Edits index the drawing with the background's grid; on another grid a
    // box does not locate them. Leave the refresh unmarked: a full upload and
    // a drawingChanged without a box.
    const dims = this.model.drawingVolume?.dimsRAS
    const back = this.model.getVolumes()[0]?.dimsRAS
    if (dims && back && !validateDrawingDimensions(dims, back)) return
    this._markDrawDirtyVoxel(x, y, z, radius)
  }

  /** `markDrawDirty` for a voxel already in the drawing's own grid. */
  _markDrawDirtyVoxel(x: number, y: number, z: number, radius = 0): void {
    const r = Math.max(0, Math.ceil(radius))
    // The pen clamps an off-volume point to the edge, so grow the box from there.
    const dims = this.model.drawingVolume?.dimsRAS
    if (dims) {
      x = clampToDimension(x, dims[1])
      y = clampToDimension(y, dims[2])
      z = clampToDimension(z, dims[3])
    }
    // A pending refresh with no box is a full upload; a stroke must not narrow it.
    if (!this._drawingDirty || this._drawDirtyBox)
      this._drawDirtyBox = growVoxelBox(this._drawDirtyBox, x, y, z, r)
    this._drawStrokeMarked = true
    this._drawChangeBox = growVoxelBox(this._drawChangeBox, x, y, z, r)
    if (this._drawUndoDirty !== 'all')
      this._drawUndoDirty = growVoxelBox(this._drawUndoDirty, x, y, z, r)
  }

  /**
   * Emit `drawingChanged`. With `bounded`, the edit's voxels all went through
   * `markDrawDirty`, so it carries the box grown since the last emit, clamped
   * to the drawing; without, any voxel may have changed and it carries none.
   */
  _emitDrawingChanged(
    action: DrawingChangedDetail['action'],
    bounded = false,
  ): void {
    const box = this._drawChangeBox
    this._drawChangeBox = null
    const dims = this.model.drawingVolume?.dimsRAS
    const clamped =
      bounded && box && dims
        ? clampVoxelBox(box, [dims[1], dims[2], dims[3]])
        : null
    this.emit('drawingChanged', clamped ? { action, box: clamped } : { action })
  }

  /** Perform the actual bitmap→RGBA conversion and GPU texture upload. Called from drawScene RAF. */
  private _flushDrawing(): void {
    if (!this.model.drawingVolume || !this.view) return
    const dims = this.model.drawingVolume.dimsRAS
    if (!dims) return
    // Build or reuse cached label LUT
    const lut = drawingLut(this, this.model.draw.colormap)
    const bitmap = getDrawingBitmap(this.model.drawingVolume)
    const volDims: [number, number, number] = [dims[1], dims[2], dims[3]]
    // A pen stroke recorded a dirty box: only those voxels changed, so only
    // they are converted and uploaded (the box into a single drawing texture,
    // the chunks it touches into per-chunk ones). A null box
    // (undo/clear/first build), a new palette or opacity (both baked into the
    // rgba) or a drawing of another size converts and uploads everything.
    const uploadKey = `${this._drawLutKey}@${this.model.draw.opacity}`
    const isSamePalette = uploadKey === this._drawUploadedKey
    this._drawUploadedKey = uploadKey
    const isReused = this._drawRgba?.length === bitmap.length * 4
    const rgba =
      isReused && this._drawRgba
        ? this._drawRgba
        : new Uint8Array(bitmap.length * 4)
    this._drawRgba = rgba
    const dirtyBox =
      isReused && isSamePalette && this._drawDirtyBox
        ? this._drawDirtyBox
        : null
    // The box may reach past the volume by the pen radius; off it entirely,
    // there is nothing to convert.
    const convertBox = dirtyBox ? clampVoxelBox(dirtyBox, volDims) : null
    if (!dirtyBox || convertBox) {
      drawingBitmapToRGBAInto(
        bitmap,
        rgba,
        lut.lut,
        lut.min ?? 0,
        this.model.draw.opacity,
        volDims,
        convertBox,
      )
    }
    // The drawing layer shares the background volume's ChunkPlan (1-voxel
    // halo) so chunk indices and texDims line up. Passing it switches both
    // renderers to per-chunk drawing textures for oversized volumes.
    const plan = this.model.volumes[0]?.chunkPlan
    // Incremental upload: refresh only the chunks the dirty box touched
    // (halo-inclusive).
    const dirtyChunks =
      plan && dirtyBox
        ? chunksOverlappingVoxelBox(plan, dirtyBox.min, dirtyBox.max)
        : undefined
    this._drawDirtyBox = null
    this._drawStrokeMarked = false
    this.view.refreshDrawing(
      rgba,
      volDims,
      plan,
      dirtyChunks,
      convertBox ?? undefined,
    )
  }

  async saveDrawing(filename = 'drawing.nii'): Promise<boolean | Uint8Array> {
    return this.saveVolume({ filename, isSaveDrawing: true })
  }

  /**
   * Open a uint8 label image as the drawing over the background (volume 0).
   * A label image on another grid (dims, axis order, flips or origin) loads
   * when every voxel centre lands on a background voxel centre, within
   * 0.05 voxel at every voxel; background voxels outside it are 0.
   * A rotation, rescale or shift that moves any centre further is refused
   * (no resampling); a slighter one loads as if exact.
   * A drawing whose header has no spatial transform (qform and sform codes 0)
   * must match the background's dims. It is placed by index or, if the
   * orientation of both is unknown, as it would itself be displayed.
   * Resolves false on failure, or when a later `loadDrawing`,
   * `createEmptyDrawing`, `closeDrawing`, new background or `destroy` lands
   * while this one is loading.
   */
  async loadDrawing(
    source: string | File | ImageFromUrlOptions,
  ): Promise<boolean> {
    const volumes = this.model.getVolumes()
    if (volumes.length === 0) {
      log.warn('loadDrawing: no background volume loaded')
      return false
    }
    const back = volumes[0]
    if (!back.dimsRAS || !back.permRAS) {
      log.warn('loadDrawing: background volume has no dimsRAS/permRAS')
      return false
    }
    try {
      const url =
        typeof source === 'string' || source instanceof File
          ? source
          : source.url
      const generation = ++this._drawingGeneration
      const nii = await NVVolume.loadVolume(url)
      // A later drawing call, or a new background, supersedes this load.
      if (
        generation !== this._drawingGeneration ||
        this.model.getVolumes()[0] !== back
      ) {
        log.debug('loadDrawing: superseded while loading')
        return false
      }
      // Validate datatype is uint8
      if (nii.hdr.datatypeCode !== 2) {
        log.warn(
          `loadDrawing: expected DT_UINT8 (2), got ${nii.hdr.datatypeCode}`,
        )
        return false
      }
      const img = nii.img
      const imgData =
        img instanceof ArrayBuffer
          ? new Uint8Array(img)
          : new Uint8Array(img.buffer, img.byteOffset, img.byteLength)
      repairGeometry(nii.hdr) // as the background's was
      const nd = nii.hdr.dims
      const drawVoxels = nd[1] * nd[2] * nd[3]
      if (imgData.length < drawVoxels) {
        log.warn(
          `loadDrawing: image data (${imgData.length} bytes) smaller than expected (${drawVoxels})`,
        )
        return false
      }
      // Today's exact index copy when the grids match: same dims and the same
      // affine, or a drawing whose header has no spatial transform (qform and
      // sform codes 0: raw label arrays, which have always been placed by
      // index). Any other grid (e.g. a DICOM SEG in its frame order, or a
      // flipped copy) loads only if voxel-aligned.
      const hasTransform = nii.hdr.sform_code > 0 || nii.hdr.qform_code > 0
      // On an image of unknown orientation, a drawing that also states none goes
      // where it would itself be displayed: a picture's rows are flipped, a
      // NIfTI's (saveVolume) are not. MetaImage and MRtrix masks have an affine
      // but no codes, so they stay placed by index.
      const own =
        !hasTransform && nii.isOrientationUnknown && back.isOrientationUnknown
          ? { ...back, hdr: nii.hdr }
          : null
      if (own) NVTransforms.calculateRAS(own)
      const sameDims = own?.dimsRAS
        ? validateDrawingDimensions(own.dimsRAS, back.dimsRAS)
        : validateDrawingDimensions(nd, back.hdr.dims)
      // A raw label array's affine is made up by the reader: never remap it.
      if (!hasTransform && !sameDims) {
        log.warn(
          'loadDrawing: a drawing without a spatial transform must match the background dims',
        )
        return false
      }
      const place = (affine: number[][]) =>
        sameDims && (!hasTransform || isSameGrid(affine, back.hdr.affine, nd))
          ? reorientDrawingToRAS(own ?? back, imgData)
          : remapDrawingToRAS(back, imgData, nd, affine)
      // Without a unit of its own, a drawing is in the background's.
      const from = spatialCode(nii.hdr.xyzt_units) || impliedUnit(nii.hdr, back)
      const toMM = (code: number) =>
        scaleAffine(nii.hdr.affine, spatialUnit(code).mm)
      let drawImg = place(toMM(from))
      // A tool can copy the background's affine but label it with another unit.
      if (typeof drawImg === 'string' && from !== back.spatialUnit) {
        const asStored = place(toMM(back.spatialUnit ?? 0))
        if (typeof asStored !== 'string') drawImg = asStored
      }
      if (typeof drawImg === 'string') {
        const bd = back.hdr.dims
        log.warn(
          `loadDrawing: drawing grid (${nd[1]}x${nd[2]}x${nd[3]}) is not voxel-aligned with the background (${bd[1]}x${bd[2]}x${bd[3]}): ${drawImg}`,
        )
        return false
      }
      const dv = createDrawingVolume(back)
      dv.img = drawImg
      this.model.draw.isEnabled = true
      this._installDrawing(dv, 'load')
      return true
    } catch (err) {
      log.warn('loadDrawing failed:', err)
      return false
    }
  }

  resize(): void {
    if (!this.view) return
    this.view.resize()
    if (this.opts.instances) {
      // view.resize() drew with the old tiles; draw again with the new ones.
      this.updateTilesFromInstances()
      this.drawScene()
    }
  }

  /**
   * Drop the frame that {@link drawScene} has scheduled but not yet drawn.
   * For callers that render the view themselves, such as a benchmark timing
   * each frame: a state change (for example {@link updateVolumeData}) also
   * schedules a frame, which would otherwise draw a second time.
   * @returns true when a scheduled frame was dropped
   */
  cancelPendingFrame(): boolean {
    if (this._rafId === null) return false
    cancelAnimationFrame(this._rafId)
    this._rafId = null
    this.framePending = false
    return true
  }

  /**
   * Stop the viewer and free its GPU resources. The canvas stays yours and can
   * be attached again, so its WebGL2 context lives until the canvas is garbage
   * collected. Browsers allow about 16: a page that discards many canvases can
   * then free each with
   * `canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()`.
   */
  destroy(): void {
    this._supersedeScene()
    this.cancelDrawingLoad()
    // A second call would reach renderers whose GPU device is already gone.
    if (this._destroyed) return
    this._destroyed = true
    this.clearSlidePlane()
    this._releasePageWorkers()
    this._animation?.stop('destroyed')
    for (const { ctl } of this._frameRequests.values()) ctl.abort()
    this._frameRequests.clear()
    for (const v of this.volumes) v.frameSource?.cancel?.()
    this.emit('viewDestroyed')
    if (this._perf) this._perf.enabled = false
    this.cancelPendingFrame()
    removeInteractionListeners(this)
    if (this.resizeObserver) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }
    if (this._dprMediaQuery) {
      this._dprMediaQuery.mql.removeEventListener(
        'change',
        this._dprMediaQuery.handler,
      )
      this._dprMediaQuery = null
    }
    if (this.view) this.view.destroy()
    this._unwireViewHooks()
    // Release any settle waiter now: no frame will follow.
    for (const waiter of this._chunkFrameWaiters) waiter(true)
    // Nor will a queued GPU update run.
    this._pendingUpdate = false
    for (const w of [...this._pendingWaiters, ...this._servingWaiters.keys()])
      w.resolve()
    this._pendingWaiters = []
    this._servingWaiters.clear()
    this._resolveUpdateIdle?.()
    // Clear any "graphics unavailable" overlay left by a failed attach.
    if (this.canvas) clearCanvasMessage(this.canvas)
    this._viewLifecycle.unregister?.(this)
  }

  async _recreateView(): Promise<void> {
    await this._viewLifecycle.recreateView(this)
  }

  async reinitializeView(options: ReinitializeOptions = {}): Promise<boolean> {
    return this._viewLifecycle.reinitializeView(this, options)
  }

  /**
   * Swap the active font atlas. The font is infrastructure-level configuration
   * (GPU-owned atlas texture + metrics map), so switching requires a full view
   * rebuild — use this method instead of mutating `opts.font` directly.
   */
  async setFont(font: NVFontData): Promise<boolean> {
    this.opts.font = font
    this.emit('change', { property: 'font', value: font })
    return this.reinitializeView({})
  }

  /**
   * Fetch an MSDF font atlas (PNG + JSON metrics pair) from URLs and swap
   * it in as the active font. Useful for loading fonts that are not bundled
   * with the library (e.g. the community atlases at
   * https://github.com/niivue/fonts). The PNG URL is stored verbatim and
   * used as the GPU atlas texture source.
   *
   * On failure (metrics fetch, view rebuild, or atlas texture upload)
   * the previous font is restored so the view isn't left half-initialized.
   * The original error is re-thrown after recovery.
   *
   * @example
   * await nv1.setFontFromUrl({ atlas: '…/ubuntu.png', metrics: '…/ubuntu.json' })
   */
  async setFontFromUrl(urls: {
    atlas: string
    metrics: string
  }): Promise<boolean> {
    const previous = this.opts.font
    try {
      const metrics = await getFontMetrics(urls.metrics)
      return await this.setFont({ metrics, atlasUrl: urls.atlas })
    } catch (err) {
      log.warn(
        `setFontFromUrl failed for atlas=${urls.atlas}; restoring previous font`,
        err,
      )
      if (previous) {
        // Best-effort recovery. If the restore also fails, surface the
        // original error — the secondary failure is a symptom, not the cause.
        try {
          await this.setFont(previous)
        } catch {
          /* ignore */
        }
      }
      throw err
    }
  }

  /**
   * Register a colormap by name so it becomes available to
   * `setVolume({ colormap: name })`, `nv1.colormaps`, colorbars, mesh
   * layers, and so on. Use this to add user-defined LUTs at runtime.
   * Re-registering an existing name replaces the entry. Does not trigger a
   * redraw — the colormap is inert until a volume references it. Volumes
   * that already use the name show the new colors on their next GPU update
   * (e.g. `updateGLVolume()`). Mesh layers, tracts and connectomes bake their
   * colors when built, so they pick them up on their next change
   * (`setMeshLayerProperty`, `setTractOptions`, `setConnectomeOptions`, ...).
   *
   * A `labels` array (empty is fine) registers a label table: volumes using
   * it look up colours by integer ID with nearest sampling and no display
   * window, and `I` defaults to 0..n-1. Re-registering a name rebuilds the
   * label LUT of every volume using it in this viewer; `updateGLVolume()`
   * shows it. Other viewers keep the old colours until their volume is
   * given the colormap again (`setVolume`).
   *
   * `min`/`max` (with `min < max`) give a suggested display window, applied
   * when a volume is given this colormap without calMin/calMax. The optional
   * cinematic keys (`E`, `S`, `gradient`, `gMax`, `shininess`, `labelBlend`;
   * label tables: `S`, `lo`, `hi`, `surface`, `normalize`) are kept for
   * `VOLUME_RENDER_MODE.CINEMATIC`; see {@link ColorMap}.
   *
   * @returns The canonical name under which the colormap was stored
   *   (first letter upper-cased), which is the form visible in `nv1.colormaps`
   *   and the `colormapAdded` event detail.
   * @throws If `R`/`G`/`B` are empty, a single stop, or caller-supplied
   *   `A`/`I` arrays disagree in length, or a label table's `I` holds a
   *   non-integer ID.
   *
   * @example
   * const canonical = nv1.addColormap('myCmap', { R: [0, 255], G: [0, 128], B: [0, 0] })
   * await nv1.setVolume(0, { colormap: canonical })
   */
  addColormap(
    name: string,
    cmap: Pick<ColorMap, 'R' | 'G' | 'B'> &
      Partial<Omit<ColorMap, 'R' | 'G' | 'B'>>,
  ): string {
    const wasLabel = NVCmaps.isLabelColormap(name)
    const canonical = NVCmaps.addColormap(name, cmap)
    const def = NVCmaps.lookupColorMap(canonical)
    for (const vol of this.model.getVolumes()) {
      if (
        vol.colormap &&
        NVCmaps.lookupColorMap(vol.colormap) === def &&
        !NVModel.showsOwnTable(vol)
      )
        NVModel.applyColormap(vol, vol.colormap)
    }
    // A layer using this name took its LUT from it when either the old or the
    // new definition is a label table, so re-derive it. When both are
    // continuous, a layer named after it may be drawing its file's labels.
    if (wasLabel || NVCmaps.isLabelColormap(canonical)) {
      let isMeshChanged = false
      for (const m of this.model.getMeshes()) {
        const uses = (m.layers ?? []).filter(
          (layer) =>
            layer.colormap && NVCmaps.lookupColorMap(layer.colormap) === def,
        )
        if (uses.length === 0) continue
        for (const layer of uses) NVMeshLayers.applyLayerColormap(layer)
        // Layers bake their colours; recomposite so the surface matches the
        // legend, which reads colormapLabel.
        NVMeshLayers.compositeLayers(
          m.perVertexColors,
          m.color,
          m.layers,
          m.colors,
        )
        markMeshDataChanged(m)
        isMeshChanged = true
      }
      if (isMeshChanged)
        this._updateGLMeshes().catch((e) =>
          log.error('addColormap mesh update failed', e),
        )
    }
    // The drawing's LUT follows the registry (drawingLut); re-upload it.
    if (NVCmaps.lookupColorMap(this.model.draw.colormap) === def)
      this._recolorDrawing()
    this.emit('colormapAdded', { name: canonical })
    return canonical
  }

  /**
   * Fetch a colormap JSON (`{ R, G, B, A?, I?, labels? }`) from a URL or `File` and
   * register it under `name`. When `name` is omitted, it is derived from
   * the source filename; callers passing an un-nameable source (e.g.
   * `?query-only`) should supply `name` explicitly — an empty derived
   * name throws.
   */
  async addColormapFromUrl(url: string | File, name?: string): Promise<void> {
    const { cmap, defaultName } = await this._fetchColormapJson(url)
    const resolved = name ?? defaultName
    if (!resolved) {
      throw new Error(
        `addColormapFromUrl: cannot derive a name from "${typeof url === 'string' ? url : url.name}" — pass an explicit name.`,
      )
    }
    this.addColormap(resolved, cmap)
  }

  /**
   * Shared fetch + parse helper for colormap JSON payloads. Returns the
   * parsed `ColorMap` plus a default name derived from the source filename
   * (extension stripped, including compound `.json.gz` / `.gz`).
   */
  private async _fetchColormapJson(
    url: string | File,
  ): Promise<{ cmap: ColorMap; defaultName: string }> {
    let json: string
    let sourceName: string
    if (typeof url === 'string') {
      const resp = await fetch(url)
      if (!resp.ok)
        throw new Error(
          `Failed to fetch ${url}: ${resp.status} ${resp.statusText}`,
        )
      json = await resp.text()
      const clean = url.split('?')[0].split('#')[0]
      sourceName = clean.split('/').pop() ?? ''
    } else {
      json = await url.text()
      sourceName = url.name
    }
    const cmap = JSON.parse(json) as ColorMap
    const defaultName = sourceName.replace(/\.(json\.gz|gz|json)$/i, '')
    return { cmap, defaultName }
  }

  /**
   * Which settings saved documents include. Default `{}` omits any setting equal
   * to its default (documents are sparse). Set `neverSave` to omit settings even
   * when non-default (e.g. `['scene.crosshairPos']` to persist the user's last
   * crosshair across scenes) and `alwaysSave` to keep settings even at their
   * default. Applies to every `saveDocument`/`serializeDocument` unless a per-call
   * policy is passed. Transient — not part of the document.
   */
  get settingsSavePolicy(): SettingsSavePolicy {
    return this._settingsSavePolicy
  }
  set settingsSavePolicy(v: SettingsSavePolicy) {
    this._settingsSavePolicy = v ?? {}
  }

  /**
   * How a loaded document's OMITTED settings are filled. Default (undefined)
   * resets each omitted setting to its built-in default, so a document is a
   * complete scene. Pass `'current'` to keep the instance's live value for all
   * omitted settings, or a map targeting groups / `'group.key'` paths (e.g.
   * `{ 'scene.crosshairPos': 'current' }` persists the user's crosshair across
   * scenes while resetting everything else). A setting the document specifies
   * always wins. A per-call `fill` on `loadDocument` overrides this. Transient.
   */
  get settingsFillPolicy(): SettingsFillPolicy | undefined {
    return this._settingsFillPolicy
  }
  set settingsFillPolicy(v: SettingsFillPolicy | undefined) {
    this._settingsFillPolicy = v
  }

  /**
   * Return the current scene serialized as an NVD document (Uint8Array).
   * `options.settings` overrides the instance `settingsSavePolicy`;
   * `options.linkData` saves a small "linked" document that references volumes
   * and meshes by URL instead of embedding their bytes, and `options.linkUrl`
   * chooses the URL written for each (or embeds it); `options.format` is
   * `'cbor'` (default, binary) or `'json'` (portable text). `loadDocument`
   * accepts either encoding.
   */
  serializeDocument(options?: NVDocument.SerializeOptions): Uint8Array {
    return NVDocument.serialize(
      this.model,
      this._slidePlaneToDoc(),
      {
        settings: options?.settings ?? this._settingsSavePolicy,
        linkData: options?.linkData,
        linkUrl: options?.linkUrl,
        format: options?.format,
        maxBytes: options?.maxBytes,
      },
      this.opts.matcaps,
    )
  }

  // Capture the registered slide plane + its slide-space drawing for the
  // document (manifest reference + transform + RLE annotation). Tile bytes are
  // not embedded — they refetch from the manifest on load.
  private _slidePlaneToDoc(): NVDocument.NVDocumentSlidePlane | undefined {
    const sp = this._slidePlane
    if (!sp) return undefined
    const dr = this._slideDrawing
    const { slide } = sp
    const channels = JSON.stringify(slide.channels)
    return {
      channels:
        channels === JSON.stringify(defaultSlideChannels(slide.manifest))
          ? undefined
          : slide.channels.map((c) => ({ ...c })),
      // An RGB slide reports 'additive' whatever was set: not a choice to save.
      channelBlend:
        slide.channelBlend === 'max' || isRgbSlide(slide.manifest)
          ? undefined
          : slide.channelBlend,
      colorManagement: slide.colorManagement ? undefined : false,
      manifest: sp.slide.manifest,
      // A source's URL is saved bare, as its descriptor is: it may be signed.
      manifestUrl:
        (slide.sourceDescriptor
          ? NVLoader.bareUrl(slide.manifestUrl)
          : slide.manifestUrl) || undefined,
      source: slide.sourceDescriptor
        ? savedDescriptor(slide.sourceDescriptor)
        : undefined,
      pixelToWorld: [...sp.pixelToWorld],
      levelIndex: sp.levelIndex,
      drawingRLE: dr ? encodeRLE(dr.img) : undefined,
      drawingWidth: dr?.width,
      drawingHeight: dr?.height,
      vectorShapes:
        this._slideVector && this._slideVector.shapes.length > 0
          ? this._slideVector.shapes.map((s) => ({
              kind: s.kind,
              points: s.points.map(([x, y]) => [x, y] as [number, number]),
              color: s.color,
              strokeWidth: s.strokeWidth,
            }))
          : undefined,
    }
  }

  // Rebuild the slide plane (and its drawing) from a document: a saved source
  // through the host's resolver, else the hosted manifest, else the embedded one
  // (tiles refetch via byte ranges). The saved focal plane / time point is
  // selected before the slide attaches.
  private async _restoreSlidePlaneFromDoc(
    sp: NVDocument.NVDocumentSlidePlane,
    restore: SourceRestore,
    slideGen: number,
    onError?: (err: unknown) => void,
  ): Promise<void> {
    const { signal } = restore
    let slide: NVSlide | undefined
    // Without a resolver (nv-mcp, older hosts) the embedded manifest is used as
    // before saved sources: it restores slides opened from a hosted manifest.
    if (sp.source && restore.resolve) {
      let sourceError: unknown
      let hasSourceError = false
      const src = await openSlideSource(
        restore,
        sp.source,
        sp.manifest?.attribution,
        (err) => {
          sourceError = err
          hasSourceError = true
        },
      )
      if (signal.aborted || this._slidePlaneGen !== slideGen)
        return src?.dispose?.()
      if (src) {
        try {
          slide = NVSlide.fromSource(src)
        } catch (err) {
          src.dispose?.()
          throw err
        }
      }
      // The embedded manifest of a TIFF, Zarr or DICOM source has no ranges.
      else if (!sp.manifestUrl) {
        if (hasSourceError) onError?.(sourceError)
        return
      }
    }
    slide ??= sp.manifestUrl
      ? await NVSlide.fromManifestUrl(sp.manifestUrl, {}, signal)
      : new NVSlide(sp.manifest)
    // Untrusted: setPlaneIndex range-checks the plane; a hosted-manifest
    // document may omit the embedded manifest.
    const saved = sp.manifest ?? slide.manifest
    const plane = saved.levels?.[0]?.plane
    if (plane)
      await slide.setPlaneIndex(plane, { signal }).catch((err) => {
        if (!signal.aborted)
          log.warn(
            `loadDocument: slide plane z ${plane.z}, t ${plane.t} not restored`,
            NVLoader.safeErrorMessage(err, sp.manifestUrl, sp.source?.url),
          )
      })
    // A caller's setSlidePlane/clearSlidePlane since the load began wins.
    if (signal.aborted || this._slidePlaneGen !== slideGen) {
      slide.dispose()
      return
    }
    // Annotations are in base pixels: a slide whose size moved cannot take them.
    const sameSize =
      slide.manifest.width === saved.width &&
      slide.manifest.height === saved.height
    if (!sameSize) {
      const message = `slide is ${slide.manifest.width}x${slide.manifest.height}, saved ${saved.width}x${saved.height}; annotations not restored`
      log.warn(`loadDocument: ${message}`)
      if (sp.drawingRLE || sp.vectorShapes?.length)
        onError?.(new Error(message))
    }
    // Untrusted settings: any throw before attaching disposes the slide.
    try {
      // Before setSlidePlane primes tiles, so hidden channels are not fetched.
      sp.channels?.slice(0, slide.channels.length).forEach((c, i) => {
        try {
          slide.setChannel(i, c)
        } catch (err) {
          log.warn(`loadDocument: slide channel ${i} not restored`, err)
        }
      })
      if (sp.channelBlend)
        try {
          slide.setChannelBlend(sp.channelBlend)
        } catch (err) {
          log.warn('loadDocument: slide channel blend not restored', err)
        }
      if (sp.colorManagement === false) slide.colorManagement = false
      this.setSlidePlane(slide, {
        pixelToWorld: sp.pixelToWorld,
        levelIndex: sp.levelIndex,
      })
    } catch (error) {
      if (this._slidePlane?.slide === slide) this.clearSlidePlane()
      slide.dispose()
      throw error
    }
    // Attachment callbacks can clear or replace the plane before returning.
    if (this._slidePlane?.slide !== slide) {
      slide.dispose()
      return
    }
    this._ownsSlidePlane = true
    // A reentrant load (e.g. from a locationChange listener) aborted the restore.
    if (signal.aborted) {
      this.clearSlidePlane()
      return
    }
    if (!sameSize) return
    if (sp.drawingRLE) {
      if (
        !sp.drawingWidth ||
        !sp.drawingHeight ||
        !isSlideDrawingSizeValid(sp.drawingWidth, sp.drawingHeight)
      ) {
        const message = `slide drawing size ${sp.drawingWidth}x${sp.drawingHeight} is not valid; drawing not loaded`
        log.warn(`loadDocument: ${message}`)
        onError?.(new Error(message))
      } else if (
        rleLength(sp.drawingRLE) !==
        sp.drawingWidth * sp.drawingHeight
      ) {
        const message = `slide drawing data does not fill ${sp.drawingWidth}x${sp.drawingHeight}; drawing not loaded`
        log.warn(`loadDocument: ${message}`)
        onError?.(new Error(message))
      } else {
        const drawing = new SlideDrawing(sp.drawingWidth, sp.drawingHeight)
        drawing.img.set(decodeRLE(sp.drawingRLE, drawing.img.length))
        this._attachSlideDrawing(drawing)
      }
    }
    // Restore vector annotations (setSlidePlane created a fresh, empty layer).
    if (sp.vectorShapes && sp.vectorShapes.length > 0 && this._slideVector) {
      for (const s of sp.vectorShapes) this._slideVector.add({ ...s })
      this._refreshSlideAnnotation()
    }
  }

  /**
   * Return every viewer setting to its built-in default, for deterministic
   * scripted setup (the 0.x `setDefaults`). Resets the scene settings and the
   * eight config groups (layout, UI, volume, mesh, draw, interaction,
   * annotation) and windows each loaded volume to its robust range.
   * Constructor options and the document fill policy do not apply: the result
   * is the same whatever ran before. `isDragDropEnabled` is left as the host
   * set it: it says who owns drops, not how the viewer looks.
   *
   * Loaded data stays: volumes, meshes, signals, drawing voxels, annotations
   * and clip planes are kept, as are per-volume and per-mesh display options
   * other than the volume window (colormap, opacity, mesh layers). Emits a
   * `change` event per setting that changed and `volumeUpdated` per volume,
   * then redraws; resolves once applied.
   * @example await nv1.resetSettings()
   */
  async resetSettings(): Promise<void> {
    const settingsBefore = snapshotSettings(this.model)
    NVDocument.applySettingsToModel(this.model, {})
    // Scene settings documents do not carry, so the shared fill leaves them.
    this.model.scene.renderPan = vec2.fromValues(...SCENE_DEFAULTS.renderPan)
    this.model.scene.clipPlaneOverlay = SCENE_DEFAULTS.clipPlaneOverlay
    // As a fresh viewer: the first registered matcap, not VOLUME_DEFAULTS' none.
    this.model.volume.matcap = defaultMatcap(this.opts.matcaps)
    this._drawLut = null
    this._drawDirtyBox = null
    this.refreshDrawing()
    this._refreshSlideAnnotation()
    this.emitSettingsChanges(settingsBefore)
    const volumes = this.model.getVolumes()
    for (let i = 0; i < volumes.length; i++) {
      const { robustMin, robustMax } = volumes[i]
      await this.setVolume(i, { calMin: robustMin, calMax: robustMax })
    }
    await this._updateGLChanged()
    // fontScale/fontMinSize take effect at resize, as after loadDocument.
    this.resize()
  }

  async saveDocument(
    filename = 'scene.nvd',
    options?: NVDocument.SerializeOptions,
  ): Promise<void> {
    // Default the encoding from the filename (`.json` -> JSON, else CBOR) unless
    // the caller specified `options.format`.
    const format =
      options?.format ??
      (filename.toLowerCase().endsWith('.json') ? 'json' : 'cbor')
    const data = this.serializeDocument({ ...options, format })
    // CBOR is gzipped (embedded voxels shrink ~10x); JSON stays readable text.
    if (format === 'json') NVDocument.triggerDownload(data, filename, 'json')
    else NVDocument.triggerDownload(await NVGz.compress(data), filename, 'gzip')
  }

  // Emit the `change` events (and the specialised events some setters pair
  // with them) for every setting that differs from `before`.
  private emitSettingsChanges(before: SettingsSnapshot): void {
    const changes = settingsChangeEvents(before, snapshotSettings(this.model))
    for (const change of changes) this.emit('change', change)
    if (changes.some((c) => c.property === 'sliceType')) {
      this.emit('sliceTypeChange', { sliceType: this.model.layout.sliceType })
    }
    if (
      changes.some(
        (c) => c.property === 'azimuth' || c.property === 'elevation',
      )
    ) {
      this.emit('azimuthElevationChange', {
        azimuth: this.model.scene.azimuth,
        elevation: this.model.scene.elevation,
      })
    }
  }

  /**
   * `options.resolveUrl` sees every URL the document would load before it is
   * fetched: each linked volume and mesh (saved by URL with no embedded data,
   * see `SerializeOptions.linkData`) and the thumbnail. It returns the URL to
   * fetch instead, a `File`, or `null` to skip that item, or a promise of one.
   * A caller can resolve links against where the document lives rather than the
   * page, fetch them itself, or refuse some. An item whose resolver throws or
   * rejects has failed to load. One loaded from a `File` keeps the document's
   * URL; a thumbnail is kept as a data URL.
   * Skipping the document's first volume also skips its drawing, which belongs
   * to that volume's grid.
   *
   * `options.resolveSource` reopens a lazy or streamed volume's saved source
   * descriptor, or the slide plane's (`slide: true`), with the host's
   * credentials (see {@link DocumentSourceResolver}). Without it, or when it
   * yields no source, a lazy volume shows its embedded frame as a static volume
   * and a streamed volume is skipped with a warning. A slide with a saved
   * source and no hosted manifest is skipped when the resolver yields no
   * source, and rebuilt from its embedded manifest when there is no resolver.
   *
   * Embedded and linked volumes and meshes load before the document replaces
   * the scene. A replacing load (document, volume, mesh or image) started
   * before then cancels it and leaves the scene as it was; afterwards a document
   * or volume load cancels only what is still to come (streamed volumes,
   * drawing, slide plane). A cancelled document emits no `documentLoaded`.
   * Volumes, meshes and signals added meanwhile join the document; a slide
   * plane set meanwhile wins over the document's. Items that fail to load are
   * skipped so the rest of the document still opens, and reported in
   * `documentLoaded`'s `detail.errors`.
   * Restored slides are viewer-owned: clearing or replacing the plane, or
   * destroying the viewer, disposes them. Reopen the document to reuse them.
   */
  async loadDocument(
    source: string | File,
    options?: {
      fill?: SettingsFillPolicy
      resolveUrl?: DocumentUrlResolver
      resolveSource?: DocumentSourceResolver
      /** Unit of the positions of a document from before v12, when what it
       * recorded is missing or wrong (default: found from its volumes). */
      spatialUnit?: LengthUnit
    },
  ): Promise<void> {
    const resolveUrl = options?.resolveUrl
    this._supersedeScene()
    // Items added while this document loads join it; earlier ones it replaces.
    const atStart = {
      signals: new Set(this.model.signals),
      volumes: new Set(this.model.volumes),
      meshes: new Set(this.model.meshes),
      slideGen: this._slidePlaneGen,
    }
    const load = new AbortController()
    this._documentLoad = load
    const restore: SourceRestore = {
      resolve: options?.resolveSource,
      signal: load.signal,
      groups: new Map(),
      pending: new Map(),
    }
    // Volumes installed after the commit. Their ids stay reserved until then: a
    // volume added meanwhile must not take one that a saved link names.
    const reserved: NVModel['reservedVolumes'] = []
    const releasePending = () => {
      for (const src of restore.pending.values()) disposeSource(src)
      restore.pending.clear()
      reserved.length = 0
    }
    load.signal.addEventListener('abort', releasePending)
    // Fetch the document file
    const buffer = await NVLoader.fetchFile(source)
    // Superseded by a newer loadDocument: leave the scene to it.
    if (load.signal.aborted) return
    // Gzipped (the saveDocument default) or raw CBOR/JSON. The cap keeps a
    // gzip bomb from inflating past what an honest document can decode into.
    const data = new Uint8Array(
      await NVGz.maybeDecompress(buffer, NVDocument.MAX_DOCUMENT_BYTES),
    )
    if (load.signal.aborted) return

    // Parse the document
    const doc = NVDocument.deserialize(data)
    // Lists and sources are checked before the scene is cleared, so a
    // malformed one cannot fail the load half way.
    for (const key of ['volumes', 'meshes'] as const) {
      const list: unknown = doc[key] ?? []
      if (
        !Array.isArray(list) ||
        !list.every((e) => e && typeof e === 'object')
      )
        throw new Error(`loadDocument: ${key} is not a list of objects`)
    }
    const malformedSources = new Set<number>()
    for (const [index, v] of (doc.volumes ?? []).entries()) {
      if (v.source !== undefined) {
        v.source = checkedSource(v.source, NVLoader.bareName(v))
        if (v.source === undefined) malformedSources.add(index)
      }
    }
    // Checked before anything loads: a malformed colormap rejects the document.
    // Its items load under private names; the commit registers the real ones.
    const names = NVCmaps.aliasColormaps(doc.colormaps ?? {})
    // An invalid layout falls back to the default rather than reject the
    // scene; drawColormap likewise, after applyDocumentToModel below.
    try {
      assertCustomLayout(doc.layout?.customLayout)
    } catch (err) {
      log.warn(`loadDocument: customLayout ignored: ${err}`)
      if (doc.layout) doc.layout.customLayout = null
    }

    // Load every item before touching the scene, so a load that supersedes
    // this one before the commit below leaves the current scene untouched.
    // Volumes load in order: a resolver's frame groups follow it.
    const volumes: PreparedDocumentVolume[] = []
    const errors: DocumentLoadError[] = []
    let backgroundSkipped = false
    let meshes: NVMeshType[]
    const meshEntries = new Map<NVMeshType, DocumentEntryMeta>()
    try {
      for (const [index, v] of (doc.volumes ?? []).entries()) {
        const meta = { index, name: v.name, url: v.url }
        const linked = await resolveLinkedEntry(v, 'volume', resolveUrl).catch(
          (err) => {
            errors.push(documentLoadError('volume', err, meta))
            return undefined
          },
        )
        if (load.signal.aborted) return
        const entry = linked?.entry
        const saved = entry?.source
        if (!entry) {
          // Skipped (null), not failed.
          if (index === 0 && linked === null) backgroundSkipped = true
          volumes.push(null)
        }
        // A streamed entry has neither voxels nor a url (a linked lazy one has a url).
        else if (saved && !entry.data && !entry.url) {
          const stream = await openStreamedSource(
            { ...entry, source: saved },
            restore,
            (err) => {
              errors.push(
                documentLoadError('volume', err, {
                  index,
                  name: v.name,
                  url: saved.descriptor.url,
                }),
              )
            },
          )
          volumes.push(stream ? { index, entry, stream } : null)
        } else if (malformedSources.has(index) && !entry.data && !entry.url) {
          errors.push(
            documentLoadError('volume', new Error('malformed source'), meta),
          )
          volumes.push(null)
        } else {
          renameColormaps(entry, names.alias)
          try {
            const image = await NVDocument.prepareVolume(
              entry,
              load.signal,
              linked?.file,
            )
            renameColormaps(image, names.unalias)
            if (saved) await attachFrameSource(image, saved, restore)
            volumes.push({ index, entry, image, file: linked?.file })
          } catch (err) {
            if (load.signal.aborted) return
            errors.push(
              documentLoadError('volume', err, {
                ...meta,
                resolvedUrl: entry.url,
              }),
            )
            volumes.push(null)
          }
        }
        if (load.signal.aborted) return
      }
      const meshErrors: Array<DocumentLoadError | undefined> = []
      meshes = (
        await Promise.all(
          (doc.meshes ?? []).map(async (m, index) => {
            let entry = m
            try {
              const linked = await resolveLinkedEntry(m, 'mesh', resolveUrl)
              if (!linked || load.signal.aborted) return null
              entry = linked.entry
              renameColormaps(entry, names.alias)
              const mesh = await NVDocument.prepareMesh(
                entry,
                load.signal,
                linked.file,
              )
              renameColormaps(mesh, names.unalias)
              meshEntries.set(mesh, { index, name: m.name, url: m.url })
              return mesh
            } catch (err) {
              if (load.signal.aborted) return null
              meshErrors[index] = documentLoadError('mesh', err, {
                index,
                name: m.name,
                url: m.url,
                resolvedUrl: entry.url,
              })
              return null
            }
          }),
        )
      ).filter((m) => m !== null)
      for (const err of meshErrors) if (err) errors.push(err)
    } catch (err) {
      load.abort()
      throw err
    } finally {
      names.release()
    }
    if (load.signal.aborted) return

    // Commit: replace the scene synchronously, so no other load interleaves.
    // From here a mesh or image load no longer cancels it.
    this._documentLoad = null
    this._documentTail = load
    try {
      const firstStream = volumes.findIndex((p) => p?.stream)
      if (doc.version < 12) {
        const saved = doc.volumes ?? []
        const code = options?.spatialUnit
          ? { m: 1, mm: 2, um: 3 }[options.spatialUnit]
          : documentSpatialUnit(saved, volumes)
        const { mm } = spatialUnit(code)
        scaleDocumentWorld(doc, mm, options?.fill ?? this._settingsFillPolicy)
        const unit = code === 3 ? 'um' : code === 1 ? 'm' : undefined
        if (unit) {
          // Volumes that state no unit were in the scene's too.
          for (const p of volumes)
            if (p && !p.image?.spatialUnit) p.entry.spatialUnit ||= code
          for (const mesh of meshes) {
            NVMesh.scaleMesh(mesh, mm)
            mesh.spatialUnit = unit
            mesh._sourceUnit = unit
          }
        }
      }
      const rest = firstStream < 0 ? [] : volumes.splice(firstStream)
      // A listener may start another load, so none runs until the scene is whole.
      const held: Event[] = []
      this._heldEvents = held
      let committed: { installed: (NVImage | null)[]; slideGen: number }
      try {
        committed = this._commitDocument(doc, restore, {
          volumes,
          rest,
          meshes,
          errors,
          atStart,
          fill: options?.fill ?? this._settingsFillPolicy,
        })
        // After the commit, which may rename them.
        reserved.push(...rest.flatMap((p) => (p ? { id: p.entry.id } : [])))
        this.model.reservedVolumes = reserved
      } finally {
        // Includes events the listeners emit, so the order holds.
        for (const event of held) this.dispatchEvent(event)
        this._heldEvents = null
      }
      await this._finishDocument(doc, load, restore, {
        rest,
        errors,
        meshEntries,
        backgroundSkipped,
        ...committed,
        resolveUrl,
      })
    } finally {
      releasePending()
      if (this._documentTail === load) this._documentTail = null
    }
  }

  /** Events emitted while a document commits; null otherwise. */
  private _heldEvents: Event[] | null = null

  /** The synchronous part of loadDocument: the scene becomes the document's. */
  private _commitDocument(
    doc: NVDocument.NVDocumentData,
    restore: SourceRestore,
    prepared: {
      volumes: PreparedDocumentVolume[]
      rest: PreparedDocumentVolume[]
      meshes: NVMeshType[]
      errors: DocumentLoadError[]
      atStart: {
        signals: Set<NVSignalType>
        volumes: Set<NVImage>
        meshes: Set<NVMeshType>
        slideGen: number
      }
      fill: SettingsFillPolicy | undefined
    },
  ): { installed: (NVImage | null)[]; slideGen: number } {
    const { volumes, rest, meshes, errors, atStart, fill } = prepared
    // It would write its own camera over the document's.
    this._animation?.stop('superseded')
    // closeDrawing turns this off, but the fill policy and `change` events need it.
    const wasDrawEnabled = this.model.draw.isEnabled
    this.closeDrawing()
    this.model.draw.isEnabled = wasDrawEnabled
    // A slide plane set since the load began wins over the document's.
    let slideGen = atStart.slideGen
    if (slideGen === this._slidePlaneGen || !this._slidePlane) {
      this.clearSlidePlane()
      slideGen = this._slidePlaneGen
    }
    const lateVolumes = this.model.volumes.filter(
      (v) => !atStart.volumes.has(v),
    )
    const lateMeshes = this.model.meshes.filter((m) => !atStart.meshes.has(m))
    this._clearVolumes(lateVolumes)
    this._clearMeshes(lateMeshes)
    for (const [name, cmap] of Object.entries(doc.colormaps ?? {}))
      this.addColormap(name, cmap)
    // Late volumes keep their ids; a document volume that clashes is renamed,
    // with the links to it.
    const entries = [...volumes, ...rest].flatMap((p) => p?.entry ?? [])
    const saved = doc.volumes ?? []
    const renamed = new Map<string | undefined, string>()
    for (const { id } of saved)
      if (id !== undefined && lateVolumes.some((v) => v.id === id))
        renamed.set(id, uniqueVolumeId(id, [...lateVolumes, ...saved]))
    if (renamed.size) {
      for (const e of entries) {
        e.id = renamed.get(e.id) ?? e.id
        e.modulationImage = renamed.get(e.modulationImage) ?? e.modulationImage
      }
    }
    // Loads deferred behind an earlier thumbnail would replace the document.
    this._deferredVolumes = null
    this._deferredMeshes = null
    // A half-drawn shape, the selection and annotation undo belong to the old
    // scene (#113).
    this._abandonAnnotationInProgress()
    this.model._annotationSelection = null
    this._annotationUndoStack.clear()

    // Apply non-data state (scene, config, display settings). Settings the
    // document omits are filled per the fill policy (default: reset to defaults).
    // applyDocumentToModel writes into the model directly, bypassing the
    // setters, so emit the `change` events they would have: one per key whose
    // value differs from before the load (a key the fill policy reset counts).
    const settingsBefore = snapshotSettings(this.model)
    // applyDocumentToModel also replaces the signal list on the model; announce
    // the removals it implies the way removeAllSignals would.
    const signalsBefore = [...this.model.signals]
    const annotationsBefore = this.model.annotations.map((a) => a.id)
    const customDataBefore = this.model.customData
    NVDocument.applyDocumentToModel(this.model, doc, fill, (index, sig, err) =>
      errors.push(
        documentLoadError('signal', err, {
          index,
          name: typeof sig?.name === 'string' ? sig.name : undefined,
        }),
      ),
    )
    // Shown once it loads (_finishDocument): set, it would defer other loads.
    this.model.ui.isThumbnailVisible = false
    // Late signals were announced already: they keep their ids and are not
    // announced again; a document signal that clashes is renamed instead.
    const lateSignals = signalsBefore.filter((s) => !atStart.signals.has(s))
    const docSignals = this.model.signals.splice(0)
    for (const s of docSignals)
      s.attachedToId = renamed.get(s.attachedToId) ?? s.attachedToId
    for (const s of [...lateSignals, ...docSignals]) this.model.addSignal(s)
    this.model.signals.push(...this.model.signals.splice(0, lateSignals.length))
    // Checked once resolved, so a filled default counts too; after the clear,
    // so it must not throw. Older documents saved 'gray'. One may embed a
    // 'Draw', which keeps that name for its volumes while the drawing shows
    // the bundled table (NVCmaps.drawingColorMap).
    const drawCmap: unknown = this.model.draw.colormap
    if (typeof drawCmap !== 'string' || !NVCmaps.isDrawingColormap(drawCmap)) {
      log.warn(
        `loadDocument: drawColormap ${JSON.stringify(drawCmap)} is not a label colormap with IDs in 1..255; using the default`,
      )
      this.model.draw.colormap = DRAW_DEFAULTS.colormap
    }
    for (let i = 0; i < signalsBefore.length; i++) {
      if (lateSignals.includes(signalsBefore[i])) continue
      this.emit('signalRemoved', { signal: signalsBefore[i], index: i })
    }
    this.emit('annotationChanged', {
      action: 'load',
      added: this.model.annotations.map((a) => a.id),
      updated: [],
      removed: annotationsBefore,
    })
    // A document saves a known matcap by name; apply its URL.
    const matcap: unknown = doc.volume?.matcap
    if (matcap !== undefined) {
      this.model.volume.matcap =
        typeof matcap === 'string'
          ? matcapFromName(matcap, this.opts.matcaps)
          : VOLUME_DEFAULTS.matcap
    }
    this.emitSettingsChanges(settingsBefore)
    if (this.model.customData !== customDataBefore) {
      this.emit('change', {
        property: 'customData',
        value: this.model.customData,
      })
    }

    // Volumes up to the first streamed one install now; that one loads
    // asynchronously, so it and the rest install in order after the commit.
    // Reconstruction goes through the model (_finishDocument updates the
    // GPU), so emit the events the controller's addVolume/addMesh/
    // addSignal would have: each after its item is in the collection.
    const installed = volumes.map((p) =>
      this._installDocumentVolume(p, restore),
    )
    // Late volumes keep their ids and stack after those installed here.
    this.model.volumes.push(...this.model.volumes.splice(0, lateVolumes.length))
    this.model.meshes = [...meshes, ...lateMeshes]
    this.model._setupPivot3D()
    for (const mesh of meshes) this.emit('meshLoaded', { mesh })
    for (const signal of docSignals) this.emit('signalLoaded', { signal })
    // The document owns its graph (#992). Only the spectrum of a volume added
    // meanwhile is still automatic: _clearVolumes retired any other.
    this._autoShowedGraph = false
    this._isGraphVisibleSet = true
    return { installed, slideGen }
  }

  private _installDocumentVolume(
    p: PreparedDocumentVolume,
    restore: SourceRestore,
  ): NVImage | null {
    if (!p?.image) return null
    restore.pending.delete(p.image)
    const volume = NVDocument.installVolume(this.model, p.image, p.entry)
    this.emit('volumeLoaded', { volume })
    return volume
  }

  /**
   * The part of loadDocument after its commit: the thumbnail, streamed
   * volumes, GPU upload, drawing and slide plane. A scene or volume load
   * cancels it.
   */
  private async _finishDocument(
    doc: NVDocument.NVDocumentData,
    load: AbortController,
    restore: SourceRestore,
    tail: {
      rest: PreparedDocumentVolume[]
      errors: DocumentLoadError[]
      meshEntries: ReadonlyMap<NVMeshType, DocumentEntryMeta>
      backgroundSkipped: boolean
      installed: (NVImage | null)[]
      slideGen: number
      resolveUrl?: DocumentUrlResolver
    },
  ): Promise<void> {
    const {
      rest,
      errors,
      meshEntries,
      backgroundSkipped,
      installed,
      resolveUrl,
    } = tail
    const reserved = this.model.reservedVolumes
    // The commit replaced the scene on the CPU; the view must not keep the
    // old scene's released resources across the awaits below.
    await this._updateGLChanged()
    for (const f of await this._removeFailedMeshes([...meshEntries.keys()]))
      errors.push(documentLoadError('mesh', f.error, meshEntries.get(f.mesh)))
    if (load.signal.aborted) return
    // A document's fontScale/fontMinSize take effect at resize (#377).
    this.resize()
    // Restore thumbnail if present in document
    const savedThumbnail = this.model.ui.thumbnailUrl
    // A thumbnail is decoration: one that cannot load (relative path,
    // offline, blocked) must not cost the document its data.
    let thumbnailUrl: string | null = savedThumbnail
    try {
      if (savedThumbnail && resolveUrl) {
        const link = await resolveUrl(savedThumbnail, 'thumbnail')
        // Not an object URL: a rebuilt view reads it again.
        thumbnailUrl =
          link instanceof File
            ? `data:${link.type};base64,${bytesToBase64(new Uint8Array(await link.arrayBuffer()))}`
            : link
        if (load.signal.aborted) return
      }
      if (thumbnailUrl) {
        this.model.ui.thumbnailUrl = thumbnailUrl
        this.opts.thumbnail = thumbnailUrl
        this.isThumbnailVisible = true
        if (this.view) await this.view.loadThumbnail(thumbnailUrl)
        this.drawScene()
      }
    } catch (err) {
      log.warn(
        `loadDocument: thumbnail not loaded: ${NVLoader.safeErrorMessage(err, savedThumbnail, thumbnailUrl)}`,
      )
      // The setter replays loads deferred behind it; a newer document's own
      // thumbnail is not ours to hide.
      if (this._documentTail === load) this.isThumbnailVisible = false
    }

    for (const p of rest) {
      if (load.signal.aborted) return
      if (!p?.stream) {
        if (p) reserved.shift()
        installed.push(this._installDocumentVolume(p, restore))
        continue
      }
      restore.pending.delete(p.stream)
      // Added (and announced) through addVolume, like loadChunkedVolume.
      const { entry } = p
      const saved = entry.source as NonNullable<typeof entry.source>
      installed.push(
        await restoreStreamedVolume(
          this,
          { ...entry, source: saved },
          p.stream,
          restore,
          reserved[0],
          (err) => {
            errors.push(
              documentLoadError('volume', err, {
                index: p.index,
                name: entry.name,
                url: saved.descriptor.url,
              }),
            )
          },
        ),
      )
      reserved.shift()
    }
    if (rest.length) await this._updateGLChanged()
    if (load.signal.aborted) return

    // Restore drawing from RLE-encoded bitmap in document. It is drawn on the
    // document's first volume; if that one was skipped, or is no longer the
    // background, there is nowhere for it to go.
    const back = installed[0]
    if (doc.drawingBitmapRLE && (!back || this.volumes[0] !== back)) {
      const message = 'drawing is not loaded: its volume is not the background'
      log.warn(`loadDocument: ${message}`)
      if (!backgroundSkipped)
        errors.push(documentLoadError('drawing', new Error(message)))
    } else if (doc.drawingBitmapRLE && back) {
      const [, nx, ny, nz] = back.hdr.dims
      const voxels = nx * ny * nz
      // Check the claimed length before anything of that size is allocated.
      if (doc.drawingBitmapLength !== voxels) {
        const message = `drawing length ${doc.drawingBitmapLength} does not match volume ${voxels}`
        log.warn(`loadDocument: ${message}`)
        errors.push(documentLoadError('drawing', new Error(message)))
      } else if (rleLength(doc.drawingBitmapRLE) !== voxels) {
        const message = `drawing data does not fill its volume's ${voxels} voxels`
        log.warn(`loadDocument: ${message}`)
        errors.push(documentLoadError('drawing', new Error(message)))
      } else {
        const dv = createDrawingVolume(back)
        dv.img = decodeRLE(doc.drawingBitmapRLE, doc.drawingBitmapLength)
        this._drawingGeneration++ // a loadDrawing still reading loses to this
        this._installDrawing(dv, 'load')
        if (load.signal.aborted) return
      }
    }

    // Restore a registered slide plane + its slide-space drawing (v8+).
    if (doc.slidePlane) {
      const sp = doc.slidePlane
      const slideMeta = {
        name: sp.manifest?.name,
        url: sp.manifestUrl ?? sp.source?.url,
        resolvedUrl: sp.source?.url,
      }
      try {
        await this._restoreSlidePlaneFromDoc(
          sp,
          restore,
          tail.slideGen,
          (err) => errors.push(documentLoadError('slidePlane', err, slideMeta)),
        )
        if (load.signal.aborted) return
      } catch (err) {
        if (load.signal.aborted) return
        const failure = documentLoadError('slidePlane', err, slideMeta)
        log.warn(
          `loadDocument: failed to restore slide plane: ${failure.message}`,
        )
        errors.push(failure)
      }
    }
    if (load.signal.aborted) return
    if (doc.legacyCrosshairPos && back?.frac2mm) {
      this.crosshairPos = this.model.mm2scene(
        vec3.transformMat4(vec3.create(), doc.legacyCrosshairPos, back.frac2mm),
      )
    } else {
      this._emitLocation(NaN, true)
    }
    if (load.signal.aborted) return // a listener loaded something else
    errors.sort(compareDocumentLoadErrors)
    this.emit('documentLoaded', { errors })
  }
}
