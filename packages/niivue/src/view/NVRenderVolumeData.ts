import { shownLabelLut } from '@/cmap/NVCmaps'
import { log } from '@/logger'
import * as NVTransforms from '@/math/NVTransforms'
import type { NVImage } from '@/NVTypes'
import {
  buildPaqdLut256,
  dropHiddenPaqdLabels,
  paqdResampleRaw,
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

type PaqdData = { paqdData: Uint8Array; lut256: Uint8Array }

function preparePaqdAtlas(
  baseVol: NVImage,
  vol: NVImage,
  dimsOut: number[],
): PaqdData | null {
  if (!vol.img || !vol.colormapLabel) return null
  // This matrix maps to the file's own voxel order, so sample the stored bytes.
  const mtx = NVTransforms.calculateOverlayTransformMatrix(baseVol, vol)
  const raw = new Uint8Array(
    vol.img.buffer,
    vol.img.byteOffset,
    vol.img.byteLength,
  )
  const frameBytes = 4 * vol.nVox3D
  const frameStart = (vol.frame4D ?? 0) * frameBytes
  const ovDims = vol.hdr.dims.slice(1, 4)
  const paqdData = paqdResampleRaw(
    raw.subarray(frameStart, frameStart + frameBytes),
    dimsOut,
    ovDims,
    mtx as Float32Array,
  )
  if (vol.hiddenLabels?.length) dropHiddenPaqdLabels(paqdData, vol.hiddenLabels)
  // `??` only narrows the type: colormapLabel is set on this path.
  const label = shownLabelLut(vol) ?? vol.colormapLabel
  return { paqdData, lut256: buildPaqdLut256(label.lut, label.min ?? 0) }
}

/**
 * The drawn PAQD atlases as one RGBA layer and colour table. Several atlases
 * have the labels they show renumbered from 1, and a voxel keeps its two
 * likeliest.
 */
export function preparePaqdOverlayData(
  baseVol: NVImage,
  vols: readonly NVImage[],
  dimsOut: number[],
): PaqdData | null {
  if (vols.length === 1) return preparePaqdAtlas(baseVol, vols[0], dimsOut)
  const paqdData = new Uint8Array(4 * dimsOut[0] * dimsOut[1] * dimsOut[2])
  const lut256 = new Uint8Array(4 * 256)
  let numSlots = 1
  for (const vol of vols) {
    const atlas = preparePaqdAtlas(baseVol, vol, dimsOut)
    if (!atlas) continue
    const slots = shownPaqdSlots(atlas, numSlots)
    const end = numSlots + slots.filter(Boolean).length
    if (end > 256) {
      log.warn(`${vol.name} not drawn: PAQD atlases share 255 labels`)
      continue
    }
    numSlots = end
    slots.forEach((slot, label) => {
      if (slot)
        lut256.set(atlas.lut256.subarray(4 * label, 4 * label + 4), 4 * slot)
    })
    mergePaqdVoxels(paqdData, atlas.paqdData, slots)
  }
  return { paqdData, lut256 }
}

/** Slot of each label with a colour and a voxel, from `first`; 0 for others. */
function shownPaqdSlots({ paqdData, lut256 }: PaqdData, first: number) {
  const isUsed = new Uint8Array(256)
  for (let i = 0; i < paqdData.length; i += 4) {
    if (paqdData[i + 2]) isUsed[paqdData[i]] = 1
    if (paqdData[i + 3]) isUsed[paqdData[i + 1]] = 1
  }
  const slots = new Uint16Array(256)
  let next = first
  for (let label = 0; label < 256; label++)
    if (isUsed[label] && lut256[4 * label + 3]) slots[label] = next++
  return slots
}

/** Insert `src`'s labels into `out`, renumbered, by probability. */
function mergePaqdVoxels(
  out: Uint8Array,
  src: Uint8Array,
  slots: Uint16Array,
): void {
  for (let i = 0; i < src.length; i += 4) {
    for (let k = i; k < i + 2; k++) {
      const slot = slots[src[k]]
      const prob = src[k + 2]
      if (!slot || !prob) continue
      if (prob > out[i + 2]) {
        out[i + 1] = out[i]
        out[i + 3] = out[i + 2]
        out[i] = slot
        out[i + 2] = prob
      } else if (prob > out[i + 3]) {
        out[i + 1] = slot
        out[i + 3] = prob
      }
    }
  }
}
