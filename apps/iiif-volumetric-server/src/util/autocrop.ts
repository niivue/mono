// Tight-bbox autocrop for volume pyramid levels. Strips background-only
// borders from a downsampled volume and shifts the affine so world
// coordinates of any retained voxel are unchanged.

import { VolumeHandle } from '../adapters/volumeHandle.ts'
import { cropVoxels, shiftedAffine } from './subvolume.ts'

export type Bbox6 = readonly [number, number, number, number, number, number]

export function autocropBackground(volume: VolumeHandle): number {
  if (
    volume.dtype === 'uint8' ||
    volume.dtype === 'int8' ||
    volume.dtype === 'rgb24' ||
    volume.dtype === 'rgba32'
  ) {
    return 0
  }
  const { min } = volume.intensityRange()
  if (volume.dtype === 'float32' || volume.dtype === 'float64') return min
  return Math.round(min)
}

export function computeTightBbox(
  volume: VolumeHandle,
  background: number,
): Bbox6 | null {
  const [sx, sy, sz] = volume.shape
  const data = volume.data
  const colorBytes =
    volume.dtype === 'rgb24' ? 3 : volume.dtype === 'rgba32' ? 4 : 0

  let x0 = sx
  let y0 = sy
  let z0 = sz
  let x1 = -1
  let y1 = -1
  let z1 = -1

  if (colorBytes === 0) {
    for (let z = 0; z < sz; z++) {
      for (let y = 0; y < sy; y++) {
        const rowBase = y * sx + z * sx * sy
        for (let x = 0; x < sx; x++) {
          if ((data[rowBase + x] as number) !== background) {
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
            if (z < z0) z0 = z
            if (z > z1) z1 = z
          }
        }
      }
    }
  } else {
    const bpcv = colorBytes
    for (let z = 0; z < sz; z++) {
      for (let y = 0; y < sy; y++) {
        for (let x = 0; x < sx; x++) {
          const off = (x + y * sx + z * sx * sy) * bpcv
          let fg = false
          for (let c = 0; c < bpcv; c++) {
            if ((data[off + c] as number) !== background) {
              fg = true
              break
            }
          }
          if (fg) {
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
            if (z < z0) z0 = z
            if (z > z1) z1 = z
          }
        }
      }
    }
  }

  if (x1 < 0) return null
  return [x0, y0, z0, x1 + 1, y1 + 1, z1 + 1]
}

export function cropVolume(volume: VolumeHandle, bbox: Bbox6): VolumeHandle {
  const [x0, y0, z0, x1, y1, z1] = bbox
  return new VolumeHandle({
    shape: [x1 - x0, y1 - y0, z1 - z0],
    spacing: volume.spacing,
    dtype: volume.dtype,
    data: cropVoxels(volume, { x0, y0, z0, x1, y1, z1 }),
    affine: shiftedAffine(volume.affine, x0, y0, z0),
    units: volume.units,
    sclSlope: volume.sclSlope,
    sclInter: volume.sclInter,
    metadata: volume.metadata,
  })
}
