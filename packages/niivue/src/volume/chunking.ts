/**
 * Chunking math for tiled volume rendering.
 *
 * Splits an oversized volume into axis-aligned sub-volumes ("chunks"), each
 * sized to fit within the GPU's `maxTextureDimension3D`. Each chunk carries
 * a per-face halo of voxels copied from its neighbours so that trilinear
 * sampling at chunk seams reads valid data and produces no visible boundary.
 *
 * Pure metadata only — no GPU resources, no typed-array slicing. Renderer
 * code (Phase 2) consumes `ChunkPlan` to drive per-chunk uploads and draws.
 *
 * See `notes/tiled-volumes.md` for the broader design.
 */

import { log } from '@/logger'
import { residentBytesForChunkDesc } from './chunkBudget'

export type Vec3i = [number, number, number]

/** Three floating-point components. */
export type Vec3f = [number, number, number]

export interface VolumeChunkDesc {
  /** First data voxel in volume voxel coords (excludes halo). */
  voxelOrigin: Vec3i
  /** Data extent in voxels (excludes halo). */
  voxelDims: Vec3i
  /** Halo voxels appended on the low (origin) side, per axis. 0 at boundary. */
  haloLow: Vec3i
  /** Halo voxels appended on the high side, per axis. 0 at boundary. */
  haloHigh: Vec3i
  /** Texture extent in voxels = voxelDims + haloLow + haloHigh. ≤ deviceLimit. */
  texDims: Vec3i
  /** Texture's first voxel in volume voxel coords = voxelOrigin − haloLow. */
  texOrigin: Vec3i
  /** Position in the chunk grid (0-indexed). */
  gridIndex: Vec3i
  /**
   * Pyramid level this brick's texture is fetched from. 0 = finest (= the
   * common reference grid). Absent/0 for single-level plans.
   *
   * MULTI-LOD COORDINATE SPLIT (`chunkVolumeMultiLOD` only): when `sourceLevel`
   * is set, `voxelOrigin`/`voxelDims` are in the COMMON (finest, level-0) grid —
   * they drive world placement (`voxelOrigin/voxelDims ÷ plan.volumeDims` gives
   * the brick's sub-cube of the [0,1] world cube, used by all visibility/culling
   * math and `chunkSubOrigin/Size`). In contrast `texOrigin`/`texDims`/`haloLow`/
   * `haloHigh` are in THIS brick's own level grid — they drive the fetch bbox,
   * the uploaded texture size, and the in-texture halo remap. For single-level
   * plans the two grids coincide so every consumer is unchanged.
   */
  sourceLevel?: number
}

export interface ChunkPlan {
  /** True for a `slices` plan (see {@link BudgetPlan.placement}). */
  isSlicesPlan?: boolean
  /** Number of chunks per axis. Their product equals chunks.length. */
  gridDims: Vec3i
  /** Distance in voxels between successive chunk data origins, per axis. */
  stride: Vec3i
  /** Chunks in row-major order: index = (z * gy + y) * gx + x. */
  chunks: VolumeChunkDesc[]
  /** Volume voxel dimensions this plan tiles (the COMMON / finest grid). */
  volumeDims: Vec3i
  /** Device limit used to compute this plan. */
  deviceLimit: number
  /** Halo width per axis. */
  haloSize: Vec3i
  /**
   * Full-volume voxel dims per pyramid level, indexed by `VolumeChunkDesc.sourceLevel`
   * (`levelDims[0]` === `volumeDims`). Set only by `chunkVolumeMultiLOD`; used to
   * pick a brick's ray-march step density from its source level. Absent for
   * single-level plans (consumers fall back to `volumeDims`).
   */
  levelDims?: Vec3i[]
}

/**
 * Build a chunk plan for a volume of the given voxel dimensions.
 *
 * @param volumeDims  Volume size in voxels, [w, h, d].
 * @param deviceLimit `maxTextureDimension3D` reported by the GPU device.
 * @param haloSize    Per-axis halo width. Default [1,1,1] — the minimum for
 *                    seam-free trilinear sampling. Use [0,0,0] when the
 *                    caller will sample with nearest-neighbour only.
 */
export function chunkVolume(
  volumeDims: Vec3i,
  deviceLimit: number,
  haloSize: Vec3i = [1, 1, 1],
): ChunkPlan {
  checkChunkArgs('chunkVolume', volumeDims, deviceLimit, haloSize)
  const stride: Vec3i = [0, 0, 0]
  const gridDims: Vec3i = [1, 1, 1]
  for (let a = 0; a < 3; a++) {
    if (volumeDims[a] <= deviceLimit) {
      // Whole axis fits in one chunk — no halo needed since there's no neighbour.
      stride[a] = volumeDims[a]
      gridDims[a] = 1
    } else {
      stride[a] = deviceLimit - 2 * haloSize[a]
      gridDims[a] = Math.ceil(volumeDims[a] / stride[a])
    }
  }
  return emitChunks(
    'chunkVolume',
    volumeDims,
    gridDims,
    stride,
    deviceLimit,
    haloSize,
  )
}

/**
 * Build a chunk plan with an explicit grid size.
 *
 * This is useful for visualization modes that want stable semantic cells
 * (for example a 3x3x3 exploded view) even when the source volume would
 * otherwise fit in one texture. Each axis is partitioned into `gridDims[a]`
 * non-empty chunks using a constant ceil stride so `floor(voxel / stride)` stays
 * well-defined.
 */
export function chunkVolumeGrid(
  volumeDims: Vec3i,
  gridDims: Vec3i,
  deviceLimit: number,
  haloSize: Vec3i = [1, 1, 1],
): ChunkPlan {
  checkChunkArgs('chunkVolumeGrid', volumeDims, deviceLimit, haloSize)
  const stride: Vec3i = [0, 0, 0]
  for (let a = 0; a < 3; a++) {
    if (!Number.isInteger(gridDims[a]) || gridDims[a] < 1) {
      throw new Error(
        `chunkVolumeGrid: gridDims[${a}] must be a positive integer (got ${gridDims[a]})`,
      )
    }
    if (gridDims[a] > volumeDims[a]) {
      throw new Error(
        `chunkVolumeGrid: gridDims[${a}] (${gridDims[a]}) cannot exceed ` +
          `volumeDims[${a}] (${volumeDims[a]})`,
      )
    }
    stride[a] = Math.ceil(volumeDims[a] / gridDims[a])
  }
  return emitChunks(
    'chunkVolumeGrid',
    volumeDims,
    gridDims,
    stride,
    deviceLimit,
    haloSize,
  )
}

function checkChunkArgs(
  fn: string,
  volumeDims: Vec3i,
  deviceLimit: number,
  haloSize: Vec3i,
): void {
  if (deviceLimit < 1)
    throw new Error(`${fn}: deviceLimit must be >= 1 (got ${deviceLimit})`)
  for (let a = 0; a < 3; a++) {
    if (volumeDims[a] < 1) {
      throw new Error(
        `${fn}: volumeDims[${a}] must be >= 1 (got ${volumeDims[a]})`,
      )
    }
    if (haloSize[a] < 0)
      throw new Error(`${fn}: haloSize[${a}] must be >= 0 (got ${haloSize[a]})`)
    if (deviceLimit < 2 * haloSize[a] + 1) {
      throw new Error(
        `${fn}: deviceLimit (${deviceLimit}) too small for halo ` +
          `${haloSize[a]} on axis ${a}; need at least ${2 * haloSize[a] + 1}`,
      )
    }
  }
}

// The chunks of a `gridDims` grid at `stride`. Halo only on faces that have a
// neighbour in that axis direction: single-chunk axes get none.
function emitChunks(
  fn: string,
  volumeDims: Vec3i,
  gridDims: Vec3i,
  stride: Vec3i,
  deviceLimit: number,
  haloSize: Vec3i,
): ChunkPlan {
  const chunks: VolumeChunkDesc[] = []
  for (let cz = 0; cz < gridDims[2]; cz++) {
    for (let cy = 0; cy < gridDims[1]; cy++) {
      for (let cx = 0; cx < gridDims[0]; cx++) {
        const gridIndex: Vec3i = [cx, cy, cz]
        const voxelOrigin: Vec3i = [0, 0, 0]
        const voxelDims: Vec3i = [0, 0, 0]
        const haloLow: Vec3i = [0, 0, 0]
        const haloHigh: Vec3i = [0, 0, 0]
        const texOrigin: Vec3i = [0, 0, 0]
        const texDims: Vec3i = [0, 0, 0]
        for (let a = 0; a < 3; a++) {
          const idx = gridIndex[a]
          const origin = idx * stride[a]
          const dataEnd = Math.min(origin + stride[a], volumeDims[a])
          const data = dataEnd - origin
          const hLow = idx === 0 ? 0 : haloSize[a]
          const hHigh = idx === gridDims[a] - 1 ? 0 : haloSize[a]
          voxelOrigin[a] = origin
          voxelDims[a] = data
          haloLow[a] = hLow
          haloHigh[a] = hHigh
          texOrigin[a] = origin - hLow
          texDims[a] = data + hLow + hHigh
          if (data < 1)
            throw new Error(`${fn}: gridDims[${a}] produced an empty chunk`)
          if (texDims[a] > deviceLimit) {
            throw new Error(
              `${fn}: chunk texture dim ${texDims[a]} on axis ${a} ` +
                `exceeds deviceLimit ${deviceLimit}`,
            )
          }
        }
        chunks.push({
          voxelOrigin,
          voxelDims,
          haloLow,
          haloHigh,
          texDims,
          texOrigin,
          gridIndex,
        })
      }
    }
  }
  return { gridDims, stride, chunks, volumeDims, deviceLimit, haloSize }
}

