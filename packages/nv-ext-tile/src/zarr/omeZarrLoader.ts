/**
 * Load an OME-Zarr image as one NiiVue volume PER CHANNEL.
 *
 * An OME-Zarr store is a resolution pyramid over up to five dimensions; this
 * loader picks one level, pins the time and channel axes, and assembles each
 * requested channel's spatial block into a NIfTI `File`, so callers hand the
 * whole list to `loadVolumes`:
 *
 * ```ts
 * const channels = await loadOmeZarrVolumes(url, { channels: [0, 2] })
 * await nv.loadVolumes(channels)
 * ```
 *
 * Channel display comes from the store's own `omero` block: each volume is
 * named by its channel label, coloured by the closest palette match to its
 * stated colour, and windowed to its stated intensity range. By default only
 * the channels omero marks active load.
 *
 * The metadata parse lives in `omeZarr.ts`; store access and chunk decoding
 * are zarrita's. See `notes/ome-zarr-format.md`.
 */

import type {
  ColorMap,
  ImageFromUrlOptions,
  TypedVoxelArray,
  VolumeFrameSource,
} from '@niivue/niivue'
import {
  channelColormapsFor,
  channelVolumeFile,
  NIFTI_UNITS_MICRON,
  NiiDataType,
  withSpatialUnits,
} from '@niivue/niivue'
import * as zarr from '@niivue/zarrita-rs/inline'
import { rangeReplyError, refuseReply, slideFetch } from '../rangeFetch'
import { copyStrided } from './copyStrided'
import { registerJpegxl } from './jpegxlCodec'
import {
  allocTypedArrayLike,
  checkOmeZarrIndex,
  hasLengthUnit,
  type OmeZarrAxis,
  type OmeZarrAxisIndices,
  type OmeZarrInfo,
  type OmeZarrSpatialOrder,
  omeAxisMicrons,
  omeroActiveChannels,
  omeroWindowUsable,
  omeZarrAxisIndices,
  omeZarrResolveAxes,
  omeZarrSpatialOrder,
  omeZarrSpatialScaleUm,
  parseOmeZarrAttrs,
  RAS_TERMS,
} from './omeZarr'
import { ZIP_URL, zipStore } from './zipStore'

/** Zarr dtypes this loader can hand to the NIfTI assembler. */
const ZARR_TO_NIFTI: Record<string, number> = {
  uint8: NiiDataType.DT_UINT8,
  int8: NiiDataType.DT_INT8,
  uint16: NiiDataType.DT_UINT16,
  int16: NiiDataType.DT_INT16,
  uint32: NiiDataType.DT_UINT32,
  int32: NiiDataType.DT_INT32,
  float32: NiiDataType.DT_FLOAT32,
  float64: NiiDataType.DT_FLOAT64,
}

/**
 * The NIfTI datatype code for a zarr dtype, throwing on the ones NIfTI has no
 * lossless home for (int64, bool, strings).
 */
export function omeZarrNiftiDatatype(dtype: string): number {
  const code = ZARR_TO_NIFTI[dtype]
  if (code === undefined) {
    throw new Error(`OME-Zarr: dtype '${dtype}' is not supported`)
  }
  return code
}

const BYTES_PER_ELEMENT: Record<string, number> = {
  uint8: 1,
  int8: 1,
  uint16: 2,
  int16: 2,
  uint32: 4,
  int32: 4,
  float32: 4,
  float64: 8,
}

/**
 * The default per-channel decoded-size budget for the automatic level pick.
 * Generous enough for a full fluorescence stack, small enough that pointing
 * the loader at a slide-sized pyramid cannot flood the network or the GPU,
 * the lesson of the streaming demo's L0 incident.
 */
const OME_ZARR_LEVEL_BUDGET_BYTES = 256 * 2 ** 20
// Channel bytes omeZarrVolumesFrom may read at once (it reads up to 4).
const OME_ZARR_IN_FLIGHT_BYTES = 32 * 2 ** 20

/** How many of `count` channels of `channelBytes` each to read at once. */
export const omeZarrParallelChannels = (count: number, channelBytes: number) =>
  Math.max(
    1,
    Math.min(4, count, Math.floor(OME_ZARR_IN_FLIGHT_BYTES / channelBytes)),
  )

/** One resolution level, described in display terms. */
export interface OmeZarrLevel {
  /** Store-relative path of the level's array. */
  path: string
  /**
   * Index into the multiscale's `datasets` list (0 = finest). Differs from
   * the level's position in {@link OmeZarrSource.levels} when only a subset
   * was opened (see {@link OpenOmeZarrOptions.levels}).
   */
  datasetIndex: number
  /** The array's full shape in declared axis order. */
  shape: number[]
  /** Normalized zarr dtype (`uint16`, `float32`, ...). */
  dtype: string
  /** Spatial extent in display order [x, y, z]. */
  dims: [number, number, number]
  /** Voxel spacing in display order, micrometres. */
  spacingUm: [number, number, number]
  /** Decoded bytes for ONE channel at ONE timepoint. */
  channelBytes: number
}

/** An opened store: parsed metadata plus one zarrita array per level. */
export interface OmeZarrSource {
  info: OmeZarrInfo
  /** Resolution levels, finest first. */
  levels: OmeZarrLevel[]
  /** The `@niivue/zarrita-rs/inline` arrays backing `levels`, index for index. Read them with that entry's `get`: the default `@niivue/zarrita-rs` entry and zarrita.js throw on them. */
  arrays: zarr.Array<zarr.DataType, zarr.Readable>[]
  /** Concrete axes shared by every level. */
  axes: OmeZarrAxis[]
  indices: OmeZarrAxisIndices
  order: OmeZarrSpatialOrder
  channelCount: number
  timepointCount: number
}

