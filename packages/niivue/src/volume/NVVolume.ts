import type { ColorTable } from '@/cmap/colorTable'
import { ByteStream } from '@/codecs/NVByteStream'
import { log } from '@/logger'
import { NiiDataType, NiiIntentCode } from '@/NVConstants'
import * as NVLoader from '@/NVLoader'
import type {
  MrsVolumeMeta,
  NIFTI1,
  NIFTI2,
  NVImage,
  TypedVoxelArray,
} from '@/NVTypes'
import { isComplexDatatype } from '@/signal/mrs'
import { isCifti, parseCifti } from './cifti'
import { isMrsiVolume, prepareMrsiVolume } from './mrsi'
import { volumeReaderModules } from './readers/_registry'
import * as afni from './readers/afni'
import * as mgh from './readers/mgh'
import * as nii from './readers/nii'
import {
  calculateWorldExtents,
  calMinMax,
  cloneNiftiHeader,
  complexRealPart,
  dimsForFrames,
  framesInImage,
  initVolumeGeometry,
  normalizeSpatialUnit,
  repairGeometry,
  resolveFrame4DCount,
  swapToNativeEndian,
  toTypedViewOrU8,
  transformFields,
} from './utils'

// Writer support
import * as volumeWriters from './writers'
import { writeVolume } from './writers'
export function volumeWriteExtensions(): string[] {
  return volumeWriters.writeExtensions()
}
export { writeVolume }

type VolumeReadResult = {
  hdr: NIFTI1 | NIFTI2
  img: ArrayBuffer | TypedVoxelArray
  /** The label colour table the file carries. */
  labelTable?: ColorTable
  /** The format records no anatomical orientation. */
  isOrientationUnknown?: boolean
}

type VolumeReader = {
  extensions?: string[]
  read: (
    buffer: ArrayBuffer,
    name?: string,
    pairedImgData?: ArrayBuffer | null,
  ) => VolumeReadResult | Promise<VolumeReadResult>
}

const readerModules: Record<string, VolumeReader> = volumeReaderModules
const readerByExt = NVLoader.buildExtensionMap(readerModules)
const builtinReaders = new Map(readerByExt)
/** False once `useLoader`/`registerExternalReader` replaced or added the
 * reader `loadVolume` would use (NIfTI for an unknown format): the worker and
 * the built-in stream know only the originals. */
export function isBuiltinReader(ext: string): boolean {
  const key = readerByExt.has(ext) ? ext : 'NII'
  return readerByExt.get(key) === builtinReaders.get(key)
}
export function hasReader(ext: string): boolean {
  return readerByExt.has(ext)
}

export function volumeFormat(url: string | File, name?: string) {
  return NVLoader.resolveFormat(url, name, hasReader)
}

