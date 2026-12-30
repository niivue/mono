import { mat4, vec3 } from 'gl-matrix'
import { ByteLru } from '@/byteLru'
import * as NVCmaps from '@/cmap/NVCmaps'
import { tileFootprint } from '@/control/tileFootprint'
import { log } from '@/logger'
import { NiiDataType, SLICE_TYPE } from '@/NVConstants'
import type NiiVue from '@/NVControlBase'
import type { PropertyChangeDetail } from '@/NVEvents'
import type {
  NVImage,
  TypedVoxelArray,
  VolumeChunkSource,
  VolumeSourceDescriptor,
} from '@/NVTypes'
import { isAbortError } from '@/slide/slideSource'
import { chunkRegions, regionKey } from '@/view/chunkStackFuse'
import { isRgbaDatatype } from '@/view/NVRenderVolumeData'
import { chunkedDisplayKey } from '@/volume/orientChunked'
import type {
  BudgetPlan,
  BudgetPlanContext,
  BudgetPlanOptions,
  BudgetPlanSpec,
  PlanShapeOptions,
  ResolvedOptions,
  SwapPolicy,
} from './budgetPlans'
import {
  FLOOR_BYTES_PER_VOXEL,
  resolveBudgetPlan,
  slicesFloorLevel,
} from './budgetPlans'
import type { ChunkedVolumeSource } from './ChunkedVolumeSource'
import { DEFAULT_CHUNK_RESIDENCY_BYTES } from './ChunkStreamRenderer'
import {
  type ChunkPlan,
  CUBIC_MIN_HALO,
  chunkVolumeMultiLOD,
  type MultiLodBounds,
  type SliceView,
  type Vec3f,
  type Vec3i,
} from './chunking'
import { createStreamingNVImage } from './streamingVolume'
import {
  calMinMaxFrame,
  expandRgbToRgba,
  getBitsPerVoxel,
  getTypedArrayConstructor,
  normalizeSpatialUnit,
  robustDisplayWindow,
  toAlignedVoxelView,
  voxelIntensity,
} from './utils'

/**
 * Options for {@link NiiVue.loadChunkedVolume}. The plan-shaping half lives in
 * {@link BudgetPlanOptions} (`budgetPlan` plus the individual knobs it layers
 * under); everything here is display state for the streamed volume itself.
 */
/** `v` when it is a finite number, else `fallback` (unset, NaN or null). */
function windowOr(v: number | null | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function floorArrayConstructor(datatypeCode: number) {
  return isRgbaDatatype(datatypeCode)
    ? Uint8Array
    : getTypedArrayConstructor(datatypeCode)
}

function sameRadius(a: number | Vec3f, b: number | Vec3f): boolean {
  if (typeof a === 'number' || typeof b === 'number') return a === b
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

export interface ChunkedVolumeOptions extends BudgetPlanOptions {
  /**
   * Display window minimum. Unset: a CT colormap's window, else the sampled
   * data's robust minimum. NaN (or null): the sampled robust minimum.
   */
  calMin?: number
  /**
   * Display window maximum. Unset: a CT colormap's window, else the sampled
   * data's robust maximum. NaN (or null): the sampled robust maximum.
   */
  calMax?: number
  /** Colormap name (default 'gray'). */
  colormap?: string
  /** Layer opacity 0-1 (default 1). */
  opacity?: number
  /** Whether values below calMin are transparent (default true). */
  isTransparentBelowCalMin?: boolean
  /** Display name / id for the volume (default 'chunked volume'). */
  name?: string
  id?: string
  /** Max concurrent source fetches (default 6; bounds the request flood). */
  maxConcurrentLoads?: number
  /** First time point shown (default 0); see {@link NVChunkedVolume.setFrame}. */
  frame?: number
  /**
   * Volumes whose frame sources share this object switch time points together
   * (`setFrame4D` on any member moves all). Default: this volume alone.
   */
  frameGroup?: object
  /** Saved in documents so `loadDocument` can reopen this volume. */
  descriptor?: VolumeSourceDescriptor
}

/**
 * Byte budgets read when a volume is built; tests shrink them.
 * `frameStagingBytes`: what a frame switch fetches of the current plan before
 * it commits, nearest the focus first, for the whole frame group, floors
 * included (the rest stream after); every member always stages its floor and
 * one brick. `readoutBytes`: cap on the decoded bytes the exact voxel readout
 * keeps, shared by every streamed volume of the viewer: the decoded tier's own
 * cap, as its bricks are the very buffers the tier holds for the same plan, so
 * below the cap they cost no extra memory.
 */
export const chunkedVolumeBudgets = {
  frameStagingBytes: 64 * 1024 ** 2,
  readoutBytes: 384 * 1024 ** 2,
}

/** What a frame switch fetched before it commits. */
interface StagedFrame {
  bricks: Map<string, Uint8Array>
  floor: NVImage | null
  /** The window probe re-read for the frame, when there is no floor. */
  probe: NVImage | null
}

/** Wait for `p`; an abort ends the wait with the abort reason. */
function untilAborted(p: Promise<void>, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
    void p.then(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    })
  })
}

/**
 * Size guards for the auto-built coarse floor. It is oriented into ONE RGBA
 * texture, so 256^3 voxels costs ~67 MB — negligible beside the default brick
 * budget — while the edge cap keeps it inside the 3D texture dimension every
 * WebGL2/WebGPU device in practice provides. A pyramid whose COARSEST level is
 * bigger than this gets no floor rather than a multi-second stall on load.
 */
const COARSE_FLOOR_MAX_VOXELS = 256 ** 3
const COARSE_FLOOR_MAX_EDGE = 512

/**
 * Edge cap for the window probe used when there is NO coarse floor to read
 * (the floor was disabled, or the coarsest level is over the floor caps above).
 * A centred crop of the coarsest level, capped here, is enough to place a
 * 2%-98% window and costs one bounded fetch.
 */
const WINDOW_PROBE_MAX_EDGE = 64

// View settings that can move or resize a 2D slice tile ('slices' re-plans on
// these; canvasResize is subscribed apart).
const SLICE_LAYOUT_PROPERTIES = new Set([
  'pan2Dxyzmm',
  'sliceType',
  'mosaicString',
  'showRender',
  'multiplanarType',
  'heroFraction',
  'heroSliceType',
  'heroPosition',
  'isEqualSize',
  'isMosaicCentered',
  'tileMargin',
  'layoutInset',
  'isRadiological',
  'isSagittalNoseLeft',
  'sliceAlignment',
  'rotation2D',
  'isFlipped2DHorizontal',
  'isFlipped2DVertical',
  'isSingleViewFillCanvas',
  'customLayout',
  'isColorbarVisible',
  'isGraphVisible',
  'isLegendVisible',
])

/** Host settings that decide whether chunks carry a gradient texture. */
const LIGHTING_PROPERTIES = new Set([
  'volumeIllumination',
  'volumeGradientOpacity',
  'volumeSilhouette',
])

// --- pure helpers (unit-tested; no controller needed) -----------------------

/**
 * Nudge a focus centre off exact octree cell boundaries. A focus ball straddling
 * a boundary forces the bricks on BOTH sides to the finest level, which can blow
 * the budget and collapse the whole plan to a coarse floor; the small asymmetric
 * bias keeps the finest core inside one cell so the brick count stays stable.
 * The centre always stays inside [0, common] per axis: on a thin axis whose
 * extent is below the bias band (common < 2*bias) the clamp collapses to
 * common/2, so the focus is never pushed outside the volume (which would
 * inflate every brick's distance on that axis and starve the finest core).
 */
export function focusCenterBiased(
  common: Vec3i,
  frac: Vec3f,
  cellEdge: number,
): Vec3f {
  const bias: Vec3f = [cellEdge * 0.31, cellEdge * 0.17, cellEdge * 0.23]
  const axis = (i: number): number => {
    const lo = Math.min(bias[i], common[i] / 2)
    const hi = Math.max(common[i] - bias[i], common[i] / 2)
    return Math.min(hi, Math.max(lo, frac[i] * common[i] + bias[i]))
  }
  return [axis(0), axis(1), axis(2)]
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x))

/**
 * Convert a world-mm point to a volume's [0,1] texture fraction via the inverse
 * of its `frac2mm`, so the focus is correct even when the streamed volume does
 * not span the scene AABB or sits on a non-identity-oriented grid. Returns null
 * when `frac2mm` is singular. Clamps to [0,1]: a crosshair outside the volume
 * yields an edge focus, never an off-grid centre.
 */
export function mmToVolumeFraction(frac2mm: mat4, mm: Vec3f): Vec3f | null {
  const inv = mat4.create()
  if (!mat4.invert(inv, frac2mm)) return null
  const out = vec3.create()
  vec3.transformMat4(out, vec3.fromValues(mm[0], mm[1], mm[2]), inv)
  return [clamp01(out[0]), clamp01(out[1]), clamp01(out[2])]
}

/** Deep-copy caller bounds so a later mutation cannot alter a stored focus. */
function cloneBounds(bounds: MultiLodBounds[] | undefined): MultiLodBounds[] {
  return (bounds ?? []).map((b) => ({
    min: [b.min[0], b.min[1], b.min[2]],
    max: [b.max[0], b.max[1], b.max[2]],
  }))
}

/**
 * Build a crosshair-focused multi-LOD plan for a source at a focus + radius.
 * Takes only the plan-shaping options: the coarse floor is a display backdrop,
 * not an input to the octree.
 *
 * The octree is subdivided around a BIASED centre (see {@link focusCenterBiased})
 * for stability, while the exact focus is passed as `reserveCenter` so the
 * brick under the crosshair is always at the finest level. A `'none'` focus has
 * no crosshair to reserve, so no finest-detail branch is pinned (whether the
 * plan is uniform still depends on `radius` and the other options).
 * `focusBounds` are passed
 * through as `reserveBounds` (see {@link MultiLodFocus.reserveBounds}).
 */
export function planForFocus(
  source: ChunkedVolumeSource,
  focusFrac: Vec3f,
  radius: number | Vec3f,
  o: PlanShapeOptions & Partial<Pick<ResolvedOptions, 'focus'>>,
  focusBounds?: MultiLodBounds[],
  bytesPerVoxel = 8,
): ChunkPlan {
  const levelDims = source.levels.map((l) => l.shape)
  const common = levelDims[0]
  const center = focusCenterBiased(common, focusFrac, o.cellEdge)
  // Clamp just inside the volume so the point always falls in some brick.
  const reserveCenter: Vec3f | undefined =
    o.focus === 'none'
      ? undefined
      : [
          Math.max(0, Math.min(common[0] - 1e-3, focusFrac[0] * common[0])),
          Math.max(0, Math.min(common[1] - 1e-3, focusFrac[1] * common[1])),
          Math.max(0, Math.min(common[2] - 1e-3, focusFrac[2] * common[2])),
        ]
  return chunkVolumeMultiLOD(
    levelDims,
    {
      center,
      radius,
      // A bounds reservation supersedes the centre branch (the planner ignores
      // reserveCenter when bounds are present), so skip the dead work.
      reserveCenter: focusBounds?.length ? undefined : reserveCenter,
      reserveBounds: focusBounds,
    },
    o.deviceLimit,
    {
      cellEdge: o.cellEdge,
      gridDims: o.gridDims,
      haloSize: o.halo,
      detail: o.detail,
      minLevel: o.minLevel,
      budgetBytes: o.budgetBytes,
      bytesPerVoxel,
      maxBricks: o.maxBricks,
    },
  )
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

/** Base of withRetry's exponential backoff: 80, 160, 320 ms, ... */
const RETRY_BASE_DELAY_MS = 80

async function withRetry<T>(
  fn: () => Promise<T>,
  attempts: number,
  baseDelayMs = RETRY_BASE_DELAY_MS,
): Promise<T> {
  let lastErr: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      // An abort is the caller saying it no longer wants the bytes. Retrying
      // it would re-issue a read nobody is waiting for.
      if (isAbortError(err)) throw err
      // A refused/dropped connection under load ("Failed to fetch" / TypeError)
      // is transient; a real error (bad range, decode, 404-as-throw) is not.
      const transient =
        err instanceof TypeError ||
        (err instanceof Error && /failed to fetch/i.test(err.message))
      if (!transient || i === attempts - 1) throw err
      await delay(baseDelayMs * 2 ** i)
    }
  }
  throw lastErr
}

/**
 * Coerce a caller-supplied count option to a finite positive integer.
 *
 * Both consumers are safety limits, so every unusable input has to land on a
 * value that still makes progress and still bounds the work:
 *  - 0, negative, NaN, fractional: a 0 concurrency cap would deadlock
 *    acquire() — no slot ever frees, so no fetch ever starts — and 0 attempts
 *    would fetch nothing at all.
 *  - Infinity: it survives both Math.floor and Math.max, and would defeat the
 *    very limit it is asked to impose — an unbounded concurrency cap floods
 *    the connection pool, and unbounded attempts retry a transient failure
 *    forever on a backoff that overflows to Infinity (a delay that never
 *    resolves, hanging that read for good).
 */
