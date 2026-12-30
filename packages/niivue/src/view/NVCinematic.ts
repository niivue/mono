/**
 * CPU side of VOLUME_RENDER_MODE.CINEMATIC, shared by both backends: transfer
 * function bake, label materials, label dilation, intensity calibration, clip
 * planes, light and uniform packing. No GPU calls, so it is unit-tested.
 */
import { mat4 } from 'gl-matrix'
import { colormapKey, drawingColorMap, lookupColorMap } from '@/cmap/NVCmaps'
import { getDrawingBitmap } from '@/drawing/drawingManager'
import { invGamma, isPaqd, NiiDataType } from '@/NVConstants'
import type NVModel from '@/NVModel'
import type { CinematicOptions, ColorMap, NVImage } from '@/NVTypes'
import { displayedFrame, getImageDataRAS, voxelSizeMM } from '@/volume/utils'
import { drawnOpacity, isVolumeDrawn } from './NVVolumeVisibility'

/** Transfer function table: intensity (x) by sqrt-spaced gradient magnitude (y). */
export const TF_W = 256
export const TF_H = 64
/** Material id of a hidden label; so at most 254 labels. */
export const HIDDEN_LABEL = 255
/** Material table width in RGBA32F texels: two per label id. */
export const MATERIAL_TEXELS = 512
/** March uniform size in floats (see packMarchParams and cinematic.wgsl Params). */
export const MARCH_PARAM_FLOATS = 144
/** Display uniform size in floats (see packDisplayParams). */
export const DISPLAY_PARAM_FLOATS = 16
export const EXT_PARAM_FLOATS = 24
/** Empty-space skip reads this extinction mip (4 extinction voxels per texel). */
const SKIP_LOD = 2
// A plain label table has no surface ramp: always on, i.e. label-shaped.
// f32-exact so lo < hi survives upload.
const ALWAYS_ON_RAMP = [-1e6, -1e6 + 1]
/** Largest finite half float exactly stored; from 65520 up rounds to Inf. */
const HALF_FLOAT_MAX = 65504

export type BakedTransferFunction = {
  /** RGBA8, TF_W x TF_H. */
  color: Uint8Array
  /** RG8 (specular, surfaceness), TF_W x TF_H. */
  material: Uint8Array
  /** R8, TF_W: the most opaque an intensity gets at any gradient. */
  maxAlpha: Uint8Array
  /** R16UI, TF_W: inclusive count of bins <= x with maxAlpha > 0 (for O(1) block occupancy). */
  maxAlphaPrefix: Uint16Array
  huMin: number
  huMax: number
  gMax: number
  shininess: number
  labelBlend: number
  /** 1 / peak alpha of a map without `E`, whose cut faces need solidifying; else 0. */
  cutSolid: number
}

function interpNodes(
  I: number[],
  V: number[] | undefined,
  fallback: number,
): Float32Array {
  const out = new Float32Array(TF_W)
  if (!V) return out.fill(fallback)
  for (let x = 0; x < TF_W; x++) {
    let k = 0
    while (k < I.length - 2 && x > I[k + 1]) k++
    const span = I[k + 1] - I[k]
    const f = span > 0 ? Math.min(Math.max((x - I[k]) / span, 0), 1) : 0
    out[x] = V[k] + f * (V[k + 1] - V[k])
  }
  return out
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1)
  return t * t * (3 - 2 * t)
}

/**
 * Bake a colormap, with its optional cinematic keys (`E`, `S`, `gradient`,
 * `gMax`, `shininess`, `labelBlend`; see ColorMap), into 2D tables mapped
 * across [huMin, huMax]. A plain colormap works unchanged: `A` is the alpha.
 * Row y holds gradient magnitude (y / (TF_H - 1))^2 * gMax, matching tfUV().
 * `scale` is the factor the uploaded intensities were multiplied by (see
 * halfFloatScale): the table stays in data units and the uniforms follow it.
 */
export function bakeTransferFunction(
  cmap: ColorMap,
  huMin: number,
  huMax: number,
  scale = 1,
): BakedTransferFunction {
  const I =
    cmap.I ?? cmap.R.map((_, i) => Math.round((i * 255) / (cmap.R.length - 1)))
  const [R, G, B, A] = [cmap.R, cmap.G, cmap.B, cmap.A].map((v) =>
    interpNodes(I, v, 255),
  )
  const E = cmap.E ? interpNodes(I, cmap.E, 0) : A
  const S = interpNodes(I, cmap.S, 0)
  const gLo = cmap.gradient?.lo ?? 20
  const gHi = cmap.gradient?.hi ?? 200
  const gMax = cmap.gMax ?? 1000
  const color = new Uint8Array(TF_W * TF_H * 4)
  const material = new Uint8Array(TF_W * TF_H * 2)
  const maxAlpha = new Uint8Array(TF_W)
  for (let y = 0; y < TF_H; y++) {
    const g = (y / (TF_H - 1)) ** 2 * gMax
    const surf = smoothstep(gLo, gHi, g)
    for (let x = 0; x < TF_W; x++) {
      const a = A[x] + surf * (E[x] - A[x])
      color.set([R[x], G[x], B[x], a], (y * TF_W + x) * 4)
      material.set([S[x] * surf, surf * 255], (y * TF_W + x) * 2)
      maxAlpha[x] = Math.max(maxAlpha[x], Math.ceil(a))
    }
  }
  const maxAlphaPrefix = new Uint16Array(TF_W)
  for (let x = 0, sum = 0; x < TF_W; x++) {
    if (maxAlpha[x] > 0) sum++
    maxAlphaPrefix[x] = sum
  }
  return {
    color,
    material,
    maxAlpha,
    maxAlphaPrefix,
    huMin: huMin * scale,
    huMax: huMax * scale,
    gMax: gMax * scale,
    shininess: cmap.shininess ?? 40,
    labelBlend: cmap.labelBlend ?? 0,
    cutSolid: cmap.E ? 0 : 255 / Math.max(...A, 1),
  }
}