/**
 * Minimum per-face halo a brick needs for TRICUBIC B-spline reconstruction.
 *
 * `sampleTricubic` reads texels `floor(x) - 1 .. floor(x) + 2`. At the face
 * face sample (`x = haloLow - 0.5`, where `chunkTexCoord` can land) that reaches `haloLow - 2`, so two voxels
 * of neighbour data are required. Measured on chris_t1 with a 48-voxel brick:
 * halo 1 leaves up to 0.42% of the intensity range of clamp-to-edge error in a
 * half-voxel sheet on every internal face (1.8% on a binary worst case); halo 2
 * reproduces the whole-volume reconstruction exactly.
 */
export const CUBIC_MIN_HALO = 2

/**
 * Linear downsample factor of a brick's source pyramid level relative to the
 * common (finest) grid — the geometric mean of the three per-axis ratios, so a
 * pyramid that decimates anisotropically still yields one scalar.
 *
 * 1 for the finest level, for single-level plans (no `levelDims`), and for
 * non-chunked draws. Consumers use it to compensate the brightness a coarse
 * brick loses in the ray-march: averaging voxels destroys the correlation
 * between a sample's colour and its opacity, and front-to-back compositing
 * weights colour by opacity, so a downsampled brick integrates darker than the
 * fine data it stands in for. See `lodGammaExponent`.
 */
export function chunkLodDownsample(
  plan: ChunkPlan,
  desc: VolumeChunkDesc,
): number {
  const level = desc.sourceLevel ?? 0
  if (level === 0 || !plan.levelDims) return 1
  const dims = plan.levelDims[level]
  if (!dims) return 1
  return dimsDownsample(plan.volumeDims, dims)
}

/**
 * `chunkLodDownsample` for data whose dims are known directly rather than via a
 * plan level — the coarse floor, which is its own whole-volume texture and is
 * not a member of `plan.chunks`.
 *
 * The floor is typically the COARSEST data on screen, so leaving it
 * uncompensated puts the largest brightness step in the scene exactly at the
 * boundary of the resident fine region, which is where it is most visible.
 */
export function dimsDownsample(volumeDims: Vec3i, dataDims: Vec3i): number {
  let product = 1
  for (let a = 0; a < 3; a++) {
    const ratio = volumeDims[a] / dataDims[a]
    if (!Number.isFinite(ratio) || ratio <= 0) return 1
    product *= ratio
  }
  const k = Math.cbrt(product)
  return Number.isFinite(k) && k > 1 ? k : 1
}

/**
 * True when every brick in `plan` carries enough halo for a reconstruction
 * kernel that reaches `minHalo` voxels past a face, so no sample inside a
 * brick's owned region reads fabricated (clamp-to-edge) data at an INTERNAL
 * boundary. A face that lies on the level's own boundary is always fine: there
 * is no neighbour data, and the brick's clamp reproduces the whole-volume
 * clamp exactly.
 */
export function planSupportsHalo(plan: ChunkPlan, minHalo: number): boolean {
  for (const c of plan.chunks) {
    const dims = plan.levelDims?.[c.sourceLevel ?? 0] ?? plan.volumeDims
    for (let a = 0; a < 3; a++) {
      // Low face: the kernel needs level voxels down to `dataOrigin - minHalo`,
      // clamped at 0. They are all present iff the texture starts at or before
      // that, which is either a full halo or the level boundary itself.
      if (c.texOrigin[a] > 0 && c.haloLow[a] < minHalo) return false
      // High face: mirror image.
      const texEnd = c.texOrigin[a] + c.texDims[a]
      if (texEnd < dims[a] && c.haloHigh[a] < minHalo) return false
    }
  }
  return true
}

/** True when `plan`'s bricks can be tricubic-sampled without seaming. */
export function planSupportsCubic(plan: ChunkPlan): boolean {
  return planSupportsHalo(plan, CUBIC_MIN_HALO)
}

/** Last reported cubic safety per volume, so a re-plan only warns on a change. */
const cubicWarned = new Map<string, boolean>()

/**
 * Warn once (per volume, per transition) when the tricubic filter is on but the
 * volume's chunk plan cannot support it, so the renderer's silent fallback to
 * trilinear is visible in the log rather than mistaken for a broken filter.
 * Shared by both backends so the message and the trigger cannot drift apart.
 */
export function warnIfCubicUnsafe(
  volumeName: string,
  cubicSafe: boolean,
  cubicRequested: boolean,
): void {
  if (cubicSafe) {
    cubicWarned.delete(volumeName)
    return
  }
  if (!cubicRequested || cubicWarned.get(volumeName)) return
  cubicWarned.set(volumeName, true)
  log.warn(
    `Volume ${volumeName}: cubic interpolation is disabled for its streamed ` +
      `chunks. The chunk plan carries less than ${CUBIC_MIN_HALO} voxels of ` +
      `halo on at least one internal brick face, and the cubic kernel reads ` +
      `${CUBIC_MIN_HALO} voxels past a face, so it would reconstruct from ` +
      `clamp-to-edge data and seam. Re-plan with halo >= ${CUBIC_MIN_HALO} ` +
      `(NVChunkedVolume does this automatically) to enable it.`,
  )
}

/**
 * True when a volume of the given dims needs to be chunked (any axis
 * exceeds the device limit). Cheap pre-check before calling `chunkVolume`.
 */
export function needsChunking(volumeDims: Vec3i, deviceLimit: number): boolean {
  return (
    volumeDims[0] > deviceLimit ||
    volumeDims[1] > deviceLimit ||
    volumeDims[2] > deviceLimit
  )
}

/**
 * `deviceLimit`, halved until a brick of `volumeDims` fits `maxBytes` as RGBA8.
 * A volume can pass the per-axis limit and still exceed what one texture may
 * allocate.
 */
export function chunkLimitForBytes(
  volumeDims: Vec3i,
  deviceLimit: number,
  maxBytes: number,
): number {
  const [x, y, z] = volumeDims
  let limit = deviceLimit
  while (
    Math.min(x, limit) * Math.min(y, limit) * Math.min(z, limit) * 4 >
    maxBytes
  )
    limit >>= 1
  return limit
}

/**
 * Indices of the chunks a single axis-aligned slice plane crosses.
 *
 * A slice plane is perpendicular to one volume axis (`sliceAxis`: 0=x, 1=y,
 * 2=z) at fractional position `sliceFrac` in [0,1]. The plane intersects
 * exactly one layer of chunks along that axis; this returns every chunk in
 * that layer (the full in-plane grid), in `plan.chunks` order.
 */
export function chunksCrossingSlice(
  plan: ChunkPlan,
  sliceAxis: number,
  sliceFrac: number,
): number[] {
  const a = sliceAxis
  // Convert the [0,1] slice fraction to a voxel coordinate, then keep only the
  // bricks whose DATA extent (halo excluded) spans it along the slice axis. This
  // works for both grid plans (a brick's extent === its layer) AND multi-LOD
  // plans, whose degenerate gridDims=[1,1,1]/gridIndex=[0,0,0] made the old
  // layer-based test return every brick (no depth culling -> heavy over-stream).
  const voxel = sliceFrac * plan.volumeDims[a]
  const clamped = Math.max(0, Math.min(plan.volumeDims[a] - 1e-3, voxel))
  const out: number[] = []
  for (let i = 0; i < plan.chunks.length; i++) {
    const c = plan.chunks[i]
    const lo = c.voxelOrigin[a]
    const hi = lo + c.voxelDims[a]
    if (clamped >= lo && clamped < hi) out.push(i)
  }
  return out
}

