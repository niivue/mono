/**
 * Zeiss CZI slides. Each scene is a slide of overlapping camera tiles, with its
 * coarser levels stored as separate tiles, each at its own place.
 */
import {
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlidePlacedPiece,
  type NVSlideTileManifest,
  type NVSlideTileSamples,
  type SlideTileSource,
  settleBy,
} from '@niivue/niivue'
import {
  type CziBlock,
  type CziFile,
  channelLabel,
  checkEntry,
  checkWhole,
  joinParts,
  readCziPart,
  readPixels,
  spacingUm,
} from '@niivue/nv-ext-microscopy/czi'
import { MAX_DEFAULT_VISIBLE, storedWindow } from './channelDisplay'
import { FileTileSource, filePath } from './fileTiles'
import { sampleLevel } from './levelSample'
import { anySignal } from './rangeFetch'
import { MAX_TILE } from './urlTiles'

const GRAY8 = 0
const GRAY16 = 1
const BGR24 = 3
// Camera tiles hold some 5 million pixels: whole, few fit the tile cache.
const MAX_PART = 1024
// A coarsest level up to this size is quick to show whole.
const OVERVIEW = 2048
// Decoded blocks kept for their other parts, per channel up to three:
// a large view at full size shows 12 to 16.
const KEPT_BLOCKS = 12

/** What a level's tiles are cut from: `rows` rows of tiles from each place. */
interface LevelBlocks {
  /** The blocks at each place, by channel. */
  places: readonly CziBlock[][]
  rows: number
  /** Pixels averaged along each side, for a level the file lacks. */
  shrink: number
}

/** RGB pixels averaged over `n` by `n`; the last ones over what is left. */
function shrinkRgb(from: Uint8Array, width: number, height: number, n: number) {
  const w = Math.ceil(width / n)
  const h = Math.ceil(height / n)
  const to = new Uint8Array(w * h * 3)
  const sums = new Uint32Array(w * 3)
  for (let y = 0; y < h; y++) {
    const y0 = y * n
    const y1 = Math.min(y0 + n, height)
    sums.fill(0)
    for (let row = y0, i = y0 * width * 3; row < y1; row++)
      for (let o = 0, left = width; left > 0; left -= n, o += 3)
        for (let k = Math.min(n, left); k > 0; k--, i += 3) {
          sums[o] += from[i] as number
          sums[o + 1] += from[i + 1] as number
          sums[o + 2] += from[i + 2] as number
        }
    for (let x = 0, o = y * w * 3; x < w; x++, o += 3) {
      const count = (y1 - y0) * Math.min(n, width - x * n)
      for (let c = 0; c < 3; c++)
        to[o + c] = Math.round((sums[3 * x + c] as number) / count)
    }
  }
  return to
}

/** As `shrinkRgb`, for one channel. */
function shrinkGray(
  from: Uint8Array | Uint16Array,
  width: number,
  height: number,
  n: number,
) {
  const w = Math.ceil(width / n)
  const h = Math.ceil(height / n)
  const to =
    from instanceof Uint16Array ? new Uint16Array(w * h) : new Uint8Array(w * h)
  for (let y = 0, o = 0; y < h; y++) {
    const y0 = y * n
    const y1 = Math.min(y0 + n, height)
    for (let x0 = 0; x0 < width; x0 += n, o++) {
      const x1 = Math.min(x0 + n, width)
      let sum = 0
      for (let row = y0; row < y1; row++)
        for (let i = row * width + x0, end = row * width + x1; i < end; i++)
          sum += from[i] as number
      to[o] = Math.round(sum / ((y1 - y0) * (x1 - x0)))
    }
  }
  return to
}

class CziSource extends FileTileSource {
  private readonly decoded = new Map<
    string,
    Promise<Uint8Array | Uint16Array>
  >()
  private readonly kept: number

  constructor(
    manifest: NVSlideManifest,
    private readonly stored: readonly LevelBlocks[],
  ) {
    super(manifest, new Map())
    this.kept = KEPT_BLOCKS * Math.min(3, manifest.channelInfo?.length ?? 1)
  }

