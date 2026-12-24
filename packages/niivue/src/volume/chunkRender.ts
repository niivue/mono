// Backend-neutral helpers both chunked-volume renderers (gl/, wgpu/ render.ts) share.
import type { VolumeChunkExplode } from '@/NVTypes'
import { chunkExplodeEnabled, chunkExplodeOffsetFrac } from './ChunkExplode'
import type { ChunkPlan, Vec3f } from './chunking'
import { decodedTierBudgetBytes } from './decodedChunkCache'

/** Per-chunk explode offsets, or undefined when the plan is not exploded. */
export function chunkOffsetFor(
  plan: ChunkPlan,
  explode: VolumeChunkExplode | undefined,
): ((chunkIndex: number) => Vec3f) | undefined {
  if (!chunkExplodeEnabled(explode)) return undefined
  return (chunkIndex: number) =>
    chunkExplodeOffsetFrac(plan, chunkIndex, explode)
}

/**
 * Set a chunked entry's GPU residency budget, keeping its decoded tier sized
 * against it. The two move together by construction: the tier exists to shadow
 * the resident set, so a share change that shrinks one must shrink the other.
 */
export function setChunkBudget(
  entry: {
    manager: { setBudgetBytes(bytes: number): void }
    decoded: { resize(maxBytes: number): void }
    sourceBytesPerVoxel: number
    minBudgetBytes?: number
  },
  bytes: number,
): void {
  entry.manager.setBudgetBytes(Math.max(bytes, entry.minBudgetBytes ?? 0))
  entry.decoded.resize(decodedTierBudgetBytes(bytes, entry.sourceBytesPerVoxel))
}
