/**
 * Shared utilities for volume processing.
 * Used by NVVolume.ts and volume transforms.
 */

import { mat4, vec3 } from 'gl-matrix'
import * as nifti from 'nifti-reader-js'
import {
  assertVoxelBoxInGrid,
  type VoxelBox,
  voxelBoxSize,
} from '@/drawing/voxelBox'
import { log } from '@/logger'
import { calculateRAS, mat4ToArray } from '@/math/NVTransforms'
import { isPaqd, NiiDataType } from '@/NVConstants'
import type {
  NIFTI1,
  NIFTI2,
  NIFTIHeader,
  NVImage,
  TransformFields,
  TypedVoxelArray,
} from '@/NVTypes'
import {
  copyWordsReorientedWhole,
  extractChunkBytesReoriented,
  isIdentityPermutation,
} from './reorient'

/** The header's transform codes and qform fields, as resetVolumeAffine restores them. */
export function transformFields(hdr: NIFTIHeader): TransformFields {
  const { qform_code, sform_code, quatern_b, quatern_c, quatern_d } = hdr
  const { qoffset_x, qoffset_y, qoffset_z } = hdr
  return {
    qform_code,
    sform_code,
    quatern_b,
    quatern_c,
    quatern_d,
    qoffset_x,
    qoffset_y,
    qoffset_z,
    qfac: hdr.pixDims[0],
    pixDims: hdr.pixDims.slice(1, 4),
  }
}

/** Blank NIfTI-1 header with unit spacing, the starting point of non-NIfTI readers. */
export function nifti1Header(dims: number[]): NIFTI1 {
  const hdr = new nifti.NIFTI1() as NIFTI1
  hdr.dims = dims
  hdr.pixDims = [1, 1, 1, 1, 1, 0, 0, 0]
  return hdr
}

/** Shallow-clone a NIfTI header with deep copies of dims, pixDims, and affine. */
export function cloneNiftiHeader(
  hdr: NIFTI1 | NIFTI2,
  overrides?: Partial<NIFTI1 | NIFTI2>,
): NIFTI1 | NIFTI2 {
  const dims = overrides?.dims ?? hdr.dims
  const pixDims = overrides?.pixDims ?? hdr.pixDims
  const affine = overrides?.affine ?? hdr.affine
  return {
    ...hdr,
    ...overrides,
    ...(dims ? { dims: [...dims] } : {}),
    ...(pixDims ? { pixDims: [...pixDims] } : {}),
    ...(affine ? { affine: affine.map((row) => [...row]) } : {}),
  } as NIFTI1 | NIFTI2
}

/**
 * NIfTI `dims` for the first `frames` frames of a volume, as one flat 4D
 * sequence: a loaded prefix need not be a multiple of axes 5 and 6.
 */
export function dimsForFrames(dims: number[], frames: number): number[] {
  return [frames > 1 ? 4 : 3, ...dims.slice(1, 4), frames, 1, 1, 1]
}

/** Derive RAS geometry (`calculateRAS`) and normalized `volScale` for a volume. */
export function initVolumeGeometry(volume: NVImage): void {
  calculateRAS(volume)
  if (!volume.pixDimsRAS || !volume.dimsRAS) {
    throw new Error('calculateRAS failed to set pixDimsRAS/dimsRAS')
  }
  const dimsMM = [
    volume.pixDimsRAS[1] * volume.dimsRAS[1],
    volume.pixDimsRAS[2] * volume.dimsRAS[2],
    volume.pixDimsRAS[3] * volume.dimsRAS[3],
  ]
  const longest = Math.max(dimsMM[0], dimsMM[1], dimsMM[2]) || 1
  volume.volScale = [
    dimsMM[0] / longest,
    dimsMM[1] / longest,
    dimsMM[2] / longest,
  ]
}

/** Per-axis voxel spacing = norm of each column of a 4x4 row-major affine (flat 16 or 4x4). */
export function affineColumnSpacing(
  m: ArrayLike<number> | readonly (readonly number[])[],
): [number, number, number] {
  if (Array.isArray(m[0])) {
    const a = m as readonly (readonly number[])[]
    return [
      Math.hypot(a[0][0], a[1][0], a[2][0]),
      Math.hypot(a[0][1], a[1][1], a[2][1]),
      Math.hypot(a[0][2], a[1][2], a[2][2]),
    ]
  }
  const f = m as ArrayLike<number>
  return [
    Math.hypot(f[0], f[4], f[8]),
    Math.hypot(f[1], f[5], f[9]),
    Math.hypot(f[2], f[6], f[10]),
  ]
}

/**
 * Makes an affine drawable. ITK saves 2D images with an all-zero slice column,
 * which becomes the normal of the other two. A matrix with NaNs, or more columns
 * missing, holds no usable orientation: like 0.x, use the voxel size alone.
 */
export function repairAffine(
  affine: number[][],
  pixDims: number[],
): number[][] {
  const size = pixDims.slice(1, 4)
  const k = affineColumnSpacing(affine).indexOf(0)
  const isUsable = affine.flat().every(Number.isFinite)
  if (isUsable && k < 0) return affine
  const column = (c: number) => affine.map((row) => row[c])
  const normal = vec3.create()
  if (isUsable) vec3.cross(normal, column((k + 1) % 3), column((k + 2) % 3))
  if (vec3.length(normal) === 0) {
    return mat4ToArray(mat4.fromScaling(mat4.create(), size))
  }
  vec3.normalize(normal, normal)
  return affine.map((row, r) =>
    row.map((v, c) => (c === k && r < 3 ? normal[r] * size[k] : v)),
  )
}

/** Gives a header drawable spatial dims, spacing and affine, in place. */
export function repairGeometry(hdr: NIFTIHeader): void {
  for (let i = 1; i < 4; i++) {
    hdr.dims[i] = Math.max(hdr.dims[i], 1)
    hdr.pixDims[i] = ensureValidNonZero(hdr.pixDims[i])
  }
  hdr.affine = repairAffine(hdr.affine, hdr.pixDims)
}

/**
 * Scale factor converting the NIfTI temporal pixdim to seconds, decoded from the
 * temporal bits of `xyzt_units` (NIFTI_UNITS_SEC=8, MSEC=16, USEC=24). Unknown
 * or unspecified units are treated as seconds.
 */
export function temporalUnitScale(xyztUnits: number): number {
  switch (xyztUnits & 0x38) {
    case 16:
      return 1e-3 // milliseconds
    case 24:
      return 1e-6 // microseconds
    default:
      return 1 // seconds (8) or unspecified
  }
}

/** NIfTI `xyzt_units` spatial code (low 3 bits) for millimeters. */
const NIFTI_UNITS_MM = 2

/** NIfTI `xyzt_units` spatial code (low 3 bits) for micrometers. */
export const NIFTI_UNITS_MICRON = 3

/**
 * Replace the spatial bits of `xyztUnits` with `spatial`, keeping the temporal
 * bits (0x38).
 */
export function withSpatialUnits(xyztUnits: number, spatial: number): number {
  return (xyztUnits & 0x38) | (spatial & 0x07)
}

/**
 * The unit stated by the spatial bits of `xyztUnits`
 * (NIFTI_UNITS_METER=1, MM=2, MICRON=3): the label suffix and millimeters per
 * unit. Unknown or unspecified units are treated as mm.
 */
export function spatialUnit(xyztUnits: number): { label: string; mm: number } {
  switch (xyztUnits & 0x07) {
    case 1:
      return { label: 'm', mm: 1000 }
    case NIFTI_UNITS_MICRON:
      return { label: 'µm', mm: 1e-3 }
    default:
      return { label: 'mm', mm: 1 }
  }
}

/** The NIfTI spatial code in `xyztUnits`, 0 when it states no known unit. */
export function spatialCode(xyztUnits: number): number {
  const code = xyztUnits & 0x07
  return code <= NIFTI_UNITS_MICRON ? code : 0
}

export function scaleAffine(m: number[][], scale: number): number[][] {
  return m.map((row, i) => (i < 3 ? row.map((v) => v * scale) : [...row]))
}

const scaleOffsets = (f: TransformFields | NIFTIHeader, scale: number) => ({
  qoffset_x: f.qoffset_x * scale,
  qoffset_y: f.qoffset_y * scale,
  qoffset_z: f.qoffset_z * scale,
})

/** A copy of `hdr` with its positions scaled and stated in spatial `code`. */
function scaleHeader(
  hdr: NIFTIHeader,
  scale: number,
  code: number,
): NIFTIHeader {
  return cloneNiftiHeader(hdr, {
    ...scaleOffsets(hdr, scale),
    affine: scaleAffine(hdr.affine, scale),
    pixDims: hdr.pixDims.map((v, i) => (i > 0 && i < 4 ? v * scale : v)),
    xyzt_units: withSpatialUnits(hdr.xyzt_units, code),
  })
}

/** Scale the geometry of `vol`, and state it in mm. */
function scaleVolume(vol: NVImage, scale: number): void {
  const { originalAffine, originalForms } = vol
  vol.hdr = scaleHeader(vol.hdr, scale, NIFTI_UNITS_MM)
  if (originalAffine) vol.originalAffine = scaleAffine(originalAffine, scale)
  if (originalForms)
    vol.originalForms = {
      ...originalForms,
      ...scaleOffsets(originalForms, scale),
      pixDims: originalForms.pixDims.map((v) => v * scale),
    }
  vol.extentsMin = vec3.scale(vec3.create(), vol.extentsMin, scale)
  vol.extentsMax = vec3.scale(vec3.create(), vol.extentsMax, scale)
  initVolumeGeometry(vol)
}

/**
 * State `vol` in mm, once, and keep the unit its numbers were in as
 * `spatialUnit`, for export. `assumed` is the unit of a volume that states
 * none; without it such a volume keeps its numbers and stays uncalibrated. The
 * header and loaded pose are replaced, not edited: a volume copied from another
 * viewer shares them.
 */
export function normalizeSpatialUnit(vol: NVImage, assumed = 0): void {
  const from = spatialCode(vol.hdr.xyzt_units) || assumed
  if (!from) return
  vol.spatialUnit ??= from
  if (spatialCode(vol.hdr.xyzt_units) === NIFTI_UNITS_MM) return
  scaleVolume(vol, spatialUnit(from).mm)
}

/** Voxel size, NaN (which matches any) for the thickness of a single slice. */
const spacing = (hdr: NIFTIHeader) =>
  [1, 2, 3].map((i) => (hdr.dims[i] === 1 ? NaN : Math.abs(hdr.pixDims[i])))
const pose = (hdr: NIFTIHeader) =>
  hdr.affine
    .slice(0, 3)
    .flatMap((row) =>
      row.map((v, j) => (j < 3 && hdr.dims[j + 1] === 1 ? NaN : v)),
    )

/** The one unit in which `of(hdr)` is `of(like)`, within 1% of a voxel. */
function matchingUnit(
  hdr: NIFTIHeader,
  like: NIFTIHeader,
  of: (hdr: NIFTIHeader) => number[],
): number | undefined {
  const have = of(hdr)
  const want = of(like)
  const slack = 0.01 * Math.min(...affineColumnSpacing(like.affine))
  const matches = [1, 2, 3].filter((code) =>
    have.every(
      (v, i) => !(Math.abs(v * spatialUnit(code).mm - want[i]) > slack),
    ),
  )
  return matches.length === 1 ? matches[0] : undefined
}

