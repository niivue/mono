import type { ByteLruStats } from '@/byteLru'
import type { SlicePointerEvent } from '@/extension/types'
import type {
  AffineMatrix,
  BackendType,
  DragReleaseInfo,
  MeshUpdate,
  NiiVueLocation,
  NVImage,
  NVMesh,
  NVSignal,
  ViewHitTest,
  VolumeUpdate,
} from '@/NVTypes'
import type { FrameReport } from '@/view/NVPerfMarks'

// ============================================================
// Event detail types
// ============================================================

export type FrameChangeDetail = { volume: NVImage; frame: number }
export type VolumeLoadedDetail = { volume: NVImage }
export type MeshLoadedDetail = { mesh: NVMesh }
export type DocumentLoadErrorKind =
  | 'volume'
  | 'mesh'
  | 'signal'
  | 'drawing'
  | 'slidePlane'
/** An item a `loadDocument()` call could not restore. */
export type DocumentLoadError = {
  kind: DocumentLoadErrorKind
  /** Zero-based index in the document's list, for volumes, meshes and signals. */
  index?: number
  /** Entry name from the document, when set. */
  name?: string
  /** Entry URL from the document, when set. */
  url?: string
  /** Human-readable reason the item failed to load. */
  message: string
  /** Underlying thrown error or failure value. */
  error: unknown
}
export type DocumentLoadedDetail = {
  /** Scene items the document could not restore (empty when all loaded). */
  errors: DocumentLoadError[]
}
export type VolumeRemovedDetail = { volume: NVImage; index: number }
export type MeshRemovedDetail = { mesh: NVMesh; index: number }
export type SignalLoadedDetail = { signal: NVSignal }
export type SignalRemovedDetail = { signal: NVSignal; index: number }
export type SignalLocationDetail = {
  /** selected x-axis value (ppm, Hz, time, or sample index) */
  xValue: number
  xLabel: string
  values: { label: string; value: number; color: number[] }[]
  /** preformatted status-bar string */
  string: string
}
/**
 * The signal graph's visible x-range changed (zoom, pan, reset, wheel-follow, or
 * the explicit-range auto-reset). Lets a host UI (e.g. ppm-range sliders) stay in
 * sync with the in-graph pan/zoom controls.
 */
export type GraphRangeChangeDetail = {
  /** visible window [min, max] in axis data units (ppm, Hz, time, sample index) */
  min: number
  max: number
  /** the full extent the window sits within ([min, max] when not zoomed) */
  full: [number, number]
  /** axis label (e.g. 'Chemical shift (ppm)', 'Time (s)') */
  axisLabel: string
  /** true when zoomed/panned (a strict sub-range of `full`), false at full view */
  isWindowed: boolean
}
export type AzimuthElevationChangeDetail = {
  azimuth: number
  elevation: number
}
export type ClipPlaneChangeDetail = { clipPlane: number[] }
export type SliceTypeChangeDetail = { sliceType: number }
export type PenValueChangedDetail = { penValue: number }
export type DrawingChangedDetail = {
  action: 'stroke' | 'create' | 'close' | 'undo' | 'redo' | 'load' | 'update'
  /**
   * The inclusive RAS voxel box every voxel this change touched lies in, when
   * it is known (pen, fill and shape edits). Absent: any voxel may have changed.
   */
  box?: { min: [number, number, number]; max: [number, number, number] }
}
export type DrawingEnabledDetail = { isEnabled: boolean }
/** A click-to-segment ("magic wand") fill finished. */
export type ClickToSegmentDetail = {
  /** Seed voxel (RAS ijk) the region grew from. */
  seed: [number, number, number]
  /** Pen value painted into the drawing. */
  penValue: number
  /** Voxels the fill painted. */
  voxelCount: number
  /** Volume of the segmented region. */
  mm3: number
  /** `mm3 / 1000`. */
  mL: number
  /** True when the grow stopped at the voxel cap rather than at a boundary. */
  hitCap: boolean
  /** True when the grow was confined to the clicked slice (`drawClickToSegmentIs2D`). */
  is2D: boolean
}
export type PropertyChangeDetail = { property: string; value: unknown }
export type PointerUpDetail = {
  /** CSS pixels from the canvas's top left (`offsetX`, `offsetY`). */
  x: number
  y: number
  button: number
  /** The tile under the pointer, as `hitTest` gives it; null when there is none. */
  hit: ViewHitTest | null
}
export type VolumeUpdatedChanges = VolumeUpdate & {
  affine?: AffineMatrix
}
export type VolumeUpdatedDetail = {
  volumeIndex: number
  volume: NVImage
  changes: VolumeUpdatedChanges
}
export type MeshUpdatedDetail = {
  meshIndex: number
  mesh: NVMesh
  changes: MeshUpdate
}
export type ViewAttachedDetail = {
  canvas: HTMLCanvasElement
  backend: BackendType
}
export type CanvasResizeDetail = { width: number; height: number }
export type AnnotationChangedDetail = {
  /**
   * What changed the annotations: `draw` a shape the user just finished, `add`
   * addAnnotation, `replace` replaceAnnotations or a volume that calibrates the background, `resize` a handle drag, `move` a body drag (Edit), `erase`
   * an eraser stroke, `text` setAnnotationText, `delete` removeAnnotation(s),
   * `clear`, `undo`, `redo`, `load` loadAnnotationsJSON or a document.
   */
  action:
    | 'draw'
    | 'add'
    | 'replace'
    | 'resize'
    | 'move'
    | 'erase'
    | 'text'
    | 'delete'
    | 'clear'
    | 'undo'
    | 'redo'
    | 'load'
  /** Ids of annotations this change added, so a listener need not diff. */
  added: string[]
  /** Ids of annotations whose geometry, stats or text changed. */
  updated: string[]
  /** Ids of annotations this change removed. */
  removed: string[]
}
export type ColormapAddedDetail = { name: string }
export type VolumeOrderChangedDetail = { volumes: NVImage[] }