/** Options for {@link loadOmeZarrVolumes}. */
export interface OmeZarrLoadOptions {
  /**
   * Channel indices to load, all visible, in the order the volumes should be
   * returned. `'all'` loads every channel, hiding those omero marks inactive.
   * Defaults to the active channels (see {@link omeZarrChannelOptions}).
   */
  channels?: number[] | 'all'
  /** Timepoint to load (with `lazyTime`, the first shown). Defaults to the first. */
  timepoint?: number
  /**
   * Fetch other timepoints on demand: each volume gets a `frameSource`, so
   * `nv.setFrame4D(volume.id, t)` reads frame `t` (every channel of the store
   * switches together) and resolves once it is shown. An object is a shared
   * group key: stores loaded with the same object (raw + segmentation) switch
   * together too.
   */
  lazyTime?: boolean | object
  /** Decoded-frame cache budget for `lazyTime`, per store. Default 256 MiB. */
  frameCacheBytes?: number
  /**
   * Show the store as a segmentation: a generated label colormap (`Random`,
   * ID 0 clear) instead of the omero ramp and window. Defaults to whether the
   * store declares `image-label` metadata.
   */
  labels?: boolean
  /**
   * Pyramid level to read (0 = finest). Defaults to the finest level whose
   * per-channel decoded size fits {@link OmeZarrLoadOptions.levelBudgetBytes}.
   */
  level?: number
  /** Budget for the automatic level pick. Default 256 MiB per channel. */
  levelBudgetBytes?: number
  /** Custom fetch, e.g. one that adds credentials ({@link ZarrFetch}). */
  fetch?: ZarrFetch
}

function displayDims(
  shape: number[],
  spatial: number[],
  order: OmeZarrSpatialOrder,
): [number, number, number] {
  return [
    shape[spatial[order.x]],
    shape[spatial[order.y]],
    order.z < 0 ? 1 : shape[spatial[order.z]],
  ]
}

/** Options for {@link openOmeZarr} / {@link fetchOmeZarr}. */
export interface OpenOmeZarrOptions {
  /**
   * Dataset indices (into the multiscale's `datasets` list) to open, finest
   * first. Defaults to every dataset. Use with a store that mirrors only some
   * levels, or to skip levels a consumer will never read.
   */
  levels?: number[]
  /**
   * Skip a requested level whose array is missing from the store (a partial
   * mirror) instead of throwing. At least one level must open.
   */
  ignoreMissingLevels?: boolean
  /**
   * The store's Zarr format, when the caller knows it. Unset, the root is
   * probed as v3 then v2, which logs a 404 for `zarr.json` on every v2 store.
   */
  zarrVersion?: 2 | 3
}

/**
 * Open the store root once, learning the Zarr format version so every level
 * array can be opened version-pinned. The version-agnostic `zarr.open` probes
 * v3 then v2 PER NODE, which costs a 404 per level on every v2 store.
 */
async function openStoreRoot(
  store: zarr.Readable,
  known?: 2 | 3,
): Promise<{
  group: zarr.Group<zarr.Readable>
  openArray: (path: string) => Promise<zarr.Array<zarr.DataType, zarr.Readable>>
}> {
  registerJpegxl()
  const root = zarr.root(store)
  let node: zarr.Group<zarr.Readable> | zarr.Array<zarr.DataType, zarr.Readable>
  let version: 2 | 3 = known ?? 3
  // A known version also skips the array probe: an OME-Zarr root is a group.
  if (known) {
    node = await (known === 2 ? zarr.open.v2 : zarr.open.v3)(root, {
      kind: 'group',
    })
  } else {
    try {
      node = await zarr.open.v3(root)
    } catch (err) {
      if (!zarr.isZarritaError(err, 'NotFoundError')) {
        throw err
      }
      node = await zarr.open.v2(root)
      version = 2
    }
  }
  if (node.kind !== 'group') {
    throw new Error('OME-Zarr: the store root is a Zarr array, not a group')
  }
  const group = node
  const openArray = (path: string) =>
    version === 3
      ? zarr.open.v3(group.resolve(path), { kind: 'array' })
      : zarr.open.v2(group.resolve(path), { kind: 'array' })
  return { group, openArray }
}

/**
 * Open an already-constructed store (any zarrita `Readable`, e.g. a `Map` in
 * tests) and describe its pyramid. Split out from {@link fetchOmeZarr} so
 * callers with a custom store do not need a URL.
 */