/**
 * The unit of a header that states none, on the voxel grid of `like`: the one
 * that gives it the same place, else the same voxel size, else that of `like`.
 */
export function impliedUnit(hdr: NIFTIHeader, like: NVImage): number {
  if (!like.spatialUnit) return 0
  return (
    matchingUnit(hdr, like.hdr, pose) ??
    matchingUnit(hdr, like.hdr, spacing) ??
    like.spatialUnit
  )
}

/**
 * Give each volume that states no unit the one implied by a volume with the
 * same voxel dims: tools such as nibabel drop the unit of a mask. One in the
 * same place is preferred, then one with the same voxel size. Run whenever
 * volumes join, so either may load first: until one in the same place settles
 * it, the unit is a guess that a later volume can correct.
 */
export function adoptSpatialUnits(volumes: readonly NVImage[]): void {
  for (const vol of volumes) {
    const had = vol.spatialUnit
    if (had && !vol._isUnitGuess) continue
    const sameDims = volumes.filter(
      (v) =>
        v.spatialUnit &&
        [1, 2, 3].every((i) => v.hdr.dims[i] === vol.hdr.dims[i]),
    )
    const known = sameDims.filter((v) => !v._isUnitGuess)
    // A guess can start another, but not confirm one.
    const likes = known.length || had ? known : sameDims
    if (!likes.length) continue
    const raw = exportHeader(vol)
    const match = (of: typeof pose) =>
      likes.map((v) => matchingUnit(raw, v.hdr, of)).find(Boolean)
    const placed = match(pose)
    const unit = placed ?? match(spacing) ?? had ?? likes[0].spatialUnit
    // A streamed volume's handle cannot follow a correction.
    vol._isUnitGuess = !(placed && known.length) && !vol.chunkSource
    if (unit && unit !== had) {
      vol.spatialUnit = unit
      scaleVolume(vol, spatialUnit(unit).mm / spatialUnit(had ?? 0).mm)
    }
  }
}

/** The header of `vol`, or `hdr` made from it, as saved: in its own unit. */
export function exportHeader(vol: NVImage, hdr = vol.hdr): NIFTIHeader {
  const code = vol.spatialUnit
  if (!code || code === NIFTI_UNITS_MM) return hdr
  return scaleHeader(hdr, 1 / spatialUnit(code).mm, code)
}

/**
 * Millimeters per unit of a drawn stroke width: 1 on anatomy, else the voxel
 * size rounded up to a power of ten, whatever unit the file states.
 */
export function strokeUnitMM(volumes: readonly NVImage[]): number {
  const v = volumes[0] && voxelSizeMM(volumes[0])
  if (!v) return 1
  // The margin keeps a rounded 1e-3 from counting as 1e-2.
  return Math.min(1, 10 ** Math.ceil(Math.log10(Math.min(...v)) - 0.01))
}

/** Voxel size along RAS x, y, z in mm. Null when the RAS dims are unset. */
export function voxelSizeMM(vol: {
  pixDimsRAS?: number[]
}): [number, number, number] | null {
  const p = vol.pixDimsRAS
  return p ? [Math.abs(p[1]), Math.abs(p[2]), Math.abs(p[3])] : null
}

/**
 * The unit a scene's lengths are shown in: that of its background (mm when none
 * is loaded). World coordinates are in mm whatever it is.
 */
export function displayUnit(volumes: readonly { spatialUnit?: number }[]): {
  label: string
  mm: number
} {
  return spatialUnit(volumes[0]?.spatialUnit ?? 0)
}

/**
 * Repetition time in **seconds** for a 4D volume: the NIfTI temporal pixdim
 * (`pixDims[4]`) scaled by its `xyzt_units` (so ms/us headers are not 1000x or
 * 1e6x off), with a 1 s fallback when unset. Centralizes the TR convention so
 * signal/graph code agrees on the time axis.
 */
export function volumeTR(vol: NVImage): number {
  const px = vol.hdr.pixDims[4]
  if (!(px > 0)) return 1
  return px * temporalUnitScale(vol.hdr.xyzt_units)
}

/**
 * Whole 4D frames actually present in an image buffer of `byteLength` bytes,
 * given a 3D frame of `nVox3D` voxels at `bytesPerVoxel` each. Used to clamp
 * `nFrame4D` to the data after a >2 GiB volume was capped to as many frames as
 * fit (the supplied buffer then holds fewer frames than the header advertises).
 * Always at least 1.
 */
export function framesInImage(
  byteLength: number,
  nVox3D: number,
  bytesPerVoxel: number,
): number {
  const perFrame = nVox3D * bytesPerVoxel
  if (!(perFrame > 0)) return 1
  return Math.max(1, Math.floor(byteLength / perFrame))
}

/**
 * Reconcile the requested partial-4D frame cap with reality: the number of
 * frames requested (`limitFrames4D`), the frames actually present in the loaded
 * buffer (`framesInImg`), and the header's declared total (`nTotalFrame4D`).
 *
 * A finite request is floored to an integer >= 1 (a fractional or <1 limit must
 * not leak a non-integer / zero frame count, which would mis-align the truncation
 * byte math and the 4D graph / setFrame4D indexing); a non-finite request means
 * "no cap". The result never exceeds the frames on hand or the header total.
 */
export function resolveFrame4DCount(
  limitFrames4D: number,
  framesInImg: number,
  nTotalFrame4D: number,
): number {
  const requested = Number.isFinite(limitFrames4D)
    ? Math.max(1, Math.floor(limitFrames4D))
    : nTotalFrame4D
  return Math.min(requested, framesInImg, nTotalFrame4D)
}

// ============================================================================
// Data Type Utilities
// ============================================================================

/**
 * Ensures a value is finite and non-zero, returning 1 as fallback.
 */
export function ensureValidNonZero(val: number): number {
  if (val === 0 || !Number.isFinite(val)) {
    return 1
  }
  return val
}

/**
 * Gets the TypedArray constructor for a NIfTI datatype code.
 */
export function getTypedArrayConstructor(
  datatypeCode: number,
):
  | typeof Uint8Array
  | typeof Int16Array
  | typeof Int32Array
  | typeof Float32Array
  | typeof Float64Array
  | typeof Uint16Array
  | typeof Uint32Array
  | typeof Int8Array
  | null {
  switch (datatypeCode) {
    case NiiDataType.DT_UINT8:
      return Uint8Array
    case NiiDataType.DT_INT8:
      return Int8Array
    case NiiDataType.DT_INT16:
      return Int16Array
    case NiiDataType.DT_UINT16:
      return Uint16Array
    case NiiDataType.DT_INT32:
      return Int32Array
    case NiiDataType.DT_UINT32:
      return Uint32Array
    case NiiDataType.DT_FLOAT32:
      return Float32Array
    case NiiDataType.DT_FLOAT64:
      return Float64Array
    default:
      return null
  }
}

/**
 * Gets the number of bits per voxel for a NIfTI datatype code.
 */
export function getBitsPerVoxel(datatypeCode: number): number {
  switch (datatypeCode) {
    case NiiDataType.DT_UINT8:
    case NiiDataType.DT_INT8:
      return 8
    case NiiDataType.DT_INT16:
    case NiiDataType.DT_UINT16:
      return 16
    case NiiDataType.DT_INT32:
    case NiiDataType.DT_UINT32:
    case NiiDataType.DT_FLOAT32:
      return 32
    case NiiDataType.DT_FLOAT64:
    case NiiDataType.DT_COMPLEX64:
      return 64
    case NiiDataType.DT_COMPLEX128:
      return 128
    case NiiDataType.DT_RGB24:
      return 24
    case NiiDataType.DT_RGBA32:
      return 32
    default:
      return 0
  }
}

/**
 * Alpha for each max(R, G, B) of an RGB24 volume, which stores none: a ramp
 * from calMin (transparent) to calMax (opaque).
 */
export function rgbAlphaLut(calMin: number, calMax: number): Uint8Array {
  const scale = 255 / Math.max(calMax - calMin, 1e-6)
  return Uint8Array.from({ length: 256 }, (_, v) =>
    Math.max(0, Math.min(255, Math.round((v - calMin) * scale))),
  )
}

/** Expand packed RGB24 bytes into RGBA8 with alpha from {@link rgbAlphaLut}. */
export function rgbToRgba(
  rgb: Uint8Array,
  alpha: Uint8Array,
  voxels = Math.floor(rgb.length / 3),
): Uint8Array {
  const out = new Uint8Array(voxels * 4)
  for (let v = 0, s = 0, d = 0; v < voxels; v++, s += 3, d += 4) {
    const r = rgb[s]
    const g = rgb[s + 1]
    const b = rgb[s + 2]
    out[d] = r
    out[d + 1] = g
    out[d + 2] = b
    out[d + 3] = alpha[Math.max(r, g, b)]
  }
  return out
}

/** Expand packed RGB24 bytes into RGBA8 (opaque alpha = 255) at `dstOffset`. */
export function expandRgbToRgba(
  src: ArrayLike<number>,
  dst: Uint8Array,
  dstOffset = 0,
  voxels = Math.floor(src.length / 3),
): void {
  for (let v = 0, s = 0, d = dstOffset; v < voxels; v++, s += 3, d += 4) {
    dst[d] = src[s]
    dst[d + 1] = src[s + 1]
    dst[d + 2] = src[s + 2]
    dst[d + 3] = 255
  }
}

/**
 * Reinterpret raw voxel bytes as `Ctor`, copying first if `bytes.byteOffset`
 * is misaligned for `Ctor.BYTES_PER_ELEMENT`.
 */
export function toAlignedVoxelView(
  bytes: Uint8Array,
  Ctor: NonNullable<ReturnType<typeof getTypedArrayConstructor>>,
  count: number,
): TypedVoxelArray {
  const aligned =
    bytes.byteOffset % Ctor.BYTES_PER_ELEMENT === 0
      ? bytes
      : new Uint8Array(bytes)
  return new Ctor(aligned.buffer as ArrayBuffer, aligned.byteOffset, count)
}

/** True on little-endian hosts (every browser). */
export function isPlatformLittleEndian(): boolean {
  return new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
}

/**
 * Reverse every `width`-byte component of `bytes` in place; a partial trailing
 * component is left alone. Integer DataView loads with opposite-endian stores
 * keep float payload bits and beat a generic per-byte loop at every width in
 * Chromium, Firefox and WebKit (WebKit's 2-byte case trails an unrolled pair
 * swap, about 16 vs 12 ms per 64 MiB on M4 Pro).
 */