/**
 * Snapshot of the chunk-streaming counters, carried by `chunkStreamProgress`
 * and `chunkStreamIdle`. Same shape as the non-null return of
 * `chunkStreamStats()`, and the counters read back the same values at emit
 * time, so a listener may use either the `detail` or the method.
 *
 * `chunkStreamProgress` fires on a drawn frame while streaming is outstanding
 * (`pending + inFlight > 0`), and only when a count changed since the last
 * emission — the render loop's own cadence bounds the rate, no timer involved.
 *
 * `chunkStreamIdle` fires when the stream settles: a drawn frame observed
 * `pending + inFlight > 0`, and a later drawn frame is complete — nothing
 * queued or mid-upload for the working set that frame requested, and no brick
 * still cross-fading in. It is emitted after that frame's draw has been
 * submitted, so the canvas shows every brick the frame asked for and a
 * listener may capture it. `resident < total` on that frame is normal under a
 * residency budget: idle means the visible working set is resident, not the
 * whole plan. It never fires on a view that is attached but has not streamed
 * (the counters are zeroed, not null, in that state — idle is defined on the
 * transition, not on the zeros). Streaming that resumes (e.g. a camera move
 * requests new bricks) re-arms it, so it can fire once per settle, not once
 * per volume.
 */
export type ChunkStreamDetail = {
  resident: number
  /** Bricks queued for upload, plus channel-stack chunks awaiting their fuse. */
  pending: number
  inFlight: number
  total: number
  staleDropped: number
  predicted: number
  /** Replaced bricks still drawn by a `keepUntilCovered` swap, and their GPU bytes. */
  retiring: number
  retiringBytes: number
  decoded: ByteLruStats
}

/**
 * The cheap per-frame subset of {@link ChunkStreamDetail}: a sum of the chunk
 * managers' counters, with no decoded-tier walk or allocation. The views pass
 * these to the `onChunkStream` hook once per drawn frame; the full snapshot is
 * taken lazily, only when an event actually fires.
 */
export type ChunkStreamCounts = Pick<
  ChunkStreamDetail,
  'resident' | 'pending' | 'inFlight' | 'total'
>

/**
 * Per-frame render performance report. Emitted after every render
 * while `nv.perf.enabled` is true. `tag` is the action source set via
 * `nv.perf.tagFrame(...)` (or by an interaction handler) before the
 * frame, or `null` for frames triggered by programmatic property
 * mutation.
 */
export type PerfFrameDetail = FrameReport

// ============================================================
// Event map: event name → detail type
// ============================================================

export interface NVEventMap {
  // User interaction
  locationChange: NiiVueLocation
  /** Legend navigation, even when this view has no points for the label. */
  legendLabelClick: {
    label: string
    labelValue?: number
    centroid?: [number, number, number]
  }
  frameChange: FrameChangeDetail
  dragRelease: DragReleaseInfo
  pointerUp: PointerUpDetail
  /** After the second pointerUp of a double-click. */
  doubleClick: PointerUpDetail
  /** Pointer over a 2D slice voxel (move, or release). */
  slicePointerMove: SlicePointerEvent
  slicePointerUp: SlicePointerEvent
  slicePointerLeave: undefined

  // Loading
  volumeLoaded: VolumeLoadedDetail
  meshLoaded: MeshLoadedDetail
  volumeRemoved: VolumeRemovedDetail
  meshRemoved: MeshRemovedDetail
  signalLoaded: SignalLoadedDetail
  signalRemoved: SignalRemovedDetail
  signalLocationChange: SignalLocationDetail
  graphRangeChange: GraphRangeChangeDetail
  documentLoaded: DocumentLoadedDetail

  // View lifecycle
  viewAttached: ViewAttachedDetail
  viewDestroyed: undefined
  canvasResize: CanvasResizeDetail

  // View control
  azimuthElevationChange: AzimuthElevationChangeDetail
  clipPlaneChange: ClipPlaneChangeDetail
  sliceTypeChange: SliceTypeChangeDetail

  // Data updates
  volumeUpdated: VolumeUpdatedDetail
  meshUpdated: MeshUpdatedDetail

  // Drawing
  penValueChanged: PenValueChangedDetail
  drawingChanged: DrawingChangedDetail
  drawingEnabled: DrawingEnabledDetail
  clickToSegment: ClickToSegmentDetail

  // Annotations
  annotationChanged: AnnotationChangedDetail
  /** An annotation undo step was recorded; `seq` names it (annotationUndoTop). */
  annotationHistoryPush: { seq: number }

  // Volume ordering
  volumeOrderChanged: VolumeOrderChangedDetail

  // Asset registration
  colormapAdded: ColormapAddedDetail

  // Chunk streaming (oversized volumes)
  chunkStreamProgress: ChunkStreamDetail
  chunkStreamIdle: ChunkStreamDetail

  // Render performance (only fires while nv.perf.enabled)
  perfFrame: PerfFrameDetail

  // Generic property change
  change: PropertyChangeDetail
}

// ============================================================
// Typed addEventListener/removeEventListener
// ============================================================

export type NVEventListener<K extends keyof NVEventMap> =
  NVEventMap[K] extends undefined
    ? (evt: Event) => void
    : (evt: CustomEvent<NVEventMap[K]>) => void

export interface NVEventTarget extends EventTarget {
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
}
