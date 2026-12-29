import { maybeDecompress } from '@/codecs/NVGz'
import { log } from '@/logger'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  getTypedArrayConstructor,
  nifti1Header,
  swapToNativeEndian,
} from '@/volume/utils'

export const extensions = ['mif', 'mih']
export const type = 'nii'

function makeStrideLut(len: number, stride: number, flip: boolean): number[] {
  const out = new Array<number>(len)
  for (let i = 0; i < len; i++) {
    out[i] = (flip ? len - 1 - i : i) * stride
  }
  return out
}

export async function read(
  buffer: ArrayBuffer,
  _name?: string,
  pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  const hdr = nifti1Header([1, 1, 1, 1, 1, 1, 1, 1])
  hdr.xyzt_units = 10 // mm, seconds

  if (buffer.byteLength < 20) {
    throw new Error(`File too small to be MIF: bytes = ${buffer.byteLength}`)
  }
  buffer = await maybeDecompress(buffer)
  const len = buffer.byteLength
  const bytes = new Uint8Array(buffer)

  let pos = 0
  const readStr = (): string => {
    while (pos < len && bytes[pos] === 10) pos++
    const startPos = pos
    while (pos < len && bytes[pos] !== 10) pos++
    pos++
    if (pos - startPos < 1) return ''
    return new TextDecoder().decode(buffer.slice(startPos, pos - 1))
  }

  let line = readStr()
  if (!line.startsWith('mrtrix image')) {
    throw new Error('Not a valid MIF file')
  }

  const layout: number[] = []
  let isBit = false
  let nTransform = 0
  let TR = 0
  let isDetached = false
  line = readStr()
  // A detached header (.mih) stops without END, usually at its `file` line.
  while (line && !line.startsWith('END')) {
    let items = line.split(':')
    line = readStr()
    if (items.length < 2) break
    const tag = items[0]
    items = items[1].split(',')
    for (let i = 0; i < items.length; i++) items[i] = items[i].trim()
    switch (tag) {
      case 'dim':
        hdr.dims[0] = items.length
        for (let i = 0; i < items.length; i++)
          hdr.dims[i + 1] = parseInt(items[i], 10)
        break
      case 'vox':
        for (let i = 0; i < items.length; i++) {
          hdr.pixDims[i + 1] = parseFloat(items[i])
          if (Number.isNaN(hdr.pixDims[i + 1])) hdr.pixDims[i + 1] = 0.0
        }
        break
      case 'layout':
        for (let i = 0; i < items.length; i++)
          layout.push(parseInt(items[i], 10))
        break
      case 'datatype': {
        const dt = items[0]
        if (dt.startsWith('Bit')) {
          isBit = true
          hdr.datatypeCode = NiiDataType.DT_UINT8
        } else if (dt.startsWith('Int8')) hdr.datatypeCode = NiiDataType.DT_INT8
        else if (dt.startsWith('UInt8')) hdr.datatypeCode = NiiDataType.DT_UINT8
        else if (dt.startsWith('Int16')) hdr.datatypeCode = NiiDataType.DT_INT16
        else if (dt.startsWith('UInt16'))
          hdr.datatypeCode = NiiDataType.DT_UINT16
        else if (dt.startsWith('Int32')) hdr.datatypeCode = NiiDataType.DT_INT32
        else if (dt.startsWith('UInt32'))
          hdr.datatypeCode = NiiDataType.DT_UINT32
        else if (dt.startsWith('Float32'))
          hdr.datatypeCode = NiiDataType.DT_FLOAT32
        else if (dt.startsWith('Float64'))
          hdr.datatypeCode = NiiDataType.DT_FLOAT64
        else log.warn(`Unsupported datatype ${dt}`)

        if (dt.includes('8')) hdr.numBitsPerVoxel = 8
        else if (dt.includes('16')) hdr.numBitsPerVoxel = 16
        else if (dt.includes('32')) hdr.numBitsPerVoxel = 32
        else if (dt.includes('64')) hdr.numBitsPerVoxel = 64

        hdr.littleEndian = true
        if (dt.endsWith('LE')) hdr.littleEndian = true
        if (dt.endsWith('BE')) hdr.littleEndian = false
        break
      }
      case 'transform':
        if (nTransform > 2 || items.length !== 4) break
        hdr.affine[nTransform][0] = parseFloat(items[0])
        hdr.affine[nTransform][1] = parseFloat(items[1])
        hdr.affine[nTransform][2] = parseFloat(items[2])
        hdr.affine[nTransform][3] = parseFloat(items[3])
        nTransform++
        break
      case 'scaling':
        hdr.scl_inter = parseFloat(items[0])
        hdr.scl_slope = parseFloat(items[1])
        break
      case 'comments':
        hdr.description = items[0].substring(0, Math.min(79, items[0].length))
        break
      case 'RepetitionTime':
        TR = parseFloat(items[0])
        break
      case 'file':
        // One line per volume can point into the same file: the first starts it.
        if (isDetached) break
        isDetached = !items[0].startsWith('. ')
        // Optional after a file name, where it defaults to 0.
        hdr.vox_offset = Number(items[0].match(/\s(\d+)$/)?.[1] ?? 0)
        break
      default:
        break
    }
  }

  const ndim = hdr.dims[0]
  if (ndim > 5) {
    log.warn('reader only designed for a maximum of 5 dimensions (XYZTD)')
  }
  let nvox = 1
  for (let i = 0; i < ndim; i++) nvox *= Math.max(hdr.dims[i + 1], 1)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      hdr.affine[i][j] *= hdr.pixDims[j + 1]
    }
  }
  if (TR > 0) hdr.pixDims[4] = TR
  const source = isDetached ? pairedImgData : buffer
  if (!source) throw new Error('MIH header needs its image data file')
  if (isBit) hdr.numBitsPerVoxel = 1
  const dataEnd = hdr.vox_offset + Math.ceil((nvox * hdr.numBitsPerVoxel) / 8)
  if (source.byteLength < dataEnd) throw new Error('MIF image is truncated')
  const data = source.slice(hdr.vox_offset, dataEnd)

  let rawImg = data
  if (isBit) {
    hdr.numBitsPerVoxel = 8
    const img8 = new Uint8Array(nvox)
    const img1 = new Uint8Array(data)
    let j = 0
    for (let i = 0; i < nvox; i++) {
      const bit = i % 8
      img8[i] = (img1[j] >> (7 - bit)) & 1
      if (bit === 7) j++
    }
    rawImg = img8.buffer
  }

  // Before any typed view: a foreign-order float can read as NaN, and copying
  // it through a Float view may canonicalize its bits.
  swapToNativeEndian(hdr, rawImg)

  if (layout.length !== hdr.dims[0]) {
    log.warn('dims does not match layout')
  }

  let stride = 1
  const instride = [1, 1, 1, 1, 1]
  const inflip = [false, false, false, false, false]
  for (let i = 0; i < layout.length; i++) {
    for (let j = 0; j < layout.length; j++) {
      const a = Math.abs(layout[j])
      if (a !== i) continue
      instride[j] = stride
      if (layout[j] < 0 || Object.is(layout[j], -0)) inflip[j] = true
      stride *= hdr.dims[j + 1]
    }
  }

  const xlut = makeStrideLut(hdr.dims[1], instride[0], inflip[0])
  const ylut = makeStrideLut(hdr.dims[2], instride[1], inflip[1])
  const zlut = makeStrideLut(hdr.dims[3], instride[2], inflip[2])
  const tlut = makeStrideLut(hdr.dims[4], instride[3], inflip[3])
  const dlut = makeStrideLut(hdr.dims[5], instride[4], inflip[4])

  const Ctor = getTypedArrayConstructor(hdr.datatypeCode)
  if (!Ctor) throw new Error('unknown datatypeCode')
  const inVs = new Ctor(rawImg)
  const outVs = new Ctor(nvox)
  permute(inVs, outVs, hdr.dims, xlut, ylut, zlut, tlut, dlut)
  return { hdr, img: outVs.buffer as ArrayBuffer }
}

// A separate function lets JSC specialize the loop per array type; inline in
// read() it ran 3-6x slower.
function permute(
  inVs: ArrayLike<number>,
  outVs: { [i: number]: number },
  dims: number[],
  xlut: number[],
  ylut: number[],
  zlut: number[],
  tlut: number[],
  dlut: number[],
): void {
  let j = 0

  for (let d = 0; d < dims[5]; d++) {
    for (let t = 0; t < dims[4]; t++) {
      for (let z = 0; z < dims[3]; z++) {
        for (let y = 0; y < dims[2]; y++) {
          for (let x = 0; x < dims[1]; x++) {
            outVs[j] = inVs[xlut[x] + ylut[y] + zlut[z] + tlut[t] + dlut[d]]
            j++
          }
        }
      }
    }
  }
}