export function swapBytesInPlace(bytes: Uint8Array, width: number): void {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - width
  if (width === 2) {
    for (let i = 0; i <= end; i += 2) dv.setUint16(i, dv.getUint16(i, true))
  } else if (width === 4) {
    for (let i = 0; i <= end; i += 4) dv.setUint32(i, dv.getUint32(i, true))
  } else if (width === 8) {
    for (let i = 0; i <= end; i += 8) {
      const lo = dv.getUint32(i, true)
      dv.setUint32(i, dv.getUint32(i + 4, true))
      dv.setUint32(i + 4, lo)
    }
  } else {
    // FLOAT128/COMPLEX256: no numeric decoder downstream, kept for fidelity.
    for (let i = 0; i <= end; i += width) bytes.subarray(i, i + width).reverse()
  }
}

/**
 * Swap raw voxel bytes to the host's byte order, in place. The typed-array
 * views built downstream (`toTypedViewOrU8`) read in host order, so a reader
 * that returns the bytes of a file stored in the other order must call this
 * before any typed view reads them. Sets `hdr.littleEndian` to the host order.
 * A complex voxel is two numbers; RGB(A) voxels are single bytes.
 */
export function swapToNativeEndian(
  hdr: Pick<NIFTI1, 'littleEndian' | 'datatypeCode' | 'numBitsPerVoxel'>,
  img: ArrayBuffer,
): void {
  const native = isPlatformLittleEndian()
  if (hdr.littleEndian === native) return
  hdr.littleEndian = native
  const dt = hdr.datatypeCode
  if (dt === NiiDataType.DT_RGB24 || dt === NiiDataType.DT_RGBA32) return
  const isComplex =
    dt === NiiDataType.DT_COMPLEX64 ||
    dt === NiiDataType.DT_COMPLEX128 ||
    dt === NiiDataType.DT_COMPLEX256
  const width = hdr.numBitsPerVoxel / (isComplex ? 16 : 8)
  if (width > 1) swapBytesInPlace(new Uint8Array(img), width)
}

// ============================================================================
// Intensity Range Calculation
// ============================================================================

/**
 * Create a typed array view of an ArrayBuffer based on NIfTI datatype code.
 * Returns null for RGB/RGBA types (no per-voxel intensity).
 */
export function toTypedView(
  img: ArrayBuffer | TypedVoxelArray,
  dt: number,
): TypedVoxelArray | null {
  if (dt === NiiDataType.DT_RGB24 || dt === NiiDataType.DT_RGBA32) return null
  if (!(img instanceof ArrayBuffer)) return img
  const Ctor = getTypedArrayConstructor(dt)
  if (!Ctor) throw new Error(`Unsupported datatype: ${dt}`)
  return new Ctor(img)
}

/** Real parts of interleaved COMPLEX64 or COMPLEX128 voxels, as float32. */
export function complexRealPart(
  img: ArrayBuffer | TypedVoxelArray,
  dt: number,
): Float32Array {
  const Ctor = dt === NiiDataType.DT_COMPLEX128 ? Float64Array : Float32Array
  const src =
    img instanceof ArrayBuffer
      ? new Ctor(img)
      : new Ctor(
          img.buffer as ArrayBuffer,
          img.byteOffset,
          img.byteLength / Ctor.BYTES_PER_ELEMENT,
        )
  const dst = new Float32Array(src.length / 2)
  for (let i = 0; i < dst.length; i++) dst[i] = src[2 * i]
  return dst
}

/**
 * Coerce raw NIfTI bytes to a typed view, falling back to a Uint8Array for
 * RGB/RGBA datatypes that have no per-voxel intensity. The fallback matches
 * how loaders treat those bytes elsewhere — `nii2volume` and the deferred-
 * load path in `NVControlBase.loadDeferred4DVolumes` must agree on this
 * shape, so it lives here once.
 */
export function toTypedViewOrU8(
  img: ArrayBuffer | TypedVoxelArray,
  dt: number,
): TypedVoxelArray {
  if (!(img instanceof ArrayBuffer)) return img
  return toTypedView(img, dt) ?? new Uint8Array(img)
}

/**
 * Compute robust (2%–98% histogram percentile) intensity range over a typed array slice.
 * Returns [robust_min, robust_max, global_min, global_max] in raw (unscaled) values.
 */
function robustRange(
  imgRaw: TypedVoxelArray,
  start: number,
  end: number,
): { mn: number; mx: number; nZero: number; nSkip: number } | null {
  let mn = Number.POSITIVE_INFINITY
  let mx = Number.NEGATIVE_INFINITY
  let nZero = 0
  let nSkip = 0
  for (let i = start; i < end; i++) {
    const v = imgRaw[i]
    if (!Number.isFinite(v)) {
      nSkip++
      continue
    }
    if (v === 0) nZero++
    if (v < mn) mn = v
    if (v > mx) mx = v
  }
  if (!Number.isFinite(mn) || !Number.isFinite(mx)) return null
  return { mn, mx, nZero, nSkip }
}

// A window narrower than this many bins can't place its ends to 1% of its
// width, so the histogram is redrawn over it (#992: sparse extremes such as
// 9999 for failed fits squeeze the data into a bin or two).
const MIN_WINDOW_BINS = 100
// Each redraw zooms at least ~10x (a window under 100 bins over 1001); 8
// passes reach float32 resolution and span an int32 range.
const MAX_HISTOGRAM_PASSES = 8

/**
 * Low/high (default 2%/98%) histogram percentiles of a typed array slice, in
 * raw values, or null when they coincide (a tied value: the caller shows the
 * full range). 1001 rounded bins over mn..mx; when the window spans under
 * MIN_WINDOW_BINS the histogram is redrawn over it, values outside clamped into
 * the end bins so the tail counts still hold.
 */
function histogramPercentiles(
  imgRaw: TypedVoxelArray,
  start: number,
  end: number,
  mn: number,
  mx: number,
  nZero: number,
  nSkip: number,
  loFrac = 0.02,
  hiFrac = 0.02,
  isCustom = false,
): [number, number] | null {
  const nVox = end - start
  // The population is the voxels the histogram actually holds. Zeros are
  // excluded by the original heuristic (a large zero background would otherwise
  // swallow the low percentile whole); non-finite voxels are excluded because
  // they were skipped, and counting them would push BOTH percentiles inward --
  // a store that is 80% NaN padding, as several DANDI float OCT volumes are,
  // would get a 10%-90% window while asking for 2%-98%.
  const population = nVox - nZero - nSkip
  // The default 2% tail also stays within 2% of all finite voxels, rounded
  // down: the count fslstats -r keeps (measured), without letting a lone zero
  // decide it. Caller-specified percentiles keep the plain rounded rank.
  const finite = nVox - nSkip
  const rank = (frac: number) =>
    isCustom
      ? Math.round(population * frac)
      : Math.min(Math.round(population * frac), Math.floor(finite * frac))
  const nLo = rank(loFrac)
  const nHi = rank(hiFrac)
  const nBins = 1001
  const hist = new Uint32Array(nBins)
  // Integers can't be resolved below a step of 1, floats below their epsilon.
  const isInteger = !(
    imgRaw instanceof Float32Array || imgRaw instanceof Float64Array
  )
  let lo = 0
  let hi = 0
  for (let pass = 1; ; pass++) {
    const scl = (nBins - 1) / (mx - mn)
    hist.fill(0)
    for (let i = start; i < end; i++) {
      const val = imgRaw[i]
      if (!Number.isFinite(val)) continue
      const b = Math.round((val - mn) * scl)
      hist[b < 0 ? 0 : b >= nBins ? nBins - 1 : b]++
    }
    let n = 0
    lo = 0
    while (n < nLo && lo < nBins) {
      n += hist[lo]
      lo++
    }
    lo = Math.max(0, lo - 1)
    n = 0
    hi = nBins - 1
    while (n < nHi && hi >= 0) {
      n += hist[hi]
      hi--
    }
    hi = Math.min(nBins - 1, hi + 1)
    const width = 1 / scl
    const floor = isInteger
      ? 1
      : Math.max(Math.abs(mn), Math.abs(mx)) * 2 ** -22
    if (
      hi - lo >= MIN_WINDOW_BINS ||
      pass === MAX_HISTOGRAM_PASSES ||
      width <= floor
    ) {
      if (lo >= hi) return null
      return [lo / scl + mn, hi / scl + mn]
    }
    const zoomMin = Math.max(0, lo - 1) * width + mn
    mx = Math.min(nBins - 1, hi + 1) * width + mn
    mn = zoomMin
  }
}

function scaledHistogramRange(
  imgRaw: TypedVoxelArray,
  start: number,
  end: number,
  stats: { mn: number; mx: number; nZero: number; nSkip: number },
  slope: number,
  inter: number,
  percentiles?: readonly [number, number],
): [number, number, number, number] {
  const { mn, mx, nZero, nSkip } = stats
  const mnScale = mn * slope + inter
  const mxScale = mx * slope + inter
  if (mx === mn) return [mnScale, mxScale, mnScale, mxScale]
  const window = histogramPercentiles(
    imgRaw,
    start,
    end,
    mn,
    mx,
    nZero,
    nSkip,
    percentiles ? percentiles[0] / 100 : 0.02,
    percentiles ? (100 - percentiles[1]) / 100 : 0.02,
    !!percentiles,
  )
  if (!window) return [mnScale, mxScale, mnScale, mxScale]
  return [
    window[0] * slope + inter,
    window[1] * slope + inter,
    mnScale,
    mxScale,
  ]
}

/**
 * The 2%-98% range of any sample set, all of it (no central crop), e.g. a
 * slide source's coarse-level sample: `[p2, p98, min, max]` of the finite
 * values, zeros excluded from the percentile population; null when none is finite.
 */
export function robustMinMax(
  values: TypedVoxelArray,
): [number, number, number, number] | null {
  const stats = robustRange(values, 0, values.length)
  return stats
    ? scaledHistogramRange(values, 0, values.length, stats, 1, 0)
    : null
}

/** The central half of each axis of the 3D frame at `start`, as a copy. */
function centralHalf(
  img: TypedVoxelArray,
  start: number,
  dims: number[],
): TypedVoxelArray {
  const [, nx, ny, nz] = dims
  const [bx, by, bz] = [nx, ny, nz].map((n) => Math.floor(n / 4))
  const width = nx - 2 * bx
  // Not img.slice: a Node Buffer's is a view, and this would overwrite it.
  const Ctor = (
    img instanceof Uint8Array ? Uint8Array : img.constructor
  ) as new (
    length: number,
  ) => TypedVoxelArray
  const out = new Ctor(width * (ny - 2 * by) * (nz - 2 * bz))
  let n = 0
  for (let z = bz; z < nz - bz; z++) {
    for (let y = by; y < ny - by; y++) {
      const row = start + bx + nx * (y + ny * z)
      out.set(img.subarray(row, row + width) as never, n)
      n += width
    }
  }
  return out
}

/**
 * The default window of a 3D frame, as {@link scaledHistogramRange}: the 2%-98%
 * range of the central half of each axis, as 0.x, because air around a head
 * drags the low end down and fogs renders. The whole frame decides when its
 * center is too empty or uniform to. The global range is always the whole frame's.
 */
