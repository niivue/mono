import { log } from '@/logger'
import type { NVImage } from '@/NVTypes'
import * as NVVolume from '@/volume/NVVolume'
import {
  applyDrawUndo,
  type DrawUndoDirty,
  type DrawUndoEntry,
  encodeDrawUndo,
} from './undoBricks'
import { growVoxelBox, type VoxelBox } from './voxelBox'

export interface AddUndoBitmapParams {
  drawBitmap: Uint8Array | null
  dims: readonly [number, number, number]
  drawUndoBitmaps: DrawUndoEntry[]
  currentDrawUndoBitmap: number
  maxDrawUndoBitmaps: number
  drawFillOverwrites: boolean
  base: DrawUndoEntry | null
  dirty: DrawUndoDirty
}

export interface AddUndoBitmapResult {
  drawUndoBitmaps: DrawUndoEntry[]
  currentDrawUndoBitmap: number
  // The voxels the non-overwriting merge changed, or null.
  mergedBox: VoxelBox | null
}

export interface ClearUndoBitmapsResult {
  drawUndoBitmaps: DrawUndoEntry[]
  currentDrawUndoBitmap: number
}

export function clearAllUndoBitmaps(
  drawUndoBitmaps: DrawUndoEntry[],
  maxDrawUndoBitmaps: number,
): ClearUndoBitmapsResult {
  return {
    drawUndoBitmaps: drawUndoBitmaps.map(() => []),
    currentDrawUndoBitmap: maxDrawUndoBitmaps,
  }
}

/** Push a snapshot of `drawBitmap`, merging the current entry's labels back first when fills do not overwrite. */
export function addUndoBitmap(
  params: AddUndoBitmapParams,
): AddUndoBitmapResult {
  const {
    drawBitmap,
    dims,
    drawUndoBitmaps,
    currentDrawUndoBitmap: currentIndex,
    maxDrawUndoBitmaps,
    drawFillOverwrites,
    base,
  } = params
  let { dirty } = params

  if (!drawBitmap || drawBitmap.length < 1) {
    log.debug('addUndoBitmap error: No drawing open')
    return {
      drawUndoBitmaps,
      currentDrawUndoBitmap: currentIndex,
      mergedBox: null,
    }
  }

  let mergedBox: VoxelBox | null = null
  const current = drawUndoBitmaps[currentIndex]
  if (!drawFillOverwrites && current?.length) {
    mergedBox = applyDrawUndo(current, drawBitmap, dims, base, dirty, true)
    if (mergedBox && dirty !== 'all') {
      dirty = growVoxelBox(dirty, ...mergedBox.min, 0)
      growVoxelBox(dirty, ...mergedBox.max, 0)
    }
  }

  let newCurrentIndex = currentIndex + 1
  if (newCurrentIndex >= maxDrawUndoBitmaps) {
    newCurrentIndex = 0
  }
  const newDrawUndoBitmaps = [...drawUndoBitmaps]
  newDrawUndoBitmaps[newCurrentIndex] = encodeDrawUndo(
    drawBitmap,
    dims,
    base,
    dirty,
  )

  return {
    drawUndoBitmaps: newDrawUndoBitmaps,
    currentDrawUndoBitmap: newCurrentIndex,
    mergedBox,
  }
}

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
  return NVVolume.nii2volume(clonedHdr, img, 'drawing')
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
