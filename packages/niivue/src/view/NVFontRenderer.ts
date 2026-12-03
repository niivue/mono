import {
  FLOATS_PER_GLYPH,
  layoutTextItems,
  type UIKitTextItem,
} from '@niivue/uikit'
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
  private _fontPx = 16
  private _glyphScratch = new Float32Array(0)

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
