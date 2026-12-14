import { calculateOverlayTransformMatrix } from '@/math/NVTransforms'
import type { NVImage } from '@/NVTypes'
import { computeNegRange } from '@/view/NVOrient'
import { isRgbaDatatype } from '@/view/NVRenderVolumeData'
import { objectId } from './dataVersion'
import { getTypedArrayConstructor } from './utils'

/** Identity 4x4 (column-major); shared by both backends' modulation prepass. */
export const IDENTITY_MTX = new Float32Array([
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1,
])

/** Modulation modes (must match the `modulation`/`modMode` shader uniforms). */
const MOD_RGB = 1
const MOD_ALPHA = 2

/** True for volumes whose colour is pre-baked RGB/RGBA (modulated CPU-side). */
function isRgbaTarget(vol: NVImage): boolean {
  return isRgbaDatatype(vol.hdr.datatypeCode)
}

/** True for label/atlas volumes — the colormap prepass returns before the
 * modulation block, so modulation has no visual effect on them. */
function isLabelTarget(vol: NVImage): boolean {
  return vol.colormapLabel !== null && vol.colormapLabel !== undefined
}

/**
 * Window on |value| for a modulator's negative voxels, or null when it has no
 * negative colormap (negatives then sit below the positive window). As in
 * NiiVue 0.x, a two-sided threshold map modulates by magnitude.
 */
function negativeWindow(mod: NVImage): { min: number; range: number } | null {
  if (!mod.colormapNegative) return null
  const { mnNeg, mxNeg } = computeNegRange(mod)
  const range = mxNeg - mnNeg
  return range > 0 ? { min: -mxNeg, range } : null
}

/**
 * Resolved parameters for sampling a modulator in the scalar colormap prepass:
 * the [0,1] weight (modulator native order), the modulator's native dims, the
 * output->modulator texture matrix, the mode (1=RGB, 2=alpha), and a cache key.
 */
export type ModulationTextureParams = {
  weight: Float32Array
  dims: [number, number, number]
  mtx: Float32Array
  mode: number
  key: string
}

/** Whether a modulation grid fits in a backend's native 3D texture limit. */
export function modulationFitsTextureLimit(
  mod: ModulationTextureParams | null,
  maxTextureDimension3D: number,
): boolean {
  return (
    mod === null ||
    mod.dims.every((dim) => dim > 0 && dim <= maxTextureDimension3D)
  )
}

/**
 * Build the modulation sampling parameters for a target volume, or null when it
 * has no (resolvable) modulator. `baseVol` is the background volume that defines
 * the prepass output grid; the matrix maps that grid to the modulator's native
 * texture coordinates (same convention as the intensity volume's transform).
 */
export function buildModulationParams(
  vol: NVImage,
  baseVol: NVImage,
  volumes: NVImage[],
): ModulationTextureParams | null {
  if (!vol.modulationImage || !vol._modulationWeight) return null
  if (isLabelTarget(vol)) return null // label prepass ignores modulation
  const mod = volumes.find((v) => v.id === vol.modulationImage)
  if (!mod) return null
  const dims: [number, number, number] = [
    mod.hdr.dims[1] ?? 0,
    mod.hdr.dims[2] ?? 0,
    mod.hdr.dims[3] ?? 0,
  ]
  if (vol._modulationWeight.length !== dims[0] * dims[1] * dims[2]) return null
  return {
    weight: vol._modulationWeight,
    dims,
    mtx: calculateOverlayTransformMatrix(baseVol, mod) as Float32Array,
    mode: vol.modulateAlpha ? MOD_ALPHA : MOD_RGB,
    key: vol._modulationWeightKey ?? '',
  }
}

/** Resolve and validate a volume's modulator image, or null if unusable. */
function resolveModulator(
  volumes: NVImage[],
  id: string,
  requireRAS: boolean,
): NVImage | null {
  const mod = volumes.find((v) => v.id === id)
  if (!mod?.img) return null
  if (requireRAS && (!mod.dimsRAS || !mod.img2RASstep || !mod.img2RASstart))
    return null
  if (!getTypedArrayConstructor(mod.hdr.datatypeCode)) return null
  return mod
}

/** Cache-key prefix covering every modulator field shared by RAS and native weight paths. */
function modulationBaseKey(
  mod: NVImage,
  neg: { min: number; range: number } | null,
): string {
  const img = mod.img as NonNullable<NVImage['img']>
  return [
    mod.id,
    objectId(img.buffer),
    img.byteOffset,
    img.byteLength,
    mod._dataVersion ?? 0,
    mod.hdr.datatypeCode,
    mod.hdr.scl_slope,
    mod.hdr.scl_inter,
    mod.calMin,
    mod.calMax,
    neg?.min,
    neg?.range,
    mod.frame4D ?? 0,
  ].join(':')
}

