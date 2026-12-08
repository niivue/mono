/**
 * Stream a Neuroglancer Precomputed volume as a {@link ChunkedVolumeSource}.
 *
 * ```ts
 * const source = await fetchPrecomputedChunkedSource(
 *   'precomputed://https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/minnie/minnie65/em',
 * )
 * await nv.loadChunkedVolume(source, { calMin: 86, calMax: 172 })
 * ```
 *
 * The core plans bricks and asks for a voxel region of one level; this module
 * finds the Precomputed chunks covering it (unsharded files or sharded keys),
 * decodes them (raw, JPEG, PNG) and copies the overlap into the brick. Decoded
 * chunks are kept in a byte LRU, and concurrent bricks that share a chunk
 * share its read; that read is abandoned only when every brick waiting on it
 * has been aborted.
 *
 * Coordinates: y and z are reversed (Precomputed y runs down, NiiVue's up), so
 * level voxel (x, y, z) is NiiVue voxel (x, n_y - 1 - y, n_z - 1 - z), placed as
 * a streamed OME-Zarr level is: voxel 0 at world 0 with `diag(spacing)`,
 * spacing in micrometres (the scale's `resolution` / 1000). `voxelOffset`
 * (the finest level's) maps the unreversed local voxel back to the dataset's
 * own voxel coordinates, as Neuroglancer shows them.
 */

import type {
  ChunkedVolumeFetch,
  ChunkedVolumeSource,
  SlideFetch,
} from '@niivue/niivue'
import {
  ByteLru,
  NIFTI_UNITS_MICRON,
  NiiDataType,
  timeChunkNetAsync,
  timeChunkPhaseAsync,
  withSpatialUnits,
} from '@niivue/niivue'
import {
  accumulateMean,
  downsampledShape,
  type FloorCaps,
  floorFactors,
  voxelView,
  writeMeans,
} from './floorLevels'
import {
  BYTES_PER_VOXEL,
  browserImageDecoder,
  chunkDims,
  chunkGrid,
  compressedMortonCode,
  decodeChunk,
  type PrecomputedImageDecoder,
  unshardedChunkPath,
  type Vec3,
} from './precomputedChunks'
import {
  type PrecomputedDataType,
  type PrecomputedInfo,
  type PrecomputedScale,
  parsePrecomputedInfo,
  precomputedHttpUrl,
} from './precomputedInfo'
import {
  httpPrecomputedIo,
  maybeGunzip,
  type PrecomputedIo,
} from './precomputedIo'
import { ShardedReader } from './shardedReader'

/** Decoded chunk budget (default 256 MiB). */
export const PRECOMPUTED_CHUNK_CACHE_BYTES = 256 * 1024 * 1024

// Chunk reads under way at once per source; a floor read of a large region
// otherwise opens one request per chunk before any answers.
const MAX_CHUNK_READS = 32

const NIFTI_TYPES: Partial<Record<PrecomputedDataType, number>> = {
  uint8: NiiDataType.DT_UINT8,
  int8: NiiDataType.DT_INT8,
  uint16: NiiDataType.DT_UINT16,
  int16: NiiDataType.DT_INT16,
  uint32: NiiDataType.DT_UINT32,
  int32: NiiDataType.DT_INT32,
  float32: NiiDataType.DT_FLOAT32,
}

export interface PrecomputedVolume {
  /** The http(s) root, no trailing slash. */
  url: string
  info: PrecomputedInfo
  io: PrecomputedIo
}

export interface OpenPrecomputedOptions {
  /** Custom fetch (auth headers, a proxy); called as `globalThis.fetch` is. */
  fetch?: SlideFetch
  signal?: AbortSignal
}

/**
 * Read a Precomputed root's `info`. `url` may be `precomputed://...`, `gs://`,
 * `s3://` or http(s); a gzipped `info` (served without Content-Encoding) is
 * accepted.
 */
export async function openPrecomputed(
  url: string,
  { fetch, signal }: OpenPrecomputedOptions = {},
): Promise<PrecomputedVolume> {
  const root = precomputedHttpUrl(url)
  const io = httpPrecomputedIo(root, fetch)
  const bytes = await io.get('info', signal)
  if (!bytes) throw new Error(`precomputed: no info file at ${root}/info`)
  const text = new TextDecoder().decode(await maybeGunzip(bytes))
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new Error(`precomputed: ${root}/info is not JSON`)
  }
  return { url: root, info: parsePrecomputedInfo(json), io }
}

