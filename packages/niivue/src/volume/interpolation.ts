import { isPaqd, NiiIntentCode } from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import { isVolumeDrawn } from '@/view/NVVolumeVisibility'

/** 2D slice filtering for the background texture and the combined overlay texture. */
export type SliceInterpolation = { background: boolean; overlay: boolean }

/**
 * Whether 2D slices should sample this volume nearest-neighbour. An explicit
 * `isNearestInterpolation` wins; otherwise categorical data (a
 * NIFTI_INTENT_LABEL header or a label colormap) is nearest, because blending
 * neighbouring label colours shows colours no label has, and continuous data
 * is linear.
 */
export function isNearestVolume(
  vol: Pick<NVImage, 'hdr' | 'colormapLabel' | 'isNearestInterpolation'>,
): boolean {
  return (
    vol.isNearestInterpolation ??
    (vol.hdr.intent_code === NiiIntentCode.NIFTI_INTENT_LABEL ||
      !!vol.colormapLabel)
  )
}

/**
 * Resolve the 2D filters for one frame. Overlays share a single blended
 * texture, so it is nearest when any visible overlay is: nearest never shows a
 * value absent from the data. PAQD volumes have their own texture and are
 * skipped. `forceNearest` is the scene-wide `volumeIsNearestInterpolation`.
 */
export function sliceInterpolation(
  volumes: readonly NVImage[],
  forceNearest: boolean,
): SliceInterpolation {
  if (forceNearest) return { background: true, overlay: true }
  const [background, ...overlays] = volumes
  return {
    background: !!background && isNearestVolume(background),
    overlay: overlays.some(
      (v) => isVolumeDrawn(v) && !isPaqd(v.hdr) && isNearestVolume(v),
    ),
  }
}

/**
 * Whether reslicing overlay `vol` onto the grid of `base` through the orient
 * matrix `mtx` blends the 8 voxels around each output voxel. Never for label
 * IDs, nor where every output voxel lands on an input voxel's centre, since one
 * read gives the same value. The shaders ignore it for RGB(A) data.
 */
export function isSmoothReslice(
  vol: NVImage,
  base: NVImage,
  mtx: ArrayLike<number>,
  forceNearest: boolean,
): boolean {
  return (
    !forceNearest &&
    !vol.colormapLabel &&
    !isNearestVolume(vol) &&
    !isVoxelAligned(
      mtx,
      vol.hdr.dims.slice(1, 4),
      (base.dimsRAS as number[]).slice(1, 4),
    )
  )
}

/** Whether `mtx` (output to input texture coordinates, in rows) puts every
 * output voxel within a hundredth of a voxel of an input voxel's centre. */
function isVoxelAligned(
  mtx: ArrayLike<number>,
  dimsIn: readonly number[],
  dimsOut: readonly number[],
): boolean {
  const offGrid = (x: number): number => Math.abs(x - Math.round(x))
  return dimsIn.every((sizeIn, row) => {
    let start = mtx[row * 4 + 3] * sizeIn - 0.5
    let drift = 0
    for (let axis = 0; axis < 3; axis++) {
      const step = (mtx[row * 4 + axis] * sizeIn) / dimsOut[axis]
      start += step / 2
      drift += offGrid(step) * (dimsOut[axis] - 1)
    }
    return offGrid(start) + drift < 0.01
  })
}
