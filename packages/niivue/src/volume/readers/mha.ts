import { mat3, vec3 } from 'gl-matrix'
import { decompressToArrayBuffer } from '@/codecs/NVGz'
import { log } from '@/logger'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  getTypedArrayConstructor,
  isPlatformLittleEndian,
  nifti1Header,
  swapToNativeEndian,
} from '@/volume/utils'

export const extensions = ['mha', 'mhd']
export const type = 'nii'

// MetaIO aliases in ascending precedence, whatever the line order (metaObject.cxx M_Read).
const MATRIX_KEYS = ['Orientation', 'Rotation', 'TransformMatrix']
const OFFSET_KEYS = ['Offset', 'Position', 'Origin']

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  const len = buffer.byteLength
  if (len < 20) {
    throw new Error(`File too small to be MHA/MHD: bytes = ${len}`)
  }
  const bytes = new Uint8Array(buffer)
  let pos = 0
  const eol = (c: number): boolean => c === 10 || c === 13
  const readStr = (): string => {
    while (pos < len && eol(bytes[pos])) pos++
    const startPos = pos
    while (pos < len && !eol(bytes[pos])) pos++
    if (pos - startPos < 2) return ''
    return new TextDecoder().decode(buffer.slice(startPos, pos))
  }

  let line = readStr()
  const hdr = nifti1Header([1, 1, 1, 1, 1, 1, 1, 1])
  hdr.xyzt_units = 10 // mm, seconds, unless DistanceUnits says otherwise
  let isCm = false
  hdr.littleEndian = true
  let isGz = false
  let isDetached = false
  let isAscii = false
  let channels = 1
  let headerSize = 0
  const mat33 = mat3.fromValues(1, 0, 0, 0, 1, 0, 0, 0, 1)
  const offset = vec3.fromValues(0, 0, 0)
  let matrixRank = -1
  let offsetRank = -1

  while (line !== '') {
    // Exact key: `CompressedData` is a prefix of `CompressedDataSize`.
    const eq = line.indexOf('=')
    const key = line.slice(0, eq).trim()
    const value = line.slice(eq + 1).trim()
    const items = value.split(/\s+/)
    // MetaIO reads a boolean as true when it starts with T, t or 1.
    const isTrue = /^[Tt1]/.test(value)
    if (key === 'BinaryDataByteOrderMSB' || key === 'ElementByteOrderMSB')
      hdr.littleEndian = !isTrue
    if (key === 'CompressedData') isGz = isTrue
    if (key === 'BinaryData') isAscii = !isTrue
    if (key === 'HeaderSize') headerSize = parseInt(value, 10)
    if (key === 'ElementNumberOfChannels') channels = parseInt(value, 10)
    if (key === 'DistanceUnits') {
      if (value === 'um') hdr.xyzt_units = 11 // microns, seconds
      isCm = value === 'cm'
    }
    const matRank = MATRIX_KEYS.indexOf(key)
    if (matRank >= 0 && matRank >= matrixRank) {
      matrixRank = matRank
      // NDims x NDims values, each row one axis direction (a mat33 column).
      const n = Math.round(Math.sqrt(items.length))
      const m = Math.min(n, 3)
      for (let i = 0; i < m; i++)
        for (let j = 0; j < m; j++)
          mat33[i * 3 + j] = parseFloat(items[i * n + j])
    }
    const offRank = OFFSET_KEYS.indexOf(key)
    if (offRank >= 0 && offRank >= offsetRank) {
      offsetRank = offRank
      for (let d = 0; d < Math.min(items.length, 3); d++)
        offset[d] = parseFloat(items[d])
    }
    if (line.startsWith('ElementSpacing')) {
      for (let d = 0; d < items.length; d++)
        hdr.pixDims[d + 1] = parseFloat(items[d])
    }
    if (line.startsWith('DimSize')) {
      hdr.dims[0] = items.length
      for (let d = 0; d < items.length; d++)
        hdr.dims[d + 1] = parseInt(items[d], 10)
    }
    if (line.startsWith('ElementType')) {
      switch (items[0]) {
        case 'MET_UCHAR':
          hdr.numBitsPerVoxel = 8
          hdr.datatypeCode = NiiDataType.DT_UINT8
          break
        case 'MET_CHAR':
          hdr.numBitsPerVoxel = 8
          hdr.datatypeCode = NiiDataType.DT_INT8
          break
        case 'MET_SHORT':
          hdr.numBitsPerVoxel = 16
          hdr.datatypeCode = NiiDataType.DT_INT16
          break
        case 'MET_USHORT':
          hdr.numBitsPerVoxel = 16
          hdr.datatypeCode = NiiDataType.DT_UINT16
          break
        case 'MET_INT':
          hdr.numBitsPerVoxel = 32
          hdr.datatypeCode = NiiDataType.DT_INT32
          break
        case 'MET_UINT':
          hdr.numBitsPerVoxel = 32
          hdr.datatypeCode = NiiDataType.DT_UINT32
          break
        case 'MET_FLOAT':
          hdr.numBitsPerVoxel = 32
          hdr.datatypeCode = NiiDataType.DT_FLOAT32
          break
        case 'MET_DOUBLE':
          hdr.numBitsPerVoxel = 64
          hdr.datatypeCode = NiiDataType.DT_FLOAT64
          break
        default:
          throw new Error(`Unsupported MHA data type: ${items[0]}`)
      }
    }
    if (line.startsWith('ObjectType') && !items[0].includes('Image')) {
      log.warn(`Only able to read ObjectType = Image, not ${line}`)
    }
    if (line.startsWith('ElementDataFile')) {
      if (items[0] !== 'LOCAL') isDetached = true
      break
    }
    line = readStr()
  }

  if (channels > 1) {
    if (hdr.datatypeCode !== NiiDataType.DT_UINT8 || ![3, 4].includes(channels))
      throw new Error(`Unsupported MHA channels: ${channels}`)
    hdr.datatypeCode =
      channels === 3 ? NiiDataType.DT_RGB24 : NiiDataType.DT_RGBA32
    hdr.numBitsPerVoxel = 8 * channels
  }

  // NIfTI has no code for cm.
  if (isCm) {
    vec3.scale(offset, offset, 10)
    for (let d = 1; d <= 3; d++) hdr.pixDims[d] *= 10
  }
  const mmMat = mat3.fromValues(
    hdr.pixDims[1],
    0,
    0,
    0,
    hdr.pixDims[2],
    0,
    0,
    0,
    hdr.pixDims[3],
  )
  mat3.multiply(mat33, mat33, mmMat)
  hdr.affine = [
    [-mat33[0], -mat33[3], -mat33[6], -offset[0]],
    [-mat33[1], -mat33[4], -mat33[7], -offset[1]],
    [mat33[2], mat33[5], mat33[8], offset[2]],
    [0, 0, 0, 1],
  ]

  // Consume only the ElementDataFile line ending: payload may begin with 0x0a.
  if (bytes[pos] === 13) pos++
  if (bytes[pos] === 10) pos++
  hdr.vox_offset = pos

  const imgBytes =
    (hdr.dims.slice(1).reduce((n, d) => n * d, 1) * hdr.numBitsPerVoxel) / 8
  if (isDetached && !pairedImgData) throw new Error('MHD needs its data file')
  const pairedFile = isDetached ? pairedImgData : null
  const file = pairedFile ?? buffer
  let start = pairedFile ? 0 : pos
  // As MetaIO: from the start of the file, or -1 for voxels that end it. Never
  // inside this header, which a short file would show as voxels.
  if (headerSize === -1 && !isGz && !isAscii)
    headerSize = file.byteLength - imgBytes
  start = Math.max(start, headerSize)
  let dataSection = file.slice(start)
  if (isGz) {
    dataSection = await decompressToArrayBuffer(new Uint8Array(dataSection))
  }
  if (isAscii) {
    // Colour types hold bytes.
    const Values = getTypedArrayConstructor(hdr.datatypeCode) ?? Uint8Array
    const text = new TextDecoder().decode(dataSection).trim()
    dataSection = new Values(text.split(/\s+/).map(Number))
      .buffer as ArrayBuffer
    hdr.littleEndian = isPlatformLittleEndian()
  }
  if (dataSection.byteLength < imgBytes)
    throw new Error('MHA image is truncated')
  if (dataSection.byteLength > imgBytes)
    dataSection = dataSection.slice(0, imgBytes)
  swapToNativeEndian(hdr, dataSection)

  return { hdr, img: dataSection }
}
