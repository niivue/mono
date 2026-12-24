/**
 * Nikon ND2, versions 2.0 to 3.0: raw or zlib frames of one position, time
 * point and slice, every channel interleaved. Layout from Python `nd2` (BSD-3).
 */
import {
  getTypedArrayConstructor,
  NiiDataType,
  type TypedVoxelArray,
} from '@niivue/niivue'
import {
  branches,
  type ClxTree,
  get,
  getNumber,
  getTree,
  isTree,
  parseClx,
} from './clx'
import { readBytes } from './stack'
import type { MicroscopyImage } from './volumes'

const CHUNK_MAGIC = 0x0abeceda
const JP2_MAGIC = 0x0c000000
const MAP_SIGNATURE = 'ND2 CHUNK MAP SIGNATURE 0000001!'
const ascii = new TextDecoder('latin1')

// Metadata is kilobytes in practice; the cap only stops a decompression bomb.
const METADATA_LIMIT = 64 * 2 ** 20

/** Inflate zlib, refusing output past `limit` bytes before it is all in memory. */
async function inflate(
  data: ArrayBuffer,
  limit: number,
  tooLarge: string,
): Promise<ArrayBuffer> {
  const reader = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader()
  const parts: Uint8Array<ArrayBuffer>[] = []
  for (let size = 0; ; ) {
    const { done, value } = await reader.read()
    if (done) return new Blob(parts).arrayBuffer()
    size += value.length
    if (size > limit) {
      await reader.cancel()
      throw new Error(tooLarge)
    }
    parts.push(value)
  }
}

/** The bytes of the chunk at `offset`, past its header and name. */
async function readChunk(
  file: Blob,
  offset: number,
  skip = 0,
  length?: number,
) {
  const header = new DataView(await readBytes(file, offset, 16))
  if (header.getUint32(0, true) !== CHUNK_MAGIC)
    throw new Error('ND2: damaged chunk')
  const from = offset + 16 + header.getUint32(4, true) + skip
  const held = Number(header.getBigUint64(8, true)) - skip
  if (held < (length ?? 0)) throw new Error('ND2: a frame is cut short')
  return readBytes(file, from, length ?? held)
}

/** Where each chunk starts: frames by number, the rest by name. */
async function readChunkMap(file: Blob) {
  const footer = await readBytes(file, Math.max(0, file.size - 40), 40)
  if (ascii.decode(new Uint8Array(footer, 0, 32)) !== MAP_SIGNATURE)
    throw new Error('ND2: no chunk map, the file is incomplete')
  const at = Number(new DataView(footer).getBigUint64(32, true))
  const bytes = new Uint8Array(await readChunk(file, at))
  const view = new DataView(bytes.buffer)
  const frames = new Map<number, number>()
  const named = new Map<string, number>()
  for (let from = 0; ; ) {
    const end = bytes.indexOf(0x21, from) // '!'
    const name = ascii.decode(bytes.subarray(from, end))
    if (end < 0 || end + 17 > bytes.length || `${name}!` === MAP_SIGNATURE)
      return { frames, named }
    const offset = Number(view.getBigUint64(end + 1, true))
    if (name.startsWith('ImageDataSeq|'))
      frames.set(Number(name.slice(13)), offset)
    else named.set(name, offset)
    from = end + 17
  }
}

interface Loop {
  axis: 'position' | 'time' | 'z'
  count: number
  /** Frames between neighbours on this axis. */
  stride: number
  parameters: ClxTree
  isValid: (index: number) => boolean
}

const TIME = 1
const POSITION = 2
const Z_STACK = 4
const SPECTRUM = 6
const UNEVEN_TIME = 8

function validity(list: ReturnType<typeof get>): Loop['isValid'] {
  if (list instanceof Uint8Array && list.length) return (i) => !!list[i]
  if (isTree(list) && list.length) return (i) => !!list[i]?.[1]
  return () => true
}