function defaultWindow(
  img: TypedVoxelArray,
  start: number,
  hdr: NIFTI1 | NIFTI2,
  stats: { mn: number; mx: number; nZero: number; nSkip: number },
): [number, number, number, number] {
  const { scl_slope: slope, scl_inter: inter, dims } = hdr
  const center = centralHalf(img, start, dims)
  const n = center.length
  const c = robustRange(center, 0, n)
  if (c && c.mn < c.mx && Math.round((n - c.nZero - c.nSkip) * 0.02) >= 1) {
    const [lo, hi] = scaledHistogramRange(center, 0, n, c, slope, inter)
    return [lo, hi, stats.mn * slope + inter, stats.mx * slope + inter]
  }
  const end = start + dims[1] * dims[2] * dims[3]
  return scaledHistogramRange(img, start, end, stats, slope, inter)
}

/**
 * Calculates min/max intensity values from volume data.
 * Returns [robust_min, robust_max, global_min, global_max].
 * Robust values are the header's window, else the {@link defaultWindow}.
 */
export function calMinMax(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
): [number, number, number, number] {
  const imgRaw = toTypedView(img, hdr.datatypeCode)
  if (!imgRaw) return [0, 255, 0, 255] // RGB data
  const nVox3D = hdr.dims[1] * hdr.dims[2] * hdr.dims[3]
  const stats = robustRange(imgRaw, 0, nVox3D)
  if (!stats) throw new Error('infinite image')
  const mnScale = stats.mn * hdr.scl_slope + hdr.scl_inter
  const mxScale = stats.mx * hdr.scl_slope + hdr.scl_inter
  if (
    stats.mx !== stats.mn &&
    hdr.cal_min < hdr.cal_max &&
    Number.isFinite(hdr.cal_min) &&
    Number.isFinite(hdr.cal_max) &&
    (hdr.cal_max > mnScale || hdr.cal_min < mxScale)
  ) {
    return [hdr.cal_min, hdr.cal_max, mnScale, mxScale]
  }
  return defaultWindow(imgRaw, 0, hdr, stats)
}

/**
 * Robust display window for voxels whose header carries a PLACEHOLDER
 * `cal_min`/`cal_max` rather than real file metadata.
 *
 * {@link calMinMax} honours a header window when it finds one, which is correct
 * for a NIfTI whose author wrote it. A streamed volume's header is synthesized:
 * `createStreamingNVImage` stamps the caller's (or the default) window onto it
 * before a single voxel has been read, so that branch would hand back the very
 * placeholder we are trying to replace. Neutralizing the header window forces
 * the histogram path.
 *
 * Returns `[robustMin, robustMax, globalMin, globalMax]`, calibrated. Throws
 * for an all-non-finite image, like {@link calMinMax}.
 */
export function robustDisplayWindow(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer | TypedVoxelArray,
): [number, number, number, number] {
  const savedMin = hdr.cal_min
  const savedMax = hdr.cal_max
  // calMinMax adopts the header window only when cal_min < cal_max.
  hdr.cal_min = 0
  hdr.cal_max = 0
  try {
    return calMinMax(hdr, img)
  } finally {
    hdr.cal_min = savedMin
    hdr.cal_max = savedMax
  }
}

/**
 * Calculates robust min/max intensity for a specific 4D frame.
 * Returns [robust_min, robust_max, global_min, global_max].
 * Unlike calMinMax, this always computes the robust range (ignores hdr.cal_min/cal_max).
 * `percentiles` ([low, high], 0-100) of the whole frame replace the default window.
 */
export function calMinMaxFrame(
  vol: NVImage,
  frame: number,
  percentiles?: readonly [number, number],
): [number, number, number, number] {
  const hdr = vol.hdr
  const imgRaw = toTypedView(vol.img as TypedVoxelArray, hdr.datatypeCode)
  if (!imgRaw) return [0, 255, 0, 255] // RGB data
  const offset = frame * vol.nVox3D
  const end = Math.min(offset + vol.nVox3D, imgRaw.length)
  const stats = robustRange(imgRaw, offset, end)
  if (!stats) return [0, 0, 0, 0]
  if (!percentiles) return defaultWindow(imgRaw, offset, hdr, stats)
  return scaledHistogramRange(
    imgRaw,
    offset,
    end,
    stats,
    hdr.scl_slope,
    hdr.scl_inter,
    percentiles,
  )
}

/**
 * Intensity histogram of one frame of `vol.img`: `bins` equal-width bins over
 * the finite calibrated range [min, max] (the last bin includes max). Zeros
 * are counted, non-finite voxels are not. Null for RGB data or no finite voxel.
 */
export function frameHistogram(
  vol: NVImage,
  frame: number,
  bins: number,
): { counts: Uint32Array; min: number; max: number; voxels: number } | null {
  const hdr = vol.hdr
  const imgRaw = toTypedView(vol.img as TypedVoxelArray, hdr.datatypeCode)
  if (!imgRaw) return null
  const offset = frame * vol.nVox3D
  const end = Math.min(offset + vol.nVox3D, imgRaw.length)
  const stats = robustRange(imgRaw, offset, end)
  if (!stats) return null
  const { mn, mx, nSkip } = stats
  // Bins are calibrated half-open intervals from the calibrated minimum: a
  // negative slope maps the raw maximum there, so bin from it, downwards.
  // One spare bin takes the calibrated max; NaN and +-Infinity fail the test.
  const descending = hdr.scl_slope < 0
  const origin = descending ? mx : mn
  const step = mx > mn ? (descending ? -bins : bins) / (mx - mn) : 0
  const tally = new Uint32Array(bins + 1)
  for (let i = offset; i < end; i++) {
    const b = Math.floor((imgRaw[i] - origin) * step)
    if (b >= 0 && b <= bins) tally[b]++
  }
  tally[bins - 1] += tally[bins]
  const counts = tally.slice(0, bins)
  const r2c = (v: number) => v * hdr.scl_slope + hdr.scl_inter
  const [a, b] = [r2c(mn), r2c(mx)]
  return {
    counts,
    min: Math.min(a, b),
    max: Math.max(a, b),
    voxels: end - offset - nSkip,
  }
}

// ============================================================================
// Spatial Utilities
// ============================================================================

/**
 * Calculates world-space bounding box from volume dimensions and affine.
 */
export function calculateWorldExtents(
  indims: number[],
  inmat: Float32Array,
): { extentsMin: vec3; extentsMax: vec3 } {
  const dims = [indims[0] - 0.5, indims[1] - 0.5, indims[2] - 0.5]
  const v = -0.5
  const mat = mat4.create()
  mat4.transpose(mat, inmat)
  const corners = [
    [v, v, v],
    [dims[0], v, v],
    [v, dims[1], v],
    [dims[0], dims[1], v],
    [v, v, dims[2]],
    [dims[0], v, dims[2]],
    [v, dims[1], dims[2]],
    [dims[0], dims[1], dims[2]],
  ]
  const extentsMin = vec3.fromValues(Infinity, Infinity, Infinity)
  const extentsMax = vec3.fromValues(-Infinity, -Infinity, -Infinity)
  for (const corner of corners) {
    const worldCorner = vec3.create()
    vec3.transformMat4(worldCorner, corner, mat)
    vec3.min(extentsMin, extentsMin, worldCorner)
    vec3.max(extentsMax, extentsMax, worldCorner)
  }
  return { extentsMin, extentsMax }
}

// ============================================================================
// NIfTI Header/File Creation
// ============================================================================

/**
 * Converts a string to a Uint8Array buffer.
 */
function str2Buffer(str: string): Uint8Array {
  const buf = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) {
    buf[i] = str.charCodeAt(i)
  }
  return buf
}

/**
 * Creates a minimal NIfTI header with the given parameters.
 */
export function createNiftiHeader(
  dims: number[],
  pixDims: number[],
  affine: number[],
  datatypeCode: number,
  xyztUnits = 10, // mm + sec
): NIFTIHeader {
  const numBitsPerVoxel = getBitsPerVoxel(datatypeCode)

  // Convert flat affine to 4x4 array
  const affine4x4: number[][] = []
  for (let row = 0; row < 4; row++) {
    affine4x4.push([
      affine[row * 4 + 0],
      affine[row * 4 + 1],
      affine[row * 4 + 2],
      affine[row * 4 + 3],
    ])
  }

  return {
    littleEndian: true,
    dim_info: 0,
    dims: [3, dims[0], dims[1], dims[2], 1, 1, 1, 1],
    pixDims: [1, pixDims[0], pixDims[1], pixDims[2], 1, 0, 0, 0],
    intent_p1: 0,
    intent_p2: 0,
    intent_p3: 0,
    intent_code: 0,
    datatypeCode,
    numBitsPerVoxel,
    slice_start: 0,
    vox_offset: 352,
    scl_slope: 1,
    scl_inter: 0,
    slice_end: 0,
    slice_code: 0,
    xyzt_units: xyztUnits,
    cal_max: 0,
    cal_min: 0,
    slice_duration: 0,
    toffset: 0,
    description: '',
    aux_file: '',
    qform_code: 0,
    sform_code: 1,
    quatern_b: 0,
    quatern_c: 0,
    quatern_d: 0,
    qoffset_x: 0,
    qoffset_y: 0,
    qoffset_z: 0,
    affine: affine4x4,
    intent_name: '',
    magic: 'n+1',
  }
}

/**
 * Serializes a NIfTI header to a 348-byte Uint8Array.
 */
