/**
 * 3DHISTECH MIRAX slides: `Name.mrxs` is a preview photo; the folder `Name`
 * holds `Slidedat.ini`, an index and the tiles. The layout follows OpenSlide's
 * published description (https://openslide.org/formats/mirax/) and a sample.
 *
 * The camera's photos overlap. Each is stored as a block of `divisions` by
 * `divisions` images, side by side with the next photo's, and a coarser level
 * joins the images of the finer one, overlaps included.
 */
import {
  MAX_SLIDE_GRID,
  type NVSlideChannelInfo,
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlideTileManifest,
  type NVSlideTileSamples,
  readCapped,
} from '@niivue/niivue'
import { FileTileSource, filePath, mrxsFolder, readFile } from './fileTiles'
import { gridLevels, MAX_TILE } from './urlTiles'
import { levelPieces, type PlacedFrame } from './vendor/placement'

type Section = Record<string, string | undefined>

function parseIni(text: string): (section: string) => Section {
  const sections = new Map<string, Section>()
  let section: Section = {}
  for (const line of text.split(/\r?\n/)) {
    const name = /^\[(.*)\]/.exec(line)?.[1]
    if (name !== undefined) {
      section = {}
      sections.set(name, section)
    }
    const at = line.indexOf('=')
    if (at > 0) section[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return (name) => sections.get(name) ?? {}
}

/** Where the index lists layer `name` of `kind`, and its key in the .ini file. */
function findLayer(ini: Section, kind: 'HIER' | 'NONHIER', name: string) {
  let record = 0
  for (let i = 0; i < Number(ini[`${kind}_COUNT`]); i++) {
    const key = `${kind}_${i}`
    if (!ini[`${key}_NAME`]) return
    const count = Number(ini[`${key}_COUNT`])
    if (ini[`${key}_NAME`] === name) return { key, record, count }
    record += count
  }
}

/** The items of record `record` under the root at `root`, each `words` integers. */
function* items(index: DataView, root: number, record: number, words: number) {
  const int = (at: number) => index.getInt32(at, true)
  let page = int(int(int(root) + 4 * record) + 4)
  // A damaged list could loop.
  for (let left = index.byteLength / 8; page && left > 0; ) {
    const count = int(page)
    if (count < 0) break
    for (let i = 0; i < count; i++) {
      const at = page + 8 + 4 * words * i
      yield Array.from({ length: words }, (_, w) => int(at + 4 * w))
    }
    left -= 1 + count
    page = int(page + 4)
  }
  if (page) throw new Error('its index is damaged')
}

async function inflate({ buffer }: DataView<ArrayBuffer>, max: number) {
  const data = new Blob([buffer])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
  return new DataView(
    (await readCapped(new Response(data), max)).slice().buffer,
  )
}

/** The JPEG with its header marked as RGB: it claims YCbCr. */
function markRgb(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
  // An APP0 (JFIF) segment would win over the Adobe one.
  const rest = jpeg[3] === 0xe0 ? 4 + (jpeg[4] ?? 0) * 256 + (jpeg[5] ?? 0) : 2
  // Adobe's APP14 segment, colour transform 0.
  const adobe = [
    0xff, 0xee, 0, 14, 65, 100, 111, 98, 101, 0, 100, 0, 0, 0, 0, 0,
  ]
  const out = new Uint8Array(18 + Math.max(jpeg.length - rest, 0))
  out.set([0xff, 0xd8, ...adobe])
  out.set(jpeg.subarray(rest), 18)
  return out
}

/** Fluorescence tiles: up to three channels in one color image. */
class FluorescenceSource extends FileTileSource {
  constructor(
    manifest: NVSlideManifest,
    files: ReadonlyMap<string | undefined, File>,
    /** Where each channel is stored: 0 blue, 1 green, 2 red. */
    private readonly stored: readonly number[],
  ) {
    super(manifest, files)
  }

  async fetchTileSamples(
    level: NVSlideLevelManifest,
    tile: NVSlideTileManifest,
    channels: readonly number[],
    signal?: AbortSignal,
  ): Promise<NVSlideTileSamples> {
    const bytes = await this.fetchTileBytes(level, tile, '', signal)
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8
    const bitmap = await createImageBitmap(
      new Blob([isJpeg ? markRgb(bytes) : bytes.slice()]),
      { premultiplyAlpha: 'none', colorSpaceConversion: 'none' },
    )
    const width = Math.min(tile.width, bitmap.width)
    const height = Math.min(tile.height, bitmap.height)
    const ctx = new OffscreenCanvas(width, height).getContext('2d', {
      willReadFrequently: true,
    })
    ctx?.drawImage(bitmap, 0, 0)
    bitmap.close()
    if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable')
    const rgba = ctx.getImageData(0, 0, width, height).data
    const size = width * height
    const planes = channels.length
    const samples = new Uint8Array(size * planes)
    for (const [p, channel] of channels.entries()) {
      const number = this.stored[channel] ?? 0
      // PNG and BMP decode to red first; the marked JPEG stays as stored.
      const from = isJpeg ? number : 2 - number
      for (let i = 0; i < size; i++)
        samples[p * size + i] = rgba[4 * i + from] as number
    }
    return { samples, width, height, bitsStored: 8, planes }
  }
}

/** The filters of a fluorescence slide, and where each is stored. */
function readFilters(ini: (section: string) => Section, layers: Section) {
  const layer = findLayer(layers, 'HIER', 'Slide filter level')
  const unsupported = new Error(
    'only one to three fluorescence channels, each stored once, are supported',
  )
  if (!(layer && layer.count >= 1 && layer.count <= 3)) throw unsupported
  const filters = Array.from({ length: layer.count }, (_, i) =>
    ini(layers[`${layer.key}_VAL_${i}_SECTION`] ?? ''),
  )
  const stored = filters.map((f) => Number(f.STORING_CHANNEL_NUMBER))
  const images = new Set(filters.map((f) => f.DATA_IN_THIS_FILTER_LEVEL))
  if (
    images.size !== 1 ||
    new Set(stored).size !== stored.length ||
    !stored.every((n) => n === 0 || n === 1 || n === 2)
  )
    throw unsupported
  const channelInfo = filters.map((f, i): NVSlideChannelInfo => {
    const rgb = [f.COLOR_R, f.COLOR_G, f.COLOR_B].map(Number)
    return {
      name: f.FILTER_NAME || `Channel ${i + 1}`,
      ...(rgb.every((v) => v >= 0 && v <= 255)
        ? { rgb: rgb as [number, number, number] }
        : {}),
      active: true,
    }
  })
  return { stored, channelInfo }
}

/** The slide of `mrxs` (a .mrxs, or its folder's Slidedat.ini); `files` hold its folder. */
export async function listMrxs(mrxs: File, files: readonly File[]) {
  const folder = mrxsFolder(mrxs)
  const name = /\.mrxs$/i.test(mrxs.name)
    ? mrxs.name
    : `${folder.slice(0, -1).split('/').pop() || 'Slidedat'}.mrxs`
  const byPath = new Map(files.map((f) => [filePath(f), f]))
  const sibling = (name = '') => {
    const file = byPath.get(folder + name)
    if (!file) throw new Error(`${folder}${name} is missing: open both`)
    return file
  }
  const ini = parseIni(await sibling('Slidedat.ini').text())
  const general = ini('GENERAL')
  const layers = ini('HIERARCHICAL')
  const type = general.SLIDE_TYPE
  const filters =
    type === 'SLIDE_TYPE_FLUORESCENCE' ? readFilters(ini, layers) : undefined
  if (type && type !== 'SLIDE_TYPE_BRIGHTFIELD' && !filters)
    throw new Error(`${type} is not supported`)

  const zoom = findLayer(layers, 'HIER', 'Slide zoom level')
  if (!(zoom && zoom.count > 0 && zoom.count < 32))
    throw new Error('it lists no zoom levels')
  const levelInis = Array.from({ length: zoom.count }, (_, i) =>
    ini(layers[`${zoom.key}_VAL_${i}_SECTION`] ?? ''),
  )
  for (const { IMAGE_FORMAT } of levelInis)
    if (!/^(JPEG|PNG|BMP24)$/.test(IMAGE_FORMAT ?? ''))
      throw new Error(`${IMAGE_FORMAT} tiles are not supported`)
  // Images joined along each side of a tile, as a power of 2.
  let sum = 0
  const joined = levelInis.map(
    (level) => (sum += Number(level.IMAGE_CONCAT_FACTOR)),
  )
  const base = levelInis[0] as Section
  const tileWidth = Number(base.DIGITIZER_WIDTH)
  const tileHeight = Number(base.DIGITIZER_HEIGHT)
  const imagesX = Number(general.IMAGENUMBER_X)
  const imagesY = Number(general.IMAGENUMBER_Y)
  const divisions = Number(general.CameraImageDivisionsPerSide)
  const perTile = 2 ** (joined[0] as number)
  if (
    !(
      Math.min(tileWidth, tileHeight, imagesX, imagesY, divisions) >= 1 &&
      Math.max(tileWidth, tileHeight) <= MAX_TILE &&
      imagesX * imagesY <= MAX_SLIDE_GRID * perTile * perTile &&
      sum < 31
    )
  )
    throw new Error('its size is damaged')

  const levels = gridLevels(
    Math.ceil(imagesX / perTile) * tileWidth,
    Math.ceil(imagesY / perTile) * tileHeight,
    tileWidth,
    tileHeight,
    joined.map((j) => 2 ** j / perTile),
    'image/jpeg', // or PNG or BMP: the browser tells them by their bytes
  )

  const indexFile = sibling(layers.INDEXFILE)
  const index = await readFile(indexFile, 0, indexFile.size)
  const id = general.SLIDE_ID ?? ''
  const roots = 5 + id.length // after a version and the ID
  if (new TextDecoder().decode(index.buffer.slice(5, roots)) !== id)
    throw new Error('its index is of another slide')
  const damaged = new Error('its index is damaged')
  const dataFile = (n: number) => {
    const name = ini('DATAFILE')[`FILE_${n}`]
    if (!name) throw damaged
    return name
  }

  const photosX = Math.floor(imagesX / divisions)
  const photosY = Math.floor(imagesY / divisions)
  if (photosX * photosY * levels.length > MAX_SLIDE_GRID)
    throw new Error('it has too many photos')
  // From version 2.2 the positions are zlib data, in another layer.
  const plain = findLayer(layers, 'NONHIER', 'VIMSLIDE_POSITION_BUFFER')
  const layer = plain ?? findLayer(layers, 'NONHIER', 'StitchingIntensityLayer')
  const [[, , at = 0, size = 0, n = 0] = []] = layer
    ? items(index, roots + 4, layer.record, 5)
    : []
  const unsupported = new Error(
    `slide version ${general.CURRENT_SLIDE_VERSION} is not supported`,
  )
  if (!size) throw unsupported
  const positionsSize = 9 * photosX * photosY
  // Deflate grows incompressible data by a few bytes per 16 KiB block.
  if (plain ? size !== positionsSize : size > positionsSize * 1.01 + 64)
    throw damaged
  let positions = await readFile(sibling(dataFile(n)), at, size)
  if (!plain) positions = await inflate(positions, positionsSize)
  if (positions.byteLength !== positionsSize) throw unsupported
  const width = (tileWidth * divisions) / perTile
  const height = (tileHeight * divisions) / perTile
  const photos: PlacedFrame[] = []
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  for (let i = 0; i < photosX * photosY; i++) {
    if (!positions.getUint8(9 * i)) continue // not taken
    const dx = positions.getInt32(9 * i + 1, true)
    const dy = positions.getInt32(9 * i + 5, true)
    left = Math.min(left, dx)
    top = Math.min(top, dy)
    const x = (i % photosX) * width
    const y = Math.floor(i / photosX) * height
    photos.push({ x, y, sx: 0, sy: 0, sw: width, sh: height, dx, dy })
  }
  // Before version 1.9 no photo is marked as taken.
  if (!photos.length) throw unsupported
  for (const photo of photos) {
    photo.dx -= left
    photo.dy -= top
    // Overlaps only shrink the mosaic: far beyond it, the positions are damaged.
    if (photo.dx > 2 * photosX * width || photo.dy > 2 * photosY * height)
      throw new Error('its photo positions are damaged')
  }
  const placed = levelPieces(
    photos,
    levels.map((level, i) => ({
      tileWidth,
      tileHeight,
      columns: level.columns,
      rows: level.rows,
      downsample: 2 ** (joined[i] as number) / perTile,
    })),
  )

  const used = new Map<string | undefined, File>()
  for (const [i, level] of levels.entries()) {
    const step = 2 ** (joined[i] as number)
    const found: (NVSlideTileManifest | null)[] = level.tiles.map(() => null)
    for (const [image = 0, offset, length, file = 0] of items(
      index,
      roots,
      zoom.record + i,
      4,
    )) {
      const column = image % imagesX
      const row = Math.floor(image / imagesX)
      if (column % step || row % step) continue
      const x = column / step
      const y = row / step
      const slot = y * level.columns + x
      const tile = level.tiles[slot]
      if (!tile || !length) continue
      const fileUrl = dataFile(file)
      if (!used.has(fileUrl)) used.set(fileUrl, sibling(fileUrl))
      found[slot] = { ...tile, offset, length, fileUrl }
    }
    level.tiles = found
    level.downsample = step / perTile
    const placement = placed.levels[i]
    if (!placement) continue
    placement.pieces = placement.pieces.filter((p) => found[p.tile])
    level.placement = placement
  }
  if (!levels.some((level) => level.placement?.pieces.length))
    throw new Error('it has no tiles')

  const mm = [base.MICROMETER_PER_PIXEL_X, base.MICROMETER_PER_PIXEL_Y].map(
    (um) => Number(um) / 1000,
  ) as [number, number]
  const fill = Number(base.IMAGE_FILL_COLOR_BGR ?? 0xffffff)
  const channel = (shift: number) => ((fill >> shift) & 255) / 255
  const manifest: NVSlideManifest = {
    id: filePath(mrxs),
    name,
    format: 'mrxs',
    width: placed.width,
    height: placed.height,
    displayYAxis: 'down',
    tileSize: tileWidth,
    dtype: 'uint8',
    channels: 'encoded-rgb',
    ...(filters && { channelInfo: filters.channelInfo }),
    ...(mm.every((v) => v > 0 && v < Infinity) ? { pixelSpacingMM: mm } : {}),
    levels,
    // The fill of a fluorescence slide is grey, which is no signal level.
    backgroundColor: filters
      ? [0, 0, 0, 1]
      : [channel(0), channel(8), channel(16), 1],
  }
  const open = () =>
    filters
      ? new FluorescenceSource(manifest, used, filters.stored)
      : new FileTileSource(manifest, used)
  return { slides: [{ label: name, isLabel: false, open }], skipped: [] }
}
