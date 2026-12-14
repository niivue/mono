/**
 * Running the magic wand on part of a volume.
 *
 * A wand with a maximum distance, or one kept to a slice, cannot reach past a
 * box around its seed. Cutting that box out of the drawing and the image and
 * filling inside it gives the same voxels as filling the whole volume, at a
 * cost that follows the box instead of the volume.
 */

import type { DrawingDims } from './drawing'
import type { MagicWandOptions } from './magicWand'

/** An inclusive box of RAS voxel indices (NiiVue's `VoxelBox`). */
export interface VoxelBox {
  min: [number, number, number]
  max: [number, number, number]
}

/** Dimensions of the grid `box` covers. */
export function boxDims(box: VoxelBox): DrawingDims {
  return {
    dimX: box.max[0] - box.min[0] + 1,
    dimY: box.max[1] - box.min[1] + 1,
    dimZ: box.max[2] - box.min[2] + 1,
  }
}

/**
 * The smallest box a wand from `seed` stays inside: `maxDistanceMM` either
 * side of the seed along each axis (the whole axis when it is infinite), one
 * voxel thick across the slice when `is2D`, clipped to the volume. Null when
 * the seed is outside the volume, where the wand fills nothing.
 */
export function magicWandBox(
  seed: [number, number, number],
  dims: DrawingDims,
  options: MagicWandOptions = {},
  voxelSizeMM?: [number, number, number],
): VoxelBox | null {
  const size = [dims.dimX, dims.dimY, dims.dimZ]
  if (seed.some((v, a) => v < 0 || v >= size[a])) return null
  const { maxDistanceMM = Number.POSITIVE_INFINITY, is2D = false } = options
  // sliceAxis: 0 = axial (z fixed), 1 = coronal (y), 2 = sagittal (x).
  const fixedAxis = is2D ? 2 - (options.sliceAxis ?? 0) : -1
  const box: VoxelBox = { min: [0, 0, 0], max: [0, 0, 0] }
  for (let a = 0; a < 3; a++) {
    // Rounded up: a voxel the distance test would keep is never cut off.
    const reach =
      a === fixedAxis
        ? 0
        : // The wand tests distance squared, so a negative limit reaches as far.
          Math.ceil(Math.abs(maxDistanceMM) / (voxelSizeMM?.[a] ?? 1))
    box.min[a] = Math.max(0, seed[a] - reach)
    box.max[a] = Math.min(size[a] - 1, seed[a] + reach)
  }
  return box
}

/** Copy the voxels of `box` out of a RAS-ordered volume into `out`, x fastest. */
export function cropBox<T extends Uint8Array | Float32Array>(
  volume: ArrayLike<number>,
  dims: DrawingDims,
  box: VoxelBox,
  out: T,
): T {
  const { dimX } = boxDims(box)
  let o = 0
  for (let z = box.min[2]; z <= box.max[2]; z++) {
    for (let y = box.min[1]; y <= box.max[1]; y++) {
      const row = (z * dims.dimY + y) * dims.dimX + box.min[0]
      for (let x = 0; x < dimX; x++) out[o++] = volume[row + x]
    }
  }
  return out
}
