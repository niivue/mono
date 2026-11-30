import { expect, it } from 'bun:test'
import { parseFont } from './text/font'
import { FLOATS_PER_GLYPH } from './text/layout'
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
  const layout = (sizePx: number) =>
    layoutTextItems(metrics, [
      { str: 'I', x: 0, y: 0, sizePx, outlineWidthPx: 2 },
    ])
  const grow = FLOATS_PER_GLYPH - 1
  const near = layout(10) // reaches 4 px
  expect(near.count).toBe(2)
  expect([near.glyphs[grow], near.glyphs[grow + FLOATS_PER_GLYPH]]).toEqual([
    2, 0,
  ])
  const far = layout(5) // reaches 2 px: no room for the antialiased edge
  expect(far.count).toBe(9)
  expect(far.glyphs[grow]).toBe(0)
})
