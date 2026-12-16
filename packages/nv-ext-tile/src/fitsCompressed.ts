// FITS tiled-image compression convention, version 2.3.
import type { FitsImage } from './fits'
import { sharedLoads, type TileGrid } from './fitsLoads'
import { type Bitpix, physicalSamples, rawSamples } from './fitsPixels'
import { ricePixels, unquantize } from './fitsRice'
import { type FitsCards, fitsNumber } from './fitsSky'
import { gunzip, MAX_BODY } from './rangeFetch'

const sizes: Record<string, number> = {
  A: 1,
  L: 1,
  B: 1,
  I: 2,
  J: 4,
  K: 8,
  E: 4,
  D: 8,
  C: 8,
  M: 16,
}
/** Most tiles in a plane: a small file can claim millions of one-pixel tiles. */
const MAX_TILES = 65536
/** Neighbouring descriptors and payloads share HTTP reads of this many bytes. */
const PAGE = 256 * 1024
/** How to read a scalar column, by TFORM type. */
const GETTERS = {
  E: 'getFloat32',
  D: 'getFloat64',
  J: 'getInt32',
  I: 'getInt16',
  B: 'getUint8',
} as const
type Column = { at: number; type: string; pointer: string; repeat: number }
export type CompressedLayout = ReturnType<typeof compressedLayout>

