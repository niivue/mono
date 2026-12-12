/**
 * Gatan DigitalMicrograph images, DM3 and DM4: a tree of tags, big-endian in
 * structure, with values in the byte order the header states.
 */
import { getBitsPerVoxel, NiiDataType } from '@niivue/niivue'
import { type EmImage, readVoxels, type Vec3 } from './emImage'

interface TagArray {
  type: number
  offset: number
  count: number
}
type TagValue = TagGroup | TagArray | number
interface TagGroup {
  [name: string]: TagValue | undefined
}

const MAX_DEPTH = 64
const GROUP = 20
const STRUCT = 15
const STRING = 18
const ARRAY = 20
const SCALARS = {
  2: [2, 'getInt16'],
  3: [4, 'getInt32'],
  4: [2, 'getUint16'], // also UTF-16 text
  5: [4, 'getUint32'],
  6: [4, 'getFloat32'],
  7: [8, 'getFloat64'],
  8: [1, 'getUint8'], // boolean
  9: [1, 'getUint8'], // character
  10: [1, 'getUint8'],
  11: [8, 'getBigInt64'],
  12: [8, 'getBigUint64'],
} as const
const scalarOf = (type: number) => SCALARS[type as keyof typeof SCALARS]

interface DmFile {
  root: TagGroup
  isLittleEndian: boolean
}

/** Every tag, with array data left in place and located. */
function readTags(view: DataView): DmFile {
  const version = view.getUint32(0)
  if (version !== 3 && version !== 4)
    throw new Error('Not a Gatan DM3 or DM4 file')
  const isDm4 = version === 4
  const isLittleEndian = view.getUint32(isDm4 ? 12 : 8) === 1
  let at = isDm4 ? 16 : 12

  // Sizes and counts are 8 bytes in DM4 and 4 in DM3.
  const size = (): number => {
    const value = isDm4 ? Number(view.getBigUint64(at)) : view.getUint32(at)
    at += isDm4 ? 8 : 4
    return value
  }
  const skip = (bytes: number): void => {
    at += bytes
    if (!(at <= view.byteLength)) throw new RangeError('past the end')
  }
  const scalar = (type: number): number => {
    const start = at
    const known = scalarOf(type)
    if (!known) throw new Error(`DM file has an unknown value type ${type}`)
    skip(known[0])
    return Number(view[known[1]](start, isLittleEndian))
  }
  const structBytes = (): number => {
    size() // name length, always 0
    const fields = size()
    let bytes = 0
    for (let i = 0; i < fields; i++) {
      size()
      bytes += scalarOf(size())?.[0] ?? Number.NaN
    }
    return bytes
  }
  const value = (): number | TagArray => {
    skip(4) // "%%%%"
    size() // length of the description that follows
    const type = size()
    if (type === STRUCT || type === STRING) {
      const count = type === STRUCT ? structBytes() : size() * 2
      const offset = at
      skip(count)
      return { type, offset, count }
    }
    if (type !== ARRAY) return scalar(type)
    const element = size()
    const bytes = element === STRUCT ? structBytes() : scalarOf(element)?.[0]
    const count = size()
    const offset = at
    skip(bytes * count)
    return { type: element, offset, count }
  }
  const group = (depth: number): TagGroup => {
    if (depth > MAX_DEPTH) throw new Error('DM file nests its tags too deeply')
    const tags: TagGroup = Object.create(null)
    skip(2) // sorted, open
    const count = size()
    for (let i = 0; i < count; i++) {
      const kind = view.getUint8(at)
      const nameBytes = view.getUint16(at + 1)
      at += 3
      const start = at
      skip(nameBytes)
      const name = nameBytes
        ? String.fromCharCode(...new Uint8Array(view.buffer, start, nameBytes))
        : String(i)
      if (isDm4) size() // length of the tag
      tags[name] = kind === GROUP ? group(depth + 1) : value()
    }
    return tags
  }
  return { root: group(0), isLittleEndian }
}

const isArray = (v: TagValue | undefined): v is TagArray =>
  typeof v === 'object' && typeof (v as TagArray).offset === 'number'

/** The group at `path`, or an empty one. */
function groupAt(group: TagGroup, ...path: string[]): TagGroup {
  let g: TagGroup = group
  for (const name of path) {
    const next = g[name]
    if (typeof next !== 'object' || isArray(next)) return {}
    g = next
  }
  return g
}

const numberAt = (group: TagGroup, name: string): number | undefined => {
  const v = group[name]
  return typeof v === 'number' ? v : undefined
}

function textAt(file: DmFile, view: DataView, group: TagGroup, name: string) {
  const v = group[name]
  if (!isArray(v) || (v.type !== 4 && v.type !== STRING)) return ''
  const bytes = new Uint8Array(
    view.buffer,
    v.offset,
    v.type === STRING ? v.count : v.count * 2,
  )
  return new TextDecoder(file.isLittleEndian ? 'utf-16le' : 'utf-16be').decode(
    bytes,
  )
}

const MICROMETRES: Record<string, number> = {
  pm: 1e-6,
  A: 1e-4,
  Å: 1e-4, // the letter
  Å: 1e-4, // the angstrom sign
  nm: 1e-3,
  um: 1,
  µm: 1, // the micro sign
  μm: 1, // Greek mu
  mm: 1e3,
  cm: 1e4,
  m: 1e6,
}