export function hdrToArrayBuffer(
  hdr: NIFTIHeader,
  isDrawing8 = false,
  isInputEndian = false,
): Uint8Array<ArrayBuffer> {
  // NIfTI-1 dims are int16: a larger one would reopen as fewer voxels.
  if (hdr.dims.some((dim) => dim > 32767)) {
    throw new Error(`NIfTI-1 cannot store dimensions ${hdr.dims.slice(1)}`)
  }
  const SHORT_SIZE = 2
  const FLOAT32_SIZE = 4
  let isLittleEndian = true
  if (isInputEndian) {
    isLittleEndian = hdr.littleEndian
  }
  const byteArray = new Uint8Array(348)
  const view = new DataView(byteArray.buffer)

  // sizeof_hdr
  view.setInt32(0, 348, isLittleEndian)
  // regular set to 'r' (ASCII 114) for Analyze compatibility
  view.setUint8(38, 114)
  // dim_info
  view.setUint8(39, hdr.dim_info)

  // dims
  for (let i = 0; i < 8; i++) {
    view.setUint16(40 + SHORT_SIZE * i, hdr.dims[i], isLittleEndian)
  }

  // intent_p1, intent_p2, intent_p3
  view.setFloat32(56, hdr.intent_p1, isLittleEndian)
  view.setFloat32(60, hdr.intent_p2, isLittleEndian)
  view.setFloat32(64, hdr.intent_p3, isLittleEndian)

  // intent_code, datatype, bitpix, slice_start
  view.setInt16(68, hdr.intent_code, isLittleEndian)
  if (isDrawing8) {
    view.setInt16(70, 2, isLittleEndian) // DT_UINT8
    view.setInt16(72, 8, isLittleEndian)
  } else {
    view.setInt16(70, hdr.datatypeCode, isLittleEndian)
    view.setInt16(72, hdr.numBitsPerVoxel, isLittleEndian)
  }
  view.setInt16(74, hdr.slice_start, isLittleEndian)

  // pixdim[8], vox_offset, scl_slope, scl_inter
  for (let i = 0; i < 8; i++) {
    view.setFloat32(76 + FLOAT32_SIZE * i, hdr.pixDims[i], isLittleEndian)
  }
  if (isDrawing8) {
    view.setFloat32(108, 352, isLittleEndian)
    view.setFloat32(112, 1.0, isLittleEndian)
    view.setFloat32(116, 0.0, isLittleEndian)
  } else {
    view.setFloat32(108, 352, isLittleEndian)
    view.setFloat32(112, hdr.scl_slope, isLittleEndian)
    view.setFloat32(116, hdr.scl_inter, isLittleEndian)
  }

  // slice_end
  view.setInt16(120, hdr.slice_end, isLittleEndian)
  // slice_code, xyzt_units
  view.setUint8(122, hdr.slice_code)
  view.setUint8(123, hdr.xyzt_units)

  // cal_max, cal_min, slice_duration, toffset
  if (isDrawing8) {
    view.setFloat32(124, 0, isLittleEndian)
    view.setFloat32(128, 0, isLittleEndian)
  } else {
    view.setFloat32(124, hdr.cal_max, isLittleEndian)
    view.setFloat32(128, hdr.cal_min, isLittleEndian)
  }
  view.setFloat32(132, hdr.slice_duration, isLittleEndian)
  view.setFloat32(136, hdr.toffset, isLittleEndian)

  // descrip and aux_file
  byteArray.set(str2Buffer(hdr.description.slice(0, 80)), 148)
  byteArray.set(str2Buffer(hdr.aux_file.slice(0, 24)), 228)
  // intent_name keeps a label table choice, e.g. 'freesurfer', on reload.
  byteArray.set(str2Buffer(hdr.intent_name.slice(0, 16)), 328)

  // qform_code, sform_code
  view.setInt16(252, hdr.qform_code, isLittleEndian)
  if (hdr.sform_code < 1) {
    view.setInt16(254, 1, isLittleEndian) // default to NIFTI_XFORM_SCANNER_ANAT
  } else {
    view.setInt16(254, hdr.sform_code, isLittleEndian)
  }

  // quatern_b, quatern_c, quatern_d, qoffset_x, qoffset_y, qoffset_z
  view.setFloat32(256, hdr.quatern_b, isLittleEndian)
  view.setFloat32(260, hdr.quatern_c, isLittleEndian)
  view.setFloat32(264, hdr.quatern_d, isLittleEndian)
  view.setFloat32(268, hdr.qoffset_x, isLittleEndian)
  view.setFloat32(272, hdr.qoffset_y, isLittleEndian)
  view.setFloat32(276, hdr.qoffset_z, isLittleEndian)

  // srow_x[4], srow_y[4], srow_z[4]
  const flattened = hdr.affine.flat()
  for (let i = 0; i < 12; i++) {
    view.setFloat32(280 + FLOAT32_SIZE * i, flattened[i], isLittleEndian)
  }

  // magic
  view.setInt32(344, 3222382, true) // "n+1\0"

  return byteArray
}

/**
 * Creates a complete NIfTI file as a Uint8Array (header + image data).
 */
export function createNiftiArray(
  dims: number[] = [256, 256, 256],
  pixDims: number[] = [1, 1, 1],
  affine: number[] = [1, 0, 0, -128, 0, 1, 0, -128, 0, 0, 1, -128, 0, 0, 0, 1],
  // Annotated: without it the default narrows the parameter to the DT_UINT8
  // literal, so a caller computing a datatype at runtime cannot pass it.
  datatypeCode: number = NiiDataType.DT_UINT8,
  img: TypedVoxelArray | Uint8Array = new Uint8Array(),
  xyztUnits = 10,
): Uint8Array<ArrayBuffer> {
  const hdr = createNiftiHeader(dims, pixDims, affine, datatypeCode, xyztUnits)
  const hdrBytes = hdrToArrayBuffer(hdr, false)

  hdr.vox_offset = Math.max(352, hdrBytes.length)
  const finalHdrBytes = hdrToArrayBuffer(hdr, false)

  if (img.length < 1) {
    return finalHdrBytes
  }

  const paddingSize = Math.max(0, hdr.vox_offset - finalHdrBytes.length)
  const padding = new Uint8Array(paddingSize)
  const imgBytes = new Uint8Array(img.buffer, img.byteOffset, img.byteLength)

  const totalLength = hdr.vox_offset + imgBytes.length
  const outputData = new Uint8Array(totalLength)

  outputData.set(finalHdrBytes, 0)
  outputData.set(padding, finalHdrBytes.length)
  outputData.set(imgBytes, hdr.vox_offset)

  return outputData
}

/**
 * Reorients a drawing bitmap from RAS order back to the volume's native voxel order.
 * If the volume is already in RAS orientation (permRAS = [1,2,3]), returns the input unchanged.
 *
 * Drawing bitmaps are stored in RAS convention. When saving to disk, we need to
 * swizzle them back to match the native voxel layout of the source volume.
 */
export function reorientDrawingToNative(
  volume: NVImage,
  drawingBytes: Uint8Array,
): Uint8Array {
  const perm = volume.permRAS
  if (!perm || (perm[0] === 1 && perm[1] === 2 && perm[2] === 3)) {
    return drawingBytes
  }
  const step = volume.img2RASstep
  const start = volume.img2RASstart
  const dimsRAS = volume.dimsRAS
  if (!step || !start || !dimsRAS) {
    log.warn('Missing RAS transformation info, cannot reorient drawing')
    return drawingBytes
  }
  const dims = volume.hdr.dims
  const nVox = dims[1] * dims[2] * dims[3]
  const nativeData = new Uint8Array(nVox)
  let rasIndex = 0
  for (let rz = 0; rz < dimsRAS[3]; rz++) {
    const zi = start[2] + rz * step[2]
    for (let ry = 0; ry < dimsRAS[2]; ry++) {
      const yi = start[1] + ry * step[1]
      for (let rx = 0; rx < dimsRAS[1]; rx++) {
        const nativeIndex = start[0] + rx * step[0] + yi + zi
        if (nativeIndex >= 0 && nativeIndex < nVox) {
          nativeData[nativeIndex] = drawingBytes[rasIndex]
        }
        rasIndex++
      }
    }
  }
  return nativeData
}

/**
 * Reorients a drawing bitmap from the volume's native voxel order to RAS order,
 * the inverse of `reorientDrawingToNative`. Used when loading a drawing file.
 */
export function reorientDrawingToRAS(
  backgroundVolume: NVImage,
  nativeBytes: Uint8Array,
): Uint8Array {
  const step = backgroundVolume.img2RASstep
  const start = backgroundVolume.img2RASstart
  const dimsRAS = backgroundVolume.dimsRAS
  const vx = dimsRAS ? dimsRAS[1] : backgroundVolume.hdr.dims[1]
  const vy = dimsRAS ? dimsRAS[2] : backgroundVolume.hdr.dims[2]
  const vz = dimsRAS ? dimsRAS[3] : backgroundVolume.hdr.dims[3]
  const nVox = vx * vy * vz
  const out = new Uint8Array(nVox)
  if (!step || !start || !dimsRAS || isIdentityPermutation(backgroundVolume)) {
    out.set(nativeBytes.subarray(0, nVox))
    return out
  }
  const s0 = start[0] + start[1] + start[2]
  const stepX = step[0]
  const stepY = step[1]
  const stepZ = step[2]
  let d = 0
  if (stepX === 1 || stepX === -1) {
    // Native x stays RAS x: copy whole rows (native set/reverse beat a loop).
    const lo = stepX === 1 ? 0 : 1 - vx
    for (let rz = 0; rz < vz; rz++)
      for (let ry = 0; ry < vy; ry++, d += vx) {
        const row = s0 + rz * stepZ + ry * stepY + lo
        out.set(nativeBytes.subarray(row, row + vx), d)
        if (stepX === -1) out.subarray(d, d + vx).reverse()
      }
    return out
  }
  for (let rz = 0; rz < vz; rz++) {
    const zi = s0 + rz * stepZ
    for (let ry = 0; ry < vy; ry++) {
      let s = zi + ry * stepY
      for (let rx = 0; rx < vx; rx++, s += stepX) out[d++] = nativeBytes[s]
    }
  }
  return out
}

/**
 * Whether two voxel->mm affines place every voxel of a `dims` grid at the same
 * mm, within `DRAWING_GRID_TOLERANCE` of a `b` voxel (as `remapDrawingToRAS`).
 */
export function isSameGrid(
  a: number[][],
  b: number[][],
  dims: number[],
): boolean {
  // Voxel units, not mm: a sheared `b` turns a small mm shift into a large
  // voxel one. Row-major storage: multiply(a, inv(b)) is (inv(b)·a)ᵀ.
  const m = Float64Array.from(b.flat())
  mat4.invert(m, m)
  mat4.multiply(m, Float64Array.from(a.flat()), m)
  for (let r = 0; r < 3; r++) {
    // Linear in the voxel, so the worst error is at a corner.
    let up = m[r * 4 + 3]
    let down = up
    for (let c = 0; c < 3; c++) {
      const term = (m[r * 4 + c] - (r === c ? 1 : 0)) * (dims[c + 1] - 1)
      up += Math.max(0, term)
      down += Math.min(0, term)
    }
    if (Math.max(up, -down) > DRAWING_GRID_TOLERANCE) return false
  }
  return true
}

// The remap's copy: whole runs, one stride add per voxel.
function copyRuns(
  out: Uint8Array,
  src: ArrayLike<number>,
  nx: number,
  ny: number,
  base: number,
  step: number[],
  lo: number[],
  hi: number[],
): void {
  // Plain reads, not destructuring: destructured bounds made the loop 6x
  // slower (bun 1.4, 37 vs 6 ms on 128x256x256).
  const dx = step[0]
  const dy = step[1]
  const dz = step[2]
  const x0 = lo[0]
  const x1 = hi[0]
  if (x0 >= x1) return
  for (let z = lo[2]; z < hi[2]; z++) {
    for (let y = lo[1]; y < hi[1]; y++) {
      let i = base + x0 * dx + y * dy + z * dz
      const row = (z * ny + y) * nx
      for (let x = x0; x < x1; x++, i += dx) out[row + x] = src[i]
    }
  }
}

/**
 * Voxel misalignment `remapDrawingToRAS` accepts. DICOM slice positions are
 * float32 and a converter's spacing estimate drifts from them: a TMTV PT
 * converts 0.013 voxel off its own slices at the far end, so a SEG on its
 * frames lands that far from the PT volume's centres. Placement stays
 * unambiguous to 0.5 voxel. A rotation, rescale or offset moving no voxel
 * centre more than this is accepted as exact; any larger one is refused.
 */
export const DRAWING_GRID_TOLERANCE = 0.05

