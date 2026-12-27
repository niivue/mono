// Stripped TIFF as virtual tiles. A strip spans the image's full width, often
// the whole plane in one strip, so a tile reads a band of rows, shared by the
// tiles beside it. Such files hold no pyramid: coarser levels keep one row and
// column in 2, 4, 8..., which for uncompressed data reads only those rows.

import type { BaseDecoder, GeoTIFF } from '@niivue/geotiff-rs'
import { GeoTIFFImage } from '@niivue/geotiff-rs'
import { sharedLoads } from './fitsLoads'

const TILE_WIDTH = 512
const TILE_HEIGHT = 256
// Levels are added until the longest side is at most this.
const COARSEST_PX = 256
const MAX_BAND_CACHE = 128 * 1024 * 1024
// A compressed strip decodes whole, for each band that touches it.
const MAX_DECODED_STRIP = 256 * 1024 * 1024
const MAX_CHANNELS = 256
// Strips decoded at once for one band, by their decoded size.
const DECODE_BATCH = 32 * 1024 * 1024

type Decoder = Parameters<GeoTIFFImage['getTileOrStrip']>[3]

/** Each file's recent bands, shared by its levels and planes. */
const caches = new WeakMap<object, ReturnType<typeof sharedLoads<Uint8Array>>>()
let nextId = 0

const pixelBytes = (img: GeoTIFFImage, sample = 0): number =>
  img.planarConfiguration === 2
    ? img.getSampleByteSize(sample)
    : img.getBytesPerPixel()

/** One row and column in `step` of a stripped image, `shift` bytes on from it, as a tiled one. */
class StripImage extends GeoTIFFImage {
  private readonly id = nextId++
  private readonly bands: ReturnType<typeof sharedLoads<Uint8Array>>
  constructor(
    private readonly base: GeoTIFFImage,
    private readonly offsets: ArrayLike<number | bigint>,
    private readonly byteCounts: ArrayLike<number | bigint> | undefined,
    private readonly step: number,
    private readonly shift: number,
  ) {
    super(base.fileDirectory, base.littleEndian, false, base.source)
    this.isTiled = true
    this.bands =
      caches.get(base.source) ??
      sharedLoads<Uint8Array>(new AbortController().signal, MAX_BAND_CACHE)
    caches.set(base.source, this.bands)
  }
  override getWidth(): number {
    return Math.ceil(this.base.getWidth() / this.step)
  }
  override getHeight(): number {
    return Math.ceil(this.base.getHeight() / this.step)
  }
  override getTileWidth(): number {
    return TILE_WIDTH
  }
  override getTileHeight(): number {
    return TILE_HEIGHT
  }

  override async getTileOrStrip(
    x: number,
    y: number,
    sample: number,
    decoder: Decoder,
    signal?: AbortSignal,
  ) {
    const [band] = await this.bands(
      `${this.id} ${y} ${sample}`,
      async (abort) => [await this.readBand(y, sample, decoder, abort)],
      signal,
    )
    const pixel = pixelBytes(this, sample)
    const rowBytes = this.getWidth() * pixel
    const tileBytes = TILE_WIDTH * pixel
    const rows = band.byteLength / rowBytes
    const tile = new Uint8Array(tileBytes * rows)
    const from = x * tileBytes
    const length = Math.min(tileBytes, rowBytes - from)
    for (let r = 0; r < rows; r++) {
      const start = r * rowBytes + from
      tile.set(band.subarray(start, start + length), r * tileBytes)
    }
    return { x, y, sample, data: tile.buffer }
  }

  /** Tile row `y`'s rows, already thinned to this level's columns. */
  private async readBand(
    y: number,
    sample: number,
    decoder: Decoder,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    const { base, step } = this
    const width = this.getWidth()
    const pixel = pixelBytes(this, sample)
    const first = y * TILE_HEIGHT
    const rows = Array.from(
      { length: Math.min(TILE_HEIGHT, this.getHeight() - first) },
      (_, r) => (first + r) * step,
    )
    const out = new Uint8Array(rows.length * width * pixel)
    const put = (row: Uint8Array, r: number) => {
      const at = r * width * pixel
      if (step === 1) out.set(row, at)
      else
        for (let b = 0; b < pixel; b++)
          for (let x = 0, i = b, o = at + b; x < width; x++) {
            out[o] = row[i] as number
            i += step * pixel
            o += pixel
          }
    }
    if (isRaw(base)) await this.rawRows(rows, sample, pixel, put, signal)
    else await this.decodedRows(rows, sample, pixel, decoder, put, signal)
    return out
  }

