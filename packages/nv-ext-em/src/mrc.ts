/**
 * MRC2014 and CCP4 maps, and the older files IMOD writes.
 * https://www.ccpem.ac.uk/mrc-format/mrc2014/
 * https://bio3d.colorado.edu/imod/doc/mrc_format.txt
 */
import {
  DT,
  type EmImage,
  type EmVoxels,
  typedVoxels,
  type Vec3,
} from './emImage'

/** What the third dimension of an MRC file means. The format cannot say. */
export type MrcKind = 'volume' | 'frames'

const HEADER_BYTES = 1024
const ANGSTROM_UM = 1e-4
const IMOD_STAMP = 1146047817

const BYTES_PER_VOXEL: Record<number, number> = {
  0: 1,
  1: 2,
  2: 4,
  6: 2,
  12: 2,
}
const REFUSED_MODES: Record<number, string> = {
  3: 'complex transforms',
  4: 'complex transforms',
  16: 'RGB images',
  101: '4-bit images',
}

interface MrcHeader {
  isLittleEndian: boolean
  /** Columns, rows and sections. */
  dims: Vec3
  mode: number
  dataOffset: number
  byteLength: number
  int: (offset: number) => number
  float: (offset: number) => number
}

function isPlausible(h: DataView, le: boolean): boolean {
  const dims = [0, 4, 8].map((o) => h.getInt32(o, le))
  const mode = h.getInt32(12, le)
  return (
    dims.every((n) => n > 0 && n < 1 << 20) &&
    (mode in BYTES_PER_VOXEL || mode in REFUSED_MODES)
  )
}

function parseHeader(bytes: Uint8Array): MrcHeader {
  if (bytes.byteLength < HEADER_BYTES)
    throw new Error('Not an MRC file: shorter than its 1024-byte header')
  const h = new DataView(bytes.buffer, bytes.byteOffset, HEADER_BYTES)
  // Try the order the machine stamp states, then the other: old files leave
  // the stamp empty, and some carry the wrong one.
  const stated = h.getUint8(212) !== 0x11
  const isLittleEndian = isPlausible(h, stated) ? stated : !stated
  if (!isPlausible(h, isLittleEndian))
    throw new Error('Not an MRC file: the header has no valid size and mode')
  const int = (offset: number) => h.getInt32(offset, isLittleEndian)
  const float = (offset: number) => h.getFloat32(offset, isLittleEndian)
  const mode = int(12)
  if (mode in REFUSED_MODES)
    throw new Error(
      `MRC mode ${mode} (${REFUSED_MODES[mode]}) is not supported`,
    )
  if (mode === 0 && int(152) === IMOD_STAMP && int(156) & 16)
    throw new Error('MRC 4-bit images are not supported')
  const dims: Vec3 = [int(0), int(4), int(8)]
  const extended = int(92)
  if (extended < 0) throw new Error('Not an MRC file: bad extended header size')
  const dataOffset = HEADER_BYTES + extended
  return {
    isLittleEndian,
    dims,
    mode,
    dataOffset,
    byteLength:
      dataOffset + dims[0] * dims[1] * dims[2] * BYTES_PER_VOXEL[mode],
    int,
    float,
  }
}

let halfToFloat: Float32Array | undefined

function decodeFloat16(half: Uint16Array): Float32Array {
  if (!halfToFloat) {
    halfToFloat = new Float32Array(65536)
    for (let i = 0; i < 65536; i++) {
      const exponent = (i >> 10) & 31
      const fraction = i & 1023
      const size =
        exponent === 0
          ? fraction * 2 ** -24
          : exponent === 31
            ? fraction
              ? Number.NaN
              : Number.POSITIVE_INFINITY
            : (1024 + fraction) * 2 ** (exponent - 25)
      halfToFloat[i] = i & 0x8000 ? -size : size
    }
  }
  const table = halfToFloat
  const out = new Float32Array(half.length)
  for (let i = 0; i < half.length; i++) out[i] = table[half[i]]
  return out
}

/** MRC2014 bytes are signed; IMOD's are unsigned unless its flag says so. */
function isSignedByte(h: MrcHeader): boolean {
  if (h.int(152) === IMOD_STAMP) return (h.int(156) & 1) === 1
  return !(h.float(76) >= 0 && h.float(80) > 127)
}

function readVoxels(
  h: MrcHeader,
  buffer: ArrayBuffer,
): { voxels: EmVoxels; datatypeCode: number } {
  const count = h.dims[0] * h.dims[1] * h.dims[2]
  const at = [buffer, h.dataOffset, count, h.isLittleEndian] as const
  switch (h.mode) {
    case 0:
      return isSignedByte(h)
        ? { voxels: typedVoxels(Int8Array, ...at), datatypeCode: DT.int8 }
        : { voxels: typedVoxels(Uint8Array, ...at), datatypeCode: DT.uint8 }
    case 1:
      return { voxels: typedVoxels(Int16Array, ...at), datatypeCode: DT.int16 }
    case 6:
      return {
        voxels: typedVoxels(Uint16Array, ...at),
        datatypeCode: DT.uint16,
      }
    case 12:
      return {
        voxels: decodeFloat16(typedVoxels(Uint16Array, ...at)),
        datatypeCode: DT.float32,
      }
    default:
      return {
        voxels: typedVoxels(Float32Array, ...at),
        datatypeCode: DT.float32,
      }
  }
}

