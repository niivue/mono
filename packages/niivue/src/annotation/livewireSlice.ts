// Extract the current 2D slice into a voxel-grid image for the live-wire tool,
// with the coordinate mapping between the annotation slice-2D (mm) space and the
// grid. The grid is the volume's in-plane voxel lattice on the shown voxel
// layer, so the live-wire snaps at native resolution and maps cleanly back to
// annotation coords. The plane and its maps are stats.ts's voxelPlane.

import type { AnnotationPoint, NVImage } from '@/NVTypes'
import { voxelIntensity } from '@/volume/utils'
import { buildScissorsCost, type ScissorsCost } from './livewire'
import { voxelPlane } from './stats'

export type LivewireSlice = {
  image: Float32Array
  /** cornerstone's scissors edge terms, for the Dijkstra field. */
  scissors: ScissorsCost
  width: number
  height: number
  /** The voxel layer sampled. */
  depthVox: number
  /** The 4D frame shown when sampled (`shownFrame`): stale once it changes. */
  frame: number
  /** Slice-2D point -> continuous grid pixel, on the shown voxel plane. */
  toVox: (pt: AnnotationPoint) => AnnotationPoint
  /** Grid pixel -> slice-2D point, the exact inverse of `toVox`. */
  toSlice2D: (gx: number, gy: number) => AnnotationPoint
}

/**
 * The 4D frame on show: an on-demand volume (`frameSource`) keeps one frame in
 * buffer slot 0, so `frame4D` stays 0 while its source's frame changes.
 */
export function shownFrame(volume: NVImage): number {
  return volume.frameSource?.frame ?? volume.frame4D ?? 0
}

/**
 * Build the live-wire grid for voxel layer `depthVox` (the shown plane) of
 * the displayed 4D frame, with its maps to and from slice-2D points. Returns
 * null if the volume lacks the needed geometry or the layer is out of range.
 */
export function extractLivewireSlice(
  volume: NVImage,
  sliceType: number,
  depthVox: number,
): LivewireSlice | null {
  const plane = voxelPlane(volume, sliceType, depthVox)
  if (!plane) return null
  const { dims, ax0, ax1, depthDim } = plane
  const width = dims[ax0 + 1]
  const height = dims[ax1 + 1]
  const image = new Float32Array(width * height)
  const read = voxelIntensity(volume, volume.frame4D ?? 0)
  const ras: [number, number, number] = [0, 0, 0]
  ras[depthDim] = depthVox
  for (let j = 0; j < height; j++) {
    ras[ax1] = j
    for (let i = 0; i < width; i++) {
      ras[ax0] = i
      const v = read(ras[0], ras[1], ras[2])
      // No data (NaN) is flat ground for the edge cost.
      image[j * width + i] = Number.isFinite(v) ? v : 0
    }
  }

  return {
    image,
    // Through the display window, as cornerstone uses the viewport's VOI.
    scissors: buildScissorsCost(
      image,
      width,
      height,
      volume.calMin,
      volume.calMax,
    ),
    width,
    height,
    depthVox,
    frame: shownFrame(volume),
    toVox: plane.toVox,
    toSlice2D: plane.toSlice2D,
  }
}

/** Annotation slice-2D point -> grid pixel (clamped to the image). */
export function slice2DToGrid(
  slice: LivewireSlice,
  pt: AnnotationPoint,
): { x: number; y: number } {
  const v = slice.toVox(pt)
  const x = Math.min(slice.width - 1, Math.max(0, Math.round(v.x)))
  const y = Math.min(slice.height - 1, Math.max(0, Math.round(v.y)))
  return { x, y }
}

/** Grid pixel -> annotation slice-2D point (mm). */
export function gridToSlice2D(
  slice: LivewireSlice,
  gx: number,
  gy: number,
): AnnotationPoint {
  return slice.toSlice2D(gx, gy)
}