  private readBlock(block: CziBlock, shrink: number, key: string) {
    const pixels =
      this.decoded.get(key) ??
      readPixels(
        block.file,
        block,
        (n) => this.host?.addWireBytes(n),
        this.closed.signal,
      ).then((buffer) => {
        const { X, Y } = block.dims
        if (block.pixelType === BGR24) {
          const rgb = new Uint8Array(buffer)
          return shrink === 1 ? rgb : shrinkRgb(rgb, X.stored, Y.stored, shrink)
        }
        const gray =
          block.pixelType === GRAY16
            ? new Uint16Array(buffer)
            : new Uint8Array(buffer)
        return shrink === 1
          ? gray
          : shrinkGray(gray, X.stored, Y.stored, shrink)
      })
    this.decoded.delete(key)
    this.decoded.set(key, pixels) // the most recent is last
    pixels.catch(() => this.decoded.delete(key))
    for (const oldest of this.decoded.keys()) {
      if (this.decoded.size <= this.kept) break
      this.decoded.delete(oldest)
    }
    return pixels
  }

  /** Copies a tile of `channel`, `samples` per pixel, into `to` from `at`. */
  protected async copyTile(
    level: NVSlideLevelManifest,
    { x, y, width, height }: NVSlideTileManifest,
    channel: number,
    samples: number,
    to: Uint8Array | Uint16Array,
    at: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const { places, rows, shrink } = this.stored[level.index] as LevelBlocks
    const place = Math.floor(y / rows)
    const block = places[place]?.[channel] as CziBlock
    const pixels = await settleBy(
      anySignal(signal, this.closed.signal),
      this.readBlock(block, shrink, `${level.index}/${place}/${channel}`),
    )
    const stride = Math.ceil(block.dims.X.stored / shrink) * samples
    const from =
      (y % rows) * (level.tileHeight ?? 0) * stride +
      x * (level.tileWidth ?? 0) * samples
    for (let row = 0; row < height; row++) {
      const start = from + row * stride
      to.set(
        pixels.subarray(start, start + width * samples),
        at + row * width * samples,
      )
    }
  }

  async fetchTileBytes(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    _label: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const part = new Uint8Array(tile.width * tile.height * 3)
    await this.copyTile(level, tile, 0, 3, part, 0, signal)
    return part
  }

  dispose(): void {
    super.dispose()
    this.decoded.clear()
  }
}

/** Fluorescence tiles: a plane of native samples for each channel. */
class CziGraySource extends CziSource {
  private readonly windows: (Promise<void> | undefined)[] = []

  private async readPlanes(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    channels: readonly number[],
    signal?: AbortSignal,
  ) {
    const size = tile.width * tile.height
    // An 8-bit channel beside a 16-bit one is widened, its values as stored.
    const samples = new (level.bitsStored === 8 ? Uint8Array : Uint16Array)(
      size * channels.length,
    )
    await Promise.all(
      channels.map((c, plane) =>
        this.copyTile(level, tile, c, 1, samples, plane * size, signal),
      ),
    )
    return samples
  }

  /** States channel `c`'s window, measured once. */
  private windowReady(c: number): Promise<void> {
    this.windows[c] ??= this.measureWindow(c).catch((error) => {
      this.windows[c] = undefined // a failed read may work later
      throw error
    })
    return this.windows[c]
  }

  /**
   * Measures the coarsest level without its unreadable tiles, or a finer one
   * if none can be read: a damaged tile must not hide the others.
   */
  private async measureWindow(c: number): Promise<void> {
    let failure: unknown
    for (const level of [...this.manifest.levels].reverse()) {
      const { width, height, columns, tileWidth = 1, tileHeight = 1 } = level
      const [low, high] = await sampleLevel(
        width,
        height,
        tileWidth,
        tileHeight,
        async ([y], [x]) => {
          const tile = level.tiles[(y / tileHeight) * columns + x / tileWidth]
          if (!tile) return []
          return this.readPlanes(level, tile, [c]).catch((error) => {
            failure = error
            return []
          })
        },
      )
      this.closed.signal.throwIfAborted()
      if (low > high) continue
      const bits = level.bitsStored === 8 ? 8 : 16
      const window = storedWindow(null, low, high, bits)
      this.host?.channelInfoChanged(c, { window })
      return
    }
    throw failure
  }

