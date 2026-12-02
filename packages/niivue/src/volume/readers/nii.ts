import * as nifti from 'nifti-reader-js'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import { swapToNativeEndian } from '@/volume/utils'

export const extensions = ['nii', 'nii.gz']
export const type = 'nii'

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  _pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  // Decompress once up front. `nifti.readHeader` ALSO decompresses a compressed
  // input internally, so passing the raw `.nii.gz` to both readHeader and (via
  // decompress) readImage gunzips the whole volume twice — wasteful CPU and, for a
  // large 4D volume, double the peak memory, which makes the >2 GiB RangeError more
  // likely. Inflate once and parse header + image from the same buffer.
  const raw = nifti.isCompressed(buffer as ArrayBuffer)
    ? (nifti.decompress(buffer as ArrayBuffer) as ArrayBuffer)
    : buffer
  const hdr = nifti.readHeader(raw) as nifti.NIFTI1 | nifti.NIFTI2
  const img = nifti.readImage(hdr, raw) as ArrayBuffer
  // readImage returns the voxel bytes as stored, in the file's byte order.
  swapToNativeEndian(hdr as unknown as NIFTI1 | NIFTI2, img)

  return {
    img: img,
    hdr: hdr as unknown as NIFTI1 | NIFTI2,
  }
}