export async function openOmeZarr(
  store: zarr.Readable,
  options: OpenOmeZarrOptions = {},
): Promise<OmeZarrSource> {
  const { group, openArray } = await openStoreRoot(store, options.zarrVersion)
  const info = parseOmeZarrAttrs(group.attrs)

  const wanted = options.levels ?? info.datasets.map((_dataset, index) => index)
  for (const datasetIndex of wanted) {
    if (
      !Number.isInteger(datasetIndex) ||
      datasetIndex < 0 ||
      datasetIndex >= info.datasets.length
    ) {
      throw new Error(
        `OME-Zarr: level ${datasetIndex} is out of range ` +
          `(the multiscale lists ${info.datasets.length} datasets)`,
      )
    }
  }
  const opened = (
    await Promise.all(
      [...wanted]
        .sort((a, b) => a - b)
        .map(async (datasetIndex) => {
          try {
            return {
              datasetIndex,
              array: await openArray(info.datasets[datasetIndex].path),
            }
          } catch (err) {
            if (
              options.ignoreMissingLevels &&
              zarr.isZarritaError(err, 'NotFoundError')
            ) {
              return null
            }
            throw err
          }
        }),
    )
  ).filter((entry) => entry !== null)
  if (opened.length === 0) {
    throw new Error('OME-Zarr: none of the requested levels are present')
  }

  const axes = omeZarrResolveAxes(info, opened[0].array.shape.length)
  const indices = omeZarrAxisIndices(axes)
  const order = omeZarrSpatialOrder(axes, indices.spatial)

  const levels: OmeZarrLevel[] = opened.map(({ array, datasetIndex }) => {
    if (array.shape.length !== axes.length) {
      throw new Error(
        `OME-Zarr: level ${datasetIndex} has ${array.shape.length} ` +
          `dimensions, expected ${axes.length}`,
      )
    }
    const dims = displayDims(array.shape, indices.spatial, order)
    return {
      path: info.datasets[datasetIndex].path,
      datasetIndex,
      shape: array.shape,
      dtype: array.dtype,
      dims,
      spacingUm: omeZarrSpatialScaleUm(info.datasets[datasetIndex], axes),
      channelBytes:
        dims[0] * dims[1] * dims[2] * (BYTES_PER_ELEMENT[array.dtype] ?? 0),
    }
  })

  const finest = opened[0].array
  return {
    info,
    levels,
    arrays: opened.map((entry) => entry.array),
    axes,
    indices,
    order,
    channelCount: indices.channel < 0 ? 1 : finest.shape[indices.channel],
    timepointCount: indices.time < 0 ? 1 : finest.shape[indices.time],
  }
}

/**
 * Fetch an OME-Zarr store's metadata and open every pyramid level, without
 * reading any chunks.
 *
 * Useful on its own for building a channel or level picker before committing
 * to the (much larger) chunk reads.
 */
export async function fetchOmeZarr(
  url: string,
  options: OpenOmeZarrOptions & Pick<OmeZarrLoadOptions, 'fetch'> = {},
): Promise<OmeZarrSource> {
  return openOmeZarr(
    omeZarrFetchStore(url, options.fetch && slideFetch(options.fetch)),
    options,
  )
}

/**
 * A custom fetch for a Zarr store, called as `globalThis.fetch` is: `(url,
 * init)`. `init` carries the method, the Range header, the abort signal and,
 * on chunk reads, `cache: 'no-store'`; pass it on.
 */
export type ZarrFetch = (url: string, init?: RequestInit) => Promise<Response>

/** Keys zarrita reads to open a store (v3 and v2): cacheable, recordable. */
export const METADATA_KEY = /(zarr\.json|\.zarray|\.zattrs|\.zgroup)$/

/**
 * `inner` (the global fetch when unset), telling `count` each response's byte
 * count (its Content-Length, else the body read). A HEAD (a shard-index probe)
 * states the whole file's, and a ranged 200 is the whole file, which
 * omeZarrFetchStore cancels unread: neither is counted.
 */
export function countingFetch(
  inner: ZarrFetch | undefined,
  count: (bytes: number) => void,
): ZarrFetch {
  return async (url, init) => {
    const response = await slideFetch(inner)(url, init)
    if (
      init?.method === 'HEAD' ||
      (response.status === 200 && new Headers(init?.headers).has('range'))
    )
      return response
    const length = response.headers.get('content-length')
    if (length !== null || !response.body) {
      count(Number(length) || 0)
      return response
    }
    // A suffix read is left unread: omeZarrFetchStore cancels one that is not the
    // file's tail, so buffering it would download a whole shard to refuse it.
    const suffix = /^bytes=-(\d+)$/.exec(
      new Headers(init?.headers).get('range') ?? '',
    )
    if (suffix && response.status === 206) {
      count(Number(suffix[1]))
      return response
    }
    // No Content-Length (chunked transfer): count the body itself.
    const body = await response.arrayBuffer()
    count(body.byteLength)
    const { status, statusText, headers } = response
    return new Response(body, { status, statusText, headers })
  }
}

const S3_HOST = /^https?:\/\/([^/]+\.)?s3[.-]([^/]*\.)?amazonaws\.com(\/|$)/

/**
 * A FetchStore that reads a successful HTML answer as a missing key: a dev server's or
 * SPA host's fallback page (200, for any path) is never store data, and zarrita
 * only falls back from v3 to v2 metadata on a missing key. A ranged read answered
 * 200 (the whole file), from the wrong offset or short is rejected. Ranged
 * chunk reads are sent `cache: 'no-store'`: Chromium's HTTP cache served
 * truncated 206 bodies to concurrent identical Range reads of a v3 shard;
 * whole-chunk reads (an unsharded store) and metadata keep the HTTP cache.
 * `anonymous` (no caller credentials) reads an S3 403 as a missing key.
 * A `.ozx` or `.zip` URL is one archive holding the store ({@link zipStore}).
 */