export function compressedLayout(
  cards: FitsCards,
  dims: number[],
  table: number[],
  bytes: number,
) {
  const codec = cards.get('ZCMPTYPE')
  const rice = codec === 'RICE_1' || codec === 'RICE_ONE'
  if (!rice && codec !== 'GZIP_1' && codec !== 'GZIP_2')
    throw new Error(`unsupported FITS tile codec ${codec}`)
  const integer = (key: string, fallback: number) => {
    const n = fitsNumber(cards, key, fallback)
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Invalid ${key}`)
    return n
  }
  const tile = dims.map((n, i) =>
    Math.min(n, integer(`ZTILE${i + 1}`, i === 0 ? n : 1)),
  )
  const grid = dims.map((n, i) => Math.ceil(n / tile[i]))
  if (grid[0] * grid[1] > MAX_TILES)
    throw new Error(`more than ${MAX_TILES} compressed tiles in a plane`)
  const [rowBytes, rows] = table
  const heap = integer('THEAP', rowBytes * rows)
  if (
    table.length !== 2 ||
    grid.reduce((a, b) => a * b, 1) !== rows ||
    heap < rowBytes * rows ||
    heap > bytes
  )
    throw new Error('Invalid FITS tile table')
  const columns = new Map<string, Column>()
  let at = 0
  const fields = integer('TFIELDS', 0)
  for (let i = 1; i <= fields; i++) {
    const form = /^(\d*)([PQ]?)([A-Z])(?:\(\d*\))?$/.exec(
      cards.get(`TFORM${i}`) ?? '',
    )
    if (!form) throw new Error(`Invalid TFORM${i}`)
    const [, n, pointer, type] = form
    const repeat = Number(n || 1)
    // The standard ignores case in column names.
    const name = (cards.get(`TTYPE${i}`) ?? '').toUpperCase()
    columns.set(name, { at, type, pointer, repeat })
    at += pointer
      ? repeat * (pointer === 'P' ? 8 : 16)
      : type === 'X'
        ? Math.ceil(repeat / 8)
        : repeat * sizes[type]
  }
  if (at !== rowBytes) throw new Error('Invalid FITS table row width')
  const descriptor = (name: string, required = false) => {
    const col = columns.get(name)
    if (col ? !col.pointer || col.repeat !== 1 || !sizes[col.type] : required)
      throw new Error(`Invalid ${name} column`)
    return col
  }
  if (columns.has('NULL_PIXEL_MASK'))
    throw new Error('FITS compressed null masks are unsupported')
  const compressed = descriptor('COMPRESSED_DATA', true) as Column
  const gzip = descriptor('GZIP_COMPRESSED_DATA')
  const plain = descriptor('UNCOMPRESSED_DATA')
  const scalar = (name: string, fallback: number) => {
    const c = columns.get(name)
    if (!c) {
      const value = cards.has(name) ? fitsNumber(cards, name, 0) : fallback
      return (_row: DataView) => value
    }
    if (c.pointer || c.repeat !== 1) throw new Error(`Invalid ${name} column`)
    const getter = GETTERS[c.type as keyof typeof GETTERS]
    if (!getter) throw new Error(`Invalid ${name} column type`)
    return (row: DataView) => row[getter](c.at)
  }
  let block = 32
  let size = 4
  for (let i = 1; cards.has(`ZNAME${i}`); i++) {
    const name = cards.get(`ZNAME${i}`)
    if (name === 'BLOCKSIZE') block = integer(`ZVAL${i}`, 32)
    if (name === 'BYTEPIX') size = integer(`ZVAL${i}`, 4)
  }
  if (rice && (!block || ![1, 2, 4].includes(size)))
    throw new Error('Invalid Rice parameters')
  const method = cards.get('ZQUANTIZ') ?? 'NO_DITHER'
  if (!/^(NONE|NO_DITHER|SUBTRACTIVE_DITHER_[12])$/.test(method))
    throw new Error(`Unsupported FITS quantization ${method}`)
  const quantized =
    Number(cards.get('ZBITPIX')) < 0 &&
    (rice || columns.has('ZSCALE') || cards.has('ZSCALE')) &&
    method !== 'NONE'
  const seed = integer('ZDITHER0', 1)
  if (method.startsWith('SUBTRACTIVE') && (seed < 1 || seed > 10000))
    throw new Error('Invalid ZDITHER0')
  return {
    dims,
    tile,
    bytes,
    heap,
    rowBytes,
    compressed,
    gzip,
    plain,
    rice,
    shuffle: codec === 'GZIP_2',
    size,
    block,
    quantized,
    method,
    seed,
    scale: scalar('ZSCALE', 1),
    zero: scalar('ZZERO', 0),
    blank: scalar(
      'ZBLANK',
      cards.has('BLANK') ? fitsNumber(cards, 'BLANK', 0) : Number.NaN,
    ),
  }
}

function payload(row: DataView, c: Column) {
  const wide = c.pointer === 'Q'
  const n = wide ? Number(row.getBigInt64(c.at)) : row.getInt32(c.at)
  const offset = wide
    ? Number(row.getBigInt64(c.at + 8))
    : row.getInt32(c.at + 4)
  return { length: n * sizes[c.type], offset }
}

function unshuffle(bytes: Uint8Array, n: number, width: number) {
  const out = new Uint8Array(bytes.length)
  for (let b = 0; b < width; b++)
    for (let i = 0, at = b; i < n; i++, at += width) out[at] = bytes[b * n + i]
  return out
}

export function compressedTiles(
  layout: CompressedLayout,
  image: FitsImage,
  read: (
    offset: number,
    length: number,
    signal: AbortSignal,
  ) => Promise<Uint8Array>,
  closed: AbortSignal,
): TileGrid {
  const { dims, tile, heap, rowBytes } = layout
  const pages = sharedLoads<Uint8Array>(closed, 16 * 1024 * 1024)
  const bytesAt = async (
    offset: number,
    length: number,
    signal: AbortSignal,
  ) => {
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(length) ||
      length <= 0 ||
      length > MAX_BODY ||
      offset + length > layout.bytes
    )
      throw new Error('FITS tile outside table')
    const out = new Uint8Array(length)
    for (let copied = 0; copied < length; ) {
      const within = (offset + copied) % PAGE
      const start = offset + copied - within
      const size = Math.min(PAGE, layout.bytes - start)
      const [page] = await pages(
        `${start}`,
        async (s) => [await read(image.dataOffset + start, size, s)],
        signal,
      )
      const part = page.subarray(within, within + length - copied)
      out.set(part, copied)
      copied += part.length
    }
    return out
  }
  let yielded = performance.now()
  const decode = async (index: number, count: number, signal: AbortSignal) => {
    if (count > MAX_BODY / Math.max(4, Math.abs(image.bitpix) / 8))
      throw new Error('FITS tile exceeds 64 MiB')
    const row = new DataView(
      (await bytesAt(index * rowBytes, rowBytes, signal)).buffer,
    )
    // A tile that did not compress is in one of the other columns.
    const column = [layout.compressed, layout.gzip, layout.plain].find(
      (c) => c && payload(row, c).length,
    )
    if (!column) throw new Error('Missing FITS tile')
    const isFallback = column !== layout.compressed
    const { length, offset } = payload(row, column)
    if (offset < 0) throw new Error('Invalid FITS heap offset')
    // Many tiles can claim the same bytes, each with a copy of its own.
    if (length > count * 9 + 1024)
      throw new Error('FITS tile larger than its pixels')
    let bytes: Uint8Array = await bytesAt(heap + offset, length, signal)
    // Cached tiles decode back to back: let the page draw, or cancel.
    if (performance.now() - yielded > 16) {
      await new Promise((go) => setTimeout(go))
      yielded = performance.now()
      signal.throwIfAborted()
    }
    const quantized = layout.quantized && !isFallback
    let raw: ReturnType<typeof rawSamples>
    if (layout.rice && !isFallback)
      raw = ricePixels(bytes, count, layout.size, layout.block)
    else {
      const bitpix: Bitpix = quantized ? 32 : image.bitpix
      const width = Math.abs(bitpix) / 8
      if (column !== layout.plain)
        bytes = await gunzip(bytes, count * width, signal)
      if (bytes.length !== count * width)
        throw new Error('Wrong FITS tile size')
      if (layout.shuffle && !isFallback) bytes = unshuffle(bytes, count, width)
      raw = rawSamples(bytes, bitpix)
    }
    if (!quantized) return physicalSamples(raw, image)
    const dither = layout.method.startsWith('SUBTRACTIVE')
      ? layout.seed - 1 + index
      : -1
    const scale = layout.scale(row) * image.scale
    const zero = layout.zero(row) * image.scale + image.zero
    return unquantize(
      raw as Int32Array,
      scale,
      zero,
      layout.blank(row),
      dither,
      layout.method === 'SUBTRACTIVE_DITHER_2',
      image.zero,
    )
  }
  return { dims, tile, decode }
}
