import * as NVCmaps from '@/cmap/NVCmaps'
import { log } from '@/logger'
import { COLORMAP_TYPE } from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import { objectId } from '@/volume/dataVersion'
import {
  type ModulationTextureParams,
  modulationFitsTextureLimit,
} from '@/volume/modulation'
import { isIdentityPermutation } from '@/volume/reorient'
import { reorientRGBA, rgbAlphaLut, rgbToRgba } from '@/volume/utils'

export function computeNegRange(nvimage: NVImage): {
  mnNeg: number
  mxNeg: number
} {
  let mnNeg = 0
  let mxNeg = 0
  if (nvimage.colormapNegative && nvimage.colormapNegative.length > 0) {
    mnNeg = Math.min(-nvimage.calMin, -nvimage.calMax)
    mxNeg = Math.max(-nvimage.calMin, -nvimage.calMax)
    const calMinNeg = nvimage.calMinNeg as number
    const calMaxNeg = nvimage.calMaxNeg as number
    if (Number.isFinite(calMinNeg) && Number.isFinite(calMaxNeg)) {
      mnNeg = Math.min(calMinNeg, calMaxNeg)
      mxNeg = Math.max(calMinNeg, calMaxNeg)
    }
  }
  // The shaders read an empty range as "no negative colormap" and draw below
  // mxNeg, so equal limits need a sliver: then values at the limit draw too.
  if (mnNeg === mxNeg && mnNeg < 0) mxNeg = mnNeg * (1 - 2 ** -20)
  return { mnNeg, mxNeg }
}

/**
 * Width of a label LUT texture. The LUT wraps into rows of this many entries,
 * so an atlas whose IDs span more than the GPU's maximum texture width
 * (8192 is common under WebGPU) still uploads. Mirrored as a literal in the
 * orient shaders.
 */
export const LABEL_LUT_WIDTH = 256

/** A label LUT padded to whole rows of {@link LABEL_LUT_WIDTH} texels. */
export function labelLutTexels(lut: Uint8ClampedArray): {
  data: Uint8Array<ArrayBuffer>
  width: number
  height: number
} {
  const height = Math.max(1, Math.ceil(lut.length / 4 / LABEL_LUT_WIDTH))
  const data = new Uint8Array(LABEL_LUT_WIDTH * height * 4)
  data.set(lut)
  return { data, width: LABEL_LUT_WIDTH, height }
}

export type OrientUniforms = {
  slope: number
  intercept: number
  calMin: number
  calMax: number
  mnNeg: number
  mxNeg: number
  isAlphaThreshold: number
  isColorbarFromZero: number
  overlayOpacity: number
  isLabel: number
  labelMin: number
  labelWidth: number
  /** Alpha of generated label colours outside the table; 0 = not drawn. */
  offTableAlpha: number
  /** Label-boundary probe distance in input voxels; 0 = filled regions. */
  atlasOutline: number
}

/** Compute orient shader uniform values from an NVImage. Shared by both backends. */
export function buildOrientUniforms(
  nvimage: NVImage,
  overlayOpacity = 1,
): OrientUniforms {
  const { mnNeg, mxNeg } = computeNegRange(nvimage)
  const colormapType = nvimage.colormapType ?? 0
  const isLabelVol =
    nvimage.colormapLabel !== null && nvimage.colormapLabel !== undefined
  return {
    slope: nvimage.hdr.scl_slope,
    intercept: nvimage.hdr.scl_inter,
    calMin: nvimage.calMin,
    calMax: nvimage.calMax,
    mnNeg,
    mxNeg,
    isAlphaThreshold:
      colormapType === COLORMAP_TYPE.ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN
        ? 1.0
        : 0.0,
    isColorbarFromZero: colormapType !== COLORMAP_TYPE.MIN_TO_MAX ? 1.0 : 0.0,
    overlayOpacity,
    isLabel: isLabelVol ? 1.0 : 0.0,
    labelMin: isLabelVol ? (nvimage.colormapLabel?.min ?? 0) : 0,
    labelWidth: isLabelVol ? (nvimage.colormapLabel?.lut?.length ?? 0) / 4 : 0,
    offTableAlpha: NVCmaps.offTableAlpha(nvimage) / 255,
    // Only a label volume takes the outline branch, so a stray value on a
    // scalar volume is dropped here rather than in each shader.
    atlasOutline: isLabelVol ? Math.max(0, nvimage.atlasOutline ?? 0) : 0,
  }
}

