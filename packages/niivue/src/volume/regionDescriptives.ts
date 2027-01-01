import { mat4 } from 'gl-matrix'
import { log } from '@/logger'
import { vox2mm } from '@/math/NVTransforms'
import type { NVImage } from '@/NVTypes'
import {
  computeDescriptiveStats,
  type DescriptiveStats,
  type VoxelStats,
} from '@/volume/descriptives'
import { getImageDataRAS, voxelSizeMM } from '@/volume/utils'

/**
 * One mask for getDescriptives: a volume index, whose non-zero voxels count,
 * or a volume index with the label values whose voxels count.
 */
type DescriptivesMask = number | { index: number; values: number[] }

export type DescriptivesOptions = {
  volumeIndex?: number
  masks?: DescriptivesMask[]
  isDrawingMask?: boolean
  drawPenValues?: number[]
}

function inBounds(length: number, index: number, name: string): boolean {
  if (index < 0 || index >= length) {
    log.warn(`${name} index ${index} out of bounds (${length} loaded).`)
    return false
  }
  return true
}

/**
 * Returns `null` when grids match (no resampling needed), a column-major 4x4
 * target-voxel -> grid-voxel matrix when they differ, or `false` when invalid.
 */
function targetToGridMatrix(
  dataLength: number,
  grid: NVImage,
  target: NVImage,
): mat4 | null | false {
  const t = target.dimsRAS
  const g = grid.dimsRAS
  if (!t || !g || dataLength < g[1] * g[2] * g[3]) return false
  const sameDims = t[1] === g[1] && t[2] === g[2] && t[3] === g[3]
  const tm = target.matRAS
  const gm = grid.matRAS
  if (sameDims && (tm === gm || (tm && gm && mat4.equals(tm, gm)))) return null
  if (!tm || !gm) return false
  // matRAS is row-major voxel-to-mm (voxel centres at integer indices);
  // compose target voxel -> mm -> grid voxel.
  const toGrid = mat4.transpose(mat4.create(), gm)
  if (!mat4.invert(toGrid, toGrid)) return false
  return mat4.multiply(toGrid, toGrid, mat4.transpose(mat4.create(), tm))
}

function buildByteLut(values: number[]): Uint8Array | null {
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isInteger(v) || v < 0 || v > 255) return null
  }
  const lut = new Uint8Array(256)
  for (let i = 0; i < values.length; i++) lut[values[i]] = 1
  return lut
}

interface RasSource {
  data: ArrayLike<number | bigint>
  base: number
  sx: number
  sy: number
  sz: number
  isIdentity: boolean
}

function rasSourceOfVolume(vol: NVImage): RasSource | null {
  if (!vol.img || !vol.dimsRAS || !vol.img2RASstep || !vol.img2RASstart)
    return null
  const vx = vol.dimsRAS[1]
  const vy = vol.dimsRAS[2]
  const vz = vol.dimsRAS[3]
  const st = vol.img2RASstart
  const sp = vol.img2RASstep
  const base = st[0] + st[1] + st[2]
  const isIdentity =
    base === 0 && sp[0] === 1 && sp[1] === vx && sp[2] === vx * vy
  if (vol.img.length < vx * vy * vz) return null
  return {
    data: vol.img as ArrayLike<number | bigint>,
    base,
    sx: sp[0],
    sy: sp[1],
    sz: sp[2],
    isIdentity,
  }
}

function rasSourceOfLinear(
  data: ArrayLike<number>,
  grid: NVImage,
): RasSource | null {
  const g = grid.dimsRAS
  if (!g || data.length !== g[1] * g[2] * g[3]) return null
  const vx = g[1]
  const vy = g[2]
  return { data, base: 0, sx: 1, sy: vx, sz: vx * vy, isIdentity: true }
}