/**
 * Copy a label bitmap on another grid (native order, `srcDims`, voxel->mm
 * `srcAffine`) onto the background's grid, in the background's RAS voxel order
 * (the drawing layout), only when that is lossless: every source voxel centre
 * must land on a background voxel centre, i.e. the background->source voxel
 * map is a signed axis permutation plus an integer offset, to within
 * `DRAWING_GRID_TOLERANCE` voxel at every voxel of the grid. Background voxels
 * outside the source are 0. Otherwise returns why not (rotation, scale or a
 * non-integer shift).
 */
export function remapDrawingToRAS(
  backgroundVolume: NVImage,
  srcBytes: ArrayLike<number>,
  srcDims: number[],
  srcAffine: number[][],
): Uint8Array | string {
  const dims = backgroundVolume.hdr.dims
  const permRAS = backgroundVolume.permRAS ?? [1, 2, 3]
  // Row-major 4x4 storage throughout: invert commutes with transpose, and
  // multiply(a, b) of transposes is (b·a)ᵀ, so m = inv(src)·back·rasToNative.
  const rasToNative = new Float64Array(16)
  rasToNative[15] = 1
  for (let p = 0; p < 3; p++) {
    const a = Math.abs(permRAS[p]) - 1
    const isFlip = permRAS[p] < 0
    rasToNative[a * 4 + p] = isFlip ? -1 : 1
    rasToNative[a * 4 + 3] = isFlip ? dims[a + 1] - 1 : 0
  }
  const backAffine = Float64Array.from(backgroundVolume.hdr.affine.flat())
  const srcInv = Float64Array.from(srcAffine.flat())
  mat4.invert(srcInv, srcInv)
  const m = new Float64Array(16)
  mat4.multiply(m, rasToNative, backAffine)
  mat4.multiply(m, m, srcInv)

  const n = [0, 1, 2].map((p) => dims[Math.abs(permRAS[p])])
  // Source axis s = offset[s] + sign[s] * (RAS axis axis[s]). The error is
  // linear over the grid, so its worst case is at a corner: the constant part
  // plus every term pushed the same way.
  const axis = [0, 0, 0]
  const sign = [0, 0, 0]
  const offset = [0, 0, 0]
  for (let s = 0; s < 3; s++) {
    let p = 0
    for (let q = 1; q < 3; q++)
      if (Math.abs(m[s * 4 + q]) > Math.abs(m[s * 4 + p])) p = q
    axis[s] = p
    if (srcDims[s + 1] === 1) {
      // One slice (e.g. a one-frame SEG): its thickness is irrelevant, only
      // its centre must land on a background centre, at RAS index `at`.
      const a = m[s * 4 + p]
      const at = -m[s * 4 + 3] / a
      let tilt = 0
      for (let q = 0; q < 3; q++)
        if (q !== p) tilt += Math.abs(m[s * 4 + q] / a) * (n[q] - 1)
      if (tilt > DRAWING_GRID_TOLERANCE) return 'rotation'
      if (Math.abs(at - Math.round(at)) > DRAWING_GRID_TOLERANCE)
        return 'non-integer shift'
      sign[s] = 1
      offset[s] = -Math.round(at)
      continue
    }
    sign[s] = Math.sign(m[s * 4 + p])
    offset[s] = Math.round(m[s * 4 + 3])
    const shift = m[s * 4 + 3] - offset[s]
    let up = shift
    let down = shift
    let isRotated = false
    let isScaled = false
    for (let q = 0; q < 3; q++) {
      // Scale over the longer grid: a one-voxel background axis has no
      // extent, yet a scaled multi-slice source puts slices between centres.
      const extent = q === p ? Math.max(n[q], srcDims[s + 1]) : n[q]
      const term = (m[s * 4 + q] - (q === p ? sign[s] : 0)) * (extent - 1)
      up += Math.max(0, term)
      down += Math.min(0, term)
      const isOff = Math.abs(term) > DRAWING_GRID_TOLERANCE
      if (q === p) isScaled = isOff
      else isRotated ||= isOff
    }
    if (Math.max(up, -down) <= DRAWING_GRID_TOLERANCE) continue
    return isRotated ? 'rotation' : isScaled ? 'scale' : 'non-integer shift'
  }
  if (new Set(axis).size !== 3) return 'rotation'

  // Per RAS axis: its stride into the source and the run that lands inside it.
  const srcStride = [1, srcDims[1], srcDims[1] * srcDims[2]]
  const step = [0, 0, 0]
  const lo = [0, 0, 0]
  const hi = [0, 0, 0] // exclusive
  let base = 0
  for (let s = 0; s < 3; s++) {
    const p = axis[s]
    step[p] = sign[s] * srcStride[s]
    base += offset[s] * srcStride[s]
    const first = sign[s] > 0 ? -offset[s] : offset[s] - srcDims[s + 1] + 1
    lo[p] = Math.max(0, first)
    hi[p] = Math.min(n[p], first + srcDims[s + 1])
  }
  const out = new Uint8Array(n[0] * n[1] * n[2])
  copyRuns(out, srcBytes, n[0], n[1], base | 0, step, lo, hi)
  return out
}

// ============================================================================
// Voxel Value Lookup
// ============================================================================

/**
 * Reads a single voxel value from a volume at RAS voxel coordinates.
 * Applies scl_slope and scl_inter scaling.
 *
 * For one-off reads. Per-sample loops inline the same native index
 * (`start + r * step + frame * nVox3D`) instead of calling this:
 * {@link residentPickSampler} and `copyRegion` (ChunkExtract.ts). Keep them in step.
 *
 * @param volume - The NVImage to read from
 * @param rx - RAS x voxel coordinate (rounded integer)
 * @param ry - RAS y voxel coordinate (rounded integer)
 * @param rz - RAS z voxel coordinate (rounded integer)
 * @param frame - 4D frame index (default 0)
 * @returns The scaled voxel intensity (luminance for packed colour), or 0 if out
 * of bounds
 */
export function getVoxelValue(
  volume: NVImage,
  rx: number,
  ry: number,
  rz: number,
  frame = 0,
): number {
  const dims = volume.dimsRAS
  // Bounds check in RAS space, streamed volumes included
  if (
    !dims ||
    rx < 0 ||
    rx >= dims[1] ||
    ry < 0 ||
    ry >= dims[2] ||
    rz < 0 ||
    rz >= dims[3]
  )
    return 0
  if (!volume.img && volume.voxelValue)
    return volume.voxelValue(rx, ry, rz).value
  if (!volume.img || !volume.img2RASstep || !volume.img2RASstart) return 0
  const dt = volume.hdr.datatypeCode
  if (dt === NiiDataType.DT_RGB24 || dt === NiiDataType.DT_RGBA32)
    return voxelIntensity(volume, frame)(rx, ry, rz)
  // Compute native flat index from RAS coordinates
  const start = volume.img2RASstart
  const step = volume.img2RASstep
  const nativeIndex =
    start[0] + rx * step[0] + start[1] + ry * step[1] + start[2] + rz * step[2]
  // Frame offset for 4D data
  const offset = nativeIndex + frame * volume.nVox3D
  const imgData = volume.img
  if (offset < 0 || offset >= imgData.length) return 0
  return imgData[offset] * volume.hdr.scl_slope + volume.hdr.scl_inter
}

/**
 * A reader of one voxel's intensity at in-range RAS (x, y, z), buffer frame `frame`,
 * chosen once for the volume: packed colour (RGB24/RGBA32) gives luminance of
 * its 3 or 4 bytes (alpha ignored), anything else the scaled scalar value.
 */
export function voxelIntensity(
  volume: NVImage,
  frame = 0,
): (x: number, y: number, z: number) => number {
  const dt = volume.hdr.datatypeCode
  const bpp =
    dt === NiiDataType.DT_RGB24 ? 3 : dt === NiiDataType.DT_RGBA32 ? 4 : 0
  const { img, img2RASstart: start, img2RASstep: step } = volume
  if (!bpp || !img || !start || !step)
    return (x, y, z) => getVoxelValue(volume, x, y, z, frame)
  const bytes = new Uint8Array(img.buffer, img.byteOffset, img.byteLength)
  const base = start[0] + start[1] + start[2] + frame * volume.nVox3D
  // ponytail: no per-voxel bounds check; callers pass in-range coordinates.
  return (x, y, z) => {
    const b = (base + x * step[0] + y * step[1] + z * step[2]) * bpp
    return (
      0.299 * (bytes[b] as number) +
      0.587 * (bytes[b + 1] as number) +
      0.114 * (bytes[b + 2] as number)
    )
  }
}

/**
 * Extract the complex FID at a RAS voxel of a spatial spectroscopic image
 * (MRSI) as an interleaved `[re, im, ...]` Float32Array, or null when the volume
 * carries no FID / the voxel is out of bounds. The output holds ALL transients in
 * the SVS / `deriveSpectroscopySeries` layout — length
 * `2 * mrsMeta.nPoints * mrsMeta.nTransients`, transient-major so sample `(t, p)`
 * is at index `2 * (t*nPoints + p)` — so the caller can average transients the
 * same way `integratePpmBandMap` does.
 *
 * The retained `complexFID` is in native order (point-major within transient
 * blocks): the same `img2RASstart`/`img2RASstep` mapping used by
 * {@link getVoxelValue} converts the RAS voxel to its native spatial index `v`,
 * and sample `(t, p)` of voxel `v` lives at complex index
 * `v + p*nVox3D + t*nVox3D*nPoints`. extractVoxelFid transposes that native
 * layout into the transient-major output above.
 */
export function extractVoxelFid(
  volume: NVImage,
  rx: number,
  ry: number,
  rz: number,
): Float32Array | null {
  const fid = volume.complexFID
  const meta = volume.mrsMeta
  if (
    !fid ||
    !meta ||
    !volume.dimsRAS ||
    !volume.img2RASstep ||
    !volume.img2RASstart
  ) {
    return null
  }
  const dims = volume.dimsRAS
  const ix = Math.round(rx)
  const iy = Math.round(ry)
  const iz = Math.round(rz)
  if (
    ix < 0 ||
    ix >= dims[1] ||
    iy < 0 ||
    iy >= dims[2] ||
    iz < 0 ||
    iz >= dims[3]
  ) {
    return null
  }
  const start = volume.img2RASstart
  const step = volume.img2RASstep
  const native =
    start[0] + ix * step[0] + start[1] + iy * step[1] + start[2] + iz * step[2]
  const nPoints = meta.nPoints
  const nTransients = meta.nTransients
  const nVox = volume.nVox3D
  // Emit ALL transients in the SVS / deriveSpectroscopySeries layout
  // (transient-major: 2*(t*nPoints+p)), read from the native MRSI complex buffer
  // (point-major within transient blocks: 2*(native + p*nVox + t*nVox*nPoints)).
  // Including every transient lets the caller average them the same way
  // integratePpmBandMap does, so the crosshair spectrum agrees with generated
  // metabolite maps. (nTransients === 1 reduces to the previous single-transient
  // behavior.)
  const out = new Float32Array(nPoints * nTransients * 2)
  for (let t = 0; t < nTransients; t++) {
    const tBase = t * nVox * nPoints
    for (let p = 0; p < nPoints; p++) {
      const ci = 2 * (native + p * nVox + tBase)
      if (ci + 1 >= fid.length) break
      const k = 2 * (t * nPoints + p)
      out[k] = fid[ci]
      out[k + 1] = fid[ci + 1]
    }
  }
  return out
}

