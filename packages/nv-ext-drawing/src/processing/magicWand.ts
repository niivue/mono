/**
 * Magic Wand (click-to-segment) algorithm.
 * Pure functions — no DOM or Worker dependencies.
 *
 * Given a seed voxel and a background intensity volume, flood-fills all
 * connected voxels whose intensity falls within the specified thresholds.
 * Supports 2D (single-slice) and 3D modes, configurable connectivity
 * (6/18/26 neighbours), and optional maximum distance from the seed.
 */

import {
  type DrawingDims,
  imgIndex,
  type RASIndexMap,
  rasIndex,
} from './drawing'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Neighbour connectivity for the flood fill BFS. */
export type Connectivity = 6 | 18 | 26

/**
 * Threshold mode controls how the intensity range is computed from the seed.
 *
 * - `"symmetric"` (default) — range = `[seed - tolerance, seed + tolerance]`.
 * - `"percent"` — range = `seed ± |seed| * percent` (a zero seed uses 0.01).
 *   Requires {@link MagicWandOptions.percent}.
 * - `"bright"` — only voxels **≥** seed are included:
 *   range = `[seed, seed + tolerance]` (or `[seed, Infinity]` when tolerance is 0).
 * - `"dark"` — only voxels **≤** seed are included:
 *   range = `[seed - tolerance, seed]` (or `[-Infinity, seed]` when tolerance is 0).
 * - `"auto"` — automatically choose `"bright"` or `"dark"` based on whether
 *   the seed intensity is above or below the midpoint of `calMin`/`calMax`.
 *   Requires {@link MagicWandOptions.calMin} and {@link MagicWandOptions.calMax}.
 *   When combined with `percent`, the range is computed as percent-based
 *   but only on the bright or dark side.
 */
export type ThresholdMode = 'symmetric' | 'percent' | 'bright' | 'dark' | 'auto'

/** Options that control the magic-wand behaviour. */
export interface MagicWandOptions {
  /**
   * Absolute tolerance around the seed intensity (default 0).
   * Range becomes `[seed - tolerance, seed + tolerance]`.
   * Ignored when `intensityMin`/`intensityMax` are both provided,
   * or when `thresholdMode` is `"percent"`.
   */
  tolerance?: number
  /** Explicit minimum intensity threshold (overrides all other range logic). */
  intensityMin?: number
  /** Explicit maximum intensity threshold (overrides all other range logic). */
  intensityMax?: number
  /**
   * How the intensity range is derived from the seed (default `"symmetric"`).
   * See {@link ThresholdMode} for details.
   */
  thresholdMode?: ThresholdMode
  /**
   * Percentage threshold (0–1) used when `thresholdMode` is `"percent"`
   * (range `seed ± |seed|*pct`), or `"bright"`, `"dark"` or
   * `"auto"` (one side only: `[seed, seed + |seed|*pct]` or `[seed - |seed|*pct, seed]`).
   * Equivalent to `clickToSegmentPercent` in the old niivue API.
   */
  percent?: number
  /**
   * Volume calibration minimum — needed for `thresholdMode: "auto"` to
   * determine bright vs dark. In the image data's raw units, so
   * `back.cal_min` (scaled by scl_slope/scl_inter) must be converted back.
   */
  calMin?: number
  /**
   * Volume calibration maximum — needed for `thresholdMode: "auto"` to
   * determine bright vs dark. In the image data's raw units, so
   * `back.cal_max` (scaled by scl_slope/scl_inter) must be converted back.
   */
  calMax?: number
  /** Neighbour connectivity (default 6). */
  connectivity?: Connectivity
  /** Maximum Euclidean distance from the seed in **mm** (default Infinity). */
  maxDistanceMM?: number
  /** If true, constrain fill to the seed's 2-D slice. */
  is2D?: boolean
  /** Slice axis when `is2D` is true (0 = axial/Z, 1 = coronal/Y, 2 = sagittal/X). */
  sliceAxis?: number
  /** Pen colour to write into the bitmap (default 1). */
  penValue?: number
}

