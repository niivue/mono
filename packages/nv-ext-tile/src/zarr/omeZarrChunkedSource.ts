/**
 * Stream an OME-Zarr pyramid as a {@link ChunkedVolumeSource}.
 *
 * This is the whole-store streaming path: `nv.loadChunkedVolume` plans a
 * multi-LOD brick set, and this adapter reads each brick's voxel region from
 * one pyramid level with zarrita. The core owns plan-building, per-level
 * dispatch, concurrency, retry, dedup and GPU residency; this module only
 * moves bytes. (For whole-level, per-channel loading of modest stores, use
 * `omeZarrLoader.ts` instead.)
 *
 * ```ts
 * const source = await fetchOmeZarr(url)
 * await nv.loadChunkedVolume(omeZarrChunkedSource(source, { channel: 1 }))
 * ```
 *
 * The time and channel axes are pinned per source (one channel streams per
 * chunked volume), and the declared spatial axis order is honoured: bricks
 * from an `x y z`-ordered store (the Human Organ Atlas) are transposed to the
 * x-fastest layout the contract requires, so the anatomy presents identically
 * to a conventional `z y x` store. See `notes/ome-zarr-format.md`.
 */

import type {
  ByteLruStats,
  ChunkedVolumeFetch,
  ChunkedVolumeSource,
  TypedVoxelArray,
} from '@niivue/niivue'
import {
  ByteLru,
  getBitsPerVoxel,
  recordChunkPhase,
  timeChunkNetAsync,
  timeChunkPhaseAsync,
} from '@niivue/niivue'
import * as zarr from '@niivue/zarrita-rs/inline'
import { anySignal, slideFetch } from '../rangeFetch'
import { fnv1a } from './chunkWorkerRouting'
import { copyStrided } from './copyStrided'
import {
  allocTypedArrayLike,
  checkOmeZarrIndex,
  type OmeZarrSpatialOrder,
  omeroActiveChannels,
} from './omeZarr'
import {
  countingFetch,
  isOmeZarrOriented,
  METADATA_KEY,
  type OmeZarrLoadOptions,
  type OmeZarrSource,
  type OpenOmeZarrOptions,
  omeZarrFetchStore,
  omeZarrNiftiDatatype,
  omeZarrSceneUnits,
  omeZarrVoxelToWorld,
  openOmeZarr,
} from './omeZarrLoader'
import {
  OME_ZARR_PERSIST_BYTES,
  openPersistentByteCache,
  type PersistentByteCache,
  type PersistentCacheOptions,
  type PersistentCacheStats,
  withPersistentBytes,
} from './persistentByteCache'

/** Options for {@link omeZarrChunkedSource}. */
export interface OmeZarrChunkedSourceOptions {
  /** Channel to stream. Defaults to the first active one (omero). */
  channel?: number
  /** Timepoint read when a fetch states no `frame`. Defaults to the first. */
  timepoint?: number
  /**
   * Read regions in the store's own axis order, ignoring the placement's
   * reordering and flips (0.6 affine, RFC-4 orientations or the default y/z
   * turn; 2D slide tiles address stored x/y). Default false.
   */
  storedOrder?: boolean
}

/** A chunk read that may override the source's channel (slide tiles). */
export interface OmeZarrChunkFetch extends ChunkedVolumeFetch {
  channel?: number
}

/** An RGB slide tile from a chunk worker: opaque RGBA bytes, or a bitmap of them. */
export type DisplayTile = 'rgba' | 'bitmap'

/** A hash of the structure (axes, levels, dtype, omero): a source's `revision`. */
function structureRevision(source: OmeZarrSource): string {
  const json = JSON.stringify([
    source.info,
    source.levels.map((l) => [l.shape, l.dtype]),
  ])
  return (fnv1a(json) >>> 0).toString(16)
}

