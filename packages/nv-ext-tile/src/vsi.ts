/**
 * Olympus / Evident cellSens slides: `Name.vsi` describes the scans, whose
 * tiles are in `_Name_/stack<N>/frame_t.ets`. No public specification: the
 * layout was worked out from sample files.
 */
import {
  MAX_SLIDE_GRID,
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlideTileManifest,
  type SlideSourceHost,
  type SlideTileSource,
  settleBy,
} from '@niivue/niivue'
import { anySignal } from './rangeFetch'
import { gridLevels, MAX_TILE } from './urlTiles'

/** One scan of a .vsi file: a slide, its overview or its label. */
export interface VsiScan {
  /** The number of its tile folder, `stack<N>`. */
  stack: number
  /** The objective, or "Overview". */
  name: string
  isLabel: boolean
  width: number
  height: number
  pixelSpacingMM?: [number, number]
}

const read = async (file: File, from: number, length: number) => {
  const buffer =
    from + length <= file.size &&
    (await file.slice(from, from + length).arrayBuffer())
  if (!buffer || buffer.byteLength !== length)
    throw new Error(`${file.name} is cut short`)
  return new DataView(buffer)
}

const RECORD = 0x53490018 // a u16 length, 24, then "IS"
const MANY = 0x10
const HAS_KEY = 0x08

/** The fields of the record at `at`: where each one's data is. */
function fieldsAt(view: DataView, at: number) {
  const fields: { tag: number; key: number; data: number; size: number }[] = []
  if (view.getUint32(at, true) !== RECORD) return fields
  const count = view.getUint32(at + 16, true)
  let next = Number(view.getBigUint64(at + 8, true))
  for (let i = 0, last = 0; i < count && next > last; i++) {
    const field = at + next
    const flags = view.getUint8(field + 3)
    const hasKey = (flags & HAS_KEY) !== 0
    fields.push({
      tag: view.getUint32(field + 4, true),
      key: hasKey ? view.getUint32(field + 16, true) : 0,
      data: field + (hasKey ? 20 : 16),
      // A small value stands in place of its size.
      size: flags & MANY ? 0 : view.getUint32(field + 12, true),
    })
    last = next
    next = view.getUint32(field + 8, true)
  }
  return fields
}

const SCANS = 2000
const SCAN = 2001
const PIXELS = 2002
const TILED = 2018
const RECTANGLE = 2053
const PROPERTIES = 2005
const SPACING = 2019
const UNIT = 2020
const NAME = 2030
const TYPE = 2074 // 0 a slide, 1 an overview, 256 a label

/** The scans a .vsi file describes, without the images it holds itself. */
export function parseVsi(view: DataView): VsiScan[] {
  const find = (at: number | undefined, tag: number) =>
    at === undefined ? undefined : fieldsAt(view, at).find((f) => f.tag === tag)
  const scans: VsiScan[] = []
  const list = find(8, SCANS)
  for (const scan of list ? fieldsAt(view, list.data) : []) {
    if (scan.tag !== SCAN) continue
    const tiled = find(find(scan.data, PIXELS)?.data, TILED)
    const rectangle = find(tiled?.data, RECTANGLE)?.data
    // Damaged files could name one stack many times, each a full tile grid.
    if (rectangle === undefined || scans.some((s) => s.stack === scan.key))
      continue
    const properties = find(scan.data, PROPERTIES)?.data
    const text = (tag: number) => {
      const field = find(properties, tag)
      if (!field) return ''
      const bytes = new Uint8Array(view.buffer, field.data, field.size)
      return new TextDecoder('utf-16le').decode(bytes).replace(/\0.*$/s, '')
    }
    const at = find(properties, SPACING)?.data
    const mm = (offset: number) =>
      at === undefined ? 0 : view.getFloat64(at + offset, true) / 1000
    const spacing: [number, number] = [mm(0), mm(8)]
    scans.push({
      stack: scan.key,
      name: text(NAME),
      isLabel: find(properties, TYPE)?.size === 256,
      width: view.getInt32(rectangle + 8, true),
      height: view.getInt32(rectangle + 12, true),
      ...(text(UNIT) === '10^-6m^1' &&
      spacing.every((v) => v > 0 && v < Infinity)
        ? { pixelSpacingMM: spacing }
        : {}),
    })
  }
  return scans
}

const CODECS: Record<number, NVSlideLevelManifest['codec']> = {
  2: 'image/jpeg',
  3: 'image/jp2',
}