/** One level of the experiment. No axis: a spectrum, whose planes are channels. */
function readLoop(level: ClxTree): Omit<Loop, 'stride'> | { count: number } {
  const type = getNumber(level, 'eType')
  const listed = getTree(level, 'uLoopPars') ?? []
  // 2.x wraps them in a list of one.
  const parameters = getTree(listed, '') ?? listed
  const count = getNumber(parameters, 'uiCount')
  const isValid = () => true
  if (type === TIME) return { axis: 'time', count, parameters, isValid }
  if (type === Z_STACK) return { axis: 'z', count, parameters, isValid }
  if (type === SPECTRUM) return { count }
  if (type === POSITION) {
    const isValid = validity(get(level, 'pItemValid'))
    const used = pointNames(parameters).filter((_, i) => isValid(i))
    return { axis: 'position', count: used.length, parameters, isValid }
  }
  if (type === UNEVEN_TIME) {
    const isRun = validity(get(parameters, 'pPeriodValid'))
    const count = branches(getTree(parameters, 'pPeriod'))
      .filter((_, i) => isRun(i))
      .reduce((sum, period) => sum + getNumber(period, 'uiCount'), 0)
    return { axis: 'time', count, parameters, isValid }
  }
  throw new Error(`ND2: loop type ${type} is not supported`)
}

/** The levels inside `level`: one, or one per channel. */
function innerLevels(level: ClxTree): ClxTree[] {
  const inner = branches(getTree(level, 'ppNextLevelEx'))
  if (inner.length) return inner
  // Some uneven times hold them in their first period.
  const listed = getTree(level, 'uLoopPars')
  const periods = getTree(getTree(listed, '') ?? listed, 'pSubLoops')
  return branches(getTree(branches(periods)[0], 'ppNextLevelEx')).map(
    (wrapped) => getTree(wrapped, 'SLxExperiment') ?? wrapped,
  )
}

/** The nested loops of the experiment, outermost first. */
function readLoops(experiment: ClxTree): Loop[] {
  const loops: Loop[] = []
  // Some JPEG 2000 files list the levels side by side: LoopNo00, LoopNo01.
  const flat = experiment
    .filter(([name]) => name.startsWith('LoopNo'))
    .map(([, level]) => level)
    .filter(isTree)
  const first = flat.shift() ?? getTree(experiment, 'vMetadata') ?? experiment
  for (let levels = first.length ? [first] : []; levels.length; ) {
    // A channel can skip slices the others record: the longest loop counts.
    const [longest] = levels
      .map((level) => ({ level, loop: readLoop(level) }))
      .sort((a, b) => b.loop.count - a.loop.count)
    const { level, loop } = longest
    if ('axis' in loop) {
      if (!loop.count) break
      if (loops.some(({ axis }) => axis === loop.axis))
        throw new Error(`ND2: two ${loop.axis} loops are not supported`)
      loops.push({ ...loop, stride: 1 })
    }
    const next = flat.shift()
    levels = next ? [next] : innerLevels(level)
  }
  let stride = 1
  for (const loop of [...loops].reverse()) {
    loop.stride = stride
    stride *= loop.count
  }
  return loops
}

/** One name per stage position, empty where the file gives none. */
function pointNames(parameters: ClxTree): string[] {
  const points = getTree(parameters, 'Points')
  const nameOf = (value: unknown) => (typeof value === 'string' ? value : '')
  if (points)
    return branches(points).map((point) =>
      nameOf(get(point, 'dPosName') || get(point, 'pPosName')),
    )
  // 2.x: a list per property.
  const names = getTree(parameters, 'pPosName')
  return (getTree(parameters, 'dPosX') ?? []).map((_, i) =>
    nameOf(names?.[i]?.[1]),
  )
}

export interface Channel {
  name: string
  color: [number, number, number]
  /** Samples per pixel: 1, or 3 for color. */
  samples: number
  /** Samples of the channels before it. */
  first: number
}

export function readChannels(picture: ClxTree, samples: number): Channel[] {
  const planes = getTree(picture, 'sPicturePlanes')
  const count = getNumber(planes, 'uiCount') || 1
  const mismatch = new Error(
    `ND2: ${count} channels in ${samples} samples per pixel`,
  )
  if (count > samples) throw mismatch
  const described = branches(
    getTree(planes, 'sPlaneNew') ?? getTree(planes, 'sPlane'),
  )
  let first = 0
  const channels = Array.from({ length: count }, (_, i): Channel => {
    const plane = described[i]
    const name = get(plane, 'sDescription')
    const color = getNumber(plane, 'uiColor')
    const channel = {
      name: typeof name === 'string' && name ? name : `Channel ${i + 1}`,
      color: [color & 255, (color >> 8) & 255, (color >> 16) & 255] as [
        number,
        number,
        number,
      ],
      samples: getNumber(plane, 'uiCompCount') || samples / count,
      first,
    }
    first += channel.samples
    return channel
  })
  if (
    first !== samples ||
    channels.some((c) => c.samples !== 1 && c.samples !== 3)
  )
    throw mismatch
  return channels
}

