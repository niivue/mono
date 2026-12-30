import { Encoder } from 'cbor-x'
import { log } from '@/logger'
import type { NIFTI1, NIFTI2 } from '@/NVTypes'
import {
  spatialCode,
  spatialUnit,
  temporalUnitScale,
  toTypedView,
} from '../utils'

export const extensions = ['IWI.CBOR']

// ITK-Wasm reads spacing and origin only as CBOR floats, whole numbers too.
// Its integer fields are therefore BigInt.
const encoder = new Encoder({ useRecords: false, alwaysUseFloat: true })

export async function write(
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer,
): Promise<ArrayBuffer> {
  const nDim = Math.max(3, hdr.dims[0]) // a 2D slice has a 3D position
  const iwi: Record<string, unknown> = {
    imageType: {
      dimension: BigInt(nDim),
      componentType: 'uint8',
      pixelType: 'Scalar',
      components: 1n,
    },
    direction: new Float64Array(nDim * nDim),
    origin: new Array(nDim).fill(0),
    size: [] as bigint[],
    spacing: [] as number[],
    metadata: [],
  }

  const imageType = iwi.imageType as Record<string, unknown>
  const spacing = iwi.spacing as number[]
  const size = iwi.size as bigint[]
  const origin = iwi.origin as number[]
  const direction = iwi.direction as Float64Array

  // IWI has no unit field: ITK reads its geometry as mm, and time as seconds.
  const { mm: mmPerUnit } = spatialUnit(hdr.xyzt_units)
  if (!spatialCode(hdr.xyzt_units))
    log.warn('IWI: the image states no spatial unit; saved as mm')
  const unitScale = [mmPerUnit, mmPerUnit, mmPerUnit]
  unitScale[3] = temporalUnitScale(hdr.xyzt_units)
  for (let i = 0; i < nDim; i++) {
    spacing[i] = hdr.pixDims[i + 1] * (unitScale[i] ?? 1)
    size[i] = BigInt(Math.max(1, hdr.dims[i + 1]))
    direction[i * nDim + i] = 1
  }

  for (let row = 0; row < 3; row++) {
    const sign = row < 2 ? -1 : 1 // NIFTI is RAS, IWI is LPS
    origin[row] = sign * hdr.affine[row][3] * mmPerUnit
    for (let axis = 0; axis < 3; axis++)
      direction[axis * nDim + row] =
        (sign * hdr.affine[row][axis]) / hdr.pixDims[axis + 1]
  }

  // Nor has IWI a slope or intercept: store scaled voxels as real values.
  let { datatypeCode } = hdr
  const slope = hdr.scl_slope || 1
  const inter = hdr.scl_inter || 0
  const raw = slope === 1 && inter === 0 ? null : toTypedView(img, datatypeCode)
  if (raw) {
    const isWide = [8, 64, 768].includes(datatypeCode) // int32, float64, uint32
    const real = isWide
      ? new Float64Array(raw.length)
      : new Float32Array(raw.length)
    for (let i = 0; i < raw.length; i++) real[i] = raw[i] * slope + inter
    img = real.buffer
    datatypeCode = isWide ? 64 : 16
  }

  if (datatypeCode === 128) {
    imageType.pixelType = 'RGB'
    imageType.componentType = 'uint8'
    imageType.components = 3n
    iwi.data = new Uint8Array(img)
  } else if (datatypeCode === 64) {
    imageType.componentType = 'float64'
    iwi.data = new Float64Array(img)
  } else if (datatypeCode === 16) {
    imageType.componentType = 'float32'
    iwi.data = new Float32Array(img)
  } else if (datatypeCode === 2) {
    imageType.componentType = 'uint8'
    iwi.data = new Uint8Array(img)
  } else if (datatypeCode === 4) {
    imageType.componentType = 'int16'
    iwi.data = new Int16Array(img)
  } else if (datatypeCode === 512) {
    imageType.componentType = 'uint16'
    iwi.data = new Uint16Array(img)
  } else if (datatypeCode === 8) {
    imageType.componentType = 'int32'
    iwi.data = new Int32Array(img)
  } else {
    throw new Error(`NIfTI voxels use unsupported datatype ${datatypeCode}.`)
  }

  const encoded = encoder.encode(iwi)
  // Copy: encode returns a view (a Node Buffer in Bun) whose slice does not.
  return new Uint8Array(encoded).buffer
}