/** A {@link ChunkedVolumeSource} that keeps its opened pyramid reachable. */
export interface OmeZarrChunkedSource extends ChunkedVolumeSource {
  /** The opened store behind the adapter (levels, omero channels, axes). */
  readonly zarr: OmeZarrSource
  /** The channel streamed: the one asked for, else the first active. */
  readonly channel: number
  /**
   * The stored spatial axis behind display x, y, z: the store's own order, or
   * as placed by a 0.6 affine or RFC-4 orientations, each voxel axis on RAS.
   */
  readonly order: OmeZarrSpatialOrder
  /** Display x, y, z that run reversed against their stored axis. */
  readonly flip: readonly boolean[]
  /**
   * The store-level byte cache, when one was built for this source. Present
   * on {@link fetchOmeZarrChunkedSource} results with a non-zero budget, so a
   * host can read its `stats` to see whether the budget is
   * doing anything; absent when the caller brought its own store.
   */
  readonly byteCache?: ByteLru<string, Uint8Array | undefined>
  /**
   * The byte cache's counters, wherever the cache lives. Prefer this over
   * {@link byteCache} in a host that just wants to report a hit rate: with the
   * chunk worker pool on there is no single byte cache on this thread to
   * read, and this returns the pool's caches summed instead.
   */
  readonly byteCacheStats?: () => ByteLruStats
  /**
   * The persistent tier's counters, when one was opened for this source. Same
   * arrangement as {@link byteCacheStats}: with the chunk worker pool on, the
   * caches live on the workers and this sums them.
   */
  readonly persistStats?: () => PersistentCacheStats
  /**
   * Release what this source holds: abort its reads (they reject
   * `AbortError`), drop its byte cache and terminate the chunk worker pool
   * when one is running. Safe to call more than once.
   */
  readonly dispose?: () => void
}

/**
 * How the streamed volume presents the store's spatial axes: the stored axis
 * behind each of display x, y, z, whether it runs reversed, and the residual
 * affine handed to core. Core places bricks as delivered, so a store affine
 * (0.6) picks the order and flips that bring every voxel axis onto its nearest
 * RAS world axis, leaving only rotation and translation in `affine`.
 */
interface Presentation {
  order: OmeZarrSpatialOrder
  /** Display axis c shows stored (by-name) axis perm[c]. */
  perm: readonly number[]
  flip: readonly boolean[]
  /** `levels[0]` voxel -> world, row-major, scene units; absent in stored order. */
  affine?: number[]
}

/** The 6 orderings of three axes. */
const PERMUTATIONS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
] as const

function omeZarrPresentation(
  source: OmeZarrSource,
  storedOrder: boolean | undefined,
  perUm: number,
): Presentation {
  const { order, levels } = source
  // In scene units before the float32 order test, so it reads as core will.
  const voxelToWorld = storedOrder
    ? null
    : omeZarrVoxelToWorld(source)?.map((row) => row.map((v) => v * perUm))
  if (!voxelToWorld)
    return { order, perm: [0, 1, 2], flip: [false, false, false] }
  const level0 = levels[0]
  const byName = [order.x, order.y, order.z]
  const strength = (p: readonly number[]) =>
    Math.abs(
      voxelToWorld[0][p[0]] * voxelToWorld[1][p[1]] * voxelToWorld[2][p[2]],
    )
  // Core re-derives the axis order from the residual affine (calculateRAS:
  // column x takes its largest row, then column y the larger remaining row) and
  // refuses any order but x, y, z, so keep only orders it reads back as is.
  // Compare in float32, as core does: a 45 degree tie must fail here, before
  // a replacing load clears the scene.
  const kept = (p: readonly number[]) => {
    const m = (r: number, c: number) =>
      Math.abs(Math.fround(voxelToWorld[r][p[c]]))
    return m(1, 0) <= m(0, 0) && m(2, 0) <= m(0, 0) && m(1, 1) > m(2, 1)
  }
  // Strongest first; the sort is stable, so ties keep table order.
  const perm = PERMUTATIONS.filter(kept).sort(
    (a, b) => strength(b) - strength(a),
  )[0]
  if (!perm)
    throw new Error(
      'OME-Zarr: affine is too oblique to stream (no voxel axis order puts ' +
        'each axis nearest its own world axis)',
    )
  const flip = [0, 1, 2].map((r) => voxelToWorld[r][perm[r]] < 0)
  // world = voxelToWorld * stored; stored[perm[c]] = flip ? n - 1 - shown[c] : shown[c]
  const affine = new Array<number>(16).fill(0)
  affine[15] = 1
  for (let r = 0; r < 3; r++) {
    affine[r * 4 + 3] = voxelToWorld[r][3]
    for (let c = 0; c < 3; c++) {
      const v = voxelToWorld[r][perm[c]]
      affine[r * 4 + c] = flip[c] ? 0 - v : v // 0 - v: no -0
      if (flip[c]) affine[r * 4 + 3] += v * (level0.dims[perm[c]] - 1)
    }
  }
  return {
    order: { x: byName[perm[0]], y: byName[perm[1]], z: byName[perm[2]] },
    perm,
    flip,
    affine,
  }
}

