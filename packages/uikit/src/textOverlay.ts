// A UIKit overlay that draws rotatable MSDF text through the niivue overlay hook,
// on whichever backend is live. Items are laid out on the CPU as glyph records
// and drawn as instanced quads, every item in one draw. This is the
// transformed-text base the ruler widget's label builds on.

import type { UIKitOverlayFrame, UIKitOverlayRenderer } from './hook'
import { GlTextRenderer } from './render/glTextRenderer'
import { WgpuTextRenderer } from './render/wgpuTextRenderer'
import type { UIKitFont, UIKitFontMetrics } from './text/font'
import {
  autoOutlineColor,
  FLOATS_PER_GLYPH,
  layoutText,
  type TextLayoutOptions,
} from './text/layout'

/** One piece of text to draw: the string plus its layout pose. */
export type UIKitTextItem = TextLayoutOptions & { str: string }

// The halo outline is drawn behind the fill in the same draw. Where the atlas
// encodes distances that far out, it is one copy the shader grows. Past them
// the field is flat and would fill the quad, so a narrow-range atlas (most
// community fonts) or a wide outline on small text gets eight offset copies.
const GROWN: ReadonlyArray<readonly [number, number]> = [[0, 0]]
const OUTLINE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
]

function haloOffsets(
  { distanceRange, textureSize }: UIKitFontMetrics,
  { outlineWidthPx: w = 0 }: UIKitTextItem,
  fill: Float32Array,
) {
  if (w <= 0) return []
  // The smallest glyph scale, not the font size: parseFont shrinks a digit to
  // stand in for a missing superscript. A space (no uv width) has no scale.
  let pxPerTexel = Number.POSITIVE_INFINITY
  for (let o = 0; o < fill.length; o += FLOATS_PER_GLYPH) {
    const texels = fill[o + 6] * textureSize[0]
    if (texels > 0) pxPerTexel = Math.min(pxPerTexel, fill[o + 2] / texels)
  }
  return (distanceRange / 2) * pxPerTexel >= w + 0.5 ? GROWN : OUTLINE_OFFSETS
}

/** Every item's glyph records, each item's halo outline first. */
export function layoutTextItems(
  metrics: UIKitFontMetrics,
  items: readonly UIKitTextItem[],
): { glyphs: Float32Array; count: number } {
  const fills = items.map((item) => layoutText(metrics, item.str, item).glyphs)
  const halos = items.map((item, i) => haloOffsets(metrics, item, fills[i]))
  let total = 0
  fills.forEach((fill, i) => {
    total += fill.length * (halos[i].length + 1)
  })
  const glyphs = new Float32Array(total)
  let at = 0
  items.forEach((item, i) => {
    const fill = fills[i]
    const w = item.outlineWidthPx ?? 0
    const offsets = halos[i]
    if (offsets.length > 0) {
      const grow = offsets === GROWN ? w : 0
      const [r, g, b, a] =
        item.outlineColor ?? autoOutlineColor(item.color ?? [1, 1, 1, 1])
      // Recoloured copies of the one layout: position at 0, colour at 8, grow at 15.
      for (const [ox, oy] of offsets) {
        const dx = ox * w
        const dy = oy * w
        glyphs.set(fill, at)
        for (const end = at + fill.length; at < end; at += FLOATS_PER_GLYPH) {
          glyphs[at] += dx
          glyphs[at + 1] += dy
          glyphs[at + 8] = r
          glyphs[at + 9] = g
          glyphs[at + 10] = b
          glyphs[at + 11] = a
          glyphs[at + 15] = grow
        }
      }
    }
    glyphs.set(fill, at) // fill on top
    at += fill.length
  })
  return { glyphs, count: total / FLOATS_PER_GLYPH }
}

export class UIKitTextOverlay implements UIKitOverlayRenderer {
  private font: UIKitFont
  private items: UIKitTextItem[]
  private readonly gl = new GlTextRenderer()
  private readonly wgpu = new WgpuTextRenderer()
  // Laid-out glyphs, cached so a static overlay doesn't re-run text layout (and
  // copy each item's halo) every frame. Rebuilt when the items or font
  // change.
  private laidOut: { glyphs: Float32Array; count: number } | null = null

  constructor(font: UIKitFont, items: UIKitTextItem[] = []) {
    this.font = font
    this.items = items
  }

  /** Swap the font atlas (metrics + image). Trigger a redraw via the controller. */
  setFont(font: UIKitFont): void {
    this.font = font
    this.laidOut = null
  }

  /** Replace the text items drawn each frame. Trigger a redraw via the controller. */
  setItems(items: UIKitTextItem[]): void {
    this.items = items
    this.laidOut = null
  }

  drawOverlay(frame: UIKitOverlayFrame): void {
    if (this.items.length === 0) return
    const { handle, bounds } = frame
    // Lay out on the first draw after a change; reuse the cache otherwise. The
    // records are in absolute screen pixels (the canvas size is a shader
    // uniform), so they stay valid across pan/zoom of the same items.
    this.laidOut ??= layoutTextItems(this.font.metrics, this.items)
    const { glyphs, count } = this.laidOut
    if (count === 0) return
    if (handle.backend === 'webgl2') {
      this.gl.draw(
        handle.gl,
        this.font.image,
        glyphs,
        count,
        bounds.width,
        bounds.height,
      )
    } else {
      this.wgpu.draw(
        handle.device,
        handle.pass,
        handle.colorFormat,
        handle.sampleCount,
        handle.depthFormat,
        this.font.image,
        glyphs,
        count,
        bounds.width,
        bounds.height,
      )
    }
  }

  /** Release GPU resources on both backends. */
  destroy(): void {
    this.gl.destroy()
    this.wgpu.destroy()
  }
}