export function omeZarrFetchStore(
  url: string,
  fetchImpl?: ZarrFetch,
  anonymous = !fetchImpl,
): zarr.AsyncReadable & {
  getRange: NonNullable<zarr.AsyncReadable['getRange']>
} {
  if (ZIP_URL.test(url)) return zipStore(url, fetchImpl)
  // zarrita needs an absolute URL; a page-relative one resolves against the page.
  const store = new zarr.FetchStore(
    new URL(url, globalThis.location?.href).href,
    {
      async fetch(request) {
        const range = request.headers.get('range')
        const chunk = !METADATA_KEY.test(new URL(request.url).pathname)
        const response = await (fetchImpl ?? fetch)(request.url, {
          method: request.method,
          // A plain object, so a custom fetch can spread it.
          headers: Object.fromEntries(request.headers),
          signal: request.signal,
          ...(chunk && range ? { cache: 'no-store' } : {}),
        })
        // S3 answers a missing key 403 AccessDenied to anonymous readers when
        // listing is off (a HEAD, sent when a suffix read falls back, has no body). Other
        // codes (an archived object's InvalidObjectState), credentialed 403s and
        // other hosts' (GCS included) throw, so they are not cached as absent.
        // Metadata too: an unknown version probes zarr.json.
        if (anonymous && response.status === 403 && S3_HOST.test(request.url)) {
          const body = request.method === 'HEAD' ? null : await response.text()
          if (body === null || body.includes('<Code>AccessDenied</Code>'))
            return new Response(null, { status: 404 })
          return new Response(body, response)
        }
        // Only a success: an HTML error page (502, 429, 403) must still throw.
        const type = response.headers.get('content-type')?.toLowerCase()
        if (response.ok && type?.startsWith('text/html')) {
          await response.body?.cancel()
          return new Response(null, { status: 404 })
        }
        // A server that ignores Range would send the whole file (a shard) per read.
        const refused = rangeReplyError(response, range)
        // Some hosts answer `bytes=-N` whole or from the head, and a head can pass
        // as a shard index. Accept only a 206 whose Content-Range ends the file
        // (hidden cross-origin unless exposed); a 416 makes zarrita fall back to
        // HEAD + range for this url.
        const end = /^bytes \d+-(\d+)\/(\d+)$/i.exec(
          response.headers.get('Content-Range') ?? '',
        )
        const isTail =
          response.status === 206 &&
          !!end &&
          Number(end[1]) + 1 === Number(end[2])
        if (range?.startsWith('bytes=-') && response.ok && !isTail) {
          await response.body?.cancel()
          return new Response(null, { status: 416 })
        }
        if (refused)
          await refuseReply(
            response,
            refused.kind === 'whole-file'
              ? `OME-Zarr: ${request.url} ignored the Range request (200, not 206)`
              : `OME-Zarr: ${request.url} answered bytes ${refused.got}- to ${range}`,
          )
        return response
      },
    },
  )
  return {
    get: (key, opts) => store.get(key, opts),
    // zarrita's ranges lie inside the file (a shard index or a HEAD gave
    // them), so a reply must hold exactly the bytes asked for. Checked on the
    // bytes zarrita reads, so no copy.
    async getRange(key, range, opts) {
      const bytes = await store.getRange(key, range, opts)
      const want = 'suffixLength' in range ? range.suffixLength : range.length
      if (bytes && bytes.byteLength !== want)
        throw new Error(
          `OME-Zarr: ${url}${key} returned ${bytes.byteLength} of ${want} bytes`,
        )
      return bytes
    },
  }
}

/** A channel's display name: its omero label, else a positional fallback. */
export function omeZarrChannelName(
  source: OmeZarrSource,
  channel: number,
): string {
  return source.info.channels[channel]?.label ?? `Channel ${channel + 1}`
}

/**
 * Display options for channel `c` as {@link omeZarrVolumesFrom} sets them: omero
 * label, colour and usable window, and `visible` when omero marks it active (a
 * missing flag counts as active; when every channel is marked inactive, channel 0
 * stays visible). Use it to style channels streamed through `omeZarrChunkedSource`.
 * `together` lists the channels shown with `c`, so two stating the same colour
 * get distinct ramps; it defaults to the active channels.
 */
export function omeZarrChannelOptions(
  source: OmeZarrSource,
  c: number,
  together: readonly number[] = omeroActiveChannels(
    source.info.channels,
    source.channelCount,
  ),
): OmeZarrChannelDisplay {
  const list = together.includes(c) ? together : [...together, c]
  const colormaps = channelColormapsFor(
    list.map((i) => source.info.channels[i]?.color),
  )
  // The chunked source requires levels to share a dtype.
  return channelDisplay(
    source,
    c,
    colormaps[list.indexOf(c)],
    source.levels[0].dtype,
  )
}

/** What {@link omeZarrChannelOptions} returns. */
export interface OmeZarrChannelDisplay {
  name: string
  colormap: string
  calMin?: number
  calMax?: number
  visible: boolean
}

function channelDisplay(
  source: OmeZarrSource,
  c: number,
  colormap: string,
  dtype: string,
): OmeZarrChannelDisplay {
  // A placeholder window is dropped, so the caller falls back to the data's
  // own range as it does for a channel with no window.
  const stated = source.info.channels[c]?.window
  const window = stated && omeroWindowUsable(stated, dtype) ? stated : null
  return {
    name: omeZarrChannelName(source, c),
    colormap,
    ...(window ? { calMin: window.start, calMax: window.end } : {}),
    visible: omeroActiveChannels(
      source.info.channels,
      source.channelCount,
    ).includes(c),
  }
}

/** addColormap's limit on a label table's ID span (a dense LUT). */
const MAX_LABEL_SPAN = 256 * 8192

/**
 * A label store's `image-label.colors` as a label colormap, for
 * `nv.addColormap(name, map)` and then a volume's `colormap: name`; null when
 * the store states no colours. IDs the table omits show transparent, as do
 * IDs below or above it: the shaders clamp those to the first or last entry,
 * so the table starts and ends on a clear one. Colours past addColormap's ID
 * span are dropped with a warning, so a sparse table still registers.
 */