/**
 * Read one brick's voxel region from one pyramid level: clamp the requested
 * display-space region to the level's extent, slice the store over its own
 * declared axes (reversed where the presentation flips one), and lay the block
 * out x-fastest, zero-padded back up to the full `texDims` where the region
 * runs past the array bounds.
 */
async function readLevelRegion(
  source: OmeZarrSource,
  shown: Presentation,
  channel: number,
  timepoint: number,
  req: ChunkedVolumeFetch,
): Promise<Uint8Array> {
  const { levelIndex, texOrigin, texDims, bytesPerVoxel } = req
  if (
    !Number.isInteger(levelIndex) ||
    levelIndex < 0 ||
    levelIndex >= source.levels.length
  ) {
    throw new Error(
      `OME-Zarr: level index ${levelIndex} is out of range ` +
        `(source has ${source.levels.length})`,
    )
  }
  const array = source.arrays[levelIndex]
  const [sx, sy, sz] = texDims
  const [x0, y0, z0] = texOrigin
  const expectedBytes = sx * sy * sz * bytesPerVoxel
  const { indices } = source
  const { order, flip } = shown
  const extent = (position: number) =>
    position < 0 ? 1 : array.shape[indices.spatial[position]]
  const nx = extent(order.x)
  const ny = extent(order.y)
  const nz = extent(order.z)

  // Clamp to the level's real extent; the remainder zero-pads (out-of-bounds
  // voxels hold the fill value 0, matching zarr's own convention).
  const rx = Math.min(x0 + sx, nx) - x0
  const ry = Math.min(y0 + sy, ny) - y0
  const rz = Math.min(z0 + sz, nz) - z0
  if (rx <= 0 || ry <= 0 || rz <= 0) {
    return new Uint8Array(expectedBytes)
  }

  // A flipped axis shows stored index n - 1 - i at display index i.
  const span = (lo: number, count: number, n: number, reversed: boolean) =>
    reversed ? zarr.slice(n - lo - count, n - lo) : zarr.slice(lo, lo + count)
  const selection = array.shape.map((_extent, axis) => {
    if (axis === indices.channel) {
      return channel
    }
    if (axis === indices.time) {
      return timepoint
    }
    const position = indices.spatial.indexOf(axis)
    if (position < 0) {
      return 0
    }
    if (position === order.x) {
      return span(x0, rx, nx, flip[0])
    }
    if (position === order.y) {
      return span(y0, ry, ny, flip[1])
    }
    return span(z0, rz, nz, flip[2])
  })

  const block = await zarr.get(array, selection, { signal: req.signal })
  if (typeof block !== 'object' || block === null || !('data' in block)) {
    throw new Error('OME-Zarr: reading a level region returned no block')
  }
  const data = block.data as TypedVoxelArray
  const stride = block.stride
  // A 2D store's missing axis (position -1) can land on any display axis.
  const strideOf = (position: number) => (position < 0 ? 0 : stride[position])
  const strideX = strideOf(order.x)
  const strideY = strideOf(order.y)
  const strideZ = strideOf(order.z)
  // Reversed axes step backwards; a negative stride also fails the fast path.
  const steps = [strideX, strideY, strideZ].map((s, a) => (flip[a] ? -s : s))

  // Fast path: full-coverage read already in x-fastest order.
  if (
    rx === sx &&
    ry === sy &&
    rz === sz &&
    steps[0] === 1 &&
    steps[1] === rx &&
    (rz === 1 || steps[2] === rx * ry)
  ) {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    if (bytes.byteLength !== expectedBytes) {
      throw new Error(
        `OME-Zarr: region at ${texOrigin.join(',')} returned ` +
          `${bytes.byteLength}B, expected ${expectedBytes}B`,
      )
    }
    return bytes
  }

  const out = allocTypedArrayLike(data, sx * sy * sz)
  const assembleStart = performance.now()
  // Reversed axes start from the block's far end.
  const base =
    (flip[0] ? (rx - 1) * strideX : 0) +
    (flip[1] ? (ry - 1) * strideY : 0) +
    (flip[2] ? (rz - 1) * strideZ : 0)
  copyStrided(out, data, [rx, ry, rz], steps, sx, sx * sy, base)
  recordChunkPhase('assemble', performance.now() - assembleStart, expectedBytes)
  return new Uint8Array(out.buffer, out.byteOffset, expectedBytes)
}