function applyMaskToBitset(
  bits: Uint32Array,
  nVox: number,
  src: RasSource,
  grid: NVImage,
  target: NVImage,
  m: mat4 | null,
  keepFn: (rawVal: number) => boolean,
): void {
  const { data, base, sx, sy, sz, isIdentity } = src
  if (m === null && isIdentity) {
    const nWords = bits.length
    for (let w = 0; w < nWords; w++) {
      let word = bits[w]
      if (word === 0) continue
      const off = w * 32
      const end = Math.min(32, nVox - off)
      for (let b = 0; b < end; b++) {
        const bit = 1 << b
        if ((word & bit) !== 0 && !keepFn(Math.fround(Number(data[off + b])))) {
          word &= ~bit
        }
      }
      bits[w] = word
    }
    return
  }
  const t = target.dimsRAS as number[]
  const tx = t[1]
  const ty = t[2]
  const tz = t[3]
  if (m === null) {
    let i = 0
    for (let z = 0; z < tz; z++) {
      const zi = base + z * sz
      for (let y = 0; y < ty; y++) {
        const yi = zi + y * sy
        for (let x = 0; x < tx; x++, i++) {
          const w = Math.floor(i / 32)
          const bit = 1 << (i & 31)
          if ((bits[w] & bit) === 0) continue
          if (!keepFn(Math.fround(Number(data[yi + x * sx])))) {
            bits[w] &= ~bit
          }
        }
      }
    }
    return
  }
  const g = grid.dimsRAS as number[]
  const gx = g[1]
  const gy = g[2]
  const gz = g[3]
  const m0 = m[0]
  const m1 = m[1]
  const m2 = m[2]
  const m4 = m[4]
  const m5 = m[5]
  const m6 = m[6]
  const m8 = m[8]
  const m9 = m[9]
  const m10 = m[10]
  const m12 = m[12]
  const m13 = m[13]
  const m14 = m[14]
  let i = 0
  for (let z = 0; z < tz; z++) {
    const m8z = m8 * z
    const m9z = m9 * z
    const m10z = m10 * z
    for (let y = 0; y < ty; y++) {
      const m4y = m4 * y
      const m5y = m5 * y
      const m6y = m6 * y
      for (let x = 0; x < tx; x++, i++) {
        const w = Math.floor(i / 32)
        const bit = 1 << (i & 31)
        if ((bits[w] & bit) === 0) continue
        // Preserve left-to-right addition order for exact half-voxel rounding parity.
        const ix = Math.round(m0 * x + m4y + m8z + m12)
        const iy = Math.round(m1 * x + m5y + m9z + m13)
        const iz = Math.round(m2 * x + m6y + m10z + m14)
        if (
          ix < 0 ||
          iy < 0 ||
          iz < 0 ||
          ix >= gx ||
          iy >= gy ||
          iz >= gz ||
          !keepFn(Math.fround(Number(data[base + ix * sx + iy * sy + iz * sz])))
        ) {
          bits[w] &= ~bit
        }
      }
    }
  }
}

