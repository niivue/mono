import type { VoxelBox } from '@/drawing/voxelBox'
import type { ChunkPlan } from '@/volume/chunking'
import {
  type DrawingBoxUpload,
  drawingBoxUpload,
  drawingChunkUploads,
} from './NVDrawingTexture'

export interface DrawingTextureBackend<TDev, TTex> {
  create(
    dev: TDev,
    rgba: Uint8Array,
    width: number,
    height: number,
    depth: number,
  ): TTex | null
  write(
    dev: TDev,
    tex: TTex,
    rgba: Uint8Array,
    width: number,
    height: number,
    depth: number,
  ): void
  /** Overwrite one box of `tex`, leaving the rest of it as it is. */
  writeBox(dev: TDev, tex: TTex, box: DrawingBoxUpload): void
  destroy(dev: TDev | null, tex: TTex): void
}

/**
 * Shared 3D RGBA8 drawing texture store (single texture or per-chunk array).
 * Owned once per view on the volume renderer and read by both 2D slice and 3D
 * volume passes so drawing bitmaps are uploaded once rather than twice.
 */
export class DrawingTextureStore<TDev, TTex> {
  texture: TTex | null = null
  chunks: TTex[] | null = null
  private _dims: [number, number, number] | null = null
  private _plan: ChunkPlan | null = null

  constructor(private readonly _backend: DrawingTextureBackend<TDev, TTex>) {}

  /**
   * Upload full-volume or chunked drawing RGBA bytes. Returns true when any
   * texture handle was created, replaced, or destroyed (so bind groups must
   * rebuild). `dirtyBox` (a pen stroke, in voxels, inside `dims`) says the
   * rest of `rgba` is unchanged since the last upload: a single texture of
   * the same size then re-uploads only that box.
   */
  update(
    dev: TDev,
    rgba: Uint8Array,
    dims: number[],
    plan?: ChunkPlan,
    dirtyChunks?: readonly number[],
    dirtyBox?: VoxelBox,
  ): boolean {
    if (plan) return this._updateChunks(dev, rgba, dims, plan, dirtyChunks)
    let changed = this._destroyChunks(dev)
    const [w, h, d] = dims
    const sameDims =
      this._dims !== null &&
      this._dims[0] === w &&
      this._dims[1] === h &&
      this._dims[2] === d
    if (this.texture && sameDims) {
      if (dirtyBox) {
        this._backend.writeBox(
          dev,
          this.texture,
          drawingBoxUpload(rgba, dims, dirtyBox),
        )
      } else {
        this._backend.write(dev, this.texture, rgba, w, h, d)
      }
      return changed
    }
    if (this.texture) this._backend.destroy(dev, this.texture)
    this.texture = this._backend.create(dev, rgba, w, h, d)
    this._dims = this.texture ? [w, h, d] : null
    changed = true
    return changed
  }

  private _updateChunks(
    dev: TDev,
    rgba: Uint8Array,
    dims: number[],
    plan: ChunkPlan,
    dirtyChunks?: readonly number[],
  ): boolean {
    let changed = false
    if (this.texture) {
      this._backend.destroy(dev, this.texture)
      this.texture = null
      this._dims = null
      changed = true
    }
    const reuse =
      this.chunks !== null &&
      this.chunks.length === plan.chunks.length &&
      this._plan === plan
    if (!reuse) {
      this._destroyChunks(dev)
      changed = true
    }
    const chunks: TTex[] = reuse ? (this.chunks ?? []) : []
    for (const [i, bytes, [tx, ty, tz]] of drawingChunkUploads(
      rgba,
      dims,
      plan,
      reuse,
      dirtyChunks,
    )) {
      if (reuse) {
        this._backend.write(dev, chunks[i], bytes, tx, ty, tz)
      } else {
        const tex = this._backend.create(dev, bytes, tx, ty, tz)
        if (tex) chunks.push(tex)
      }
    }
    this.chunks = chunks
    this._plan = plan
    return changed
  }

  private _destroyChunks(dev: TDev | null): boolean {
    if (!this.chunks) return false
    for (const tex of this.chunks) this._backend.destroy(dev, tex)
    this.chunks = null
    this._plan = null
    return true
  }

  destroy(dev: TDev | null): boolean {
    let changed = false
    if (this.texture) {
      this._backend.destroy(dev, this.texture)
      this.texture = null
      this._dims = null
      changed = true
    }
    if (this._destroyChunks(dev)) changed = true
    return changed
  }
}
