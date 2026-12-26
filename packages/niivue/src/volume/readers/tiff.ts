import * as nifti from 'nifti-reader-js'
import { log } from '@/logger'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  openTiff,
  readTiffVolume,
  tiffChannelCount,
  tiffTimepointCount,
  tiffVolumeAffine,
} from '../tiffVolume'
import { NIFTI_UNITS_MICRON, withSpatialUnits } from '../utils'

export const extensions = ['tif', 'tiff', 'lsm']
export const type = 'nii'

/**
 * Read a TIFF, OME-TIFF, ImageJ stack or Zeiss LSM as a single volume.
 *
 * Every IFD becomes one z plane. A multi-channel file yields its FIRST channel
 * only, because a volume reader returns one volume; load every channel as its
 * own volume with `loadTiffVolumes` instead. Spacing is in micrometres -
 * see `notes/ome-tiff-format.md`.
 */
export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  _pairedImgData: ArrayBuffer | null = null,
): Promise<{
  hdr: NIFTI1 | NIFTI2
  img: ArrayBuffer | TypedVoxelArray
  isOrientationUnknown: true
}> {
  const source = await openTiff(buffer)
  const channels = tiffChannelCount(source)
  const timepoints = tiffTimepointCount(source, [0])
  if (channels > 1) {
    log.warn(
      `TIFF has ${channels} channels; loading channel 0 only. Use loadTiffVolumes to load them all.`,
    )
  }
  if (timepoints > 1) {
    log.warn(
      `TIFF has ${timepoints} timepoints; loading timepoint 0 only. Use loadTiffVolumes with timepoint for others.`,
    )
  }
  const volume = await readTiffVolume(source, { channel: 0, timepoint: 0 })

  const hdr = new nifti.NIFTI1() as NIFTI1
  hdr.littleEndian = true
  hdr.dims = [3, volume.dims[0], volume.dims[1], volume.dims[2], 1, 1, 1, 1]
  hdr.pixDims = [
    1,
    volume.spacingUm[0],
    volume.spacingUm[1],
    volume.spacingUm[2],
    1,
    0,
    0,
    0,
  ]
  if (volume.isCalibrated)
    hdr.xyzt_units = withSpatialUnits(hdr.xyzt_units, NIFTI_UNITS_MICRON)
  hdr.affine = tiffVolumeAffine(volume)
  hdr.datatypeCode = volume.datatypeCode
  hdr.numBitsPerVoxel = volume.bitsPerVoxel
  hdr.description = volume.name.slice(0, 80)
  return { hdr, img: volume.img, isOrientationUnknown: true }
}