/** Result returned by `magicWand`. */
export interface MagicWandResult {
  /** Number of voxels that were filled. */
  filledCount: number
  /** The seed voxel intensity. */
  seedIntensity: number
  /** Actual intensity min used. */
  intensityMin: number
  /** Actual intensity max used. */
  intensityMax: number
  /**
   * Whether the auto-detect resolved to "bright" (`true`) or "dark" (`false`).
   * Only meaningful when `thresholdMode` was `"auto"`. In raw units: with a
   * negative scl_slope, raw "bright" is the calibrated dark side.
   */
  isBright?: boolean
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Face-neighbour offsets (6-connectivity). */
const FACE: [number, number, number][] = [
  [-1, 0, 0],
  [1, 0, 0],
  [0, -1, 0],
  [0, 1, 0],
  [0, 0, -1],
  [0, 0, 1],
]

/** Edge-neighbour offsets (additional 12 for 18-connectivity). */
const EDGE: [number, number, number][] = [
  [-1, -1, 0],
  [1, -1, 0],
  [-1, 1, 0],
  [1, 1, 0],
  [0, -1, -1],
  [0, 1, -1],
  [-1, 0, -1],
  [1, 0, -1],
  [0, -1, 1],
  [0, 1, 1],
  [-1, 0, 1],
  [1, 0, 1],
]

/** Corner-neighbour offsets (additional 8 for 26-connectivity). */
const CORNER: [number, number, number][] = [
  [-1, -1, -1],
  [1, -1, -1],
  [-1, 1, -1],
  [1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [-1, 1, 1],
  [1, 1, 1],
]

function getNeighbourOffsets(
  connectivity: Connectivity,
): [number, number, number][] {
  if (connectivity >= 26) return [...FACE, ...EDGE, ...CORNER]
  if (connectivity >= 18) return [...FACE, ...EDGE]
  return [...FACE]
}

// ---------------------------------------------------------------------------
// Public: magicWand
// ---------------------------------------------------------------------------

/** Percent band half-width; a zero seed uses 0.01 so the band is not empty. */
function percentSpan(seed: number, percent: number): number {
  return Math.abs(seed === 0 ? 0.01 : seed) * percent
}

/**
 * Flood-fill (magic wand / click-to-segment) starting from a **RAS-voxel**
 * seed coordinate.
 *
 * @param seed        - `[x, y, z]` RAS-voxel coordinate of the seed.
 * @param drawBitmap  - Drawing bitmap in RAS voxel order (modified **in-place**).
 * @param dims        - Volume dimensions in RAS space.
 * @param imageData   - Background intensity volume (may be header-ordered).
 * @param options     - See {@link MagicWandOptions}.
 * @param rasMap      - Optional RAS→header index mapping for `imageData`.
 * @param voxelSizeMM - Voxel size in mm `[sx, sy, sz]` for distance constraints.
 *                       Required when `maxDistanceMM` is finite.
 * @returns Result summary (number of voxels filled, thresholds used, etc.).
 */
export function magicWand(
  seed: [number, number, number],
  drawBitmap: Uint8Array,
  dims: DrawingDims,
  imageData: ArrayLike<number>,
  options: MagicWandOptions = {},
  rasMap?: RASIndexMap,
  voxelSizeMM?: [number, number, number],
): MagicWandResult {
  const {
    tolerance = 0,
    thresholdMode = 'symmetric',
    percent = 0,
    calMin = 0,
    calMax = 1,
    connectivity = 6,
    maxDistanceMM = Number.POSITIVE_INFINITY,
    is2D = false,
    sliceAxis = 0,
    penValue = 1,
  } = options

  const { dimX, dimY, dimZ } = dims
  const nVox = dimX * dimY * dimZ

  // --- Validate seed ---
  const [sx, sy, sz] = seed
  if (sx < 0 || sy < 0 || sz < 0 || sx >= dimX || sy >= dimY || sz >= dimZ) {
    return {
      filledCount: 0,
      seedIntensity: 0,
      intensityMin: 0,
      intensityMax: 0,
    }
  }

  // --- Seed intensity & thresholds ---
  const seedFlatImg = imgIndex(sx, sy, sz, dims, rasMap)
  const seedIntensity = Number(imageData[seedFlatImg])

  let lo: number
  let hi: number
  let isBright: boolean | undefined

  if (
    options.intensityMin !== undefined &&
    options.intensityMax !== undefined
  ) {
    // Explicit range overrides everything
    lo = options.intensityMin
    hi = options.intensityMax
  } else {
    // Resolve effective mode ("auto" picks bright vs dark)
    let effectiveMode: 'symmetric' | 'percent' | 'bright' | 'dark' =
      thresholdMode === 'auto' ? 'symmetric' : thresholdMode
    if (thresholdMode === 'auto') {
      isBright = seedIntensity > (calMin + calMax) * 0.5
      effectiveMode = isBright ? 'bright' : 'dark'
    }

    switch (effectiveMode) {
      case 'percent': {
        // seed +/- |seed|*pct: old clickToSegmentPercent for positive seeds,
        // and still contains the seed when it is zero or negative.
        const span = percentSpan(seedIntensity, percent)
        lo = seedIntensity - span
        hi = seedIntensity + span
        break
      }
      case 'bright':
        // Only voxels at or above the seed
        if (percent > 0) {
          lo = seedIntensity
          hi = seedIntensity + percentSpan(seedIntensity, percent)
        } else if (tolerance > 0) {
          lo = seedIntensity
          hi = seedIntensity + tolerance
        } else {
          lo = seedIntensity
          hi = Number.POSITIVE_INFINITY
        }
        break
      case 'dark':
        // Only voxels at or below the seed
        if (percent > 0) {
          lo = seedIntensity - percentSpan(seedIntensity, percent)
          hi = seedIntensity
        } else if (tolerance > 0) {
          lo = seedIntensity - tolerance
          hi = seedIntensity
        } else {
          lo = Number.NEGATIVE_INFINITY
          hi = seedIntensity
        }
        break
      default: // "symmetric"
        lo = seedIntensity - tolerance
        hi = seedIntensity + tolerance
        break
    }
  }

  // --- Neighbour offsets ---
  const offsets = getNeighbourOffsets(connectivity)

  // --- Distance helpers ---
  const vsX = voxelSizeMM ? voxelSizeMM[0] : 1
  const vsY = voxelSizeMM ? voxelSizeMM[1] : 1
  const vsZ = voxelSizeMM ? voxelSizeMM[2] : 1
  const maxDist2 = maxDistanceMM * maxDistanceMM

  function withinDistance(x: number, y: number, z: number): boolean {
    if (!Number.isFinite(maxDist2)) return true
    const dx = (x - sx) * vsX
    const dy = (y - sy) * vsY
    const dz = (z - sz) * vsZ
    return dx * dx + dy * dy + dz * dz <= maxDist2
  }

  // --- Constrained axis for 2-D fill ---
  // sliceAxis: 0 = axial → constrain Z; 1 = coronal → constrain Y; 2 = sagittal → constrain X
  let constrainDim = -1 // -1 = no constraint
  if (is2D) {
    if (sliceAxis === 0) constrainDim = 2
    else if (sliceAxis === 1) constrainDim = 1
    else if (sliceAxis === 2) constrainDim = 0
  }

  // --- BFS flood fill ---
  // 1-bit visited bitset over the volume, or over the seed plane for 2-D:
  // bit index = x*bx + y*by + z*bz, with the constrained axis' stride 0.
  const dimXY = dimX * dimY
  const seedFlat = sx + sy * dimX + sz * dimXY
  let bx = 1
  let by = dimX
  let bz = dimXY
  let nBits = nVox
  if (constrainDim === 2) {
    bz = 0
    nBits = dimXY
  } else if (constrainDim === 1) {
    by = 0
    bz = dimX
    nBits = dimX * dimZ
  } else if (constrainDim === 0) {
    bx = 0
    by = 1
    bz = dimY
    nBits = dimY * dimZ
  }
  const visited = new Uint32Array(Math.ceil(nBits / 32))
  const seedBit = sx * bx + sy * by + sz * bz

  // Check seed itself
  if (seedIntensity < lo || seedIntensity > hi) {
    return {
      filledCount: 0,
      seedIntensity,
      intensityMin: lo,
      intensityMax: hi,
      isBright,
    }
  }

  // Filter offsets once for 2D slice constraint instead of branching per neighbor.
  const activeOffsets =
    constrainDim >= 0 ? offsets.filter((o) => o[constrainDim] === 0) : offsets

  // BFS by level over flat RAS indices: two frontiers, swapped per level, so
  // memory tracks the widest level rather than every visited voxel (a cursor
  // queue keeps them all), with no O(N^2) shift().
  let frontier: number[] = [seedFlat]
  let next: number[] = []
  visited[Math.floor(seedBit / 32)] |= 1 << (seedBit & 31)
  let filledCount = 0

  while (frontier.length > 0) {
    for (let f = 0; f < frontier.length; f++) {
      const idx = frontier[f]
      const iz = Math.floor(idx / dimXY)
      const rem = idx - iz * dimXY
      const iy = Math.floor(rem / dimX)
      const ix = rem - iy * dimX

      // Paint this voxel
      drawBitmap[idx] = penValue
      filledCount++

      // Explore neighbours
      for (let o = 0; o < activeOffsets.length; o++) {
        const off = activeOffsets[o]
        const nx = ix + off[0]
        const ny = iy + off[1]
        const nz = iz + off[2]
        if (
          nx < 0 ||
          ny < 0 ||
          nz < 0 ||
          nx >= dimX ||
          ny >= dimY ||
          nz >= dimZ
        )
          continue
        const nBit = nx * bx + ny * by + nz * bz
        const word = Math.floor(nBit / 32)
        const bit = 1 << (nBit & 31)
        if ((visited[word] & bit) !== 0) continue
        visited[word] |= bit
        if (!withinDistance(nx, ny, nz)) continue
        const nIntensity = Number(imageData[imgIndex(nx, ny, nz, dims, rasMap)])
        if (nIntensity < lo || nIntensity > hi) continue
        next.push(nx + ny * dimX + nz * dimXY)
      }
    }
    ;[frontier, next] = [next, frontier]
    next.length = 0
  }

  return {
    filledCount,
    seedIntensity,
    intensityMin: lo,
    intensityMax: hi,
    isBright,
  }
}

// ---------------------------------------------------------------------------
// Public: magicWandFromBitmap  (erase cluster / recolor cluster)
// ---------------------------------------------------------------------------

/**
 * Flood-fill a connected cluster of identically-coloured voxels
 * in the drawing bitmap, starting from `seed`.  Useful for erasing
 * or recolouring an existing drawn region without reference to the
 * underlying image intensity.
 *
 * @param seed       - `[x, y, z]` RAS-voxel coordinate of the seed.
 * @param drawBitmap - Drawing bitmap in RAS voxel order (modified **in-place**).
 * @param dims       - Volume dimensions in RAS space.
 * @param newColor   - Colour to apply (0 = erase).
 * @param connectivity - Neighbour connectivity (default 6).
 * @returns Number of voxels changed.
 */
export function magicWandFromBitmap(
  seed: [number, number, number],
  drawBitmap: Uint8Array,
  dims: DrawingDims,
  newColor: number,
  connectivity: Connectivity = 6,
): number {
  const { dimX, dimY, dimZ } = dims
  const [sx, sy, sz] = seed
  if (sx < 0 || sy < 0 || sz < 0 || sx >= dimX || sy >= dimY || sz >= dimZ)
    return 0

  const seedFlat = rasIndex(sx, sy, sz, dims)
  const seedColor = drawBitmap[seedFlat]
  // Compare the byte the bitmap stores: painting on enqueue marks visited only
  // if it differs from seedColor (257 or 1.5 would store 1 and never terminate).
  newColor &= 255

  // Nothing to do if already the desired colour or seed is empty & we want to erase
  if (seedColor === newColor) return 0
  if (seedColor === 0) return 0

  const dimXY = dimX * dimY
  const offsets = getNeighbourOffsets(connectivity)

  // Painting newColor on enqueue marks visited voxels in-place (seedColor !== newColor),
  // eliminating a full-volume visited array.
  drawBitmap[seedFlat] = newColor
  let frontier: number[] = [seedFlat]
  let next: number[] = []
  let count = 1

  while (frontier.length > 0) {
    for (let f = 0; f < frontier.length; f++) {
      const idx = frontier[f]
      const iz = Math.floor(idx / dimXY)
      const rem = idx - iz * dimXY
      const iy = Math.floor(rem / dimX)
      const ix = rem - iy * dimX

      for (let o = 0; o < offsets.length; o++) {
        const off = offsets[o]
        const nx = ix + off[0]
        const ny = iy + off[1]
        const nz = iz + off[2]
        if (
          nx < 0 ||
          ny < 0 ||
          nz < 0 ||
          nx >= dimX ||
          ny >= dimY ||
          nz >= dimZ
        )
          continue
        const nFlat = nx + ny * dimX + nz * dimXY
        if (drawBitmap[nFlat] !== seedColor) continue
        drawBitmap[nFlat] = newColor
        count++
        next.push(nFlat)
      }
    }
    ;[frontier, next] = [next, frontier]
    next.length = 0
  }

  return count
}
