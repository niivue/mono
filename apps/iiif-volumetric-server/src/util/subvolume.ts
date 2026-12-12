// Subvolume helpers shared by the registry, crop routes and autocrop.
import type { SubvolumeBbox } from '../adapters/nifti.ts'
import type {
  Affine4x4,
  Shape3,
  VolumeHandle,
  VoxelArray,
} from '../adapters/volumeHandle.ts'
import { HttpError } from './http.ts'

const clamp = (n: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, n))

/** `bbox` clamped to `shape`; HTTP 400 when nothing is left. */
export function clampBbox(bbox: SubvolumeBbox, shape: Shape3): SubvolumeBbox {
  const [sx, sy, sz] = shape
  const x0 = clamp(bbox.x0, 0, sx)
  const y0 = clamp(bbox.y0, 0, sy)
  const z0 = clamp(bbox.z0, 0, sz)
  const x1 = clamp(bbox.x1, x0, sx)
  const y1 = clamp(bbox.y1, y0, sy)
  const z1 = clamp(bbox.z1, z0, sz)
  if (x1 <= x0 || y1 <= y0 || z1 <= z0) {
    throw new HttpError(400, 'bbox produced an empty subvolume')
  }
  return { x0, y0, z0, x1, y1, z1 }
}

/** `affine` moved so voxel (0,0,0) lands where voxel (x0,y0,z0) did. */
export function shiftedAffine(
  affine: Affine4x4 | null,
  x0: number,
  y0: number,
  z0: number,
): Affine4x4 | null {
  if (!affine) return null
  const out = affine.map((row) => [...row]) as [
    [number, number, number, number],
    [number, number, number, number],
    [number, number, number, number],
    [number, number, number, number],
  ]
  out[0][3] += affine[0][0] * x0 + affine[0][1] * y0 + affine[0][2] * z0
  out[1][3] += affine[1][0] * x0 + affine[1][1] * y0 + affine[1][2] * z0
  out[2][3] += affine[2][0] * x0 + affine[2][1] * y0 + affine[2][2] * z0
  return out
}

/** The voxels of `volume` in [x0,x1) x [y0,y1) x [z0,z1), x fastest. */
export function cropVoxels(
  volume: VolumeHandle,
  { x0, y0, z0, x1, y1, z1 }: SubvolumeBbox,
): VoxelArray {
  const cw = x1 - x0
  const ch = y1 - y0
  const cd = z1 - z0
  const [sx, sy] = volume.shape
  const src = volume.data
  const colorBytes =
    volume.dtype === 'rgb24' ? 3 : volume.dtype === 'rgba32' ? 4 : 0
  const elemsPerVoxel = colorBytes || 1
  const Ctor = src.constructor as new (length: number) => VoxelArray
  const out = new Ctor(cw * ch * cd * elemsPerVoxel)
  const rowElems = cw * elemsPerVoxel
  for (let z = 0; z < cd; z++) {
    for (let y = 0; y < ch; y++) {
      const srcOff = (x0 + (y0 + y) * sx + (z0 + z) * sx * sy) * elemsPerVoxel
      const dstOff = (y * cw + z * cw * ch) * elemsPerVoxel
      ;(out as { set: (s: VoxelArray, o: number) => void }).set(
        src.subarray(srcOff, srcOff + rowElems) as VoxelArray,
        dstOff,
      )
    }
  }
  return out
}
