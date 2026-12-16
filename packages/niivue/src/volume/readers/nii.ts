import * as nifti from 'nifti-reader-js'
import type { ByteStream } from '@/codecs/NVByteStream'
import { concatBytes, maybeDecompress } from '@/codecs/NVGz'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import { swapToNativeEndian } from '@/volume/utils'

export const extensions = ['nii', 'nii.gz']
export const type = 'nii'

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  _pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  // Inflate once (native, far faster than nifti-reader-js's fflate) and parse
  // header and image from the same buffer.
  const raw = await maybeDecompress(buffer)
  const hdr = nifti.readHeader(raw) as nifti.NIFTI1 | nifti.NIFTI2
  // nifti.readImage sizes the payload from dims 1-5; NiiVue frames span dims 4-6.
  const nVox = [1, 2, 3, 4, 5, 6].reduce(
    (n, i) => n * (hdr.dims[i] > 1 ? hdr.dims[i] : 1),
    1,
  )
  const imgBytes = (nVox * hdr.numBitsPerVoxel) / 8
  const img = raw.slice(hdr.vox_offset, hdr.vox_offset + imgBytes)
  if (img.byteLength < imgBytes) throw new Error('NIfTI image is truncated')
  // Voxels are in the file's byte order.
  swapToNativeEndian(hdr, img)

  return {
    img: img,
    hdr: hdr as unknown as NIFTI1 | NIFTI2,
  }
}

/** Caps a lying vox_offset's allocation; far above real extensions (DICOM/XML, a few MB). */
const MAX_HEADER_BYTES = 16 * 1024 * 1024 // 16 MiB

/** NIfTI-1 or -2 header in either byte order, read up to vox_offset so its
 * extensions (MRSI detection) are parsed; null for a detached `ni1` pair. */
export async function readHeader(
  bytes: ByteStream,
): Promise<NIFTI1 | NIFTI2 | null> {
  let head = await bytes.read(348)
  if (head.length < 348) return null
  const size = new DataView(head.buffer).getInt32(0, true)
  if (size === 540 || size === 0x1c020000)
    head = concatBytes([head, await bytes.read(540 - 348)])
  const hdr = nifti.readHeader(head.buffer as ArrayBuffer)
  const voxOffset = Number(hdr?.vox_offset)
  if (!hdr || !(voxOffset >= head.length) || voxOffset > MAX_HEADER_BYTES)
    return null
  if (voxOffset === head.length) return hdr as NIFTI1 | NIFTI2
  head = concatBytes([head, await bytes.read(voxOffset - head.length)])
  return nifti.readHeader(head.buffer as ArrayBuffer) as NIFTI1 | NIFTI2
}