/**
 * Material table from a label colormap: per label id, two RGBA texels (rgb +
 * opacity; surface ramp lo/hi, specular, surfaceness floor). Hidden labels get
 * opacity 0. `isVisible[id]` is 1 for labels drawn at all. `scale` as in
 * bakeTransferFunction; the always-on ramp is not in data units, so it stays.
 */
export function labelMaterials(
  table: ColorMap,
  hidden: readonly number[] = [],
  scale = 1,
  selected: readonly number[] = [],
): { materials: Float32Array; isVisible: Uint8Array } {
  const materials = new Float32Array(MATERIAL_TEXELS * 4)
  const isVisible = new Uint8Array(256)
  const hiddenSet = new Set(hidden)
  const selectedSet = new Set(selected)
  for (let i = 0; i < table.R.length; i++) {
    const k = table.I?.[i] ?? i
    if (k < 1 || k >= HIDDEN_LABEL) continue
    // A selection dims the other labels, as shownLabelLut does in 2D.
    const dim = selectedSet.size && !selectedSet.has(k) ? 0.25 : 1
    const opacity = hiddenSet.has(k) ? 0 : (dim * (table.A?.[i] ?? 255)) / 255
    materials.set(
      [table.R[i] / 255, table.G[i] / 255, table.B[i] / 255, opacity],
      k * 8,
    )
    const rampLo = table.lo?.[i]
    const rampHi = table.hi?.[i]
    const lo = rampLo === undefined ? ALWAYS_ON_RAMP[0] : rampLo * scale
    const hi = rampHi === undefined ? ALWAYS_ON_RAMP[1] : rampHi * scale
    const specular = (table.S?.[i] ?? 0) / 255
    const surface = (table.surface?.[i] ?? 0) / 255
    materials.set([lo, hi, specular, surface], k * 8 + 4)
    isVisible[k] = opacity > 0 ? 1 : 0
  }
  return { materials, isVisible }
}

/** The rows (x runs) of `src` that hold a label. */
function labelRows(src: Uint8Array, nx: number): Uint8Array {
  const rowHasData = new Uint8Array(src.length / nx)
  const isAligned = ((src.byteOffset | nx) & 3) === 0
  const words = isAligned
    ? new Uint32Array(src.buffer, src.byteOffset, src.length >>> 2)
    : src
  const n = isAligned ? nx >>> 2 : nx
  for (let r = 0; r < rowHasData.length; r++) {
    const end = (r + 1) * n
    let i = r * n
    // Skip 8 empty words per branch in sparse drawings.
    for (; i + 8 <= end; i += 8) {
      const a = words[i] | words[i + 1] | words[i + 2] | words[i + 3]
      const b = words[i + 4] | words[i + 5] | words[i + 6] | words[i + 7]
      if (a | b) break
    }
    while (i < end && !words[i]) i++
    if (i < end) rowHasData[r] = 1
  }
  return rowHasData
}

/**
 * Material id per voxel: a visible label spreads one voxel (6-neighbours)
 * into unlabeled or hidden neighbours, so a structure's surface comes from
 * the intensity ramp across its partial-volume voxels rather than stopping at
 * the categorical label boundary. Hidden labels left over become HIDDEN_LABEL;
 * labels missing from `isKnown` count as unlabeled. `zRange` (inclusive) spans
 * every slice with a non-zero id.
 */
export function dilateLabels(
  src: Uint8Array,
  dims: readonly [number, number, number],
  isVisible: Uint8Array,
  isKnown?: Uint8Array,
  rows = labelRows(src, dims[0]),
): { ids: Uint8Array; zRange: [number, number] } {
  const [nx, ny, nz] = dims
  const ids = new Uint8Array(src.length)
  // What a label writes to its neighbours, and to its own voxel if not visible.
  const vis = isVisible.map((v, k) => (v ? k : 0))
  const cut = isVisible.map((_, k) =>
    k && (!isKnown || isKnown[k]) ? HIDDEN_LABEL : 0,
  )
  for (let z = 0, r = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++, r++) {
      // At a volume face the offset is 0: the voxel itself, known not visible.
      const nextRow = y < ny - 1 ? 1 : 0
      const prevRow = y > 0 ? 1 : 0
      const upRow = z < nz - 1 ? ny : 0
      const downRow = z > 0 ? ny : 0
      if (
        !(
          rows[r] |
          rows[r + nextRow] |
          rows[r - prevRow] |
          rows[r + upRow] |
          rows[r - downRow]
        )
      )
        continue
      const next = nextRow * nx
      const prev = prevRow * nx
      const up = upRow * nx
      const down = downRow * nx
      const end = (r + 1) * nx
      let left = 0
      let l = src[r * nx]
      for (let i = r * nx; i < end; i++) {
        const right = i + 1 < end ? src[i + 1] : 0
        if (vis[l]) ids[i] = l
        else {
          const n = src[i + next]
          const p = src[i - prev]
          const u = src[i + up]
          const d = src[i - down]
          // First visible neighbour wins.
          if (l | right | left | n | p | u | d)
            ids[i] =
              vis[right] ||
              vis[left] ||
              vis[n] ||
              vis[p] ||
              vis[u] ||
              vis[d] ||
              cut[l]
        }
        left = l
        l = right
      }
    }
  }
  const zMin = Math.floor(rows.indexOf(1) / ny) - 1
  const zMax = Math.floor(rows.lastIndexOf(1) / ny) + 1
  return { ids, zRange: [Math.max(0, zMin), Math.min(nz - 1, zMax)] }
}

