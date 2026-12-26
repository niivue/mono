/**
 * Zeiss CZI files: raw, Zstandard or JPEG XR blocks of pixels, grouped in
 * scenes. `openCzi` reads stacks, one block per channel, slice and time point;
 * nv-ext-tile reads slides with `readCziPart` and `readPixels`. Layout from Python
 * `czifile` and `imagecodecs` (BSD-3).
 */
import { NiiDataType } from '@niivue/niivue'
import type { ZSTDDecoder } from 'zstddec'
import { decodeJxr } from './jxr'
import { distinct, openEach, type Plane, readBytes, stackOf } from './stack'
import type { MicroscopyImage } from './volumes'
import { nodesAt, nodesNamed, parseXml, textAt, type XmlNode } from './xml'

const latin1 = new TextDecoder('latin1')
const SEGMENT_HEADER = 32

/** The first `length` bytes (default: all) of the segment at `offset`. */
async function readSegment(
  file: Blob,
  offset: number,
  id: string,
  length?: number,
) {
  const header = await readBytes(file, offset, SEGMENT_HEADER + (length ?? 0))
  if (latin1.decode(new Uint8Array(header, 0, 16)).replace(/\0+$/, '') !== id)
    throw new Error(`CZI: no ${id} at ${offset}, the file is incomplete`)
  if (length) return new DataView(header, SEGMENT_HEADER)
  const view = new DataView(header)
  const used = view.getBigInt64(24, true) || view.getBigInt64(16, true)
  return new DataView(
    await readBytes(file, offset + SEGMENT_HEADER, Number(used)),
  )
}

/** One stored block of pixels. */
export interface CziBlock {
  file: Blob
  pixelType: number
  compression: number
  isPyramid: boolean
  position: number
  filePart: number
  /** By dimension; a pyramid's blocks have `stored` pixels for `size`. */
  dims: Record<string, { start: number; size: number; stored: number }>
}

function readEntries(file: Blob, directory: DataView): CziBlock[] {
  const entries: CziBlock[] = []
  const count = directory.getInt32(0, true)
  for (let i = 0, at = 128; i < count; i++) {
    const text = (from: number, length: number) =>
      latin1
        .decode(new Uint8Array(directory.buffer, from, length))
        .replace(/\0+$/, '')
    if (text(at, 2) !== 'DV')
      throw new Error('CZI: the subblock directory is damaged')
    const entry: CziBlock = {
      file,
      pixelType: directory.getInt32(at + 2, true),
      position: Number(directory.getBigInt64(at + 6, true)),
      filePart: directory.getInt32(at + 14, true),
      compression: directory.getInt32(at + 18, true),
      isPyramid: directory.getUint8(at + 22) !== 0,
      dims: {},
    }
    const dimensions = directory.getInt32(at + 28, true)
    at += 32
    for (let d = 0; d < dimensions; d++, at += 20) {
      const size = directory.getInt32(at + 8, true)
      entry.dims[text(at, 4)] = {
        start: directory.getInt32(at + 4, true),
        size,
        stored: directory.getInt32(at + 16, true) || size,
      }
    }
    entries.push(entry)
  }
  return entries
}

const PIXELS: Record<number, { bytes: number; code: number }> = {
  0: { bytes: 1, code: NiiDataType.DT_UINT8 },
  1: { bytes: 2, code: NiiDataType.DT_UINT16 },
  2: { bytes: 4, code: NiiDataType.DT_FLOAT32 },
  3: { bytes: 3, code: NiiDataType.DT_RGB24 },
  12: { bytes: 4, code: NiiDataType.DT_INT32 },
}
const RAW = 0
const JPEG_XR = 4
const ZSTD = 5
const ZSTD_HEADER = 6

let zstd: Promise<ZSTDDecoder> | undefined
async function decodeZstd(data: Uint8Array, size: number) {
  // zstddec caps output at `size`, but takes 0 as "whatever the frame says".
  if (size < 1) throw new Error('CZI: a plane holds no pixels')
  zstd ??= import('zstddec')
    .then(async ({ ZSTDDecoder }) => {
      const decoder = new ZSTDDecoder()
      await decoder.init()
      return decoder
    })
    .catch((error) => {
      zstd = undefined // a failed download must not stay failed
      throw error
    })
  const pixels = (await zstd).decode(data, size)
  if (pixels.length !== size) throw new Error('CZI: damaged Zstandard pixels')
  return pixels as Uint8Array<ArrayBuffer>
}

