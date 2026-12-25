import * as nifti from 'nifti-reader-js'
import { decompressToArrayBuffer } from '@/codecs/NVGz'
import { log } from '@/logger'
import { NiiDataType } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import {
  affineColumnSpacing,
  isPlatformLittleEndian,
  swapToNativeEndian,
} from '@/volume/utils'

function setPixDimFromSForm(hdr: NIFTI1 | NIFTI2): void {
  const [sx, sy, sz] = affineColumnSpacing(hdr.affine)
  hdr.pixDims[1] = sx
  hdr.pixDims[2] = sy
  hdr.pixDims[3] = sz
}

function THD_daxes_to_NIFTI(
  hdr: NIFTI1 | NIFTI2,
  xyzDelta: number[],
  xyzOrigin: number[],
  orientSpecific: number[],
): void {
  hdr.sform_code = 2
  const ORIENT_xyz = 'xxyyzzg'
  let nif_x_axnum = -1
  let nif_y_axnum = -1
  let nif_z_axnum = -1
  const axcode = ['x', 'y', 'z']
  axcode[0] = ORIENT_xyz[orientSpecific[0]]
  axcode[1] = ORIENT_xyz[orientSpecific[1]]
  axcode[2] = ORIENT_xyz[orientSpecific[2]]
  const axstep = xyzDelta.slice(0, 3)
  const axstart = xyzOrigin.slice(0, 3)
  for (let ii = 0; ii < 3; ii++) {
    if (axcode[ii] === 'x') nif_x_axnum = ii
    else if (axcode[ii] === 'y') nif_y_axnum = ii
    else nif_z_axnum = ii
  }
  if (nif_x_axnum < 0 || nif_y_axnum < 0 || nif_z_axnum < 0) return
  if (
    nif_x_axnum === nif_y_axnum ||
    nif_x_axnum === nif_z_axnum ||
    nif_y_axnum === nif_z_axnum
  )
    return
  hdr.pixDims[1] = Math.abs(axstep[0])
  hdr.pixDims[2] = Math.abs(axstep[1])
  hdr.pixDims[3] = Math.abs(axstep[2])
  hdr.affine = [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ]
  hdr.affine[0][nif_x_axnum] = -axstep[nif_x_axnum]
  hdr.affine[1][nif_y_axnum] = -axstep[nif_y_axnum]
  hdr.affine[2][nif_z_axnum] = axstep[nif_z_axnum]
  hdr.affine[0][3] = -axstart[nif_x_axnum]
  hdr.affine[1][3] = -axstart[nif_y_axnum]
  hdr.affine[2][3] = axstart[nif_z_axnum]
}

export const extensions = ['head']
export const type = 'nii'