/**
 * What a drawing holds. Its bitmap is already in RAS order, whatever its
 * header says. Ids `table` lacks, and 255 (HIDDEN_LABEL), are not `isKnown`:
 * as hidden labels they would cut holes in the anatomy.
 */
function scanDrawing(
  bitmap: Uint8Array,
  nx: number,
  table: ColorMap,
  isVisible: Uint8Array,
) {
  const rows = labelRows(bitmap, nx)
  const seen = new Uint8Array(256)
  for (let r = 0; r < rows.length; r++) {
    if (!rows[r]) continue
    const end = (r + 1) * nx
    for (let i = r * nx; i < end; i++) seen[bitmap[i]] = 1
  }
  const isKnown = new Uint8Array(256)
  for (let i = 0; i < table.R.length; i++) {
    const k = table.I?.[i] ?? i
    if (k > 0 && k < HIDDEN_LABEL) isKnown[k] = 1
  }
  return {
    rows,
    isKnown,
    anyLabel: seen.some((s, k) => s && isKnown[k]),
    anyVisible: seen.some((s, k) => s && isVisible[k]),
    has255: seen[HIDDEN_LABEL] === 1,
  }
}

/**
 * Intensity calibration for uncalibrated images (MRI): maps the median inside
 * each listed label set to its target, piecewise linearly, extrapolating the
 * end segments. e.g. [[[CSF], 0], [[GM], 100], [[WM], 200]]. Null when fewer
 * than two label sets have voxels.
 */
export function calibrationMap(
  img: ArrayLike<number>,
  labelIds: Uint8Array,
  pairs: readonly (readonly [readonly number[], number])[],
): ((v: number) => number) | null {
  const points = pairs
    .map(([ids, target]) => {
      const values: number[] = []
      // Every 7th voxel is plenty for a median.
      for (let i = 0; i < img.length; i += 7) {
        if (ids.includes(labelIds[i])) values.push(img[i])
      }
      values.sort((a, b) => a - b)
      return [values[values.length >> 1], target]
    })
    .filter(([median]) => Number.isFinite(median))
    .sort((a, b) => a[0] - b[0])
  if (points.length < 2) return null
  return (v: number) => {
    let k = 0
    while (k < points.length - 2 && v > points[k + 1][0]) k++
    const [[x0, y0], [x1, y1]] = [points[k], points[k + 1]]
    // Equal medians give no slope: hold the lower target.
    return x1 === x0 ? y0 : y0 + ((v - x0) * (y1 - y0)) / (x1 - x0)
  }
}

/** Scaled intensities (scl_slope/scl_inter applied); NIfTI slope 0 means 1. */
function scaledIntensities(
  raw: ArrayLike<number>,
  slope: number,
  inter: number,
): Float32Array {
  const s = Number.isFinite(slope) && slope !== 0 ? slope : 1
  const b = Number.isFinite(inter) ? inter : 0
  const out = new Float32Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] * s + b
  return out
}

/**
 * Replace non-finite voxels in place: a NaN or Inf in the half-float texture
 * makes the Sobel gradient of every neighbour non-finite. NaN (no data) becomes
 * the lower of 0 and the finite minimum, so it reads as background; +/-Inf
 * clamp to the finite extremes.
 */
export function sanitizeIntensities(img: Float32Array): void {
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  let isClean = true
  for (let i = 0; i < img.length; i++) {
    const v = img[i]
    if (!Number.isFinite(v)) isClean = false
    else {
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }
  if (isClean) return
  const hasFinite = lo <= hi
  const nanValue = hasFinite ? Math.min(0, lo) : 0
  for (let i = 0; i < img.length; i++) {
    const v = img[i]
    if (Number.isFinite(v)) continue
    if (Number.isNaN(v) || !hasFinite) img[i] = nanValue
    else img[i] = v > 0 ? hi : lo
  }
}

/**
 * Power of two that brings finite `img` into half-float range, 1 when it fits.
 * Half floats keep the same relative precision at any exponent, so the image
 * matches a float pipeline as long as every intensity-unit input (window,
 * gradient thresholds, label ramps) is multiplied by it too. The largest
 * |gradient| the Sobel can store is the largest |value|, so it fits as well.
 */
export function halfFloatScale(img: Float32Array): number {
  let max = 0
  for (let i = 0; i < img.length; i++) {
    const v = Math.abs(img[i])
    if (v > max) max = v
  }
  return max > HALF_FLOAT_MAX
    ? 2 ** -Math.ceil(Math.log2(max / HALF_FLOAT_MAX))
    : 1
}

export type CinematicGeometry = {
  dims: [number, number, number]
  mm2frac: mat4
  /** Upper 3x3: d(intensity)/d(voxel) in RAS texture axes -> per mm. */
  gradToMM: mat4
  /** Smallest voxel edge, mm. */
  voxelMM: number
}

export function cinematicGeometry(
  frac2mm: mat4,
  dims: [number, number, number],
): CinematicGeometry {
  const mm2frac = mat4.invert(mat4.create(), frac2mm) ?? mat4.create()
  // grad_mm = L^T * diag(dims) * grad_vox, L = linear part of mm2frac.
  const gradToMM = mat4.create()
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      gradToMM[c * 4 + r] = mm2frac[r * 4 + c] * dims[c]
    }
  }
  const voxelMM = Math.min(
    ...[0, 1, 2].map(
      (a) =>
        Math.hypot(frac2mm[a * 4], frac2mm[a * 4 + 1], frac2mm[a * 4 + 2]) /
        dims[a],
    ),
  )
  return { dims, mm2frac, gradToMM, voxelMM }
}

/**
 * NiiVue clip planes (flat [nx, ny, nz, depth] x 6, |depth| > 1 = off) keep
 * dot(n, p - 0.5) - depth >= 0 with p in texture space. Rescale each active
 * plane so dot(n', p) - d' is the distance in mm. Layout: 6 planes, 6 unit
 * mm-space normals, then (count, cutaway, 0, 0).
 */