  async fetchTileSamples(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    channels: readonly number[],
    signal?: AbortSignal,
  ): Promise<NVSlideTileSamples> {
    await settleBy(
      anySignal(signal, this.closed.signal),
      Promise.all(channels.map((c) => this.windowReady(c))),
    )
    return {
      samples: await this.readPlanes(level, tile, channels, signal),
      width: tile.width,
      height: tile.height,
      bitsStored: level.bitsStored ?? 16,
      planes: channels.length,
    }
  }

  /** The first channel; NVSlide itself calls `fetchTileSamples`. */
  async fetchTileBytes(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    _label: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const { buffer } = await this.readPlanes(level, tile, [0], signal)
    return new Uint8Array(buffer)
  }
}

// Not Math.max(...): a slide has more tiles than a call takes arguments.
const largest = (list: CziBlock[], of: (block: CziBlock) => number) =>
  list.reduce((most, block) => Math.max(most, of(block)), -Infinity)

const channelOf = ({ dims: { C } }: CziBlock) => C?.start ?? 0

/** A level's blocks by place, then channel: all channels share a place's tile. */
function byPlace(blocks: CziBlock[], channels: readonly number[]) {
  // Later tiles are drawn over earlier ones: ZEN puts a higher M on top.
  blocks.sort((a, b) => (a.dims.M?.start ?? 0) - (b.dims.M?.start ?? 0))
  if (channels.length === 1) return blocks.map((block) => [block])
  const places = new Map<string, CziBlock[]>()
  const uneven = new Error('its channels do not cover the same tiles')
  for (const block of blocks) {
    const { M, X, Y } = block.dims
    const key = [M?.start, ...Object.values(X), ...Object.values(Y)].join()
    const place = places.get(key) ?? []
    const c = channels.indexOf(channelOf(block))
    if (place[c]) throw uneven
    place[c] = block
    places.set(key, place)
  }
  if (places.size * channels.length !== blocks.length) throw uneven
  return [...places.values()]
}

const AXES: Record<string, string> = {
  Z: 'focal planes',
  T: 'time points',
  C: 'channels',
}

