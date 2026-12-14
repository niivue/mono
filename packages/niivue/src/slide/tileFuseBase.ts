import type { NVSlide } from './NVSlide'
import {
  DEFAULT_RAW_POOL_BYTES,
  type FuseJob,
  FuseLutRows,
  type FuseTile,
  fuseTarget,
  type LabelTable,
  pruneLabelTables,
} from './slideFuse'
import type { GutterAt, TileGutterBase, TileTexture } from './tileGutter'
import { TileTextureCache } from './tileTextureCache'

/** Public fuser surface shared by slide renderers and slide planes. */
export interface TileFuserLike<TTex> {
  readonly poolBytes: number
  textureFor(
    gutter: TileGutterBase<TTex>,
    cache: TileTextureCache<TileTexture<TTex>>,
    at: GutterAt,
    slide: NVSlide,
    tile: FuseTile,
  ): TileTexture<TTex> | null
  flush(
    gutter: TileGutterBase<TTex>,
    cache: TileTextureCache<TileTexture<TTex>>,
    sync: boolean,
  ): void
  retainLabelTables(slides: readonly NVSlide[]): void
  clear(): void
  destroy(): void
}

/** Shared pool, LUT registry, label-table pruning, and job queue for tile fusers. */
export abstract class TileFuserBase<TTex, TRaw, TTable>
  implements TileFuserLike<TTex>
{
  protected readonly _pool: TileTextureCache<TRaw>
  protected readonly _luts = new FuseLutRows()
  protected _lutTexture: TTex | null = null
  protected _lutVersion = -1
  protected readonly _tables = new Map<LabelTable, TTable>()
  protected _jobs: FuseJob<TileTexture<TTex>>[] = []

  constructor(maxRawPoolBytes = DEFAULT_RAW_POOL_BYTES) {
    this._pool = new TileTextureCache<TRaw>(maxRawPoolBytes, (raw) =>
      this._destroyRaw(raw),
    )
  }

  protected abstract _destroyRaw(raw: TRaw): void
  protected abstract _destroyTable(table: TTable): void
  protected abstract _maxTexture(): number
  protected abstract _flushJobs(jobs: FuseJob<TileTexture<TTex>>[]): void

  /** GPU bytes of pooled raw layers. */
  get poolBytes(): number {
    return this._pool.bytes
  }

  /** The tile texture of scalar `tile`, queued for `flush` (see `fuseTarget`). */
  textureFor(
    gutter: TileGutterBase<TTex>,
    cache: TileTextureCache<TileTexture<TTex>>,
    at: GutterAt,
    slide: NVSlide,
    tile: FuseTile,
  ): TileTexture<TTex> | null {
    return fuseTarget(
      this._jobs,
      cache,
      at,
      slide,
      tile,
      this._maxTexture(),
      (width, height, labels) => {
        const t = gutter.create(width, height, at)
        // Read nearest (texelFetch / textureLoad), so it needs no gutter of its own.
        if (labels) t.labels = gutter.create(width, height, at).texture
        return t
      },
    )
  }

  /** Fuse the queued tiles, then refresh their gutters (`sync` false: defer). */
  flush(
    gutter: TileGutterBase<TTex>,
    cache: TileTextureCache<TileTexture<TTex>>,
    sync: boolean,
  ): void {
    const jobs = this._jobs
    if (jobs.length === 0) return
    this._jobs = []
    for (const job of jobs)
      for (const l of job.plan.layers) this._luts.row(l.colormap)
    this._flushJobs(jobs)
    gutter.sync(
      jobs.map((j) => j.target),
      cache,
      sync,
    )
  }

  /** Free label tables no slide in `slides` uses. */
  retainLabelTables(slides: readonly NVSlide[]): void {
    if (this._tables.size === 0) return
    pruneLabelTables(this._tables, slides, (t) => this._destroyTable(t))
  }

  /** Drop pooled raw layers and label tables (tile textures belong to the caller's cache). */
  clear(): void {
    this._pool.clear()
    this._jobs = []
    for (const table of this._tables.values()) this._destroyTable(table)
    this._tables.clear()
  }

  abstract destroy(): void
}