export function clipParams(
  planes: ArrayLike<number>,
  isCutaway: boolean,
  mm2frac: mat4,
): Float32Array {
  const L = mm2frac
  const out = new Float32Array(52)
  let count = 0
  for (let i = 0; i + 3 < planes.length && count < 6; i += 4) {
    const nx = planes[i]
    const ny = planes[i + 1]
    const nz = planes[i + 2]
    const depth = planes[i + 3]
    if (!(Math.abs(depth) <= 1) || nx * nx + ny * ny + nz * nz < 1e-12) continue
    // L^T n: the plane's gradient in mm, so its length converts frac to mm.
    const g = [0, 1, 2].map(
      (c) => L[c * 4] * nx + L[c * 4 + 1] * ny + L[c * 4 + 2] * nz,
    )
    const len = Math.hypot(g[0], g[1], g[2])
    const d = (depth + 0.5 * (nx + ny + nz)) / len
    out.set([nx / len, ny / len, nz / len, d], count * 4)
    out.set([g[0] / len, g[1] / len, g[2] / len, 0], 24 + count * 4)
    count++
  }
  out.set([count, isCutaway ? 1 : 0, 0, 0], 48)
  return out
}

/**
 * Direction toward the light in world (mm) space. The light is fixed to the
 * camera: its view-space direction is rotated by the transpose of the model
 * rotation.
 */
export function lightVector(
  model: ArrayLike<number>,
  elevationDeg: number,
  azimuthDeg: number,
): [number, number, number] {
  const le = (elevationDeg * Math.PI) / 180
  const la = (azimuthDeg * Math.PI) / 180
  const v = [
    Math.sin(la) * Math.cos(le),
    Math.sin(le),
    Math.cos(la) * Math.cos(le),
  ]
  const m = model
  const w = [0, 1, 2].map(
    (i) => m[i * 4] * v[0] + m[i * 4 + 1] * v[1] + m[i * 4 + 2] * v[2],
  )
  const len = Math.hypot(w[0], w[1], w[2]) || 1
  return [w[0] / len, w[1] / len, w[2] / len]
}

const tanDeg = (deg: number): number => Math.tan((deg * Math.PI) / 180)

/** Uniforms of one march dispatch; the layout of cinematic.wgsl `Params`. */
export function packMarchParams(p: {
  geometry: CinematicGeometry
  invMVP: ArrayLike<number>
  model: ArrayLike<number>
  width: number
  height: number
  frame: number
  options: CinematicFrameOptions
  tf: BakedTransferFunction
  clip: Float32Array
  labelInfo: readonly number[]
  overlayInfo: readonly number[]
  clipColor?: readonly number[]
  paqd?: ArrayLike<number>
}): Float32Array {
  const s = p.options
  const { geometry: geo, tf } = p
  const extVoxelMM = 2 * geo.voxelMM
  const out = new Float32Array(MARCH_PARAM_FLOATS)
  out.set(geo.mm2frac, 0)
  out.set(geo.gradToMM, 16)
  out.set(p.invMVP, 32)
  out.set([p.width, p.height, s.volumetricDiffuse, s.specular], 48)
  out.set(
    [
      ...lightVector(p.model, s.lightElevation, s.lightAzimuth),
      tanDeg(s.lightConeDeg),
    ],
    52,
  )
  out.set([tf.huMin, tf.huMax, tf.gMax, geo.voxelMM], 56)
  out.set([s.stepVoxels * geo.voxelMM, p.frame, s.shadow, s.ambient], 60)
  out.set([s.ao, s.aoRadiusMM, s.lightIntensity, tf.shininess], 64)
  // A trilinear zero at SKIP_LOD guarantees half a texel of empty space ahead.
  out.set(
    [
      extVoxelMM,
      SKIP_LOD,
      0.5 * extVoxelMM * 2 ** SKIP_LOD,
      tanDeg(s.aoConeDeg),
    ],
    68,
  )
  out.set(p.clip, 72)
  out.set(p.labelInfo, 124)
  out.set(p.overlayInfo, 128)
  const opacity = s.opacityCorrection ?? 1
  // A cut face stays solid while the volume thins (scaled with it, the noise
  // behind would show again), then fades below 0.05 so that 0 is transparent.
  const cutExtinction = 4 * Math.min(1, 20 * opacity)
  // lighting.x: 0 = exact per-step, 1 = unbiased stochastic, 2 = 2-layer deferred.
  const lightingMode = s.isDeferredLighting ? 2 : s.isStochasticLighting ? 1 : 0
  out.set([lightingMode, opacity, tf.cutSolid, cutExtinction], 132)
  out.set(p.clipColor ?? [0, 0, 0, 0], 136)
  out.set(p.paqd ?? [0, 0, 0, 0], 140)
  return out
}

/** Uniforms of the extinction prep pass; the layout of `ExtParams`. */
export function packExtinctionParams(
  geometry: CinematicGeometry,
  tf: BakedTransferFunction,
  labelInfo: readonly number[],
  opacityCorrection = 1,
): Float32Array {
  const out = new Float32Array(EXT_PARAM_FLOATS)
  out.set(geometry.gradToMM, 0)
  // Here tf.w is only the extinction's reference step: a longer one thins it.
  // The floor keeps it finite at 0.
  const refStep = geometry.voxelMM / Math.max(opacityCorrection, 1e-6)
  out.set([tf.huMin, tf.huMax, tf.gMax, refStep], 16)
  out.set(labelInfo, 20)
  return out
}

/**
 * Uniforms of the display pass: tile size and origin (device px), frames
 * accumulated, exposure, background colour.
 */
