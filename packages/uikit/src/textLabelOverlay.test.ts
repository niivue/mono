import { describe, expect, it } from 'bun:test'
import type { UIKitFont, UIKitFontMetrics } from './text/font'
import { UIKitTextLabelOverlay } from './textLabelOverlay'

// 'A' advances a full em.
const METRICS: UIKitFontMetrics = {
  distanceRange: 4,
  size: 32,
  textureSize: [64, 64],
  glyphs: new Map([['A', { plane: [0, 0, 1, 1], uv: [0, 0, 1, 1], xadv: 1 }]]),
}
const FONT: UIKitFont = { metrics: METRICS, image: {} as ImageBitmap }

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

  it('holds its last place on the canvas when released off it', () => {
    const moves: number[][] = []
    const overlay = new UIKitTextLabelOverlay(FONT)
    overlay.addLabel({
      id: 't',
      x: 100,
      y: 50,
      text: 'AA',
      onMove: (_, x, y) => moves.push([x, y]),
    })
    overlay.pointerDown(120, 50)
    overlay.pointerMove(130, 60)
    // UIKitControls reports (-1, -1) off the canvas.
    overlay.pointerMove(-1, -1)
    overlay.pointerUp(-1, -1)
    expect(moves).toEqual([[110, 60]])
  })

  it('lays out with the label style over the base style', () => {
    const overlay = new UIKitTextLabelOverlay(FONT)
    overlay.addLabel({ id: 't', x: 100, y: 50, text: 'AA' })
    // 'AA' is two ems: 32 px at the default 16, 80 px at 40.
    expect(overlay.labelAt(160, 50)).toBeNull()
    overlay.addLabel({
      id: 'big',
      x: 100,
      y: 50,
      text: 'AA',
      style: { sizePx: 40 },
    })
    expect(overlay.labelAt(160, 50)).toBe('big')
  })

  it('ignores the pointer when disabled', () => {
    const overlay = new UIKitTextLabelOverlay(FONT)
    overlay.addLabel({ id: 't', x: 100, y: 50, text: 'AA', enabled: false })
    expect(overlay.labelAt(120, 50)).toBeNull()
    expect(overlay.pointerDown(120, 50)).toBe(false)
  })

  it('restacks to the order setLabels gives', () => {
    const overlay = new UIKitTextLabelOverlay(FONT)
    const a = { id: 'a', x: 100, y: 50, text: 'AA' }
    const b = { id: 'b', x: 100, y: 50, text: 'AA' }
    overlay.setLabels([a, b])
    expect(overlay.labelAt(110, 50)).toBe('b')
    overlay.setLabels([b, a])
    expect(overlay.labelAt(110, 50)).toBe('a')
  })
})
