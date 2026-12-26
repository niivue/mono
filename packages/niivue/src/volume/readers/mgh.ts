import { mat4 } from 'gl-matrix'
import * as nifti from 'nifti-reader-js'
import {
  type ColorTable,
  readColorTable,
  TAG_COLOR_TABLE,
} from '@/cmap/colorTable'
import { maybeDecompress } from '@/codecs/NVGz'
import { log } from '@/logger'
import { NiiDataType, NiiIntentCode } from '@/NVConstants'
import type { NIFTI1, NIFTI2, TypedVoxelArray } from '@/NVTypes'
import { swapToNativeEndian } from '@/volume/utils'

export const extensions = ['mgh', 'mgz']
export const type = 'nii'

export async function read(
  buffer: ArrayBuffer | Uint8Array,
  filename = '',
  _pairedImgData: ArrayBuffer | null = null,
): Promise<{
  hdr: NIFTI1 | NIFTI2
  img: ArrayBuffer | TypedVoxelArray
  labelTable?: ColorTable
}> {
  let raw: Uint8Array
  try {
    raw = new Uint8Array(await maybeDecompress(buffer))
  } catch (err) {
    log.error('Failed to decompress MGZ file.', err)
    throw err
  }
  const hdr = readHeader(raw, filename)
  const d = hdr.dims
  const expectedBytes = (d[1] * d[2] * d[3] * d[4] * hdr.numBitsPerVoxel) / 8
  // Copy: a Node Buffer's slice() is subarray(), so imgRaw.buffer would be the
  // whole underlying allocation, not the image.
  const imgRaw = new Uint8Array(
    raw.subarray(hdr.vox_offset, hdr.vox_offset + expectedBytes),
  )
  if (imgRaw.length < expectedBytes) throw new Error('MGH image is truncated')
  // MGH/MGZ image data is big-endian; swap multi-byte samples to host order.
  swapToNativeEndian(hdr, imgRaw.buffer)
  const tailAt = hdr.vox_offset + expectedBytes
  const tail = raw.subarray(tailAt, tailAt + MAX_TAIL_BYTES)
  return {
    // Readers must return raw multi-byte data as an ArrayBuffer so nii2volume
    // converts it to the typed array selected by hdr.datatypeCode. Returning
    // Uint8Array here would make downstream code treat every byte as a voxel.
    img: imgRaw.buffer,
    hdr: hdr,
    labelTable: settleLabels(hdr, imgRaw.buffer, tail),
  }
}

/** Most bytes kept after the voxels; a 15,000-entry table takes under 1 MB. */
export const MAX_TAIL_BYTES = 1 << 24

/** The colour table among the tagged records after the 20 bytes of scan parameters. */
function embeddedTable(tail: Uint8Array): ColorTable | null {
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
  try {
    for (let pos = 20; pos + 4 <= tail.length; ) {
      const tag = view.getInt32(pos, false)
      if (tag === TAG_COLOR_TABLE) return readColorTable(view, pos + 4)
      // Every other record states its length, as an int64.
      const length = Number(view.getBigInt64(pos + 4, false))
      if (length < 0) return null
      pos += 12 + length
    }
  } catch (e) {
    log.warn('MGH trailer is cut short; no colour table read', e)
  }
  return null
}

/**
 * Settle, now the voxels are read, the label intent readHeader guessed from a
 * name. `tail` is the bytes after the voxels, absent for a partial load.
 * Returns the file's own colour table, if it holds one.
 */
export function settleLabels(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer,
  tail: Uint8Array = new Uint8Array(),
): ColorTable | undefined {
  const table = embeddedTable(tail)
  if (table?.I.length) hdr.intent_code = NiiIntentCode.NIFTI_INTENT_LABEL
  dropFractionalLabel(hdr, img)
  return table?.I.length && hdr.intent_code === NiiIntentCode.NIFTI_INTENT_LABEL
    ? table
    : undefined
}

/**
 * Undo readHeader's label guess when a voxel is not a whole number: names such
 * as `p.aseg.mgz` (probabilities) and `lh.dwhite.ribbon.mgz` (distances) match
 * too. Not by datatype, as FreeSurfer also saves `aseg.mgz` as float32.
 */