export function omeZarrLabelColormap(info: OmeZarrInfo): ColorMap | null {
  if (info.labelColors.length === 0) return null
  const clear = (id: number): OmeZarrInfo['labelColors'][number] => ({
    id,
    rgba: [0, 0, 0, 0],
  })
  let sorted = [...info.labelColors].sort((a, b) => a.id - b.id)
  if (sorted[0].rgba[3] !== 0) sorted.unshift(clear(sorted[0].id - 1))
  // Below top, so a clear last entry always fits in the span.
  const top = sorted[0].id + MAX_LABEL_SPAN - 1
  const kept = sorted.filter((c) => c.id < top)
  if (kept.length < sorted.length)
    console.warn(
      `OME-Zarr labels: ${sorted.length - kept.length} colour(s) for IDs ${top} and up dropped (a label colormap spans at most ${MAX_LABEL_SPAN} IDs); those labels show clear`,
    )
  const last = kept[kept.length - 1]
  sorted = last.rgba[3] === 0 ? kept : [...kept, clear(last.id + 1)]
  const channel = (i: number) => sorted.map((c) => c.rgba[i])
  return {
    R: channel(0),
    G: channel(1),
    B: channel(2),
    A: channel(3),
    I: sorted.map((c) => c.id),
    labels: sorted.map((c) => String(c.id)),
  }
}

/**
 * The finest level whose per-channel decoded size fits the budget, else the
 * coarsest level there is (levels are listed finest first).
 */
export function defaultOmeZarrLevel(
  source: OmeZarrSource,
  budgetBytes: number = OME_ZARR_LEVEL_BUDGET_BYTES,
): number {
  for (const [index, level] of source.levels.entries()) {
    if (level.channelBytes > 0 && level.channelBytes <= budgetBytes) {
      return index
    }
  }
  return source.levels.length - 1
}

// Image axes (row 0 at the top, z into the screen) turned 180 degrees about x,
// diag(1, -1, -1), so row 0 is at the top of an axial view. A turn, not a y
// mirror: handedness is kept.
const DEFAULT_AXES = [
  [0, 1],
  [1, -1],
  [2, -1],
] as const

/**
 * Display axes x, y, z as [RAS world axis, sign]. An axis whose RFC-4
 * orientation names a RAS direction keeps it; the rest take their default
 * (see DEFAULT_AXES), or a free world axis, with the last of them signed so
 * the stored axes keep their handedness. Two axes naming one RAS axis void
 * the orientations.
 */
function anatomicalAxes(
  orientations: (string | undefined)[],
): (readonly [number, number])[] {
  const stated = orientations.map((o) => (o ? RAS_TERMS[o] : undefined))
  const taken = stated.flatMap((t) => (t ? [t[0]] : []))
  if (new Set(taken).size < taken.length) return [...DEFAULT_AXES]
  const free = [0, 1, 2].filter((w) => !taken.includes(w))
  const axes = stated.map((t, c) => {
    if (t) return t
    const [world, sign] = DEFAULT_AXES[c]
    const w = free.includes(world) ? world : free[0]
    free.splice(free.indexOf(w), 1)
    return [w, sign] as const
  })
  const last = stated.lastIndexOf(undefined)
  if (last < 0) return axes
  // Determinant of a signed permutation: the signs times the permutation's parity.
  const [a, b, c] = axes.map(([w]) => w)
  const parity = (b - a) * (c - a) * (c - b) > 0 ? 1 : -1
  const det = parity * axes.reduce((p, [, s]) => p * s, 1)
  if (det < 0) axes[last] = [axes[last][0], -axes[last][1]]
  return axes
}

/**
 * Whether the store places every spatial axis anatomically: by a 0.6 affine, or
 * by an RFC-4 direction with a RAS reading on each axis, no two on one RAS axis.
 */
export function isOmeZarrOriented({
  info,
  axes,
  indices,
}: Pick<OmeZarrSource, 'info' | 'axes' | 'indices'>): boolean {
  if (info.affine) return true
  const worlds = indices.spatial.map(
    (a): number | undefined => RAS_TERMS[axes[a].orientation ?? '']?.[0],
  )
  return !worlds.includes(undefined) && new Set(worlds).size === worlds.length
}

/**
 * `levels[levelIndex]` voxel [x, y, z] (display order) -> world micrometres, as 3 rows
 * of 4, from the store's 0.6 affine ({@link OmeZarrInfo.affine}), with the
 * level's scale and translation folded in. Without an affine, intrinsic axes
 * follow their RFC-4 orientations, else are turned diag(1, -1, -1) (see
 * anatomicalAxes): level 0's box moved by level 0's translation (a 2D
 * image's one slice at z 0).
 */
export function omeZarrVoxelToWorld(
  source: OmeZarrSource,
  levelIndex = 0,
): number[][] {
  const { info, order, levels } = source
  const axisIndex = [order.x, order.y, order.z].map(
    (position) => source.indices.spatial[position],
  )
  // Intrinsic position (um) = index * spacing + the dataset's translation.
  // Signed: the length helper rejects negatives, so convert the unit alone.
  const shiftOf = (level: OmeZarrLevel) =>
    axisIndex.map((a) =>
      // A 2D store has no z axis (index undefined): its one slice sits at 0.
      a === undefined
        ? 0
        : (info.datasets[level.datasetIndex].translation?.[a] ?? 0) *
          omeAxisMicrons(source.axes[a]),
    )
  const level = levels[levelIndex]
  if (!info.affine) {
    const level0 = levels[0]
    const shift = shiftOf(level0)
    const rows = [0, 1, 2].map(() => [0, 0, 0, 0])
    anatomicalAxes(axisIndex.map((a) => source.axes[a]?.orientation)).forEach(
      ([world, sign], c) => {
        const s0 = level0.spacingUm[c]
        const s = (s0 * level0.dims[c]) / level.dims[c]
        rows[world][c] = sign * s
        rows[world][3] = sign * (0.5 * (s - s0) + shift[c]) + 0 // + 0: no -0
      },
    )
    return rows
  }
  const shift = shiftOf(level)
  const s = level.spacingUm
  return info.affine.map((row) => [
    row[0] * s[0],
    row[1] * s[1],
    row[2] * s[2],
    row[3] + row[0] * shift[0] + row[1] * shift[1] + row[2] * shift[2],
  ])
}