/** The size, channels and levels of a scene, and what each level is cut from. */
function layOut(entries: readonly CziBlock[]) {
  const isColor = entries[0]?.pixelType === BGR24
  const types = isColor ? [BGR24] : [GRAY8, GRAY16]
  const bitsStored = entries.some((e) => e.pixelType === GRAY16) ? 16 : 8
  const byRatio = new Map<number, CziBlock[]>()
  for (const entry of entries) {
    checkEntry(entry)
    if (!types.includes(entry.pixelType))
      throw new Error(
        'only 8-bit color and 8- or 16-bit gray slides are supported',
      )
    const { X, Y, ...others } = entry.dims
    for (const [dim, { start, size }] of Object.entries(others))
      if (
        !'SM'.includes(dim) &&
        (size !== 1 ||
          ((isColor || dim !== 'C') &&
            start !== (entries[0]?.dims[dim]?.start ?? 0)))
      )
        throw new Error(
          `it has several ${AXES[dim] ?? `images along ${dim}`}, and only slides with one are supported (nv-ext-microscopy opens stacks of a single tile)`,
        )
    if (
      !(X.stored > 0 && Y.stored > 0) ||
      X.size < X.stored ||
      Y.size < Y.stored ||
      Math.max(X.stored, Y.stored) > MAX_TILE
    )
      throw new Error(`a block is damaged or over ${MAX_TILE} pixels a side`)
    const ratio = Math.round(X.size / X.stored)
    // A level has one downsample for both axes.
    if (Math.round(Y.size / Y.stored) !== ratio)
      throw new Error('a block is shrunk unevenly in x and y')
    const level = byRatio.get(ratio)
    if (level) level.push(entry)
    else byRatio.set(ratio, [entry])
  }
  const full = byRatio.get(1)
  if (!full) throw new Error('it is stored at a reduced size only')
  // Coarser blocks reach past the edge: these alone say where it is.
  const edge = (dim: 'X' | 'Y') => {
    const from = -largest(full, (e) => -e.dims[dim].start)
    const to = largest(full, ({ dims }) => dims[dim].start + dims[dim].size)
    return { from, size: to - from }
  }
  const [x, y] = [edge('X'), edge('Y')]
  const channels = [...new Set(entries.map(channelOf))].sort((a, b) => a - b)

  const levels: NVSlideLevelManifest[] = []
  const stored: LevelBlocks[] = []
  const addLevel = (all: CziBlock[], ratio: number, shrink: number) => {
    const places = byPlace(all, channels)
    const blocks = places.map((place) => place[0] as CziBlock)
    const downsample = ratio * shrink
    const width = x.size / downsample
    const height = y.size / downsample
    const widest = Math.ceil(largest(blocks, (e) => e.dims.X.stored) / shrink)
    const tallest = Math.ceil(largest(blocks, (e) => e.dims.Y.stored) / shrink)
    const columns = Math.ceil(widest / MAX_PART)
    const rows = Math.ceil(tallest / MAX_PART)
    const tileWidth = Math.ceil(widest / columns)
    const tileHeight = Math.ceil(tallest / rows)
    // The parts of each block in turn: blocks lie at no common step.
    const tiles: (NVSlideTileManifest | null)[] = []
    const pieces: NVSlidePlacedPiece[] = []
    for (const [b, { dims }] of blocks.entries()) {
      const left = (dims.X.start - x.from) / downsample
      const top = (dims.Y.start - y.from) / downsample
      // A shrunk block may end within its last pixel.
      const right = Math.min(width, left + dims.X.stored / shrink)
      const bottom = Math.min(height, top + dims.Y.stored / shrink)
      for (let row = 0; row < rows; row++)
        for (let column = 0; column < columns; column++) {
          const px = column * tileWidth
          const py = row * tileHeight
          const w = Math.ceil(dims.X.stored / shrink) - px
          const h = Math.ceil(dims.Y.stored / shrink) - py
          if (w <= 0 || h <= 0) {
            tiles.push(null)
            continue
          }
          const tile = {
            x: column,
            y: b * rows + row,
            width: Math.min(tileWidth, w),
            height: Math.min(tileHeight, h),
          }
          const dx = Math.max(0, left + px)
          const dy = Math.max(0, top + py)
          const sw = Math.min(right, left + px + tile.width) - dx
          const sh = Math.min(bottom, top + py + tile.height) - dy
          if (sw > 0 && sh > 0)
            pieces.push({
              tile: tiles.length,
              sx: dx - left - px,
              sy: dy - top - py,
              sw,
              sh,
              dx,
              dy,
            })
          tiles.push(tile)
        }
    }
    levels.push({
      index: levels.length,
      width: columns * tileWidth,
      height: blocks.length * rows * tileHeight,
      downsample,
      tileWidth,
      tileHeight,
      columns,
      rows: blocks.length * rows,
      ...(isColor
        ? { codec: 'raw-rgb' as const }
        : { codec: 'raw-gray' as const, bitsStored }),
      tiles,
      placement: { width, height, pieces },
    })
    stored.push({ places, rows, shrink })
  }

  let coarsest = { ratio: 1, blocks: full }
  for (const [ratio, blocks] of [...byRatio].sort(([a], [b]) => a - b)) {
    addLevel(blocks, ratio, 1)
    coarsest = { ratio, blocks }
  }
  const { ratio, blocks } = coarsest
  for (
    let shrink = 2;
    (Math.max(x.size, y.size) * 2) / (ratio * shrink) > OVERVIEW;
    shrink *= 2
  )
    addLevel(blocks, ratio, shrink)
  const size = { width: x.size, height: y.size }
  return { size, levels, stored, channels: isColor ? null : channels }
}

interface CziPart {
  file: File
  name: string
  czi: CziFile
}