/**
 * Read 4 raw RGBA bytes at a RAS voxel position of the shown frame (no slope/intercept).
 * Used for PAQD volumes where bytes encode region indices and probabilities.
 */
export function getVoxelRGBA(
  volume: NVImage,
  rx: number,
  ry: number,
  rz: number,
): [number, number, number, number] {
  if (
    !volume.img ||
    !volume.dimsRAS ||
    !volume.img2RASstep ||
    !volume.img2RASstart
  )
    return [0, 0, 0, 0]
  const dims = volume.dimsRAS
  if (
    rx < 0 ||
    rx >= dims[1] ||
    ry < 0 ||
    ry >= dims[2] ||
    rz < 0 ||
    rz >= dims[3]
  )
    return [0, 0, 0, 0]
  const start = volume.img2RASstart
  const step = volume.img2RASstep
  const nativeIndex =
    start[0] + rx * step[0] + start[1] + ry * step[1] + start[2] + rz * step[2]
  const raw = new Uint8Array(
    volume.img.buffer,
    volume.img.byteOffset,
    volume.img.byteLength,
  )
  const byteOffset = (nativeIndex + (volume.frame4D ?? 0) * volume.nVox3D) * 4
  if (byteOffset < 0 || byteOffset + 3 >= raw.byteLength) return [0, 0, 0, 0]
  return [
    raw[byteOffset],
    raw[byteOffset + 1],
    raw[byteOffset + 2],
    raw[byteOffset + 3],
  ]
}

/**
 * Reorient multi-byte voxel data (RGB or RGBA) from native NIfTI order to RAS order.
 * Uses img2RASstart/img2RASstep mapping (same as getVoxelRGBA for single voxels).
 * @param raw - source bytes in native order
 * @param bpp - bytes per pixel (3 for RGB, 4 for RGBA)
 * @param dimsRAS - RAS dimensions array [_, vx, vy, vz]
 * @param img2RASstart - start offsets for RAS mapping
 * @param img2RASstep - step sizes for RAS mapping
 */
export function reorientRGBA(
  raw: Uint8Array,
  bpp: number,
  dimsRAS: number[],
  img2RASstart: number[],
  img2RASstep: number[],
): Uint8Array {
  if (bpp === 3) return reorientRGB24(raw, dimsRAS, img2RASstart, img2RASstep)
  if (bpp === 4 && raw.byteOffset % 4 === 0)
    return copyWordsReorientedWhole(
      raw,
      new Uint8Array(dimsRAS[1] * dimsRAS[2] * dimsRAS[3] * 4),
      img2RASstart[0] + img2RASstart[1] + img2RASstart[2],
      dimsRAS[1],
      dimsRAS[2],
      dimsRAS[3],
      img2RASstep[0],
      img2RASstep[1],
      img2RASstep[2],
    )
  return extractChunkBytesReoriented(
    raw,
    bpp,
    [0, 0, 0],
    [dimsRAS[1], dimsRAS[2], dimsRAS[3]],
    img2RASstart,
    img2RASstep,
  )
}

/** Every frame of a volume's native-order voxels in displayed (RAS) order. */
export function voxelsInDisplayOrder(
  volume: NVImage,
  bytesPerVoxel: number,
  img: ArrayBuffer,
): ArrayBuffer {
  const { dimsRAS, img2RASstart, img2RASstep } = volume
  if (!dimsRAS || !img2RASstart || !img2RASstep) return img
  if (isIdentityPermutation(volume)) return img
  const frameBytes = dimsRAS[1] * dimsRAS[2] * dimsRAS[3] * bytesPerVoxel
  const out = new Uint8Array(img.byteLength)
  for (let at = 0; at < out.length; at += frameBytes)
    out.set(
      reorientRGBA(
        new Uint8Array(img, at, frameBytes),
        bytesPerVoxel,
        dimsRAS,
        img2RASstart,
        img2RASstep,
      ),
      at,
    )
  return out.buffer
}

/** The header for a volume's voxels in displayed (RAS) order. */
export function headerInDisplayOrder(
  volume: NVImage,
  hdr: NIFTI1 | NIFTI2,
): NIFTI1 | NIFTI2 {
  const { dimsRAS, pixDimsRAS } = volume
  if (!dimsRAS || !pixDimsRAS) return hdr
  const [, dx, dy, dz] = pixDimsRAS.map(Math.abs)
  return cloneNiftiHeader(hdr, {
    dims: [
      Math.max(3, hdr.dims[0]),
      ...dimsRAS.slice(1, 4),
      ...hdr.dims.slice(4),
    ],
    pixDims: [1, dx, dy, dz, ...hdr.pixDims.slice(4)],
    affine: [
      [dx, 0, 0, 0],
      [0, dy, 0, 0],
      [0, 0, dz, 0],
      [0, 0, 0, 1],
    ],
  })
}

// Own loop: the generic byte loop in extractChunkBytesReoriented is 8-23%
// slower for 3-byte voxels.
function reorientRGB24(
  raw: Uint8Array,
  dimsRAS: number[],
  img2RASstart: number[],
  img2RASstep: number[],
): Uint8Array {
  const vx = dimsRAS[1]
  const vy = dimsRAS[2]
  const vz = dimsRAS[3]
  const out = new Uint8Array(vx * vy * vz * 3)
  const startSum = img2RASstart[0] + img2RASstart[1] + img2RASstart[2]
  const stepX3 = img2RASstep[0] * 3
  const stepY = img2RASstep[1]
  const stepZ = img2RASstep[2]
  let d = 0
  for (let z = 0; z < vz; z++) {
    const baseZ = startSum + z * stepZ
    for (let y = 0; y < vy; y++) {
      let s = (baseZ + y * stepY) * 3
      for (let x = 0; x < vx; x++, s += stepX3) {
        out[d++] = raw[s]
        out[d++] = raw[s + 1]
        out[d++] = raw[s + 2]
      }
    }
  }
  return out
}

// ============================================================================
// RAS-ordered intensity data
// ============================================================================

/**
 * A CPU pick sampler over a resident volume's displayed frame, shaped like a
 * streamed volume's `pickSampler`: world mm in, the value above the window
 * floor out (0 is transparent). Null when the voxels are not on the CPU.
 */
export function residentPickSampler(
  volume: NVImage,
): ((x: number, y: number, z: number) => number) | null {
  const { img, dimsRAS: d, img2RASstart: start, img2RASstep: step } = volume
  if (!img || !d || !start || !step || !volume.matRAS) return null
  // Inverted once here: mm2vox inverts per call, and this runs per ray step.
  const inv = mat4.invert(
    mat4.create(),
    mat4.transpose(mat4.create(), volume.matRAS),
  )
  if (!inv) return null
  // The frame the renderer shows (chunkFetch.ts reads the same one).
  const base =
    start[0] + start[1] + start[2] + (volume.frame4D ?? 0) * volume.nVox3D
  const [, nx, ny, nz] = d
  const [s0, s1, s2] = step
  const dt = volume.hdr.datatypeCode
  if (dt === NiiDataType.DT_RGB24 || dt === NiiDataType.DT_RGBA32) {
    // Native voxel index under a mm point, or -1 outside the volume.
    const nativeAt = (x: number, y: number, z: number): number => {
      const ix = Math.round(inv[0] * x + inv[4] * y + inv[8] * z + inv[12])
      const iy = Math.round(inv[1] * x + inv[5] * y + inv[9] * z + inv[13])
      const iz = Math.round(inv[2] * x + inv[6] * y + inv[10] * z + inv[14])
      if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz)
        return -1
      return base + ix * s0 + iy * s1 + iz * s2
    }
    // Bytes read in place: getVoxelRGBA allocates a view per call.
    const bytes = new Uint8Array(img.buffer, img.byteOffset, img.byteLength)
    if (dt === NiiDataType.DT_RGB24) {
      const alpha = rgbAlphaLut(volume.calMin, volume.calMax)
      return (x, y, z) => {
        const i = nativeAt(x, y, z) * 3
        return i < 0 ? 0 : alpha[Math.max(bytes[i], bytes[i + 1], bytes[i + 2])]
      }
    }
    return (x, y, z) => {
      const i = nativeAt(x, y, z)
      return i < 0 ? 0 : bytes[i * 4 + 3]
    }
  }
  const slope = volume.hdr.scl_slope
  const inter = volume.hdr.scl_inter
  // Hot loop (once per ray step): this inlines getVoxelValue's native index
  // rather than calling it. The call, with its per-call checks, measured ~4x
  // slower on a RAS Float32 volume (1M samples, 22 vs 6 ms), and nativeAt ~2x.
  // Outside voxels return 0 before windowing: getVoxelValue's 0 sentinel would
  // become visible under a negative calMin.
  return (x, y, z) => {
    const ix = Math.round(inv[0] * x + inv[4] * y + inv[8] * z + inv[12])
    const iy = Math.round(inv[1] * x + inv[5] * y + inv[9] * z + inv[13])
    const iz = Math.round(inv[2] * x + inv[6] * y + inv[10] * z + inv[14])
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return 0
    const value = img[base + ix * s0 + iy * s1 + iz * s2] * slope + inter
    // Read the window live: the app may re-window after the pick starts.
    const calMin = volume.calMin ?? 0
    return value > calMin ? value - calMin : 0
  }
}

/**
 * The 4D frame on show: an on-demand volume (`frameSource`) keeps one frame in
 * buffer slot 0, so `frame4D` stays 0 while its source's frame changes.
 */
export function shownFrame(vol: NVImage): number {
  return vol.frameSource?.frame ?? vol.frame4D ?? 0
}

/** `vol` viewed at its displayed 4D frame (getImageDataRAS reads frame 0). */
export function displayedFrame(vol: NVImage): NVImage {
  const n = vol.nVox3D
  if (!vol.frame4D || !n || !vol.img) return vol
  const start = vol.frame4D * n
  return { ...vol, img: vol.img.subarray(start, start + n) } as NVImage
}

/**
 * Return the volume's 3D voxel data as a Float32Array in RAS voxel order.
 *
 * When the volume's native storage order already matches RAS (identity
 * permutation, no flips), the original `img` data is wrapped directly —
 * zero copies. Otherwise a reordered Float32Array is allocated.
 *
 * The returned array has length `dimsRAS[1] * dimsRAS[2] * dimsRAS[3]`
 * and is indexed as `data[rx + ry*dimX + rz*dimX*dimY]`.
 *
 * Values are **raw** (not scaled by scl_slope/scl_inter).
 */