export function prepareRGBAData(nvimage: NVImage): {
  rgbaData: Uint8Array
  texDims: number[]
} {
  if (!nvimage.img2RASstep || !nvimage.img2RASstart || !nvimage.dimsRAS) {
    throw new Error('prepareRGBAData: missing RAS mapping')
  }
  const dimsIn = [
    nvimage.dims[1] ?? 0,
    nvimage.dims[2] ?? 0,
    nvimage.dims[3] ?? 0,
  ]
  const dimsOut = [nvimage.dimsRAS[1], nvimage.dimsRAS[2], nvimage.dimsRAS[3]]
  const nVox3D = dimsIn[0] * dimsIn[1] * dimsIn[2]
  const isRAS = isIdentityPermutation(nvimage)

  const dt = nvimage.hdr.datatypeCode
  if (!nvimage.img) {
    throw new Error('prepareRGBAData: nvimage.img is null')
  }
  // Only the displayed 4D frame: img holds every frame back to back.
  const frameBytes = nVox3D * (dt === 128 ? 3 : 4)
  const nFrames = Math.max(
    1,
    Math.floor(nvimage.img.byteLength / Math.max(1, frameBytes)),
  )
  const frame = Math.min(Math.max(0, nvimage.frame4D ?? 0), nFrames - 1)
  const raw = new Uint8Array(
    nvimage.img.buffer,
    nvimage.img.byteOffset + frame * frameBytes,
    Math.min(frameBytes, nvimage.img.byteLength),
  )

  let rgbaData: Uint8Array
  if (dt === 128) {
    // RGB: calMin..calMax windows the brightness into alpha
    const rgb = isRAS
      ? raw
      : reorientRGBA(
          raw,
          3,
          nvimage.dimsRAS,
          nvimage.img2RASstart,
          nvimage.img2RASstep,
        )
    rgbaData = rgbToRgba(
      rgb,
      rgbAlphaLut(nvimage.calMin, nvimage.calMax),
      nVox3D,
    )
  } else if (dt === 2304) {
    // RGBA: 4 bytes per voxel
    rgbaData = isRAS
      ? raw
      : reorientRGBA(
          raw,
          4,
          nvimage.dimsRAS,
          nvimage.img2RASstart,
          nvimage.img2RASstep,
        )
  } else {
    throw new Error(`prepareRGBAData: NIfTI datatype ${dt} not RGB/RGBA`)
  }

  // Apply modulation if present (brightness/opacity scaled by another volume)
  const modData = nvimage._modulationData as Float32Array | null | undefined
  if (modData) {
    // An RAS-ordered RGBA volume passes its own img bytes through; scale a
    // copy so the volume's voxels are not modulated again on every upload.
    if (rgbaData === raw) rgbaData = raw.slice()
    const nVox = (isRAS ? dimsIn : dimsOut).reduce((a, b) => a * b, 1)
    const len = Math.min(nVox, modData.length)
    for (let i = 0; i < len; i++) {
      const m = modData[i]
      rgbaData[i * 4] = Math.round(rgbaData[i * 4] * m)
      rgbaData[i * 4 + 1] = Math.round(rgbaData[i * 4 + 1] * m)
      rgbaData[i * 4 + 2] = Math.round(rgbaData[i * 4 + 2] * m)
      // Alpha is NOT modulated — it may encode sign polarity bits (V1 vectors)
    }
  }

  const texDims = isRAS ? dimsIn : dimsOut
  return { rgbaData, texDims }
}

/**
 * Key over every input of {@link prepareRGBAData}: the `img` buffer identity,
 * offset, length and data version, the 4D frame, the datatype, an RGB volume's
 * window (its alpha), the native and RAS dims, the RAS mapping, and the
 * identity of the CPU modulation array. A
 * renderer that keeps an RGB/RGBA volume's texture skips the upload while it
 * is unchanged.
 */
export function rgbaTextureKey(nvimage: NVImage): string {
  const img = nvimage.img
  const mod = nvimage._modulationData
  return [
    img ? objectId(img.buffer) : 0,
    img?.byteOffset ?? 0,
    img?.byteLength ?? 0,
    nvimage._dataVersion ?? 0,
    nvimage.frame4D ?? 0,
    nvimage.hdr.datatypeCode,
    nvimage.hdr.datatypeCode === 128 ? [nvimage.calMin, nvimage.calMax] : '',
    nvimage.dims?.slice(1, 4).join('x') ?? '',
    nvimage.dimsRAS?.slice(1, 4).join('x') ?? '',
    nvimage.img2RASstart?.join(',') ?? '',
    nvimage.img2RASstep?.join(',') ?? '',
    mod ? objectId(mod) : 0,
  ].join('|')
}

export function dimensionsMatch(
  a: readonly number[],
  b: readonly number[],
): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

export function orientColormapKey(nvimage: NVImage): string {
  if (nvimage.colormapLabel !== null && nvimage.colormapLabel !== undefined) {
    const label = NVCmaps.shownLabelLut(nvimage)
    return label
      ? `label:${objectId(label)}:${objectId(label.lut)}`
      : 'label:none'
  }
  return `${NVCmaps.colormapKey(nvimage.colormap)}:${NVCmaps.colormapKey(nvimage.colormapNegative)}:${nvimage.isColormapInverted ? 1 : 0}`
}

export function filterSupportedModulation(
  mod: ModulationTextureParams | null,
  maxTexture3D: number,
  backend: string,
): ModulationTextureParams | null {
  if (modulationFitsTextureLimit(mod, maxTexture3D)) return mod
  log.warn(
    `modulation disabled: grid ${mod?.dims.join('x')} exceeds ${backend} max 3D texture size (${maxTexture3D})`,
  )
  return null
}

/**
 * An RGB/RGBA volume's RGBA8 texture, kept across updates so new voxels are
 * written into it instead of a new allocation.
 */
export type RGBATextureCache<TTex> = {
  texture: TTex
  texDims: number[]
  /** rgbaTextureKey of the voxels last written. */
  key: string
}

export function prepareRGBATextureCacheBase<TTex>(
  nvimage: NVImage,
  existing: RGBATextureCache<TTex> | null,
  create: (texDims: readonly number[]) => TTex,
  write: (
    texture: TTex,
    rgbaData: Uint8Array,
    texDims: readonly number[],
  ) => void,
  destroy: (texture: TTex) => void,
): RGBATextureCache<TTex> {
  const key = rgbaTextureKey(nvimage)
  if (existing && existing.key === key) return existing
  const { rgbaData, texDims } = prepareRGBAData(nvimage)
  let cache = existing
  if (!cache || !dimensionsMatch(cache.texDims, texDims)) {
    if (existing) destroy(existing.texture)
    cache = { texture: create(texDims), texDims, key }
  }
  write(cache.texture, rgbaData, texDims)
  cache.key = key
  return cache
}
