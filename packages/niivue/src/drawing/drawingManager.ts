import type { NVImage } from '@/NVTypes'
import * as NVVolume from '@/volume/NVVolume'

export function createDrawingVolume(backgroundVolume: NVImage): NVImage {
  const clonedHdr = JSON.parse(JSON.stringify(backgroundVolume.hdr))
  clonedHdr.datatypeCode = 2 // DT_UINT8
  clonedHdr.numBitsPerVoxel = 8
  clonedHdr.scl_slope = 1
  clonedHdr.scl_inter = 0
  clonedHdr.cal_min = 0
  clonedHdr.cal_max = 0
  clonedHdr.dims[0] = 3
  clonedHdr.dims[4] = 1
  clonedHdr.dims[5] = 1
  clonedHdr.dims[6] = 1
  const nVox3D = clonedHdr.dims[1] * clonedHdr.dims[2] * clonedHdr.dims[3]
  const img = new Uint8Array(nVox3D)
  const drawing = NVVolume.nii2volume(clonedHdr, img, 'drawing')
  drawing.spatialUnit = backgroundVolume.spatialUnit
  drawing._isUnitGuess = backgroundVolume._isUnitGuess
  drawing.isOrientationUnknown = backgroundVolume.isOrientationUnknown
  return drawing
}

export function getDrawingBitmap(vol: NVImage): Uint8Array {
  if (!(vol.img instanceof Uint8Array)) {
    throw new Error('Drawing volume img is not a Uint8Array')
  }
  return vol.img
}

export function validateDrawingDimensions(
  drawingDims: number[],
  backgroundDims: number[],
): boolean {
  return (
    drawingDims[1] === backgroundDims[1] &&
    drawingDims[2] === backgroundDims[2] &&
    drawingDims[3] === backgroundDims[3]
  )
}