  private stripOf(row: number, sample: number): number {
    const rowsPerStrip = this.base.getTileHeight()
    const perPlane = Math.ceil(this.base.getHeight() / rowsPerStrip)
    const plane = this.planarConfiguration === 2 ? sample : 0
    return plane * perPlane + Math.floor(row / rowsPerStrip)
  }

  private async rawRows(
    rows: number[],
    sample: number,
    pixel: number,
    put: (row: Uint8Array, r: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const { base } = this
    const length = base.getWidth() * pixel
    const rowsPerStrip = base.getTileHeight()
    const present: number[] = []
    const slices = []
    for (const [r, row] of rows.entries()) {
      const strip = this.stripOf(row, sample)
      const within = (row % rowsPerStrip) * length
      const held = Number(this.byteCounts?.[strip] ?? Number.POSITIVE_INFINITY)
      // Absent: no data, not whatever its offset points at.
      if (held === 0) {
        const noData = base.getGDALNoData()
        if (noData) put(this.filledRow(noData, sample, length), r)
        continue
      }
      if (within + length > held)
        throw new Error(`TIFF: strip ${strip} is shorter than its rows`)
      present.push(r)
      slices.push({
        offset: Number(this.offsets[strip]) + this.shift + within,
        length,
        exact: true,
      })
    }
    const data = await this.source.fetch(slices, signal)
    // Past the end a local read is short, and a remote one of known size zeros.
    const size = this.source.fileSize ?? Number.POSITIVE_INFINITY
    if (
      slices.some(({ offset }) => offset + length > size) ||
      data.some((d) => d.byteLength < length)
    )
      throw new Error('TIFF: the file ends inside a strip')
    for (const [i, r] of present.entries())
      put(new Uint8Array(data[i] as ArrayBuffer), r)
  }

  /** A row of one value, as the file stores it. */
  private filledRow(value: number, sample: number, length: number) {
    const bytes = this.getSampleByteSize(sample)
    const type = ['', 'Uint', 'Int', 'Float'][this.getSampleFormat(sample)]
    const view = new DataView(new ArrayBuffer(bytes))
    const set = `set${type}${bytes * 8}` as 'setUint16'
    view[set](0, value, this.littleEndian)
    return Uint8Array.from({ length }, (_, i) => view.getUint8(i % bytes))
  }

  private async decodedRows(
    rows: number[],
    sample: number,
    pixel: number,
    decoder: Decoder,
    put: (row: Uint8Array, r: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    const { base } = this
    const length = base.getWidth() * pixel
    const rowsPerStrip = base.getTileHeight()
    const stripOf = (row: number) => Math.floor(row / rowsPerStrip)
    const batch = Math.max(
      1,
      Math.floor(DECODE_BATCH / (length * rowsPerStrip)),
    )
    const strips = [...new Set(rows.map(stripOf))]
    for (let i = 0; i < strips.length; i += batch)
      await Promise.all(
        strips.slice(i, i + batch).map(async (y) => {
          const { data } = await base.getTileOrStrip(
            0,
            y,
            sample,
            decoder as BaseDecoder,
            signal,
          )
          const strip = new Uint8Array(data)
          for (const [r, row] of rows.entries()) {
            if (stripOf(row) !== y) continue
            const at = (row % rowsPerStrip) * length
            put(strip.subarray(at, at + length), r)
          }
        }),
      )
  }
}

/** Uncompressed whole-byte samples, so a row can be read by itself. */
const isRaw = (img: GeoTIFFImage): boolean =>
  (img.fileDirectory.getValue('Compression') ?? 1) === 1 &&
  img.getBitsPerSample(0) % 8 === 0

export interface StripLevel {
  img: GeoTIFFImage
  width: number
  height: number
  downsample: number
}

/** A stripped image's virtual levels, finest first; `shift`: the bytes to a later plane stored like it. */
export async function stripLevels(
  base: GeoTIFFImage,
  shift = 0,
): Promise<StripLevel[]> {
  const width = base.getWidth()
  const height = base.getHeight()
  const strip = width * base.getTileHeight() * pixelBytes(base)
  if (!isRaw(base) && strip > MAX_DECODED_STRIP)
    throw new Error(
      `TIFF: a compressed strip of ${strip} decoded bytes is over ${MAX_DECODED_STRIP}`,
    )
  const [offsets, byteCounts] = await Promise.all([
    base.fileDirectory.loadValue('StripOffsets'),
    base.fileDirectory.loadValue('StripByteCounts'),
  ])
  const levels: StripLevel[] = []
  for (let step = 1; ; step *= 2) {
    const img = new StripImage(base, offsets ?? [], byteCounts, step, shift)
    levels.push({
      img,
      width: img.getWidth(),
      height: img.getHeight(),
      downsample: step,
    })
    if (Math.max(width, height) / step <= COARSEST_PX) return levels
  }
}

type StackAxis = 'c' | 'z' | 't'
export interface Stack {
  sizes: Record<StackAxis, number>
  /** Planes from one index of an axis to the next. */
  strides: Record<StackAxis, number>
}

/** The planes of an ImageJ or tifffile stack, by its first page's description; null: one plane, or not known. */
export function describedStack(
  description: string,
  page: GeoTIFFImage,
): Stack | null {
  // Innermost axis first; ImageJ's order is always CZT.
  let dims: [StackAxis, number][] = []
  if (description.startsWith('ImageJ=')) {
    const size = (key: string) =>
      Number(new RegExp(`^${key}=(\\d+)`, 'm').exec(description)?.[1] ?? 1)
    dims = [
      ['c', size('channels')],
      ['z', size('slices')],
      ['t', size('frames')],
    ]
    // An early ImageJ states only the count.
    if (dims.every(([, n]) => n === 1)) dims = [['z', size('images')]]
  } else if (description.startsWith('{"shape":')) {
    let json: { shape?: unknown; axes?: unknown }
    try {
      json = JSON.parse(description.replace(/\0+$/, '')) // TIFF text ends in NUL
    } catch {
      return null
    }
    const all = Array.isArray(json.shape) ? json.shape : []
    if (!all.every((n) => Number.isSafeInteger(n) && n > 0)) return null
    const axes = String(json.axes ?? '')
    // The page's own axes end the shape: YX, YXS, or SYX for separate planes.
    const own = [page.getHeight(), page.getWidth()]
    const samples = page.getSamplesPerPixel()
    if (samples > 1)
      own.splice(page.planarConfiguration === 2 ? 0 : 2, 0, samples)
    const outer = all.slice(0, -own.length)
    if (all.slice(outer.length).join() !== own.join()) return null
    dims = outer
      .map((n, i): [StackAxis, number] => [
        axes[i] === 'C' ? 'c' : axes[i] === 'T' ? 't' : 'z',
        n,
      ])
      .reverse()
  }
  const sizes = { c: 1, z: 1, t: 1 }
  const strides = { c: 0, z: 0, t: 0 }
  let planes = 1
  for (const [axis, n] of dims) {
    if (n === 1) continue
    // Two unnamed axes read as one z only when nothing lies between them.
    if (sizes[axis] === 1) strides[axis] = planes
    else if (strides[axis] * sizes[axis] !== planes) return null
    sizes[axis] *= n
    planes *= n
  }
  return planes > 1 && Number.isSafeInteger(planes) && sizes.c <= MAX_CHANNELS
    ? { sizes, strides }
    : null
}

/**
 * Opens plane `n` of a stack. ImageJ and tifffile store planes back to back
 * (ImageJ past 4 GB with one page for all of them), so an uncompressed plane is
 * found by arithmetic, not a read per page before it. Null when the file does
 * not hold `planes`: a description kept from a longer stack.
 */
export async function stackPlanes(
  tiff: GeoTIFF,
  first: GeoTIFFImage,
  planes: number,
): Promise<((n: number) => Promise<StripLevel[]>) | null> {
  const start = async (img: GeoTIFFImage) =>
    Number(await img.fileDirectory.loadValueIndexed('StripOffsets', 0))
  const bytes = first.getWidth() * first.getHeight() * first.getBytesPerPixel()
  const isSinglePage = !first.fileDirectory.nextIFDByteOffset
  const isContiguous =
    isRaw(first) &&
    (isSinglePage ||
      (await start(await tiff.getImage(1))) === (await start(first)) + bytes)
  if (isSinglePage && !isContiguous) return null
  if (isContiguous) {
    const { source } = first
    const offset = (await start(first)) + planes * bytes - 1
    const probe = () => source.fetch([{ offset, length: 1, exact: true }])
    // Past the end: nothing, zeros where the size is known, or an error, which
    // a failed read also gives, so it is asked twice.
    const [byte] = await probe()
      .catch(probe)
      .catch(() => [])
    if (!byte?.byteLength || offset >= (source.fileSize ?? Infinity))
      return null
  }
  return async (n) =>
    isContiguous
      ? stripLevels(first, n * bytes)
      : stripLevels(await tiff.getImage(n))
}
