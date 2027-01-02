import * as nifti from 'nifti-reader-js'
import type { ByteStream } from '@/codecs/NVByteStream'
import { concatBytes, inflateDetached, maybeDecompress } from '@/codecs/NVGz'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import { affineColumnSpacing, swapToNativeEndian } from '@/volume/utils'

export const extensions = ['nii', 'nii.gz', 'hdr']
export const type = 'nii'

/** An Analyze 7.5 header is NIfTI-1's 348 bytes without its magic. */
function isAnalyze(raw: ArrayBuffer): boolean {
  const view = new DataView(raw)
  const size = Math.min(view.getUint32(0, true), view.getUint32(0, false))
  return size === 348 && !nifti.isNIFTI1(raw, true)
}

/**
 * An Analyze header as a NIfTI pair's. Bytes that Analyze uses for other fields
 * are cleared, so both transform codes are 0 (unknown). SPM's scale and offset
 * (funused1, funused2) lie where NIfTI keeps them.
 */
function analyzeToNifti(raw: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(raw.slice(0, 348))
  bytes[39] = 0 // hkey_un0
  bytes.fill(0, 56, 70) // vox_units, cal_units, unused1
  bytes.fill(0, 74, 76) // dim_un0
  bytes.fill(0, 120, 123) // funused3
  bytes[123] = 16 // Analyze times are in ms
  bytes.fill(0, 132, 148) // compressed, verified, glmax, glmin
  bytes.fill(0, 252) // orient, originator, patient and scan text
  bytes.set([0x6e, 0x69, 0x31], 344) // 'ni1'
  return bytes.buffer
}

/** Both transform codes are 0: the file states no orientation. */
export const isUnoriented = (hdr: NIFTI1 | NIFTI2): boolean =>
  hdr.qform_code < 1 && hdr.sform_code < 1

/**
 * Use the qform where the sform is absent or unusable. nifti-reader-js reads
 * only the sform of a NIfTI-2 header, whatever its codes.
 */
function resolveAffine(hdr: nifti.NIFTI1 | nifti.NIFTI2): void {
  if (hdr.qform_code < 1) return
  const isAbsent = hdr instanceof nifti.NIFTI2 && hdr.sform_code < 1
  const isUsable =
    hdr.affine.flat().every(Number.isFinite) &&
    affineColumnSpacing(hdr.affine).filter((size) => size === 0).length < 2
  if (isAbsent || !isUsable) hdr.affine = hdr.getQformMat()
}

/** The header of a detached pair, or null for a single file. */
function readPairHeader(raw: ArrayBuffer): nifti.NIFTI1 | nifti.NIFTI2 | null {
  const view = new DataView(raw)
  // 348 or 540, in either byte order.
  const size = Math.min(view.getUint32(0, true), view.getUint32(0, false))
  const hdr = nifti.readHeader(raw.slice(0, size), true) as
    | nifti.NIFTI1
    | nifti.NIFTI2
  if (!hdr.magic.startsWith('ni')) return null
  // nifti-reader-js looks for extensions before vox_offset, which here is an
  // offset in the other file.
  if (raw.byteLength > size + 4 && view.getUint8(size)) {
    hdr.extensions = nifti.Utils.getExtensionsAt(
      view,
      size + 4,
      hdr.littleEndian,
      raw.byteLength,
    )
  }
  return hdr
}

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  pairedImgData: ArrayBuffer | null = null,
): Promise<{
  hdr: NIFTI1 | NIFTI2
  img: ArrayBuffer | TypedVoxelArray
  isOrientationUnknown?: boolean
}> {
  // Inflate once (native, far faster than nifti-reader-js's fflate) and parse
  // header and image from the same buffer.
  const raw = await maybeDecompress(buffer)
  const pairHdr =
    pairedImgData && readPairHeader(isAnalyze(raw) ? analyzeToNifti(raw) : raw)
  const hdr = pairHdr || (nifti.readHeader(raw) as nifti.NIFTI1 | nifti.NIFTI2)
  if (hdr.vox_offset < 0) throw new Error('Negative NIfTI image offset')
  resolveAffine(hdr)
  // nifti.readImage sizes the payload from dims 1-5; NiiVue frames span dims 4-6.
  const nVox = [1, 2, 3, 4, 5, 6].reduce(
    (n, i) => n * (hdr.dims[i] > 1 ? hdr.dims[i] : 1),
    1,
  )
  const imgBytes = (nVox * hdr.numBitsPerVoxel) / 8
  const voxels =
    pairedImgData && pairHdr
      ? await inflateDetached(pairedImgData, hdr.vox_offset + imgBytes)
      : raw
  // A pair's voxels are already a copy.
  const img =
    pairHdr && hdr.vox_offset === 0 && voxels.byteLength === imgBytes
      ? voxels
      : voxels.slice(hdr.vox_offset, hdr.vox_offset + imgBytes)
  if (img.byteLength < imgBytes) throw new Error('NIfTI image is truncated')
  // Voxels are in the file's byte order.
  swapToNativeEndian(hdr, img)
  if (pairHdr) {
    // The header is kept for saving, which writes a single file.
    hdr.magic = hdr.magic.replace('ni', 'n+')
    hdr.vox_offset = hdr instanceof nifti.NIFTI2 ? 544 : 352
  }

  const header = hdr as unknown as NIFTI1 | NIFTI2
  return { img, hdr: header, isOrientationUnknown: isUnoriented(header) }
}

/** Caps a lying vox_offset's allocation; far above real extensions (DICOM/XML, a few MB). */
const MAX_HEADER_BYTES = 16 * 1024 * 1024 // 16 MiB

/** NIfTI-1 or -2 header in either byte order, read up to vox_offset so its
 * extensions (MRSI detection) are parsed; null for a detached `ni1` pair. */
export async function readHeader(
  bytes: Pick<ByteStream, 'read'>,
): Promise<NIFTI1 | NIFTI2 | null> {
  let head = await bytes.read(348)
  if (head.length < 348) return null
  const size = new DataView(head.buffer).getInt32(0, true)
  if (size === 540 || size === 0x1c020000)
    head = concatBytes([head, await bytes.read(540 - 348)])
  const hdr = nifti.readHeader(head.buffer as ArrayBuffer)
  const voxOffset = Number(hdr?.vox_offset)
  if (
    !hdr ||
    !Number.isInteger(voxOffset) || // a float in NIfTI-1
    voxOffset < head.length ||
    voxOffset > MAX_HEADER_BYTES
  )
    return null
  if (voxOffset > head.length)
    head = concatBytes([head, await bytes.read(voxOffset - head.length)])
  const full = nifti.readHeader(head.buffer as ArrayBuffer) as
    | nifti.NIFTI1
    | nifti.NIFTI2
  resolveAffine(full)
  return full as unknown as NIFTI1 | NIFTI2
}