function positiveIntOption(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.max(1, Math.floor(value) || 1)
}

/** One region read of a {@link ChunkedVolumeSource}: level, region and frame. */
export interface SourceRegionRead {
  levelIndex: number
  texOrigin: Vec3i
  texDims: Vec3i
  bytesPerVoxel: number
  frame: number
  signal?: AbortSignal
}

interface SourceReaderOptions {
  maxConcurrentLoads: number
  retryAttempts: number
  /**
   * Base of the retry backoff in ms (default RETRY_BASE_DELAY_MS). Only
   * tests pass it, so a retry does not wait out the real backoff.
   */
  retryDelayMs?: number
  /** Called once per decoded region, however many requests share it. */
  onChunk?: (bytes: Uint8Array, req: SourceRegionRead) => void
}

/**
 * Read regions of a {@link ChunkedVolumeSource}: bound in-flight fetches to
 * `maxConcurrentLoads` (so a big focus never floods the connection pool),
 * retry transient failures, and dedup concurrent requests for the same region
 * and frame. In-flight entries are dropped on settle so resolved buffers are
 * not retained (residency/eviction is the renderer's job). One reader serves
 * every frame, so the bound holds across a time scrub.
 */
export function createSourceRegionReader(
  source: ChunkedVolumeSource,
  opts: SourceReaderOptions,
): (req: SourceRegionRead) => Promise<Uint8Array> {
  // Clamp at the point the options are consumed; see positiveIntOption.
  const maxConcurrent = positiveIntOption(opts.maxConcurrentLoads)
  const totalAttempts = positiveIntOption(opts.retryAttempts)
  // One entry per in-flight REGION, which several chunk requests may share (a
  // plan swap changes the chunk index but not the region). `waiters` counts
  // the callers still interested: the underlying read is aborted only when the
  // last of them gives up, so one cancelled chunk cannot cancel its twin.
  const inflight = new Map<string, InflightRead>()
  let active = 0
  const waiters: Array<() => void> = []
  const acquire = (): Promise<void> => {
    if (active < maxConcurrent) {
      active++
      return Promise.resolve()
    }
    // At capacity: queue WITHOUT incrementing. release() hands a waiter the freed
    // slot directly (active unchanged on hand-off), so `active` can never exceed
    // the cap through a deferred increment.
    return new Promise<void>((resolve) => waiters.push(resolve))
  }
  const release = (): void => {
    const nextWaiter = waiters.shift()
    if (nextWaiter) nextWaiter()
    else active--
  }

  return (req) => {
    const { levelIndex, texOrigin, texDims, bytesPerVoxel, frame, signal } = req
    // Content key (frame + level + region), stable across plan swaps where
    // the chunk INDEX changes but the fetched region does not.
    const key = `${frame}|${levelIndex}|${texOrigin.join(',')}|${texDims.join(',')}`
    const cached = inflight.get(key)
    // An aborted read only settles to its AbortError: start a fresh one.
    if (cached && !cached.controller.signal.aborted) {
      cached.waiters++
      return joinRead(cached, signal)
    }
    const controller = new AbortController()
    const promise = acquire()
      .then(() => {
        // Withdrawn while queued: give the slot back without fetching.
        if (controller.signal.aborted) throw controller.signal.reason
        return withRetry(
          () =>
            source.fetchChunk({
              levelIndex,
              texOrigin,
              texDims,
              bytesPerVoxel,
              signal: controller.signal,
              ...(frame !== 0 && { frame }),
            }),
          totalAttempts,
          opts.retryDelayMs,
        )
      })
      .finally(() => release())
    const entry: InflightRead = { promise, controller, waiters: 1 }
    inflight.set(key, entry)
    const joined = joinRead(entry, signal)
    // Drop the in-flight entry on settle. Attach cleanup as BOTH handlers of a
    // .then so the derived promise resolves even when `promise` rejects (a
    // brick that exhausts retries) — a bare `.finally` here would re-raise into
    // an unobserved promise. Callers still receive the original promise (and
    // its rejection); this derived promise is intentionally not returned.
    const cleanup = (): void => {
      if (inflight.get(key) === entry) inflight.delete(key)
    }
    promise.then(cleanup, cleanup)
    const onChunk = opts.onChunk
    if (onChunk)
      promise.then(
        (bytes) => onChunk(bytes, req),
        () => {},
      )
    return joined
  }
}

/**
 * The renderer `VolumeChunkSource` for one frame: dispatch each brick to its
 * own pyramid level (`desc.sourceLevel`) through `read`. `staged` holds bricks
 * a frame switch fetched before it committed; each is handed out once.
 */
function frameChunkLoader(
  read: (req: SourceRegionRead) => Promise<Uint8Array>,
  frame: number,
  staged?: Map<string, Uint8Array>,
): VolumeChunkSource {
  return (request) => {
    const levelIndex = request.desc.sourceLevel ?? 0
    const { texOrigin, texDims } = request.desc
    if (staged?.size) {
      const key = regionKey(levelIndex, texOrigin, texDims)
      const bytes = staged.get(key)
      if (bytes) {
        staged.delete(key)
        return Promise.resolve(bytes)
      }
    }
    return read({
      levelIndex,
      texOrigin,
      texDims,
      bytesPerVoxel: request.bytesPerVoxel,
      frame,
      signal: request.signal,
    })
  }
}

/** One in-flight region read, shared by every caller that asked for it. */
interface InflightRead {
  promise: Promise<Uint8Array>
  controller: AbortController
  waiters: number
}

/**
 * Register one caller's interest in an in-flight read, and abort the read once
 * every caller has withdrawn. A caller with no signal never withdraws, so a
 * renderer that supplies none behaves exactly as it did before. Returns the
 * read as this caller sees it.
 */