function dropFractionalLabel(hdr: NIFTI1 | NIFTI2, img: ArrayBuffer): void {
  if (
    hdr.intent_code !== NiiIntentCode.NIFTI_INTENT_LABEL ||
    hdr.datatypeCode !== NiiDataType.DT_FLOAT32
  )
    return
  const voxels = new Float32Array(img)
  let i = 0
  while (i < voxels.length && Number.isInteger(voxels[i])) i++
  if (i === voxels.length) return
  hdr.intent_code = NiiIntentCode.NIFTI_INTENT_NONE
  hdr.intent_name = ''
}

/** The 284-byte MGH header; voxels follow it, big-endian. */
// filled holds 127/255, [lr]h.ribbon and the masks 1, the edit and defect
// maps flags or indices; plain ribbon.mgz holds table codes (2/3/41/42).
const notColorLutCodes =
  /filled|[lr]h\.ribbon|subcort\.mask|ctrl_pts|mca-dura|vsinus|surface\.defects|wm\.asegedit/

export function readHeader(raw: Uint8Array, filename = ''): NIFTI1 {
  const reader = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  // Names match on the base name: a folder such as study_filled/ or
  // study_aseg.mgz/ says nothing about the file.
  const base = filename.replace(/^.*[\\/]/, '')
  const hdr = new nifti.NIFTI1() as NIFTI1
  hdr.xyzt_units = 10 // mm, seconds
  if (raw.byteLength < 284) {
    log.error('File too small to be a valid MGH/MGZ header.')
    throw new Error('Invalid MGH/MGZ header')
  }
  // --- Read MGH Header Fields ---
  const version = reader.getInt32(0, false)
  const width = reader.getInt32(4, false)
  const height = reader.getInt32(8, false)
  const depth = reader.getInt32(12, false)
  const nframes = reader.getInt32(16, false)
  const mtype = reader.getInt32(20, false)
  const spacingX = reader.getFloat32(30, false)
  const spacingY = reader.getFloat32(34, false)
  const spacingZ = reader.getFloat32(38, false)
  const xr = reader.getFloat32(42, false)
  const xa = reader.getFloat32(46, false)
  const xs = reader.getFloat32(50, false)
  const yr = reader.getFloat32(54, false)
  const ya = reader.getFloat32(58, false)
  const ys = reader.getFloat32(62, false)
  const zr = reader.getFloat32(66, false)
  const za = reader.getFloat32(70, false)
  const zs = reader.getFloat32(74, false)
  const cr = reader.getFloat32(78, false)
  const ca = reader.getFloat32(82, false)
  const cs = reader.getFloat32(86, false)

  if (version !== 1 && version !== 257) {
    log.warn(`Unexpected MGH version: ${version}.`)
  }
  if (width <= 0 || height <= 0 || depth <= 0) {
    log.error(`Invalid MGH dimensions: ${width}x${height}x${depth}`)
    throw new Error('Invalid MGH dimensions')
  }

  // Map MGH data type directly onto nvImage.hdr
  switch (mtype) {
    case 0:
      hdr.numBitsPerVoxel = 8
      hdr.datatypeCode = NiiDataType.DT_UINT8
      break
    case 4:
      hdr.numBitsPerVoxel = 16
      hdr.datatypeCode = NiiDataType.DT_INT16
      break
    case 1:
      hdr.numBitsPerVoxel = 32
      hdr.datatypeCode = NiiDataType.DT_INT32
      break
    case 3:
      hdr.numBitsPerVoxel = 32
      hdr.datatypeCode = NiiDataType.DT_FLOAT32
      break
    default:
      log.error(`Unsupported MGH data type: ${mtype}`)
      throw new Error(`Unsupported MGH data type: ${mtype}`)
  }

  // Set dimensions directly onto nvImage.hdr
  hdr.dims[1] = width
  hdr.dims[2] = height
  hdr.dims[3] = depth
  hdr.dims[4] = Math.max(1, nframes)
  hdr.dims[0] = hdr.dims[4] > 1 ? 4 : 3

  // Set pixel dimensions directly onto nvImage.hdr (using abs)
  hdr.pixDims[0] = 1
  hdr.pixDims[1] = Math.abs(spacingX)
  hdr.pixDims[2] = Math.abs(spacingY)
  hdr.pixDims[3] = Math.abs(spacingZ)
  hdr.pixDims[4] = 0

  hdr.sform_code = 1
  hdr.qform_code = 0
  hdr.sform_code = 1
  const rot44 = mat4.fromValues(
    xr * hdr.pixDims[1],
    yr * hdr.pixDims[2],
    zr * hdr.pixDims[3],
    0,
    xa * hdr.pixDims[1],
    ya * hdr.pixDims[2],
    za * hdr.pixDims[3],
    0,
    xs * hdr.pixDims[1],
    ys * hdr.pixDims[2],
    zs * hdr.pixDims[3],
    0,
    0,
    0,
    0,
    1,
  )
  const Pcrs = [hdr.dims[1] / 2.0, hdr.dims[2] / 2.0, hdr.dims[3] / 2.0, 1]

  const PxyzOffset = [0, 0, 0, 0]
  for (let i = 0; i < 3; i++) {
    PxyzOffset[i] = 0
    for (let j = 0; j < 3; j++) {
      PxyzOffset[i] = PxyzOffset[i] + rot44[j + i * 4] * Pcrs[j]
    }
  }
  hdr.affine = [
    [rot44[0], rot44[1], rot44[2], cr - PxyzOffset[0]],
    [rot44[4], rot44[5], rot44[6], ca - PxyzOffset[1]],
    [rot44[8], rot44[9], rot44[10], cs - PxyzOffset[2]],
    [0, 0, 0, 1],
  ]

  hdr.vox_offset = 284
  hdr.magic = 'n+1'
  hdr.littleEndian = false
  // label detection based on:
  // https://github.com/pwighton/mgz-optimize/blob/main/mgz_optimize.py
  // option 1: detect label by version number
  let isLabel = version === 257
  // option 2: detect label by filename
  if (!isLabel) {
    const mgLabelFiles = [
      'aparc.DKTatlas+aseg.deep.mg',
      'aparc+aseg.mg',
      'aparc.DKTatlas+aseg.mg',
      'aparc.a2005s+aseg.mg',
      'aparc.a2009s+aseg.mg',
      'apas+head.mg',
      'apas+head.samseg.mg',
      'aseg.auto.mg',
      'aseg.auto_noCCseg.mg',
      'aseg.mg',
      'aseg.presurf.hypos.mg',
      'aseg.presurf.mg',
      'brainstemSsLabels.v13.FSvoxelSpace.mg',
      'brainstemSsLabels.v13.mg',
      'ctrl_pts.mg',
      'filled.auto.mg',
      'filled.mg',
      'gtmseg.mg',
      'hypothalamic_subunits_seg.v1.mg',
      'lh.hippoAmygLabels-T1.v22.CA.FSvoxelSpace.mg',
      'lh.hippoAmygLabels-T1.v22.CA.mg',
      'lh.hippoAmygLabels-T1.v22.FS60.FSvoxelSpace.mg',
      'lh.hippoAmygLabels-T1.v22.FS60.mg',
      'lh.hippoAmygLabels-T1.v22.FSvoxelSpace.mg',
      'lh.hippoAmygLabels-T1.v22.HBT.FSvoxelSpace.mg',
      'lh.hippoAmygLabels-T1.v22.HBT.mg',
      'lh.hippoAmygLabels-T1.v22.mg',
      'lh.ribbon.mg',
      'mca-dura.mg',
      'rh.hippoAmygLabels-T1.v22.CA.FSvoxelSpace.mg',
      'rh.hippoAmygLabels-T1.v22.CA.mg',
      'rh.hippoAmygLabels-T1.v22.FS60.FSvoxelSpace.mg',
      'rh.hippoAmygLabels-T1.v22.FS60.mg',
      'rh.hippoAmygLabels-T1.v22.FSvoxelSpace.mg',
      'rh.hippoAmygLabels-T1.v22.HBT.FSvoxelSpace.mg',
      'rh.hippoAmygLabels-T1.v22.HBT.mg',
      'rh.hippoAmygLabels-T1.v22.mg',
      'rh.ribbon.mg',
      'ribbon.mg',
      'synthseg.mg',
      'synthseg.rca.mg',
      'vsinus.mg',
      'subcort.mask.1mm.mg',
      'subcort.mask.mg',
      'surface.defects.mg',
      'ThalamicNuclei.v13.T1.FSvoxelSpace.mg',
      'ThalamicNuclei.v13.T1.mg',
      'wm.asegedit.mg',
      'wmparc.mg',
    ]
    isLabel = mgLabelFiles.some((label) => base.includes(label))
  }
  // The label intent gives the volume a label colormap and nearest sampling;
  // the intent name picks FreeSurfer's colour table (FreeSurferColorLUT),
  // except for masks and flag maps whose values are not its codes.
  if (isLabel) {
    hdr.intent_code = NiiIntentCode.NIFTI_INTENT_LABEL
    if (!notColorLutCodes.test(base)) hdr.intent_name = 'freesurfer'
  }
  return hdr
}