/** Low bytes, then high bytes, back to 16-bit samples. */
function joinBytes(from: Uint8Array): Uint8Array<ArrayBuffer> {
  const half = from.length / 2
  const to = new Uint8Array(from.length)
  for (let i = 0, o = 0; i < half; i++) {
    to[o++] = from[i]
    to[o++] = from[half + i]
  }
  return to
}

// ZEN also stores raw pixels in blocks it calls compressed: as long as the
// pixels, and without the format's first bytes.
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd]
const JPEG_XR_MAGIC = [0x49, 0x49, 0xbc, 0x01]
const startsWith = (data: Uint8Array, magic: number[]) =>
  magic.every((byte, i) => data[i] === byte)

/** The raw pixels, `size` bytes, of one stored block. */
export async function decodeBlock(
  data: Uint8Array<ArrayBuffer>,
  compression: number,
  size: number,
  sampleBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const isPlain = compression === ZSTD || data[0] === 0x28
  const header = isPlain ? 0 : data[0]
  if (
    compression === RAW ||
    (data.length === size && !startsWith(data.subarray(header), ZSTD_MAGIC))
  ) {
    if (data.length < size) throw new Error('CZI: a plane is cut short')
    return data.subarray(0, size)
  }
  // The only part defined so far: type 1, whose first bit says bytes are split.
  const isSplit = header >= 3 && data[1] === 1 && (data[2] & 1) === 1
  if (isSplit && sampleBytes !== 2)
    throw new Error(`CZI: ${sampleBytes}-byte samples split into bytes`)
  const pixels = await decodeZstd(data.subarray(header), size)
  return isSplit ? joinBytes(pixels) : pixels
}

/** The stored pixels of `entry`; color is RGB. `onRead` gets their size in the file. */
export async function readPixels(
  file: Blob,
  entry: CziBlock,
  onRead?: (bytes: number) => void,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const { bytes } = PIXELS[entry.pixelType]
  const width = entry.dims.X.stored
  const height = entry.dims.Y.stored
  const size = width * height * bytes
  const sizes = await readSegment(file, entry.position, 'ZISRAWSUBBLOCK', 48)
  const metadata = sizes.getInt32(0, true)
  const length = Number(sizes.getBigInt64(8, true))
  const inner = 32 + 20 * sizes.getInt32(44, true)
  const from =
    entry.position + SEGMENT_HEADER + 16 + Math.max(240, inner) + metadata
  signal?.throwIfAborted()
  const data = new Uint8Array(await readBytes(file, from, length))
  onRead?.(length)
  signal?.throwIfAborted()
  const pixels =
    entry.compression === JPEG_XR &&
    (data.length !== size || startsWith(data, JPEG_XR_MAGIC))
      ? await decodeJxr({
          data,
          width,
          height,
          channels: bytes === 3 ? 3 : 1,
          bits: bytes === 2 ? 16 : 8,
        })
      : await decodeBlock(data, entry.compression, size, bytes)
  if (bytes === 3)
    for (let i = 0; i < size; i += 3) {
      const blue = pixels[i]
      pixels[i] = pixels[i + 2]
      pixels[i + 2] = blue
    }
  return pixels.buffer.byteLength === size
    ? pixels.buffer
    : pixels.slice().buffer
}

/** Refuses what `readPixels` cannot read. */
export function checkEntry(entry: CziBlock) {
  if (!PIXELS[entry.pixelType])
    throw new Error(`CZI: pixel type ${entry.pixelType} is not supported`)
  if (entry.compression === JPEG_XR && PIXELS[entry.pixelType].bytes === 4)
    throw new Error('CZI: 32-bit JPEG XR pixels are not supported')
  if (![RAW, JPEG_XR, ZSTD, ZSTD_HEADER].includes(entry.compression))
    throw new Error(`CZI: compression ${entry.compression} is not supported`)
}

const start = (entry: CziBlock, dim: string) => entry.dims[dim]?.start ?? 0
const isReduced = ({ dims: { X, Y } }: CziBlock) =>
  X.stored !== X.size || Y.stored !== Y.size
const placeOf = (entry: CziBlock) =>
  ['T', 'C', 'Z'].map((dim) => start(entry, dim)).join()

/** Micrometers per pixel in x, y and z; 0 or NaN when not recorded. */
export const spacingUm = (metadata: XmlNode | undefined) =>
  ['X', 'Y', 'Z'].map((axis) => {
    const distance = nodesAt(
      metadata,
      ...['ImageDocument', 'Metadata', 'Scaling', 'Items', 'Distance'],
    ).find((n) => n.attributes.Id === axis)
    return Number(textAt(distance, 'Value')) * 1e6 // meters
  })

