import {
  GlRectRenderer,
  GlTextRenderer,
  type UIKitAtlasSource,
} from '@niivue/uikit'
import { loadImageElement } from '@/NVLoader'
import type { NVFontData } from '@/NVTypes'
import { type GlyphBatch, panelRects } from '@/view/NVFont'
import { NVFontRenderer } from '@/view/NVFontRenderer'

/** Core's labels on WebGL2: panels and glyphs through uikit's renderers. */
export class FontRenderer extends NVFontRenderer {
  private readonly _panels = new GlRectRenderer()
  private readonly _glyphs = new GlTextRenderer()
  private _atlas: UIKitAtlasSource | null = null

  async init(
    _gl: WebGL2RenderingContext,
    fontData?: NVFontData,
  ): Promise<void> {
    const loaded = await this.loadFontAtlas(fontData, loadImageElement)
    if (!loaded) return
    this._atlas = loaded.atlas
    this.isReady = true
  }

  resize(
    _gl: WebGL2RenderingContext,
    width: number,
    height: number,
    dpi: number = 1,
    fontSizeScaling: number = 0.4,
    fontMinPx: number = 13,
  ): void {
    this.resizeFont(width, height, dpi, fontSizeScaling, fontMinPx)
  }

  draw(gl: WebGL2RenderingContext, textList: GlyphBatch[]): void {
    if (!this.isReady || !this._atlas || textList.length === 0) return
    const w = this._width
    const h = this._height
    this._panels.draw(gl, panelRects(textList), w, h)
    const { glyphs, count } = this.packGlyphs(textList)
    this._glyphs.draw(gl, this._atlas, glyphs, count, w, h)
  }

  destroy(): void {
    this._panels.destroy()
    this._glyphs.destroy()
    this._atlas = null
    this.resetFontState()
  }
}