/**
 * Scene units handed to core for a store: millimetres when every spatial axis
 * is in millimetres or larger (CT specimens), else micrometres (microscopy),
 * left unstated when no spatial axis, or none an affine maps to, has a known
 * length unit. `perUm` converts this module's micrometres to them. A
 * `storedOrder` load ignores the affine.
 */
export function omeZarrSceneUnits(
  source: OmeZarrSource,
  storedOrder = false,
): {
  xyztUnits: number
  perUm: number
} {
  const axes = source.indices.spatial.map((a) => source.axes[a])
  const { affine, isAffineCalibrated } = source.info
  const isStated =
    affine && !storedOrder ? isAffineCalibrated : axes.some(hasLengthUnit)
  if (isStated && axes.every((axis) => omeAxisMicrons(axis) >= 1000))
    return { xyztUnits: 10, perUm: 1e-3 } // mm + sec
  return {
    xyztUnits: withSpatialUnits(10, isStated ? NIFTI_UNITS_MICRON : 0),
    perUm: 1,
  }
}

/**
 * Wrap an assembled channel as a NIfTI `File` ready for `loadVolumes`, placed
 * as `createStreamingNVImage` places a source without an affine: level 0 voxel
 * i centred at i * spacing (affine diag(spacing)), in the block's own axis
 * order, unturned and untranslated (unlike `omeZarrVolumesFrom`). A coarser
 * level covers the same box, [-0.5, n0 - 0.5] * s0 per axis, so its voxel size
 * is the level-0 extent over its shape. Pass `level0` for a coarser level;
 * without it the level is its own level 0 and `spacingUm` is its spacing
 * (otherwise unused). The header is in micrometres unless `xyztUnits` is given:
 * the spacing is converted to its length unit. Pass 8 (seconds, no length) for
 * a store that states no length unit; its numbers are kept.
 */
export function omeZarrChannelFile(
  dims: readonly [number, number, number],
  spacingUm: readonly [number, number, number],
  datatypeCode: number,
  img: TypedVoxelArray,
  name: string,
  level0: {
    dims: readonly [number, number, number]
    spacingUm: readonly [number, number, number]
  } = { dims, spacingUm },
  xyztUnits?: number,
): File {
  const perUm = { 1: 1e-6, 2: 1e-3 }[(xyztUnits ?? 0) & 7] ?? 1 // to m, mm
  const s0 = level0.spacingUm.map((s) => s * perUm)
  const spacing = dims.map((n, a) => (s0[a] * level0.dims[a]) / n) as [
    number,
    number,
    number,
  ]
  const [ox, oy, oz] = spacing.map((s, a) => 0.5 * (s - s0[a]))
  // biome-ignore format: 4x4 matrix
  const affine = [
    spacing[0], 0, 0, ox,
    0, spacing[1], 0, oy,
    0, 0, spacing[2], oz,
    0, 0, 0, 1,
  ]
  return channelVolumeFile(
    dims,
    spacing,
    datatypeCode,
    img,
    name,
    affine,
    xyztUnits,
  )
}

/**
 * A channel placed by its voxel -> world rows (micrometres, see
 * {@link omeZarrVoxelToWorld}), handed to core in `units`.
 */
function placedChannelFile(
  dims: readonly [number, number, number],
  datatypeCode: number,
  img: TypedVoxelArray,
  name: string,
  voxelToWorld: number[][],
  units: { xyztUnits: number; perUm: number },
): File {
  const rows = voxelToWorld.map((row) => row.map((v) => v * units.perUm))
  // Spacing = the affine's column lengths, so a scanner scale reaches pixDims.
  const spacing = [0, 1, 2].map((c) =>
    Math.hypot(rows[0][c], rows[1][c], rows[2][c]),
  ) as [number, number, number]
  return channelVolumeFile(
    dims,
    spacing,
    datatypeCode,
    img,
    name,
    [...rows.flat(), 0, 0, 0, 1],
    units.xyztUnits,
  )
}

/**
 * Reorder a read spatial block to NIfTI's x-fastest layout.
 *
 * zarrita returns the block C-ordered over the axes as DECLARED, so a
 * conventional `z y x` file is already x-fastest and passes through untouched;
 * an `x y z` file (e.g. the Human Organ Atlas) is transposed here, honouring
 * its declared order instead of presenting the anatomy rotated.
 */
export function omeZarrBlockToDisplay(
  data: TypedVoxelArray,
  shape: number[],
  stride: number[],
  order: OmeZarrSpatialOrder,
): { img: TypedVoxelArray; dims: [number, number, number] } {
  const nx = shape[order.x]
  const ny = shape[order.y]
  const nz = order.z < 0 ? 1 : shape[order.z]
  const strideX = stride[order.x]
  const strideY = stride[order.y]
  const strideZ = order.z < 0 ? 0 : stride[order.z]
  if (strideX === 1 && strideY === nx && (nz === 1 || strideZ === nx * ny)) {
    return { img: data, dims: [nx, ny, nz] }
  }
  const img = allocTypedArrayLike(data, nx * ny * nz)
  copyStrided(img, data, [nx, ny, nz], [strideX, strideY, strideZ], nx, nx * ny)
  return { img, dims: [nx, ny, nz] }
}

