/**
 * Memory budget estimation for chunked volume uploads.
 *
 * A chunked volume's GPU footprint is the sum across all chunks of:
 *   - the per-chunk scalar texture (sized texDims, format-dependent bpv)
 *   - the per-chunk RGBA output texture (sized texDims, 4 bytes/voxel)
 *   - the per-chunk gradient texture (sized texDims, 4 bytes/voxel, rgba8unorm)
 *     — only when the volume is lit; an unlit chunk holds a 1x1x1 placeholder
 *     instead, so `estimateChunkedBytes` is a worst-case (lit) estimate
 *
 * Each chunk's texDims includes the 1-voxel halo per interior face, so the
 * total footprint is larger than the raw volume size — roughly
 * `(1 + 2*halo/stride)^3 × baseline` for a chunked volume.
 *
 * `estimateChunkedBytes` is a pure number-cruncher: it does not allocate
 * anything. The renderer calls it before uploading to decide whether to
 * proceed or fail fast with a clear error.
 */

import { NiiDataType } from '@/NVConstants'
import type { ChunkPlan, VolumeChunkDesc } from './chunking'
import { getBitsPerVoxel } from './utils'

export interface ChunkBudget {
  /** Bytes for the scalar (source-format) textures, across all chunks. */
  scalarBytes: number
  /** Bytes for the RGBA output textures, across all chunks. */
  rgbaBytes: number
  /** Bytes for the gradient textures, across all chunks. */
  gradientBytes: number
  /** Total bytes. */
  totalBytes: number
  /** Number of chunks. */
  chunkCount: number
}

const CHUNK_SUPPORTED_DATATYPES = new Set<number>([
  NiiDataType.DT_UINT8,
  NiiDataType.DT_INT8,
  NiiDataType.DT_INT16,
  NiiDataType.DT_INT32,
  NiiDataType.DT_FLOAT32,
  NiiDataType.DT_COMPLEX64,
  NiiDataType.DT_RGB24,
  NiiDataType.DT_UINT16,
  NiiDataType.DT_UINT32,
  NiiDataType.DT_RGBA32,
])

/**
 * Bytes per voxel for the source scalar texture, by NIfTI datatype code.
 * Returns 0 for unsupported types; the caller should treat that as "skip".
 */
export function bytesPerSourceVoxel(datatypeCode: number): number {
  return CHUNK_SUPPORTED_DATATYPES.has(datatypeCode)
    ? getBitsPerVoxel(datatypeCode) / 8
    : 0
}

export function estimateChunkedBytes(
  plan: ChunkPlan,
  sourceBytesPerVoxel: number,
): ChunkBudget {
  let scalarBytes = 0
  let rgbaBytes = 0
  let gradientBytes = 0
  for (const c of plan.chunks) {
    const voxels = c.texDims[0] * c.texDims[1] * c.texDims[2]
    scalarBytes += voxels * sourceBytesPerVoxel
    rgbaBytes += voxels * 4
    gradientBytes += voxels * 4
  }
  return {
    scalarBytes,
    rgbaBytes,
    gradientBytes,
    totalBytes: scalarBytes + rgbaBytes + gradientBytes,
    chunkCount: plan.chunks.length,
  }
}

/**
 * Persistent GPU bytes for one resident chunk after the orient pass.
 *
 * `hasGradient` mirrors the uploader's decision: a lit chunk keeps an RGBA8
 * color texture plus an RGBA8 gradient texture (8 bytes/voxel); an unlit chunk
 * keeps only the color texture (4 bytes/voxel) beside a 1x1x1 placeholder
 * gradient whose 4 bytes are noise. Must agree with each backend's
 * `chunkResidentBytes` (`bytesOf` hook) so the planner cap and the residency
 * manager's eviction accounting measure the same currency.
 */
export function residentBytesForChunkDesc(
  chunk: VolumeChunkDesc,
  hasGradient = true,
): number {
  const [tx, ty, tz] = chunk.texDims
  return tx * ty * tz * (hasGradient ? 8 : 4)
}

/**
 * Select the chunks from `orderedChunkIndices` (view-central first) whose
 * persistent resident bytes fit `budgetBytes`.
 *
 * Costs come from each chunk's ACTUAL texture size, not the plan average. The
 * average hides variance: with uneven edge bricks or multi-LOD bricks the
 * view-central head of the order can each be larger than average, so an
 * average-based cap can hand the residency manager a working set that exceeds
 * the budget — and its same-frame guard refuses to evict chunks the current
 * frame touched. `residentBytesForChunkDesc` matches each backend's `bytesOf`
 * hook exactly, so this cap and the manager's eviction accounting agree.
 *
 * This is a BEST-FIT scan, not a strict prefix: a chunk that does not fit is
 * skipped and a later, smaller one may still be admitted. Because the input is
 * ordered centre-outward, the budget only runs low near the tail, so the skipped
 * chunks are always among the farthest considered — the centre is never traded
 * away for the periphery. The trade-off is that a chunk sitting right at the
 * budget edge can flip in and out as the view moves; eviction is LRU with a
 * same-frame guard, so that churn is bounded.
 *
 * Always returns the first valid chunk even under a tiny budget, so streaming
 * can make progress rather than stalling on an unaffordable brick.
 */