/**
 * Where a brick's OWNED region sits inside its own texture, as a fraction of
 * that texture: `origin` is the low corner, `size` the extent, per axis.
 *
 * The owned region is the brick's COMMON-grid box (`voxelOrigin`/`voxelDims`,
 * which fixes where the brick sits in the world) expressed in the brick's own
 * LEVEL grid. For a single-level plan the two grids coincide, so this is just
 * the halo-inset data box.
 *
 * For a multi-LOD brick they do NOT coincide. `emitBrick` snaps the fetch box
 * out to whole LEVEL voxels, so the fetched data covers up to one level voxel
 * more than the brick owns on each face; at level 4 of the hoa_heart pyramid
 * one level voxel is 16 common voxels. Treating the fetched box as the owned
 * box shifts and stretches the brick's content (measured up to 8.7 common
 * voxels of offset and 23.7 of stretch on that pyramid), and because
 * neighbouring bricks snap independently, their shared face carries a content
 * discontinuity: a seam that no brightness compensation can remove, because it
 * is geometric. Mapping the TRUE owned box makes two neighbours evaluate the
 * same level coordinate at their shared face, so the content lines up.
 *
 * Both backends reach it through `chunkSampleTransform`, so they cannot drift
 * apart.
 */
export function chunkOwnedTexBox(
  plan: ChunkPlan,
  desc: VolumeChunkDesc,
): { origin: Vec3f; size: Vec3f } {
  const level = desc.sourceLevel ?? 0
  const levelDims = level === 0 ? undefined : plan.levelDims?.[level]
  const origin: Vec3f = [0, 0, 0]
  const size: Vec3f = [0, 0, 0]
  for (let a = 0; a < 3; a++) {
    const tex = desc.texDims[a]
    if (!levelDims) {
      // Grids coincide: the owned box IS the halo-inset data box. Derived from
      // the halos rather than voxelDims so a texture truncated by the device
      // limit keeps the exact value it had before this helper existed.
      origin[a] = desc.haloLow[a] / tex
      size[a] = (tex - desc.haloLow[a] - desc.haloHigh[a]) / tex
      continue
    }
    const scale = levelDims[a] / plan.volumeDims[a]
    // Common voxel coords -> level voxel coords -> texture-local voxel coords.
    const lo = desc.voxelOrigin[a] * scale - desc.texOrigin[a]
    const hi =
      (desc.voxelOrigin[a] + desc.voxelDims[a]) * scale - desc.texOrigin[a]
    // Clamp for a texture the device limit truncated: the tail of the owned box
    // was never uploaded, so sampling it would read past the texture.
    const loTex = Math.max(0, Math.min(tex, lo))
    const hiTex = Math.max(loTex, Math.min(tex, hi))
    origin[a] = loTex / tex
    size[a] = (hiTex - loTex) / tex
  }
  return { origin, size }
}

/**
 * Sampling transform for one chunk: maps a position in the full-volume [0,1]
 * cube to a sample coordinate in the chunk's local texture (halo included).
 *
 * `subOrigin`/`subSize` describe the chunk's data region as a sub-cube of the
 * full-volume [0,1] cube. `dataOrigin`/`dataSize` describe that same data
 * region inside the chunk's own texture (skipping the halo). A sampler does:
 *   local = (p - subOrigin) / subSize * dataSize + dataOrigin
 * Non-chunked volumes use the identity transform (subOrigin 0, subSize 1,
 * dataOrigin 0, dataSize 1).
 */
export interface ChunkSampleTransform {
  /** Chunk data-region origin in the full-volume [0,1] cube. */
  subOrigin: Vec3f
  /** Chunk data-region size in the full-volume [0,1] cube. */
  subSize: Vec3f
  /** Halo offset in the chunk's local texture (skips low-side halo). */
  dataOrigin: Vec3f
  /** Data extent in the chunk's local texture (excludes halo on both sides). */
  dataSize: Vec3f
  /** Full volume voxel dims (texture-size-independent sub-voxel math). */
  volumeDims: Vec3f
  /** Full-volume voxel dims at this brick's source pyramid level (for ray-march step density). */
  rayStepTexVox: Vec3f
  /**
   * Linear downsample factor of this chunk's source pyramid level relative to
   * the finest grid (see `chunkLodDownsample`). 1 for the identity transform
   * and for every single-level plan; consumers use it to compensate the
   * brightness a coarse brick loses.
   */
  lodDownsample: number
  /** False when this brick's halo is too thin for tricubic reconstruction. */
  cubicSafe?: boolean
}

/**
 * A brick's whole texture (halo included) as a fraction of the volume. Divides
 * by the dims of the brick's own level, which `texOrigin`/`texDims` count in.
 */
export function chunkTexBox(
  plan: ChunkPlan,
  desc: VolumeChunkDesc,
): { scale: Vec3f; offset: Vec3f } {
  const [dx, dy, dz] =
    plan.levelDims?.[desc.sourceLevel ?? 0] ?? plan.volumeDims
  const [tx, ty, tz] = desc.texDims
  const [ox, oy, oz] = desc.texOrigin
  return {
    scale: [tx / dx, ty / dy, tz / dz],
    offset: [ox / dx, oy / dy, oz / dz],
  }
}

/** Build the sampling transform for a single chunk of a plan. */
export function chunkSampleTransform(
  plan: ChunkPlan,
  chunkIndex: number,
): ChunkSampleTransform {
  const desc = plan.chunks[chunkIndex]
  const [vx, vy, vz] = plan.volumeDims
  const rayStep = plan.levelDims?.[desc.sourceLevel ?? 0] ?? plan.volumeDims
  // The chunk's OWNED box inside its own texture — not the fetched box, which
  // a multi-LOD brick snaps out to whole level voxels. See `chunkOwnedTexBox`.
  const owned = chunkOwnedTexBox(plan, desc)
  return {
    subOrigin: [
      desc.voxelOrigin[0] / vx,
      desc.voxelOrigin[1] / vy,
      desc.voxelOrigin[2] / vz,
    ],
    subSize: [
      desc.voxelDims[0] / vx,
      desc.voxelDims[1] / vy,
      desc.voxelDims[2] / vz,
    ],
    dataOrigin: owned.origin,
    dataSize: owned.size,
    volumeDims: [vx, vy, vz],
    rayStepTexVox: [rayStep[0], rayStep[1], rayStep[2]],
    lodDownsample: chunkLodDownsample(plan, desc),
  }
}

/** Identity sampling transform — for non-chunked single-texture volumes. */
export function identityChunkSampleTransform(
  volumeDims: Vec3f,
): ChunkSampleTransform {
  return {
    subOrigin: [0, 0, 0],
    subSize: [1, 1, 1],
    dataOrigin: [0, 0, 0],
    dataSize: [1, 1, 1],
    volumeDims,
    rayStepTexVox: [volumeDims[0], volumeDims[1], volumeDims[2]],
    lodDownsample: 1,
  }
}

/**
 * Stable identity of a chunk's fetched content + placement: two chunks with the
 * same key cover the same source-level region and draw into the same world
 * sub-cube, so a resident GPU texture for one can be reused for the other.
 */
function chunkContentKey(d: VolumeChunkDesc): string {
  return (
    `${d.sourceLevel ?? 0}|${d.voxelOrigin.join(',')}|${d.voxelDims.join(',')}` +
    `|${d.texOrigin.join(',')}|${d.texDims.join(',')}`
  )
}

/**
 * Map each chunk of `oldPlan` to the index of the content-identical chunk in
 * `newPlan` (by `chunkContentKey`), for chunks that exist in both. Used to carry
 * resident GPU textures across an in-place plan swap (multi-LOD refocus): bricks
 * unchanged between the two plans keep their texture; the rest are streamed.
 */
export function matchChunksByContent(
  oldPlan: ChunkPlan,
  newPlan: ChunkPlan,
): Map<number, number> {
  const newByKey = new Map<string, number>()
  for (let i = 0; i < newPlan.chunks.length; i++) {
    newByKey.set(chunkContentKey(newPlan.chunks[i]), i)
  }
  const oldToNew = new Map<number, number>()
  for (let i = 0; i < oldPlan.chunks.length; i++) {
    const ni = newByKey.get(chunkContentKey(oldPlan.chunks[i]))
    if (ni !== undefined) oldToNew.set(i, ni)
  }
  return oldToNew
}

/**
 * The GPU bricks a plan swap keeps: the content matches, minus bricks uploaded
 * lit when the new plan is unlit and would no longer fit `budgetBytes` with
 * them. An unlit plan budgets 4 B/voxel, a lit brick still holds its 8 B
 * gradient, and nothing re-streams it in that direction. Lit bricks that fit
 * (an unchanged plan, say) stay, so the swap does not re-stream them for
 * nothing. Returns a new map.
 */
