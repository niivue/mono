import type { OverlayFrame } from '@/view/NVOverlayHook'
import type { NVSlide, NVSlideScreen } from './NVSlide'
import {
  rawPoolBytes,
  SlideBudgetRegistration,
  type SlideRendererOptions,
} from './slideFuse'
import type { SlideOverlayContent } from './slideOverlay'
import { beginSlideFrame, SlideFramePlan, screenPixels } from './slideTiles'
import type { TileFuserLike } from './tileFuseBase'
import type { TileGutterBase, TileTexture } from './tileGutter'
import {
  DEFAULT_TILE_TEXTURE_BYTES,
  TileTextureCache,
} from './tileTextureCache'

/** Shared state and frame-planning logic for 2D slide renderers (GL and WebGPU). */
export abstract class SlideRendererBase<
  TTex,
  TGutter extends TileGutterBase<TTex>,
  TFuser extends TileFuserLike<TTex>,
> {
  isNearestInterpolation = false
  /** RGB (0..1) around the slides; `NVSlide.backgroundColor` is behind their tiles. */
  clearColor: readonly [number, number, number] = [0, 0, 0]
  overlayDraw: ((frame: OverlayFrame) => void) | null = null
  overlay: SlideOverlayContent | null = null

  protected readonly _textures: TileTextureCache<TileTexture<TTex>>
  protected readonly _gutter: TGutter
  protected readonly _fuser: TFuser
  protected readonly _budget: SlideBudgetRegistration
  protected readonly _maxPoolBytes: number
  protected readonly _plan = new SlideFramePlan()
  protected readonly _planTextures: (TileTexture<TTex> | null)[] = []

  protected constructor(
    gutter: TGutter,
    createFuser: (poolBytes: number) => TFuser,
    destroyTile: (entry: TileTexture<TTex>) => void,
    {
      maxRawPoolBytes,
      maxTileTextureBytes = DEFAULT_TILE_TEXTURE_BYTES,
    }: SlideRendererOptions = {},
  ) {
    const poolBytes = rawPoolBytes(maxRawPoolBytes, maxTileTextureBytes)
    this._maxPoolBytes = poolBytes
    this._gutter = gutter
    this._fuser = createFuser(poolBytes)
    this._budget = new SlideBudgetRegistration(
      this,
      poolBytes,
      maxTileTextureBytes,
    )
    this._textures = new TileTextureCache<TileTexture<TTex>>(
      maxTileTextureBytes,
      destroyTile,
    )
  }

  protected _prepareFrame(
    slides: readonly NVSlide[],
    screen: NVSlideScreen,
    beforeBegin?: () => void,
  ): [dpr: number, width: number, height: number] {
    const pixels = screenPixels(screen)
    beforeBegin?.()
    beginSlideFrame(
      this._plan,
      slides,
      screen,
      this._textures,
      this._fuser,
      this._gutter,
      this._maxPoolBytes,
      this.isNearestInterpolation,
      this._planTextures,
    )
    return pixels
  }

  protected abstract _clearLuts(): void

  /** Drop every cached tile texture without tearing down the renderer. */
  clearTextures(): void {
    this._textures.clear()
    this._fuser.clear()
    this._clearLuts()
  }
}