/** One channel of `levels[level]` at timepoint `t`, x fastest. */
export async function readOmeZarrFrame(
  { arrays, indices, order }: OmeZarrSource,
  level: number,
  channel: number,
  t: number,
  signal?: AbortSignal,
): Promise<TypedVoxelArray> {
  const array = arrays[level]
  // Spatial axes stay whole (null); time and channel pin to one index; any
  // other axis the file declares is pinned to its first entry.
  const selection = array.shape.map((_extent, axis) => {
    if (axis === indices.channel) {
      return channel
    }
    if (axis === indices.time) {
      return t
    }
    return indices.spatial.includes(axis) ? null : 0
  })
  const block = await zarr.get(array, selection, { signal })
  if (typeof block !== 'object' || block === null || !('data' in block)) {
    throw new Error('OME-Zarr: reading a level returned no block')
  }
  return omeZarrBlockToDisplay(
    block.data as TypedVoxelArray,
    block.shape,
    block.stride,
    order,
  ).img
}

/**
 * Build the per-channel load options from an already-opened store.
 *
 * Split out from {@link loadOmeZarrVolumes} so a caller that opened the store
 * itself (to show a channel picker) does not re-fetch the metadata.
 */
export async function omeZarrVolumesFrom(
  source: OmeZarrSource,
  options: OmeZarrLoadOptions = {},
): Promise<ImageFromUrlOptions[]> {
  const level =
    options.level ?? defaultOmeZarrLevel(source, options.levelBudgetBytes)
  checkOmeZarrIndex('level', level, source.levels.length)
  const datatypeCode = omeZarrNiftiDatatype(source.levels[level].dtype)

  const timepoint = options.timepoint ?? 0
  checkOmeZarrIndex('timepoint', timepoint, source.timepointCount)

  const total = source.channelCount
  const wanted =
    options.channels === 'all'
      ? Array.from({ length: total }, (_unused, i) => i)
      : (options.channels ?? omeroActiveChannels(source.info.channels, total))
  // Validate up front so a bad index fails before any chunk is fetched.
  for (const channel of wanted) checkOmeZarrIndex('channel', channel, total)

  const dtype = source.levels[level].dtype
  const labels = options.labels ?? source.info.isLabel
  const colormaps = channelColormapsFor(
    wanted.map((channel) => source.info.channels[channel]?.color),
  )
  const readFrame = (channel: number, t: number, signal?: AbortSignal) =>
    readOmeZarrFrame(source, level, channel, t, signal)
  const frames = options.lazyTime
    ? omeZarrFrameCache(
        options.frameCacheBytes ?? OME_ZARR_FRAME_CACHE_BYTES,
        readFrame,
      )
    : null
  const prefetch = frames
    ? framePrefetch(
        frames,
        source.timepointCount,
        timepoint,
        options.frameCacheBytes ?? OME_ZARR_FRAME_CACHE_BYTES,
      )
    : null
  const group = typeof options.lazyTime === 'object' ? options.lazyTime : {}
  const units = omeZarrSceneUnits(source)
  const isOrientationUnknown = !isOmeZarrOriented(source)
  const volumes = new Array<ImageFromUrlOptions>(wanted.length)
  // zarr.get already fetches a channel's chunks at once, so parallel channels
  // only help small, latency-bound channels; cap the bytes held in flight.
  const concurrency = omeZarrParallelChannels(
    wanted.length,
    source.levels[level].channelBytes,
  )
  let nextIndex = 0
  let failed = false
  // One channel failing fails the load: stop the other channels' reads too.
  const abort = new AbortController()
  const worker = async (): Promise<void> => {
    while (!failed && nextIndex < wanted.length) {
      const orderIndex = nextIndex++
      const channel = wanted[orderIndex] as number
      const img = frames
        ? await frames.load(channel, timepoint, abort.signal)
        : await readFrame(channel, timepoint, abort.signal)
      const display = channelDisplay(
        source,
        channel,
        colormaps[orderIndex],
        dtype,
      )
      const frameSource: VolumeFrameSource | undefined = frames
        ? {
            count: source.timepointCount,
            frame: timepoint,
            group,
            load: async (t, signal) => {
              const img = await frames.load(channel, t, signal)
              if (!signal?.aborted) prefetch?.next(channel, t, img.byteLength)
              return img
            },
            cancel: () => prefetch?.cancel(channel),
          }
        : undefined
      volumes[orderIndex] = {
        ...(labels ? { name: display.name, colormap: 'Random' } : display),
        url: placedChannelFile(
          source.levels[level].dims,
          datatypeCode,
          img,
          display.name,
          omeZarrVoxelToWorld(source, level),
          units,
        ),
        // Only 'all' loads inactive channels; requested ones always show.
        visible: options.channels !== 'all' || display.visible,
        isOrientationUnknown,
        ...(frameSource ? { frameSource } : {}),
      }
    }
  }
  await Promise.all(
    Array.from({ length: concurrency }, () =>
      worker().catch((err) => {
        failed = true
        abort.abort(err)
        throw err
      }),
    ),
  )
  return volumes
}