function joinRead(
  entry: InflightRead,
  signal: AbortSignal | undefined,
): Promise<Uint8Array> {
  if (!signal) return entry.promise
  const withdraw = (): void => {
    entry.waiters--
    if (entry.waiters <= 0) entry.controller.abort(signal.reason)
  }
  if (signal.aborted) {
    withdraw()
    return Promise.reject(signal.reason)
  }
  // The caller's own abort rejects its read at once; the shared read goes on
  // while another caller still wants it.
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      withdraw()
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    entry.promise.then(
      (bytes) => {
        signal.removeEventListener('abort', onAbort)
        resolve(bytes)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

// --- the manager ------------------------------------------------------------

/** init's signal that a newer load dropped the volume. */
// An AbortError, so a read it cancels is not retried.
const SUPERSEDED = new DOMException('superseded by a newer load', 'AbortError')

/**
 * A crosshair-focused multi-resolution (multi-LOD) streamed volume. Built by
 * {@link NiiVue.loadChunkedVolume}. Owns the octree plan, per-level fetch
 * dispatch (bounded/retried/deduped), and — for `focus: 'crosshair'` — rebuilds
 * and swaps the plan in place as the crosshair moves, so the finest bricks track
 * where the user is looking while resident VRAM stays bounded by the budget.
 */
export class NVChunkedVolume {
  readonly volume: NVImage

  private volumeId: string
  private readonly host: NiiVue
  private readonly source: ChunkedVolumeSource
  private readonly o: ResolvedOptions
  /** The options this volume was loaded with; re-folded by {@link setBudgetPlan}. */
  private readonly loadOptions: ChunkedVolumeOptions
  private followCrosshair: boolean
  private subscribedToCrosshair = false
  private subscribedToView = false
  /** {@link isBase} at the last `_syncDisplay`. */
  private wasBase = false
  /** Tiles laid out for the old base: a slices plan waits for the next set. */
  private staleTiles: unknown = null
  private staleRetries = 0
  private readonly onLocationChange: () => void
  private readonly onViewChange: (e: Event) => void
  /** The radius the current plan was built with; see {@link handleViewChange}. */
  private planRadius: number | Vec3f = 0
  private readonly onLightingChange: (e: Event) => void
  /** Whether the current plan was priced lit (8 B/voxel) or unlit (4). */
  private planLit = false
  private readonly onViewDestroyed: () => void

  private focusFrac: Vec3f
  /** Regions pinned to one uniform level; see {@link setFocus}. */
  private focusBounds: MultiLodBounds[] = []
  private plan: ChunkPlan
  private disposed = false
  private refocusHandle: ReturnType<typeof setTimeout> | null = null
  /**
   * The promise handed to every caller of the CURRENTLY debounced refocus. A
   * newer request that supersedes it before the timer fires reuses the same
   * deferred, so each caller resolves once the swap that absorbed its request
   * has applied (or on dispose): never earlier, and never left hanging.
   */
  private pendingRefocus: RefocusDeferred | null = null
  private swapChain: Promise<void> = Promise.resolve()
  /** Swaps queued on `swapChain` that have not yet applied. */
  private inFlightSwaps = 0
  /**
   * Resolved by {@link dispose}. Raced against the swap chain wherever a caller
   * awaits it ({@link whenRefocusIdle}, {@link doRefocus}), because the chain can
   * only advance when the host swap settles: a host whose swap never settles
   * (a torn-down renderer, a wedged upload) would otherwise leave every such
   * caller hanging forever after disposal.
   */
  private readonly disposedDeferred: RefocusDeferred = createRefocusDeferred()
  // Built once (`firstFloor`); null once `floorBuilt` is set means "tried and
  // cannot" (too large, or an unsupported datatype), so a repeat call does not
  // re-fetch the coarse level.
  private floorVolume: NVImage | null = null
  /** `chunkedDisplayKey` of the floor at the last `_syncDisplay`. */
  private floorDisplayKey: string | null = null
  private floorBuilt = false
  /** Pyramid level the floor is built from; see {@link pickFloorLevel}. */
  private floorLevel: number
  /** Bumped by each {@link setBudgetPlan}, so a superseded switch drops out. */
  private planSwitches = 0
  /**
   * A floor rebuild and a frame load exclude each other: a frame staged across
   * a level change would read its floor at the old level. Each settles (never
   * rejects) when its plan commits or its frame commits or aborts.
   */
  private floorSwitch: Promise<void> | null = null
  private frameLoad: { settled: Promise<void>; finish: () => void } | null =
    null
  /** Regions and pricing of the plan last handed to the host. */
  private swappedKey = ''
  private readonly onResize: () => void
  /** The first floor build, while in flight: a frame switch waits for it. */
  private floorPending: Promise<NVImage | null> | null = null
  /** Aborted once no copy is in the scene, or on dispose: ends that build. */
  private readonly dropped = new AbortController()
  /** Resolved by `open`: until then no brick is read (`chunkHold`). */
  private readonly opened: RefocusDeferred = createRefocusDeferred()
  private isOpen = false
  // Until init succeeds, for its rollback: the last floor this manager got onto
  // the view, and the floor it replaced.
  private floorSet: { set: number; replaced: NVImage | null } | null = null
  /**
   * False only when the caller passed both `calMin` and `calMax` as finite
   * numbers; otherwise the data is sampled for robust/global and for any bound
   * neither given nor filled by a CT colormap.
   */
  private readonly wantsAutoWindow: boolean
  private windowResolved = false
  /**
   * Finite value range (calibrated) of every brick decoded so far, whatever
   * the colormap. Kept because the renderer's decoded tier serves bricks
   * again without a new decode, so a palette generated later has only this.
   */
  private observedLabelRange: [number, number] | null = null
  private labelGrowHandle: ReturnType<typeof setTimeout> | null = null
  /** Shared by every frame's loader, so the fetch bound holds across a scrub. */
  private readonly read: (req: SourceRegionRead) => Promise<Uint8Array>
  private shownFrame: number
  /** The staged bricks the shown frame's loader still hands out. */
  private servedBricks = new Map<string, Uint8Array>()
  /** The frame `load` fetched, waiting for `commit`; one slot, newest wins. */
  private staged: (StagedFrame & { t: number }) | null = null
  /** Recently decoded bricks, for the exact voxel readout. */
  private readonly readout: BrickReadout
  /** The window probe, kept as the histogram sample when there is no floor. */
  private probe: { image: NVImage; frame: number } | null = null

  constructor(
    host: NiiVue,
    source: ChunkedVolumeSource,
    options: ChunkedVolumeOptions = {},
  ) {
    if (source.levels.length < 1) {
      throw new Error('ChunkedVolumeSource has no levels')
    }
    this.host = host
    this.source = source
    // Integer label textures hold uint32/int32 IDs exactly; 64-bit types do
    // not reach the GPU as integers, so an ID past 2^24 would blend (Q10).
    if (
      NVCmaps.isLabelColormap(options.colormap) &&
      WIDE_LABEL_TYPES.has(source.datatypeCode)
    )
      throw new Error(
        `label channel datatype ${source.datatypeCode} can hold IDs above 2^24, which do not read back exactly`,
      )
    const { readoutBytes } = chunkedVolumeBudgets
    this.readout = new BrickReadout(
      source,
      () => readoutBytes / Math.max(1, host._chunkedVolumeCount),
    )
    // Decided before the colormap fills the bounds: a CT window sets the
    // display, not the robust/global range a reset or a contrast drag needs.
    this.wantsAutoWindow =
      !Number.isFinite(options.calMin) || !Number.isFinite(options.calMax)
    // A CT colormap brings its window, as for a URL load (#395).
    options = NVCmaps.withColormapWindow(options)
    this.loadOptions = options
    // The plan-shaping options are folded by resolveBudgetPlan, so a preset, an
    // explicit plan, and the individual knobs all land in one place with one
    // precedence rule (knobs win). Passing no plan reproduces the pre-plan
    // defaults exactly.
    this.o = resolveBudgetPlan(options, this.planContext())
    this.floorLevel = this.pickFloorLevel(this.o)
    this.followCrosshair = this.o.focus === 'crosshair'
    this.focusFrac = Array.isArray(this.o.focus)
      ? [this.o.focus[0], this.o.focus[1], this.o.focus[2]]
      : [0.5, 0.5, 0.5]
    this.onLocationChange = () => this.handleLocationChange()
    this.onViewChange = (e) => this.handleViewChange(e)
    // A resize moves every tile's footprint, which only 'slices' plans from.
    this.onResize = () => {
      if (this.o.placement === 'slices') void this.refocus()
    }
    this.onLightingChange = (e) => this.handleLightingChange(e)
    // Only self-dispose on a REAL controller teardown. `viewDestroyed` also fires
    // on a transient view recreation (backend switch / init fallback), where the
    // controller and this volume stay alive and the locationChange listener (on
    // the controller, not the view) keeps working — disposing there would
    // permanently freeze crosshair-follow streaming.
    this.onViewDestroyed = () => {
      if (this.host.isDestroyed) this.dispose()
    }

    const finest = source.levels[0]
    // No volume yet, so no tile has drawn it: a 'slices' plan starts empty.
    this.plan = this.buildPlan(false)
    this.readout.keep(this.plan)
    this.volume = createStreamingNVImage({
      shape: finest.shape,
      spacing: finest.spacing,
      affine: source.affine,
      datatypeCode: source.datatypeCode,
      xyztUnits: source.xyztUnits,
      calMin: windowOr(options.calMin, 0),
      calMax: windowOr(options.calMax, 1),
      colormap: options.colormap,
      opacity: options.opacity,
      isTransparentBelowCalMin: options.isTransparentBelowCalMin,
      name: options.name,
      id: options.id,
    })
    // createStreamingNVImage always assigns a non-null id (explicit or generated);
    // capture it so `get id()` needs no fallback. The guard makes that contract
    // explicit without a non-null assertion.
    const volumeId = this.volume.id
    if (volumeId === undefined) {
      throw new Error('createStreamingNVImage did not assign an id')
    }
    this.volumeId = volumeId
    // Registered once the volume exists: createStreamingNVImage may throw (an
    // unsupported affine), and the host walks every handle's `volume`.
    host._registerChunkedVolume(this)
    this.volume.isOrientationUnknown = source.isOrientationUnknown
    this.volume.chunkPlan = this.plan
    this.volume.pickSampler = this.buildPickSampler()
    this.read = createSourceRegionReader(source, {
      maxConcurrentLoads: options.maxConcurrentLoads ?? 6,
      retryAttempts: 3,
      onChunk: (bytes, req) => {
        // A staged frame grows the palette on commit, never if it is aborted.
        if (req.frame !== this.shownFrame) return
        this.growLabelsFromChunk(bytes, req.bytesPerVoxel)
        this.readout.add(
          regionKey(req.levelIndex, req.texOrigin, req.texDims),
          bytes,
        )
      },
    })
    this.volume.voxelValue = (x, y, z) => this.voxelSample(x, y, z)
    const frames = Math.max(1, source.frames ?? 1)
    this.shownFrame = Math.min(
      frames - 1,
      Math.max(0, Math.round(options.frame ?? 0) || 0),
    )
    this.volume.chunkSource = frameChunkLoader(this.read, this.shownFrame)
    // Whole volume first: bricks competing with the floor for the network would
    // leave the view blank, and without its window they are drawn saturated.
    this.volume.chunkHold = () => (this.isOpen ? null : this.opened.promise)
    this.volume.floorOwner = {}
    // Another viewer's copy may still be on the frame this one left.
    this.volume.chunkReused = (region, bytes, loader) => {
      if (loader === this.volume.chunkSource) this.readout.add(region, bytes)
    }
    this.stagingBytes = chunkedVolumeBudgets.frameStagingBytes
    this.volume.frameSource = {
      count: frames,
      frame: this.shownFrame,
      group: options.frameGroup ?? this,
      load: async (t, signal) => {
        this.staged = null
        // A group re-load supersedes this member's previous one.
        this.frameLoad?.finish()
        const done = createRefocusDeferred()
        const load = {
          settled: done.promise,
          finish: () => {
            if (this.frameLoad === load) this.frameLoad = null
            done.resolve()
          },
        }
        this.frameLoad = load
        // A sibling failing aborts the group after this member staged.
        signal.addEventListener(
          'abort',
          () => {
            if (this.staged?.t === t) this.staged = null
            load.finish()
          },
          { once: true },
        )
        // Stage after any floor rebuild, so t's floor is read at its level.
        while (this.floorSwitch) await untilAborted(this.floorSwitch, signal)
        const staged = await this.stageFrame(t, this.stagingShare(), signal)
        // An abort can land after the reads resolve: never keep its bytes.
        if (!signal.aborted) this.staged = { ...staged, t }
        return []
      },
      commit: (t, scene) => this.commitFrame(t, scene),
      // Removed mid-load: the group never commits or aborts this member.
      cancel: () => {
        this.frameLoad?.finish()
        // Fires per copy: another may still show here, or be added back at once.
        setTimeout(() => {
          if (!this.inScene()) this.dropped.abort(SUPERSEDED)
        })
      },
      descriptor: options.descriptor && {
        ...options.descriptor,
        revision: options.descriptor.revision ?? source.revision,
      },
      revision: source.revision,
    }
  }

  /**
   * The in-memory sample a histogram or auto window of this volume reads: the
   * coarse floor (its whole level, shown frame), else the window
   * probe (a centred crop of it, `level` and `frame` as fetched). Null when
   * neither was fetched.
   */
  get histogramSample(): {
    image: NVImage
    coverage: 'level' | 'sample'
    level: number
    frame: number
  } | null {
    const level = this.source.levels.length - 1
    if (this.floorVolume?.img)
      return {
        image: this.floorVolume,
        coverage: 'level',
        level: this.floorLevel,
        frame: this.shownFrame,
      }
    return this.probe && { ...this.probe, coverage: 'sample', level }
  }

  /**
   * Value at common-grid voxel [x, y, z]: exact from the finest decoded brick
   * of the shown frame; else the coarse floor's (`exact` false); NaN where
   * neither holds data.
   */
  private voxelSample(
    x: number,
    y: number,
    z: number,
  ): { value: number; exact: boolean } {
    const hdr = this.volume.hdr
    const calibrate = (v: number) => v * hdr.scl_slope + hdr.scl_inter
    const raw = this.readout.value(x, y, z)
    // A decoded NaN is data, not a missing brick.
    if (raw !== undefined) return { value: calibrate(raw), exact: true }
    const floor = this.floorVolume
    const common = this.source.levels[0].shape
    const dims = floor?.hdr.dims
    if (!floor?.img || !dims) return { value: Number.NaN, exact: false }
    const at = [x, y, z].map((v, i) =>
      Math.min(dims[i + 1] - 1, Math.floor((v * dims[i + 1]) / common[i])),
    )
    if (at.some((v) => v < 0)) return { value: Number.NaN, exact: false }
    if (isRgbaDatatype(floor.hdr.datatypeCode))
      return { value: voxelIntensity(floor)(at[0], at[1], at[2]), exact: false }
    const idx = at[0] + dims[1] * (at[1] + dims[2] * at[2])
    return { value: calibrate(floor.img[idx]), exact: false }
  }

  /** @internal Re-fit the readout to its share of the cap (the handle count moved). */
  _trimReadout(): void {
    this.readout.trim()
  }

  /** Time points the source holds (1 without a time axis). */
  get frames(): number {
    return this.volume.frameSource?.count ?? 1
  }

  /** The time point shown. */
  get frame(): number {
    return this.shownFrame
  }

  /**
   * Show time point `frame` (clamped) on this volume and every volume of its
   * frame group, as `setFrame4D` does: the current plan's bricks nearest the
   * focus (up to `chunkedVolumeBudgets.frameStagingBytes`) and the coarse floor are fetched first,
   * then the whole group commits in one update, so no view mixes two time
   * points. A newer call aborts a pending one, which resolves unchanged; a
   * failed fetch rejects and keeps the shown frame.
   */
  setFrame(frame: number): Promise<void> {
    if (this.disposed) return Promise.resolve()
    return this.host.setFrame4D(this.id, frame)
  }

  private readonly stagingBytes: number

  /**
   * This volume's part of the staging budget: `frameStagingBytes` is for the
   * whole frame group (floors included), split evenly across its streamed
   * members.
   */
  private stagingShare(): number {
    const group = this.volume.frameSource?.group
    return this.stagingBytes / Math.max(1, this.host._chunkedVolumesIn(group))
  }

  /** Fetch what time point `t` needs before it can be shown. */
  private async stageFrame(
    t: number,
    budgetBytes: number,
    signal: AbortSignal,
  ): Promise<StagedFrame> {
    const bpv = getBitsPerVoxel(this.source.datatypeCode) / 8
    const common = this.source.levels[0].shape
    const focus = this.focusFrac.map((f, i) => f * common[i])
    const dist = (c: ChunkPlan['chunks'][number]): number => {
      let d = 0
      for (let i = 0; i < 3; i++) {
        const mid = c.voxelOrigin[i] + c.voxelDims[i] / 2 - focus[i]
        d += mid * mid
      }
      return d
    }
    const chunks = [...this.plan.chunks].sort((a, b) => dist(a) - dist(b))
    const picks: typeof chunks = []
    // The first floor may still be building for the old frame: stage frame
    // t's own instead of letting that one land under t's bricks.
    const hasFloor = this.floorBuilt
      ? this.floorVolume !== null
      : this.o.coarseFloor &&
        (await this.firstFloor().catch(() => null)) !== null
    signal.throwIfAborted()
    // The floor (or else the probe) is required, so it counts first.
    const coarse = this.source.levels[this.floorLevel].shape
    // An RGB24 floor is expanded to RGBA (buildCoarseFloor).
    const floorBpv = this.source.datatypeCode === NiiDataType.DT_RGB24 ? 4 : bpv
    let bytes = hasFloor
      ? coarse[0] * coarse[1] * coarse[2] * floorBpv
      : (this.probe?.image.img?.byteLength ?? 0)
    for (const c of chunks) {
      const n = c.texDims[0] * c.texDims[1] * c.texDims[2] * bpv
      if (picks.length && bytes + n > budgetBytes) break
      picks.push(c)
      bytes += n
    }
    const bricks = new Map<string, Uint8Array>()
    const reads = picks.map(async (c) => {
      const level = c.sourceLevel ?? 0
      const data = await this.read({
        levelIndex: level,
        texOrigin: c.texOrigin,
        texDims: c.texDims,
        bytesPerVoxel: bpv,
        frame: t,
        signal,
      })
      bricks.set(regionKey(level, c.texOrigin, c.texDims), data)
    })
    const floor = hasFloor
      ? this.buildCoarseFloor(t, signal)
      : Promise.resolve(null)
    // Without a floor the histogram reads the probe: keep it on the frame.
    const probe =
      !hasFloor && this.probe
        ? this.readProbe(t, signal)
        : Promise.resolve(null)
    const [built, probed] = await Promise.all([floor, probe, ...reads])
    signal.throwIfAborted()
    return { bricks, floor: built, probe: probed }
  }

  /**
   * Show the staged time point `t` on `scene` (the host's copy of the
   * volume): swap in its loader and queue its floor into the group's GPU
   * update, which installs the floor before it rebuilds the bricks, so no
   * frame shows one time point's floor under the other's bricks.
   */
  private commitFrame(t: number, scene: NVImage): void {
    const staged = this.staged
    this.staged = null
    this.frameLoad?.finish()
    if (!staged || staged.t !== t || this.disposed) return
    // A new loader identity is what makes the renderer drop the old frame's
    // resident and decoded bricks (volumeSourceKey).
    this.servedBricks = staged.bricks
    const loader = frameChunkLoader(this.read, t, staged.bricks)
    this.volume.chunkSource = loader
    scene.chunkSource = loader
    this.shownFrame = t
    this.readout.reset(staged.bricks, t)
    if (this.volume.frameSource) this.volume.frameSource.frame = t
    const bpv = getBitsPerVoxel(this.source.datatypeCode) / 8
    for (const bytes of staged.bricks.values())
      this.growLabelsFromChunk(bytes, bpv)
    if (staged.probe) this.probe = { image: staged.probe, frame: t }
    const old = this.floorVolume
    if (!staged.floor) return
    const img = staged.floor.img
    if (img)
      this.growLabelsFromChunk(
        new Uint8Array(img.buffer, img.byteOffset, img.byteLength),
        bpv,
      )
    this.floorVolume = staged.floor
    if (!old) return
    // Only a floor this volume built (any frame: a superseded upload can leave
    // an older one installed) on the view, or queued for it; another base,
    // a custom floor or a clear keeps its own.
    const base = this.host._baseCoarseFloor
    const queued = this.host._queuedCoarseFloor?.floor
    const owner = this.volume.floorOwner
    if (base?.floorOwner === owner || queued?.floorOwner === owner)
      this.host._queueBaseCoarseFloor(staged.floor, this.onFloorInstalled)
  }

  /**
   * ADD the streamed volume to the scene (does NOT replace existing volumes)
   * and — for crosshair focus — start following the crosshair. The caller owns
   * removing a previously streamed volume, before or after.
   */
  async init(): Promise<void> {
    try {
      await this.host.addVolume(this.volume)
      // Destroyed meanwhile, before onViewDestroyed below could hear it.
      if (this.host.isDestroyed) return this.dispose()
      // A replace or document dropped the volume: before its add here, else
      // during the floor fetch, window probe or redraw below.
      if (!this.inScene()) throw SUPERSEDED
      this.adoptSceneId()
      this.syncCrosshairSubscription()
      this.syncViewSubscription()
      // Self-dispose if the controller is destroyed without the caller disposing
      // this handle, so the locationChange listener + host reference don't leak
      // (and can't fire against a torn-down view).
      this.host.addEventListener('viewDestroyed', this.onViewDestroyed)
      this.host.addEventListener('change', this.onLightingChange)
      this.host.addEventListener('canvasResize', this.onResize)
      this.applyRenderCentering()
      await this.installFloor()
      // The floor path resolves the window for free when a floor was built. When
      // it was not, fall back to a bounded probe so a streamed volume still opens
      // on a window that shows the data rather than on the 0..1 placeholder.
      if (this.wantsAutoWindow && !this.windowResolved) await this.probeWindow()
      if (this.windowResolved && !this.disposed)
        await this.host._updateGLChanged()
      if (!this.inScene()) throw SUPERSEDED
      this.open()
      this.floorSet = null
      // The slices plan reads the drawn tiles, which the load just redrew.
      if (this.o.placement === 'slices') void this.refocus()
    } catch (err) {
      // A failed init hands the caller no handle, so nothing else could release
      // this manager or the volume it added (addVolume adds before it can throw).
      this.dispose()
      // Put back the floor this init replaced (an additive reload's, or none):
      // ours would keep its textures and draw behind a later load. Only while
      // our set is still the latest: a newer caller's floor is not ours to undo.
      const ours = this.floorSet
      if (ours && (this.host._baseCoarseFloorSets ?? 0) === ours.set)
        await this.host
          .setBaseCoarseFloor(ours.replaced)
          .catch((e) => log.warn('NVChunkedVolume: floor cleanup failed', e))
      const index = this.host.volumes.findLastIndex(
        (v) => v.chunkSource === this.volume.chunkSource,
      )
      if (index >= 0)
        await this.host
          .removeVolume(index)
          .catch((e) => log.warn('NVChunkedVolume: cleanup failed', e))
      // Superseded resolves, as a superseded loadVolumes does: the handle
      // comes back disposed.
      if (err !== SUPERSEDED) throw err
    }
  }

  /** @internal Set when a document opened it: no caller holds the handle, so
   * the viewer disposes it with its volume. */
  _isDocumentOwned = false

  /** @internal */
  inScene(): boolean {
    // Optional, like adoptSceneId: a test host may not model the scene.
    return (
      this.host.volumes?.some(
        (v) => v.chunkSource === this.volume.chunkSource,
      ) ?? true
    )
  }

  /**
   * @internal Copy the scene volume's display settings (window, colormaps) to
   * this handle (the pick sampler reads calMin) and to the coarse floor. Runs
   * at the start of each host update pass; true when the floor's settings
   * changed, so the host re-bakes its base floor once no install is in flight.
   * Queues this volume's floor when it becomes the base.
   */
  _syncDisplay(): boolean {
    if (this.isBase() !== this.wasBase) {
      this.wasBase = !this.wasBase
      // The view's one floor is the base's. One the caller set stays.
      const shown = this.shownFloor()
      if (this.wasBase && (shown ? shown.floorOwner : this.floorVolume))
        this.host._queueBaseCoarseFloor?.(
          this.floorVolume,
          this.onFloorInstalled,
        )
      // Slices are planned only while this volume is the base (sliceViews), so
      // becoming it (an additive reload dropping the old base) re-plans.
      if (this.o.placement === 'slices') {
        // A caller's floor stays, so no install will set this.
        if (this.wasBase && shown && !shown.floorOwner)
          this.setRenderFloorOnly(true)
        this.staleTiles = this.host.view?.screenSlices ?? null
        this.staleRetries = 0
        void this.refocus()
      }
    }
    // By the shared source, as adoptSceneId: the scene may have renamed an id.
    const scene = this.host.volumes?.find(
      (v) => v.chunkSource === this.volume.chunkSource,
    )
    if (!scene || scene === this.volume) return false
    // The display fields the bricks bake (chunkedDisplayKey).
    const display = {
      calMin: scene.calMin,
      calMax: scene.calMax,
      calMinNeg: scene.calMinNeg,
      calMaxNeg: scene.calMaxNeg,
      colormap: scene.colormap,
      colormapNegative: scene.colormapNegative,
      colormapType: scene.colormapType,
      colormapLabel: scene.colormapLabel,
      hiddenLabels: scene.hiddenLabels,
      selectedLabels: scene.selectedLabels,
      isColormapInverted: scene.isColormapInverted,
    }
    Object.assign(this.volume, display)
    // Joining a scene can calibrate the scene's copy only.
    normalizeSpatialUnit(this.volume, scene.spatialUnit)
    const floor = this.floorVolume
    if (!floor) return false
    Object.assign(floor, display)
    normalizeSpatialUnit(floor, scene.spatialUnit)
    // Against the key of the last sync, not field equality: it sees colormap
    // revisions (a colormap replaced under its name changes no field) and
    // stable NaN bounds.
    const key = chunkedDisplayKey(floor)
    const changed = key !== this.floorDisplayKey
    this.floorDisplayKey = key
    return changed
  }

  /**
   * Install this volume's coarse floor as the host's base floor (fetching and
   * building it on first call, then reusing it), and return whether a floor is
   * now installed. The floor belongs to whichever streamed volume is the base:
   * called by {@link init} on another one, this only builds the floor, and the
   * update that makes the volume the base installs it.
   *
   * When the `coarseFloor` option is on but no floor can be built, the host's
   * floor is CLEARED rather than left alone: a floor from a previously loaded
   * volume would otherwise keep drawing behind this one's bricks, on the wrong
   * grid. No-op when the option is off. Replaces a floor the caller set via
   * {@link NiiVue.setBaseCoarseFloor}, which a load or re-plan keeps.
   */
  applyCoarseFloor(): Promise<boolean> {
    return this.installFloor(true)
  }

  private async installFloor(replacesCallers = false): Promise<boolean> {
    if (!this.o.coarseFloor || this.disposed) return false
    if (!this.floorBuilt) {
      const built = await this.firstFloor()
      this.floorBuilt = true
      // A frame switch committed meanwhile already brought its own floor.
      this.floorVolume ??= built
      this.floorPending = null
    }
    // A dropped volume's floor must not take a write number from a newer one.
    if (this.disposed || !this.inScene()) return false
    if (this.host.volumes && !this.isBase()) return false
    // Bake it with the scene's current display (a label hidden while it was
    // fetching), not the settings it was built with.
    this._syncDisplay()
    const shown = this.shownFloor()
    if (!replacesCallers && shown && !shown.floorOwner) {
      if (this.o.placement === 'slices') this.setRenderFloorOnly(true)
      return true
    }
    // A frame switch commits only between installs (see _setSourceFrame).
    const floor = this.floorVolume
    await this.host._setBaseCoarseFloor(floor, this.onFloorInstalled)
    return this.floorVolume !== null
  }

  private shownFloor(): NVImage | null {
    return this.host._installingFloor ?? this.host._baseCoarseFloor ?? null
  }

  private readonly onFloorInstalled = (
    set: number,
    replaced: NVImage | null,
  ): void => {
    if (!this.isOpen) this.floorSet = { set, replaced }
    // Set only: a switch away clears it with its plan (doRefocus).
    if (this.o.placement === 'slices' && this.floorVolume !== null)
      this.setRenderFloorOnly(true)
  }

  /** The floor and window are settled (or never will be): let bricks load. */
  private open(): void {
    this.isOpen = true
    this.opened.resolve()
  }

  private firstFloor(): Promise<NVImage | null> {
    this.floorPending ??= this.buildCoarseFloor(
      this.shownFrame,
      this.dropped.signal,
    )
    return this.floorPending
  }

  /** In a floor install its redraw shows it; after a swap, ask for one. */
  private setRenderFloorOnly(isFloorOnly: boolean): void {
    const scene = this.host.volumes?.find(
      (v) => v.chunkSource === this.volume.chunkSource,
    )
    this.volume.chunkIsRenderFloorOnly = isFloorOnly
    if (scene) scene.chunkIsRenderFloorOnly = isFloorOnly
    if (!isFloorOnly) this.host.drawScene?.()
  }

  /** The floor's pyramid level; throws when `'slices'` cannot be honoured. */
  private pickFloorLevel(o: ResolvedOptions): number {
    const levels = this.source.levels
    if (o.placement !== 'slices') return levels.length - 1
    if (!o.coarseFloor)
      throw new Error(
        "NVChunkedVolume: the 'slices' placement draws its 3D render from the coarse floor, which coarseFloor: false turns off",
      )
    if (!floorArrayConstructor(this.source.datatypeCode))
      throw new Error(
        `NVChunkedVolume: the 'slices' placement cannot build a floor of datatype ${this.source.datatypeCode}`,
      )
    const level = slicesFloorLevel(
      levels.map((l) => l.shape),
      o.floorMaxEdge,
      o.budgetBytes,
    )
    if (level === null) {
      const coarsest = levels[levels.length - 1].shape
      throw new Error(
        `NVChunkedVolume: the 'slices' placement needs a pyramid level no larger than ${o.floorMaxEdge} voxels on any axis whose floor fits the budget; the coarsest here is ${coarsest.join(' x ')}`,
      )
    }
    return level
  }

  /** The level and voxel dims of the floor, or null when there is none. */
  get floor(): { level: number; dims: Vec3i } | null {
    if (!this.floorVolume) return null
    const d = this.source.levels[this.floorLevel].shape
    return { level: this.floorLevel, dims: [d[0], d[1], d[2]] }
  }

  /**
   * Give the depth picker something to sample. A chunked volume has no single
   * whole-volume texture, so the GPU depth pass cannot see it and the views fall
   * back to CPU ray math; without a sampler that math can only land on the
   * bounding box (or the clip surface), which puts the crosshair in mid-air in
   * front of the tissue and makes a cavity opened by the clip plane unpickable.
   * The coarse floor is a whole-volume image already in memory, so it is exactly
   * the right lookup: low resolution, but enough to find the first voxel above
   * the display window along the ray.
   *
   * Installed in the constructor, BEFORE `init` adds the volume — the host takes
   * a shallow copy on add, so a sampler attached later would never reach the
   * mounted volume. The floor is therefore resolved lazily (it is fetched after
   * the add, and may never arrive): until then, and when no floor can be built at
   * all, this returns 0 everywhere and the views fall back to the box entry.
   */
  private buildPickSampler(): (x: number, y: number, z: number) => number {
    const vol = this.volume
    let cachedFloor: NVImage | null = null
    let img: TypedVoxelArray | null = null
    let dims: Vec3i = [0, 0, 0]
    let slope = 1
    let inter = 0
    // A packed color floor is RGBA (RGB24 is expanded opaque): pick on alpha.
    let isRgba = false
    let invOf: mat4 | null = null
    let mm2frac: mat4 | null = null
    const mm = vec3.create()
    const frac = vec3.create()
    return (x: number, y: number, z: number): number => {
      const floor = this.floorVolume
      if (!floor?.img) return 0
      if (floor !== cachedFloor) {
        cachedFloor = floor
        img = floor.img
        dims = [floor.hdr.dims[1], floor.hdr.dims[2], floor.hdr.dims[3]]
        slope = floor.hdr.scl_slope || 1
        inter = floor.hdr.scl_inter || 0
        isRgba = floor.hdr.datatypeCode === NiiDataType.DT_RGBA32
      }
      // The floor is drawn stretched over the streamed volume (both renderers
      // sample it with the volume's own texture coordinates), so map mm to that
      // texture fraction through the inverse frac2mm: correct for a rotated
      // affine, where the world extents are only a bounding box. Bricks arrive
      // in RAS order, so the fraction indexes the coarse level directly.
      const f2m = vol.frac2mm as mat4 | undefined
      if (!img || !f2m) return 0
      if (f2m !== invOf) {
        invOf = f2m
        mm2frac = mat4.invert(mat4.create(), f2m)
      }
      if (!mm2frac) return 0
      vec3.set(mm, x, y, z) // runs per ray step: no allocation
      vec3.transformMat4(frac, mm, mm2frac)
      let idx = 0
      let stride = 1
      for (let i = 0; i < 3; i++) {
        if (dims[i] < 1 || !(frac[i] >= 0 && frac[i] <= 1)) return 0
        idx += Math.min(dims[i] - 1, Math.floor(frac[i] * dims[i])) * stride
        stride *= dims[i]
      }
      if (isRgba) return img[idx * 4 + 3]
      const value = img[idx] * slope + inter
      // Read the window live: the app may re-window the volume after load.
      const calMin = vol.calMin ?? 0
      return value > calMin ? value - calMin : 0
    }
  }

  /**
   * The scene keeps volume ids unique, so an explicit `options.id` already used
   * by another volume is stored with a `-2`, `-3`, ... suffix. Follow it, or
   * every find-by-id here would hit the other volume. The scene holds a shallow
   * copy of `volume`, recognised by the `chunkSource` it shares.
   */
  private adoptSceneId(): void {
    const scene = this.host.volumes?.find(
      (v) => v.chunkSource === this.volume.chunkSource,
    )
    if (!scene?.id || scene.id === this.volumeId) return
    this.volumeId = scene.id
    this.volume.id = scene.id
  }

  /** The volume's stable id (used to target plan swaps). */
  get id(): string {
    return this.volumeId
  }

  /** Current focus as a [0,1] fraction of the common grid. */
  get focus(): Vec3f {
    return [this.focusFrac[0], this.focusFrac[1], this.focusFrac[2]]
  }

  /** The current multi-LOD plan (read-only; useful for debugging/telemetry). */
  get currentPlan(): ChunkPlan {
    return this.plan
  }

  /**
   * Move the focus and rebuild+swap the plan (debounced). Pass `focusBounds`
   * to replace the regions pinned to one uniform level (an empty array clears
   * them); omit it to keep the current bounds. Each region (common-grid
   * voxels, min inclusive / max exclusive) is covered by ONE pyramid level,
   * e.g. one thin slab per visible orthogonal slice so no slice shows a seam
   * between two resolutions; the budget pass may coarsen a region as a whole
   * but never mixes levels inside it. Resolves when the swap has
   * applied; see {@link refocus}. On a disposed manager it resolves
   * immediately and changes nothing.
   */
  setFocus(frac: Vec3f, focusBounds?: MultiLodBounds[]): Promise<void> {
    if (this.disposed) return Promise.resolve()
    this.focusFrac = [frac[0], frac[1], frac[2]]
    if (focusBounds !== undefined) this.focusBounds = cloneBounds(focusBounds)
    return this.refocus()
  }

  /**
   * Cap the finest level the octree may use (index into `source.levels`).
   * Resolves when the swap has applied; see {@link refocus}. On a disposed
   * manager it resolves immediately and changes nothing.
   */
  setMaxDetail(levelIndex: number): Promise<void> {
    if (this.disposed) return Promise.resolve()
    this.o.minLevel = clampLevel(levelIndex, this.source)
    return this.refocus()
  }

  /**
   * Change the plan's GPU byte budget. Resolves when the swap has applied; see
   * {@link refocus}. On a disposed manager it resolves immediately and changes
   * nothing. Under `'slices'` the floor is priced against the budget, so it
   * re-picks (and if need be rebuilds) the floor first, and rejects, changing
   * nothing, when no floor fits. A budget set during a plan switch applies
   * after it, so the switch's budget does not overwrite it; one superseded by a
   * later setBudgetPlan resolves without applying.
   */
  async setBudget(bytes: number): Promise<void> {
    if (this.disposed) return
    return this.switchPlan(
      () => ({ ...this.o, budgetBytes: bytes }),
      this.planSwitches,
      true,
    )
  }

  /** The budget plan currently in force, as resolved values. */
  get budgetPlan(): BudgetPlan {
    return {
      focus: Array.isArray(this.o.focus)
        ? [this.o.focus[0], this.o.focus[1], this.o.focus[2]]
        : this.o.focus,
      radius: Array.isArray(this.o.radius)
        ? [this.o.radius[0], this.o.radius[1], this.o.radius[2]]
        : this.o.radius,
      detail: this.o.detail,
      budgetBytes: this.o.budgetBytes,
      maxBricks: this.o.maxBricks,
      targetFrameMs: this.o.targetFrameMs,
      debounceMs: this.o.debounceMs,
      placement: this.o.placement,
      floorMaxEdge: this.o.floorMaxEdge,
      precacheFraction: this.o.precacheFraction,
    }
  }

  /**
   * Switch budget plan at runtime, and re-plan (debounced). The plan is folded
   * back over the options this volume was LOADED with, so any knob the caller
   * pinned then (a demo's VRAM ceiling, a pinned `radius`) still wins -- the
   * same precedence `loadChunkedVolume` applied. Switching to or away from a
   * crosshair focus subscribes/unsubscribes `locationChange` accordingly.
   *
   * `minLevel` and `swapPolicy` are deliberately carried over from the CURRENT
   * state rather than re-read from the load options, so a plan switch does not
   * silently undo a {@link setMaxDetail} or {@link setSwapPolicy} the app made
   * in between.
   *
   * A plan whose floor sits on another level builds it while the current plan
   * draws, then installs both. Rejects, changing nothing, when `'slices'`
   * cannot be used; a newer call supersedes one still building.
   *
   * Resolves when the swap has applied; see {@link refocus}.
   */
  async setBudgetPlan(plan: BudgetPlanSpec): Promise<void> {
    if (this.disposed) return
    return this.switchPlan(() => this.resolvePlan(plan), ++this.planSwitches)
  }

  private resolvePlan(plan: BudgetPlanSpec): ResolvedOptions {
    const next = resolveBudgetPlan(
      {
        ...this.loadOptions,
        budgetPlan: plan,
        minLevel: this.o.minLevel,
        swapPolicy: this.o.swapPolicy,
      },
      this.planContext(),
    )
    // The halo is raise-only (see raiseHaloTo): a plan switch must not undercut
    // a wider reconstruction kernel that was already streamed for.
    next.halo = raiseHalo(next.halo, this.o.halo)
    return next
  }

  /** Install the floor `resolve`'s options need, then commit them (see {@link setBudgetPlan}). */
  private async switchPlan(
    resolve: () => ResolvedOptions,
    token: number,
    budgetOnly = false,
  ): Promise<void> {
    // One floor build + install at a time, and none while a frame stages
    // (see floorSwitch). A switch superseded while it waits does nothing.
    for (;;) {
      const busy = this.floorSwitch ?? this.frameLoad?.settled
      if (!busy) break
      await busy
      if (token !== this.planSwitches) return
    }
    if (this.disposed) return
    const next = resolve()
    const floorLevel = this.pickFloorLevel(next)
    // Same level: reuse the floor, unless 'slices' needs one the old plan's
    // size cap declined to build.
    const rebuild =
      next.coarseFloor &&
      (floorLevel !== this.floorLevel ||
        (next.placement === 'slices' && this.floorBuilt && !this.floorVolume))
    const release = rebuild ? createRefocusDeferred() : null
    if (release) this.floorSwitch = release.promise
    try {
      if (rebuild) {
        // Build, then install before committing the plan, so no re-plan swaps
        // in bricks the 3D render would draw without it, and a failed install
        // leaves the previous plan in place.
        const floor = await this.buildCoarseFloor(
          this.shownFrame,
          undefined,
          floorLevel,
          next.placement,
        )
        if (token !== this.planSwitches || this.disposed) return
        const previous = [this.floorLevel, this.floorVolume] as const
        this.floorLevel = floorLevel
        this.floorVolume = floor
        this.floorBuilt = true
        try {
          await this.installFloor()
        } catch (err) {
          ;[this.floorLevel, this.floorVolume] = previous
          throw err
        }
        // Installed: commit its plan even if superseded, so the floor and the
        // policy stay a pair should the newer switch fail.
        if (this.disposed) return
      }
      // budgetOnly (setBudget): commit just the budget, so options set during
      // the build stand, and so does a setFocus.
      if (budgetOnly) {
        this.o.budgetBytes = next.budgetBytes
      } else {
        // A setMaxDetail, setSwapPolicy or halo raise made during the build stands.
        const { minLevel, swapPolicy, halo } = this.o
        Object.assign(this.o, next, {
          minLevel,
          swapPolicy,
          halo: raiseHalo(next.halo, halo),
        })
        this.followCrosshair = this.o.focus === 'crosshair'
        if (Array.isArray(this.o.focus)) {
          this.focusFrac = [this.o.focus[0], this.o.focus[1], this.o.focus[2]]
        } else if (!this.followCrosshair) {
          this.focusFrac = [0.5, 0.5, 0.5]
        }
        this.syncCrosshairSubscription()
        this.syncViewSubscription()
      }
      // The install above ran under the old placement.
      if (this.o.placement === 'slices' && this.floorVolume) {
        this.setRenderFloorOnly(true)
        this.host.drawScene()
      }
    } finally {
      if (release) {
        this.floorSwitch = null
        release.resolve()
      }
    }
    // Adopt the crosshair NOW rather than waiting for the next locationChange,
    // so switching back to a crosshair plan does not plan around a stale focus.
    if (this.followCrosshair && !budgetOnly) this.handleLocationChange()
    return this.refocus()
  }

  /** What a refocus does with replaced bricks; see {@link setSwapPolicy}. */
  get swapPolicy(): SwapPolicy {
    return this.o.swapPolicy
  }

  /**
   * Choose what the next refocus does with bricks the new plan replaces (see
   * {@link BudgetPlanOptions.swapPolicy}). Takes effect at the next swap; no
   * re-plan.
   */
  setSwapPolicy(policy: SwapPolicy): void {
    this.o.swapPolicy = policy
  }

  /** The halo the current plan is being built with. */
  get halo(): Vec3i {
    return [this.o.halo[0], this.o.halo[1], this.o.halo[2]]
  }

  /**
   * Raise the per-axis brick halo to at least `minHalo` and re-plan (debounced),
   * so the next stream carries enough neighbour data for a wider reconstruction
   * kernel. Raise-only: it never shrinks an existing halo, so two callers with
   * different requirements cannot undercut each other. A no-op (and no re-plan)
   * when the halo already satisfies the request.
   *
   * Note that a larger halo makes each brick bigger, so the same GPU budget
   * buys fewer/coarser bricks -- that is the cost of a seam-free cubic filter.
   *
   * Resolves when the swap has applied (immediately for the no-op case, and
   * immediately with no state change on a disposed manager); see
   * {@link refocus}.
   */
  raiseHaloTo(minHalo: number): Promise<void> {
    if (this.disposed) return Promise.resolve()
    const next = raiseHalo(this.o.halo, [minHalo, minHalo, minHalo])
    if (
      next[0] === this.o.halo[0] &&
      next[1] === this.o.halo[1] &&
      next[2] === this.o.halo[2]
    ) {
      return Promise.resolve()
    }
    this.o.halo = next
    return this.refocus()
  }

  /** Streaming residency counters (delegates to the controller). */
  stats(): ReturnType<NiiVue['chunkStreamStats']> {
    return this.host.chunkStreamStats()
  }

  /**
   * Debounced rebuild + in-place plan swap. Resolves once the host swap this
   * request ended up in has COMPLETED -- applied, or failed and logged. The
   * promise does not signal success either way, and {@link currentPlan} is not
   * a liveness signal: {@link doRefocus} commits it (and `volume.chunkPlan`)
   * BEFORE awaiting the host swap, and the assignment stands even if that swap
   * throws, so `currentPlan` is only ever the last REQUESTED plan, not a
   * confirmed-resident one. That swap is the plan built
   * when the debounce timer fires, which absorbs every request made while the
   * timer was pending. A
   * newer request therefore never leaves an older one hanging -- both settle
   * together, after the newest plan is on the GPU -- and a swap that fails is
   * logged (as before) rather than rejecting, so an app can await the sequence
   * without guarding every step. Resolves immediately on a disposed manager;
   * {@link dispose} also settles every request still outstanding, whether its
   * timer had not fired yet or its swap was queued behind one the host will
   * now never complete.
   */
  refocus(): Promise<void> {
    if (this.disposed) return Promise.resolve()
    if (this.refocusHandle) clearTimeout(this.refocusHandle)
    const pending = this.pendingRefocus ?? createRefocusDeferred()
    this.pendingRefocus = pending
    this.refocusHandle = setTimeout(() => {
      this.refocusHandle = null
      this.pendingRefocus = null
      // doRefocus already swallows a failed host swap; settle on either path
      // so a caller awaiting the swap can never be left hanging.
      this.doRefocus().then(pending.resolve, pending.resolve)
    }, this.o.debounceMs)
    return pending.promise
  }

  /**
   * A barrier: resolves when no refocus is pending (debounced) or in flight
   * (queued on the swap chain), immediately when the manager is idle. Under a
   * continuous stream of requests (a crosshair drag) it waits for the stream
   * to pause, which is the moment the GPU brick set matches the handle. Also
   * resolves on {@link dispose} — raced explicitly, because a swap already
   * with the host when dispose runs may simply never settle, and the swap
   * chain (which this otherwise awaits) would hang with it.
   */
  async whenRefocusIdle(): Promise<void> {
    while (!this.disposed && (this.pendingRefocus || this.inFlightSwaps > 0)) {
      await Promise.race([
        this.pendingRefocus?.promise ?? this.swapChain,
        this.disposedDeferred.promise,
      ])
    }
  }

  /** Stop following the crosshair and release the manager (leaves the volume loaded). */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.host._unregisterChunkedVolume(this)
    if (this.refocusHandle) {
      clearTimeout(this.refocusHandle)
      this.refocusHandle = null
    }
    if (this.labelGrowHandle) {
      clearTimeout(this.labelGrowHandle)
      this.labelGrowHandle = null
    }
    // A cancelled refocus never applies, so release anyone awaiting it now.
    const pending = this.pendingRefocus
    this.pendingRefocus = null
    pending?.resolve()
    // Release everyone racing on the swap chain (whenRefocusIdle, a doRefocus
    // queued behind an in-flight swap): a swap the host is still holding may
    // never settle now, and nothing further will be applied regardless.
    this.disposedDeferred.resolve()
    this.dropped.abort(SUPERSEDED)
    this.open()
    this.frameLoad?.finish()
    this.followCrosshair = false
    this.syncCrosshairSubscription()
    this.syncViewSubscription()
    this.host.removeEventListener('viewDestroyed', this.onViewDestroyed)
    this.host.removeEventListener('change', this.onLightingChange)
    this.host.removeEventListener('canvasResize', this.onResize)
  }

  /**
   * Add or drop the `locationChange` listener so it is subscribed exactly when
   * the plan follows the crosshair: a crosshair focus, or 'slices' placement
   * (the slice planes sit at the crosshair whatever the focus). Idempotent: `subscribedToCrosshair` tracks
   * the real state, so repeated calls (init, a plan switch, dispose) can never
   * double-subscribe or leak a listener.
   */
  private syncCrosshairSubscription(): void {
    const want =
      (this.followCrosshair || this.o.placement === 'slices') && !this.disposed
    if (want === this.subscribedToCrosshair) return
    this.subscribedToCrosshair = want
    if (want) {
      this.host.addEventListener('locationChange', this.onLocationChange)
    } else {
      this.host.removeEventListener('locationChange', this.onLocationChange)
    }
  }

  /**
   * Add or drop the host `change` listener that re-plans an `'auto'` radius
   * when the view it is derived from moves: the 2D zoom (`pan2Dxyzmm[3]`) and
   * the slice type (render core vs 2D ellipsoid). Subscribed exactly when the
   * radius is `'auto'`: a pinned or `'volume'` radius never depends on the
   * view, and without this a pinned or `'none'` focus has no subscription at
   * all, so a wheel zoom would keep the plan at the old radius until some
   * unrelated refocus. Idempotent, like {@link syncCrosshairSubscription}.
   */
  private syncViewSubscription(): void {
    const want =
      (this.o.radius === 'auto' || this.o.placement === 'slices') &&
      !this.disposed
    if (want === this.subscribedToView) return
    this.subscribedToView = want
    if (want) {
      this.host.addEventListener('change', this.onViewChange)
    } else {
      this.host.removeEventListener('change', this.onViewChange)
    }
  }

  private handleViewChange(e: Event): void {
    const property = (e as CustomEvent<PropertyChangeDetail>).detail?.property
    // A re-plan that lands on the same bricks swaps nothing (doRefocus).
    if (this.o.placement === 'slices') {
      if (property !== undefined && SLICE_LAYOUT_PROPERTIES.has(property))
        void this.refocus()
      return
    }
    if (property !== 'pan2Dxyzmm' && property !== 'sliceType') return
    // The host emits pan2Dxyzmm for a pure pan as well (and a deep-zoom viewer
    // writes it every frame), so only a radius the current plan was NOT built
    // with earns a re-plan. The refocus itself is debounced.
    if (sameRadius(this.currentRadius(), this.planRadius)) return
    void this.refocus()
  }

  private lastSlicesCrosshair: Vec3f | null = null

  private handleLocationChange(): void {
    // A fixed focus under 'slices': the planes moved, the focus did not. A
    // re-emitted location must not re-plan (that disposes in-flight uploads).
    if (!this.followCrosshair) {
      const [x, y, z] = this.host.getCrosshairPos()
      const p = this.lastSlicesCrosshair
      if (p && p[0] === x && p[1] === y && p[2] === z) return
      this.lastSlicesCrosshair = [x, y, z]
      void this.refocus()
      return
    }
    // Map the crosshair (world mm) to THIS volume's texture fraction via the
    // inverse frac2mm. Correct even when the volume doesn't span the scene AABB
    // or sits on a non-identity grid. This mm -> texture-fraction conversion is
    // the ONLY correct focus: `host.crosshairPos` is a SCENE fraction (within the
    // scene AABB), a distinct [0,1] space that must not be assigned as a volume
    // texture fraction. When frac2mm is missing or singular the conversion is
    // unreachable (the scene fallback would need the very matrix that's absent),
    // so leave the focus unchanged rather than apply wrong coordinates.
    const f2m = this.volume.frac2mm
    if (!f2m) return
    const mm = this.host.getCrosshairPos()
    const frac = mmToVolumeFraction(f2m, [mm[0], mm[1], mm[2]])
    if (!frac) return
    // A re-emitted location (e.g. a status readout refreshing as bricks land)
    // must not swap plans: that disposes the uploader and its in-flight work.
    const f = this.focusFrac
    if (frac[0] === f[0] && frac[1] === f[1] && frac[2] === f[2]) return
    this.focusFrac = frac
    void this.refocus()
  }

  /**
   * Host/source facts the budget plan cannot know on its own. The public halo
   * default stays [1,1,1] (trilinear's requirement, and the cheapest brick);
   * cubic reads two voxels past a face, so an already-cubic host gets the larger
   * halo from the FIRST plan rather than a re-stream.
   */
  private planContext(): BudgetPlanContext {
    return {
      levelCount: this.source.levels.length,
      minHalo: this.host.volumeIsCubicInterpolation ? CUBIC_MIN_HALO : 0,
      deviceLimit: hostDeviceLimit(this.host) ?? 256,
    }
  }

  private buildPlan(isDrawn = true): ChunkPlan {
    const radius = this.currentRadius()
    this.planRadius = radius
    this.planLit = this.hostNeedsGradient()
    if (this.o.placement === 'slices')
      return this.buildSlicesPlan(isDrawn ? this.sliceViews() : [])
    return planForFocus(
      this.source,
      this.focusFrac,
      radius,
      this.o,
      this.focusBounds,
      this.planLit ? 8 : 4,
    )
  }

  /** Empty before the tiles are drawn and in a render-only layout. */
  private buildSlicesPlan(views: SliceView[]): ChunkPlan {
    const levelDims = this.source.levels.map((l) => l.shape)
    const common = levelDims[0]
    const floor = levelDims[this.floorLevel]
    const floorBytes = floor[0] * floor[1] * floor[2] * FLOOR_BYTES_PER_VOXEL
    // The floor counts against the plan's VRAM ceiling; the bricks also have to
    // stay inside the renderer's residency, or it evicts visible ones.
    const residency =
      this.host.opts?.maxChunkResidencyBytes || DEFAULT_CHUNK_RESIDENCY_BYTES
    const budget = Math.max(
      1,
      Math.min(
        (this.o.budgetBytes > 0 ? this.o.budgetBytes : Infinity) - floorBytes,
        residency / Math.max(1, this.host._chunkedVolumeCount),
      ),
    )
    return chunkVolumeMultiLOD(
      levelDims,
      { center: [0, 0, 0], radius: 1 },
      this.o.deviceLimit,
      {
        cellEdge: this.o.cellEdge,
        haloSize: this.o.halo,
        minLevel: this.o.minLevel,
        budgetBytes: budget,
        bytesPerVoxel: this.planLit ? 8 : 4,
        maxBricks: this.o.maxBricks,
        slices: {
          views,
          floorLevel: this.floorLevel,
          precacheFraction: this.o.precacheFraction,
          focus: [
            this.focusFrac[0] * common[0],
            this.focusFrac[1] * common[1],
            this.focusFrac[2] * common[2],
          ],
        },
      },
    )
  }

  /**
   * Each drawn 2D tile, at the coarsest level whose voxel spans at most one
   * device pixel on every in-plane axis (per axis, for anisotropic pyramids).
   */
  private sliceViews(): SliceView[] {
    const f2m = this.volume.frac2mm
    const tiles = this.host.view?.screenSlices
    // Only the base volume draws bricks on the 2D tiles (others are skipped
    // as chunked overlays), and the tiles are laid out for the base.
    if (!f2m || !tiles || !this.isBase()) return []
    const m2f = mat4.invert(mat4.create(), f2m)
    if (!m2f) return []
    const levels = this.source.levels
    const common = levels[0].shape
    const toVoxel = (mm: vec3): Vec3f => {
      const f = vec3.transformMat4(vec3.create(), mm, m2f)
      return [f[0] * common[0], f[1] * common[1], f[2] * common[2]]
    }
    const views: SliceView[] = []
    tiles.forEach((_, i) => {
      const fp = tileFootprint(this.host, i)
      if (!fp) return
      const at = (x: number, y: number): Vec3f =>
        toVoxel(
          vec3.fromValues(
            fp.corner[0] + x * fp.right[0] + y * fp.down[0],
            fp.corner[1] + x * fp.right[1] + y * fp.down[1],
            fp.corner[2] + x * fp.right[2] + y * fp.down[2],
          ),
        )
      const o = at(0, 0)
      const u = at(1, 0).map((v, a) => v - o[a])
      const v = at(0, 1).map((w, a) => w - o[a])
      const corners = [
        o,
        at(fp.width, 0),
        at(0, fp.height),
        at(fp.width, fp.height),
      ]
      const min: Vec3f = [0, 0, 0]
      const max: Vec3f = [0, 0, 0]
      for (let a = 0; a < 3; a++) {
        const lo = Math.min(...corners.map((c) => c[a]))
        const hi = Math.max(...corners.map((c) => c[a]))
        // A plane on a face can round just outside it; clamp it back in.
        if (hi < -1e-3 || lo > common[a] + 1e-3) return
        min[a] = Math.min(common[a], Math.max(0, lo))
        max[a] = Math.max(0, Math.min(common[a], hi))
      }
      const n = vec3.cross(vec3.create(), u as vec3, v as vec3)
      if (vec3.length(n) === 0) return
      vec3.normalize(n, n)
      const major = [0, 1, 2].reduce((m, a) =>
        Math.abs(n[a]) > Math.abs(n[m]) ? a : m,
      )
      if (n[major] < 0) vec3.negate(n, n)
      // Slide the plane along its normal into the volume, so one on (or just
      // past) a face takes the bricks beside it under the half-open test.
      let nearest = 0
      let farthest = 0
      for (let a = 0; a < 3; a++) {
        nearest += Math.min(0, n[a]) * common[a]
        farthest += Math.max(0, n[a]) * common[a]
      }
      const offset = o[0] * n[0] + o[1] * n[1] + o[2] * n[2]
      const shift =
        Math.min(Math.max(offset, nearest), farthest - 1e-3) - offset
      const point = o.map((c, a) => c + shift * n[a]) as Vec3f
      // Common voxels one device pixel spans along each axis (0: depth).
      const perPixel = [0, 1, 2].map((a) =>
        Math.max(Math.abs(u[a]), Math.abs(v[a])),
      )
      let level = this.o.minLevel
      for (let l = levels.length - 1; l > this.o.minLevel; l--) {
        const shape = levels[l].shape
        const fits = [0, 1, 2].every(
          (a) =>
            perPixel[a] < 1e-3 ||
            common[a] / shape[a] <= Math.max(1, perPixel[a]) * 1.001,
        )
        if (fits) {
          level = l
          break
        }
      }
      views.push({ point, normal: [n[0], n[1], n[2]], min, max, level })
    })
    return views
  }

  private isBase(): boolean {
    return this.host.volumes?.[0]?.chunkSource === this.volume.chunkSource
  }

  /** The renderers' `_needsGradient` test, read from the host's settings. */
  private hostNeedsGradient(): boolean {
    // The floor carries the 3D gradient; slice bricks only colour the slices.
    if (this.o.placement === 'slices') return false
    const h = this.host
    return (
      h.volumeIllumination > 0 ||
      h.volumeGradientOpacity > 0 ||
      h.volumeSilhouette > 0
    )
  }

  /** Re-plan when lighting flips, so the plan is priced as the GPU holds it. */
  private handleLightingChange(e: Event): void {
    const property = (e as CustomEvent<PropertyChangeDetail>).detail?.property
    if (!property || !LIGHTING_PROPERTIES.has(property)) return
    if (this.hostNeedsGradient() === this.planLit) return
    void this.refocus()
  }

  private currentRadius(): number | Vec3f {
    const radius = this.o.radius
    // A pinned per-axis radius passes straight through. `resolveBudgetPlan`
    // already copied it out of the caller's array; this copy keeps the plan
    // input independent of `this.o` as well.
    if (Array.isArray(radius)) return [radius[0], radius[1], radius[2]]
    if (typeof radius === 'number') return radius
    const common = this.source.levels[0].shape
    // 'volume': a ball that swallows every brick, so nothing is outside the
    // finest shell and the plan comes back uniform -- the budget/maxBricks pass
    // then coarsens it as a whole to the finest level that fits.
    if (radius === 'volume') {
      return Math.hypot(common[0], common[1], common[2]) / 2
    }
    // Render view: a finest CORE around the crosshair, roughly one cell in
    // radius. A too-tight radius leaves coarse (mean-downsampled, so thin
    // structure washes out) bricks right at the focus; a full-cell radius keeps
    // the region you're looking at at the finest level (the budget/maxBricks
    // pass still bounds the overall plan).
    if (this.host.sliceType === SLICE_TYPE.RENDER) return this.o.cellEdge
    // 2D slice views: PER-AXIS sqrt(3) * half-extents over zoom, so the finest
    // region is the ellipsoid with the volume's own aspect. The old scalar was
    // the half-DIAGONAL over zoom, which starves long thin volumes (the
    // motivating case: a 16821 x 7494 x 2070 slide): a single ball wide enough
    // for the long axis over-covers the short axes several times over, the
    // budget/maxBricks pass then coarsens the whole plan uniformly to pay for
    // those wasted bricks, and the long axis — the one the user is actually
    // panning along — ends up coarser than the budget could have afforded.
    // The sqrt(3) keeps this a superset of the old ball: for a cube the two
    // are the same radius (half-diagonal = sqrt(3) * half-edge), so the plan
    // is unchanged bit for bit; for a slab the ellipsoid circumscribes the
    // volume the way the ball did, so at zoom 1 the whole volume is inside
    // the finest shell and the budget pass coarsens it uniformly, as before.
    // Without it the ellipsoid is inscribed, the corners fall outside, and
    // every budget candidate is a mixed-level plan whose 2:1 balance pass is
    // quadratic in bricks (hundreds of seconds on a slide-sized pyramid).
    const zoom = Math.max(1, this.host.pan2Dxyzmm[3] || 1)
    const k = Math.sqrt(3) / (2 * zoom)
    return [common[0] * k, common[1] * k, common[2] * k]
  }

  private async doRefocus(): Promise<void> {
    if (this.disposed) return
    if (this.staleTiles) {
      // Bounded: a hidden tab draws nothing, so plan from what there is.
      if (
        this.staleTiles === this.host.view?.screenSlices &&
        ++this.staleRetries < 20
      )
        return this.refocus()
      this.staleTiles = null
    }
    // Build the plan for the CURRENT focus now, but commit it (this.plan /
    // volume.chunkPlan) and apply the host swap inside a single serialized queue.
    // Two concurrent refocuses could otherwise complete out of order and leave
    // the GPU brick set on an older focus while the handle/HUD report the newer
    // one; chaining guarantees swaps apply in call order, newest last.
    const plan = this.buildPlan()
    // A 'slices' re-plan that lands on the same bricks must not restart their
    // reads. Copy before sorting: chunkRegions is memoized and chunk-indexed.
    const key =
      this.o.placement === 'slices'
        ? [...chunkRegions(plan)].sort().join('|')
        : ''
    // The matching swap may still be in flight: settle with it, not before.
    if (key && key === this.swappedKey) {
      await Promise.race([this.swapChain, this.disposedDeferred.promise])
      return
    }
    this.swappedKey = key
    this.inFlightSwaps++
    const applied = this.swapChain.then(async () => {
      if (this.disposed) return
      this.plan = plan
      this.volume.chunkPlan = plan
      this.readout.keep(plan)
      // Staged bricks the new plan does not request would wait forever.
      const kept = new Set(chunkRegions(plan))
      for (const key of this.servedBricks.keys())
        if (!kept.has(key)) this.servedBricks.delete(key)
      try {
        await this.host.swapVolumeChunkPlan(this.id, plan, {
          keepUntilCovered: this.o.swapPolicy === 'keepUntilCovered',
        })
      } catch (err) {
        // Not on the GPU, so the same plan must not be skipped as a repeat.
        if (this.swappedKey === key) this.swappedKey = ''
        log.warn('NVChunkedVolume: refocus swap failed', err)
      }
      // dispose() may have run while the host held the swap; the pivot write
      // would redraw a torn-down host.
      if (this.disposed) return
      // Leaving 'slices': the 3D render keeps drawing the floor alone until
      // this plan, not the plane bricks it replaces, is the one on the GPU.
      if (this.o.placement !== 'slices' && this.volume.chunkIsRenderFloorOnly)
        this.setRenderFloorOnly(false)
      this.applyRenderCentering()
    })
    // Keep the shared chain resolved so a later throw cannot break the queue,
    // but say so: the swap itself already logs its own failures, so anything
    // landing here (applyRenderCentering, the commit) is unexpected.
    // The count drops on the chain (before any awaiting caller resumes), so
    // whenRefocusIdle never observes a swap as in flight after it has applied.
    this.swapChain = applied
      .catch((err) => log.warn('NVChunkedVolume: swap chain error', err))
      .then(() => {
        this.inFlightSwaps--
      })
    // Race dispose: this swap is queued behind every earlier one, and an
    // earlier swap the host never settles would otherwise pin this caller's
    // promise open forever.
    await Promise.race([this.swapChain, this.disposedDeferred.promise])
  }

  /**
   * Fetch the coarsest pyramid level whole and wrap it as an in-memory NVImage
   * on the same mm box as the streamed volume, for the renderer to orient into
   * the single floor texture. Unlike the streamed volume this one carries CPU
   * voxels (`img`) and no `chunkSource`. Returns null (with a warning) when the
   * level is too large to upload as one texture, when the datatype is
   * unsupported, or when the fetch fails — a missing floor degrades to
   * today's behavior, so it must never fail the load.
   */
  private async buildCoarseFloor(
    frame: number,
    signal: AbortSignal | undefined,
    levelIndex = this.floorLevel,
    placement = this.o.placement,
  ): Promise<NVImage | null> {
    const coarse = this.source.levels[levelIndex]
    const dims: Vec3i = [coarse.shape[0], coarse.shape[1], coarse.shape[2]]
    const voxels = dims[0] * dims[1] * dims[2]
    // 'slices' sized its floor itself (pickFloorLevel) and cannot do without it.
    const isRequired = placement === 'slices'
    if (
      !isRequired &&
      (voxels > COARSE_FLOOR_MAX_VOXELS ||
        Math.max(dims[0], dims[1], dims[2]) > COARSE_FLOOR_MAX_EDGE)
    ) {
      log.warn(
        `NVChunkedVolume: no coarse floor, coarsest level ${dims.join('x')} exceeds the floor size cap`,
      )
      return null
    }
    const Ctor = floorArrayConstructor(this.source.datatypeCode)
    if (!Ctor) {
      log.warn(
        `NVChunkedVolume: no coarse floor, unsupported datatype ${this.source.datatypeCode}`,
      )
      return null
    }
    const isRgb24 = this.source.datatypeCode === NiiDataType.DT_RGB24
    try {
      const bytesPerVoxel = getBitsPerVoxel(this.source.datatypeCode) / 8
      const bytes = await this.read({
        levelIndex,
        texOrigin: [0, 0, 0],
        texDims: dims,
        bytesPerVoxel,
        frame,
        signal,
      })
      const floor = createStreamingNVImage({
        shape: dims,
        spacing: coarse.spacing,
        datatypeCode: isRgb24
          ? NiiDataType.DT_RGBA32
          : this.source.datatypeCode,
        xyztUnits: this.source.xyztUnits,
        calMin: this.volume.calMin ?? 0,
        calMax: this.volume.calMax ?? 1,
        colormap: this.volume.colormap,
        isTransparentBelowCalMin: this.volume.isTransparentBelowCalMin,
        name: `${this.volume.name} floor`,
        id: `${this.volumeId}:floor`,
      })
      floor.floorOwner = this.volume.floorOwner
      if (isRgb24) {
        // Opaque like the streamed bricks (chunkRGBA); the resident RGB24 path
        // would derive alpha from brightness instead.
        floor.img = new Uint8Array(voxels * 4)
        expandRgbToRgba(bytes, floor.img, 0, voxels)
      } else {
        floor.img = toAlignedVoxelView(
          bytes,
          Ctor,
          (voxels * bytesPerVoxel) / Ctor.BYTES_PER_ELEMENT,
        )
      }
      // The floor IS the whole volume at its coarsest level, so it is the best
      // window sample available and it costs no extra fetch.
      this.applyAutoWindow(floor)
      // Drawn like the bricks: a label colormap needs a label LUT, built
      // after the window so Random spans the real range.
      floor.colormapLabel = NVCmaps.labelLutFor(floor.colormap, [
        floor.globalMin,
        floor.globalMax,
      ])
      return floor
    } catch (err) {
      // A frame switch's floor must fail the switch, not degrade silently;
      // nor may 'slices' lose the floor its 3D render is drawn from.
      const isFirst = signal === this.dropped.signal
      if (isRequired || (signal && (signal.aborted || !isFirst))) throw err
      log.warn('NVChunkedVolume: coarse floor unavailable', err)
      return null
    }
  }

  /**
   * Adopt the default display window of `sample`, when the caller did not
   * supply one. `isCropped`: the sample is a central crop, so use all of it.
   *
   * A streamed volume is constructed before a single voxel has been read, so
   * the window it starts with can only be a placeholder (`calMin` 0 /
   * `calMax` 1). That is meaningless for real data — a uint8 store renders
   * saturated white, a uint16 store nearly black — which is why every consumer
   * has had to hand-tune a window per store. Deriving it here removes that
   * from the callers.
   *
   * `robustMin`/`robustMax` are set from the same pair deliberately: contrast
   * dragging scales by `robustMax - robustMin` (`control/dragModes.ts`), which
   * on the placeholder window is a range of 1, making the drag useless on a
   * streamed volume.
   */
  private applyAutoWindow(sample: NVImage, isCropped = false): void {
    if (!this.wantsAutoWindow || this.windowResolved || !sample.img) return
    let derived: [number, number, number, number]
    try {
      derived = isCropped
        ? calMinMaxFrame(sample, 0, [2, 98])
        : robustDisplayWindow(sample.hdr, sample.img)
    } catch (err) {
      // calMinMax throws only for an all-non-finite sample. Keep the
      // placeholder rather than installing a NaN window.
      log.warn(
        'NVChunkedVolume: no automatic window, sample has no finite voxels',
        err,
      )
      return
    }
    const [lo, hi, globalMin, globalMax] = derived
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
      log.warn(
        `NVChunkedVolume: no automatic window, sample is flat (${lo}..${hi})`,
      )
      return
    }
    // `addVolume` stores a SHALLOW COPY of the NVImage
    // (`NVModel.prepareVolume`), and `init` has already added this volume by the
    // time a window can be derived, so the object the scene renders is NOT
    // `this.volume`. Address it by id the way `swapVolumeChunkPlan` does, or the
    // derived window reaches this handle and nothing the user can see. By
    // source, not id: a replacement may reuse the id.
    const scene = this.host.volumes?.find(
      (v) => v.chunkSource === this.volume.chunkSource,
    )
    const targets = new Set<NVImage>([this.volume, sample])
    if (scene) targets.add(scene)
    const { calMin, calMax } = this.loadOptions
    const windowLo = windowOr(calMin, lo)
    const windowHi = windowOr(calMax, hi)
    // A scene window that left the placeholder was set while the sample was
    // in flight (setVolume, UIKit, nv-mcp); keep it (#489), and give it to the
    // floor and the handle too, or the floor bakes the auto window into its
    // texture and the shared hdr saves it.
    const userSet =
      scene &&
      (scene.calMin !== windowOr(calMin, 0) ||
        scene.calMax !== windowOr(calMax, 1))
    const keepLo = userSet ? windowOr(scene.calMin, windowLo) : windowLo
    const keepHi = userSet ? windowOr(scene.calMax, windowHi) : windowHi
    for (const vol of targets) {
      vol.calMin = keepLo
      vol.calMax = keepHi
      vol.hdr.cal_min = keepLo
      vol.hdr.cal_max = keepHi
      vol.robustMin = lo
      vol.robustMax = hi
      vol.globalMin = globalMin
      vol.globalMax = globalMax
      // The generated label palette was sized to the placeholder range.
      const grown = NVCmaps.grownLabelLut(vol.colormap, vol.colormapLabel, [
        globalMin,
        globalMax,
      ])
      if (grown) vol.colormapLabel = grown
    }
    this.windowResolved = true
    log.debug(
      `NVChunkedVolume: auto window ${lo}..${hi} (global ${globalMin}..${globalMax})`,
    )
  }

  /**
   * Record a decoded brick's value range and widen the generated label
   * palette to it. The coarse floor (or window probe) only samples the
   * coarsest level, so an ID present only at finer levels would otherwise
   * fall outside the table: its own colour, but not hideable or selectable.
   * Independent of the display window: it runs with explicit bounds too. The range is recorded under any colormap,
   * so switching to the generated palette later covers bricks already
   * decoded ({@link growLabelsToObserved}). Bricks arriving together are
   * applied once, and the new LUT changes `chunkedDisplayKey`, so the
   * renderer re-streams the resident bricks with it; re-streamed bricks are
   * covered and do not grow it again.
   */
  private growLabelsFromChunk(bytes: Uint8Array, bytesPerVoxel: number): void {
    if (this.disposed) return
    const Ctor = getTypedArrayConstructor(this.source.datatypeCode)
    if (!Ctor || bytesPerVoxel <= 0) return
    const voxels = Math.floor(bytes.byteLength / bytesPerVoxel)
    const range = NVCmaps.finiteLabelRange(
      toAlignedVoxelView(bytes, Ctor, voxels),
      this.volume.hdr.scl_slope,
      this.volume.hdr.scl_inter,
    )
    if (!range) return
    const seen = this.observedLabelRange
    this.observedLabelRange = seen
      ? [Math.min(seen[0], range[0]), Math.max(seen[1], range[1])]
      : range
    const scene = this.host.volumes?.find((v) => v.id === this.volumeId)
    const shown = scene ?? this.volume
    if (!NVCmaps.isGeneratedLabelColormap(shown.colormap)) return
    const lut = shown.colormapLabel
    if (!lut) return
    if (range[0] >= (lut.min ?? 0) && range[1] <= (lut.max ?? 0)) return
    if (this.labelGrowHandle) return
    this.labelGrowHandle = setTimeout(() => this.applyLabelGrowth(), 0)
  }

  private applyLabelGrowth(): void {
    this.labelGrowHandle = null
    if (this.growLabelsToObserved())
      this.host
        ._updateGLChanged()
        .catch((err) => log.warn('NVChunkedVolume: label palette growth', err))
  }

  /**
   * Widen a generated label palette to every value decoded so far. Called
   * after a colormap change (`setVolume`), since bricks the renderer already
   * holds are not decoded again. Returns whether a LUT grew; the caller
   * updates the renderer.
   */
  growLabelsToObserved(): boolean {
    const range = this.observedLabelRange
    if (!range || this.disposed) return false
    const scene = this.host.volumes?.find((v) => v.id === this.volumeId)
    const targets = new Set<NVImage>([this.volume])
    if (scene) targets.add(scene)
    let grew = false
    for (const vol of targets) {
      const grown = NVCmaps.grownLabelLut(
        vol.colormap,
        vol.colormapLabel,
        range,
      )
      if (grown) {
        vol.colormapLabel = grown
        grew = true
      }
    }
    return grew
  }

  /**
   * Read a bounded centred crop of the coarsest level purely to place the
   * window. Only used when no coarse floor exists to read instead.
   */
  private async probeWindow(): Promise<void> {
    if (!getTypedArrayConstructor(this.source.datatypeCode) || this.disposed)
      return
    const frame = this.shownFrame
    try {
      const probe = await this.readProbe(frame, this.dropped.signal)
      if (this.disposed) return
      // A switch committed meanwhile: the window still fits, the sample does not.
      if (frame === this.shownFrame) this.probe = { image: probe, frame }
      this.applyAutoWindow(probe, true)
    } catch (err) {
      if (!this.dropped.signal.aborted)
        log.warn('NVChunkedVolume: window probe unavailable', err)
    }
  }

  /** The window probe's crop of the coarsest level at `frame`. */
  private async readProbe(
    frame: number,
    signal?: AbortSignal,
  ): Promise<NVImage> {
    const levelIndex = this.source.levels.length - 1
    const level = this.source.levels[levelIndex]
    const Ctor = getTypedArrayConstructor(this.source.datatypeCode)
    if (!Ctor) throw new TypeError('no typed array for the datatype')
    const texDims: Vec3i = [
      Math.min(level.shape[0], WINDOW_PROBE_MAX_EDGE),
      Math.min(level.shape[1], WINDOW_PROBE_MAX_EDGE),
      Math.min(level.shape[2], WINDOW_PROBE_MAX_EDGE),
    ]
    const texOrigin: Vec3i = [
      Math.floor((level.shape[0] - texDims[0]) / 2),
      Math.floor((level.shape[1] - texDims[1]) / 2),
      Math.floor((level.shape[2] - texDims[2]) / 2),
    ]
    const bytesPerVoxel = getBitsPerVoxel(this.source.datatypeCode) / 8
    const bytes = await this.read({
      levelIndex,
      texOrigin,
      texDims,
      bytesPerVoxel,
      frame,
      signal,
    })
    const probe = createStreamingNVImage({
      shape: texDims,
      spacing: level.spacing,
      datatypeCode: this.source.datatypeCode,
      xyztUnits: this.source.xyztUnits,
      calMin: 0,
      calMax: 1,
      name: `${this.volume.name} window probe`,
      id: `${this.volumeId}:window-probe`,
    })
    probe.img = toAlignedVoxelView(
      bytes,
      Ctor,
      texDims[0] * texDims[1] * texDims[2],
    )
    return probe
  }

  private applyRenderCentering(): void {
    if (this.o.renderCentering !== 'pivot') return
    // focusFrac is a texture fraction: frac2mm places it on a rotated grid too,
    // where the world extents are only a bounding box.
    const f2m = this.volume.frac2mm as mat4 | undefined
    if (!f2m) return
    this.host.renderPivotMM = vec3.transformMat4(
      vec3.create(),
      this.focusFrac,
      f2m,
    )
  }
}

/** NIfTI types whose IDs reach the GPU as floats: FLOAT64, INT64, UINT64. */
const WIDE_LABEL_TYPES = new Set([64, 1024, 1280])

type ReadoutBrick = {
  level: number
  origin: Vec3i
  dims: Vec3i
  view: TypedVoxelArray
}

/**
 * The decoded bricks of the shown frame's current plan, so a hover readout
 * is exact (source values, labels as integer IDs) at the finest level held.
 * It shadows the plan (a refocus drops the bricks the new plan left; one drawn
 * again from the renderer's decoded tier returns through `chunkReused`), and a
 * frame switch starts it over from the bricks that switch staged; bricks of a
 * frame not yet shown never enter.
 * ponytail: linear scan per read; a few hundred bricks at hover rate.
 */
class BrickReadout {
  private bricks = new ByteLru<string, ReadoutBrick>(
    0,
    (b) => b.view.byteLength,
  )
  get bytes(): number {
    return this.bricks.totalBytes
  }
  constructor(
    private readonly source: ChunkedVolumeSource,
    private readonly cap: () => number,
  ) {}

  /** Regions of the current plan: only its bricks are on screen to read. */
  private planKeys = new Set<string>()

  add(key: string, bytes: Uint8Array): void {
    if (this.planKeys.has(key)) this.put(key, bytes)
  }

  /** Start over on frame `t` with the bricks its switch staged. */
  reset(staged: ReadonlyMap<string, Uint8Array>, _t: number): void {
    this.bricks.clear()
    for (const [key, bytes] of staged) this.put(key, bytes)
  }

  /** Drop the bricks a new plan no longer holds. */
  keep(plan: ChunkPlan): void {
    const kept = new Set(chunkRegions(plan))
    this.planKeys = kept
    this.bricks.remap(new Map([...kept].map((k) => [k, k])))
  }

  private put(key: string, bytes: Uint8Array): void {
    const Ctor = getTypedArrayConstructor(this.source.datatypeCode)
    const bpv = getBitsPerVoxel(this.source.datatypeCode) / 8
    if (!Ctor || !(bpv > 0)) return
    const [level, origin, dims] = key
      .split('|')
      .map((p, i) => (i ? (p.split(',').map(Number) as Vec3i) : Number(p))) as [
      number,
      Vec3i,
      Vec3i,
    ]
    const voxels = dims[0] * dims[1] * dims[2]
    // A short reply fails its upload; it never reaches the readout either.
    if (bytes.byteLength < voxels * bpv) return
    const cap = Math.max(0, this.cap())
    this.bricks.resize(cap)
    // The cap holds even for one brick: a bigger one reads as approximate.
    if (voxels * bpv > cap) return
    const view = toAlignedVoxelView(bytes, Ctor, voxels)
    this.bricks.set(key, { level, origin, dims, view })
  }

  /** Evict the oldest bricks down to the current share of the cap. */
  trim(): void {
    this.bricks.resize(Math.max(0, this.cap()))
  }

  /** Raw value at common-grid voxel [x, y, z], undefined when no brick holds it. */
  value(x: number, y: number, z: number): number | undefined {
    const levels = this.source.levels
    const common = levels[0].shape
    let best: number | undefined
    let bestLevel = Number.POSITIVE_INFINITY
    for (const { level, origin: o, dims, view } of this.bricks.values()) {
      if (level >= bestLevel) continue
      const shape = levels[level].shape
      const [w, h, d] = dims
      const lx = Math.floor((x * shape[0]) / common[0]) - o[0]
      const ly = Math.floor((y * shape[1]) / common[1]) - o[1]
      const lz = Math.floor((z * shape[2]) / common[2]) - o[2]
      if (lx < 0 || ly < 0 || lz < 0 || lx >= w || ly >= h || lz >= d) continue
      best = view[lx + w * (ly + h * lz)]
      bestLevel = level
    }
    return best
  }
}

/** Per-axis max of `halo` and `minHalo`; never shrinks an axis. */
function raiseHalo(halo: Vec3i, minHalo: Vec3i): Vec3i {
  return [
    Math.max(halo[0], minHalo[0]),
    Math.max(halo[1], minHalo[1]),
    Math.max(halo[2], minHalo[2]),
  ]
}

/** A refocus request's completion, resolved by whichever swap absorbs it. */
interface RefocusDeferred {
  promise: Promise<void>
  resolve: () => void
}

function createRefocusDeferred(): RefocusDeferred {
  let resolve: () => void = () => {}
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

function clampLevel(levelIndex: number, source: ChunkedVolumeSource): number {
  return Math.min(Math.max(0, Math.floor(levelIndex)), source.levels.length - 1)
}

/**
 * The host's configured 3D-texture cap (the `maxTextureDimension3D` NiiVue
 * option), when set. `deviceLimit` defaults to this so planned bricks never
 * exceed what the renderer will upload.
 */
function hostDeviceLimit(host: NiiVue): number | undefined {
  const limit = host.opts?.maxTextureDimension3D
  return typeof limit === 'number' && limit > 0 ? limit : undefined
}
