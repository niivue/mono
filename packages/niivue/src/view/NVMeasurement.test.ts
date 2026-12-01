import { describe, expect, it } from 'bun:test'
import type { LineData, UIKitTextItem } from '@niivue/uikit'
import { UI_DEFAULTS } from '@/NVConstants'
import { emptyBatch } from './NVFont'
import {
  buildRulers,
  formatDistance,
  rulerLengthLabel,
  rulerTickLabels,
} from './NVMeasurement'

describe('rulerTickLabels', () => {
  it('numbers every major (fifth) unit', () => {
    const labels = rulerTickLabels(0, 0, 240, 0, 12)
    // Majors at 5 and 10.
    expect(labels.map((l) => l.str)).toEqual(['5', '10'])
  })

  it('is empty when there is no major tick', () => {
    expect(rulerTickLabels(0, 0, 100, 0, 4)).toHaveLength(0)
  })

  it('is empty for a zero-length or unit-less ruler', () => {
    expect(rulerTickLabels(0, 0, 0, 0, 50)).toHaveLength(0)
    expect(rulerTickLabels(0, 0, 100, 0, 0)).toHaveLength(0)
  })

  it('offsets numbers to one side of the baseline (the edge)', () => {
    // Horizontal line -> perpendicular is vertical, so labels share one y sign.
    const labels = rulerTickLabels(0, 0, 100, 0, 12)
    expect(labels.every((l) => l.y === labels[0].y)).toBe(true)
    expect(labels[0].y).not.toBe(0)
  })

  it('keeps the length clear of the numbers whichever way it was drawn', () => {
    for (const [sx, ex] of [
      [0, 100],
      [100, 0],
    ]) {
      // Numbers below a horizontal ruler; the length sits above, bottom-anchored.
      expect(rulerTickLabels(sx, 50, ex, 50, 12)[0].y).toBeGreaterThan(50)
      const at = rulerLengthLabel(sx, 50, ex, 50)
      expect(at.y).toBeLessThan(50)
      expect([at.anchorX, at.anchorY]).toEqual([0.5, 1])
    }
    // Vertical: numbers right, the length to the left, right-anchored.
    for (const [sy, ey] of [
      [0, 100],
      [100, 0],
    ]) {
      expect(rulerTickLabels(50, sy, 50, ey, 12)[0].x).toBeGreaterThan(50)
      const at = rulerLengthLabel(50, sy, 50, ey)
      expect(at.x).toBeLessThan(50)
      expect(at.anchorX).toBe(1)
    }
  })

  it('thins numbers on a long ruler so they do not collide', () => {
    // 150 units over 200 px: every-fifth (30 numbers) would smear, so far fewer
    // are emitted, each still a multiple of 5.
    const labels = rulerTickLabels(0, 0, 200, 0, 150, 6, 12)
    expect(labels.length).toBeGreaterThan(0)
    expect(labels.length).toBeLessThan(30)
    for (const l of labels) expect(Number(l.str) % 5).toBe(0)
  })
})

describe('formatDistance', () => {
  it('suffixes the scene unit', () => {
    expect(formatDistance(1234, true, 'um')).toBe('1234 um')
    expect(formatDistance(4.5, true)).toBe('4.50 mm')
    expect(formatDistance(4.5, false, 'um')).toBe('4.50')
  })
})

describe('ruler tick thinning', () => {
  it('a long ruler steps 1/2/5 so majors stay on round values', () => {
    // 500 units: 200-tick cap gives raw step 2.5, rounded to 5, not 3.
    const nums = rulerTickLabels(0, 0, 5000, 0, 500, 6, 1).map((t) => t.str)
    // Labels sit on every fifth drawn tick: 25, 50, ...
    expect(nums[0]).toBe('25')
    expect(nums.every((n) => Number(n) % 25 === 0)).toBe(true)
  })
})

describe('buildRulers style', () => {
  const ruler = { sx: 0, sy: 0, ex: 200, ey: 0, distance: 40 }
  const draw = (style: Partial<typeof UI_DEFAULTS>, r = ruler, dpr = 1) => {
    const widths: number[] = []
    const boxedPx: (number | undefined)[] = []
    const items: UIKitTextItem[] = []
    buildRulers(
      [r],
      { ...UI_DEFAULTS, rulerWidth: 4, ...style },
      {
        fontPx: 24,
        buildText: (...args) => {
          boxedPx.push(args[8])
          return emptyBatch()
        },
        buildTextItems: (it) => {
          items.push(...it)
          return emptyBatch()
        },
      },
      (_x0, _y0, _x1, _y1, width) => {
        widths.push(width ?? 0)
        return {} as LineData
      },
      dpr,
    )
    return { widths, boxedPx, items }
  }

  it('ticks match the line by default, spaced at least rulerTickGap apart', () => {
    // 5 px per unit, 12 px gap: a tick every 5 units, 8 ticks + baseline + caps.
    expect(draw({}).widths).toEqual(Array(11).fill(4))
  })

  it('rulerTickWidth thins ticks only; rulerTickGap 0 ticks every unit', () => {
    const { widths } = draw({ rulerTickWidth: 1, rulerTickGap: 0 })
    expect(widths).toEqual([4, 4, 4, ...Array(40).fill(1)])
  })

  it("rulerLabelStyle 'along' turns the text along the line, outlined, unboxed", () => {
    const { items, boxedPx } = draw(
      { rulerLabelStyle: 'along' },
      { ...ruler, ex: 0, ey: 200 },
    )
    expect(boxedPx).toHaveLength(0)
    expect(items.at(-1)?.str).toBe('40.0 mm')
    expect(items.every((t) => t.outlineWidthPx === 2)).toBe(true)
    expect(Math.abs(items[0].rotation ?? 0)).toBeCloseTo(Math.PI / 2)
  })

  it("rulerLabelStyle 'along' draws a zero-length ruler without throwing", () => {
    const { items } = draw(
      { rulerLabelStyle: 'along' },
      { sx: 5, sy: 5, ex: 5, ey: 5, distance: 0 },
    )
    expect(items).toHaveLength(0)
  })

  it("rulerFontSize sizes the 'boxed' text", () => {
    const sizes = (rulerFontSize: number) => {
      const { boxedPx } = draw({ rulerFontSize }, ruler, 2)
      return [boxedPx[0], boxedPx.at(-1)]
    }
    // Numbers 0.5 and label 0.8 of the 24 px UI font.
    expect(sizes(0)).toEqual([12, 24 * 0.8])
    // 24 CSS px at dpr 2 is 48 device px.
    expect(sizes(24)).toEqual([24, 48])
  })
})
