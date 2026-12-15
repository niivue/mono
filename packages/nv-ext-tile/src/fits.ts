/**
 * FITS images (https://fits.gsfc.nasa.gov/fits_standard.html), read as a
 * virtual OME-Zarr v2 store so {@link ZarrSlideSource} supplies tiles, window,
 * planes and readout, as {@link n5Store} does for N5.
 *
 * Each image HDU is a slide and its axes past the second are planes. Samples
 * are float32 physical values. FITS has no pyramid: a plane that fits in
 * memory is averaged down, a larger one is streamed and its coarse levels keep
 * every 2^k-th pixel.
 */
import type { SlideFetch, SlideSourceHost } from '@niivue/niivue'
import type * as zarr from '@niivue/zarrita-rs/inline'
import {
  type CompressedLayout,
  compressedLayout,
  compressedTiles,
} from './fitsCompressed'
import {
  limiter,
  sharedLoads,
  THIN,
  type TileGrid,
  tileReader,
} from './fitsLoads'
import {
  type Bitpix,
  decodeSamples,
  type FitsPixelFormat,
  RAW,
} from './fitsPixels'
import { type FitsCards, fitsNumber, fitsSky } from './fitsSky'
import {
  gunzip,
  MAX_BODY,
  rangeReplyError,
  readOk,
  refuseReply,
  slideFetch,
} from './rangeFetch'
import { copyStrided } from './zarr/copyStrided'
import { json, zarray, zattrs } from './zarr/n5Store'
import { ZarrSlideSource } from './zarr/zarrSlideSource'

const MIB = 1024 * 1024
const BLOCK = 2880
const CARD = 80
/** First read of a URL and of each header: most headers fit. */
const HEADER_READ = 64 * 1024
const MAX_HEADER = 4 * 1024 * 1024
const MAX_HDUS = 10_000
const TILE = 512
/** Requests in flight for one image. */
const READS = 12
/** Small planes of a cube are read together, up to this many bytes. */
const PLANE_GROUP = 1024 * 1024

export interface FitsLimits {
  /** A file that cannot be read by Range, and a gzip file once inflated. */
  wholeFile: number
  /** Largest plane, as float32, decoded whole and averaged down. */
  plane: number
  /** Most bytes of a large plane read in one request. */
  band: number
}

export const FITS_LIMITS: FitsLimits = {
  wholeFile: 512 * 1024 * 1024,
  plane: MAX_BODY,
  band: 8 * 1024 * 1024,
}

/** Bytes from `offset`; fewer than `length` only at the end of the file. */
type Read = (
  offset: number,
  length: number,
  signal?: AbortSignal,
) => Promise<Uint8Array>

/** One image of a FITS file. */
export interface FitsImage extends FitsPixelFormat {
  compressed?: CompressedLayout
  /** Its place in the file, the primary HDU being 0. */
  hdu: number
  /** EXTNAME, or empty. */
  name: string
  width: number
  height: number
  /** Planes: the product of the axes past the second. */
  depth: number
  dataOffset: number
  cards: FitsCards
}

export interface FitsFile {
  images: FitsImage[]
  skipped: { label: string; reason: string }[]
  /** A reader of its bytes, which a gzipped local file inflates again. */
  open: (signal?: AbortSignal, onReply?: OnReply) => Promise<Read>
  /** Network replies that listed the images, until a slide counts them. */
  listed: Reply[]
}

type Reply = { bytes: number; isWhole: boolean }
type OnReply = (reply: Reply) => void

/** Opens a URL or local file and lists its images, reading headers only. */
export async function openFits(
  input: string | File,
  fetch?: SlideFetch,
  signal?: AbortSignal,
  limits: FitsLimits = FITS_LIMITS,
): Promise<FitsFile> {
  const label = typeof input === 'string' ? input : input.name
  const listed: Reply[] = []
  const onReply: OnReply = (reply) => listed.push(reply)
  const open =
    typeof input === 'string'
      ? await urlReader(input, slideFetch(fetch), limits, onReply, signal)
      : await fileReader(input, limits)
  const read = await open(signal, onReply)
  const { images, skipped } = await listImages(read, signal)
  if (!images.length)
    throw new Error(
      `${label}: no image to show${skipped.map((s) => `; ${s.label}: ${s.reason}`).join('')}`,
    )
  return { images, skipped, open, listed }
}