const ARRAYS = {
  8: { make: Uint8Array, code: NiiDataType.DT_UINT8 },
  16: { make: Uint16Array, code: NiiDataType.DT_UINT16 },
  32: { make: Float32Array, code: NiiDataType.DT_FLOAT32 },
}

/** The frames of a file: every channel of one position, time point and slice. */
export interface FrameStore {
  size: [number, number]
  /** Of a single sample. */
  datatypeCode: number
  count: number
  has(index: number): boolean
  /** Put the pixels of each of `wanted` in `out`, as its nth slice, color as RGB. */
  read(
    index: number,
    wanted: Channel[],
    out: TypedVoxelArray[],
    slice: number,
  ): Promise<void>
}

/** One image per stage position, from the metadata every version shares. */
export function imagesOf(
  experiment: ClxTree,
  picture: ClxTree,
  channels: Channel[],
  frames: FrameStore,
): MicroscopyImage[] {
  const [width, height] = frames.size
  if (
    frames.datatypeCode !== NiiDataType.DT_UINT8 &&
    channels.some((c) => c.samples === 3)
  )
    throw new Error('ND2: only 8-bit color is supported')
  const loops = readLoops(experiment)
  const loopOf = (axis: Loop['axis']) => loops.find((l) => l.axis === axis)
  const position = loopOf('position')
  const time = loopOf('time')
  const z = loopOf('z')
  const depth = z?.count ?? 1

  const pixel = getNumber(picture, 'dCalibration')
  const isCalibrated = get(picture, 'bCalibrated') === true && pixel > 0
  let step = Math.abs(getNumber(z?.parameters, 'dZStep'))
  if (!step && depth > 1)
    step =
      Math.abs(
        getNumber(z?.parameters, 'dZHigh') - getNumber(z?.parameters, 'dZLow'),
      ) /
      (depth - 1)

  const names = position
    ? pointNames(position.parameters).filter((_, i) => position.isValid(i))
    : ['']
  const indexOf = (p: number, t: number, slice: number) =>
    p * (position?.stride ?? 0) +
    t * (time?.stride ?? 0) +
    slice * (z?.stride ?? 0)
  // A recording stopped early states more time points than it holds whole.
  const heldTimes = (p: number) => {
    let count = Math.min(time?.count ?? 1, frames.count)
    while (count > 0 && !frames.has(indexOf(p, count - 1, depth - 1))) count--
    return count
  }
  const images = names.map(
    (name, p): MicroscopyImage => ({
      name: name || (names.length > 1 ? `Position ${p + 1}` : ''),
      dims: [width, height, depth],
      spacingUm: isCalibrated ? [pixel, pixel, step || pixel] : null,
      timepoints: heldTimes(p),
      channels: channels.map((c) => ({
        name: c.name,
        color: c.color,
        datatypeCode:
          c.samples === 3 ? NiiDataType.DT_RGB24 : frames.datatypeCode,
      })),
      async read(t, wanted, signal) {
        const indices = Array.from({ length: depth }, (_, slice) =>
          indexOf(p, t, slice),
        )
        if (!indices.every(frames.has))
          throw new Error(`ND2: time point ${t} is incomplete`)
        const make = getTypedArrayConstructor(frames.datatypeCode) ?? Uint8Array
        const chosen = wanted.map((c) => channels[c])
        const out = chosen.map(
          (c): TypedVoxelArray => new make(width * height * depth * c.samples),
        )
        for (const [slice, index] of indices.entries()) {
          signal?.throwIfAborted()
          await frames.read(index, chosen, out, slice)
        }
        return out
      },
    }),
  )
  const held = images.filter((image) => image.timepoints > 0)
  if (!held.length) throw new Error('ND2: no complete time point')
  return held
}