/** The pyramid in an .ets file. A tile the scanner left out is a hole. */
async function readPyramid(
  file: File,
  { width, height }: VsiScan,
): Promise<Pick<NVSlideManifest, 'levels' | 'backgroundColor'>> {
  const header = await read(file, 0, 64)
  if (header.getUint32(0) !== 0x53495300)
    // "SIS"
    throw new Error(`${file.name} is not a tile file`)
  const axes = header.getUint32(12, true)
  const table = Number(header.getBigUint64(32, true))
  const count = header.getUint32(40, true)
  const format = await read(file, Number(header.getBigUint64(16, true)), 112)
  const [sampleType, samples, , compression, , tileWidth, tileHeight] =
    Array.from({ length: 7 }, (_, i) => format.getUint32(8 + 4 * i, true))
  if (axes !== 4 || sampleType !== 2 || samples !== 3)
    throw new Error('only 8-bit color slides are supported')
  const codec = CODECS[compression]
  if (!codec)
    throw new Error(
      compression === 5
        ? 'lossless JPEG is not supported'
        : `compression ${compression} is not supported`,
    )
  if (
    !(width > 0 && height > 0 && tileWidth > 0 && tileHeight > 0) ||
    Math.max(tileWidth, tileHeight) > MAX_TILE ||
    !count ||
    count > MAX_SLIDE_GRID
  )
    throw new Error('its size is damaged')

  // Per tile: a word, then column, row, plane, level, offset (u64), length, a word.
  const size = 36
  const tiles = await read(file, table, count * size)
  const zooms = new Set<number>()
  for (let at = 0; at < tiles.byteLength; at += size) {
    if (tiles.getUint32(at + 12, true) !== 0)
      throw new Error('slides with several planes are not supported')
    zooms.add(Math.min(tiles.getUint32(at + 16, true), 31))
  }
  const order = [...zooms].sort((a, b) => a - b)
  const levels = gridLevels(
    width,
    height,
    tileWidth,
    tileHeight,
    order.map((zoom) => 2 ** zoom),
    codec,
  )
  for (let at = 0; at < tiles.byteLength; at += size) {
    const level = levels[order.indexOf(tiles.getUint32(at + 16, true))]
    const x = tiles.getUint32(at + 4, true)
    const y = tiles.getUint32(at + 8, true)
    const tile =
      x < (level?.columns ?? 0) && level?.tiles[y * level.columns + x]
    if (!tile) continue
    tile.offset = Number(tiles.getBigUint64(at + 20, true))
    tile.length = tiles.getUint32(at + 28, true)
  }
  for (const level of levels)
    level.tiles = level.tiles.map((tile) => (tile?.length ? tile : null))
  if (!levels.some((level) => level.tiles.some(Boolean)))
    throw new Error('it has no tiles')
  // The color of the padding, for holes. Gray in every sample, so whether red
  // or blue is first is not known.
  const gray = (at: number) => format.getUint8(at) / 255
  return { levels, backgroundColor: [gray(108), gray(109), gray(110), 1] }
}

class VsiSource implements SlideTileSource {
  private host: SlideSourceHost | null = null
  private readonly closed = new AbortController()

  constructor(
    readonly manifest: NVSlideManifest,
    private readonly file: File,
  ) {}

  bind(host: SlideSourceHost): void {
    this.host = host
  }

  async fetchTileBytes(
    _level: NVSlideLevelManifest,
    { offset = 0, length = 0 }: NVSlideTileManifest,
    _label: string,
    signal?: AbortSignal,
  ): Promise<Uint8Array> {
    const view = await settleBy(
      anySignal(signal, this.closed.signal),
      read(this.file, offset, length),
    )
    this.host?.addWireBytes(length)
    return new Uint8Array(view.buffer)
  }

  dispose(): void {
    this.closed.abort()
  }
}

const pathOf = (file: File) => file.webkitRelativePath || file.name

export interface VsiSlide {
  label: string
  isLabel: boolean
  open(): SlideTileSource
}

/** The slides of `vsi`, largest first and labels last; `files` hold its tile folders. */
export async function listVsi(
  vsi: File,
  files: readonly File[],
): Promise<{
  slides: VsiSlide[]
  skipped: { label: string; reason: string }[]
}> {
  const view = await read(vsi, 0, vsi.size)
  let scans: VsiScan[]
  try {
    scans = parseVsi(view)
  } catch (cause) {
    throw new Error(`${vsi.name} is damaged`, { cause })
  }
  if (!scans.length) throw new Error('it describes no slide')
  scans.sort(
    (a, b) =>
      Number(a.isLabel) - Number(b.isLabel) ||
      b.width * b.height - a.width * a.height,
  )
  const base = pathOf(vsi).slice(0, -vsi.name.length)
  const name = vsi.name.replace(/\.vsi$/i, '')
  const slides: VsiSlide[] = []
  const skipped: { label: string; reason: string }[] = []
  for (const scan of scans) {
    const label = scan.name ? `${scan.name}, ${vsi.name}` : vsi.name
    const path = `_${name}_/stack${scan.stack}/frame_t.ets`
    const file = files.find((f) => pathOf(f) === base + path)
    try {
      if (!file) throw new Error(`${path} is missing: open the whole folder`)
      const pyramid = await readPyramid(file, scan)
      const { width, height, pixelSpacingMM } = scan
      const manifest: NVSlideManifest = {
        id: `${pathOf(vsi)}#${scan.stack}`,
        name: label,
        format: 'vsi',
        width,
        height,
        displayYAxis: 'down',
        tileSize: pyramid.levels[0]?.tileWidth,
        dtype: 'uint8',
        channels: 'encoded-rgb',
        ...(pixelSpacingMM ? { pixelSpacingMM } : {}),
        ...pyramid,
      }
      slides.push({
        label,
        isLabel: scan.isLabel,
        open: () => new VsiSource(manifest, file),
      })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      skipped.push({ label, reason })
    }
  }
  return { slides, skipped }
}