/** The recorded name and color of channel `c`. */
export function channelLabel(metadata: XmlNode | undefined, c: number) {
  const document = nodesAt(metadata, 'ImageDocument', 'Metadata')[0]
  const recorded = nodesAt(
    document,
    ...['Information', 'Image', 'Dimensions', 'Channels', 'Channel'],
  )[c]
  const shown = nodesAt(document, 'DisplaySetting', 'Channels', 'Channel')
  const id = recorded?.attributes.Id
  const display = id ? shown.find((n) => n.attributes.Id === id) : shown[c]
  const color = textAt(recorded, 'Color') || textAt(display, 'Color')
  // #AARRGGBB or #RRGGBB
  const rgb = Number.parseInt(color.slice(-6), 16)
  return {
    name:
      display?.attributes.Name ||
      recorded?.attributes.Name ||
      `Channel ${c + 1}`,
    color: Number.isNaN(rgb)
      ? null
      : ([rgb >> 16, (rgb >> 8) & 255, rgb & 255] as [number, number, number]),
  }
}

function openScene(
  file: Blob,
  entries: CziBlock[],
  name: string,
  metadata: XmlNode | undefined,
): MicroscopyImage {
  const planes = new Map<string, CziBlock>()
  for (const entry of entries.filter((e) => !isReduced(e))) {
    checkEntry(entry)
    const { X, Y } = entry.dims
    const first = planes.values().next().value ?? entry
    if (
      ['X', 'Y'].some(
        (dim) =>
          start(first, dim) !== start(entry, dim) ||
          first.dims[dim].size !== { X, Y }[dim]?.size,
      )
    )
      throw new Error(
        `CZI: ${name || 'the image'} is a mosaic or has shifted planes, not supported`,
      )
    for (const [dim, { size, start: at }] of Object.entries(entry.dims))
      if (!'XYSM'.includes(dim)) {
        if (size !== 1) throw new Error(`CZI: a block spans ${size} in ${dim}`)
        if (!'TCZ'.includes(dim) && at !== start(first, dim))
          throw new Error(`CZI: dimension ${dim} is not supported`)
      }
    planes.set(placeOf(entry), entry)
  }
  if (!entries.length) throw new Error('CZI: the file holds no image')
  // Some writers do not mark the thumbnails they add.
  if (!planes.size || entries.some((e) => !planes.has(placeOf(e))))
    throw new Error('CZI: planes stored at a reduced size are not supported')

  const list = [...planes.values()]
  const { X, Y } = list[0].dims
  const channelIds = distinct(list.map((e) => start(e, 'C')))
  const types = new Map<number, number>()
  for (const entry of list) {
    const c = start(entry, 'C')
    if ((types.get(c) ?? entry.pixelType) !== entry.pixelType)
      throw new Error('CZI: a channel changes pixel type')
    types.set(c, entry.pixelType)
  }

  const channels = channelIds.map((c) => ({
    ...channelLabel(metadata, c),
    datatypeCode: PIXELS[types.get(c) ?? 0].code,
  }))

  const [sx, sy, sz] = spacingUm(metadata)
  return stackOf(
    list.map(
      (entry): Plane => ({
        t: start(entry, 'T'),
        c: channelIds.indexOf(start(entry, 'C')),
        z: start(entry, 'Z'),
        read: (signal) => readPixels(file, entry, undefined, signal),
      }),
    ),
    {
      name,
      size: [X.size, Y.size],
      spacingUm: sx > 0 && sy > 0 ? [sx, sy, sz > 0 ? sz : sx] : null,
      channels,
    },
  )
}

export interface CziFile {
  /** `name` is empty in a file of one scene. */
  scenes: { name: string; entries: CziBlock[] }[]
  metadata: XmlNode | undefined
  filePart: number
  /** Tiles in the whole mosaic, when this file holds only some. */
  partOf?: number
}