export function packDisplayParams(
  ltwh: readonly number[],
  frames: number,
  exposure: number,
  background: ArrayLike<number>,
): Float32Array {
  const out = new Float32Array(DISPLAY_PARAM_FLOATS)
  out.set([ltwh[2], ltwh[3], frames, exposure], 0)
  out.set([background[0], background[1], background[2], background[3]], 4)
  out.set([ltwh[0], ltwh[1], 0, 0], 8)
  return out
}

const TIMED_FRAMES = 10

/**
 * GPU time of the march, summed over tiles: the mean of the first
 * `TIMED_FRAMES` frames after any tile restarts. Results arrive frames late,
 * so each carries the generation it was measured in.
 */
export class CinematicFrameTimer {
  private samples: number[] = []
  generation = 0

  restart(): void {
    this.samples = []
    this.generation++
  }

  add(ms: number, generation: number): void {
    if (generation === this.generation && this.samples.length < TIMED_FRAMES)
      this.samples.push(ms)
  }

  /** Null until `TIMED_FRAMES` samples, or until convergence cut them short. */
  meanMs(isRefining: boolean): number | null {
    const n = this.samples.length
    if (n === 0 || (n < TIMED_FRAMES && isRefining)) return null
    return this.samples.reduce((a, b) => a + b, 0) / n
  }
}

/** Half-float bits; hand-rounded where Float16Array is missing (pre-2025). */
export function halfFloatBits(f: Float32Array): Uint16Array {
  if (typeof Float16Array !== 'undefined')
    return new Uint16Array(new Float16Array(f).buffer)
  const out = new Uint16Array(f.length)
  const u = new Uint32Array(f.buffer, f.byteOffset, f.length)
  for (let i = 0; i < f.length; i++) {
    const x = u[i]
    const sign = (x >>> 16) & 0x8000
    const e = ((x >>> 23) & 0xff) - 112
    const m = x & 0x7fffff
    if (e >= 31) out[i] = sign | (e === 143 && m ? 0x7e00 : 0x7c00)
    else if (e > 0) {
      // Round to nearest; a mantissa carry correctly bumps the exponent.
      out[i] = sign | ((e << 10) + (m >> 13) + ((m >> 12) & 1))
    } else if (e > -11) {
      const mm = m | 0x800000
      const shift = 14 - e
      out[i] = sign | ((mm >> shift) + ((mm >> (shift - 1)) & 1))
    } else out[i] = sign
  }
  return out
}

/** Per-tile inputs from a view's tile loop. */
export type CinematicTileInput = {
  index: number
  /** Tile rect in device px: [x, y, w, h], origin as the backend's viewport. */
  rect: readonly number[]
  mvp: ArrayLike<number>
  /** Model (rotation) matrix of the same camera, for the light. */
  model: ArrayLike<number>
  clipPlanes: ArrayLike<number>
  /** `scene.clipPlaneColor`; a negative alpha tints the cut face. */
  clipPlaneColor: ArrayLike<number>
  isClipCutaway: boolean
  clipPlaneOverlay: boolean
  /** False when the background is hidden: only overlays are marched. */
  isBackgroundVisible: boolean
  gamma: number
  isOverlayOpacityCorrected: boolean
  /** `volumePaqdUniforms`. */
  paqdUniforms: ArrayLike<number>
  background: ArrayLike<number>
}

/** Accumulation restarts when this key changes. */
export function tileKey(optionsKey: string, t: CinematicTileInput): string {
  return [
    optionsKey,
    Array.from(t.rect).join(),
    Array.from(t.mvp).join(),
    Array.from(t.clipPlanes).join(),
    Array.from(t.clipPlaneColor).join(),
    t.isClipCutaway,
    t.clipPlaneOverlay,
    t.isBackgroundVisible,
    t.gamma,
    t.isOverlayOpacityCorrected,
    Array.from(t.paqdUniforms).join(),
    Array.from(t.background).join(),
  ].join('|')
}

export function tileMarchParams(
  t: CinematicTileInput,
  frame: number,
  geometry: CinematicGeometry,
  tf: BakedTransferFunction,
  options: CinematicFrameOptions,
  labelInfo: readonly number[],
  hasOverlay: boolean,
  hasPaqd: boolean,
): Float32Array {
  return packMarchParams({
    geometry,
    invMVP: mat4.invert(mat4.create(), t.mvp as mat4) ?? mat4.create(),
    model: t.model,
    width: Math.max(1, Math.round(t.rect[2])),
    height: Math.max(1, Math.round(t.rect[3])),
    frame,
    options,
    tf,
    clip: clipParams(t.clipPlanes, t.isClipCutaway, geometry.mm2frac),
    labelInfo: [...labelInfo.slice(0, 3), t.isBackgroundVisible ? 1 : 0],
    overlayInfo: [
      hasOverlay ? 1 : 0,
      t.clipPlaneOverlay ? 1 : 0,
      invGamma(t.gamma),
      t.isOverlayOpacityCorrected ? 1 : 0,
    ],
    clipColor: clipTint(t.clipPlaneColor),
    paqd: hasPaqd ? t.paqdUniforms : undefined,
  })
}

/**
 * The cut-face tint from `scene.clipPlaneColor`: rgb and strength. As in the
 * classic renderer, a negative alpha tints the cut face by |alpha|. A positive
 * alpha (a translucent sheet where the cut shows no tissue) draws nothing
 * here: an unlit sheet has no place in a path-traced scene.
 */
export function clipTint(color: ArrayLike<number>): number[] {
  return [color[0], color[1], color[2], Math.max(0, -color[3])]
}

/**
 * The label volume cinematic draws: the first volume after volumes[0] with a
 * label colormap that is drawn and shares volumes[0]'s grid.
 */
