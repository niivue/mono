import { expect, it } from 'bun:test'
import { parseFont } from './text/font'
import { layoutTextItems } from './textOverlay'

it('grows one halo copy, clamped to the atlas range at the drawn size', () => {
  // 30 texels at 25 per em.
  const atlasBounds = { left: 0, bottom: 0, right: 30, top: 30 }
  const planeBounds = { left: 0, bottom: 0, right: 1.2, top: 1.2 }
  const metrics = parseFont({
    // Distances reach 10 of 25 texels per em: 0.4 em.
    atlas: { width: 100, height: 100, distanceRange: 20, size: 25 },
    glyphs: [{ unicode: 73, advance: 1, atlasBounds, planeBounds }],
  })
  // The glyph count, then the first (halo) and last (fill) glyph's growth.
  const halo = (sizePx: number) => {
    const item = { str: 'I', x: 0, y: 0, sizePx, outlineWidthPx: 2 }
    const { glyphs, count } = layoutTextItems(metrics, [item])
    return [count, glyphs[15], glyphs.at(-1)]
  }
  expect(halo(10)).toEqual([2, 2, 0]) // 2 px fits
  expect(halo(5)[1]).toBeCloseTo(1.4, 6) // 9.5 texels of 0.2 px, less 0.5 px
  expect(halo(1)[0]).toBe(1) // reaches 0.38 px: no room for an edge, fill only
})

it('trims a wide range to one texel of padding, the shaders grow it back', () => {
  // The text vertex shaders grow quads by up to range/2 - 1.5 texels, half a
  // texel short of this trim: grow more and one-copy outlines clip at the quad edge.
  const atlasBounds = { left: 0, bottom: 0, right: 30, top: 30 }
  const planeBounds = { left: 0, bottom: 0, right: 1.2, top: 1.2 }
  const { glyphs } = parseFont({
    atlas: { width: 100, height: 100, distanceRange: 20, size: 25 },
    glyphs: [{ unicode: 73, advance: 1, atlasBounds, planeBounds }],
  })
  const g = glyphs.get('I')
  // 9 texels off each side: 30 - 18 = 12 texels, 1.2 - 0.72 = 0.48 em.
  expect(g?.uv[2]).toBeCloseTo(0.12)
  expect(g?.plane[2]).toBeCloseTo(0.48)
})