/**
 * Channels 0-2 of a uint8 plane region (stored x/y) as opaque RGBA. Chunks
 * decode straight into it, whether they hold one channel or all three.
 */
export async function readRgbaRegion(
  source: Pick<OmeZarrSource, 'arrays' | 'indices' | 'order'>,
  req: ChunkedVolumeFetch,
): Promise<Uint8Array<ArrayBuffer>> {
  const { indices, order } = source
  const array = source.arrays[req.levelIndex]
  const [x0, y0, z0] = req.texOrigin
  const [w, h] = req.texDims
  const data = new Uint8Array(w * h * 4)
  new Uint32Array(data.buffer).fill(0xff000000)
  const stride: number[] = []
  const along = (step: number, from: number, count: number) => {
    stride.push(step)
    return zarr.slice(from, from + count)
  }
  const selection = array.shape.map((_, axis) => {
    if (axis === indices.channel) return along(1, 0, 3)
    if (axis === indices.time) return req.frame ?? 0
    const position = indices.spatial.indexOf(axis)
    if (position < 0) return 0
    if (position === order.x) return along(4, x0, w)
    if (position === order.y) return along(4 * w, y0, h)
    return z0
  })
  await zarr.get(array, selection, {
    signal: req.signal,
    out: { data, stride },
  })
  return data
}

/**
 * Adapt an opened OME-Zarr pyramid to the core chunk-streaming seam.
 *
 * The returned source's `levels` are finest-first in DISPLAY terms (dims and
 * spacing in x, y, z, in {@link omeZarrSceneUnits}), with each level labelled by its dataset
 * index so telemetry matches the store's own pyramid numbering.
 */
