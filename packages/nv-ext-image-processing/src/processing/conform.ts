/**
 * FreeSurfer-style conform transform — pure computation.
 *
 * Reslices any image to a 256×256×256 isotropic volume with 1 mm voxels,
 * centered on the original volume. Optionally rescales intensities.
 *
 * Based on FastSurfer conform.py (Apache License) and nibabel mghformat.py (MIT License).
 */

import { mat4, vec3, vec4 } from 'gl-matrix'

import { toTypedView } from './typedView'

// ============================================================================
// Types (self-contained to avoid niivue imports in worker context)
// ============================================================================

export interface ConformInput {
  /** Flat voxel data */
  img: ArrayLike<number>
  /** NIfTI datatype code */
  datatypeCode: number
  /** Volume dimensions [ndim, x, y, z, ...] */
  dims: number[]
  /** Pixel dimensions [qfac, dx, dy, dz, ...] */
  pixDims: number[]
  /** 4×4 affine as flat 16-element array (row-major) */
  affine: number[]
  /** Millimeters per unit of the affine, e.g. 1e-3 for µm */
  mmPerUnit: number
  sclSlope: number
  sclInter: number
  /** Options */
  toRAS?: boolean
  isLinear?: boolean
  asFloat32?: boolean
  isRobustMinMax?: boolean
}

export interface ConformOutput {
  img: ArrayBufferView
  dims: number[]
  pixDims: number[]
  affine: number[]
  datatypeCode: number
  bitsPerVoxel: number
  sclSlope: number
  sclInter: number
  calMin: number
  calMax: number
}

// ============================================================================
// gl-matrix helpers (formerly in volume/utils.ts)
// ============================================================================