export function chunksToKeepResident(
  oldToNew: ReadonlyMap<number, number>,
  unlit: boolean,
  hasGradient: (oldIndex: number) => boolean | undefined,
  newPlan: ChunkPlan,
  budgetBytes: number,
): Map<number, number> {
  const keep = new Map(oldToNew)
  if (!unlit) return keep
  const litNew = new Set<number>()
  for (const [oi, ni] of oldToNew) if (hasGradient(oi)) litNew.add(ni)
  let bytes = 0
  for (let i = 0; i < newPlan.chunks.length; i++)
    bytes += residentBytesForChunkDesc(newPlan.chunks[i], litNew.has(i))
  if (bytes <= budgetBytes) return keep
  for (const ci of oldToNew.keys()) if (hasGradient(ci)) keep.delete(ci)
  return keep
}

/**
 * An axis-aligned box in COMMON (finest, level-0) voxel coordinates. `min` is
 * inclusive and `max` exclusive, so a one-voxel-thin slab at depth z is
 * `{ min: [0, 0, z], max: [w, h, z + 1] }` (any positive thickness works: a
 * brick intersects when its box overlaps the half-open interval `[min, max)`).
 */
export interface MultiLodBounds {
  /** Inclusive lower corner in common-grid voxels. */
  min: Vec3f
  /** Exclusive upper corner in common-grid voxels. */
  max: Vec3f
}

/** A focused region of interest, in COMMON (finest, level-0) voxel coordinates. */
export interface MultiLodFocus {
  /** Focus centre in common-grid voxels. */
  center: Vec3f
  /**
   * Focus radius in common-grid voxels: a scalar for an isotropic ball, or a
   * per-axis `[rx, ry, rz]` for an ellipsoid. Bricks whose region lies within
   * the shape render at the finest level; each further doubling of distance
   * (measured with each axis normalised by its own radius) steps one pyramid
   * level coarser. A scalar behaves exactly like `[r, r, r]`, fallback
   * included. A per-axis
   * radius matches an anisotropic field of view — a long thin volume or a
   * slab — where a single scalar either wastes bricks on the short axes or
   * starves the long one. Non-positive vector components fall back to the
   * largest positive component (or 1 when none is), so a degenerate axis
   * widens to the dominant one instead of disabling refinement.
   */
  radius: number | Vec3f
  /**
   * Regions that must be covered by ONE uniform pyramid level. After the octree
   * pass every brick intersecting any bound is subdivided until nothing coarser
   * than the current level floor remains inside it, so a visible slice never
   * shows a seam between two resolutions. The budget pass keeps re-applying
   * this on each candidate: it may raise the floor (coarsening the bounds
   * uniformly) but never mixes levels inside them. The 2:1 balance is not
   * re-enforced across a bound's faces (that would re-refine every neighbour
   * of a thin slab), so LOD steps there may exceed one level. Omit for the
   * plain distance-driven octree.
   */
  reserveBounds?: MultiLodBounds[]
  /**
   * An un-biased focus (common-grid voxels) whose brick is refined to the
   * finest level in force regardless of `radius` or `detail`, so the point
   * under the crosshair always has a finest-detail brick. "In force" is
   * `minLevel`, or the level floor once the budget pass has raised it: the
   * floor is a hard cap, so this never re-introduces a finer brick into a
   * uniformly coarsened plan. Lets `center` stay biased off cell boundaries
   * (see `focusCenterBiased`) to keep the distance-driven subdivision stable.
   * Only used when `reserveBounds` is empty; omit to keep the plan purely
   * distance-driven.
   */
  reserveCenter?: Vec3f
}

let multiLodBuilds = 0
/** @internal Octree builds `chunkVolumeMultiLOD` has run, for planner tests. */
export const multiLodBuildCount = (): number => multiLodBuilds

export interface MultiLodOptions {
  /**
   * Target brick texture edge, in the brick's OWN level voxels. A level-ℓ brick
   * covers `cellEdge · (commonDims/levelDims[ℓ])` common voxels, so coarser
   * bricks are physically larger but keep a bounded texture. Default 128.
   */
  cellEdge?: number
  /** Per-axis halo, in the brick's own level voxels. Default [1,1,1]. */
  haloSize?: Vec3i
  /** Coarsest level to use. Default `levelDims.length - 1`. */
  maxLevel?: number
  /**
   * Finest level to use (a max-detail cap): no brick renders finer than this,
   * even at the focus. Default 0 (the finest level). The common reference grid
   * stays level 0, so geometry is unchanged — only the texture detail is capped.
   */
  minLevel?: number
  /**
   * GPU byte budget for the resident brick set, priced at `bytesPerVoxel` over
   * each brick's padded texture. When the assignment exceeds it, a global level
   * floor is raised (coarsening the whole volume uniformly) until it fits.
   * Omit/0 to skip budgeting.
   */
  budgetBytes?: number
  /**
   * GPU bytes per padded texture voxel: 8 for rgba + gradient (lit), 4 for an
   * unlit volume, which holds no full-size gradient (`residentBytesForChunkDesc`).
   * Default 8.
   */
  bytesPerVoxel?: number
  /**
   * Scale-relative detail factor controlling LOD falloff. A cell refines while
   * its distance-beyond-`radius` is below `detail · cellSize`, so the level
   * changes by ~1 per cell step. Values >= ~1 keep the octree 2:1 balanced
   * (face-adjacent bricks differ by at most one level => smooth LOD transitions);
   * larger widens the finest core. Default 1. The budget pass only lowers it.
   */
  detail?: number
  /**
   * Maximum number of bricks. The budget pass coarsens (shrinks `detail`, then
   * raises the level floor) until the plan fits, so the renderer's per-tile chunk
   * limit is never exceeded. Omit/0 for no cap.
   */
  maxBricks?: number
  /**
   * EXACT uniform lattice: tile the volume into `gridDims[a]` bricks per axis,
   * every one drawn from `minLevel`. Pins the brick COUNT (which otherwise falls
   * out of `cellEdge` and the pyramid), so a caller can ask for "4 blocks" and
   * get 4. Bypasses the octree entirely: `focus`, `radius`, `detail`,
   * `budgetBytes` and `maxBricks` are all unused. An axis is silently GROWN when
   * its brick would not fit `deviceLimit` (fewer bricks means bigger ones, and a
   * brick over the texture limit would be clamped and sample squashed), so read
   * the plan's own `gridDims` back for what was actually built.
   */
  gridDims?: Vec3i
  /** Plan only what displayed 2D slices sample; replaces the octree options. */
  slices?: SlicesPlan
}

/** One displayed 2D slice, as a brick request, in common-grid voxels. */
export interface SliceView {
  /** A point on the plane inside the volume. */
  point: Vec3f
  /** Unit, largest component positive: a face plane takes the brick above. */
  normal: Vec3f
  /** Box around the visible footprint. */
  min: Vec3f
  max: Vec3f
  /** Coarsest level that still gives one level voxel per device pixel. */
  level: number
}

/**
 * The `slices` placement (see {@link BudgetPlan.placement}). No brick is
 * planned at or above `floorLevel`; visible bricks get `1 - precacheFraction`
 * of each budget, coarsening every view a level at a time until they fit.
 */
export interface SlicesPlan {
  views: SliceView[]
  floorLevel: number
  precacheFraction: number
  /** The crosshair, common-grid voxels: prefetch nearest it goes first. */
  focus: Vec3f
}

/**
 * Build a Neuroglancer-style per-brick multi-resolution chunk plan.
 *
 * Partitions the whole volume into an octree of non-overlapping bricks: bricks
 * near `focus` are subdivided down to the finest level, bricks further away are
 * emitted at progressively coarser pyramid levels (and are physically larger, so
 * the brick count and per-brick texture stay bounded — unlike a uniform lattice
 * over the finest grid). All bricks composite into the same world cube; the
 * renderer draws each sampling its own level texture (see the coordinate split
 * on `VolumeChunkDesc.sourceLevel`).
 *
 * `levelDims[0]` is the COMMON reference grid (finest level actually used) and
 * becomes `plan.volumeDims`. `levelDims[ℓ]` is the full-volume voxel dims of
 * pyramid level ℓ (densest first). Levels need not be exact powers of two; the
 * common→level mapping rounds per axis.
 */
