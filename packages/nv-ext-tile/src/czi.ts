/**
 * Zeiss CZI slides. Each scene is a slide of overlapping camera tiles, with its
 * coarser levels stored as separate tiles, each at its own place.
 */
import {
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlidePlacedPiece,
  type NVSlideTileManifest,
  type SlideTileSource,
  settleBy,
} from '@niivue/niivue'
import {
  type CziBlock,
  checkEntry,
  readCzi,
  readPixels,
  spacingUm,
} from '@niivue/nv-ext-microscopy/czi'
import { FileTileSource, filePath } from './fileTiles'
import { anySignal } from './rangeFetch'
import { MAX_TILE } from './urlTiles'

const BGR24 = 3
// Camera tiles hold some 5 million pixels: whole, few fit the tile cache.
const MAX_PART = 1024
// A coarsest level up to this size is quick to show whole.
const OVERVIEW = 2048
// Decoded blocks kept for their other parts: a large view at full size shows 12 to 16.
const KEPT_BLOCKS = 12

/** What a level's tiles are cut from: `rows` rows of tiles from each block. */
interface LevelBlocks {
  blocks: readonly CziBlock[]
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

class CziSource extends FileTileSource {
  private readonly decoded = new Map<string, Promise<Uint8Array>>()

  constructor(
    manifest: NVSlideManifest,
    private readonly file: File,
    private readonly stored: readonly LevelBlocks[],
  ) {
    super(manifest, new Map())
  }

  private readBlock(block: CziBlock, shrink: number): Promise<Uint8Array> {
    const key = `${block.position}/${shrink}`
    const pixels =
      this.decoded.get(key) ??
      readPixels(
        this.file,
        block,
        (n) => this.host?.addWireBytes(n),
        this.closed.signal,
      ).then((buffer) => {
        const rgb = new Uint8Array(buffer)
        const { X, Y } = block.dims
        return shrink === 1 ? rgb : shrinkRgb(rgb, X.stored, Y.stored, shrink)
      })
    this.decoded.delete(key)
    this.decoded.set(key, pixels) // the most recent is last
    pixels.catch(() => this.decoded.delete(key))
    for (const oldest of this.decoded.keys()) {
      if (this.decoded.size <= KEPT_BLOCKS) break
      this.decoded.delete(oldest)
    }
    return pixels
  }

  async fetchTileBytes(
    level: NVSlideLevelManifest,
    { x, y, width, height }: NVSlideTileManifest,
    _label: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const { blocks, rows, shrink } = this.stored[level.index] as LevelBlocks
    const block = blocks[Math.floor(y / rows)] as CziBlock
    const pixels = await settleBy(
      anySignal(signal, this.closed.signal),
      this.readBlock(block, shrink),
    )
    const stride = Math.ceil(block.dims.X.stored / shrink) * 3
    const from =
      (y % rows) * (level.tileHeight ?? 0) * stride +
      x * (level.tileWidth ?? 0) * 3
    const part = new Uint8Array(width * height * 3)
    for (let row = 0; row < height; row++) {
      const at = from + row * stride
      part.set(pixels.subarray(at, at + width * 3), row * width * 3)
    }
    return part
  }

  dispose(): void {
    super.dispose()
    this.decoded.clear()
  }
}

// Not Math.max(...): a slide has more tiles than a call takes arguments.
const largest = (list: CziBlock[], of: (block: CziBlock) => number) =>
  list.reduce((most, block) => Math.max(most, of(block)), -Infinity)

/** The size and levels of a scene, and what each level is cut from. */
function layOut(entries: readonly CziBlock[]) {
  const byRatio = new Map<number, CziBlock[]>()
  for (const entry of entries) {
    checkEntry(entry)
    const { X, Y, ...others } = entry.dims
    if (
      entry.pixelType !== BGR24 ||
      Object.entries(others).some(
        ([dim, { start, size }]) =>
          !'SM'.includes(dim) &&
          (size !== 1 || start !== (entries[0]?.dims[dim]?.start ?? 0)),
      )
    )
      throw new Error(
        'only 8-bit color slides with one focal plane are supported (nv-ext-microscopy opens stacks)',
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

  const levels: NVSlideLevelManifest[] = []
  const stored: LevelBlocks[] = []
  const addLevel = (blocks: CziBlock[], ratio: number, shrink: number) => {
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
      codec: 'raw-rgb',
      tiles,
      placement: { width, height, pieces },
    })
    stored.push({ blocks, rows, shrink })
  }

  let coarsest = { ratio: 1, blocks: full }
  for (const [ratio, blocks] of [...byRatio].sort(([a], [b]) => a - b)) {
    // Later tiles are drawn over earlier ones: ZEN puts a higher M on top.
    blocks.sort((a, b) => (a.dims.M?.start ?? 0) - (b.dims.M?.start ?? 0))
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
  return { width: x.size, height: y.size, levels, stored }
}

/** The slides of `file`, one per scene. */
export async function listCzi(file: File) {
  const { scenes, metadata } = await readCzi(file)
  const mm = spacingUm(metadata).map((um) => um / 1000)
  const [mmX = 0, mmY = 0] = mm
  const slides: {
    label: string
    isLabel: boolean
    open(): SlideTileSource
  }[] = []
  const skipped: { label: string; reason: string }[] = []
  for (const [i, { name, entries }] of scenes.entries()) {
    const label = name ? `${name}, ${file.name}` : file.name
    try {
      const { stored, ...size } = layOut(entries)
      const manifest: NVSlideManifest = {
        id: `${filePath(file)}#${i}`,
        name: label,
        format: 'czi',
        ...size,
        displayYAxis: 'down',
        tileSize: size.levels[0]?.tileWidth,
        dtype: 'uint8',
        channels: 'encoded-rgb',
        ...(mmX > 0 && mmY > 0 ? { pixelSpacingMM: [mmX, mmY] } : {}),
        backgroundColor: [1, 1, 1, 1],
      }
      slides.push({
        label,
        isLabel: false,
        open: () => new CziSource(manifest, file, stored),
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      skipped.push({ label, reason })
    }
  }
  return { slides, skipped }
}
