import { mat3, vec3 } from 'gl-matrix'
import { decompressToArrayBuffer } from '@/codecs/NVGz'
import { log } from '@/logger'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  affineColumnSpacing,
  isPlatformLittleEndian,
  nifti1Header,
  swapToNativeEndian,
} from '@/volume/utils'

export const extensions = ['nrrd', 'nhdr']
export const type = 'nii'

/** NIfTI code of the unit the spatial axes share, 0 for none. */
function unitCode(value: string): number {
  const codes = (value.match(/"[^"]*"/g) ?? [value])
    .slice(0, 3)
    .filter((u) => !/^"([muµμ]?s|sec)?"$/.test(u)) // blank, or the time of a 2D series
    .map((u) => {
      if (/micron|micromet(er|re)|"[uµμ]m"/.test(u)) return 3
      if (u === '"mm"') return 2
      return /^"m(et(er|re)s?)?"$/.test(u) ? 1 : 0
    })
  if (codes.every((c) => c === codes[0])) return codes[0] ?? 0
  log.warn('NRRD: axes in different units; none is used')
  return 0
}

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  const hdr = nifti1Header([0, 0, 0, 0, 0, 0, 0, 0])
  // Host order unless an `endian` field says otherwise.
  hdr.littleEndian = isPlatformLittleEndian()

  const bytes = new Uint8Array(buffer)
  let headerText: string | null = null
  // A blank line ends the header: \n\n, or \r\n\r\n from a CRLF writer.
  for (let i = 1; i < bytes.length; i++) {
    if (
      bytes[i] === 10 &&
      (bytes[i - 1] === 10 || (bytes[i - 1] === 13 && bytes[i - 2] === 10))
    ) {
      const headerBytes = buffer.slice(0, i - 1)
      headerText = new TextDecoder().decode(headerBytes)
      hdr.vox_offset = i + 1
      break
    }
  }
  if (!headerText) {
    // A detached header may end with the file, without a blank line.
    headerText = new TextDecoder().decode(buffer)
    if (!/^data ?file:/im.test(headerText)) {
      throw new Error('NRRD: could not parse header')
    }
  }

  const lines = headerText.split(/\r?\n/)
  if (!lines[0].startsWith('NRRD')) {
    throw new Error('NRRD: invalid header signature')
  }

  let isGz = false
  let spaceUnit = 0 // NIfTI code of the vectors, and of the axes
  let axisUnit = 0
  let timeUnit = 0
  let kinds: string[] = []
  let isDetached = false
  let byteSkip = 0
  const mat33 = mat3.fromValues(NaN, 0, 0, 0, 1, 0, 0, 0, 1)
  const offset = vec3.fromValues(0, 0, 0)
  let rot33 = mat3.create()

  for (let i = 1; i < lines.length; i++) {
    let str = lines[i]
    if (!str || str[0] === '#') continue
    str = str.toLowerCase()
    const items = str.split(':')
    if (items.length < 2) continue
    const key = items[0].trim()
    let value = items[1].trim()
    value = value.replaceAll(')', ' ').replaceAll('(', ' ').trim()

    switch (key) {
      case 'data file':
      case 'datafile':
        isDetached = true
        break
      case 'byte skip':
      case 'byteskip':
        if (!/^(-1|\d+)$/.test(value)) {
          throw new Error(`NRRD: invalid byte skip ${value}`)
        }
        byteSkip = Number(value)
        break
      case 'line skip':
      case 'lineskip':
        if (!/^0+$/.test(value)) {
          throw new Error(`NRRD: unsupported line skip ${value}`)
        }
        break
      case 'encoding':
        if (value.includes('raw')) isGz = false
        else if (value.includes('gz')) isGz = true
        else throw new Error(`NRRD: unsupported encoding ${value}`)
        break
      case 'type':
        switch (value) {
          case 'uchar':
          case 'unsigned char':
          case 'uint8':
          case 'uint8_t':
            hdr.numBitsPerVoxel = 8
            hdr.datatypeCode = NiiDataType.DT_UINT8
            break
          case 'signed char':
          case 'int8':
          case 'int8_t':
            hdr.numBitsPerVoxel = 8
            hdr.datatypeCode = NiiDataType.DT_INT8
            break
          case 'short':
          case 'short int':
          case 'signed short':
          case 'signed short int':
          case 'int16':
          case 'int16_t':
            hdr.numBitsPerVoxel = 16
            hdr.datatypeCode = NiiDataType.DT_INT16
            break
          case 'ushort':
          case 'unsigned short':
          case 'unsigned short int':
          case 'uint16':
          case 'uint16_t':
            hdr.numBitsPerVoxel = 16
            hdr.datatypeCode = NiiDataType.DT_UINT16
            break
          case 'int':
          case 'signed int':
          case 'int32':
          case 'int32_t':
            hdr.numBitsPerVoxel = 32
            hdr.datatypeCode = NiiDataType.DT_INT32
            break
          case 'uint':
          case 'unsigned int':
          case 'uint32':
          case 'uint32_t':
            hdr.numBitsPerVoxel = 32
            hdr.datatypeCode = NiiDataType.DT_UINT32
            break
          case 'float':
            hdr.numBitsPerVoxel = 32
            hdr.datatypeCode = NiiDataType.DT_FLOAT32
            break
          case 'double':
            hdr.numBitsPerVoxel = 64
            hdr.datatypeCode = NiiDataType.DT_FLOAT64
            break
          default:
            throw new Error(`NRRD: unsupported data type ${value}`)
        }
        break
      case 'spacings': {
        const values = value.split(/[ ,]+/)
        for (let d = 0; d < values.length; d++) {
          hdr.pixDims[d + 1] = parseFloat(values[d])
          // Used when there are no `space directions`.
          if (d < 3) hdr.affine[d][d] = hdr.pixDims[d + 1]
        }
        break
      }
      case 'sizes': {
        const dims = value.split(/[ ,]+/)
        hdr.dims[0] = dims.length
        for (let d = 0; d < dims.length; d++) {
          hdr.dims[d + 1] = parseInt(dims[d], 10)
        }
        break
      }
      case 'endian':
        hdr.littleEndian = value.includes('little')
        break
      case 'space directions': {
        // A trailing axis that is not spatial, such as time, is `none`.
        const vs = value.replace(/(\s+none)+$/, '').split(/[ ,]+/)
        // 2D vectors: complete the matrix (repairAffine fills a zero third).
        if (vs.length === 4)
          vs.splice(2, 2, '0', vs[2], vs[3], '0', '0', '0', '1')
        else if (vs.length === 6) vs.push('0', '0', '0')
        if (vs.length === 9) {
          for (let d = 0; d < 9; d++) {
            mat33[d] = parseFloat(vs[d])
          }
        }
        break
      }
      case 'space origin': {
        const ts = value.split(/[ ,]+/)
        if (ts.length === 2) ts.push('0')
        if (ts.length === 3) {
          offset[0] = parseFloat(ts[0])
          offset[1] = parseFloat(ts[1])
          offset[2] = parseFloat(ts[2])
        }
        break
      }
      case 'space units':
        spaceUnit = unitCode(value)
        break
      case 'units':
        axisUnit = unitCode(value)
        if (value.includes('"ms"')) timeUnit = 16
        else if (/"[uµμ]s"/.test(value)) timeUnit = 24
        break
      case 'kinds':
        kinds = value.split(/\s+/)
        break
      case 'space':
        if (
          value.includes('right-anterior-superior') ||
          value.includes('ras')
        ) {
          rot33 = mat3.fromValues(1, 0, 0, 0, 1, 0, 0, 0, 1)
        } else if (
          value.includes('left-anterior-superior') ||
          value.includes('las')
        ) {
          rot33 = mat3.fromValues(-1, 0, 0, 0, 1, 0, 0, 0, 1)
        } else if (
          value.includes('left-posterior-superior') ||
          value.includes('lps')
        ) {
          rot33 = mat3.fromValues(-1, 0, 0, 0, -1, 0, 0, 0, 1)
        } else {
          log.warn('NRRD: unsupported space', value)
        }
        break
      default:
        break
    }
  }

  // The spec allows -1 (data at the end of the file) only for raw encoding.
  if (byteSkip === -1 && isGz) {
    throw new Error('NRRD: byte skip -1 requires raw encoding')
  }
  const hasVectors = !Number.isNaN(mat33[0])
  const unit = hasVectors ? spaceUnit : axisUnit || spaceUnit
  if (unit || timeUnit) hdr.xyzt_units = (timeUnit || 8) | unit // or seconds
  if (hdr.dims[0] === 3 && kinds[2] === 'time') {
    // A 2D series: its third axis is not slices.
    const [, nx, ny, nt] = hdr.dims
    hdr.dims = [4, nx, ny, 1, nt, 1, 1, 1]
    hdr.pixDims[4] = hdr.pixDims[3]
    hdr.pixDims[3] = hdr.affine[2][2] = 1
  }
  if (hasVectors) {
    hdr.sform_code = 2
    if (rot33[0] < 0) offset[0] = -offset[0]
    if (rot33[4] < 0) offset[1] = -offset[1]
    if (rot33[8] < 0) offset[2] = -offset[2]
    mat3.multiply(mat33, rot33, mat33)
    hdr.affine = [
      [mat33[0], mat33[3], mat33[6], offset[0]],
      [mat33[1], mat33[4], mat33[7], offset[1]],
      [mat33[2], mat33[5], mat33[8], offset[2]],
      [0, 0, 0, 1],
    ]
    const [sx, sy, sz] = affineColumnSpacing(hdr.affine)
    hdr.pixDims[0] = 1
    hdr.pixDims[1] = sx
    hdr.pixDims[2] = sy
    hdr.pixDims[3] = sz || 1
  }

  const sourceBuffer = isDetached ? pairedImgData : buffer
  const sourceOffset = isDetached ? 0 : hdr.vox_offset
  if (isDetached && !pairedImgData) {
    throw new Error('NRRD: detached header requires paired image data')
  }
  if (!sourceBuffer || sourceOffset >= sourceBuffer.byteLength) {
    throw new Error(`NRRD: data offset (${sourceOffset}) out of range`)
  }
  let dataSection = sourceBuffer.slice(sourceOffset)
  if (isGz) {
    dataSection = await decompressToArrayBuffer(new Uint8Array(dataSection))
  }

  const nBytesPerVoxel = hdr.numBitsPerVoxel / 8
  const nVoxels = hdr.dims
    .slice(1, hdr.dims[0] + 1)
    .reduce((acc, dim) => acc * Math.max(1, dim), 1)
  const expectedBytes = nVoxels * nBytesPerVoxel
  // -1 means that the voxels are the last bytes of the file.
  if (byteSkip) {
    dataSection = dataSection.slice(byteSkip < 0 ? -expectedBytes : byteSkip)
  }
  if (dataSection.byteLength < expectedBytes) {
    throw new Error(
      `NRRD: image data size mismatch (expected ${expectedBytes}, got ${dataSection.byteLength})`,
    )
  }
  if (dataSection.byteLength > expectedBytes) {
    dataSection = dataSection.slice(0, expectedBytes)
  }
  swapToNativeEndian(hdr, dataSection)

  return { hdr, img: dataSection }
}