/** Fill RAS-order `result` for a two-sided modulator: negatives use the |value| window. */
function magnitudeDataRAS(
  result: Float32Array,
  mod: NVImage,
  imgData: ArrayLike<number>,
  frameOffset: number,
  range: number,
  neg: { min: number; range: number },
): void {
  const dims = mod.dimsRAS as number[]
  const start = mod.img2RASstart as number[]
  const step = mod.img2RASstep as number[]
  const slope = mod.hdr.scl_slope
  const inter = mod.hdr.scl_inter
  const calMin = mod.calMin
  const negMin = neg.min
  const negRange = neg.range
  let rasIdx = 0
  for (let rz = 0; rz < dims[3]; rz++) {
    const bz = frameOffset + start[0] + start[1] + start[2] + rz * step[2]
    for (let ry = 0; ry < dims[2]; ry++) {
      let s = bz + ry * step[1]
      for (let rx = 0; rx < dims[1]; rx++, s += step[0]) {
        const scaled = imgData[s] * slope + inter
        const w =
          scaled < 0 ? (-scaled - negMin) / negRange : (scaled - calMin) / range
        result[rasIdx++] = w > 0 ? (w > 1 ? 1 : w) : 0
      }
    }
  }
}

/**
 * Fill RAS-order `result` for a one-sided modulator. Kept out of the volume
 * loop: inline there, a modulator with a second orientation ran 2.5-7x slower.
 */
function linearDataRAS(
  result: Float32Array,
  mod: NVImage,
  imgData: ArrayLike<number>,
  frameOffset: number,
  range: number,
): void {
  const dims = mod.dimsRAS as number[]
  const start = mod.img2RASstart as number[]
  const step = mod.img2RASstep as number[]
  const slope = mod.hdr.scl_slope
  const inter = mod.hdr.scl_inter
  const calMin = mod.calMin
  let rasIdx = 0
  for (let rz = 0; rz < dims[3]; rz++) {
    const bz = frameOffset + start[0] + start[1] + start[2] + rz * step[2]
    for (let ry = 0; ry < dims[2]; ry++) {
      let s = bz + ry * step[1]
      for (let rx = 0; rx < dims[1]; rx++, s += step[0]) {
        const w = (imgData[s] * slope + inter - calMin) / range
        // NaN voxel (common in processed float overlays) -> 0, not NaN.
        result[rasIdx++] = w > 0 ? (w > 1 ? 1 : w) : 0
      }
    }
  }
}

/**
 * Compute RAS-order modulation data for RGB/RGBA (V1 tensor) targets. Consumed
 * CPU-side in `prepareRGBAData`. Scalar overlays use {@link computeModulationWeights}
 * instead, so non-RGB/RGBA targets are skipped here (the array would be unused).
 */
export function computeModulationData(volumes: NVImage[]): void {
  for (const vol of volumes) {
    const mod =
      vol.modulationImage && isRgbaTarget(vol)
        ? resolveModulator(volumes, vol.modulationImage, true)
        : null
    if (!mod) {
      vol._modulationData = null
      vol._modulationDataKey = undefined
      continue
    }
    const dims = mod.dimsRAS as number[]
    const start = mod.img2RASstart as number[]
    const step = mod.img2RASstep as number[]
    const neg = negativeWindow(mod)
    // Everything the loop below reads. An unchanged key keeps the array, so
    // caches keyed on its identity (rgbaTextureKey) are not invalidated on
    // every GPU update.
    const key = `${modulationBaseKey(mod, neg)}:${dims.join(',')}:${start.join(',')}:${step.join(',')}:${mod.nVox3D}`
    if (vol._modulationData && vol._modulationDataKey === key) continue
    vol._modulationDataKey = key
    const imgData = mod.img as unknown as ArrayLike<number>
    const nVoxRAS = dims[1] * dims[2] * dims[3]
    const result = new Float32Array(nVoxRAS)
    const range = mod.calMax - mod.calMin
    // `!(range > 0)` also catches NaN windows (range<=0 alone would let NaN through).
    if (!(range > 0)) {
      result.fill(1)
      vol._modulationData = result
      continue
    }
    let src = imgData
    let frameOffset = (mod.frame4D ?? 0) * mod.nVox3D
    if (frameOffset < 0 || frameOffset + nVoxRAS > imgData.length) {
      // Voxels past the end of the image read as 0, so the inter-derived
      // weight still applies there (as in computeModulationWeights).
      const frame = new Float32Array(nVoxRAS)
      if (frameOffset >= 0 && frameOffset < imgData.length) {
        frame.set((mod.img as Float32Array).subarray(frameOffset))
      }
      src = frame
      frameOffset = 0
    }
    if (neg !== null) {
      magnitudeDataRAS(result, mod, src, frameOffset, range, neg)
      vol._modulationData = result
      continue
    }
    linearDataRAS(result, mod, src, frameOffset, range)
    vol._modulationData = result
  }
}