function conformVox2Vox(
  inDims: number[],
  inAffine: number[],
  outDim = 256,
  outMM = 1,
  toRAS = false,
): [mat4, mat4, mat4] {
  const a = inAffine
  const affine = mat4.fromValues(
    a[0],
    a[1],
    a[2],
    a[3],
    a[4],
    a[5],
    a[6],
    a[7],
    a[8],
    a[9],
    a[10],
    a[11],
    a[12],
    a[13],
    a[14],
    a[15],
  )
  const half = vec4.fromValues(inDims[1] / 2, inDims[2] / 2, inDims[3] / 2, 1)
  const Pxyz_c4 = vec4.create()
  const affineT = mat4.create()
  mat4.transpose(affineT, affine)
  vec4.transformMat4(Pxyz_c4, half, affineT)
  const Pxyz_c = vec3.fromValues(Pxyz_c4[0], Pxyz_c4[1], Pxyz_c4[2])
  const delta = vec3.fromValues(outMM, outMM, outMM)
  let Mdc = mat4.fromValues(-1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1)
  if (toRAS) {
    Mdc = mat4.fromValues(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
  }
  mat4.transpose(Mdc, Mdc)
  const dims = vec4.fromValues(outDim, outDim, outDim, 1)
  const MdcD = mat4.create()
  mat4.scale(MdcD, Mdc, delta)
  const vol_center = vec4.fromValues(dims[0], dims[1], dims[2], 1)
  vec4.transformMat4(vol_center, vol_center, MdcD)
  vec4.scale(vol_center, vol_center, 0.5)
  const translate = vec3.create()
  vec3.subtract(
    translate,
    Pxyz_c,
    vec3.fromValues(vol_center[0], vol_center[1], vol_center[2]),
  )
  const out_affine = mat4.create()
  mat4.transpose(out_affine, MdcD)
  out_affine[3] = translate[0]
  out_affine[7] = translate[1]
  out_affine[11] = translate[2]
  const inv_out_affine = mat4.create()
  mat4.invert(inv_out_affine, out_affine)
  const vox2vox = mat4.create()
  mat4.mul(vox2vox, affine, inv_out_affine)
  const inv_vox2vox = mat4.create()
  mat4.invert(inv_vox2vox, vox2vox)
  return [out_affine, vox2vox, inv_vox2vox]
}

// ============================================================================
// Intensity scaling helpers
// ============================================================================

function getScale(
  datatypeCode: number,
  img: ArrayLike<number>,
  sclSlope: number,
  sclInter: number,
  calMin: number,
  calMax: number,
  globalMin: number,
  globalMax: number,
  dstMin: number,
  dstMax: number,
  fLow: number,
  fHigh = 0.999,
): [number, number] {
  let srcMin = globalMin
  let srcMax = globalMax

  // DT_UINT8
  if (datatypeCode === 2) return [srcMin, 1.0]

  if (!Number.isFinite(fLow) || !Number.isFinite(fHigh)) {
    if (Number.isFinite(calMin) && Number.isFinite(calMax) && calMax > calMin) {
      srcMin = calMin
      srcMax = calMax
      return [srcMin, (dstMax - dstMin) / (srcMax - srcMin)]
    }
  }

  if (fLow === 0.0 && fHigh === 1.0) return [srcMin, 1.0]

  const voxnum = img.length
  const histosize = 1000
  const binSize = (srcMax - srcMin) / histosize
  const hist = new Uint32Array(histosize)
  let nz = 0
  for (let i = 0; i < voxnum; i++) {
    const v = Math.fround(img[i] * sclSlope + sclInter)
    if (Math.abs(v) >= 1e-15) nz++
    let bin = Math.floor((v - srcMin) / binSize)
    bin = Math.min(bin, histosize - 1)
    // Below-range bins (later frames) were ignored by the original Array histogram.
    if (bin >= 0) hist[bin]++
  }

  const cs = new Array(histosize).fill(0)
  cs[0] = hist[0]
  for (let i = 1; i < histosize; i++) cs[i] = cs[i - 1] + hist[i]

  let nth = Math.floor(fLow * voxnum)
  let idx = 0
  while (idx < histosize) {
    if (cs[idx] >= nth) break
    idx++
  }
  const globalMinOrig = srcMin
  srcMin = idx * binSize + globalMinOrig

  nth = voxnum - Math.floor((1.0 - fHigh) * nz)
  idx = 0
  while (idx < histosize - 1) {
    if (cs[idx + 1] >= nth) break
    idx++
  }
  srcMax = idx * binSize + globalMinOrig

  let scale = 1
  if (srcMin !== srcMax) scale = (dstMax - dstMin) / (srcMax - srcMin)
  return [srcMin, scale]
}

// ============================================================================
// Resampling loops (standalone so the JIT compiles each tight loop on its own)
// ============================================================================

/** Trilinear sample of the first frame, scaled and clamped to [0, dstMax]. */
function resampleLinear(
  src: ArrayLike<number>,
  out: Float32Array | Uint8Array,
  outDim: number,
  m: mat4,
  dimX: number,
  dimY: number,
  dimZ: number,
  srcMin: number,
  scale: number,
  dstMax: number,
): void {
  const dimXY = dimX * dimY
  // Integer coordinates on the upper face put the last corner past the first
  // frame. The original read undefined there (NaN output); keep that result
  // without the out-of-range read, which deoptimizes the loop.
  const lastFff = dimXY * dimZ - 2 - dimX - dimXY
  const m0 = m[0]
  const m1 = m[1]
  const m2 = m[2]
  const m3 = m[3]
  const m4 = m[4]
  const m5 = m[5]
  const m6 = m[6]
  const m7 = m[7]
  const m8 = m[8]
  const m9 = m[9]
  const m10 = m[10]
  const m11 = m[11]
  let i = -1
  for (let z = 0; z < outDim; z++) {
    for (let y = 0; y < outDim; y++) {
      const ixYZ = y * m1 + z * m2 + m3
      const iyYZ = y * m5 + z * m6 + m7
      const izYZ = y * m9 + z * m10 + m11
      for (let x = 0; x < outDim; x++) {
        const ix = x * m0 + ixYZ
        const iy = x * m4 + iyYZ
        const iz = x * m8 + izYZ
        const fx = Math.floor(ix)
        const fy = Math.floor(iy)
        const fz = Math.floor(iz)
        i++
        if (fx < 0 || fy < 0 || fz < 0) continue
        const cx = Math.ceil(ix)
        const cy = Math.ceil(iy)
        const cz = Math.ceil(iz)
        if (cx >= dimX || cy >= dimY || cz >= dimZ) continue
        const fff = fx + fy * dimX + fz * dimXY
        if (fff > lastFff) {
          out[i] = NaN
          continue
        }
        const rcx = ix - fx
        const rcy = iy - fy
        const rcz = iz - fz
        const rfx = 1 - rcx
        const rfy = 1 - rcy
        const rfz = 1 - rcz
        let vx = 0
        vx += (src[fff] as number) * rfx * rfy * rfz
        vx += (src[fff + dimXY] as number) * rfx * rfy * rcz
        vx += (src[fff + dimX] as number) * rfx * rcy * rfz
        vx += (src[fff + dimX + dimXY] as number) * rfx * rcy * rcz
        vx += (src[fff + 1] as number) * rcx * rfy * rfz
        vx += (src[fff + 1 + dimXY] as number) * rcx * rfy * rcz
        vx += (src[fff + 1 + dimX] as number) * rcx * rcy * rfz
        vx += (src[fff + 1 + dimX + dimXY] as number) * rcx * rcy * rcz
        out[i] = Math.min(
          Math.max(scale * (Math.fround(vx) - srcMin), 0),
          dstMax,
        )
      }
    }
  }
}

/** Nearest-neighbour sample, calibrated, scaled and clamped to [0, dstMax]. */
function resampleNearest(
  src: ArrayLike<number>,
  slope: number,
  inter: number,
  out: Float32Array | Uint8Array,
  outDim: number,
  m: mat4,
  dimX: number,
  dimY: number,
  dimZ: number,
  srcMin: number,
  scale: number,
  dstMax: number,
): void {
  const dimXY = dimX * dimY
  const m0 = m[0]
  const m1 = m[1]
  const m2 = m[2]
  const m3 = m[3]
  const m4 = m[4]
  const m5 = m[5]
  const m6 = m[6]
  const m7 = m[7]
  const m8 = m[8]
  const m9 = m[9]
  const m10 = m[10]
  const m11 = m[11]
  let i = -1
  for (let z = 0; z < outDim; z++) {
    for (let y = 0; y < outDim; y++) {
      const ixYZ = y * m1 + z * m2 + m3
      const iyYZ = y * m5 + z * m6 + m7
      const izYZ = y * m9 + z * m10 + m11
      for (let x = 0; x < outDim; x++) {
        const ix = Math.round(x * m0 + ixYZ)
        const iy = Math.round(x * m4 + iyYZ)
        const iz = Math.round(x * m8 + izYZ)
        i++
        if (ix < 0 || iy < 0 || iz < 0) continue
        if (ix >= dimX || iy >= dimY || iz >= dimZ) continue
        const v = Math.fround(
          (src[ix + iy * dimX + iz * dimXY] as number) * slope + inter,
        )
        out[i] = Math.min(Math.max(scale * (v - srcMin), 0), dstMax)
      }
    }
  }
}

// ============================================================================
// Main conform computation
// ============================================================================

export function computeConform(input: ConformInput): ConformOutput {
  const {
    datatypeCode,
    dims,
    pixDims: _pixDims,
    affine,
    mmPerUnit,
    sclSlope,
    sclInter,
    toRAS = false,
    isLinear = true,
    asFloat32 = false,
    isRobustMinMax = false,
  } = input

  const inImg = toTypedView(input.img, datatypeCode)
  const outDim = 256
  const outMM = 1

  // In mm whatever the unit: Float32 rounding decides which edge voxels count.
  const [outAffine, , invVox2Vox] = conformVox2Vox(
    dims,
    affine.map((v, i) => (i < 12 ? v * mmPerUnit : v)),
    outDim,
    outMM,
    toRAS,
  )

  const inNvox = dims[1] * dims[2] * dims[3]
  // Linear sampling reads each source voxel up to 8 times, so calibrate the
  // first frame into Float32 once (as before) unless the input is unscaled and
  // exact in Float32. Nearest calibrates each sample instead.
  const exactF32 =
    inImg instanceof Uint8Array ||
    inImg instanceof Int8Array ||
    inImg instanceof Int16Array ||
    inImg instanceof Uint16Array ||
    inImg instanceof Float32Array
  let src = inImg
  let globalMin = Infinity
  let globalMax = -Infinity
  if (isLinear && !(exactF32 && sclSlope === 1 && sclInter === 0)) {
    const cal = new Float32Array(inNvox)
    for (let i = 0; i < inNvox; i++) {
      cal[i] = (inImg[i] as number) * sclSlope + sclInter
      const v = cal[i]
      if (v < globalMin) globalMin = v
      if (v > globalMax) globalMax = v
    }
    src = cal
  } else {
    for (let i = 0; i < inNvox; i++) {
      const v = Math.fround((inImg[i] as number) * sclSlope + sclInter)
      if (v < globalMin) globalMin = v
      if (v > globalMax) globalMax = v
    }
  }

  const dstMax = asFloat32 ? 1 : 255
  const fLow = isRobustMinMax ? NaN : 0
  const [srcMin, scale] = getScale(
    datatypeCode,
    inImg,
    sclSlope,
    sclInter,
    0,
    0,
    globalMin,
    globalMax,
    0,
    dstMax,
    fLow,
  )

  const outNvox = outDim * outDim * outDim
  const finalImg = asFloat32
    ? new Float32Array(outNvox)
    : new Uint8Array(outNvox)
  // Voxels outside the input keep the scaled value of 0.
  const oobVal = Math.min(Math.max(scale * (0 - srcMin), 0), dstMax)
  if (oobVal !== 0) finalImg.fill(oobVal)

  if (isLinear) {
    resampleLinear(
      src,
      finalImg,
      outDim,
      invVox2Vox,
      dims[1],
      dims[2],
      dims[3],
      srcMin,
      scale,
      dstMax,
    )
  } else {
    resampleNearest(
      inImg,
      sclSlope,
      sclInter,
      finalImg,
      outDim,
      invVox2Vox,
      dims[1],
      dims[2],
      dims[3],
      srcMin,
      scale,
      dstMax,
    )
  }

  const outDatatypeCode = asFloat32 ? 16 : 2
  const bitsPerVoxel = asFloat32 ? 32 : 8

  // Flatten output affine to array, in the input's unit
  const outAffineFlat = Array.from(outAffine as Float32Array, (v, i) =>
    i < 12 ? v / mmPerUnit : v,
  )
  const outVoxel = outMM / mmPerUnit

  return {
    img: finalImg,
    dims: [3, outDim, outDim, outDim, 1, 1, 1, 1],
    pixDims: [1, outVoxel, outVoxel, outVoxel, 1, 0, 0, 0],
    affine: outAffineFlat,
    datatypeCode: outDatatypeCode,
    bitsPerVoxel,
    sclSlope: 1,
    sclInter: 0,
    calMin: 0,
    calMax: 0,
  }
}
