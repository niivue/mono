import {
  createNiftiHeader,
  getTypedArrayConstructor,
  hdrToArrayBuffer,
  swapBytesInPlace,
  type TypedVoxelArray,
} from '@niivue/niivue'

export type Vec3 = [number, number, number]

/** An image decoded from a microscopy file. */
export interface EmImage {
  /** Columns, rows and sections, in file order. */
  dims: Vec3
  /** 2D images of a series. A series has one section per frame. */
  frames?: number
  /** Voxel size along columns, rows and sections: micrometres, or 1 per pixel if uncalibrated. */
  spacingUm: Vec3
  /** False when the file states no pixel size: `spacingUm` and `affine` then count pixels. */
  isCalibrated: boolean
  /** Voxel index to world: 3 rows of 4. */
  affine: number[][]
  datatypeCode: number
  voxels: TypedVoxelArray
  /** Intensity = voxel * slope + intercept. Default 1 and 0. */
  slope?: number
  intercept?: number
  /** Display window, when the file's statistics suggest one. */
  calMin?: number
  calMax?: number
}

/**
 * `count` voxels at `offset`, in little-endian order. Shares `buffer` when
 * its alignment and byte order allow.
 */
export function readVoxels(
  buffer: ArrayBuffer,
  offset: number,
  count: number,
  datatypeCode: number,
  isLittleEndian: boolean,
): TypedVoxelArray {
  const Type = getTypedArrayConstructor(datatypeCode)
  if (!Type) throw new Error(`Datatype ${datatypeCode} is not supported`)
  const size = Type.BYTES_PER_ELEMENT
  const isSwapped = size > 1 && !isLittleEndian
  if (offset % size === 0 && !isSwapped) return new Type(buffer, offset, count)
  const copy = buffer.slice(offset, offset + count * size)
  if (isSwapped) swapBytesInPlace(new Uint8Array(copy), size)
  return new Type(copy, 0, count)
}

const HEADER_BYTES = 352
const MAX_DIM = 32767 // NIfTI-1 counts in int16
// nifti-reader-js rejects a larger vox_offset (a float32 at byte 108)
const MAX_VOX_OFFSET = 2 ** 24

/** The NIfTI-1 header of `image`, up to its voxels. */
export function niftiHeader(
  image: Omit<EmImage, 'voxels'>,
): Uint8Array<ArrayBuffer> {
  const { dims, frames, spacingUm, affine } = image
  if (Math.max(...dims) > MAX_DIM)
    throw new Error(
      `Image of ${dims.join(' x ')} is too large: at most ${MAX_DIM} along each axis`,
    )
  const hdr = createNiftiHeader(
    dims,
    spacingUm,
    affine.flat(),
    image.datatypeCode,
  )
  if (frames) hdr.dims = [4, dims[0], dims[1], 1, frames, 1, 1, 1]
  hdr.scl_slope = image.slope ?? 1
  hdr.scl_inter = image.intercept ?? 0
  hdr.cal_min = image.calMin ?? 0
  hdr.cal_max = image.calMax ?? 0
  const bytes = new Uint8Array(HEADER_BYTES)
  bytes.set(hdrToArrayBuffer(hdr))
  bytes[123] = image.isCalibrated ? 3 : 0 // micrometres or unknown
  return bytes
}

/** The image as NIfTI-1 bytes, which every NiiVue volume path reads. */
export function emImageToNifti(image: EmImage, inPlace = false): ArrayBuffer {
  const { buffer, byteOffset, byteLength } = image.voxels
  if (
    inPlace &&
    byteOffset >= HEADER_BYTES &&
    byteOffset <= MAX_VOX_OFFSET &&
    buffer instanceof ArrayBuffer
  ) {
    // The voxels stay where the MRC put them; the header points at them.
    new Uint8Array(buffer, 0, HEADER_BYTES).set(niftiHeader(image))
    new DataView(buffer).setFloat32(108, byteOffset, true)
    return buffer
  }
  const header = niftiHeader(image) // refuses an oversized image first
  const file = new Uint8Array(HEADER_BYTES + byteLength)
  file.set(header)
  file.set(new Uint8Array(buffer, byteOffset, byteLength), HEADER_BYTES)
  return file.buffer
}