export function chunkVolumeMultiLOD(
  levelDims: Vec3i[],
  focus: MultiLodFocus,
  deviceLimit: number,
  options: MultiLodOptions = {},
): ChunkPlan {
  if (levelDims.length < 1) {
    throw new Error('chunkVolumeMultiLOD: need at least one level')
  }
  const commonDims = levelDims[0]
  const maxLevel = Math.min(
    options.maxLevel ?? levelDims.length - 1,
    levelDims.length - 1,
  )
  const minLevel = Math.min(
    Math.max(0, Math.floor(options.minLevel ?? 0)),
    maxLevel,
  )
  const halo = options.haloSize ?? [1, 1, 1]
  const maxHalo = Math.max(halo[0], halo[1], halo[2])
  // A brick's texture is data + 2*halo voxels and must fit the device limit, so
  // a cell holds at most (deviceLimit - 2*halo) source voxels. Clamp cellEdge to
  // that ceiling: a larger value would let emitBrick clamp texDims while the data
  // extent stayed larger (squashed/clipped sampling).
  const cellEdge = Math.min(
    Math.max(8, Math.floor(options.cellEdge ?? 128)),
    Math.max(1, deviceLimit - 2 * maxHalo),
  )
  // Root the octree at the finest level whose volume still fits one cell:
  // splits only halve, so a smaller root caps every brick at its size (a
  // 5 x 8 x 6 top level planned tens of thousands of bricks), and a larger one
  // tiles unequal roots that balancing inflates. Coarser levels remain budget
  // floors.
  let rootLevel = maxLevel
  while (
    rootLevel > minLevel &&
    Math.max(...levelDims[rootLevel - 1]) <= cellEdge
  )
    rootLevel--
  // Per-axis focus radius; a scalar stays isotropic (`[r, r, r]`). Vector
  // components that are zero/negative fall back to the largest positive
  // component (or 1), so a degenerate axis widens to the dominant one rather
  // than making every distance on that axis effectively infinite. A
  // non-positive scalar takes the same fallback (1), so `r` and `[r, r, r]`
  // normalise identically for every value, not just positive ones.
  const radiusVec: Vec3f = (() => {
    const r = focus.radius
    if (typeof r === 'number') {
      const v = Math.max(1e-3, r > 0 ? r : 1)
      return [v, v, v]
    }
    const maxComp = Math.max(r[0], r[1], r[2])
    const fallback = maxComp > 0 ? maxComp : 1
    return [
      Math.max(1e-3, r[0] > 0 ? r[0] : fallback),
      Math.max(1e-3, r[1] > 0 ? r[1] : fallback),
      Math.max(1e-3, r[2] > 0 ? r[2] : fallback),
    ]
  })()
  // Reference radius for the `beyond` test below: distances are measured in a
  // space where each axis is scaled by `radius / radiusVec[a]`, so the finest
  // core is the ellipsoid with semi-axes `radiusVec` and, along the largest
  // axis, the falloff is identical to the scalar case. For a scalar radius
  // every scale factor is exactly 1 and the plan is bit-identical to before.
  const radius = Math.max(radiusVec[0], radiusVec[1], radiusVec[2])
  // Scale-relative detail factor. A cell refines while `beyond < BASE_DETAIL *
  // cellSize`; >= ~1 keeps the octree 2:1 balanced (one level change per cell).
  // Larger = wider finest core (more bricks); the budget pass only shrinks it.
  const BASE_DETAIL = options.detail ?? 1

  // Refinement is SCALE-RELATIVE: a cell is subdivided while its nearest distance
  // to the focus is small RELATIVE TO ITS OWN SIZE (`detail` * cell extent).
  // Because the threshold scales with the cell, the level changes by ~1 per cell
  // step, so face-adjacent bricks differ by at most one level — a 2:1 balanced
  // octree with smooth LOD transitions (no fine-next-to-very-coarse walls). The
  // `radius` adds an absolute finest core regardless of `detail`. `detail` is
  // lowered by the budget pass (cells must be closer to refine -> coarser overall)
  // before the level floor is raised as a last resort.
  const cellExtent = (sizeC: Vec3i): number =>
    Math.max(sizeC[0], sizeC[1], sizeC[2])

  // Nearest common-voxel distance from the focus centre to an axis-aligned
  // box, with each axis normalised by its radius (scaled to the reference
  // `radius`, so the value stays comparable to `radius` and `cellExtent`).
  // Iso-distance shells are ellipsoids matching the per-axis radius; for a
  // scalar radius the scale factors are exactly 1 (bit-identical Euclidean).
  const distanceToBox = (originC: Vec3i, sizeC: Vec3i): number => {
    let sq = 0
    for (let a = 0; a < 3; a++) {
      const lo = originC[a]
      const hi = originC[a] + sizeC[a]
      const c = focus.center[a]
      const outside =
        (c < lo ? lo - c : c > hi ? c - hi : 0) * (radius / radiusVec[a])
      sq += outside * outside
    }
    return Math.sqrt(sq)
  }

  // Map a common-grid span [originC, originC+sizeC] into level ℓ's grid and emit
  // a brick: world placement stays common-grid (voxelOrigin/voxelDims), the
  // texture/halo/fetch fields are level-grid.
  // Largest texture extent (data + halo faces, as `emitBrick` computes it) of
  // the cells `stride` wide cut from common span [lo, lo + size) on axis `a`.
  const axisNeed = (
    a: number,
    level: number,
    lo: number,
    size: number,
    stride: number,
  ): number => {
    const ld = levelDims[level]
    const scale = ld[a] / commonDims[a]
    let need = 0
    for (let start = 0; start < size; start += stride) {
      const loL = Math.max(0, Math.floor((lo + start) * scale))
      const end = lo + Math.min(size, start + stride)
      const hiL = Math.min(ld[a], Math.ceil(end * scale))
      const dataL = Math.max(1, hiL - loL)
      const hLow = loL > 0 ? halo[a] : 0
      const hHigh = loL + dataL < ld[a] ? halo[a] : 0
      need = Math.max(need, dataL + hLow + hHigh)
    }
    return need
  }

  const emitBrick = (
    originC: Vec3i,
    sizeC: Vec3i,
    level: number,
    chunks: VolumeChunkDesc[],
  ): void => {
    const ld = levelDims[level]
    const texOrigin: Vec3i = [0, 0, 0]
    const texDims: Vec3i = [0, 0, 0]
    const haloLow: Vec3i = [0, 0, 0]
    const haloHigh: Vec3i = [0, 0, 0]
    for (let a = 0; a < 3; a++) {
      const scale = ld[a] / commonDims[a]
      const loL = Math.max(0, Math.floor(originC[a] * scale))
      const hiL = Math.min(ld[a], Math.ceil((originC[a] + sizeC[a]) * scale))
      const dataL = Math.max(1, hiL - loL)
      const hLow = loL > 0 ? halo[a] : 0
      const hHigh = loL + dataL < ld[a] ? halo[a] : 0
      texOrigin[a] = loL - hLow
      texDims[a] = Math.min(deviceLimit, dataL + hLow + hHigh)
      haloLow[a] = hLow
      haloHigh[a] = Math.max(0, texDims[a] - dataL - hLow)
    }
    chunks.push({
      voxelOrigin: [originC[0], originC[1], originC[2]],
      voxelDims: [sizeC[0], sizeC[1], sizeC[2]],
      haloLow,
      haloHigh,
      texDims,
      texOrigin,
      gridIndex: [0, 0, 0],
      sourceLevel: level,
    })
  }

  // An EXACT uniform lattice, when the caller pinned one. `gridDims` replaces
  // the octree outright: every brick is drawn from `minLevel`, so the plan is
  // one regular grid whose brick COUNT is the caller's rather than a value that
  // falls out of `cellEdge` and the pyramid. That is what a lattice you pick
  // bricks out of needs -- see `apps/demo-ext-tile/vox.block.pick.zarr.html`, whose block
  // control asks for 4 / 9 / 16 blocks directly. The budget/`maxBricks` passes
  // are skipped (they coarsen by refining less, and there is nothing here to
  // refine); the brick count is small and each brick is bounded by `deviceLimit`,
  // so the plan's bytes are bounded by `count * deviceLimit^3 * 8`.
  if (options.gridDims) {
    const grid: Vec3i = [1, 1, 1]
    const stride: Vec3i = [1, 1, 1]
    for (let a = 0; a < 3; a++) {
      const asked = Math.floor(options.gridDims[a])
      // One brick per axis at least, and never more cells than the LEVEL has
      // voxels (an empty brick has nothing to fetch).
      let count = Math.min(
        Math.max(1, Number.isFinite(asked) ? asked : 1),
        levelDims[minLevel][a],
      )
      // A brick's texture is data + 2*halo and `emitBrick` CLAMPS texDims to the
      // device limit, which would squash the sampling rather than fail loudly.
      // When the asked-for lattice cannot fit, more cells is the only direction
      // that keeps every brick correct, so grow this axis until it does.
      while (
        count < levelDims[minLevel][a] &&
        axisNeed(
          a,
          minLevel,
          0,
          commonDims[a],
          Math.ceil(commonDims[a] / count),
        ) > deviceLimit
      ) {
        count++
      }
      grid[a] = count
      stride[a] = Math.ceil(commonDims[a] / grid[a])
      // A ceil stride can leave the last cells empty (e.g. 10 voxels in 4 cells
      // strides by 3 and fills only 4); drop them so the `floor(voxel / stride)` index
      // still lands on a real brick.
      grid[a] = Math.ceil(commonDims[a] / stride[a])
    }
    const chunks: VolumeChunkDesc[] = []
    for (let cz = 0; cz < grid[2]; cz++) {
      for (let cy = 0; cy < grid[1]; cy++) {
        for (let cx = 0; cx < grid[0]; cx++) {
          const index: Vec3i = [cx, cy, cz]
          const originC: Vec3i = [0, 0, 0]
          const sizeC: Vec3i = [0, 0, 0]
          for (let a = 0; a < 3; a++) {
            originC[a] = index[a] * stride[a]
            sizeC[a] = Math.min(stride[a], commonDims[a] - originC[a])
          }
          emitBrick(originC, sizeC, minLevel, chunks)
          chunks[chunks.length - 1].gridIndex = index
        }
      }
    }
    return {
      gridDims: grid,
      stride,
      chunks,
      volumeDims: [commonDims[0], commonDims[1], commonDims[2]],
      deviceLimit,
      haloSize: [halo[0], halo[1], halo[2]],
      levelDims: levelDims.map((d) => [d[0], d[1], d[2]] as Vec3i),
    }
  }

  // Two bricks share a 2D FACE: their common-grid boxes are adjacent on exactly
  // one axis (touching planes) and overlap on the other two.
  const faceAdjacent = (a: VolumeChunkDesc, b: VolumeChunkDesc): boolean => {
    let adjacent = 0
    let overlapping = 0
    for (let k = 0; k < 3; k++) {
      const a0 = a.voxelOrigin[k]
      const a1 = a0 + a.voxelDims[k]
      const b0 = b.voxelOrigin[k]
      const b1 = b0 + b.voxelDims[k]
      if (a1 <= b0 || b1 <= a0) {
        if (a1 === b0 || b1 === a0) adjacent++
        else return false // a gap on this axis -> not touching
      } else {
        overlapping++
      }
    }
    return adjacent === 1 && overlapping === 2
  }

  // Split a common-grid box into its children one level finer: ceil-halve each
  // axis except one already under half the box's longest (in child-level
  // voxels). Bricks stay near cubic, so a remainder root (the 28-slice top of a
  // 540-slice level under 512-slice roots) refines in x/y without being cut into
  // 7-slice slabs; a cubic box splits into octants as before. An axis is cut into
  // more parts only when a child's fetch (rounded level interval plus halos)
  // would exceed `deviceLimit`: on a pyramid that shrinks unevenly per axis, an
  // unsplit axis can outgrow the texture, and emitBrick would clamp the fetch.
  // A visitor returning true stops the walk; so does forEachChild's result.
  const forEachChild = (
    originC: Vec3i,
    sizeC: Vec3i,
    childLevel: number,
    visit: (childOrigin: Vec3i, childSize: Vec3i) => boolean | undefined,
  ): boolean => {
    const ld = levelDims[childLevel]
    const extent = [0, 1, 2].map((a) => (sizeC[a] * ld[a]) / commonDims[a])
    const longest = Math.max(extent[0], extent[1], extent[2])
    const step: Vec3i = [0, 0, 0]
    const parts: Vec3i = [1, 1, 1]
    for (let a = 0; a < 3; a++) {
      let n = sizeC[a] > 1 && extent[a] * 2 >= longest ? 2 : 1
      while (
        n < sizeC[a] &&
        axisNeed(a, childLevel, originC[a], sizeC[a], Math.ceil(sizeC[a] / n)) >
          deviceLimit
      )
        n++
      step[a] = Math.ceil(sizeC[a] / n)
      // A ceil step can leave the last parts empty (9 voxels in 4 parts).
      parts[a] = Math.ceil(sizeC[a] / step[a])
    }
    for (let oz = 0; oz < parts[2]; oz++) {
      for (let oy = 0; oy < parts[1]; oy++) {
        for (let ox = 0; ox < parts[0]; ox++) {
          const off = [ox, oy, oz]
          const childOrigin: Vec3i = [0, 0, 0]
          const childSize: Vec3i = [0, 0, 0]
          for (let a = 0; a < 3; a++) {
            const start = off[a] * step[a]
            childOrigin[a] = originC[a] + start
            childSize[a] = Math.min(step[a], sizeC[a] - start)
          }
          if (visit(childOrigin, childSize)) return true
        }
      }
    }
    return false
  }

  // Split a brick into its children (see `forEachChild`), each one level finer.
  const splitBrick = (d: VolumeChunkDesc, out: VolumeChunkDesc[]): void => {
    const newLevel = Math.max(0, (d.sourceLevel ?? 0) - 1)
    forEachChild(
      d.voxelOrigin,
      d.voxelDims,
      newLevel,
      (o, sz) => void emitBrick(o, sz, newLevel, out),
    )
  }

  // Enforce a 2:1 BALANCED octree: repeatedly split any brick that has a
  // face-neighbour more than one level finer, so face-adjacent bricks differ by
  // at most one level (smooth LOD transitions, no fine-next-to-very-coarse
  // walls). Scale-relative refinement gets close but does not constrain siblings
  // of unequal size, so this post-pass is what makes the bound hard. `floor`
  // caps how fine we may split (budget fallback).
  const balance = (
    descs: VolumeChunkDesc[],
    floor: number,
  ): VolumeChunkDesc[] => {
    let list = descs
    for (let iter = 0; iter < 32; iter++) {
      let changed = false
      const out: VolumeChunkDesc[] = []
      for (let i = 0; i < list.length; i++) {
        const d = list[i]
        const level = d.sourceLevel ?? 0
        const divisible =
          d.voxelDims[0] > 1 || d.voxelDims[1] > 1 || d.voxelDims[2] > 1
        if (level <= minLevel || level <= floor || !divisible) {
          out.push(d)
          continue
        }
        let finestNeighbor = Number.POSITIVE_INFINITY
        for (let j = 0; j < list.length; j++) {
          if (j !== i && faceAdjacent(d, list[j])) {
            finestNeighbor = Math.min(finestNeighbor, list[j].sourceLevel ?? 0)
          }
        }
        if (finestNeighbor < level - 1) {
          splitBrick(d, out)
          changed = true
        } else {
          out.push(d)
        }
      }
      list = out
      if (!changed) break
    }
    return list
  }

  // Reservation pass (opt-in via `focus.reserveBounds` / `focus.reserveCenter`).
  // Runs on every candidate the budget pass builds, AFTER the octree + balance,
  // so it composes with the level floor instead of fighting it.
  //  - bounds: walk the levels from the coarsest down to `target` and split
  //    every brick at that level that intersects a bound. `build` emits nothing
  //    finer than its floor, so afterwards every brick touching a bound sits at
  //    exactly `target`: one uniform level per bound, no mixed-LOD seam inside a
  //    visible slice. The budget loop may raise `target` (coarsening the bounds
  //    as a whole) but can never end up with a mix.
  //  - centre only: split the brick containing `reserveCenter`, then its child
  //    containing it, down to `target` -- a single mandatory finest-detail
  //    branch under the crosshair (at most 7 extra bricks per level) even when
  //    `center` is biased away from it or `detail` has been shrunk. It stops at
  //    the floor, not `minLevel`, so a budget-raised floor stays a hard cap.
  // Neither present: the list is returned untouched, so plans are identical to
  // a call without the options.
  const reserveBounds = focus.reserveBounds ?? []
  const intersectsBounds = (d: VolumeChunkDesc): boolean =>
    reserveBounds.some((b) => {
      for (let a = 0; a < 3; a++) {
        const lo = d.voxelOrigin[a]
        const hi = lo + d.voxelDims[a]
        if (lo >= b.max[a] || hi <= b.min[a]) return false
      }
      return true
    })
  const containsPoint = (d: VolumeChunkDesc, p: Vec3f): boolean => {
    for (let a = 0; a < 3; a++) {
      const lo = d.voxelOrigin[a]
      if (p[a] < lo || p[a] >= lo + d.voxelDims[a]) return false
    }
    return true
  }
  const reserve = (
    descs: VolumeChunkDesc[],
    target: number,
  ): VolumeChunkDesc[] => {
    if (reserveBounds.length > 0) {
      let list = descs
      for (let level = maxLevel; level > target; level--) {
        const out: VolumeChunkDesc[] = []
        for (const d of list) {
          if ((d.sourceLevel ?? 0) === level && intersectsBounds(d)) {
            splitBrick(d, out)
          } else {
            out.push(d)
          }
        }
        list = out
      }
      return list
    }
    const centre = focus.reserveCenter
    if (!centre) return descs
    // Copy once, then splice in place: this runs on every re-plan, so avoid
    // reallocating the whole list per split.
    const list = [...descs]
    for (let iter = 0; iter <= maxLevel; iter++) {
      const i = list.findIndex(
        (d) => (d.sourceLevel ?? 0) > target && containsPoint(d, centre),
      )
      if (i < 0) break
      const out: VolumeChunkDesc[] = []
      splitBrick(list[i], out)
      list.splice(i, 1, ...out)
    }
    return list
  }

  // Root: tile the volume into level-rootLevel bricks, each bounded to a
  // `cellEdge`-level-voxel texture, then refine each toward the focus.
  const rootSpanOf = (rootScale: number): Vec3i => {
    const rootSpan: Vec3i = [0, 0, 0]
    for (let a = 0; a < 3; a++) {
      const scale = commonDims[a] / levelDims[rootLevel][a] // common voxels / level voxel
      rootSpan[a] = Math.max(1, Math.round(cellEdge * rootScale * scale))
      // Rounding can leave a root one level voxel past the texture (halos too).
      while (
        rootSpan[a] > 1 &&
        axisNeed(a, rootLevel, 0, commonDims[a], rootSpan[a]) > deviceLimit
      )
        rootSpan[a]--
    }
    return rootSpan
  }

  // Visit the root boxes tiling the common grid at `rootScale`.
  const forEachRoot = (
    rootScale: number,
    visit: (originC: Vec3i, sizeC: Vec3i) => boolean | undefined,
  ): void => {
    const rootSpan = rootSpanOf(rootScale)
    for (let z = 0; z < commonDims[2]; z += rootSpan[2])
      for (let y = 0; y < commonDims[1]; y += rootSpan[1])
        for (let x = 0; x < commonDims[0]; x += rootSpan[0])
          if (
            visit(
              [x, y, z],
              [
                Math.min(rootSpan[0], commonDims[0] - x),
                Math.min(rootSpan[1], commonDims[1] - y),
                Math.min(rootSpan[2], commonDims[2] - z),
              ],
            )
          )
            return
  }

  // Recursive octree: a node at `level` covers a common-grid box. If a finer
  // level is desired for its region (and it is divisible), split into octants
  // and recurse one level finer; otherwise emit it as a brick.
  // `bounded` stops the walk as soon as the bricks so far are over the budget
  // or brick cap (`overBudget` of the partial list), for a caller that rejects
  // such a candidate whole, and skips `balance` (the caller balances a fit): on a 212992 x 180224 x 13088 grid the full octree
  // of a rejected candidate is millions of bricks.
  const build = (
    detail: number,
    floor: number,
    rootScale = 1,
    bounded = false,
  ): VolumeChunkDesc[] => {
    multiLodBuilds++
    const chunks: VolumeChunkDesc[] = []
    let bytes = 0
    const emit = (originC: Vec3i, sizeC: Vec3i, level: number): boolean => {
      emitBrick(originC, sizeC, level, chunks)
      if (!bounded) return false
      const t = chunks[chunks.length - 1].texDims
      bytes += t[0] * t[1] * t[2] * bytesPerVoxel
      return overLimit([chunks.length, bytes])
    }
    const subdivide = (
      originC: Vec3i,
      sizeC: Vec3i,
      level: number,
    ): boolean => {
      const divisible = sizeC[0] > 1 || sizeC[1] > 1 || sizeC[2] > 1
      // A floor above the root level samples the root box from the floor.
      if (level <= minLevel || level <= floor || !divisible)
        return emit(originC, sizeC, Math.max(level, floor))
      // Refine while the cell is close to the focus relative to its own size, or
      // within the absolute finest-core radius. Scale-relative => 2:1 balanced.
      const beyond = Math.max(0, distanceToBox(originC, sizeC) - radius)
      if (beyond >= detail * cellExtent(sizeC))
        return emit(originC, sizeC, level)
      return forEachChild(originC, sizeC, level - 1, (o, sz) =>
        subdivide(o, sz, level - 1),
      )
    }
    forEachRoot(rootScale, (o, sz) => subdivide(o, sz, rootLevel))
    return bounded ? chunks : balance(chunks, floor)
  }

  // Budget pass — fit BOTH the GPU byte budget (`bytesPerVoxel` per padded
  // texture voxel) and an optional brick-count cap (the renderer rejects plans
  // over its per-tile chunk limit, and the resident set must not be evicted):
  // 1) shrink `detail` — cells must be closer to the focus (relative to their
  //    size) to refine, so the whole field coarsens while staying 2:1 balanced.
  // 2) only if that still cannot fit, raise the level floor as a hard cap (the
  //    balance may degrade here).
  // Every candidate goes through `reserve`, so reserved bounds stay uniform at
  // the candidate's floor and the crosshair keeps its finest brick throughout.
  const budget =
    options.budgetBytes && options.budgetBytes > 0 ? options.budgetBytes : 0
  const maxBricks =
    options.maxBricks && options.maxBricks > 0
      ? options.maxBricks
      : Number.POSITIVE_INFINITY
  const bytesPerVoxel = options.bytesPerVoxel ?? 8
  const bytesOf = (cs: VolumeChunkDesc[]): number =>
    cs.reduce(
      (sum, c) =>
        sum + c.texDims[0] * c.texDims[1] * c.texDims[2] * bytesPerVoxel,
      0,
    )
  const overLimit = ([count, bytes]: [number, number]): boolean =>
    count > maxBricks || (budget > 0 && bytes > budget)
  const overBudget = (cs: VolumeChunkDesc[]): boolean =>
    (budget > 0 && bytesOf(cs) > budget) || cs.length > maxBricks
  const finish = (cs: VolumeChunkDesc[]): ChunkPlan => ({
    gridDims: [1, 1, 1],
    stride: [commonDims[0], commonDims[1], commonDims[2]],
    chunks: cs,
    volumeDims: [commonDims[0], commonDims[1], commonDims[2]],
    deviceLimit,
    haloSize: [halo[0], halo[1], halo[2]],
    levelDims: levelDims.map((d) => [d[0], d[1], d[2]] as Vec3i),
  })
  if (options.slices) {
    const { views, floorLevel, precacheFraction } = options.slices
    // Half-open boxes: a focus on the far face belongs to the last cell.
    const centre = options.slices.focus.map((c, a) =>
      Math.min(c, commonDims[a] - 1e-3),
    )
    // Does the box (common voxels) reach view `v`'s footprint, its plane
    // widened by `slab` voxels each side?
    const reaches = (
      v: SliceView,
      originC: Vec3i,
      sizeC: Vec3i,
      slab: number,
    ): boolean => {
      for (let a = 0; a < 3; a++)
        if (
          originC[a] > v.max[a] + slab ||
          originC[a] + sizeC[a] < v.min[a] - slab
        )
          return false
      // Half-open like chunksCrossingSlice (lo <= plane < hi), so a plane on a
      // brick face takes only the brick above it (normals point up the axis).
      let d = 0
      let r = 0
      for (let a = 0; a < 3; a++) {
        d += (originC[a] + sizeC[a] / 2 - v.point[a]) * v.normal[a]
        r += (Math.abs(v.normal[a]) * sizeC[a]) / 2
      }
      return d - r <= slab && d + r > -slab
    }
    // A neighbouring slab: one brick at `level` along the view's normal.
    const prefetchSlab = (v: SliceView, level: number): number => {
      const ld = levelDims[level]
      let edge = 0
      for (let a = 0; a < 3; a++)
        edge += Math.abs(v.normal[a]) * cellEdge * (commonDims[a] / ld[a])
      return edge
    }
    const plan = (coarsen: number) => {
      const levelOf = (v: SliceView) =>
        Math.max(minLevel, Math.min(maxLevel, v.level + coarsen))
      const slabs = views.map((v) => prefetchSlab(v, levelOf(v)))
      const visible: VolumeChunkDesc[] = []
      const nearby: VolumeChunkDesc[] = []
      const walk = (originC: Vec3i, sizeC: Vec3i, level: number): void => {
        // The finest level any view wants here, seen or prefetched.
        let want = Number.POSITIVE_INFINITY
        let seen = false
        views.forEach((v, i) => {
          if (!reaches(v, originC, sizeC, slabs[i])) return
          const l = levelOf(v)
          want = Math.min(want, l)
          if (reaches(v, originC, sizeC, 0)) seen = true
        })
        // The floor serves anything no finer than itself.
        if (want >= floorLevel) return
        const divisible = sizeC[0] > 1 || sizeC[1] > 1 || sizeC[2] > 1
        if (level > want && level > minLevel && divisible) {
          forEachChild(originC, sizeC, level - 1, (o, sz) => {
            walk(o, sz, level - 1)
            return false
          })
          return
        }
        if (level >= floorLevel) return
        emitBrick(originC, sizeC, level, seen ? visible : nearby)
      }
      forEachRoot(1, (o, sz) => {
        walk(o, sz, rootLevel)
        return false
      })
      return { visible, nearby }
    }
    const share = 1 - precacheFraction
    const fits = (cs: VolumeChunkDesc[], f: number): boolean =>
      cs.length <= maxBricks * f && (budget <= 0 || bytesOf(cs) <= budget * f)
    // Coarsen until the visible bricks fit their share, but never into the
    // floor level (which plans nothing): the nearest-first take below fills a
    // budget too small for the coarsest sub-floor level.
    let coarsen = 0
    let picked = plan(0)
    while (!fits(picked.visible, share) && coarsen < maxLevel) {
      const next = plan(coarsen + 1)
      if (next.visible.length === 0) break
      coarsen++
      picked = next
    }
    // Still over (a budget below one level's slices): nearest the focus first.
    const dist = (c: VolumeChunkDesc): number => {
      let d = 0
      for (let a = 0; a < 3; a++) {
        const mid = c.voxelOrigin[a] + c.voxelDims[a] / 2 - centre[a]
        d += mid * mid
      }
      return d
    }
    const chunks: VolumeChunkDesc[] = []
    let bytes = 0
    const take = (cs: VolumeChunkDesc[]): void => {
      for (const c of [...cs].sort((a, b) => dist(a) - dist(b))) {
        const t = c.texDims
        const n = t[0] * t[1] * t[2] * bytesPerVoxel
        if (overLimit([chunks.length + 1, bytes + n])) continue
        chunks.push(c)
        bytes += n
      }
    }
    take(picked.visible)
    take(picked.nearby)
    // The streaming path needs at least one brick (no drawn slice yet, or a
    // render-only layout): the cell holding the focus, at the floor's own level
    // (the floor read just fetched it, and it is no coarser than the floor).
    // Not minLevel: a cap past the floor would draw a coarser patch over it.
    if (chunks.length === 0) {
      const level = Math.min(floorLevel, maxLevel)
      const contains = (originC: Vec3i, sizeC: Vec3i): boolean =>
        [0, 1, 2].every(
          (a) => centre[a] >= originC[a] && centre[a] < originC[a] + sizeC[a],
        )
      const descend = (originC: Vec3i, sizeC: Vec3i, l: number): boolean => {
        if (!contains(originC, sizeC)) return false
        if (l <= level) {
          emitBrick(originC, sizeC, Math.max(l, 0), chunks)
          return true
        }
        return forEachChild(originC, sizeC, l - 1, (o, sz) =>
          descend(o, sz, l - 1),
        )
      }
      forEachRoot(1, (o, sz) => descend(o, sz, rootLevel))
    }
    return { ...finish(chunks), isSlicesPlan: true }
  }
  let detail = BASE_DETAIL
  let floor = minLevel
  const budgeted = budget > 0 || maxBricks !== Number.POSITIVE_INFINITY
  if (!budgeted) {
    return finish(reserve(build(detail, floor), floor))
  }
  // A candidate is built in full only when it might fit. The octree alone is
  // a lower bound on the finished plan: `balance` and `reserve` only ever
  // split bricks, and a split never lowers the count or the bytes. Balancing
  // is quadratic in bricks, so on a slide-sized pyramid whose finest core
  // spans most of the volume a full floor-0 candidate costs tens of seconds,
  // and the detail pass used to build sixteen of them for the floor climb to
  // discard. Skipping the ones the bound already rules out leaves the plan
  // unchanged: each pass still stops at the first candidate under budget, and
  // the fallbacks below hold the same (detail, floor) the old loops ended on.
  // The octree that passes the bound is the one balanced and reserved (it is
  // what `build` would balance itself), so a fitting candidate pays one
  // traversal, not two.
  const candidate = (): VolumeChunkDesc[] | null => {
    const octree = build(detail, floor, 1, true)
    return overBudget(octree) ? null : reserve(balance(octree, floor), floor)
  }
  // Skip candidates the loops below would only build to reject, so the plan is
  // unchanged (issue #201). Every brick of a candidate at floor f is a node of one octree
  // hierarchy (root grid, ceil-halved rootLevel - f times), a product set over
  // the axes. If even the far corner is within `radius`, every box has
  // `beyond` 0 (rounding is monotone), so for any detail > 0 the octree is that
  // whole lattice: every detail builds the same candidate and its brick count
  // is the lattice count. Otherwise `reserve` still leaves every lattice node
  // a bound touches as its own brick, a lower bound for any detail.
  let minDetail = BASE_DETAIL
  for (let i = 0; i < 16; i++) minDetail /= 1.6
  const corner: Vec3i = [0, 0, 0]
  for (let a = 0; a < 3; a++) {
    const c = focus.center[a]
    corner[a] = c < commonDims[a] - c ? commonDims[a] : 0
  }
  const covers = minDetail > 0 && distanceToBox(corner, [0, 0, 0]) <= radius
  // The lattice at floor `f`: the octree refined everywhere to `f` (the nodes
  // overlapping `b`, all when omitted, by `intersectsBounds`' test), walked with
  // the octree's own `forEachChild` split. Its brick count and texture bytes
  // (`emitBrick`'s extents) are the bound. The walk stops once either is over
  // its limit, which is all `overLimit` asks.
  const lattice = (f: number, b?: MultiLodBounds): [number, number] => {
    let count = 0
    let bytes = 0
    const walk = (originC: Vec3i, sizeC: Vec3i, level: number): boolean => {
      if (overLimit([count, bytes])) return true
      for (let a = 0; a < 3; a++) {
        if (b && (originC[a] >= b.max[a] || originC[a] + sizeC[a] <= b.min[a]))
          return false
      }
      if (level > f && (sizeC[0] > 1 || sizeC[1] > 1 || sizeC[2] > 1))
        return forEachChild(originC, sizeC, level - 1, (o, sz) =>
          walk(o, sz, level - 1),
        )
      count++
      let voxels = bytesPerVoxel
      for (let a = 0; a < 3; a++)
        voxels *= Math.min(
          deviceLimit,
          axisNeed(a, Math.max(level, f), originC[a], sizeC[a], sizeC[a]),
        )
      bytes += voxels
      return false
    }
    forEachRoot(1, (o, sz) => walk(o, sz, rootLevel))
    return [count, bytes]
  }
  const hopeless = (f: number): boolean =>
    covers
      ? overLimit(lattice(f))
      : reserveBounds.some((b) => overLimit(lattice(f, b)))
  const stuck = hopeless(floor)
  // A covering focus rebuilds the first candidate at every detail.
  const rebuild = !covers && !stuck
  let chunks = stuck ? null : candidate()
  for (let i = 0; i < 16 && (chunks === null || overBudget(chunks)); i++) {
    detail /= 1.6
    if (rebuild) chunks = candidate()
  }
  while ((chunks === null || overBudget(chunks)) && floor < maxLevel) {
    floor++
    chunks = hopeless(floor) ? null : candidate()
  }
  // Over budget at every detail and floor: the plan is the maxLevel one.
  if (chunks === null) chunks = reserve(build(detail, floor), floor)
  // The detail/floor passes refine toward the focus but never coarsen the ROOT
  // grid, so a small `cellEdge` on a large volume can leave the root box count
  // above `maxBricks` even at floor === maxLevel. Grow the root cell (fewer,
  // larger bricks) until the cap is met — bounded so a root brick never exceeds
  // the device texture limit. If the cap is still unreachable at the limit, the
  // volume genuinely cannot fit `maxBricks` device-sized bricks (rare).
  if (chunks.length > maxBricks) {
    const maxRootScale = Math.max(
      1,
      Math.floor((deviceLimit - 2 * maxHalo) / cellEdge),
    )
    let rootScale = 1
    while (chunks.length > maxBricks && rootScale < maxRootScale) {
      rootScale = Math.min(maxRootScale, rootScale * 2)
      chunks = reserve(build(detail, maxLevel, rootScale), maxLevel)
    }
  }

  return finish(chunks)
}