export function chunkIndicesForResidentBudget(
  plan: ChunkPlan,
  orderedChunkIndices: readonly number[],
  budgetBytes: number,
  // Whether chunks NOT yet resident will be uploaded with a real gradient
  // texture (lit volume). Unlit chunks cost 4 bytes/voxel instead of 8, so
  // twice as much volume fits before the working set is capped. Callers pass
  // the renderer's current lighting state; defaults to the conservative lit
  // cost.
  hasGradient = true,
  // Per-index gradient reality for chunks that are ALREADY resident. A chunk
  // uploaded lit keeps its 8-byte gradient footprint even after lighting is
  // toggled off (it only sheds the gradient on re-stream), so pricing the whole
  // scan at the current lighting state would under-count those bytes and admit
  // more than the budget holds. Return the resident chunk's actual `hasGradient`
  // (e.g. `manager.getChunk(index)?.hasGradient`), or `undefined` when the chunk
  // is not resident yet — undefined falls back to `hasGradient` so a fresh
  // working set with nothing resident prices exactly as before.
  hasGradientForIndex?: (chunkIndex: number) => boolean | undefined,
): number[] {
  const selected: number[] = []
  const budget = Math.max(0, budgetBytes)
  let bytes = 0
  for (const chunkIndex of orderedChunkIndices) {
    const chunk = plan.chunks[chunkIndex]
    if (!chunk) continue
    const residentGradient = hasGradientForIndex?.(chunkIndex)
    const chunkHasGradient =
      residentGradient === undefined ? hasGradient : residentGradient
    const nextBytes = residentBytesForChunkDesc(chunk, chunkHasGradient)
    if (selected.length > 0 && bytes + nextBytes > budget) continue
    selected.push(chunkIndex)
    bytes += nextBytes
    if (bytes >= budget) break
  }
  return selected
}

/** The residency facts {@link chunkIndicesForAllBudgets} reads from a manager. */
export interface ResidentBudgetView {
  readonly budgetBytes: number
  getChunk(chunkIndex: number): { hasGradient: boolean } | null
}

/**
 * Cap a working set against several residency managers that will all be asked
 * for the same indices: a chunked base and its combined-overlay mirrors, which
 * share the base grid but get a fraction of its budget. Each manager prices
 * its own resident chunks, and the result fits every one of them, so no
 * mirror is handed a needed-this-frame set it cannot hold (and therefore
 * cannot evict from).
 *
 * `alreadyRequested` is what earlier tiles of this frame asked for. Those
 * chunks are protected from eviction too, so a multiplanar frame must fit the
 * union: they are charged first, and only the new indices are returned. A
 * tile whose first (most central) chunk is not among them still gets it.
 */
export function chunkIndicesForAllBudgets(
  plan: ChunkPlan,
  orderedChunkIndices: readonly number[],
  managers: readonly ResidentBudgetView[],
  hasGradient = true,
  alreadyRequested: readonly number[] = [],
): number[] {
  const prior = new Set(alreadyRequested)
  let capped: readonly number[] = [
    ...prior,
    ...orderedChunkIndices.filter((ci) => !prior.has(ci)),
  ]
  for (const m of managers) {
    capped = chunkIndicesForResidentBudget(
      plan,
      capped,
      m.budgetBytes,
      hasGradient,
      (ci) => m.getChunk(ci)?.hasGradient,
    )
  }
  const added = capped.filter((ci) => !prior.has(ci))
  // A tile whose most central chunk nobody requested would render a hole where
  // it matters most (only an NVChunkedVolume has a coarse floor under it), so
  // it keeps that chunk. The bound is budget + one chunk per such tile: an
  // N-tile mosaic can sit N chunks over a mirror's budget, which beats N holed
  // tiles (notes/tiled-volumes-handoff.md, "Over-budget is allowed").
  // The central chunk wins over smaller edge chunks that happened to fit.
  const first = orderedChunkIndices.find((ci) => plan.chunks[ci])
  if (first === undefined || prior.has(first) || added.includes(first)) {
    return added
  }
  return [first]
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`
}