export interface PrecomputedChunkedSourceOptions {
  /** Channel streamed (default 0). */
  channel?: number
  /**
   * Stream a 3-channel uint8 volume as colour: channels 0-2 interleaved as
   * RGB24 (NIfTI datatype 128) in place of one `channel`.
   */
  rgb?: boolean
  /**
   * Indices into `info.scales` to stream, finest first after sorting (default:
   * all). Dropping the finest scales caps the detail (and the world grid,
   * which is the finest level's) at a coarser resolution.
   */
  scales?: number[]
  /** Decoded chunk budget in bytes (default {@link PRECOMPUTED_CHUNK_CACHE_BYTES}). */
  cacheBytes?: number
  /** JPEG/PNG decoder (default: `createImageBitmap` + `OffscreenCanvas`). */
  decodeImage?: PrecomputedImageDecoder
  /**
   * Add 2x mean-downsampled levels below the coarsest scale until one fits
   * core's coarse floor caps (256^3 voxels, 512 per edge), so a pyramid that
   * stops above them still gets a floor (default true). Building the floor
   * then reads the whole coarsest stated scale once. Caps other than core's
   * may be given; `false` adds none.
   */
  floorLevels?: boolean | FloorCaps
}

export interface PrecomputedChunkedSource extends ChunkedVolumeSource {
  readonly precomputed: PrecomputedVolume
  /** The streamed scales, finest first (`levels[i]` is `scales[i]`). */
  readonly scales: PrecomputedScale[]
  /**
   * Downsample factors of the synthetic levels after `scales` (relative to the
   * coarsest scale): `levels[scales.length + i]` is `floorFactors[i]` x coarser.
   */
  readonly floorFactors: number[]
  /** The finest streamed scale's `voxel_offset`: local voxel + this = dataset voxel. */
  readonly voxelOffset: Vec3
  readonly chunkCache: ByteLru<string, Uint8Array | undefined>
  /**
   * A region of stated scale `levelIndex` in the dataset's own orientation
   * (y down, nothing reversed), as a 2D slide reads it.
   */
  readRegion(req: ChunkedVolumeFetch): Promise<Uint8Array>
}

interface InFlight {
  promise: Promise<Uint8Array | undefined>
  controller: AbortController
  waiters: number
}

const abortError = (signal: AbortSignal): unknown =>
  signal.reason ?? new DOMException('Aborted', 'AbortError')