/** `file`, whole or part of a mosaic. */
export async function readCziPart(file: Blob): Promise<CziFile> {
  const header = await readSegment(file, 0, 'ZISRAWFILE', 80)
  const filePart = header.getInt32(48, true)
  const directoryAt = Number(header.getBigInt64(52, true))
  const metadataAt = Number(header.getBigInt64(60, true))
  if (!directoryAt)
    throw new Error('CZI: no subblock directory, the file is incomplete')
  const [directory, metadata] = await Promise.all([
    readSegment(file, directoryAt, 'ZISRAWDIRECTORY'),
    metadataAt
      ? readSegment(file, metadataAt, 'ZISRAWMETADATA').then((segment) =>
          parseXml(
            new TextDecoder().decode(
              new Uint8Array(segment.buffer, 256, segment.getInt32(0, true)),
            ),
          ),
        )
      : undefined,
  ])
  const entries = readEntries(file, directory)
  if (entries.some((e) => e.filePart && e.filePart !== filePart))
    throw new Error('CZI: images split over several files are not supported')

  // -1: in every scene.
  const sceneOf = ({ dims: { S } }: CziBlock) =>
    S && S.start >= 0 ? S.start : undefined
  const scenes = distinct(
    entries.map(sceneOf).filter((scene) => scene !== undefined),
  )
  // ZEN may save each tile of a mosaic as a file of its own, still part 0.
  const [image] = nodesAt(
    metadata,
    ...['ImageDocument', 'Metadata', 'Information', 'Image'],
  )
  const sizeM = Number(textAt(image, 'SizeM'))
  const held = mosaicTiles(entries).size
  const named = nodesNamed(metadata, 'Scene')
  return {
    scenes: (scenes.length ? scenes : [undefined]).map((scene) => ({
      name:
        scenes.length > 1
          ? named.find((n) => n.attributes.Index === `${scene}`)?.attributes
              .Name || `Scene ${(scene ?? 0) + 1}`
          : '',
      entries: entries.filter((e) => (sceneOf(e) ?? scene) === scene),
    })),
    metadata,
    filePart,
    ...(scenes.length < 2 && held && sizeM > held && { partOf: sizeM }),
  }
}

/** The numbers of the mosaic tiles in `entries`. */
const mosaicTiles = (entries: CziBlock[]) =>
  new Set(entries.flatMap(({ dims: { M } }) => M?.start ?? []))

/** Refuses a file that holds only part of a mosaic. */
export function checkWhole({ scenes, partOf }: CziFile) {
  if (partOf)
    throw new Error(
      `CZI: the file holds ${mosaicTiles(scenes[0].entries).size} of ${partOf} mosaic tiles, not supported`,
    )
}

/** What the files of one mosaic share, by the name a mismatch is given. */
const traits = ({ scenes, metadata, filePart, partOf }: CziFile) => {
  const { entries } = scenes[0]
  const each = (of: (entry: CziBlock) => number) =>
    distinct(entries.map(of)).join()
  const document = ['ImageDocument', 'Metadata', 'Information', 'Document']
  return {
    'number of mosaic tiles': partOf,
    'file part': filePart,
    scene: each((e) => start(e, 'S')),
    'pixel type': each((e) => e.pixelType),
    calibration: spacingUm(metadata).join(),
    'recording time': textAt(nodesAt(metadata, ...document)[0], 'CreationDate'),
  }
}

/** The mosaic that ZEN saved as `parts`; throws what is missing or amiss. */
export function joinParts(parts: { name: string; czi: CziFile }[]): CziFile {
  const [first] = parts
  const shared = Object.entries(traits(first.czi))
  const holders = new Map<number, string>()
  const blocks: CziBlock[][] = []
  for (const { name, czi } of parts) {
    const own = new Map(Object.entries(traits(czi)))
    for (const [trait, value] of shared)
      if (own.get(trait) !== value)
        throw new Error(
          `CZI: ${first.name} and ${name} differ in ${trait}, so they are not one mosaic`,
        )
    // A file's own pyramid may stop at another level than its siblings'.
    const full = czi.scenes[0].entries.filter(
      (e) => !e.isPyramid && !isReduced(e),
    )
    blocks.push(full)
    for (const m of mosaicTiles(full)) {
      const other = holders.get(m)
      if (other)
        throw new Error(
          `CZI: ${other} and ${name} both hold mosaic tile M=${m}`,
        )
      holders.set(m, name)
    }
  }
  const { partOf = 0, metadata, filePart } = first.czi
  const missing: number[] = []
  // SizeM is as the file claims: a few gaps are enough to name.
  for (let m = 0; m < partOf && missing.length < 5; m++)
    if (!holders.has(m)) missing.push(m)
  if (missing.length || holders.size !== partOf)
    throw new Error(
      `CZI: ${parts.length} files hold ${holders.size} of ${partOf} mosaic tiles${missing.length ? `, missing M=${missing.join(', ')}` : ''}`,
    )
  return { scenes: [{ name: '', entries: blocks.flat() }], metadata, filePart }
}

/** A whole `file`. Published nv-ext-tile versions import this and `readPixels`. */
export async function readCzi(file: Blob): Promise<CziFile> {
  const czi = await readCziPart(file)
  checkWhole(czi)
  return czi
}

export async function openCzi(file: Blob): Promise<MicroscopyImage[]> {
  const { scenes, metadata } = await readCzi(file)
  return openEach(scenes, ({ name, entries }) => [
    openScene(
      file,
      entries.filter((e) => !e.isPyramid),
      name,
      metadata,
    ),
  ])
}
