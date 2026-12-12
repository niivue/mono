/** NIfTI datatype codes of the voxels this package writes. */
export const DT = {
  uint8: 2,
  int16: 4,
  int32: 8,
  float32: 16,
  float64: 64,
  int8: 256,
  uint16: 512,
  uint32: 768,
} as const

export type Vec3 = [number, number, number]

export type EmVoxels =
  | Uint8Array
  | Int8Array
  | Uint16Array
  | Int16Array
  | Uint32Array
  | Int32Array
  | Float32Array
  | Float64Array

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
  voxels: EmVoxels
  /** Intensity = voxel * slope + intercept. Default 1 and 0. */
  slope?: number
  intercept?: number
  /** Display window, when the file's statistics suggest one. */
  calMin?: number
  calMax?: number
}

const littleEndianHost = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1

/**
 * `count` voxels at `offset`, in the host's byte order. Shares `buffer` when
 * its alignment and byte order allow.
 */
export function typedVoxels<T extends EmVoxels>(
  Type: { new (b: ArrayBuffer, o: number, n: number): T } & {
    BYTES_PER_ELEMENT: number
  },
  buffer: ArrayBuffer,
  offset: number,
  count: number,
  isLittleEndian: boolean,
): T {
  const size = Type.BYTES_PER_ELEMENT
  const isSwapped = size > 1 && isLittleEndian !== littleEndianHost
  if (offset % size === 0 && !isSwapped) return new Type(buffer, offset, count)
  const copy = buffer.slice(offset, offset + count * size)
  if (isSwapped) {
    const b = new Uint8Array(copy)
    for (let i = 0; i < b.length; i += size) {
      for (let lo = i, hi = i + size - 1; lo < hi; lo++, hi--) {
        const byte = b[lo]
        b[lo] = b[hi]
        b[hi] = byte
      }
    }
  }
  return new Type(copy, 0, count)
}

const HEADER_BYTES = 352
const MAX_DIM = 32767 // NIfTI-1 counts in int16

/**
 * A NIfTI-1 file for `image`, its voxels still zero, and those voxels as bytes
 * to fill in.
 */
export function emptyNifti(
  image: Omit<EmImage, 'voxels'>,
  bytesPerVoxel: number,
): { file: ArrayBuffer; voxelBytes: Uint8Array } {
  const { dims, frames, spacingUm, affine } = image
  if (Math.max(...dims) > MAX_DIM)
    throw new Error(
      `Image of ${dims.join(' x ')} is too large: at most ${MAX_DIM} along each axis`,
    )
  const voxelBytes = dims[0] * dims[1] * dims[2] * bytesPerVoxel
  const file = new ArrayBuffer(HEADER_BYTES + voxelBytes)
  const h = new DataView(file)
  const le = true
  const shape = frames ? [4, dims[0], dims[1], 1, frames] : [3, ...dims, 1]
  h.setInt32(0, 348, le)
  for (let i = 0; i < 8; i++) h.setInt16(40 + i * 2, shape[i] ?? 1, le)
  h.setInt16(70, image.datatypeCode, le)
  h.setInt16(72, bytesPerVoxel * 8, le)
  const pixDims = [1, ...spacingUm, 1]
  for (let i = 0; i < 5; i++) h.setFloat32(76 + i * 4, pixDims[i], le)
  h.setFloat32(108, HEADER_BYTES, le)
  h.setFloat32(112, image.slope ?? 1, le)
  h.setFloat32(116, image.intercept ?? 0, le)
  h.setUint8(123, image.isCalibrated ? 3 : 0) // micrometres or unknown
  if (image.calMin !== undefined && image.calMax !== undefined) {
    h.setFloat32(124, image.calMax, le)
    h.setFloat32(128, image.calMin, le)
  }
  h.setInt16(254, 1, le) // sform: scanner
  affine
    .slice(0, 3)
    .flat()
    .forEach((v, i) => {
      h.setFloat32(280 + i * 4, v, le)
    })
  new Uint8Array(file, 344, 4).set([110, 43, 49, 0]) // "n+1"
  return { file, voxelBytes: new Uint8Array(file, HEADER_BYTES) }
}

/** A voxel array as bytes, uncopied. */
export const asBytes = (v: ArrayBufferView): Uint8Array =>
  new Uint8Array(v.buffer, v.byteOffset, v.byteLength)

/** The image as NIfTI-1 bytes, which every NiiVue volume path reads. */
export function emImageToNifti(image: EmImage): ArrayBuffer {
  const { file, voxelBytes } = emptyNifti(image, image.voxels.BYTES_PER_ELEMENT)
  voxelBytes.set(asBytes(image.voxels))
  return file
}