/** Adapt an opened Precomputed volume to the core chunk-streaming seam. */
export function precomputedChunkedSource(
  volume: PrecomputedVolume,
  options: PrecomputedChunkedSourceOptions = {},
): PrecomputedChunkedSource {
  const { info } = volume
  const rgb = options.rgb === true
  if (rgb && (info.dataType !== 'uint8' || info.numChannels !== 3))
    throw new Error(
      `precomputed: rgb needs 3 uint8 channels, the volume has ${info.numChannels} ${info.dataType}`,
    )
  const datatypeCode = rgb ? NiiDataType.DT_RGB24 : NIFTI_TYPES[info.dataType]
  if (datatypeCode === undefined)
    throw new Error(
      `precomputed: ${info.dataType} volumes cannot stream yet (64-bit segment IDs need relabelling)`,
    )
  const channel = options.channel ?? 0
  if (!Number.isInteger(channel) || channel < 0 || channel >= info.numChannels)
    throw new Error(
      `precomputed: channel ${channel} is not in [0, ${info.numChannels})`,
    )
  const picked = options.scales ?? info.scales.map((_, i) => i)
  for (const i of picked)
    if (!Number.isInteger(i) || i < 0 || i >= info.scales.length)
      throw new Error(
        `precomputed: scale ${i} is not in [0, ${info.scales.length})`,
      )
  if (picked.length === 0) throw new Error('precomputed: no scales picked')
  const voxelVolume = (s: PrecomputedScale): number =>
    s.resolution[0] * s.resolution[1] * s.resolution[2]
  const scales = [...new Set(picked)]
    .map((i) => info.scales[i])
    .sort((a, b) => voxelVolume(a) - voxelVolume(b))
  const components = rgb ? 3 : 1
  const bpv = BYTES_PER_VOXEL[info.dataType] * components
  const coarsest = scales[scales.length - 1]
  const synthetic =
    options.floorLevels === false
      ? []
      : floorFactors(
          coarsest.size,
          typeof options.floorLevels === 'object'
            ? options.floorLevels
            : undefined,
        )
  const decodeImage = options.decodeImage ?? browserImageDecoder
  const io = timedIo(volume.io)
  const sharded = scales.map((s) =>
    s.sharding ? new ShardedReader(io, s.key, s.sharding) : null,
  )
  const grids = scales.map(chunkGrid)
  // An absent chunk is charged a nominal size, so a sparse volume's entries stay bounded.
  const cache = new ByteLru<string, Uint8Array | undefined>(
    options.cacheBytes ?? PRECOMPUTED_CHUNK_CACHE_BYTES,
    (v) => (v?.byteLength ?? 0) + 64,
  )
  const inFlight = new Map<string, InFlight>()
  let disposed = false
  const lifetime = new AbortController()
  let reading = 0
  const queued: (() => void)[] = []
  // A freed slot passes straight to the next queued read.
  const release = (): void => {
    const next = queued.shift()
    if (next) next()
    else reading--
  }

  // Encoded bytes of chunk `c` of level `li`, decoded to one channel.
  const load = async (
    li: number,
    c: Vec3,
    signal: AbortSignal,
  ): Promise<Uint8Array | undefined> => {
    const scale = scales[li]
    const reader = sharded[li]
    const bytes = reader
      ? await reader.read(compressedMortonCode(c, grids[li]), signal)
      : await io.get(unshardedChunkPath(scale, c), signal)
    if (!bytes) return undefined
    return decodeChunk(scale, bytes, chunkDims(scale, c), {
      dataType: info.dataType,
      numChannels: info.numChannels,
      channel,
      decodeImage,
      rgb,
    })
  }

  // The chunk, from the cache, a read already under way, or a new read.
  const chunk = (
    li: number,
    c: Vec3,
    signal?: AbortSignal,
  ): Promise<Uint8Array | undefined> => {
    const key = `${li}:${c[0]},${c[1]},${c[2]}`
    if (cache.has(key)) return Promise.resolve(cache.get(key))
    if (signal?.aborted) return Promise.reject(abortError(signal))
    let entry = inFlight.get(key)
    if (!entry) {
      const controller = new AbortController()
      const shared = AbortSignal.any([controller.signal, lifetime.signal])
      const run = async (): Promise<Uint8Array | undefined> => {
        try {
          shared.throwIfAborted()
          return await load(li, c, shared)
        } finally {
          release()
        }
      }
      // A free slot starts the read now; otherwise it waits for one.
      let started: Promise<Uint8Array | undefined>
      if (reading < MAX_CHUNK_READS) {
        reading++
        started = run()
      } else
        started = new Promise<void>((resolve) => queued.push(resolve)).then(run)
      const promise = started.then((data) => {
        // An abandoned read that finishes late must not replace a newer one.
        if (!shared.aborted) cache.set(key, data)
        return data
      })
      const made: InFlight = { promise, controller, waiters: 0 }
      entry = made
      inFlight.set(key, made)
      const settle = (): void => {
        if (inFlight.get(key) === made) inFlight.delete(key)
      }
      promise.then(settle, settle)
    }
    const shared = entry
    shared.waiters++
    return new Promise((resolve, reject) => {
      let done = false
      const leave = (): void => {
        if (done) return
        done = true
        shared.waiters--
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = (): void => {
        if (done || !signal) return
        leave()
        if (shared.waiters === 0) {
          // Nobody else wants it: stop the read, and let a later request start afresh.
          if (inFlight.get(key) === shared) inFlight.delete(key)
          shared.controller.abort(abortError(signal))
        }
        reject(abortError(signal))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      shared.promise.then(
        (data) => {
          leave()
          resolve(data)
        },
        (err) => {
          leave()
          reject(err)
        },
      )
    })
  }

  // `flip`: rows and slices land in reverse order (NiiVue's y and z up).
  const readRegion = async (
    req: ChunkedVolumeFetch,
    flip = false,
  ): Promise<Uint8Array> => {
    const li = req.levelIndex
    const scale = scales[li]
    if (!scale) throw new Error(`precomputed: no level ${li}`)
    if (req.bytesPerVoxel !== bpv)
      throw new Error(
        `precomputed: fetch asked for ${req.bytesPerVoxel} bytes/voxel, the volume holds ${bpv}`,
      )
    const o = req.texOrigin
    const d = req.texDims
    const out = new Uint8Array(d[0] * d[1] * d[2] * bpv)
    // The part of the region inside the level, and the chunks covering it.
    const lo = [0, 1, 2].map((a) => Math.max(0, o[a]))
    const hi = [0, 1, 2].map((a) => Math.min(scale.size[a], o[a] + d[a]))
    if (lo.some((v, a) => v >= hi[a])) return out
    const cs = scale.chunkSize
    const c0 = lo.map((v, a) => Math.floor(v / cs[a]))
    const c1 = hi.map((v, a) => Math.floor((v - 1) / cs[a]))
    const wanted: Vec3[] = []
    for (let z = c0[2]; z <= c1[2]; z++)
      for (let y = c0[1]; y <= c1[1]; y++)
        for (let x = c0[0]; x <= c1[0]; x++) wanted.push([x, y, z])
    const chunks = await Promise.all(
      wanted.map((c) => chunk(li, c, req.signal)),
    )
    wanted.forEach((c, i) => {
      const data = chunks[i]
      if (!data) return // absent chunk: zeros
      const cd = chunkDims(scale, c)
      const start = c.map((v, a) => v * cs[a])
      // Overlap of this chunk with the region, in level voxels.
      const x0 = Math.max(lo[0], start[0])
      const x1 = Math.min(hi[0], start[0] + cd[0])
      const y0 = Math.max(lo[1], start[1])
      const y1 = Math.min(hi[1], start[1] + cd[1])
      const z0 = Math.max(lo[2], start[2])
      const z1 = Math.min(hi[2], start[2] + cd[2])
      const run = (x1 - x0) * bpv
      for (let z = z0; z < z1; z++) {
        const rz = flip ? d[2] - 1 - (z - o[2]) : z - o[2]
        for (let y = y0; y < y1; y++) {
          const ry = flip ? d[1] - 1 - (y - o[1]) : y - o[1]
          const src =
            (((z - start[2]) * cd[1] + (y - start[1])) * cd[0] +
              (x0 - start[0])) *
            bpv
          const dst = ((rz * d[1] + ry) * d[0] + (x0 - o[0])) * bpv
          out.set(data.subarray(src, src + run), dst)
        }
      }
    })
    return out
  }

  // A synthetic level: the coarsest scale read in z slabs and mean-reduced,
  // so a whole-level floor read never holds more than one slab of source.
  const readSynthetic = async (
    req: ChunkedVolumeFetch,
    factor: number,
  ): Promise<Uint8Array> => {
    const o = req.texOrigin
    const d = req.texDims
    const out = new Uint8Array(d[0] * d[1] * d[2] * bpv)
    const coarsestIndex = scales.length - 1
    const srcX = o[0] * factor
    const srcY = o[1] * factor
    const srcDx = d[0] * factor
    const srcDy = d[1] * factor
    // Output slices per slab: at least one chunk deep in the source.
    const slab = Math.max(1, Math.ceil(coarsest.chunkSize[2] / factor))
    // Sums for one output slab at a time, not the whole region.
    const slabVoxels = d[0] * d[1] * Math.min(slab, d[2])
    const sums = new Float64Array(slabVoxels * components)
    const counts = new Uint32Array(slabVoxels)
    for (let oz = 0; oz < d[2]; oz += slab) {
      const n = Math.min(slab, d[2] - oz)
      sums.fill(0)
      counts.fill(0)
      const srcOrigin: Vec3 = [srcX, srcY, (o[2] + oz) * factor]
      const srcDims: Vec3 = [srcDx, srcDy, n * factor]
      const bytes = await readRegion({
        levelIndex: coarsestIndex,
        texOrigin: srcOrigin,
        texDims: srcDims,
        bytesPerVoxel: bpv,
        signal: req.signal,
      })
      accumulateMean(
        voxelView(bytes, info.dataType),
        srcOrigin,
        srcDims,
        coarsest.size,
        factor,
        [o[0], o[1], o[2] + oz],
        [d[0], d[1], n],
        sums,
        counts,
        components,
      )
      const at = d[0] * d[1] * oz * bpv
      writeMeans(
        sums,
        counts.subarray(0, d[0] * d[1] * n),
        voxelView(out.subarray(at, at + d[0] * d[1] * n * bpv), info.dataType),
        info.dataType,
        components,
      )
    }
    return out
  }

  const levels: ChunkedVolumeSource['levels'] = [
    ...scales.map((s) => ({
      level: info.scales.indexOf(s),
      shape: [...s.size] as Vec3,
      spacing: [
        s.resolution[0] / 1000,
        s.resolution[1] / 1000,
        s.resolution[2] / 1000,
      ] as Vec3,
    })),
    // Numbered past the stated scales (labels and telemetry only).
    ...synthetic.map((f, i) => ({
      level: info.scales.length + i,
      shape: downsampledShape(coarsest.size, f),
      spacing: coarsest.resolution.map((r) => (r * f) / 1000) as Vec3,
    })),
  ]

  return {
    precomputed: volume,
    scales,
    floorFactors: synthetic,
    voxelOffset: [...scales[0].voxelOffset],
    chunkCache: cache,
    readRegion(req: ChunkedVolumeFetch): Promise<Uint8Array> {
      if (disposed)
        return Promise.reject(new Error('precomputed: source disposed'))
      return readRegion(req)
    },
    datatypeCode,
    xyztUnits: withSpatialUnits(10, NIFTI_UNITS_MICRON), // um + sec
    revision: revisionOf(volume.url, info, scales, rgb ? 'rgb' : channel),
    levels,
    fetchChunk(req: ChunkedVolumeFetch): Promise<Uint8Array> {
      if (disposed)
        return Promise.reject(new Error('precomputed: source disposed'))
      const bytes =
        req.texDims[0] * req.texDims[1] * req.texDims[2] * req.bytesPerVoxel
      const factor = synthetic[req.levelIndex - scales.length]
      const shape = levels[req.levelIndex]?.shape
      if (!shape)
        return Promise.reject(
          new Error(`precomputed: no level ${req.levelIndex}`),
        )
      // Precomputed y runs down the image and NiiVue's up: read y and z
      // reversed (a turn about x, so 3D data keeps its handedness).
      const o = req.texOrigin
      const d = req.texDims
      const flipped: ChunkedVolumeFetch = {
        ...req,
        texOrigin: [o[0], shape[1] - o[1] - d[1], shape[2] - o[2] - d[2]],
      }
      return timeChunkPhaseAsync(
        'read',
        async () =>
          factor === undefined
            ? readRegion(flipped, true)
            : reverseRowsAndSlices(
                await readSynthetic(flipped, factor),
                d,
                req.bytesPerVoxel,
              ),
        bytes,
      )
    },
    dispose() {
      disposed = true
      lifetime.abort(
        new DOMException('precomputed source disposed', 'AbortError'),
      )
      inFlight.clear()
      cache.clear()
    },
  }
}

/** {@link openPrecomputed} then {@link precomputedChunkedSource}. */
export async function fetchPrecomputedChunkedSource(
  url: string,
  options: PrecomputedChunkedSourceOptions & OpenPrecomputedOptions = {},
): Promise<PrecomputedChunkedSource> {
  return precomputedChunkedSource(await openPrecomputed(url, options), options)
}

// Byte reads timed into the core's `net` phase, as the Zarr store reads are.
function timedIo(io: PrecomputedIo): PrecomputedIo {
  return {
    get: (path, signal) => timeChunkNetAsync(() => io.get(path, signal)),
    getRange: (path, start, end, signal) =>
      timeChunkNetAsync(() => io.getRange(path, start, end, signal)),
  }
}

/** `src` (a `d` brick) with its rows and slices in reverse order. */
function reverseRowsAndSlices(
  src: Uint8Array,
  d: readonly number[],
  bytesPerVoxel: number,
): Uint8Array {
  const row = d[0] * bytesPerVoxel
  const out = new Uint8Array(src.length)
  for (let z = 0; z < d[2]; z++)
    for (let y = 0; y < d[1]; y++) {
      const from = (z * d[1] + y) * row
      out.set(
        src.subarray(from, from + row),
        ((d[2] - 1 - z) * d[1] + d[1] - 1 - y) * row,
      )
    }
  return out
}

// FNV-1a over what decides the bricks: root, dtype, channel and each scale.
function revisionOf(
  url: string,
  info: PrecomputedInfo,
  scales: PrecomputedScale[],
  channel: number | 'rgb',
): string {
  const text = JSON.stringify([
    url,
    info.dataType,
    info.numChannels,
    channel,
    scales,
    'y-up',
  ])
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `precomputed-${(h >>> 0).toString(16)}`
}