export async function openNd2(file: Blob): Promise<MicroscopyImage[]> {
  const magic = new DataView(await readBytes(file, 0, 4)).getUint32(0, true)
  if (magic === JP2_MAGIC)
    return (await import('./nd2Jpeg2000')).openOldNd2(file)
  if (magic !== CHUNK_MAGIC) throw new Error('ND2: not an ND2 file')

  const { frames, named } = await readChunkMap(file)
  // 3.x names end in LV and hold the binary form.
  const metadata = async (name: string, suffix = '') => {
    const offset = named.get(`${name}LV${suffix}`) ?? named.get(name + suffix)
    if (offset === undefined) return []
    const bytes = new Uint8Array(await readChunk(file, offset))
    // 'L': a header of 12 bytes, then zlib.
    return parseClx(
      bytes[0] === 0x4c
        ? new Uint8Array(
            await inflate(
              bytes.slice(12).buffer,
              METADATA_LIMIT,
              'ND2: metadata too large',
            ),
          )
        : bytes,
    )
  }
  const [attributes, experiment, picture] = await Promise.all([
    metadata('ImageAttributes'),
    metadata('ImageMetadata'),
    metadata('ImageMetadataSeq', '|0'),
  ])

  const width = getNumber(attributes, 'uiWidth')
  const height = getNumber(attributes, 'uiHeight')
  const samples = getNumber(attributes, 'uiComp')
  const bits = getNumber(attributes, 'uiBpcInMemory')
  if (!width || !height || !samples)
    throw new Error('ND2: the image size is missing')
  if (bits !== 8 && bits !== 16 && bits !== 32)
    throw new Error(`ND2: ${bits}-bit samples are not supported`)
  const compression = get(attributes, 'eCompression')
  if (compression === 1)
    throw new Error('ND2: lossy compression is not supported')
  const isZlib = compression === 0
  const { make, code } = ARRAYS[bits]
  const channels = readChannels(picture, samples)
  // Rows can be padded.
  const rowSamples =
    (getNumber(attributes, 'uiWidthBytes') * 8) / bits || width * samples
  if (rowSamples < width * samples || rowSamples % 1)
    throw new Error('ND2: the row size does not fit the width')
  const frameBytes = (rowSamples * height * bits) / 8

  return imagesOf(experiment, picture, channels, {
    size: [width, height],
    datatypeCode: code,
    count: frames.size,
    has: (index) => frames.has(index),
    async read(index, wanted, out, slice) {
      // The 8 bytes before the pixels are the time of the frame.
      const offset = frames.get(index) ?? 0
      const frame = new make(
        isZlib
          ? await inflate(
              await readChunk(file, offset, 8),
              frameBytes,
              'ND2: a frame is larger than its image',
            )
          : await readChunk(file, offset, 8, frameBytes),
      )
      if (frame.byteLength < frameBytes)
        throw new Error('ND2: a frame is cut short')
      for (const [i, { samples: size, first }] of wanted.entries()) {
        const copy = size === 3 ? copyBgr : samples === 1 ? copyRows : copyOne
        const at = slice * width * height * size
        copy(frame, first, samples, rowSamples, out[i], at, width, height)
      }
    },
  })
}

type Copy = (
  from: TypedVoxelArray,
  first: number,
  step: number,
  row: number,
  to: TypedVoxelArray,
  at: number,
  width: number,
  height: number,
) => void

const copyRows: Copy = (from, _first, _step, row, to, at, width, height) => {
  for (let y = 0; y < height; y++)
    to.set(from.subarray(y * row, y * row + width), at + y * width)
}

const copyOne: Copy = (from, first, step, row, to, at, width, height) => {
  for (let y = 0, o = at; y < height; y++)
    for (let x = 0, i = y * row + first; x < width; x++, i += step)
      to[o++] = from[i]
}

const copyBgr: Copy = (from, first, step, row, to, at, width, height) => {
  for (let y = 0, o = at; y < height; y++)
    for (let x = 0, i = y * row + first; x < width; x++, i += step, o += 3) {
      to[o] = from[i + 2]
      to[o + 1] = from[i + 1]
      to[o + 2] = from[i]
    }
}