/** One `openSlide` call's CZI files: each read once, each set grouped once. */
export interface CziCall {
  reads: Map<File, Promise<CziFile>>
  /** All files by set name, made when the first part of a mosaic is met. */
  named?: Map<string, { file: File; n: number }[]>
  parts: Map<string, Promise<CziPart[]>>
}

function readOnce(file: File, { reads }: CziCall) {
  const read = reads.get(file) ?? readCziPart(file)
  reads.set(file, read)
  return read
}

/** ZEN names the files of a set `name.czi`, `name(1).czi`, `name(2).czi`... */
function setName(file: File) {
  const [, name, n = '0'] =
    /^(.*?)(?: ?\((\d+)\))?\.czi$/i.exec(filePath(file)) ?? []
  return { name, n: Number(n) }
}

function byName(files: readonly File[]) {
  const named = new Map<string, { file: File; n: number }[]>()
  for (const file of files) {
    const { name, n } = setName(file)
    if (!name) continue
    const set = named.get(name)
    if (set) set.push({ file, n })
    else named.set(name, [{ file, n }])
  }
  return named
}

/** The parts of split mosaics among `files` with this set name, in order. */
function partsNamed(name: string, files: readonly File[], call: CziCall) {
  call.named ??= byName(files)
  const made = call.parts.get(name)
  if (made) return made
  const set = call.named.get(name) ?? []
  const parts = Promise.all(
    set
      .sort((a, b) => a.n - b.n)
      .map(async ({ file }) => {
        // An unreadable file is reported in its own turn.
        const czi = await readOnce(file, call).catch(() => null)
        return czi?.partOf ? [{ file, name: file.name, czi }] : []
      }),
  ).then((list) => list.flat())
  call.parts.set(name, parts)
  return parts
}

/**
 * The slides of `file`, one per scene. A mosaic that ZEN saved as several of
 * `files` is one slide, listed for the first of them.
 */
export async function listCzi(
  file: File,
  files: readonly File[],
  call: CziCall,
) {
  let czi = await readOnce(file, call)
  let { name: fileName } = file
  if (czi.partOf) {
    const { name } = setName(file)
    const parts = name ? await partsNamed(name, files, call) : []
    if (parts.length < 2) checkWhole(czi)
    if (parts[0]?.file !== file) return { slides: [], skipped: [] }
    czi = joinParts(parts)
    fileName = `${name?.split('/').pop()}.czi`
  }
  const { scenes, metadata } = czi
  const mm = spacingUm(metadata).map((um) => um / 1000)
  const [mmX = 0, mmY = 0] = mm
  const slides: {
    label: string
    isLabel: boolean
    open(): SlideTileSource
  }[] = []
  const skipped: { label: string; reason: string }[] = []
  for (const [i, { name, entries }] of scenes.entries()) {
    const label = name ? `${name}, ${fileName}` : fileName
    try {
      const { size, levels, stored, channels } = layOut(entries)
      const channelInfo = channels?.map((c, i) => {
        const { name, color } = channelLabel(metadata, c)
        const active = i < MAX_DEFAULT_VISIBLE
        return { name, ...(color && { rgb: color }), active }
      })
      const manifest: NVSlideManifest = {
        id: `${filePath(file)}#${i}`,
        name: label,
        format: 'czi',
        ...size,
        levels,
        displayYAxis: 'down',
        tileSize: levels[0]?.tileWidth,
        dtype: levels[0]?.bitsStored === 16 ? 'uint16' : 'uint8',
        channels: channelInfo ? 'gray' : 'encoded-rgb',
        ...(channelInfo && { channelInfo }),
        ...(mmX > 0 && mmY > 0 ? { pixelSpacingMM: [mmX, mmY] } : {}),
        backgroundColor: channelInfo ? [0, 0, 0, 1] : [1, 1, 1, 1],
      }
      slides.push({
        label,
        isLabel: false,
        open: () =>
          new (channels ? CziGraySource : CziSource)(manifest, stored),
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      skipped.push({ label, reason })
    }
  }
  return { slides, skipped }
}
