import { maybeUnzip } from '@/codecs/NVZip'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  isPlatformLittleEndian,
  nifti1Header,
  swapBytesInPlace,
} from '@/volume/utils'

export const extensions = ['npy', 'npz']
export const type = 'nii'

const TYPE_SIZE: Record<string, number> = {
  b1: 1,
  i1: 1,
  u1: 1,
  i2: 2,
  u2: 2,
  i4: 4,
  u4: 4,
  i8: 8,
  u8: 8,
  f4: 4,
  f8: 8,
}

const DATATYPE_CODE: Record<string, number> = {
  b1: NiiDataType.DT_UINT8,
  i1: NiiDataType.DT_INT8,
  u1: NiiDataType.DT_UINT8,
  i2: NiiDataType.DT_INT16,
  u2: NiiDataType.DT_UINT16,
  i4: NiiDataType.DT_INT32,
  u4: NiiDataType.DT_UINT32,
  i8: NiiDataType.DT_INT64,
  u8: NiiDataType.DT_UINT64,
  f4: NiiDataType.DT_FLOAT32,
  f8: NiiDataType.DT_FLOAT64,
}

function parseDtype(dtype: string): {
  endian: string
  suffix: string
  bytesPerElement: number
  datatypeCode: number
} {
  if (dtype.length < 2) {
    throw new Error(`Invalid NPY dtype: ${dtype}`)
  }
  const endian = dtype[0]
  if (!['<', '>', '|', '='].includes(endian)) {
    throw new Error(`Invalid NPY dtype endian prefix: ${dtype}`)
  }
  const suffix = dtype.slice(1)
  const bytesPerElement = TYPE_SIZE[suffix]
  const datatypeCode = DATATYPE_CODE[suffix]
  if (bytesPerElement === undefined || datatypeCode === undefined) {
    throw new Error(`Unsupported NPY dtype: ${dtype}`)
  }
  return { endian, suffix, bytesPerElement, datatypeCode }
}

/** Copy Fortran-ordered (first axis fastest) voxels into C order. */
function fortranToC(
  src: Uint32Array,
  dst: Uint32Array,
  shape: readonly number[],
): void {
  // Pad to 4 axes; the last is the fastest in C order.
  const [d0, d1, d2, d3] = [...Array(4 - shape.length).fill(1), ...shape]
  const step = d0 * d1 * d2
  let i = 0
  for (let a = 0; a < d0; a++)
    for (let b = 0; b < d1; b++)
      for (let c = 0; c < d2; c++) {
        let j = a + d0 * (b + d1 * c)
        for (let d = 0; d < d3; d++, j += step) dst[i++] = src[j]
      }
}

function readNPYBuffer(buffer: ArrayBuffer): {
  hdr: NIFTI1 | NIFTI2
  img: ArrayBuffer | TypedVoxelArray
} {
  const dv = new DataView(buffer)
  const magicBytes = [
    dv.getUint8(0),
    dv.getUint8(1),
    dv.getUint8(2),
    dv.getUint8(3),
    dv.getUint8(4),
    dv.getUint8(5),
  ]
  const expectedMagic = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59]
  if (!magicBytes.every((byte, i) => byte === expectedMagic[i])) {
    throw new Error('Not a valid NPY file: Magic number mismatch')
  }

  const majorVersion = dv.getUint8(6)
  const minorVersion = dv.getUint8(7)

  let headerLen: number
  let headerStart: number
  let headerEncoding: string
  if (majorVersion === 1) {
    headerLen = dv.getUint16(8, true)
    headerStart = 10
    headerEncoding = 'latin1'
  } else if (majorVersion === 2 || majorVersion === 3) {
    headerLen = dv.getUint32(8, true)
    headerStart = 12
    headerEncoding = majorVersion === 3 ? 'utf-8' : 'latin1'
  } else {
    throw new Error(`Unsupported NPY version: ${majorVersion}.${minorVersion}`)
  }

  const dataStart = headerStart + headerLen
  if (dataStart > buffer.byteLength) {
    throw new Error('Invalid NPY file: Header length exceeds buffer size')
  }

  const headerText = new TextDecoder(headerEncoding).decode(
    buffer.slice(headerStart, dataStart),
  )

  const shapeMatch = headerText.match(/'shape': \((.*?)\)/)
  if (!shapeMatch) throw new Error('Invalid NPY header: Shape not found')
  const shape = shapeMatch[1]
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map(Number)
  if (shape.length === 0 || shape.some((v) => !Number.isInteger(v) || v <= 0)) {
    throw new Error(`Invalid NPY header: invalid shape (${shapeMatch[1]})`)
  }
  if (shape.length < 2 || shape.length > 4) {
    throw new Error(
      `Unsupported NPY shape: expected 2D, 3D, or 4D array, got (${shape.join(', ')})`,
    )
  }

  const dtypeMatch = headerText.match(/'descr': '([^']+)'/)
  if (!dtypeMatch) throw new Error('Invalid NPY header: Data type not found')
  const dtype = dtypeMatch[1]
  const { endian, bytesPerElement, datatypeCode } = parseDtype(dtype)

  const hostLittleEndian = isPlatformLittleEndian()
  const sourceLittleEndian =
    endian === '<' || endian === '|' || (endian === '=' && hostLittleEndian)

  const numElements = shape.reduce((a, b) => a * b, 1)
  const expectedBytes = numElements * bytesPerElement
  if (buffer.byteLength - dataStart < expectedBytes) {
    throw new Error(
      'Invalid NPY file: not enough data bytes for specified shape and data type',
    )
  }

  let dataBuffer = buffer.slice(dataStart, dataStart + expectedBytes)
  if (sourceLittleEndian !== hostLittleEndian && bytesPerElement > 1) {
    swapBytesInPlace(new Uint8Array(dataBuffer), bytesPerElement)
  }

  if (/'fortran_order': True/.test(headerText)) {
    // Only the width matters; Float64Array could change the bits of a NaN.
    const Words = {
      1: Uint8Array,
      2: Uint16Array,
      4: Uint32Array,
      8: BigUint64Array,
    }[bytesPerElement] as Uint32ArrayConstructor
    const src = new Words(dataBuffer)
    const dst = new Words(src.length)
    fortranToC(src, dst, shape)
    dataBuffer = dst.buffer
  }

  const width = shape[shape.length - 1]
  const height = shape.length > 1 ? shape[shape.length - 2] : 1
  const slices = shape.length > 2 ? shape[shape.length - 3] : 1
  const timepoints = shape.length === 4 ? shape[0] : 1

  const hdr = nifti1Header([
    shape.length,
    width,
    height,
    slices,
    timepoints,
    1,
    1,
    1,
  ])
  hdr.affine = [
    [hdr.pixDims[1], 0, 0, -(hdr.dims[1] - 2) * 0.5 * hdr.pixDims[1]],
    [0, -hdr.pixDims[2], 0, (hdr.dims[2] - 2) * 0.5 * hdr.pixDims[2]],
    [0, 0, -hdr.pixDims[3], (hdr.dims[3] - 2) * 0.5 * hdr.pixDims[3]],
    [0, 0, 0, 1],
  ]
  hdr.numBitsPerVoxel = bytesPerElement * 8
  hdr.datatypeCode = datatypeCode
  hdr.littleEndian = hostLittleEndian
  return { hdr, img: dataBuffer }
}

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  _pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  return readNPYBuffer(await maybeUnzip(buffer, /\.npy$/i))
}