function computeStatsFromSource(
  src: RasSource,
  dimsRAS: number[],
  slope: number,
  inter: number,
  voxelVolumeMM3: number,
  mask: Uint32Array | null,
): { stats: VoxelStats; minI: number; maxI: number } {
  const tx = dimsRAS[1]
  const ty = dimsRAS[2]
  const tz = dimsRAS[3]
  const n = tx * ty * tz
  const scaled = slope !== 1 || inter !== 0
  const { data, base, sx, sy, sz, isIdentity } = src
  let allN = 0
  let allSum = 0
  let allMin = Number.POSITIVE_INFINITY
  let allMax = Number.NEGATIVE_INFINITY
  let minI = -1
  let maxI = -1
  let not0N = 0
  let not0Sum = 0
  let not0Min = Number.POSITIVE_INFINITY
  let not0Max = Number.NEGATIVE_INFINITY

  const sample = (nativeIdx: number): number => {
    const r = Math.fround(Number(data[nativeIdx]))
    return scaled ? Math.fround(r * slope + inter) : r
  }

  if (mask === null && isIdentity) {
    for (let i = 0; i < n; i++) {
      const v = sample(i)
      if (!Number.isFinite(v)) continue
      allN++
      allSum += v
      if (v < allMin) {
        allMin = v
        minI = i
      }
      if (v > allMax) {
        allMax = v
        maxI = i
      }
      if (v !== 0) {
        not0N++
        not0Sum += v
        if (v < not0Min) not0Min = v
        if (v > not0Max) not0Max = v
      }
    }
  } else if (mask !== null && isIdentity) {
    const nWords = mask.length
    for (let w = 0; w < nWords; w++) {
      const word = mask[w]
      if (word === 0) continue
      const off = w * 32
      const end = Math.min(32, n - off)
      for (let b = 0; b < end; b++) {
        if ((word & (1 << b)) === 0) continue
        const v = sample(off + b)
        if (!Number.isFinite(v)) continue
        allN++
        allSum += v
        if (v < allMin) {
          allMin = v
          minI = off + b
        }
        if (v > allMax) {
          allMax = v
          maxI = off + b
        }
        if (v !== 0) {
          not0N++
          not0Sum += v
          if (v < not0Min) not0Min = v
          if (v > not0Max) not0Max = v
        }
      }
    }
  } else {
    let i = 0
    for (let z = 0; z < tz; z++) {
      const zi = base + z * sz
      for (let y = 0; y < ty; y++) {
        const yi = zi + y * sy
        for (let x = 0; x < tx; x++, i++) {
          if (
            mask !== null &&
            (mask[Math.floor(i / 32)] & (1 << (i & 31))) === 0
          )
            continue
          const v = sample(yi + x * sx)
          if (!Number.isFinite(v)) continue
          allN++
          allSum += v
          if (v < allMin) {
            allMin = v
            minI = i
          }
          if (v > allMax) {
            allMax = v
            maxI = i
          }
          if (v !== 0) {
            not0N++
            not0Sum += v
            if (v < not0Min) not0Min = v
            if (v > not0Max) not0Max = v
          }
        }
      }
    }
  }

  const mean = allN > 0 ? allSum / allN : 0
  const meanNot0 = not0N > 0 ? not0Sum / not0N : 0
  let ss = 0
  let ssNot0 = 0
  if (mask === null && isIdentity) {
    for (let i = 0; i < n; i++) {
      const v = sample(i)
      if (!Number.isFinite(v)) continue
      const d = v - mean
      ss += d * d
      if (v !== 0) {
        const d0 = v - meanNot0
        ssNot0 += d0 * d0
      }
    }
  } else if (mask !== null && isIdentity) {
    const nWords = mask.length
    for (let w = 0; w < nWords; w++) {
      const word = mask[w]
      if (word === 0) continue
      const off = w * 32
      const end = Math.min(32, n - off)
      for (let b = 0; b < end; b++) {
        if ((word & (1 << b)) === 0) continue
        const v = sample(off + b)
        if (!Number.isFinite(v)) continue
        const d = v - mean
        ss += d * d
        if (v !== 0) {
          const d0 = v - meanNot0
          ssNot0 += d0 * d0
        }
      }
    }
  } else {
    let i = 0
    for (let z = 0; z < tz; z++) {
      const zi = base + z * sz
      for (let y = 0; y < ty; y++) {
        const yi = zi + y * sy
        for (let x = 0; x < tx; x++, i++) {
          if (
            mask !== null &&
            (mask[Math.floor(i / 32)] & (1 << (i & 31))) === 0
          )
            continue
          const v = sample(yi + x * sx)
          if (!Number.isFinite(v)) continue
          const d = v - mean
          ss += d * d
          if (v !== 0) {
            const d0 = v - meanNot0
            ssNot0 += d0 * d0
          }
        }
      }
    }
  }

  const voxVol = Number.isFinite(voxelVolumeMM3) ? voxelVolumeMM3 : 0
  const volumeMM3 = allN * voxVol
  const stats = {
    nVox: allN,
    mean,
    stdev: allN > 1 ? Math.sqrt(ss / (allN - 1)) : 0,
    min: allN > 0 ? allMin : 0,
    max: allN > 0 ? allMax : 0,
    nVoxNot0: not0N,
    meanNot0,
    stdevNot0: not0N > 1 ? Math.sqrt(ssNot0 / (not0N - 1)) : 0,
    minNot0: not0N > 0 ? not0Min : 0,
    maxNot0: not0N > 0 ? not0Max : 0,
    volumeMM3,
    volumeML: volumeMM3 / 1000,
  }
  return { stats, minI, maxI }
}

/**
 * Region-of-interest statistics; see NiiVue.getDescriptives. The target's own
 * (un-resliced) samples are measured on its own grid; a mask or the drawing on
 * another grid is looked up at each target voxel centre (nearest neighbour),
 * and target voxels outside it are excluded. `drawing` reads the drawing
 * bitmap (RAS order) and the volume whose grid it is on (null when there is
 * none); it is called only for a drawing mask, after the volumes and masks
 * are checked.
 */
