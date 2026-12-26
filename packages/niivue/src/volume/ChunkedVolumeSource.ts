import type { Vec3f, Vec3i } from './chunking'

/** One pyramid level of a {@link ChunkedVolumeSource}. */
export interface ChunkedVolumeLevel {
  /** Pyramid level number (0 = finest). Informational (labels/telemetry). */
  level: number
  /** Level dims in voxels `[x, y, z]`. */
  shape: Vec3i
  /** Voxel spacing `[x, y, z]` in the source's units (see `xyztUnits`). */
  spacing: Vec3f
}

/** Arguments to {@link ChunkedVolumeSource.fetchChunk}. */
export interface ChunkedVolumeFetch {
  /** Index into {@link ChunkedVolumeSource.levels} (0 = finest). */
  levelIndex: number
  /** First voxel of the region, in THIS level's own voxel grid. */
  texOrigin: Vec3i
  /** Region size in voxels `[x, y, z]` (equals the returned brick size). */
  texDims: Vec3i
  /** Bytes per voxel for {@link ChunkedVolumeSource.datatypeCode}. */
  bytesPerVoxel: number
  /**
   * Abort the read. A source that can stop work in progress SHOULD honour it
   * and reject with an `AbortError`; one that cannot may ignore it, so the
   * caller must treat a resolved chunk after an abort as possible. Optional
   * because a source over an already-resident buffer has nothing to cancel.
   */
  signal?: AbortSignal
  /** Time point index (default 0); below {@link ChunkedVolumeSource.frames}. */
  frame?: number
}

/**
 * Pluggable, format-agnostic source for a multi-resolution (pyramid) volume.
 *
 * Modeled on the slide `SlideTileSource` seam: the source only READS raw voxel
 * bytes for a region of one level; the aggregator ({@link NVChunkedVolume})
 * owns plan-building, per-level dispatch, concurrency, retry, dedup, and GPU
 * residency. Implement it over OME-Zarr (zarrita), an HTTP range shard, a tile
 * server, etc. — the fetch/format never enters niivue core.
 */
export interface ChunkedVolumeSource {
  /**
   * Pyramid levels, FINEST-FIRST. `levels[0]` is the common reference grid: its
   * `shape` becomes the volume's world dims and every brick's world placement
   * is expressed on it; coarser levels follow at increasing index.
   */
  readonly levels: ChunkedVolumeLevel[]
  /** NIfTI datatype code shared by every level (see `NiiDataType`). */
  readonly datatypeCode: number
  /** NIfTI `xyzt_units` of `spacing`. Omitted: mm + sec (10). */
  readonly xyztUnits?: number
  /** `levels[0]` voxel -> world, row-major; see `StreamingVolumeSpec.affine`. */
  readonly affine?: number[]
  /** The data states no anatomical orientation; see `NVImage.isOrientationUnknown`. */
  readonly isOrientationUnknown?: boolean
  /**
   * Read a voxel region of ONE level. `texOrigin`/`texDims` are in that level's
   * OWN voxel grid (see the multi-LOD coordinate split in `chunking.ts`). MUST
   * resolve to EXACTLY `texDims[0] * texDims[1] * texDims[2] * bytesPerVoxel`
   * bytes, laid out z-major then y then x, zero-padded where the region runs
   * past the level's array bounds.
   */
  fetchChunk(req: ChunkedVolumeFetch): Promise<Uint8Array>
  /** Time points (absent: 1). */
  readonly frames?: number
  /**
   * Structure generation (a metadata hash): keys dedup and restore checks; not
   * a persistence validator.
   */
  readonly revision?: string
  /**
   * Release what this source owns, as `SlideTileSource.dispose`.
   * NVChunkedVolume never calls it: the source may be shared.
   */
  dispose?(): void
}