const isGzip = (b: Uint8Array) => b[0] === 0x1f && b[1] === 0x8b

const memoryReader =
  (bytes: Uint8Array): Read =>
  async (offset, length) =>
    bytes.subarray(offset, offset + length)

type Open = FitsFile['open']

async function fileReader(file: File, limits: FitsLimits): Promise<Open> {
  const read: Read = async (offset, length) =>
    new Uint8Array(await file.slice(offset, offset + length).arrayBuffer())
  if (!isGzip(await read(0, 2))) return async () => read
  // Weak: a folder of gzipped files would else stay in memory, all inflated.
  let held: WeakRef<Uint8Array> | undefined
  return async (signal) => {
    const bytes =
      held?.deref() ?? (await gunzip(file, limits.wholeFile, signal))
    held = new WeakRef(bytes)
    return memoryReader(bytes)
  }
}

async function urlReader(
  url: string,
  fetch: SlideFetch,
  limits: FitsLimits,
  onListing: OnReply,
  signal?: AbortSignal,
): Promise<Open> {
  const whole = async (response: Response): Promise<Open> => {
    const body = await readOk(response, `${url}:`, limits.wholeFile)
    onListing({ bytes: body.length, isWhole: true })
    const read = memoryReader(
      isGzip(body) ? await gunzip(body, limits.wholeFile, signal) : body,
    )
    return async () => read
  }
  // Gzip has no random access. Asked for a range, a server that labels the
  // file Content-Encoding: gzip would have the browser inflate a fragment.
  if (/\.gz$/i.test(url.replace(/[?#].*/, '')))
    return whole(await fetch(url, { signal }))
  const range = `bytes=0-${HEADER_READ - 1}`
  const first = await fetch(url, rangeInit(range, signal))
  // A server without Range is already sending the file: keep it, since asking
  // again can make a cutout service compute the image twice.
  if (first.status === 200) return whole(first)
  // A server may cap each reply: ask again for the rest, appending to `parts`.
  const readRange = async (
    parts: Uint8Array[],
    offset: number,
    length: number,
    s?: AbortSignal,
    onReply?: OnReply,
  ) => {
    let got = 0
    while (got < length) {
      const range = `bytes=${offset + got}-${offset + length - 1}`
      const response = await fetch(url, rangeInit(range, s))
      // Asked past the end, a server may ignore Range and send the whole file
      // (200, not 416). Content-Length (exposed cross-origin) tells it from a
      // server that stopped answering Range mid-file, which rangeBody refuses.
      const size = response.headers.get('Content-Length')
      if (
        parts.length &&
        response.status === 200 &&
        size !== null &&
        Number(size) <= offset + got
      ) {
        await response.body?.cancel()
        break
      }
      const bytes = await rangeBody(response, url, range, length - got)
      // Not a 416, which a read past the end gets.
      if (response.status === 206)
        onReply?.({ bytes: bytes.length, isWhole: false })
      if (bytes.length) parts.push(bytes)
      got += bytes.length
      if (!bytes.length || !hasMore(response, offset + got)) break
    }
    if (parts.length < 2) return parts[0] ?? new Uint8Array()
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    for (let at = 0, i = 0; i < parts.length; at += parts[i++].length)
      bytes.set(parts[i], at)
    return bytes
  }
  let head = await rangeBody(first, url, range, HEADER_READ)
  onListing({ bytes: head.length, isWhole: false })
  if (isGzip(head)) return whole(await fetch(url, { signal }))
  // A short reply is the whole file unless more remains; with Content-Range
  // hidden cross-origin, one more request tells.
  if (head.length < HEADER_READ && hasMore(first, head.length))
    head = await readRange(
      [head],
      head.length,
      HEADER_READ - head.length,
      signal,
      onListing,
    )
  const isWhole = head.length < HEADER_READ
  return async (_signal, onReply) => async (offset, length, s) =>
    isWhole || offset + length <= head.length
      ? head.subarray(offset, offset + length)
      : readRange([], offset, length, s, onReply)
}

/** Whether a 206 may have more past `end`: Content-Range says so, or is hidden. */
function hasMore(response: Response, end: number) {
  const total = /\/(\d+)$/.exec(
    response.headers.get('Content-Range') ?? '',
  )?.[1]
  return total === undefined || Number(total) > end
}

// no-store: Chromium's cache served truncated bodies to concurrent Range reads
// (see omeZarrFetchStore).
const rangeInit = (range: string, signal?: AbortSignal): RequestInit => ({
  headers: { Range: range },
  cache: 'no-store',
  signal,
})

async function rangeBody(
  response: Response,
  url: string,
  range: string,
  length: number,
): Promise<Uint8Array> {
  if (response.status === 416) {
    await response.body?.cancel()
    return new Uint8Array()
  }
  const error = rangeReplyError(response, range)
  if (error)
    await refuseReply(
      response,
      error.kind === 'whole-file'
        ? `${url}: stopped answering Range requests`
        : `${url}: answered bytes ${error.got}- to ${range}`,
    )
  return readOk(response, `${url}:`, length)
}

const latin1 = new TextDecoder('latin1')

/** The cards up to END, and where the data after them starts; null: no END yet. */
function parseHeader(bytes: Uint8Array) {
  const cards = new Map<string, string>()
  for (let at = 0; at + CARD <= bytes.length; at += CARD) {
    const card = latin1.decode(bytes.subarray(at, at + CARD))
    const key = card.slice(0, 8).trimEnd()
    if (key === 'END') {
      const length = Math.ceil((at + CARD) / BLOCK) * BLOCK
      return length <= bytes.length ? { cards, length } : null
    }
    if (card.slice(8, 10) !== '= ' || cards.has(key)) continue
    const field = card.slice(10)
    // A quoted string may hold a slash, and '' for a quote.
    const quoted = /^\s*'((?:[^']|'')*)'/.exec(field)?.[1]
    cards.set(
      key,
      quoted === undefined
        ? field.split('/')[0].trim()
        : quoted.replaceAll("''", "'").trimEnd(),
    )
  }
  return null
}

/** Reads the header at `offset`, whose first bytes are `bytes`; null when it never ends. */
async function readHeader(
  read: Read,
  offset: number,
  bytes: Uint8Array,
  signal?: AbortSignal,
) {
  let header = parseHeader(bytes)
  for (let n = HEADER_READ * 8; !header && n <= MAX_HEADER; n *= 8)
    header = parseHeader(await read(offset, n, signal))
  return header
}

/**
 * Walks the HDUs, reading headers only. A damaged HDU is reported, and ends the
 * walk when its size, so where the next one starts, is unknown.
 */
async function listImages(read: Read, signal?: AbortSignal) {
  const images: FitsImage[] = []
  const skipped: FitsFile['skipped'] = []
  let offset = 0
  let lastByte = 0 // of the data before `offset`; writers may omit the padding
  for (let hdu = 0; hdu < MAX_HDUS; hdu++) {
    const gap = offset - lastByte
    let bytes = await read(lastByte, gap + HEADER_READ, signal)
    if (hdu && !bytes.length) {
      const before = hdu - 1
      if (images[images.length - 1]?.hdu === before) images.pop()
      skipped.push({ label: `HDU ${before}`, reason: 'the file is cut short' })
      break
    }
    bytes = bytes.subarray(gap)
    if (!hdu && latin1.decode(bytes.subarray(0, 9)) !== 'SIMPLE  =')
      throw new Error('Not a FITS file')
    // The standard lets other records follow the last HDU.
    if (hdu && latin1.decode(bytes.subarray(0, 8)) !== 'XTENSION') break
    const header = await readHeader(read, offset, bytes, signal)
    const start = offset
    try {
      if (!header) throw new Error('its header has no end')
      const { cards } = header
      const dataOffset = offset + header.length
      const table = dataLayout(cards)
      const { byteLength } = table
      const end = dataOffset + Math.ceil(byteLength / BLOCK) * BLOCK
      if (!Number.isSafeInteger(end)) throw new Error('impossible size')
      offset = end
      lastByte = dataOffset + byteLength - 1
      const tiled =
        cards.get('ZIMAGE') === 'T' && cards.get('XTENSION') === 'BINTABLE'
      const { bitpix, dims, count } = tiled ? dataLayout(cards, 'Z') : table
      const compressed = tiled
        ? compressedLayout(cards, dims, table.dims, byteLength)
        : undefined
      const name = cards.get('EXTNAME') ?? ''
      const reason = unsupported(cards, hdu, dims, count, tiled)
      if (reason)
        skipped.push({ label: `HDU ${hdu}${name && ` ${name}`}`, reason })
      else if (count)
        images.push({
          hdu,
          name,
          width: dims[0],
          height: dims[1],
          depth: dims.slice(2).reduce((n, d) => n * d, 1),
          bitpix,
          dataOffset,
          compressed,
          scale: fitsNumber(cards, 'BSCALE', 1),
          zero: fitsNumber(cards, 'BZERO', 0),
          ...(bitpix > 0 && /^[+-]?\d+$/.test(cards.get('BLANK') ?? '')
            ? { blank: BigInt(cards.get('BLANK') as string) }
            : {}),
          cards,
        })
      // Its size follows another rule.
      if (cards.get('GROUPS') === 'T' && dims[0] === 0) break
    } catch (error) {
      skipped.push({ label: `HDU ${hdu}`, reason: (error as Error).message })
      if (offset === start) break
    }
  }
  return { images, skipped }
}

/** An HDU's axes and data size, checked: a header is untrusted. */
function dataLayout(cards: FitsCards, prefix = '') {
  const whole = (key: string, fallback?: number) => {
    const text = cards.get(key)
    const value = text === undefined ? fallback : Number(text)
    if (value === undefined || !Number.isSafeInteger(value))
      throw new Error(`${key} is ${text ?? 'missing'}`)
    return value
  }
  const bitpix = whole(`${prefix}BITPIX`)
  if (!(bitpix in RAW)) throw new Error(`BITPIX ${bitpix} is not valid`)
  const naxis = whole(`${prefix}NAXIS`)
  if (naxis < 0 || naxis > 999) throw new Error(`NAXIS is ${naxis}`)
  const dims = Array.from({ length: naxis }, (_, i) =>
    whole(`${prefix}NAXIS${i + 1}`),
  )
  const count = naxis ? dims.reduce((n, d) => n * d, 1) : 0
  const heap = whole(`${prefix}PCOUNT`, 0)
  const groups = whole(`${prefix}GCOUNT`, 1)
  const byteLength = (Math.abs(bitpix) / 8) * groups * (heap + count)
  if (
    Math.min(heap, groups, ...dims) < 0 ||
    !Number.isSafeInteger(count) ||
    !Number.isSafeInteger(byteLength)
  )
    throw new Error('impossible size')
  return { bitpix: bitpix as Bitpix, dims, count, byteLength }
}

/** Why an HDU is not listed, or undefined: an image, or an empty primary. */
function unsupported(
  cards: FitsCards,
  hdu: number,
  dims: number[],
  count: number,
  tiled: boolean,
): string | undefined {
  const type = hdu && !tiled ? cards.get('XTENSION') : 'IMAGE'
  if (type !== 'IMAGE')
    return /TABLE$/.test(type ?? '') ? 'a table' : `${type}, not supported`
  if (cards.get('GROUPS') === 'T' && dims[0] === 0)
    return 'random groups, not supported'
  if (!count) return hdu ? 'empty' : undefined
  if (fitsNumber(cards, 'GCOUNT', 1) !== 1) return 'GCOUNT is not 1'
  return dims.length < 2 || dims[0] === 1 || dims[1] === 1
    ? 'one-dimensional, not an image'
    : undefined
}

const halved = (n: number) => Math.ceil(n / 2)

/** 2 x 2 means, of the samples present; NaN where none is. */
function halve(a: Float32Array, w: number, h: number): Float32Array {
  const [W, H] = [halved(w), halved(h)]
  const out = new Float32Array(W * H)
  for (let y = 0, o = 0; y < H; y++) {
    const top = 2 * y * w
    // On an odd edge the last sample pairs with itself, which keeps the mean.
    const bottom = 2 * y + 1 < h ? top + w : top
    for (let x = 0; x < W; x++, o++) {
      const left = 2 * x
      const right = left + 1 < w ? left + 1 : left
      const p = a[top + left]
      const q = a[top + right]
      const r = a[bottom + left]
      const s = a[bottom + right]
      const sum = p + q + r + s
      out[o] = Number.isNaN(sum) ? meanOfPresent(p, q, r, s) : sum / 4
    }
  }
  return out
}

function meanOfPresent(p: number, q: number, r: number, s: number): number {
  const missing =
    Number(Number.isNaN(p)) +
    Number(Number.isNaN(q)) +
    Number(Number.isNaN(r)) +
    Number(Number.isNaN(s))
  // 0 / 0, none present, is NaN.
  return ((p || 0) + (q || 0) + (r || 0) + (s || 0)) / (4 - missing)
}

/** `image` as a one-image OME-Zarr v2 store of float32 z, y, x. */
function fitsStore(
  source: Read,
  image: FitsImage,
  limits: FitsLimits,
  closed: AbortSignal,
): zarr.AsyncReadable {
  const { width, height, depth, dataOffset } = image
  const size = Math.abs(image.bitpix) / 8
  const isWhole = width * height * 4 <= limits.plane
  // A streamed plane gets one more level: half the reads before it first shows.
  const coarsest = isWhole ? TILE : TILE / 2
  const sizes: [number, number][] = [[width, height]]
  for (let [w, h] = sizes[0]; Math.max(w, h) > coarsest; ) {
    ;[w, h] = [halved(w), halved(h)]
    sizes.push([w, h])
  }
  const planes = sharedLoads(closed, 256 * MIB)
  const limited = limiter(READS)
  const read = (offset: number, length: number, signal: AbortSignal) =>
    limited(async () => {
      signal.throwIfAborted()
      const bytes = await source(offset, length, signal)
      if (bytes.length !== length)
        throw new Error(
          `FITS file is truncated: ${bytes.length} of ${length} bytes at ${offset}`,
        )
      return bytes
    })
  const compressed =
    image.compressed && compressedTiles(image.compressed, image, read, closed)
  // An uncompressed image is cut into tiles whose samples lie together.
  const cut = (tile: number[]): TileGrid => ({
    dims: [width, height, depth],
    tile,
    async decode(index, count, signal) {
      const columns = Math.ceil(width / tile[0])
      const rows = Math.ceil(height / tile[1])
      const y = Math.floor(index / columns)
      const z = Math.floor(y / rows) * tile[2]
      const first =
        (z * height + (y % rows) * tile[1]) * width +
        (index % columns) * tile[0]
      const bytes = await read(dataOffset + first * size, count * size, signal)
      return decodeSamples(bytes, image)
    },
  })
  // Up to level 1 a large plane is read in bands of rows; past it most rows
  // between two kept ones would be wasted, so each kept row is its own read.
  // Tiles side by side share them, and so do levels: each one's rows are among
  // the next finer one's.
  const bandSamples = Math.max(THIN, Math.floor(limits.band / size))
  const blockW = Math.min(width, bandSamples - (bandSamples % THIN))
  const bandH = Math.max(1, Math.floor(limits.band / (width * size)))
  const group = Math.max(1, Math.floor(PLANE_GROUP / (width * height * size)))
  const fine =
    compressed ?? cut(isWhole ? [width, height, group] : [blockW, bandH, 1])
  const coarse = compressed ?? cut([blockW, 1, 1])
  // `read` limits uncompressed tiles.
  const region = tileReader(
    closed,
    compressed ? compressed.tile.reduce((a, b) => a * b, 4) : 0,
    (compressed || isWhole ? 32 : 256) * MIB,
  )

  /** Plane `z` and its means, level by level. */
  const loadPlane = async (z: number, signal: AbortSignal) => {
    const count = width * height
    const levels: Float32Array[] = []
    // A large plane is one tile: not copied, nor kept twice.
    if (!compressed && group === 1)
      levels.push(await fine.decode(z, count, signal))
    else {
      levels.push(new Float32Array(count))
      await region(fine, levels[0], width, z, [0, 0], sizes[0], 1, signal)
    }
    for (const [w, h] of sizes.slice(0, -1))
      levels.push(halve(levels[levels.length - 1], w, h))
    return levels
  }

  const chunk = async (
    level: number,
    z: number,
    tileY: number,
    tileX: number,
    signal?: AbortSignal,
  ) => {
    const [w, h] = sizes[level]
    const [x0, y0] = [tileX * TILE, tileY * TILE]
    const [x1, y1] = [Math.min(w, x0 + TILE), Math.min(h, y0 + TILE)]
    const tile = new Float32Array(TILE * TILE)
    const extent: [number, number] = [x1 - x0, y1 - y0]
    if (isWhole) {
      const load = (s: AbortSignal) => loadPlane(z, s)
      const plane = (await planes(`${z}`, load, signal))[level]
      copyStrided(tile, plane, [...extent, 1], [1, w, 0], TILE, 0, y0 * w + x0)
    } else {
      const step = 2 ** level
      const grid = step < THIN ? fine : coarse
      const from: [number, number] = [x0 * step, y0 * step]
      await region(grid, tile, TILE, z, from, extent, step, signal)
    }
    return new Uint8Array(tile.buffer)
  }

  return {
    async get(key, options) {
      if (key === '/.zgroup') return json({ zarr_format: 2 })
      if (key === '/.zattrs')
        return zattrs(
          ['z', 'y', 'x'].map((name) => ({ name, type: 'space' })),
          sizes.map((_, level) => [1, 2 ** level, 2 ** level]),
        )
      const [, path, leaf] = key.split('/')
      const level = Number(path)
      const extent = sizes[level]
      if (!extent) return undefined
      if (leaf === '.zarray')
        return zarray([depth, extent[1], extent[0]], '<f4', [1, TILE, TILE])
      if (!/^\d+\.\d+\.\d+$/.test(leaf ?? '')) return undefined
      const [z, y, x] = leaf.split('.').map(Number)
      const signal = (options as RequestInit | undefined)?.signal
      return chunk(level, z, y, x, signal ?? undefined)
    },
  }
}

/** A slide of one image of a FITS file; its first row is at the bottom. */
export interface FitsSlideSource extends ZarrSlideSource {
  /**
   * Right ascension and declination in degrees at a base-level slide point,
   * in the header's own frame; null when the header states no plain RA and Dec
   * (TAN or SIN), or off the projection.
   */
  skyAt(x: number, y: number): [number, number] | null
}

export async function openFitsImage(
  file: FitsFile,
  image: FitsImage,
  label: string,
  signal?: AbortSignal,
  limits: FitsLimits = FITS_LIMITS,
): Promise<FitsSlideSource> {
  const closed = new AbortController()
  let host: SlideSourceHost | undefined
  const unbound: Reply[] = [] // before a slide can count them
  const onReply: OnReply = (reply) => {
    if (!host) return void unbound.push(reply)
    host.addWireBytes(reply.bytes)
    if (reply.isWhole) host.rangeFallback()
    else host.rangeHit()
  }
  const read = await file.open(signal, onReply)
  const store = fitsStore(read, image, limits, closed.signal)
  // The open signal stops the reads that find the window, not later tiles.
  signal?.throwIfAborted()
  const stop = () => closed.abort(signal?.reason)
  signal?.addEventListener('abort', stop)
  const source = await ZarrSlideSource.fromStore(store, {
    id: label,
    cacheBytes: 0, // the store keeps its own decoded samples
  })
    .catch((error) => {
      closed.abort() // the reads still queued
      throw error
    })
    .finally(() => signal?.removeEventListener('abort', stop))
  const { manifest } = source
  manifest.name = `${label} (FITS)`
  manifest.format = 'fits'
  manifest.displayYAxis = 'up'
  const [channel] = manifest.channelInfo ?? []
  if (channel) {
    channel.name = image.name || 'value'
    const unit = image.cards.get('BUNIT')
    if (unit) channel.unit = unit
  }
  const sky = fitsSky(image.cards)
  const bind = source.bind.bind(source)
  const dispose = source.dispose.bind(source)
  return Object.assign(source, {
    // The first pixel spans 0..1 in slide pixels; its centre is 1 in FITS.
    skyAt: (x: number, y: number) => sky?.(x + 0.5, y + 0.5) ?? null,
    bind(next: SlideSourceHost): void {
      host = next
      bind(next)
      for (const reply of file.listed.splice(0)) onReply(reply)
      for (const reply of unbound.splice(0)) onReply(reply)
    },
    dispose(): void {
      dispose()
      closed.abort()
    },
  })
}