export function regionDescriptives(
  volumes: NVImage[],
  drawing: () => { bitmap: ArrayLike<number>; grid: NVImage } | null,
  options: DescriptivesOptions = {},
): DescriptiveStats | null {
  const volumeIndex = options.volumeIndex ?? 0
  if (!inBounds(volumes.length, volumeIndex, 'Volume')) return null
  const vol = volumes[volumeIndex]
  const volSrc = rasSourceOfVolume(vol)
  if (!volSrc || !vol.dimsRAS || !vol.pixDimsRAS) {
    log.warn('getDescriptives: volume has no resolvable RAS data')
    return null
  }
  const nVox = vol.dimsRAS[1] * vol.dimsRAS[2] * vol.dimsRAS[3]
  const slope = vol.hdr?.scl_slope || 1
  const inter = vol.hdr?.scl_inter || 0

  // Intersect every requested mask into one 1-bit inclusion bitset.
  let mask: Uint32Array | null = null
  const requireMask = (): Uint32Array => {
    if (!mask) mask = new Uint32Array(Math.ceil(nVox / 32)).fill(0xffffffff)
    return mask
  }
  for (const entry of options.masks ?? []) {
    const maskIndex = typeof entry === 'number' ? entry : entry.index
    const labels = typeof entry === 'number' ? null : entry.values
    if (!inBounds(volumes.length, maskIndex, 'Mask volume')) return null
    if (labels && labels.length === 0) {
      log.warn(
        `getDescriptives: mask volume ${maskIndex} has an empty label list`,
      )
      return null
    }
    const maskVol = volumes[maskIndex]
    const maskSrc = rasSourceOfVolume(maskVol)
    const mat = maskSrc
      ? targetToGridMatrix(maskSrc.data.length, maskVol, vol)
      : false
    if (!maskSrc || mat === false) {
      log.warn(
        `getDescriptives: mask volume ${maskIndex} cannot be mapped to the target grid (no affine, or data that does not fit its dims)`,
      )
      return null
    }
    const bits = requireMask()
    if (labels) {
      const maskSlope = maskVol.hdr?.scl_slope || 1
      const maskInter = maskVol.hdr?.scl_inter || 0
      const byteLut =
        maskSlope === 1 && maskInter === 0 ? buildByteLut(labels) : null
      if (byteLut) {
        applyMaskToBitset(
          bits,
          nVox,
          maskSrc,
          maskVol,
          vol,
          mat,
          (v) => v >= 0 && v <= 255 && (v | 0) === v && byteLut[v] === 1,
        )
      } else {
        const keep = new Set(labels)
        applyMaskToBitset(bits, nVox, maskSrc, maskVol, vol, mat, (v) =>
          keep.has(v * maskSlope + maskInter),
        )
      }
    } else {
      applyMaskToBitset(
        bits,
        nVox,
        maskSrc,
        maskVol,
        vol,
        mat,
        (v) => v !== 0 && !Number.isNaN(v),
      )
    }
  }
  if (options.isDrawingMask) {
    // The drawing keeps the grid it was created on, even after the volumes
    // are reordered, so it is mapped from its own grid, not volumes[0]'s.
    const d = drawing()
    const drawSrc = d ? rasSourceOfLinear(d.bitmap, d.grid) : null
    const mat =
      d && drawSrc ? targetToGridMatrix(d.bitmap.length, d.grid, vol) : false
    if (!d || !drawSrc || mat === false) {
      log.warn(
        'getDescriptives: no drawing, or the drawing cannot be mapped to the target grid',
      )
      return null
    }
    const pens = options.drawPenValues
    const bits = requireMask()
    if (pens) {
      const byteLut = buildByteLut(pens)
      if (byteLut) {
        applyMaskToBitset(
          bits,
          nVox,
          drawSrc,
          d.grid,
          vol,
          mat,
          (v) => v >= 0 && v <= 255 && (v | 0) === v && byteLut[v] === 1,
        )
      } else {
        const keep = new Set(pens)
        applyMaskToBitset(bits, nVox, drawSrc, d.grid, vol, mat, (v) =>
          keep.has(v),
        )
      }
    } else {
      applyMaskToBitset(
        bits,
        nVox,
        drawSrc,
        d.grid,
        vol,
        mat,
        (v) => v !== 0 && !Number.isNaN(v),
      )
    }
  }
  const [, nx, ny] = vol.dimsRAS
  const toMM = (i: number): [number, number, number] | null => {
    if (i < 0 || !vol.matRAS) return null
    const vox = [i % nx, Math.floor(i / nx) % ny, Math.floor(i / (nx * ny))]
    const [x, y, z] = vox2mm(null, vox, vol.matRAS)
    return [x, y, z]
  }
  const v = voxelSizeMM(vol) // non-null: pixDimsRAS checked above
  const voxelVolumeMM3 = v ? v[0] * v[1] * v[2] : 0
  // Unmasked unscaled Float32: reuse contiguous computeDescriptiveStats (avoids
  // two strided passes on transposed Float32 volumes and warmup overhead).
  if (
    mask === null &&
    slope === 1 &&
    inter === 0 &&
    vol.img instanceof Float32Array
  ) {
    const ras = volSrc.isIdentity
      ? vol.img.length === nVox
        ? vol.img
        : vol.img.subarray(0, nVox)
      : getImageDataRAS(vol)
    if (ras) {
      const stats = computeDescriptiveStats(ras, voxelVolumeMM3)
      const find = (v: number) => toMM(stats.nVox ? ras.indexOf(v) : -1)
      return { ...stats, minMM: find(stats.min), maxMM: find(stats.max) }
    }
  }
  const { stats, minI, maxI } = computeStatsFromSource(
    volSrc,
    vol.dimsRAS,
    slope,
    inter,
    voxelVolumeMM3,
    mask,
  )
  return { ...stats, minMM: toMM(minI), maxMM: toMM(maxI) }
}