export function findLabelVolume(volumes: readonly NVImage[]): NVImage | null {
  const base = volumes[0]
  if (!base?.dimsRAS || !base.frac2mm) return null
  let offGrid: NVImage | null = null
  for (let i = 1; i < volumes.length; i++) {
    const v = volumes[i]
    // PAQD voxels are RGBA label/probability pairs, not label ids.
    if (!v.colormapLabel || isPaqd(v.hdr) || drawnOpacity(v) <= 0) continue
    if (!v.dimsRAS || !v.frac2mm) continue
    if (isOnGrid(v, base)) return v
    offGrid ??= v
  }
  // Labels on another grid are resampled onto the base grid (resampleLabelIds).
  return offGrid
}

/** `vol` shares `base`'s RAS voxel grid: its label ids upload as they are. */
function isOnGrid(vol: NVImage, base: NVImage): boolean {
  const f = vol.frac2mm
  const slack = 1e-3 * Math.min(1, ...(voxelSizeMM(base) ?? []))
  return (
    !!f &&
    !!base.frac2mm &&
    [1, 2, 3].every((d) => vol.dimsRAS?.[d] === base.dimsRAS?.[d]) &&
    Array.from(base.frac2mm).every((x, k) => Math.abs(x - f[k]) < slack)
  )
}

/**
 * Nearest-neighbour label ids on the base grid: each base voxel centre takes
 * the label voxel it falls in, 0 outside the label volume. Dims are RAS
 * [x, y, z]; frac2mm maps texture coordinates (voxel i centre at (i + 0.5) / dim) to mm.
 */
export function resampleLabelIds(
  ids: Uint8Array,
  labelDims: readonly number[],
  labelFrac2mm: mat4,
  baseDims: readonly number[],
  baseFrac2mm: mat4,
): Uint8Array {
  const [lx, ly, lz] = labelDims
  const [bx, by, bz] = baseDims
  const mm2frac = mat4.invert(mat4.create(), labelFrac2mm)
  if (!mm2frac) return new Uint8Array(bx * by * bz)
  // Base voxel (i, j, k) -> continuous label voxel: diag(labelDims) * mm2frac * frac2mm * ((ijk + 0.5) / baseDims).
  const m = mat4.multiply(mat4.create(), mm2frac, baseFrac2mm)
  const ld = [lx, ly, lz]
  const col = (c: number, scale: number) =>
    [0, 1, 2].map((r) => (m[c * 4 + r] * ld[r]) / scale)
  const cx = col(0, bx)
  const cy = col(1, by)
  const cz = col(2, bz)
  const o = [0, 1, 2].map(
    (r) => m[12 + r] * ld[r] + (cx[r] + cy[r] + cz[r]) / 2,
  )
  const out = new Uint8Array(bx * by * bz)
  let n = 0
  for (let k = 0; k < bz; k++) {
    for (let j = 0; j < by; j++) {
      let px = o[0] + j * cy[0] + k * cz[0]
      let py = o[1] + j * cy[1] + k * cz[1]
      let pz = o[2] + j * cy[2] + k * cz[2]
      for (let i = 0; i < bx; i++, n++, px += cx[0], py += cx[1], pz += cx[2]) {
        const x = Math.floor(px)
        const y = Math.floor(py)
        const z = Math.floor(pz)
        // The base reaches past the label volume's field of view: unlabeled there.
        if (x >= 0 && x < lx && y >= 0 && y < ly && z >= 0 && z < lz)
          out[n] = ids[x + lx * (y + ly * z)]
      }
    }
  }
  return out
}

/** The PAQD layer's voxels and label colours, borrowed from the volume renderer. */
export type CinematicPaqd<TTex> = { tex: TTex; lut: TTex }

/** The drawing as cinematic's labels. */
export type CinematicDrawing = {
  vol: NVImage
  colormap: string
  /** A drag is under way: edits wait for its end (a rebuild is whole-volume). */
  isHeld: boolean
}

/**
 * The drawing, when cinematic can draw it: overlays and label volumes come
 * first. Its opacity only turns it on or off, as 2D styles may keep it near 0.
 */
export function cinematicDrawing(
  md: Pick<NVModel, 'drawingVolume' | 'draw' | '_isDragging'>,
  volumes: readonly NVImage[],
): CinematicDrawing | null {
  const vol = md.drawingVolume
  const base = volumes[0]
  if (
    !vol ||
    !(md.draw.opacity > 0) ||
    volumes.slice(1).some(isVolumeDrawn) ||
    ![1, 2, 3].every((d) => vol.dimsRAS?.[d] === base?.dimsRAS?.[d])
  )
    return null
  return { vol, colormap: md.draw.colormap, isHeld: md._isDragging }
}

/** RGB/RGBA voxels hold no scalar intensity for the transfer function. */
export function hasScalarIntensity(vol: NVImage): boolean {
  const dt = vol.hdr?.datatypeCode
  return dt !== NiiDataType.DT_RGB24 && dt !== NiiDataType.DT_RGBA32
}

/** The settings plus what a frame takes from the scene. */
export type CinematicFrameOptions = CinematicOptions & {
  /** `volumeOpacityCorrection`, scaling the extinction. */
  opacityCorrection?: number
  /** Placement of the volume, when not its own: a streamed volume's floor. */
  frac2mm?: mat4
}

/**
 * A hidden background with a visible label volume draws the labels alone, as
 * labelMode 'only' does: they still need the march (their surfaces come from
 * the intensities), and its zero unlabeled scale keeps the hidden anatomy out,
 * shadows included. The view marches a hidden background only when labels end
 * up on (`hasLabels`).
 */
export function cinematicOptionsForFrame(
  base: NVImage,
  labelVol: NVImage | null,
  options: CinematicOptions,
): CinematicOptions {
  return drawnOpacity(base) > 0 || !labelVol || options.labelMode === 'none'
    ? options
    : { ...options, labelMode: 'only' }
}