/**
 * After channel `c` shows frame t, read the next frame in the direction of
 * travel (t+1, or t-1 while scrubbing back; playback wraps) into `frames`, so
 * playback and scrubbing find it cached. One frame ahead per channel, never
 * evicting (skipped when it would not fit the budget), and cancelled when the
 * next frame shown makes it stale or `cancel` drops the channel (its volume
 * was removed); a read another caller joined goes on.
 */
function framePrefetch(
  frames: ReturnType<typeof omeZarrFrameCache>,
  count: number,
  first: number,
  budgetBytes: number,
) {
  const last = new Map<number, number>()
  const step = new Map<number, number>()
  const running = new Map<number, { t: number; ctl: AbortController }>()
  const cancel = (c: number) => {
    running.get(c)?.ctl.abort()
    running.delete(c)
  }
  const next = (c: number, t: number, frameBytes: number) => {
    const prev = last.get(c) ?? first
    last.set(c, t)
    if (prev !== t) {
      const wrapped = prev === count - 1 && t === 0
      const back = prev === 0 && t === count - 1
      step.set(c, wrapped || (!back && t > prev) ? 1 : -1)
    }
    const ahead = (t + (step.get(c) ?? 1) + count) % count
    if (running.get(c)?.t === ahead) return
    cancel(c)
    // Frames already being prefetched count against the budget too.
    if (
      ahead === t ||
      frames.has(c, ahead) ||
      frames.bytes + (running.size + 1) * frameBytes > budgetBytes
    )
      return
    const ctl = new AbortController()
    running.set(c, { t: ahead, ctl })
    frames
      .load(c, ahead, ctl.signal)
      .catch(() => {})
      .finally(() => {
        if (running.get(c)?.ctl === ctl) running.delete(c)
      })
  }
  return { next, cancel }
}

/** Default {@link OmeZarrLoadOptions.frameCacheBytes}. */
const OME_ZARR_FRAME_CACHE_BYTES = 256 * 2 ** 20

/**
 * Decoded frames keyed by channel and timepoint, least recently used evicted
 * first once their bytes pass `budgetBytes`. A frame being read is shared by
 * every caller asking for it; once all of them abort, the read is aborted and
 * dropped, so a later request for that frame starts a fresh read instead of joining a cancelled one.
 */
export function omeZarrFrameCache(
  budgetBytes: number,
  read: (
    channel: number,
    t: number,
    signal?: AbortSignal,
  ) => Promise<TypedVoxelArray>,
): {
  load(
    channel: number,
    t: number,
    signal?: AbortSignal,
  ): Promise<TypedVoxelArray>
  /** Whether frame t of `channel` is held or being read. */
  has(channel: number, t: number): boolean
  /** Bytes of the frames held. */
  readonly bytes: number
} {
  const entries = new Map<string, Promise<TypedVoxelArray>>()
  const sizes = new Map<string, number>()
  // An unsettled read and the callers waiting on it: it is aborted only once
  // every caller that joined it has aborted (one caller's abort must not fail
  // another's load).
  const reads = new Map<string, { ctl: AbortController; waiting: number }>()
  let bytes = 0
  const drop = (key: string) => {
    entries.delete(key)
    reads.delete(key)
    bytes -= sizes.get(key) ?? 0
    sizes.delete(key)
  }
  return {
    get bytes() {
      return bytes
    },
    has: (channel, t) => entries.has(`${channel}:${t}`),
    load(channel, t, signal) {
      // An aborted caller would hold the shared read open: its abort already fired.
      if (signal?.aborted) return Promise.reject(signal.reason)
      const key = `${channel}:${t}`
      let pending = entries.get(key)
      if (pending) {
        // Re-insert: Map order is the recency order.
        entries.delete(key)
        entries.set(key, pending)
      } else {
        const run = { ctl: new AbortController(), waiting: 0 }
        const own: Promise<TypedVoxelArray> = read(
          channel,
          t,
          run.ctl.signal,
        ).then((img) => {
          if (entries.get(key) !== own) return img
          reads.delete(key)
          sizes.set(key, img.byteLength)
          bytes += img.byteLength
          for (const old of entries.keys()) {
            if (bytes <= budgetBytes) break
            if (old !== key && sizes.has(old)) drop(old)
          }
          // A frame bigger than the whole budget is returned, not kept.
          if (bytes > budgetBytes) drop(key)
          return img
        })
        own.catch(() => {
          if (entries.get(key) === own) drop(key)
        })
        entries.set(key, own)
        reads.set(key, run)
        pending = own
      }
      const run = reads.get(key)
      if (!run) return pending
      run.waiting++
      // A caller without a signal keeps the read alive.
      if (!signal) return pending
      const shared = pending
      // Each caller's abort rejects its own promise at once, whatever the others do.
      return new Promise((resolve, reject) => {
        const onAbort = () => {
          reject(signal.reason)
          if (--run.waiting === 0 && reads.get(key) === run) {
            run.ctl.abort()
            drop(key)
          }
        }
        signal.addEventListener('abort', onAbort, { once: true })
        // A long-lived signal must not collect a listener per settled read.
        shared
          .finally(() => signal.removeEventListener('abort', onAbort))
          .then(resolve, reject)
      })
    },
  }
}

/**
 * Load the requested channels of an OME-Zarr store.
 *
 * The metadata is fetched and parsed ONCE; each channel then reads only its
 * own chunks of the chosen level.
 */
export async function loadOmeZarrVolumes(
  url: string,
  options: OmeZarrLoadOptions = {},
): Promise<ImageFromUrlOptions[]> {
  const source = await fetchOmeZarr(url, options)
  return omeZarrVolumesFrom(source, options)
}