/** The format, and the filename `loadVolume` hands its reader. */
function readerInput(url: string | File, name?: string) {
  const { ext, source } = volumeFormat(url, name)
  let readerName = source === url && name ? name : NVLoader.getName(source)
  // The name is often the URL, whose query (a signature) would hide the
  // extension from the reader.
  if (NVLoader.getFileExt({ name: readerName }) !== ext)
    readerName = readerName.replace(/[?#].*$/s, '')
  return { ext, readerName }
}

/** Formats whose reader decodes by filename: V16 or VMR, and MGH labels. */
const NAME_SENSITIVE = new Set(['V16', 'VMR', 'MGH', 'MGZ'])

/** Equal keys decode a file alike: the format (an unknown one reads as NIfTI),
 * plus the base filename where the reader uses it. */
export function volumeReaderKey(url: string | File, name?: string): string {
  const { ext, readerName } = readerInput(url, name)
  if (NAME_SENSITIVE.has(ext))
    return `${ext}/${readerName.replace(/^.*[\\/]/, '')}`
  return readerByExt.has(ext) ? ext : 'NII'
}

export function volumeExtensions(): string[] {
  return Array.from(readerByExt.keys()).sort()
}

export function registerExternalReader(
  fromExt: string,
  toExt: string,
  converter: (
    buffer: ArrayBuffer,
  ) => ArrayBuffer | Uint8Array | Promise<ArrayBuffer | Uint8Array>,
): void {
  NVLoader.registerConvertedReader(
    readerByExt,
    'volume',
    fromExt,
    toExt,
    converter,
  )
}

/** What a 4D image falls back to when the browser cannot allocate it whole:
 * every engine allocates just under 2 GiB. */
const FALLBACK_BYTES = 1_900_000_000

/** Dims 4-6 are time: not a vector's or spectrum's parts, nor CIFTI's maps. */
export const hasTimeFrames = (hdr: NIFTI1 | NIFTI2): boolean =>
  hdr.intent_code !== NiiIntentCode.NIFTI_INTENT_RGB_VECTOR &&
  !isMrsiVolume(hdr) &&
  !isCifti(hdr)

/** The frames wanted exceed the caller's `maxBytes`; nothing was read. */
export class VolumeTooLargeError extends Error {}

/**
 * Read the first `limit` frames (dims 4-6) from the stream, which a header
 * parse has left at the first voxel, in host byte order. Images without time
 * frames read whole. When the browser cannot allocate all time frames, loads
 * those that fit in FALLBACK_BYTES.
 */
async function readFrames(
  bytes: ByteStream,
  hdr: NIFTI1 | NIFTI2,
  limit: number,
  maxBytes: number,
  keepTail = 0,
): Promise<{ img: ArrayBuffer; tail?: Uint8Array }> {
  const dim = (i: number): number => (hdr.dims[i] > 1 ? hdr.dims[i] : 1)
  const frameBytes = (dim(1) * dim(2) * dim(3) * hdr.numBitsPerVoxel) / 8
  const nTotal = dim(4) * dim(5) * dim(6)
  const isTime = hasTimeFrames(hdr)
  const requested =
    isTime && Number.isFinite(limit)
      ? Math.max(1, Math.min(Math.floor(limit), nTotal))
      : nTotal
  if (!(frameBytes > 0)) throw new Error('header describes no voxels')
  if (requested * frameBytes > maxBytes)
    throw new VolumeTooLargeError('image too large for a worker')
  let nFrames = requested
  let img: Uint8Array
  try {
    img = await bytes.read(Math.floor(nFrames * frameBytes))
  } catch (e) {
    nFrames = Math.min(requested, Math.floor(FALLBACK_BYTES / frameBytes))
    // A cut spectrum or vector would convert to a wrong image.
    if (!(e instanceof RangeError) || !isTime || nFrames < 1) throw e
    // Data loss the user must always see, so bypass the level-gated logger.
    console.warn(
      `NiiVue: no memory for all ${((requested * frameBytes) / 2 ** 30).toFixed(2)} GiB of this 4D volume. Loading ${nFrames} of ${nTotal} frames.`,
    )
    img = await bytes.read(Math.floor(nFrames * frameBytes))
  }
  const length = Math.floor(nFrames * frameBytes)
  // Short: the whole-file reader reports a truncated file.
  if (img.length < length) throw new Error('stream ended before the frames')
  let tail: Uint8Array | undefined
  if (nFrames === nTotal) {
    if (keepTail > 0) tail = await bytes.read(keepTail)
    // A complete gzip load reads to the trailer so the CRC is checked.
    if (bytes.gzip) while ((await bytes.read(1 << 16)).length) {}
  }
  log.debug(`streamed ${nFrames}/${nTotal} frames (${img.length} bytes)`)
  swapToNativeEndian(hdr, img.buffer as ArrayBuffer)
  return { img: img.buffer as ArrayBuffer, tail }
}

const mghHeader = async (bytes: ByteStream, name: string) =>
  mgh.readHeader(await bytes.read(284), name)

/** Streamed formats: header, then only the frames wanted, from one read of
 * the source. AFNI's header is its own file; its BRIK holds just voxels (its
 * vox_offset describes the NIfTI it would save as). */
const streamHeaders: Record<
  string,
  (
    bytes: ByteStream,
    name: string,
    head: string | File,
  ) => Promise<NIFTI1 | NIFTI2 | null>
> = {
  NII: nii.readHeader,
  MGH: mghHeader,
  MGZ: mghHeader,
  HEAD: async (bytes, _name, head) => {
    const hdr = afni.readHeader(await NVLoader.fetchFile(head))
    const d = hdr.dims
    const raw =
      (d[1] * d[2] * d[3] * Math.max(1, d[4]) * hdr.numBitsPerVoxel) / 8
    // A BRIK may be raw, gzip, zlib or deflate; only gzip or an exact-length
    // raw file is unambiguous (afni.read inflates the rest).
    return bytes.gzip || bytes.size === raw ? hdr : null
  },
}

/** Null when the format does not stream or the stream fails: the caller then
 * loads the whole file with the format's reader, which reports the error. */
async function streamVolume(
  ext: string,
  url: string | File,
  pairedImgData: string | File | null,
  name: string,
  limit: number,
  maxBytes: number,
): Promise<VolumeReadResult | null> {
  const headerOf = isBuiltinReader(ext) ? streamHeaders[ext] : undefined
  const data = ext === 'HEAD' ? pairedImgData : url
  if (!headerOf || !data) return null
  let bytes: ByteStream | null = null
  let hdr: NIFTI1 | null = null
  try {
    bytes = await ByteStream.open(data)
    hdr = await headerOf(bytes, name, url)
    if (!hdr) return null
    // A 91k dense connectome would request 33 GB before reaching the XML reader.
    if (isCifti(hdr) && ![3000, 3002, 3006, 3007].includes(hdr.intent_code))
      throw new Error('Expected a CIFTI-2 dense scalar, label or series volume')
    const isMgh = headerOf === mghHeader
    const { img, tail } = await readFrames(
      bytes,
      hdr,
      limit,
      maxBytes,
      isMgh ? mgh.MAX_TAIL_BYTES : 0,
    )
    return isMgh
      ? { hdr, img, labelTable: mgh.settleLabels(hdr, img, tail) }
      : {
          hdr,
          img,
          isOrientationUnknown:
            headerOf === nii.readHeader && nii.isUnoriented(hdr),
        }
  } catch (e) {
    if (e instanceof VolumeTooLargeError || (hdr && isCifti(hdr))) throw e
    log.debug(`streamed load failed; reading the whole file`, e)
    return null
  } finally {
    await bytes?.close()
  }
}

export async function loadVolume(
  url: string | File,
  pairedImgData: string | File | null = null,
  limitFrames4D = Infinity,
  /**
   * Reader metadata: the filename handed to `reader.read`. Some readers are
   * filename-sensitive — MGH infers label volumes from it, VMR tells `.v16`
   * from `.vmr` — so a caller passing `{ url, name }` must have that name reach
   * the reader. Both `loadBridge` and the load worker forward it, so the two
   * paths agree; deriving it from `url` in only one of them is how they drift.
   */
  name?: string,
  /** Throw a {@link VolumeTooLargeError} rather than stream a larger image. */
  maxBytes = Infinity,
): Promise<VolumeReadResult> {
  const { ext, readerName } = readerInput(url, name)
  const streamed = await streamVolume(
    ext,
    url,
    pairedImgData,
    readerName,
    limitFrames4D,
    maxBytes,
  )
  if (streamed) return streamed
  const result = await NVLoader.fetchFile(url)
  const pairedBuffer = pairedImgData
    ? await NVLoader.fetchFile(pairedImgData)
    : null
  let reader = readerByExt.get(ext)
  if (!reader || typeof reader.read !== 'function') {
    log.warn(`Unsupported volume format "${ext}", falling back to NIfTI reader`)
    reader = readerByExt.get('NII')
  }
  if (!reader) {
    throw new Error(`No volume reader available for extension ${ext}`)
  }
  return await reader.read(result, readerName, pairedBuffer)
}

/**
 * Convert a float32 RGB vector volume (intent_code 2003, dim4=3) to RGBA8.
 * Each voxel's 3 float32 components (across frames) become |x|→R, |y|→G, |z|→B.
 * Alpha is 255 (fully opaque) if any component is non-zero, 0 otherwise.
 */
export function convertFloat32RGBVector(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
  isFlipX = false,
  isFlipY = false,
  isFlipZ = false,
): { hdr: NIFTI1 | NIFTI2; img: Uint8Array } {
  const nVox3D = hdr.dims[1] * hdr.dims[2] * hdr.dims[3]
  const slope = hdr.scl_slope
  const inter = hdr.scl_inter
  const sx = isFlipX ? -slope : slope
  const sy = isFlipY ? -slope : slope
  const sz = isFlipZ ? -slope : slope
  let f32: Float32Array
  if (img instanceof ArrayBuffer) {
    f32 = new Float32Array(img)
  } else if (img instanceof Float32Array) {
    f32 = img
  } else {
    f32 = new Float32Array(img.buffer, img.byteOffset, img.byteLength / 4)
  }
  const nVox3D2 = nVox3D * 2
  const nVox3D3 = nVox3D * 3
  const isIdentityCal = slope === 1 && inter === 0
  // Pass 1: find max calibrated magnitude directly from f32 (NaN > mx is false)
  let mx = 1.0
  if (isIdentityCal) {
    for (let i = 0; i < nVox3D3; i++) {
      const a = Math.abs(f32[i])
      if (a > mx) mx = a
    }
  } else if (inter === 0) {
    const absSlope = Math.abs(slope)
    for (let i = 0; i < nVox3D3; i++) {
      const a = Math.abs(Math.fround(f32[i] * absSlope))
      if (a > mx) mx = a
    }
  } else {
    for (let i = 0; i < nVox3D; i++) {
      const ax = Math.abs(Math.fround(f32[i] * sx + inter))
      if (ax > mx) mx = ax
      const ay = Math.abs(Math.fround(f32[i + nVox3D] * sy + inter))
      if (ay > mx) mx = ay
      const az = Math.abs(Math.fround(f32[i + nVox3D2] * sz + inter))
      if (az > mx) mx = az
    }
  }
  const colorSlope = 255 / mx
  const rgba = new Uint8Array(nVox3D * 4)
  // RGB = absolute magnitude scaled to 0-255
  // Alpha encodes sign polarity in 3 least-significant bits:
  //   bit 0 (1) = x positive, bit 1 (2) = y positive, bit 2 (4) = z positive
  //   alpha = 248 + xPos + yPos + zPos (or 0 if near-zero magnitude)
  if (isIdentityCal) {
    for (let i = 0; i < nVox3D; i++) {
      const x = f32[i] * sx || 0
      const y = f32[i + nVox3D] * sy || 0
      const z = f32[i + nVox3D2] * sz || 0
      const ax = Math.abs(x)
      const ay = Math.abs(y)
      const az = Math.abs(z)
      const j = i * 4
      rgba[j] = ax * colorSlope
      rgba[j + 1] = ay * colorSlope
      rgba[j + 2] = az * colorSlope
      if (ax + ay + az < 0.1) {
        rgba[j + 3] = 0
      } else {
        const xPos = x > 0 ? 1 : 0
        const yPos = y > 0 ? 2 : 0
        const zPos = z > 0 ? 4 : 0
        rgba[j + 3] = 248 + xPos + yPos + zPos
      }
    }
  } else {
    for (let i = 0; i < nVox3D; i++) {
      const x = Math.fround(f32[i] * sx + inter) || 0
      const y = Math.fround(f32[i + nVox3D] * sy + inter) || 0
      const z = Math.fround(f32[i + nVox3D2] * sz + inter) || 0
      const ax = Math.abs(x)
      const ay = Math.abs(y)
      const az = Math.abs(z)
      const j = i * 4
      rgba[j] = ax * colorSlope
      rgba[j + 1] = ay * colorSlope
      rgba[j + 2] = az * colorSlope
      if (ax + ay + az < 0.1) {
        rgba[j + 3] = 0
      } else {
        const xPos = x > 0 ? 1 : 0
        const yPos = y > 0 ? 2 : 0
        const zPos = z > 0 ? 4 : 0
        rgba[j + 3] = 248 + xPos + yPos + zPos
      }
    }
  }
  const newHdr = cloneNiftiHeader(hdr, {
    datatypeCode: NiiDataType.DT_RGBA32,
    numBitsPerVoxel: 32,
    scl_slope: 1.0,
    scl_inter: 0.0,
    dims: dimsForFrames(hdr.dims, 1),
  })
  log.info(
    `Converted RGB vector (intent 2003, dim4=3) to RGBA8 with sign-encoded alpha`,
  )
  return { hdr: newHdr, img: rgba }
}

/**
 * Convert a Float64 volume to Float32. GPU textures top out at 32-bit floats
 * on both WebGPU and WebGL2, and f32 precision is sufficient for visualization.
 */
function convertFloat64ToFloat32(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
): { hdr: NIFTI1 | NIFTI2; img: Float32Array } {
  const src =
    img instanceof Float64Array
      ? img
      : img instanceof ArrayBuffer
        ? new Float64Array(img)
        : new Float64Array(img.buffer, img.byteOffset, img.byteLength / 8)
  const dst = Float32Array.from(src)
  const newHdr = cloneNiftiHeader(hdr, {
    datatypeCode: NiiDataType.DT_FLOAT32,
    numBitsPerVoxel: 32,
  })
  log.info('Converted DT_FLOAT64 volume to DT_FLOAT32 for GPU upload')
  return { hdr: newHdr, img: dst }
}

/**
 * Narrow a 64-bit integer volume, which no GPU texture holds: to 32-bit
 * integers when every voxel fits, which keeps label IDs exact, else to float32.
 * Read as 32-bit words, several times faster than BigInt64Array.
 */
function convertInt64To32(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
): { hdr: NIFTI1 | NIFTI2; img: TypedVoxelArray } {
  const isSigned = hdr.datatypeCode === NiiDataType.DT_INT64
  const n = Math.floor(img.byteLength / 8)
  // Not for `words`: engines read Uint32Array far slower here.
  const Int = isSigned ? Int32Array : Uint32Array
  const words =
    img instanceof ArrayBuffer
      ? new Int32Array(img, 0, n * 2)
      : new Int32Array(img.buffer as ArrayBuffer, img.byteOffset, n * 2)
  let dst: TypedVoxelArray = new Int(n)
  let datatypeCode: number = isSigned
    ? NiiDataType.DT_INT32
    : NiiDataType.DT_UINT32
  let i = 0
  if (isSigned) {
    for (; i < n; i++) {
      const lo = words[2 * i]
      if (words[2 * i + 1] !== lo >> 31) break
      dst[i] = lo
    }
  } else {
    for (; i < n; i++) {
      if (words[2 * i + 1] !== 0) break
      dst[i] = words[2 * i]
    }
  }
  if (i < n) {
    dst = new Float32Array(n)
    datatypeCode = NiiDataType.DT_FLOAT32
    const high = new Int(words.buffer, words.byteOffset, n * 2)
    for (i = 0; i < n; i++)
      dst[i] = high[2 * i + 1] * 2 ** 32 + (words[2 * i] >>> 0)
  }
  log.info('Converted a 64-bit integer volume to 32 bits for GPU upload')
  return {
    hdr: cloneNiftiHeader(hdr, { datatypeCode, numBitsPerVoxel: 32 }),
    img: dst,
  }
}

/**
 * Keep the real part of a complex volume, as 0.6, FSLeyes and MRIcroGL show
 * it. MRSI volumes (complex with NIfTI-MRS metadata) take their own path.
 */
function convertComplexToReal(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
): { hdr: NIFTI1 | NIFTI2; img: Float32Array } {
  const dst = complexRealPart(img, hdr.datatypeCode)
  const newHdr = cloneNiftiHeader(hdr, {
    datatypeCode: NiiDataType.DT_FLOAT32,
    numBitsPerVoxel: 32,
  })
  log.info('Showing the real part of a complex volume')
  return { hdr: newHdr, img: dst }
}

export function nii2volume(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
  name = '',
  limitFrames4D = Infinity,
  labelTable?: ColorTable,
  isOrientationUnknown?: boolean,
): NVImage {
  let isUnlinkable = false
  if (isCifti(hdr)) {
    const dense = parseCifti(hdr, img)
    const count = resolveFrame4DCount(limitFrames4D, dense.frames, dense.frames)
    const volume = dense.volume(0, count, dense.frames)
    if (!volume)
      throw new Error('This CIFTI has no voxels. Load it as a surface layer.')
    hdr = volume.hdr
    img = volume.img
    labelTable = volume.labelTable
    isUnlinkable = labelTable !== undefined && count < dense.frames
    isOrientationUnknown = false
  }
  // Convert float32 RGB vector volumes (intent_code 2003, dim4=3) to RGBA8
  if (
    hdr.intent_code === NiiIntentCode.NIFTI_INTENT_RGB_VECTOR &&
    hdr.dims[4] === 3 &&
    hdr.datatypeCode === NiiDataType.DT_FLOAT32
  ) {
    const converted = convertFloat32RGBVector(hdr, img)
    hdr = converted.hdr
    img = converted.img
  }
  if (hdr.datatypeCode === NiiDataType.DT_FLOAT64) {
    const converted = convertFloat64ToFloat32(hdr, img)
    hdr = converted.hdr
    img = converted.img
  } else if (
    hdr.datatypeCode === NiiDataType.DT_INT64 ||
    hdr.datatypeCode === NiiDataType.DT_UINT64
  ) {
    const converted = convertInt64To32(hdr, img)
    hdr = converted.hdr
    img = converted.img
  }
  // Spatial complex spectroscopic imaging (MRSI/CSI): replace the complex data
  // with a derived scalar display map and retain the raw FID + spectral
  // metadata to attach to the NVImage after construction.
  let mrsiExtra: { complexFID: Float32Array; mrsMeta: MrsVolumeMeta } | null =
    null
  if (isMrsiVolume(hdr)) {
    const prepped = prepareMrsiVolume(hdr, img)
    hdr = prepped.hdr
    img = prepped.img
    mrsiExtra = { complexFID: prepped.complexFID, mrsMeta: prepped.mrsMeta }
  } else if (isComplexDatatype(hdr.datatypeCode)) {
    const converted = convertComplexToReal(hdr, img)
    hdr = converted.hdr
    img = converted.img
  }
  repairGeometry(hdr)
  const { extentsMin, extentsMax } = calculateWorldExtents(
    hdr.dims.slice(1, 4),
    new Float32Array(hdr.affine.flat()),
  )
  if (!Number.isFinite(hdr.scl_inter)) {
    hdr.scl_inter = 0.0
  }
  if (!Number.isFinite(hdr.scl_slope) || hdr.scl_slope === 0.0) {
    hdr.scl_slope = 1.0
  }
  // Compute total 4D frames from header (handles 5D/6D by multiplying dims 4-6)
  const nTotalFrame4D = [4, 5, 6].reduce(
    (acc, i) => acc * (hdr.dims[i] > 1 ? hdr.dims[i] : 1),
    1,
  )
  const nVox3D = hdr.dims[1] * hdr.dims[2] * hdr.dims[3]
  // Frames actually present in `img` — may be fewer than the header total when
  // the loader capped a >2 GiB volume to as many frames as fit (the supplied img
  // already holds only those). Clamp so nFrame4D never claims more than the data.
  const framesInImg = framesInImage(
    img.byteLength,
    nVox3D,
    hdr.numBitsPerVoxel / 8,
  )
  // Apply limitFrames4D: truncate img data if fewer frames requested. The helper
  // floors the request and clamps to both the frames on hand and the header total
  // (a fractional limit like 1.5 must not leak a non-integer nFrame4D, which would
  // mis-align the truncation byte count and the 4D graph/setFrame4D).
  const nFrame4D = resolveFrame4DCount(
    limitFrames4D,
    framesInImg,
    nTotalFrame4D,
  )
  let truncatedImg = img
  if (nFrame4D < nTotalFrame4D) {
    const bytesPerVoxel = hdr.numBitsPerVoxel / 8
    const keepBytes = nVox3D * nFrame4D * bytesPerVoxel
    // Streamed loads already hold exactly nFrame4D frames; copy only a whole-file load.
    if (img.byteLength > keepBytes) {
      if (img instanceof ArrayBuffer) {
        truncatedImg = img.slice(0, keepBytes)
      } else {
        const keepElements = nVox3D * nFrame4D
        truncatedImg = img.slice(0, keepElements)
      }
    }
    log.debug(
      `4D: loaded ${nFrame4D} of ${nTotalFrame4D} frames (limitFrames4D=${limitFrames4D})`,
    )
  }
  const [pct2, pct98, mnScale, mxScale] = calMinMax(hdr, truncatedImg)
  const typedImg = toTypedViewOrU8(truncatedImg, hdr.datatypeCode)
  const volume: NVImage = {
    img: typedImg,
    hdr: hdr,
    originalAffine: hdr.affine.map((row) => [...row]),
    originalForms: transformFields(hdr),
    dims: hdr.dims.slice(0, 4),
    nVox3D: nVox3D,
    extentsMin: extentsMin,
    extentsMax: extentsMax,
    name: name,
    id: name,
    calMin: pct2,
    calMax: pct98,
    robustMin: pct2,
    robustMax: pct98,
    globalMin: mnScale,
    globalMax: mxScale,
    frame4D: 0,
    nFrame4D: nFrame4D,
    nTotalFrame4D: nTotalFrame4D,
    isLegendVisible: true,
    ...(labelTable && { _labelTable: labelTable }),
    ...(isOrientationUnknown && { isOrientationUnknown }),
    ...(isUnlinkable && { _isUnlinkable: true }),
  }
  const v1 = (hdr as unknown as { v1?: Float32Array }).v1
  if (v1) {
    volume.v1 = v1
  }
  if (mrsiExtra) {
    volume.complexFID = mrsiExtra.complexFID
    volume.mrsMeta = mrsiExtra.mrsMeta
    // NB: do NOT set `isImaginary` — the displayed `img` is the derived REAL
    // scalar map (the complex data lives in `complexFID`). Setting it would make
    // locationTracking append a bogus "imaginary" component to the readout.
  }
  initVolumeGeometry(volume)
  normalizeSpatialUnit(volume)
  return volume
}
