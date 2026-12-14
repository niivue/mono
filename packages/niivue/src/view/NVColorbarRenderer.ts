import type { ColorbarInfo } from '@/NVTypes'
import {
  COLORBAR_GAP,
  type ColorbarLayout,
  deriveBorderColor,
} from './NVColorbar'
import { NVRenderer } from './NVRenderer'

/** Colorbar settings a caller may change through `configure`. */
export type ColorbarOptions = {
  opacity?: number
  margin?: number
  heightRatio?: number
  borderColor?: [number, number, number, number]
}

/** Pill radius and border width (px) derived from bar height. */
export function colorbarBarMetrics(barH: number): {
  radiusPx: number
  borderPx: number
} {
  return { radiusPx: barH * 0.5, borderPx: Math.ceil(barH / 15) }
}

/** Layout and style state shared by the WebGL2 and WebGPU colorbar renderers. */
export abstract class NVColorbarRenderer extends NVRenderer {
  protected _canvasWidth = 1
  protected _canvasHeight = 1
  protected _fontPx = 0
  /** [x, y, width, height] device px the colorbars lay out in; the whole canvas when null. */
  protected _content: number[] | null = null
  protected _opacity = 1
  protected _margin = 20
  protected _heightRatio = 1.2
  protected _borderColor: [number, number, number, number] = [0, 0, 0, 1]
  protected _colorbarInfos: ColorbarInfo[] = []

  getColorbarInfos(): ColorbarInfo[] {
    return this._colorbarInfos
  }

  getLayout(): ColorbarLayout {
    return {
      margin: this._margin,
      heightRatio: this._heightRatio,
      gap: COLORBAR_GAP,
      canvasWidth: this._content?.[2] ?? this._canvasWidth,
      canvasHeight: this._content?.[3] ?? this._canvasHeight,
      borderColor: [...this._borderColor],
      fontPx: this._fontPx,
      originX: this._content?.[0] ?? 0,
      originY: this._content?.[1] ?? 0,
    }
  }

  protected setCanvasSize(width: number, height: number, fontPx = 0): void {
    this._canvasWidth = width
    this._canvasHeight = height
    this._fontPx = fontPx
  }

  protected updateContentRect(rect: number[] | null): boolean {
    const old = this._content
    if (old === rect || (old && rect && old.every((v, i) => v === rect[i])))
      return false
    this._content = rect
    return true
  }

  protected applyBackColor(backColor?: [number, number, number, number]): void {
    if (backColor) this._borderColor = deriveBorderColor(backColor)
  }

  protected applyOptions(options: ColorbarOptions): void {
    if (options.opacity !== undefined) this._opacity = options.opacity
    if (options.margin !== undefined) this._margin = options.margin
    if (options.heightRatio !== undefined)
      this._heightRatio = options.heightRatio
    if (options.borderColor !== undefined)
      this._borderColor = options.borderColor
  }
}
