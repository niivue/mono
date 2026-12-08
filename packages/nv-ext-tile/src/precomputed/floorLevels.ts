// Synthetic coarse levels. Core installs a coarse floor (one whole-volume
// texture of the coarsest level, drawn wherever a brick is not resident yet)
// only when that level fits 256^3 voxels and 512 per edge. Many Precomputed
// pyramids stop well above that (MICrONS EM: 832 x 704 x 409; FAFB: 972 x 524
// x 221), so they would stream with no floor and flash while refocusing. These
// helpers add 2x mean-downsampled levels below the coarsest stated scale until
// one fits.

import type { Vec3 } from './precomputedChunks'
import type { PrecomputedDataType } from './precomputedInfo'

/** Core's coarse floor caps (NVChunkedVolume COARSE_FLOOR_MAX_*). */
export const FLOOR_MAX_VOXELS = 256 ** 3
export const FLOOR_MAX_EDGE = 512

export interface FloorCaps {
  maxVoxels: number
  maxEdge: number
}

const CORE_CAPS: FloorCaps = {
  maxVoxels: FLOOR_MAX_VOXELS,
  maxEdge: FLOOR_MAX_EDGE,
}

/** Shape of a level downsampled by `factor` on every axis. */
export const downsampledShape = (shape: Vec3, factor: number): Vec3 =>
  shape.map((n) => Math.ceil(n / factor)) as Vec3

/** Downsample factors (2, 4, ...) to add below `coarsest` until one fits the floor caps. */
export function floorFactors(
  coarsest: Vec3,
  caps: FloorCaps = CORE_CAPS,
): number[] {
  const fits = (s: Vec3): boolean =>
    s[0] * s[1] * s[2] <= caps.maxVoxels && Math.max(...s) <= caps.maxEdge
  const factors: number[] = []
  let f = 1
  while (!fits(downsampledShape(coarsest, f)) && f < 2 ** 16) {
    f *= 2
    factors.push(f)
  }
  return factors
}

type Voxels =
  | Uint8Array
  | Int8Array
  | Uint16Array
  | Int16Array
  | Uint32Array
  | Int32Array
  | Float32Array

export function voxelView(
  bytes: Uint8Array,
  dataType: PrecomputedDataType,
): Voxels {
  const { buffer, byteOffset, byteLength } = bytes
  switch (dataType) {
    case 'uint8':
      return bytes
    case 'int8':
      return new Int8Array(buffer, byteOffset, byteLength)
    case 'uint16':
      return new Uint16Array(buffer, byteOffset, byteLength / 2)
    case 'int16':
      return new Int16Array(buffer, byteOffset, byteLength / 2)
    case 'uint32':
      return new Uint32Array(buffer, byteOffset, byteLength / 4)
    case 'int32':
      return new Int32Array(buffer, byteOffset, byteLength / 4)
    case 'float32':
      return new Float32Array(buffer, byteOffset, byteLength / 4)
    default:
      throw new Error(`precomputed: cannot downsample ${dataType}`)
  }
}

/**
 * Accumulate `src` (a region of the source level, `srcDims`, first voxel at
 * `srcOrigin` in that level) into `sums` / `counts` for an output region of
 * `outDims` whose first voxel is `outOrigin` at `factor` x coarser. Only source
 * voxels inside `[0, levelSize)` count, so edge voxels average what exists.
 * `components` interleaved values per voxel (3 for RGB) each get a sum;
 * `counts` stays one per voxel.
 */
export function accumulateMean(
  src: Voxels,
  srcOrigin: Vec3,
  srcDims: Vec3,
  levelSize: Vec3,
  factor: number,
  outOrigin: Vec3,
  outDims: Vec3,
  sums: Float64Array,
  counts: Uint32Array,
  components = 1,
): void {
  const z0 = Math.max(0, srcOrigin[2])
  const z1 = Math.min(levelSize[2], srcOrigin[2] + srcDims[2])
  const y0 = Math.max(0, srcOrigin[1])
  const y1 = Math.min(levelSize[1], srcOrigin[1] + srcDims[1])
  const x0 = Math.max(0, srcOrigin[0])
  const x1 = Math.min(levelSize[0], srcOrigin[0] + srcDims[0])
  for (let z = z0; z < z1; z++) {
    const oz = Math.floor(z / factor) - outOrigin[2]
    if (oz < 0 || oz >= outDims[2]) continue
    for (let y = y0; y < y1; y++) {
      const oy = Math.floor(y / factor) - outOrigin[1]
      if (oy < 0 || oy >= outDims[1]) continue
      const srcRow =
        ((z - srcOrigin[2]) * srcDims[1] + (y - srcOrigin[1])) * srcDims[0]
      const outRow = (oz * outDims[1] + oy) * outDims[0]
      // Grayscale keeps its own loop: the per-component loop costs it ~50%.
      if (components === 1) {
        for (let x = x0; x < x1; x++) {
          const ox = Math.floor(x / factor) - outOrigin[0]
          if (ox < 0 || ox >= outDims[0]) continue
          sums[outRow + ox] += src[srcRow + x - srcOrigin[0]]
          counts[outRow + ox]++
        }
        continue
      }
      for (let x = x0; x < x1; x++) {
        const ox = Math.floor(x / factor) - outOrigin[0]
        if (ox < 0 || ox >= outDims[0]) continue
        const o = outRow + ox
        const i = (srcRow + x - srcOrigin[0]) * components
        for (let k = 0; k < components; k++)
          sums[o * components + k] += src[i + k]
        counts[o]++
      }
    }
  }
}

/** Write the means into `out` (rounded for integer types; empty cells stay 0). */
export function writeMeans(
  sums: Float64Array,
  counts: Uint32Array,
  out: Voxels,
  dataType: PrecomputedDataType,
  components = 1,
): void {
  const round = dataType !== 'float32'
  for (let v = 0; v < counts.length; v++) {
    const n = counts[v]
    if (n === 0) continue
    for (let i = v * components; i < (v + 1) * components; i++) {
      const mean = sums[i] / n
      out[i] = round ? Math.round(mean) : mean
    }
  }
}