/** Header from the .HEAD text; the .BRIK holds only voxels. */
export function readHeader(dataBuffer: ArrayBuffer): NIFTI1 {
  const hdr = new nifti.NIFTI1() as NIFTI1
  hdr.xyzt_units = 10 // mm, seconds
  // Host order unless BYTEORDER_STRING says otherwise.
  hdr.littleEndian = isPlatformLittleEndian()
  hdr.dims[0] = 3
  hdr.pixDims = [1, 1, 1, 1, 1, 0, 0, 0]
  let orientSpecific = [0, 0, 0]
  let xyzOrigin = [0, 0, 0]
  let xyzDelta = [1, 1, 1]
  const txt = new TextDecoder().decode(dataBuffer)
  const lines = txt.split(/\r?\n/)
  const mod = (dataBuffer.byteLength + 8) % 16
  const len = dataBuffer.byteLength + (16 - mod)
  const extBuffer = new ArrayBuffer(len)
  new Uint8Array(extBuffer).set(new Uint8Array(dataBuffer))
  const newExtension = new nifti.NIFTIEXTENSION(len + 8, 42, extBuffer, true)
  const hdrExt = hdr as unknown as {
    addExtension?: (ext: unknown) => void
    extensionCode?: number
    extensionFlag?: Uint8Array
    extensionSize?: number
  }
  hdrExt.addExtension?.(newExtension)
  hdrExt.extensionCode = 42
  if (hdrExt.extensionFlag) {
    hdrExt.extensionFlag[0] = 1
  }
  hdrExt.extensionSize = len + 8

  const nlines = lines.length
  let i = 0
  let hasIJK_TO_DICOM_REAL = false
  while (i < nlines) {
    let line = lines[i]
    i++
    if (!line.startsWith('type')) continue
    const isInt = line.includes('integer-attribute')
    const isFloat = line.includes('float-attribute')
    line = lines[i]
    i++
    if (!line.startsWith('name')) continue
    let items: Array<string | number> = line.split('= ')
    const key = items[1]
    line = lines[i]
    i++
    items = line.split('= ')
    let count = parseInt(items[1] as string, 10)
    if (count < 1) continue
    line = lines[i]
    i++
    items = line.trim().split(/\s+/)
    if (isFloat || isInt) {
      while (items.length < count) {
        line = lines[i]
        i++
        const items2 = line.trim().split(/\s+/)
        items.push(...items2)
      }
      for (let j = 0; j < count; j++) {
        items[j] = parseFloat(items[j] as string)
      }
    }
    switch (key) {
      case 'BYTEORDER_STRING':
        if ((items[0] as string).includes('LSB_FIRST')) hdr.littleEndian = true
        else if ((items[0] as string).includes('MSB_FIRST'))
          hdr.littleEndian = false
        break
      case 'BRICK_TYPES': {
        hdr.dims[4] = count
        const datatype = parseInt(items[0] as string, 10)
        if (datatype === 0) {
          hdr.numBitsPerVoxel = 8
          hdr.datatypeCode = NiiDataType.DT_UINT8
        } else if (datatype === 1) {
          hdr.numBitsPerVoxel = 16
          hdr.datatypeCode = NiiDataType.DT_INT16
        } else if (datatype === 3) {
          hdr.numBitsPerVoxel = 32
          hdr.datatypeCode = NiiDataType.DT_FLOAT32
        } else {
          log.warn('Unknown BRICK_TYPES ', datatype)
        }
        break
      }
      case 'IJK_TO_DICOM_REAL':
        if (count < 12) break
        hasIJK_TO_DICOM_REAL = true
        hdr.sform_code = 2
        hdr.affine = [
          [-items[0], -items[1], -items[2], -items[3]],
          [-items[4], -items[5], -items[6], -items[7]],
          [
            items[8] as number,
            items[9] as number,
            items[10] as number,
            items[11] as number,
          ],
          [0, 0, 0, 1],
        ]
        break
      case 'DATASET_DIMENSIONS':
        count = Math.max(count, 3)
        for (let j = 0; j < count; j++) hdr.dims[j + 1] = items[j] as number
        break
      case 'ORIENT_SPECIFIC':
        orientSpecific = items as number[]
        break
      case 'ORIGIN':
        xyzOrigin = items as number[]
        break
      case 'DELTA':
        xyzDelta = items as number[]
        break
      case 'TAXIS_FLOATS':
        hdr.pixDims[4] = items[0] as number
        break
      default:
        break
    }
  }
  if (!hasIJK_TO_DICOM_REAL) {
    THD_daxes_to_NIFTI(hdr, xyzDelta, xyzOrigin, orientSpecific)
  } else {
    setPixDimFromSForm(hdr)
  }
  return hdr
}

export async function read(
  dataBuffer: ArrayBuffer,
  _name?: string,
  pairedImgData: ArrayBuffer | null = null,
): Promise<{ hdr: NIFTI1 | NIFTI2; img: ArrayBuffer | TypedVoxelArray }> {
  const hdr = readHeader(dataBuffer)
  const nBytes =
    (hdr.numBitsPerVoxel / 8) *
    hdr.dims[1] *
    hdr.dims[2] *
    hdr.dims[3] *
    hdr.dims[4]
  if (!pairedImgData) {
    throw new Error('pairedImgData not set')
  }
  // A gzip BRIK may be no smaller than the raw voxels, and a raw BRIK may
  // start with the gzip magic. Only an exact-length file can be raw, so any
  // other inflate failure is a damaged .BRIK.gz and must not load as voxels.
  const stored = new Uint8Array(pairedImgData)
  const isGz = stored[0] === 0x1f && stored[1] === 0x8b && stored[2] === 8
  if (isGz || stored.length < nBytes) {
    try {
      const dataSection = await decompressToArrayBuffer(stored)
      swapToNativeEndian(hdr, dataSection)
      return { hdr, img: dataSection }
    } catch (err) {
      if (stored.length !== nBytes) throw err
    }
  }
  const dataSection = pairedImgData.slice(0)
  swapToNativeEndian(hdr, dataSection)
  return { hdr, img: dataSection }
}