/** Fill `weight` for a two-sided modulator: negatives use the |value| window. */
function magnitudeWeights(
  weight: Float32Array,
  imgData: ArrayLike<number>,
  frameOffset: number,
  slope: number,
  inter: number,
  calMin: number,
  range: number,
  neg: { min: number; range: number },
  pow: number,
): void {
  const negMin = neg.min
  const negRange = neg.range
  const validLen = Math.min(
    weight.length,
    Math.max(0, imgData.length - frameOffset),
  )
  for (let i = 0; i < validLen; i++) {
    const scaled = imgData[i + frameOffset] * slope + inter
    const w =
      scaled < 0 ? (-scaled - negMin) / negRange : (scaled - calMin) / range
    const clamped = w > 0 ? (w > 1 ? 1 : w) : 0
    weight[i] = pow === 1 ? clamped : clamped ** pow
  }
  if (validLen < weight.length) {
    const w =
      inter < 0 ? (-inter - negMin) / negRange : (inter - calMin) / range
    const clamped = w > 0 ? (w > 1 ? 1 : w) : 0
    weight.fill(pow === 1 ? clamped : clamped ** pow, validLen)
  }
}

/**
 * Compute the scalar-overlay modulation weight for every volume that has
 * `modulationImage` set. Unlike {@link computeModulationData} (RAS order, used
 * by the RGB/RGBA CPU path), this produces a Float32 weight in the MODULATOR's
 * NATIVE voxel order so the scalar colormap prepass can upload it as an R32F
 * texture and sample it through the modulator's overlay transform matrix — the
 * same mechanism the prepass already uses for the intensity volume, so it is
 * correct for any co-registered grid.
 *
 * Weight = clamp((mod*slope+inter - calMin) / (calMax - calMin), 0, 1) ^ pow,
 * where pow = max(1, |modulateAlpha|) (matching the original NiiVue). When the
 * modulator has a negative colormap, a negative value is weighted by its
 * magnitude within the negative window instead. The result
 * is cached on `vol._modulationWeight` keyed by `vol._modulationWeightKey`; the
 * computation is skipped when the key is unchanged.
 */
export function computeModulationWeights(volumes: NVImage[]): void {
  for (const vol of volumes) {
    // RGB/RGBA (V1) targets use the CPU `_modulationData` path; label volumes'
    // colormap prepass returns before the modulation block — skip both here.
    const mod =
      vol.modulationImage && !isRgbaTarget(vol) && !isLabelTarget(vol)
        ? resolveModulator(volumes, vol.modulationImage, false)
        : null
    if (!mod) {
      vol._modulationWeight = null
      vol._modulationWeightKey = undefined
      continue
    }
    const pow = Math.max(1, Math.abs(vol.modulateAlpha ?? 0))
    const neg = negativeWindow(mod)
    // Key on the modulator's data identity, dims, scaling, frame, window, and exponent.
    const key = `${modulationBaseKey(mod, neg)}:${mod.dims[1]}:${mod.dims[2]}:${mod.dims[3]}:${pow}`
    if (vol._modulationWeight && vol._modulationWeightKey === key) continue
    const imgData = mod.img as unknown as ArrayLike<number>
    const nVox3D = mod.nVox3D
    const frameOffset = (mod.frame4D ?? 0) * nVox3D
    const slope = mod.hdr.scl_slope
    const inter = mod.hdr.scl_inter
    const range = mod.calMax - mod.calMin
    const weight = new Float32Array(nVox3D)
    // `!(range > 0)` also catches NaN windows (range<=0 alone would let NaN through).
    if (!(range > 0)) {
      weight.fill(1)
    } else if (neg === null) {
      const calMin = mod.calMin
      const validLen = Math.min(
        nVox3D,
        Math.max(0, imgData.length - frameOffset),
      )
      for (let i = 0; i < validLen; i++) {
        // NaN voxel (common in processed float overlays) -> 0, not NaN.
        const w = (imgData[i + frameOffset] * slope + inter - calMin) / range
        const clamped = w > 0 ? (w > 1 ? 1 : w) : 0
        weight[i] = pow === 1 ? clamped : clamped ** pow
      }
      if (validLen < nVox3D) {
        const w = (inter - calMin) / range
        const clamped = w > 0 ? (w > 1 ? 1 : w) : 0
        weight.fill(pow === 1 ? clamped : clamped ** pow, validLen)
      }
    } else {
      magnitudeWeights(
        weight,
        imgData,
        frameOffset,
        slope,
        inter,
        mod.calMin,
        range,
        neg,
        pow,
      )
    }
    vol._modulationWeight = weight
    vol._modulationWeightKey = key
  }
}