export function omeZarrChunkedSource(
  source: OmeZarrSource,
  options: OmeZarrChunkedSourceOptions = {},
): OmeZarrChunkedSource {
  const dtype = source.levels[0].dtype
  for (const level of source.levels) {
    if (level.dtype !== dtype) {
      throw new Error(
        `OME-Zarr: mixed level dtypes ('${dtype}' vs '${level.dtype}')`,
      )
    }
  }
  const datatypeCode = omeZarrNiftiDatatype(dtype)
  const bytesPerVoxel = getBitsPerVoxel(datatypeCode) / 8

  const channel =
    options.channel ??
    omeroActiveChannels(source.info.channels, source.channelCount)[0]
  checkOmeZarrIndex('channel', channel, source.channelCount)
  const timepoint = options.timepoint ?? 0
  checkOmeZarrIndex('timepoint', timepoint, source.timepointCount)
  const units = omeZarrSceneUnits(source, options.storedOrder)
  const shown = omeZarrPresentation(source, options.storedOrder, units.perUm)
  const { perm, affine } = shown
  // A scanner affine may scale as well as rotate: spacing follows its columns.
  const stretch = [0, 1, 2].map((c) =>
    affine
      ? Math.hypot(affine[c], affine[4 + c], affine[8 + c]) /
        (source.levels[0].spacingUm[perm[c]] * units.perUm)
      : 1,
  )

  return {
    zarr: source,
    channel,
    order: shown.order,
    flip: shown.flip,
    frames: source.timepointCount,
    revision: structureRevision(source),
    datatypeCode,
    xyztUnits: units.xyztUnits,
    affine,
    isOrientationUnknown: options.storedOrder || !isOmeZarrOriented(source),
    levels: source.levels.map((level) => ({
      level: level.datasetIndex,
      shape: perm.map((p) => level.dims[p]) as [number, number, number],
      spacing: perm.map(
        (p, c) => level.spacingUm[p] * stretch[c] * units.perUm,
      ) as [number, number, number],
    })),
    async fetchChunk(req: ChunkedVolumeFetch): Promise<Uint8Array> {
      if (req.bytesPerVoxel !== bytesPerVoxel) {
        throw new Error(
          `OME-Zarr: fetch asked for ${req.bytesPerVoxel} bytes/voxel, ` +
            `the store holds ${bytesPerVoxel}`,
        )
      }
      const expected =
        req.texDims[0] * req.texDims[1] * req.texDims[2] * req.bytesPerVoxel
      const frame = req.frame ?? timepoint
      checkOmeZarrIndex('frame', frame, source.timepointCount)
      // A slide's tile reads (through the chunk workers) name their channel.
      const c = (req as OmeZarrChunkFetch).channel ?? channel
      checkOmeZarrIndex('channel', c, source.channelCount)
      return timeChunkPhaseAsync(
        'read',
        () => readLevelRegion(source, shown, c, frame, req),
        expected,
      )
    },
  }
}

type StoreGet = zarr.AsyncReadable['get']
type StoreGetRange = NonNullable<zarr.AsyncReadable['getRange']>

/**
 * Wrap a zarr store so every byte read is timed into the `net` phase of
 * {@link chunkTimingSnapshot} — the network round trip, or the near-zero cost
 * of a hit in the byte LRU when this wraps a cached store.
 *
 * It is a plain delegate rather than a subclass so it composes with
 * `withByteCaching` in either order; put it OUTSIDE the cache to measure "time
 * to get the bytes in hand" (cache hits then show up as the fast reads they
 * are), and inside it to measure the origin alone. `getRange` is forwarded
 * only when the wrapped store has it, so a sharded store keeps its range path.
 *
 * One `zarr.get` fans out to every store chunk covering the region, so these
 * calls overlap; the timing they feed also maintains the `netBusyMs` union so
 * that overlap does not multiply-count the same wall clock.
 */
export function withChunkTiming(store: zarr.AsyncReadable): zarr.AsyncReadable {
  const get: StoreGet = (key, opts) =>
    timeChunkNetAsync(() => store.get(key, opts))
  const inner = store.getRange
  if (!inner) return { get }
  const getRange: StoreGetRange = (key, range, opts) =>
    timeChunkNetAsync(() => inner.call(store, key, range, opts))
  return { get, getRange }
}

/** Options for {@link fetchOmeZarrChunkedSource}. */
/** Reads another format as OME-Zarr, e.g. `precomputedStore`. */
export type StoreAdapter = (store: zarr.AsyncReadable) => zarr.AsyncReadable