/** The standard overlay texture may be borrowed only without label or streamed layers (PAQD has its own texture). */
export function canUseCinematicOverlays(volumes: readonly NVImage[]): boolean {
  return volumes
    .slice(1)
    .every(
      (v) =>
        drawnOpacity(v) <= 0 ||
        ((!v.colormapLabel || isPaqd(v.hdr)) && !v.chunkPlan && !v.chunkSource),
    )
}

const sameKey = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i])

/** The voxel order getImageDataRAS reads; an affine change can reorder it. */
const rasOrderKey = (vol: NVImage | null): string =>
  [vol?.dimsRAS, vol?.img2RASstep, vol?.img2RASstart].join('|')

/** Intensity volume to upload: scaled (and calibrated) values in RAS order. */
type CinematicIntensity = {
  /** IEEE half-float bits (r16float / HALF_FLOAT). */
  values: Uint16Array
  geometry: CinematicGeometry
}

/** Labels to upload: dilated material ids, materials and label flags. */
type CinematicLabels = {
  /** Null when labels are off: bind a 1x1x1 zero texture. */
  ids: Uint8Array | null
  /** Inclusive Z-slice span containing any non-zero voxels in `ids`; unset without. */
  zRange?: [number, number]
  materials: Float32Array
  /** (labels on, unlabeled tissue scale, label colour blend, 0). */
  info: [number, number, number, number]
}

/** What changed since the last update; null fields are unchanged. */
export type CinematicUpdate = {
  intensity: CinematicIntensity | null
  /** New placement of unchanged intensities: an affine change. */
  geometry: CinematicGeometry | null
  tf: BakedTransferFunction | null
  labels: CinematicLabels | null
  /** Bumps on any change, so a tile restarts its accumulation. */
  version: number
}

/**
 * Derived CPU data of the cinematic scene, rebuilt only when its inputs'
 * version tokens change: volume `_dataVersion`, `frac2mm` identity (calculateRAS
 * clones a new matrix per affine), `colormapKey` and window of the transfer
 * function, label volume or drawing identity, `_dataVersion` and colormap,
 * `hiddenLabels`, label mode. A drawing never
 * affects the intensities, so an edit rebuilds only the labels.
 * One per view (both backends); `update` returns what to upload.
 */
export class CinematicCpuCache {
  version = 0
  /** Why the labels are not used, once per cause; read by the view's warn. */
  labelProblem = ''
  private _intensityKey: unknown[] = []
  private _tfKey: unknown[] = []
  private _labelKey: unknown[] = []
  private _rawLabelKey: unknown[] = []
  private _rawLabels: Uint8Array | null = null
  private _rawLabelProblem = ''
  private _geometry: CinematicGeometry | null = null
  private _geometryFrac2mm: mat4 | null = null
  /** Factor the uploaded intensities carry (see halfFloatScale). */
  private _scale = 1
  private _calibration: ((v: number) => number) | null = null
  private _labelBlend = 0

  /** Label ids of `labelVol` on `base`'s RAS grid, or null when not 0..254. */
  private _labelIds(
    labelVol: NVImage | null,
    base: NVImage,
  ): Uint8Array | null {
    const key = [
      labelVol,
      labelVol?._dataVersion ?? 0,
      labelVol?.frame4D,
      rasOrderKey(labelVol),
      labelVol?.frac2mm,
      base,
      rasOrderKey(base),
      base.frac2mm,
    ]
    if (sameKey(key, this._rawLabelKey)) return this._rawLabels
    this._rawLabelKey = key
    this._rawLabels = null
    this._rawLabelProblem = ''
    if (!labelVol) return null
    const raw = getImageDataRAS(displayedFrame(labelVol))
    if (!raw) return null
    const scaled = scaledIntensities(
      raw,
      labelVol.hdr?.scl_slope ?? 1,
      labelVol.hdr?.scl_inter ?? 0,
    )
    const ids = new Uint8Array(scaled.length)
    for (let i = 0; i < scaled.length; i++) {
      const v = Math.round(scaled[i])
      if (!(v >= 0 && v < HIDDEN_LABEL)) {
        this._rawLabelProblem = 'labels ignored: label values must be 0-254'
        return null
      }
      ids[i] = v
    }
    this._rawLabels =
      isOnGrid(labelVol, base) ||
      !labelVol.dimsRAS ||
      !labelVol.frac2mm ||
      !base.dimsRAS ||
      !base.frac2mm
        ? ids
        : resampleLabelIds(
            ids,
            labelVol.dimsRAS.slice(1, 4),
            labelVol.frac2mm,
            base.dimsRAS.slice(1, 4),
            base.frac2mm,
          )
    return this._rawLabels
  }

