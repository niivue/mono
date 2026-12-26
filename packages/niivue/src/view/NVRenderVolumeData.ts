import { shownLabelLut } from '@/cmap/NVCmaps'
import * as NVTransforms from '@/math/NVTransforms'
import type { NVImage } from '@/NVTypes'
import { isIdentityPermutation } from '@/volume/reorient'
import {
  buildPaqdLut256,
  dropHiddenPaqdLabels,
  paqdResampleRaw,
  reorientRGBA,
} from '@/volume/utils'

export function isRgbaDatatype(datatypeCode: number): boolean {
  return datatypeCode === 128 || datatypeCode === 2304
}

/**
 * Matrix from `baseVol` texture coordinates to an RGB/RGBA volume's texture,
 * or null when a nearest resample would change nothing. Unlike a scalar's, that
 * texture is in RAS order (prepareRGBAData), so its corners come from `matRAS`.
 */
export function rgbaOverlayMatrix(
  baseVol: NVImage,
  vol: NVImage,
): Float32Array | null {
  const { dimsRAS, matRAS } = vol
  if (vol === baseVol || !dimsRAS || !matRAS || !baseVol.dimsRAS) return null
  const [, nx, ny, nz] = dimsRAS
  const corner = (x: number, y: number, z: number) =>
    NVTransforms.vox2mm(vol, [x - 0.5, y - 0.5, z - 0.5], matRAS)
  const mtx = NVTransforms.calculateOverlayTransformMatrix(baseVol, {
    ...vol,
    mm000: corner(0, 0, 0),
    mm100: corner(nx, 0, 0),
    mm010: corner(0, ny, 0),
    mm001: corner(0, 0, nz),
  }) as Float32Array
  const isSameVoxels = [nx, ny, nz].every((n, row) => {
    if (baseVol.dimsRAS?.[row + 1] !== n) return false
    let shift = 0
    for (let col = 0; col < 4; col++)
      shift += Math.abs(mtx[row * 4 + col] - (row === col ? 1 : 0))
    return shift * n < 0.5
  })
  return isSameVoxels ? null : mtx
}

export function preparePaqdOverlayData(
  baseVol: NVImage,
  vol: NVImage,
  dimsOut: number[],
): { paqdData: Uint8Array; lut256: Uint8Array } | null {
  if (
    !vol.img ||
    !vol.dimsRAS ||
    !vol.img2RASstep ||
    !vol.img2RASstart ||
    !vol.colormapLabel
  ) {
    return null
  }

  const mtx = NVTransforms.calculateOverlayTransformMatrix(baseVol, vol)
  const isRAS = isIdentityPermutation(vol)
  let raw = new Uint8Array(
    vol.img.buffer,
    vol.img.byteOffset,
    vol.img.byteLength,
  )
  if (!isRAS) {
    raw = reorientRGBA(raw, 4, vol.dimsRAS, vol.img2RASstart, vol.img2RASstep)
  }
  const ovDims = [vol.dimsRAS[1], vol.dimsRAS[2], vol.dimsRAS[3]]
  const paqdData = paqdResampleRaw(raw, dimsOut, ovDims, mtx as Float32Array)
  if (vol.hiddenLabels?.length) dropHiddenPaqdLabels(paqdData, vol.hiddenLabels)
  // `??` only narrows the type: colormapLabel is set on this path.
  const label = shownLabelLut(vol) ?? vol.colormapLabel
  return {
    paqdData,
    lut256: buildPaqdLut256(label.lut, label.min ?? 0),
  }
}
