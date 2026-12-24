import {
  FLOATS_PER_GLYPH,
  layoutTextItems,
  sharedDefaultFont,
  UBUNTU_FONT_ATLAS,
  type UIKitTextItem,
} from '@niivue/uikit'
import { log } from '@/logger'
import type { NVFontData } from '@/NVTypes'
import {
  buildTextLayout,
  calculateFontSizePx,
  emptyBatch,
  type FontMetrics,
  type GlyphBatch,
  measureTextWidth,
} from './NVFont'
import { NVRenderer } from './NVRenderer'

/**
 * Text layout shared by the WebGL2 and WebGPU font renderers: the atlas
 * metrics, the rasterized size and the CPU side of `buildText`.
 */
export abstract class NVFontRenderer extends NVRenderer {
  protected fontMets: FontMetrics | null = null
  protected _width = 1
  protected _height = 1
  // Bumped by every init and destroy so a late atlas load cannot revive a disposed renderer.
  protected _initToken = 0
  private _fontPx = 16
  private _glyphScratch = new Float32Array(0)

  /**
   * Load the bundled or custom atlas guarded by `_initToken`. Returns
   * `{ atlas, isShared }` on success or `null` if cancelled/failed.
   */
  protected async loadFontAtlas<T>(
    fontData: NVFontData | undefined,
    loadCustom: (url: string) => Promise<T>,
    disposeStale?: (atlas: T) => void,
  ): Promise<{ atlas: T | ImageBitmap; isShared: boolean } | null> {
    if (this.isReady || !fontData) return null
    const token = ++this._initToken
    try {
      const isShared = fontData.atlasUrl === UBUNTU_FONT_ATLAS
      const atlas = isShared
        ? (await sharedDefaultFont()).image
        : await loadCustom(fontData.atlasUrl)
      if (token !== this._initToken) {
        if (!isShared && disposeStale) disposeStale(atlas as T)
        return null
      }
      this.fontMets = fontData.metrics
      return { atlas, isShared }
    } catch (err) {
      log.error('Failed to initialize font system:', err)
      this.isReady = false
      return null
    }
  }

  protected resetFontState(): void {
    this._initToken++
    this.fontMets = null
    this.isReady = false
  }

  /** Current rasterized font size in device pixels (post-resize). */
  get fontPx(): number {
    return this._fontPx
  }

  protected resizeFont(
    width: number,
    height: number,
    dpi: number,
    fontSizeScaling: number,
    fontMinPx: number,
  ): void {
    this._width = width
    this._height = height
    this._fontPx = calculateFontSizePx(
      width,
      height,
      dpi,
      fontSizeScaling,
      fontMinPx,
    )
  }

  /** The atlas metrics uikit lays text out with; null before init. */
  get metrics(): FontMetrics | null {
    return this.fontMets
  }

  /** Width of `str` in px at `scale`, as buildText draws it; 0 before init.
   * `fontPx` defaults to the UI font's size, as in buildText. */
  measureText(str: string, scale: number, fontPx = this._fontPx): number {
    if (!this.fontMets) return 0
    return measureTextWidth(str, fontPx, scale, this.fontMets)
  }

  /** `scale` multiplies `fontPx`, which defaults to the UI font's size. */
  buildText(
    str: string,
    x: number,
    y: number,
    scale: number,
    color: number[] = [1, 1, 1, 1],
    anchorX: number = 0,
    anchorY: number = 0,
    backColor: number[] = [0, 0, 0, 0],
    fontPx: number = this._fontPx,
  ): GlyphBatch {
    if (!this.isReady || !this.fontMets) return emptyBatch()
    return buildTextLayout(
      str,
      x,
      y,
      fontPx,
      scale,
      this.fontMets,
      color,
      anchorX,
      anchorY,
      backColor,
    )
  }

  /** Uikit text items, outlines included, as one batch with no backing. */
  buildTextItems(items: readonly UIKitTextItem[]): GlyphBatch {
    if (!this.isReady || !this.fontMets) return emptyBatch()
    const { glyphs, count } = layoutTextItems(this.fontMets, items)
    return { ...emptyBatch(), data: glyphs, count }
  }

  /** Every label's glyph records in one reused buffer, and their count. */
  protected packGlyphs(textList: GlyphBatch[]): {
    glyphs: Float32Array
    count: number
  } {
    let count = 0
    for (const item of textList) count += item.count
    if (this._glyphScratch.length < count * FLOATS_PER_GLYPH)
      this._glyphScratch = new Float32Array(count * FLOATS_PER_GLYPH)
    let at = 0
    for (const item of textList) {
      this._glyphScratch.set(item.data, at)
      at += item.count * FLOATS_PER_GLYPH
    }
    return { glyphs: this._glyphScratch, count }
  }
}