export interface FetchOmeZarrChunkedSourceOptions
  extends OpenOmeZarrOptions,
    OmeZarrChunkedSourceOptions,
    Pick<OmeZarrLoadOptions, 'fetch'> {
  /**
   * Byte budget for the store-level LRU cache (raw store responses, including
   * remembered absent chunks). 0 disables caching. Default 256 MiB.
   */
  cacheBytes?: number
  /**
   * Chunk-reading workers to run. Omit for the default (half the reported
   * cores, at most four); `0` keeps every read on the calling thread.
   *
   * With a pool running, `cacheBytes` is SPLIT across the workers rather than
   * given to each, so the budget still bounds total memory. Ignored when
   * `fetch` is set (a function cannot cross to a worker) or where Workers
   * are unavailable, and a read that fails for an infrastructure reason falls
   * back to this thread.
   */
  workers?: number
  /**
   * Keep raw store bytes across sessions, so a reload streams from disk
   * instead of the network. `true` takes the defaults; an object sizes and
   * names the cache. Off by default: it writes to the user's disk, which is
   * theirs to opt into.
   *
   * With a pool running, the budget is SPLIT across the workers the same way
   * `cacheBytes` is, and they share one backing store. Requires a secure
   * context with Cache Storage; where there is none, this is a no-op.
   */
  persist?: boolean | PersistentCacheOptions
  /**
   * Wraps the store above its caches, so they hold raw bytes: e.g.
   * `precomputedStore` reads another format as OME-Zarr. A wrapper cannot
   * cross to a worker, so reads stay on this thread.
   */
  adapter?: StoreAdapter
}

/** Default byte budget for {@link fetchOmeZarrChunkedSource}'s store cache. */
export const OME_ZARR_CHUNK_CACHE_BYTES = 256 * 2 ** 20

/**
 * `Error.name` for a chunk read that failed on its own terms — a missing
 * store, a region that will not decode. It marks the failures that re-running
 * elsewhere would only repeat, so the worker path knows not to pay for the
 * same read twice on the render thread.
 */
export const OME_ZARR_CHUNK_ERROR = 'OmeZarrChunkError'

/**
 * Open a store by URL with a byte-caching wrapper and adapt it for
 * `nv.loadChunkedVolume`. The opened pyramid stays reachable on the result's
 * `zarr` property (level metadata, omero channels).
 *
 * Every read runs on the CALLING thread. This is the primitive both sides of
 * the worker pool are built from: {@link fetchOmeZarrChunkedSource} calls it
 * to hold the metadata and to keep a fallback read path, and each chunk worker
 * calls it to do the reading. Reach for it directly when you want a store with
 * no pool behind it at all.
 */
