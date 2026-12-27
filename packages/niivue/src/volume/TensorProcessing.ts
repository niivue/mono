/**
 * TensorProcessing module
 *
 * Handles diffusion tensor and vector field processing.
 * Provides explicit V1 vector conversion for formats (like AFNI) that lack
 * NIfTI intent codes for automatic detection.
 */

import { log } from '@/logger'
import type { NVImage } from '@/NVTypes'
import { convertFloat32RGBVector } from './NVVolume'

/**
 * Convert a 3-frame float32 volume to V1 (eigenvector) RGBA representation,
 * with optional per-axis sign flips.
 *
 * Uses the same conversion as the automatic NIfTI intent_code 2003 path
 * (convertFloat32RGBVector), but works on already-loaded NVImage data for
 * formats like AFNI that lack intent codes.
 *
 * @param nvImage - The NVImage instance to convert in-place
 * @param isFlipX - Flip X component (default: false)
 * @param isFlipY - Flip Y component (default: false)
 * @param isFlipZ - Flip Z component (default: false)
 * @returns true if successful, false if V1 data is not available
 */
export function loadImgV1(
  nvImage: NVImage,
  isFlipX = false,
  isFlipY = false,
  isFlipZ = false,
): boolean {
  const v1 =
    nvImage.v1 ??
    (nvImage.nFrame4D === 3 && nvImage.img instanceof Float32Array
      ? nvImage.img
      : undefined)
  if (!v1) {
    log.warn('Image does not have V1 data')
    return false
  }
  // Convert using shared RGBA encoding without cloning v1 (handles flips, slope/intercept, NaN, sign encoding)
  const result = convertFloat32RGBVector(
    nvImage.hdr,
    v1,
    isFlipX,
    isFlipY,
    isFlipZ,
  )
  // Apply converted header and image back to the volume
  nvImage.hdr = result.hdr
  nvImage.img = result.img
  nvImage.nFrame4D = 1
  nvImage.nTotalFrame4D = 1
  // One frame now: a frame picked before would read past the RGBA image.
  nvImage.frame4D = 0
  nvImage.dims = result.hdr.dims.slice(0, 4)
  // RGBA32 data: cal_min/cal_max are nominal (not used for colormap lookup)
  nvImage.cal_min = 0
  nvImage.cal_max = 255
  nvImage.robust_min = 0
  nvImage.robust_max = 255
  nvImage.global_min = 0
  nvImage.global_max = 255
  return true
}