/** World position, in angstroms, of the first voxel. */
function firstVoxel(h: MrcHeader, axes: Vec3, spacing: Vec3): Vec3 {
  let origin: Vec3 = [h.float(196), h.float(200), h.float(204)]
  // IMOD's own definition has the opposite sign, unless flagged or the file
  // claims the 2014 standard.
  if (
    h.int(152) === IMOD_STAMP &&
    !(h.int(156) & 4) &&
    !(h.int(108) >= 20140 && h.int(108) < 30000)
  )
    origin = origin.map((v) => 0 - v) as Vec3
  if (origin.some((v) => v !== 0) && origin.every(Number.isFinite))
    return origin
  const first: Vec3 = [0, 0, 0]
  axes.forEach((axis, i) => {
    first[axis] = h.int(16 + i * 4) * spacing[axis]
  })
  return first
}

/**
 * A window for a density map. Solvent fills most of one, so NiiVue's usual
 * percentile window renders it as a solid block. A map's peak lies far above
 * its mean; a tomogram's does not, and keeps the usual window.
 */
function densityWindow(h: MrcHeader): { calMin?: number; calMax?: number } {
  const [max, mean, rms] = [h.float(80), h.float(84), h.float(216)]
  if (h.mode !== 2 && h.mode !== 12) return {}
  if (!(rms > 0) || !(max - mean > 10 * rms)) return {}
  return { calMin: mean + 3 * rms, calMax: mean + 0.6 * (max - mean) }
}

/** Decode an uncompressed MRC file. `kind` says what its sections are. */
export function readMrc(
  buffer: ArrayBuffer,
  kind: MrcKind = 'volume',
): EmImage {
  const h = parseHeader(new Uint8Array(buffer))
  if (h.byteLength > buffer.byteLength)
    throw new Error(
      `MRC file is truncated: ${buffer.byteLength} of ${h.byteLength} bytes`,
    )
  const group = h.int(88)
  if (group > 400 && group <= 630)
    throw new Error(`MRC stacks of volumes (ISPG ${group}) are not supported`)
  // MAPC, MAPR and MAPS: the world axis columns, rows and sections run along.
  const stated = [h.int(64), h.int(68), h.int(72)].map((a) => a - 1)
  const axes: Vec3 = [0, 1, 2].every((a) => stated.includes(a))
    ? (stated as Vec3)
    : [0, 1, 2]
  if ([52, 56, 60].some((o) => h.float(o) !== 0 && h.float(o) !== 90))
    throw new Error('MRC maps with a skewed unit cell are not supported')
  const step = [0, 1, 2].map((a) => h.float(40 + a * 4) / h.int(28 + a * 4))
  const isStated = step.map((v) => v > 0 && Number.isFinite(v))
  // Stacks of images often state no section spacing: assume cubic voxels.
  const isCalibrated = isStated[axes[0]] && isStated[axes[1]]
  const unit = isCalibrated ? ANGSTROM_UM : 1
  const fallback = isCalibrated ? step[axes[0]] : 1
  const spacing = step.map((v, a) =>
    isCalibrated && isStated[a] ? v : fallback,
  ) as Vec3
  const first = firstVoxel(h, axes, spacing)
  const affine = first.map((v) => [0, 0, 0, v * unit])
  axes.forEach((axis, i) => {
    affine[axis][i] = spacing[axis] * unit
  })
  const isSeries = kind === 'frames' && h.dims[2] > 1
  return {
    dims: h.dims,
    frames: isSeries ? h.dims[2] : undefined,
    spacingUm: axes.map((axis) => spacing[axis] * unit) as Vec3,
    isCalibrated,
    affine,
    ...readVoxels(h, buffer),
    ...densityWindow(h),
  }
}

/** True when the header marks its sections as separate images, not a volume. */
export function isMrcImageStack(buffer: ArrayBuffer): boolean {
  const h = parseHeader(new Uint8Array(buffer))
  return h.int(88) === 0 && h.dims[2] > 1
}

/**
 * The file's bytes, inflated if gzipped. The header gives the size, so this
 * allocates once and stops there whatever the stream holds.
 */
export async function inflateMrc(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(buffer)
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return buffer
  const reader = new Blob([buffer])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
    .getReader()
  let out = new Uint8Array(HEADER_BYTES)
  let filled = 0
  let isSized = false
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    let chunk: Uint8Array = value
    if (!isSized) {
      const take = chunk.subarray(0, HEADER_BYTES - filled)
      out.set(take, filled)
      filled += take.length
      if (filled < HEADER_BYTES) continue
      const sized = new Uint8Array(parseHeader(out).byteLength)
      sized.set(out)
      out = sized
      isSized = true
      chunk = chunk.subarray(take.length)
    }
    const take = chunk.subarray(0, out.length - filled)
    out.set(take, filled)
    filled += take.length
    if (filled === out.length) {
      await reader.cancel()
      return out.buffer
    }
  }
  throw new Error(`MRC file is truncated: ${filled} of ${out.length} bytes`)
}
