import { expect, it } from 'bun:test'
import { parseFont } from './text/font'
import { layoutTextItems } from './textOverlay'

it('grows one halo copy within the atlas range and offsets eight past it', () => {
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
  expect(halo(10)).toEqual([2, 2, 0]) // reaches 4 px
  expect(halo(5)).toEqual([9, 0, 0]) // 2 px: no room for the antialiased edge
})