  /** Null when `vol` has no voxel data (nothing to draw). */
  update(
    vol: NVImage,
    labelVol: NVImage | null,
    options: CinematicFrameOptions,
    drawing: CinematicDrawing | null = null,
  ): CinematicUpdate | null {
    const frac2mm = options.frac2mm ?? vol.frac2mm
    if (!vol.dimsRAS || !frac2mm) return null
    const labelCmap = labelVol?.colormap
      ? lookupColorMap(labelVol.colormap)
      : null
    const out: CinematicUpdate = {
      intensity: null,
      geometry: null,
      tf: null,
      labels: null,
      version: this.version,
    }
    const intensityKey = [
      vol,
      vol._dataVersion ?? 0,
      vol.frame4D,
      rasOrderKey(vol),
      labelVol,
      labelVol?._dataVersion ?? 0,
      labelVol?.frame4D,
      rasOrderKey(labelVol),
      // Calibration reads the resampled ids, which either placement moves.
      labelCmap?.normalize ? labelVol?.frac2mm : null,
      labelCmap?.normalize ? vol.frac2mm : null,
      labelCmap?.normalize,
    ]
    if (!sameKey(intensityKey, this._intensityKey)) {
      const raw = getImageDataRAS(displayedFrame(vol))
      if (!raw) return null
      this._intensityKey = intensityKey
      const dims: [number, number, number] = [
        vol.dimsRAS[1],
        vol.dimsRAS[2],
        vol.dimsRAS[3],
      ]
      const img = scaledIntensities(
        raw,
        vol.hdr?.scl_slope ?? 1,
        vol.hdr?.scl_inter ?? 0,
      )
      sanitizeIntensities(img)
      const ids = this._labelIds(labelVol, vol)
      this._calibration =
        ids && labelCmap?.normalize
          ? calibrationMap(img, ids, labelCmap.normalize)
          : null
      const map = this._calibration
      if (map) for (let i = 0; i < img.length; i++) img[i] = map(img[i])
      this._scale = halfFloatScale(img)
      if (this._scale !== 1) {
        for (let i = 0; i < img.length; i++) img[i] *= this._scale
      }
      this._geometry = cinematicGeometry(frac2mm, dims)
      this._geometryFrac2mm = frac2mm
      out.intensity = {
        values: halfFloatBits(img),
        geometry: this._geometry,
      }
      // Window (calibration) and label ids (grid) follow the intensities.
      this._tfKey = []
      this._labelKey = []
    } else if (this._geometry && frac2mm !== this._geometryFrac2mm) {
      this._geometry = cinematicGeometry(frac2mm, this._geometry.dims)
      this._geometryFrac2mm = frac2mm
      out.geometry = this._geometry
    }
    const own = options.colormap ? lookupColorMap(options.colormap) : null
    const cmap =
      own ?? lookupColorMap(vol.colormap ?? 'gray') ?? lookupColorMap('gray')
    // Calibrated intensities are in the calibration's units, and a cinematic
    // colormap leaves volume 0's window to 2D: the window is the colormap's
    // own (falling back to the calibrated calMin..calMax).
    const map = this._calibration
    const [lo, hi] =
      (map || own) && cmap?.min !== undefined && cmap.max !== undefined
        ? [cmap.min, cmap.max]
        : map
          ? [map(vol.calMin), map(vol.calMax)]
          : [vol.calMin, vol.calMax]
    const tfKey = [colormapKey(own ? options.colormap : vol.colormap), lo, hi]
    if (cmap && !sameKey(tfKey, this._tfKey)) {
      this._tfKey = tfKey
      out.tf = bakeTransferFunction(cmap, lo, hi, this._scale)
      if (out.tf.labelBlend !== this._labelBlend) this._labelKey = []
      this._labelBlend = out.tf.labelBlend
    }
    const drawn = labelVol ? null : drawing
    const layer = labelVol ?? drawn?.vol ?? null
    const layerName = drawn ? drawn.colormap : labelVol?.colormap
    const layerCmap = drawn
      ? drawingColorMap(drawn.colormap)
      : layerName
        ? lookupColorMap(layerName)
        : null
    const isLabelOn = options.labelMode !== 'none' && !!layer && !!layerCmap
    // Labels off: an edit must not restart the render.
    const labelKey = !isLabelOn
      ? [false, options.labelMode]
      : [
          true,
          options.labelMode,
          layer,
          // A held drawing keeps its built version; another drawing does not wait.
          drawn?.isHeld && this._labelKey[2] === layer
            ? this._labelKey[3]
            : (layer?._dataVersion ?? 0),
          labelVol?.frame4D,
          colormapKey(layerName),
          labelVol?.hiddenLabels?.join(),
          labelVol?.selectedLabels?.join(),
          // Either placement moves an off-grid label volume's resampled ids.
          labelVol?.frac2mm,
          vol.frac2mm,
        ]
    if (!sameKey(labelKey, this._labelKey)) {
      this._labelKey = labelKey
      this.labelProblem = ''
      const unlabeledScale = options.labelMode === 'only' ? 0 : 1
      const table =
        isLabelOn && layerCmap
          ? labelMaterials(
              layerCmap,
              labelVol?.hiddenLabels,
              this._scale,
              labelVol?.selectedLabels,
            )
          : null
      let ids: Uint8Array | null = null
      let scan: ReturnType<typeof scanDrawing> | undefined
      if (table && layerCmap && drawn) {
        const bitmap = getDrawingBitmap(drawn.vol)
        scan = scanDrawing(bitmap, vol.dimsRAS[1], layerCmap, table.isVisible)
        if (scan.has255) {
          this.labelProblem =
            'drawing label 255 is not drawn (cinematic draws 1-254)'
        }
        // In mode 'only' a drawing of hidden labels alone would blank the
        // anatomy. Not drawing it at all outranks the 255 warning.
        if (scan.anyVisible || options.labelMode !== 'only') {
          if (scan.anyLabel) ids = bitmap
        } else if (scan.anyLabel) {
          this.labelProblem =
            "the drawing is not drawn: label mode 'only' with all its labels hidden"
        }
      } else if (table) {
        ids = this._labelIds(labelVol, vol)
        this.labelProblem = this._rawLabelProblem
      }
      if (ids && table && this._geometry) {
        const { materials, isVisible } = table
        out.labels = {
          ...dilateLabels(
            ids,
            this._geometry.dims,
            isVisible,
            scan?.isKnown,
            scan?.rows,
          ),
          materials,
          info: [1, unlabeledScale, this._labelBlend, 0],
        }
      } else {
        out.labels = {
          ids: null,
          materials: new Float32Array(MATERIAL_TEXELS * 4),
          info: [0, unlabeledScale, this._labelBlend, 0],
        }
      }
    }
    if (out.intensity || out.geometry || out.tf || out.labels) {
      out.version = ++this.version
    }
    return out
  }
}
