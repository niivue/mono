import { NVRenderer } from '@/view/NVRenderer'
import type { NVSlide, NVSlideCachedTile } from './NVSlide'
import { DEFAULT_RAW_POOL_BYTES, SlideBudgetRegistration } from './slideFuse'
import type { SlidePlaneAnnotation, SlidePlaneTile } from './slidePlane'
import { frameTextureBudget, gatherPlaneTiles } from './slideTiles'
import type { TileFuserLike } from './tileFuseBase'
import type { GutterAt, TileGutterBase, TileTexture } from './tileGutter'
import {
  DEFAULT_TILE_TEXTURE_BYTES,
  TileTextureCache,
} from './tileTextureCache'

/** Shared tile cache, budget, scratch arrays, and absent-color tracking for 3D slide planes. */
export abstract class SlidePlaneBase<
  TTex,
  TEntry extends TileTexture<TTex>,
  TGutter extends TileGutterBase<TTex>,
  TFuser extends TileFuserLike<TTex>,
> extends NVRenderer {
  /** Sample tiles nearest-neighbour instead of linear (the views set it). */
  isNearestInterpolation = false
  protected readonly _textures: TileTextureCache<TEntry>
  protected readonly _gutter: TGutter
  protected readonly _fuser: TFuser
  protected readonly _budget = new SlideBudgetRegistration(
    this,
    DEFAULT_RAW_POOL_BYTES,
  )
  protected readonly _cached: (NVSlideCachedTile | null)[] = []
  protected readonly _ats: GutterAt[] = []
  protected readonly _at = new WeakMap<SlidePlaneTile, GutterAt>()
  protected readonly _bgColor = new Uint8ClampedArray(4)
  protected _annCorners: SlidePlaneAnnotation['corners'] | null = null
  protected _annVersion = -1

  protected constructor(
    gutter: TGutter,
    fuser: TFuser,
    destroyEntry: (entry: TEntry) => void,
  ) {
    super()
    this._gutter = gutter
    this._fuser = fuser
    this._textures = new TileTextureCache<TEntry>(
      DEFAULT_TILE_TEXTURE_BYTES,
      destroyEntry,
    )
  }

  protected _gatherTiles(
    slide: NVSlide,
    tiles: readonly SlidePlaneTile[],
  ): boolean {
    this._budget.sync([slide])
    this._fuser.retainLabelTables([slide])
    return gatherPlaneTiles(slide, tiles, this._at, this._cached, this._ats)
  }

  protected _beginTextureFrame(fuses: boolean): void {
    this._textures.evictToBudget(
      frameTextureBudget(fuses, this._fuser.poolBytes, DEFAULT_RAW_POOL_BYTES),
    )
    this._textures.beginFrame()
  }

  /** Unregister from the slide last drawn; the next draw registers again. */
  clearBudget(): void {
    this._budget.clear()
    this._fuser.retainLabelTables([])
  }

  protected _destroyBase(): void {
    this._budget.clear()
    this._textures.clear()
    this._fuser.destroy()
    this._gutter.destroy()
    this._annCorners = null
    this.isReady = false
  }
}

/** Update `source` & `bytes` when `color` changed; returns true if changed. */
export function syncAbsentColor(
  color: readonly number[],
  source: Float64Array,
  bytes: Uint8ClampedArray,
  hasTexture: boolean,
): boolean {
  if (hasTexture && color.every((c, i) => c === source[i])) return false
  source.set(color)
  for (let i = 0; i < 4; i++) bytes[i] = (color[i] ?? 0) * 255
  return true
}