/** DigitalMicrograph's own image type codes. */
const IMAGE_TYPES: Record<number, number> = {
  1: NiiDataType.DT_INT16,
  2: NiiDataType.DT_FLOAT32,
  6: NiiDataType.DT_UINT8,
  7: NiiDataType.DT_INT32,
  9: NiiDataType.DT_INT8,
  10: NiiDataType.DT_UINT16,
  11: NiiDataType.DT_UINT32,
  12: NiiDataType.DT_FLOAT64,
  14: NiiDataType.DT_UINT8,
}

interface Axis {
  length: number
  /** Micrometres per pixel; undefined when the unit is not a length. */
  scaleUm?: number
  /** The pixel at position zero. */
  origin: number
  unit: string
}

interface Candidate {
  type: number
  axes: Axis[]
  data: TagArray
  imageData: TagGroup
  format: string
}

function candidates(file: DmFile, view: DataView): Candidate[] {
  const { root } = file
  const thumbnails = new Set(
    Object.values(groupAt(root, 'Thumbnails')).map((t) =>
      typeof t === 'object' && !isArray(t) ? numberAt(t, 'ImageIndex') : -1,
    ),
  )
  const list = groupAt(root, 'ImageList')
  const found: Candidate[] = []
  Object.keys(list).forEach((key, index) => {
    if (thumbnails.has(index)) return
    const image = groupAt(list, key)
    const imageData = groupAt(image, 'ImageData')
    const data = imageData.Data
    if (!isArray(data)) return
    const axes = Object.values(groupAt(imageData, 'Dimensions')).map(
      (length, i): Axis => {
        const c = groupAt(imageData, 'Calibrations', 'Dimension', String(i))
        const unit = textAt(file, view, c, 'Units').trim()
        const scale = numberAt(c, 'Scale')
        const scaleUm = scale ? scale * MICROMETRES[unit] : Number.NaN
        return {
          length: typeof length === 'number' ? length : 0,
          scaleUm: Number.isFinite(scaleUm) ? scaleUm : undefined,
          origin: numberAt(c, 'Origin') ?? 0,
          unit,
        }
      },
    )
    found.push({
      type: numberAt(imageData, 'DataType') ?? 0,
      axes,
      data,
      imageData,
      format: textAt(
        file,
        view,
        groupAt(image, 'ImageTags', 'Meta Data'),
        'Format',
      ),
    })
  })
  return found
}

const isSpectral = ({ axes, format }: Candidate): boolean =>
  format.startsWith('Spectrum') || axes.some((a) => /^k?eV$/.test(a.unit))

function decode(buffer: ArrayBuffer): [DmFile, Candidate[]] {
  const view = new DataView(buffer)
  try {
    const file = readTags(view)
    const found = candidates(file, view)
    const images = found.filter((image) => !isSpectral(image))
    if (found.length > 0 && images.length === 0)
      throw new Error('This DM file holds a spectrum, not an image')
    return [file, images]
  } catch (e) {
    if (e instanceof RangeError)
      throw new Error('DM file is truncated or damaged')
    throw e
  }
}

/** How many images a DM file holds, thumbnails and spectra aside. */
export function dmImageCount(buffer: ArrayBuffer): number {
  return decode(buffer)[1].length
}

/**
 * Decode image `index` of a DM3 or DM4 file, thumbnails and spectra aside. A third
 * dimension measured in a length is depth; any other is a series of images.
 */
export function readDm(buffer: ArrayBuffer, index = 0): EmImage {
  const [file, images] = decode(buffer)
  const image = images[index]
  if (!image) throw new Error(`DM file has no image ${index}`)
  const datatypeCode = IMAGE_TYPES[image.type]
  if (!datatypeCode)
    throw new Error(
      `DM image type ${image.type} (complex or RGB) is not supported`,
    )
  const { axes } = image
  if (axes.length < 2 || axes.length > 3)
    throw new Error(`DM images of ${axes.length} dimensions are not supported`)
  const dims = [0, 1, 2].map((i) => axes[i]?.length ?? 1) as Vec3
  const count = dims[0] * dims[1] * dims[2]
  const stored = image.data.count * (scalarOf(image.data.type)?.[0] ?? 0)
  if (!(count > 0) || (count * getBitsPerVoxel(datatypeCode)) / 8 > stored)
    throw new Error('DM file has less data than its dimensions need')
  const isSeries = axes.length === 3 && axes[2].scaleUm === undefined
  const isCalibrated =
    axes[0].scaleUm !== undefined && axes[1].scaleUm !== undefined
  const inPlane = axes[0].scaleUm ?? 1
  const signed = [0, 1, 2].map((i) =>
    isCalibrated ? (axes[i]?.scaleUm ?? inPlane) : 1,
  )
  // Row 0 is at the top, as in DigitalMicrograph: y and z turn together.
  const affine = signed.map((scale, i) => {
    const row = [0, 0, 0, 0]
    const step = i === 0 ? scale : -scale
    row[i] = step
    row[3] =
      isCalibrated && axes[i]?.scaleUm ? 0 - (axes[i].origin ?? 0) * step : 0
    return row
  })
  const brightness = groupAt(image.imageData, 'Calibrations', 'Brightness')
  const slope = numberAt(brightness, 'Scale') || 1
  return {
    dims,
    frames: isSeries && dims[2] > 1 ? dims[2] : undefined,
    spacingUm: signed.map(Math.abs) as Vec3,
    isCalibrated,
    affine,
    datatypeCode,
    voxels: readVoxels(
      buffer,
      image.data.offset,
      count,
      datatypeCode,
      file.isLittleEndian,
    ),
    slope,
    intercept: 0 - (numberAt(brightness, 'Origin') ?? 0) * slope,
  }
}
