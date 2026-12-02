import { describe, expect, it } from 'bun:test'
import type { UIKitFont, UIKitFontMetrics } from './text/font'
import {
  buildTextLabel,
  DEFAULT_TEXT_LABEL_STYLE,
  layoutTextLabel,
} from './textLabel'
import { UIKitTextLabelOverlay } from './textLabelOverlay'

// 'A' advances a full em and has no capital H, so cap height is 0.7 em.
const METRICS: UIKitFontMetrics = {
  distanceRange: 4,
  size: 32,
  textureSize: [64, 64],
  glyphs: new Map([['A', { plane: [0, 0, 1, 1], uv: [0, 0, 1, 1], xadv: 1 }]]),
}
const FONT: UIKitFont = { metrics: METRICS, image: {} as ImageBitmap }

describe('layoutTextLabel', () => {
  it('measures its box around the text, anchored at the left middle', () => {
    const style = { ...DEFAULT_TEXT_LABEL_STYLE, sizePx: 10 }
    const l = layoutTextLabel(
      { id: 't', x: 100, y: 50, text: 'AAA\nA' },
      style,
      METRICS,
    )
    // 3 em wide, 2 lines of 1.2 em, 0.3 em padding all round.
    expect(l).toMatchObject({ x: 97, width: 36, height: 30 })
    expect(l.y + l.height / 2).toBe(50)
    expect(l.rows.map((r) => r.x)).toEqual([100, 100])
    expect(l.rows[1].y - l.rows[0].y).toBe(12)
    expect(buildTextLabel(l).rects).toHaveLength(0)
    const boxed = layoutTextLabel(
      { id: 't', x: 0, y: 0, text: 'A' },
      { ...style, background: [0, 0, 0, 0.6] },
      METRICS,
    )
    expect(buildTextLabel(boxed).rects).toHaveLength(1)
  })
})

describe('UIKitTextLabelOverlay', () => {
  it('is pressed and dragged by its box, and reports the move once', () => {
    const pressed: string[] = []
    const moves: number[][] = []
    const overlay = new UIKitTextLabelOverlay(FONT)
    overlay.addLabel({
      id: 't',
      x: 100,
      y: 50,
      text: 'AA',
      onPress: (id) => pressed.push(id),
      onMove: (_, x, y) => moves.push([x, y]),
    })
    expect(overlay.labelAt(10, 10)).toBeNull()
    expect(overlay.labelAt(120, 50)).toBe('t')
    expect(overlay.pointerDown(120, 50)).toBe(true)
    overlay.pointerMove(130, 60)
    overlay.pointerUp(140, 70)
    expect(pressed).toEqual(['t'])
    expect(moves).toEqual([[120, 70]])
    expect(overlay.labelAt(140, 70)).toBe('t')
  })

  it('ignores the pointer when disabled', () => {
    const overlay = new UIKitTextLabelOverlay(FONT)
    overlay.addLabel({ id: 't', x: 100, y: 50, text: 'AA', enabled: false })
    expect(overlay.labelAt(120, 50)).toBeNull()
    expect(overlay.pointerDown(120, 50)).toBe(false)
  })
})