export function getImageDataRAS(volume: NVImage): Float32Array | null {
  if (
    !volume.img ||
    !volume.dimsRAS ||
    !volume.img2RASstep ||
    !volume.img2RASstart
  ) {
    return null
  }
  const step = volume.img2RASstep
  const start = volume.img2RASstart
  const vx = volume.dimsRAS[1]
  const vy = volume.dimsRAS[2]
  const vz = volume.dimsRAS[3]
  const nVox = vx * vy * vz
  if (
    isIdentityPermutation(volume) &&
    volume.img instanceof Float32Array &&
    volume.img.length >= nVox
  ) {
    // Zero-copy: img is already Float32 in RAS order
    return volume.img.length === nVox
      ? volume.img
      : volume.img.subarray(0, nVox)
  }
  // Reorder into a new Float32Array
  const src = volume.img
  const out = new Float32Array(nVox)
  let rasIdx = 0
  for (let rz = 0; rz < vz; rz++) {
    const zi = start[2] + rz * step[2]
    for (let ry = 0; ry < vy; ry++) {
      const yi = start[1] + ry * step[1]
      for (let rx = 0; rx < vx; rx++) {
        const nativeIdx = start[0] + rx * step[0] + yi + zi
        out[rasIdx++] = Number(src[nativeIdx])
      }
    }
  }
  return out
}

/**
 * The part of {@link getImageDataRAS} inside `box` (inclusive RAS voxel
 * indices, within the volume): a Float32Array of the box's size, x fastest,
 * read straight from the volume's storage. A caller that works on a small
 * region of a large non-float volume avoids the whole-volume Float32 copy.
 *
 * Values are **raw** (not scaled by scl_slope/scl_inter).
 */
export function getImageDataRASRegion(
  volume: NVImage,
  box: VoxelBox,
): Float32Array | null {
  if (
    !volume.img ||
    !volume.dimsRAS ||
    !volume.img2RASstep ||
    !volume.img2RASstart
  ) {
    return null
  }
  assertVoxelBoxInGrid(box, [
    volume.dimsRAS[1],
    volume.dimsRAS[2],
    volume.dimsRAS[3],
  ])
  const step = volume.img2RASstep
  const start = volume.img2RASstart
  const src = volume.img
  const [sx, sy, sz] = voxelBoxSize(box)
  const out = new Float32Array(sx * sy * sz)
  let o = 0
  for (let rz = box.min[2]; rz <= box.max[2]; rz++) {
    const zi = start[2] + rz * step[2]
    for (let ry = box.min[1]; ry <= box.max[1]; ry++) {
      const yi = start[1] + ry * step[1]
      for (let rx = box.min[0]; rx <= box.max[0]; rx++) {
        out[o++] = Number(src[start[0] + rx * step[0] + yi + zi])
      }
    }
  }
  return out
}

// ============================================================================
// Label Centroid Computation
// ============================================================================

type Vec3 = [number, number, number]

/**
 * Turn per-LUT-index sums `[sx, sy, sz, weight]` into centroids by label name.
 * Indices sharing a name pool into one region; unnamed and empty ones are dropped.
 */
export function labelCentroidsByName(
  acc: Float64Array,
  labels: string[],
  toMm: (x: number, y: number, z: number) => Vec3 = (x, y, z) => [x, y, z],
): Record<string, Vec3> {
  const pooled: Record<string, number[]> = {}
  for (let k = 0; k < acc.length / 4; k++) {
    const name = labels[k]
    if (!name || acc[k * 4 + 3] === 0) continue
    pooled[name] ??= [0, 0, 0, 0]
    for (let c = 0; c < 4; c++) pooled[name][c] += acc[k * 4 + c]
  }
  const centroids: Record<string, Vec3> = {}
  for (const [name, [sx, sy, sz, w]] of Object.entries(pooled))
    centroids[name] = toMm(sx / w, sy / w, sz / w)
  return centroids
}

/**
 * Compute center-of-mass (in mm) for each label region in a volume's shown frame.
 * For standard label volumes: each voxel with a valid label index contributes equally.
 * For PAQD volumes: each voxel contributes to up to two regions, weighted by probability.
 * Sums RAS voxel coordinates per label index and maps each mean through matRAS
 * once: vox2mm is affine, so the mean commutes with it.
 */
export function computeVolumeLabelCentroids(
  volume: NVImage,
): Record<string, Vec3> {
  const lut = volume.colormapLabel
  const img = volume.img
  const start = volume.img2RASstart
  const step = volume.img2RASstep
  const m = volume.matRAS
  if (!lut?.labels || !m || !volume.dimsRAS || !img || !start || !step)
    return {}

  const labels = lut.labels
  const lutMin = lut.min ?? 0
  const nLabel = Math.max(
    0,
    (lut.max ?? labels.length - 1 + lutMin) - lutMin + 1,
  )
  const vx = volume.dimsRAS[1],
    vy = volume.dimsRAS[2],
    vz = volume.dimsRAS[3]
  const frameStart = (volume.frame4D ?? 0) * vx * vy * vz
  const base = frameStart + start[0] + start[1] + start[2]
  const acc = new Float64Array(nLabel * 4)

  if (isPaqd(volume.hdr)) {
    const raw = new Uint8Array(img.buffer, img.byteOffset, img.byteLength)
    for (let rz = 0; rz < vz; rz++) {
      for (let ry = 0; ry < vy; ry++) {
        const row = base + ry * step[1] + rz * step[2]
        for (let rx = 0; rx < vx; rx++) {
          const b = (row + rx * step[0]) * 4
          // Primary region in bytes 0/2, secondary in 1/3.
          for (let r = 0; r < 2; r++) {
            const w = raw[b + 2 + r]
            const k = raw[b + r] - lutMin
            if (w === 0 || k < 0 || k >= nLabel) continue
            acc[k * 4] += rx * w
            acc[k * 4 + 1] += ry * w
            acc[k * 4 + 2] += rz * w
            acc[k * 4 + 3] += w
          }
        }
      }
    }
  } else {
    const slope = volume.hdr.scl_slope
    const inter = volume.hdr.scl_inter
    for (let rz = 0; rz < vz; rz++) {
      for (let ry = 0; ry < vy; ry++) {
        const row = base + ry * step[1] + rz * step[2]
        for (let rx = 0; rx < vx; rx++) {
          const k = Math.round(img[row + rx * step[0]] * slope + inter) - lutMin
          // Negated so a NaN voxel is skipped too.
          if (!(k >= 0 && k < nLabel)) continue
          acc[k * 4] += rx
          acc[k * 4 + 1] += ry
          acc[k * 4 + 2] += rz
          acc[k * 4 + 3] += 1
        }
      }
    }
  }

  return labelCentroidsByName(acc, labels, (rx, ry, rz) => [
    m[0] * rx + m[1] * ry + m[2] * rz + m[3],
    m[4] * rx + m[5] * ry + m[6] * rz + m[7],
    m[8] * rx + m[9] * ry + m[10] * rz + m[11],
  ])
}

/**
 * Resample raw PAQD RGBA32 bytes into the base volume's coordinate space
 * using nearest-neighbor sampling. This performs
 * NO color lookup or easing — the raw bytes (idx1, idx2, prob1, prob2) are
 * copied directly. GPU shaders perform LUT lookup and easing at render time.
 *
 * @param raw - PAQD overlay bytes in RAS order (4 bytes per voxel: R=idx1, G=idx2, B=prob1, A=prob2)
 * @param dimsOut - output dimensions [vx, vy, vz] (base volume RAS dims)
 * @param ovDims - overlay dimensions [vx, vy, vz] (PAQD volume RAS dims)
 * @param mtx - 4x4 overlay transform matrix (column-major, from calculateOverlayTransformMatrix)
 */
export function paqdResampleRaw(
  raw: Uint8Array,
  dimsOut: number[],
  ovDims: number[],
  mtx: Float32Array,
): Uint8Array {
  const [vxOut, vyOut, vzOut] = dimsOut
  const [vxOv, vyOv, vzOv] = ovDims
  const nVoxOut = vxOut * vyOut * vzOut
  const out = new Uint8Array(nVoxOut * 4)
  for (let z = 0; z < vzOut; z++) {
    const fz = (z + 0.5) / vzOut
    for (let y = 0; y < vyOut; y++) {
      const fy = (y + 0.5) / vyOut
      for (let x = 0; x < vxOut; x++) {
        const fx = (x + 0.5) / vxOut
        const ox = fx * mtx[0] + fy * mtx[1] + fz * mtx[2] + mtx[3]
        const oy = fx * mtx[4] + fy * mtx[5] + fz * mtx[6] + mtx[7]
        const oz = fx * mtx[8] + fy * mtx[9] + fz * mtx[10] + mtx[11]
        const outOff = (x + y * vxOut + z * vxOut * vyOut) * 4
        if (ox < 0 || ox > 1 || oy < 0 || oy > 1 || oz < 0 || oz > 1) {
          continue // out array is zero-initialized
        }
        const ix = Math.min(Math.floor(ox * vxOv), vxOv - 1)
        const iy = Math.min(Math.floor(oy * vyOv), vyOv - 1)
        const iz = Math.min(Math.floor(oz * vzOv), vzOv - 1)
        const inOff = (ix + iy * vxOv + iz * vxOv * vyOv) * 4
        out[outOff] = raw[inOff]
        out[outOff + 1] = raw[inOff + 1]
        out[outOff + 2] = raw[inOff + 2]
        out[outOff + 3] = raw[inOff + 3]
      }
    }
  }
  return out
}

/**
 * Build a 256-entry padded RGBA LUT from a colormapLabel.
 * Entry i maps label index i → RGBA color. Indices outside the source range
 * are transparent (0,0,0,0). This eliminates labelMin from shader uniforms.
 *
 * @param lut - Source LUT (RGBA8, 4 bytes per entry)
 * @param lutMin - Minimum label index in source LUT
 */
export function buildPaqdLut256(
  lut: Uint8ClampedArray,
  lutMin: number,
): Uint8Array {
  const out = new Uint8Array(256 * 4) // zero-initialized (transparent)
  const srcLen = lut.length / 4
  for (let i = 0; i < srcLen; i++) {
    const destIdx = lutMin + i
    if (destIdx >= 0 && destIdx < 256) {
      const dOff = destIdx * 4
      const sOff = i * 4
      out[dOff] = lut[sOff]
      out[dOff + 1] = lut[sOff + 1]
      out[dOff + 2] = lut[sOff + 2]
      out[dOff + 3] = lut[sOff + 3]
    }
  }
  return out
}

/**
 * Remove hidden labels from resampled PAQD voxels (idx1, idx2, prob1, prob2)
 * as if the file never had them: a hidden primary takes the secondary, and a
 * freed slot becomes label 0 at probability 0, PAQD's empty slot. Why: see
 * "Hidden labels" in notes/agents/colormaps-and-drawing.md.
 */
export function dropHiddenPaqdLabels(
  data: Uint8Array,
  hiddenLabels: number[],
): void {
  const isHidden = new Uint8Array(256)
  for (const value of hiddenLabels) isHidden[value] = 1
  for (let i = 0; i < data.length; i += 4) {
    if (isHidden[data[i + 1]]) {
      data[i + 1] = 0
      data[i + 3] = 0
    }
    if (isHidden[data[i]]) {
      data[i] = data[i + 3] ? data[i + 1] : 0
      data[i + 2] = data[i + 3]
      data[i + 1] = 0
      data[i + 3] = 0
    }
  }
}