export async function openOmeZarrChunkedSource(
  url: string,
  options: FetchOmeZarrChunkedSourceOptions = {},
  metadata?: Map<string, Uint8Array | undefined>,
  /** Told each response's byte count (HEADs excluded); the chunk workers report it. */
  countWire?: (bytes: number) => void,
): Promise<OmeZarrChunkedSource> {
  // Page-relative URLs resolve here, so persisted keys are absolute.
  const href = new URL(url, globalThis.location?.href).href
  const cacheBytes = options.cacheBytes ?? OME_ZARR_CHUNK_CACHE_BYTES
  // Not through `options.fetch`: a custom fetch would decline persistence.
  const fetched = omeZarrFetchStore(
    href,
    countWire
      ? countingFetch(options.fetch, countWire)
      : options.fetch && slideFetch(options.fetch),
    !options.fetch,
  )
  const base = metadata ? withMetadata(fetched, metadata) : fetched
  // Innermost of the three tiers: below memory, above the network. A read
  // reaches it only when the byte LRU could not answer, and what it hands back
  // is what the network would have -- raw, still-compressed store bytes.
  const persistCache = await openPersistTier(
    persistable(href, options) && options.persist,
  )
  const persisted = persistCache
    ? withPersistentBytes(base, persistCache, href)
    : base
  const byteCache =
    cacheBytes > 0
      ? new ByteLru<string, Uint8Array | undefined>(cacheBytes)
      : undefined
  const cached = byteCache
    ? zarr.withByteCaching(persisted, { cache: byteCache })
    : persisted
  // Above the caches, so a byte-cache hit is measured as the fast read it is
  // and the `net` phase answers "how long did it take to get these bytes in
  // hand". Below an adapter, whose decode is CPU work, not `net`.
  const timed = withChunkTiming(cached)
  const store = options.adapter ? options.adapter(timed) : timed
  const source = omeZarrChunkedSource(
    await openOmeZarr(store, options),
    options,
  )
  const closed = new AbortController()
  return {
    ...source,
    fetchChunk: async (req) => {
      closed.signal.throwIfAborted()
      return source.fetchChunk({
        ...req,
        signal: anySignal(req.signal, closed.signal),
      })
    },
    dispose: () => {
      closed.abort()
      byteCache?.clear()
    },
    ...(persistCache ? { persistStats: () => persistCache.stats } : {}),
    ...(byteCache ? { byteCache, byteCacheStats: () => byteCache.stats } : {}),
  }
}

/**
 * Answer metadata reads from `metadata`, recording the ones it lacks (a 404
 * as undefined, so a v2 store's v3 probe replays too). The main thread opens
 * with an empty map and hands it to the chunk workers, which then open with
 * no request at all.
 */
export function withMetadata(
  store: zarr.AsyncReadable,
  metadata: Map<string, Uint8Array | undefined>,
): zarr.AsyncReadable {
  const getRange = store.getRange?.bind(store)
  return {
    async get(key, opts) {
      if (!METADATA_KEY.test(key)) return store.get(key, opts)
      if (metadata.has(key)) return metadata.get(key)
      const value = await store.get(key, opts)
      metadata.set(key, value)
      return value
    },
    ...(getRange ? { getRange } : {}),
  }
}

/**
 * Whether a store's bytes may persist (contract section 6, owner OQ11): only
 * on a credential-free http(s) URL. A query (a signed URL or `?token=`), userinfo or
 * a custom fetch (which may add auth headers) keeps them in memory only.
 * `persist` is already the explicit opt-in that declares the store immutable.
 */
export function persistable(
  url: string,
  options: Pick<FetchOmeZarrChunkedSourceOptions, 'fetch' | 'persist'>,
): boolean {
  // A page-relative URL is judged as the absolute one it fetches.
  const base = globalThis.location?.href
  const href = URL.canParse(url, base) ? new URL(url, base).href : url
  const ok =
    !options.fetch &&
    /^https?:\/\//i.test(href) &&
    !/[?#]/.test(href) &&
    !/\/\/[^/]*@/.test(href)
  if (!ok && options.persist && !declinedWarned) {
    declinedWarned = true
    console.warn(
      'OME-Zarr: persist ignored: it needs an http(s) URL with no query or credentials, and no custom fetch',
    )
  }
  return ok
}
let declinedWarned = false

/**
 * Open the persistent tier a `persist` option asks for, or null. Null covers
 * both "the caller did not ask" and "this context has no Cache Storage", which
 * the read path treats identically: no tier, no change in behaviour.
 */
function openPersistTier(
  persist: boolean | PersistentCacheOptions | undefined,
): Promise<PersistentByteCache | null> {
  if (!persist) return Promise.resolve(null)
  const options = persist === true ? {} : persist
  // Spread rather than pick: `scope` and `scopes` decide which keys this cache
  // owns, and dropping them would hand every worker the whole store.
  return openPersistentByteCache({
    ...options,
    maxBytes: options.maxBytes ?? OME_ZARR_PERSIST_BYTES,
  })
}
