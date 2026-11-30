import { describe, expect, it } from 'bun:test'
import {
  buildRulers,
  formatDistance,
  rulerLengthLabel,
  rulerText,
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

describe('buildRulers tick style', () => {
  const widths = (tick: Partial<Record<string, number>>) => {
    const out: number[] = []
    const buildLine = (
      _x0: number,
      _y0: number,
      _x1: number,
      _y1: number,
      width: number,
    ) => {
      out.push(width)
      return {} as never
    }
    buildRulers(
      [{ sx: 0, sy: 0, ex: 200, ey: 0, distance: 40 }],
      {
        measureLineColor: [1, 0, 0, 1],
        measureTextColor: [1, 0, 0, 1],
        rulerWidth: 4,
        rulerTickWidth: 0,
        rulerTickLength: 6,
        rulerTickGap: 12,
        rulerLabelStyle: 'boxed',
        isMeasureUnitsVisible: true,
        ...tick,
      },
      () => ({ count: 0 }) as never,
      buildLine,
    )
    return out
  }
  it('ticks match the line by default, spaced at least rulerTickGap apart', () => {
    const w = widths({})
    expect(w.every((x) => x === 4)).toBe(true)
    // 5 px per unit, 12 px gap: a tick every 5 units, 8 ticks + baseline + caps.
    expect(w.length).toBe(11)
  })
  it('rulerTickWidth thins ticks only; rulerTickGap 0 ticks every unit', () => {
    const w = widths({ rulerTickWidth: 1, rulerTickGap: 0 })
    expect(w.slice(0, 3)).toEqual([4, 4, 4])
    expect(w.length).toBe(43)
    expect(w.slice(3).every((x) => x === 1)).toBe(true)
  })
  it("rulerLabelStyle 'along' turns the text along the line, outlined, unboxed", () => {
    let items: { str: string; rotation?: number; outlineWidthPx?: number }[] =
      []
    let boxed = 0
    buildRulers(
      [{ sx: 0, sy: 0, ex: 0, ey: 200, distance: 40 }],
      {
        measureLineColor: [1, 0, 0, 1],
        measureTextColor: [1, 0, 0, 1],
        rulerWidth: 1,
        rulerTickWidth: 0,
        rulerTickLength: 6,
        rulerTickGap: 12,
        rulerLabelStyle: 'along',
        isMeasureUnitsVisible: true,
      },
      () => {
        boxed++
        return { count: 0 } as never
      },
      () => ({}) as never,
      rulerText(24, 0, 1),
      'mm',
      (it) => {
        items = [...it]
        return { count: 1 } as never
      },
    )
    expect(boxed).toBe(0)
    expect(items.at(-1)?.str).toBe('40.0 mm')
    expect(items.every((t) => t.outlineWidthPx === 2)).toBe(true)
    expect(Math.abs(items[0].rotation ?? 0)).toBeCloseTo(Math.PI / 2)
  })

  it("rulerLabelStyle 'along' draws a zero-length ruler without throwing", () => {
    const style = {
      measureLineColor: [1, 0, 0, 1],
      measureTextColor: [1, 0, 0, 1],
      rulerWidth: 1,
      rulerTickWidth: 0,
      rulerTickLength: 6,
      rulerTickGap: 12,
      rulerLabelStyle: 'along' as const,
      isMeasureUnitsVisible: true,
    }
    const out = buildRulers(
      [{ sx: 5, sy: 5, ex: 5, ey: 5, distance: 0 }],
      style,
      () => ({ count: 0 }) as never,
      () => ({}) as never,
      rulerText(24, 0, 1),
      'mm',
      () => ({ count: 1 }) as never,
    )
    expect(out.labels).toHaveLength(0)
  })

  it("rulerFontSize sizes the 'boxed' text", () => {
    const scales = (rulerFontSize: number) => {
      const out: number[] = []
      buildRulers(
        [{ sx: 0, sy: 0, ex: 200, ey: 0, distance: 40 }],
        {
          measureLineColor: [1, 0, 0, 1],
          measureTextColor: [1, 0, 0, 1],
          rulerWidth: 1,
          rulerTickWidth: 0,
          rulerTickLength: 6,
          rulerTickGap: 12,
          rulerLabelStyle: 'boxed',
          isMeasureUnitsVisible: true,
        },
        (_s, _x, _y, scale) => {
          out.push(scale)
          return { count: 1 } as never
        },
        () => ({}) as never,
        rulerText(24, rulerFontSize, 2),
      )
      return [out[0], out.at(-1)]
    }
    expect(scales(0)).toEqual([0.5, 0.8])
    // 24 CSS px at dpr 2 is 48 device px: twice the 24 px UI font.
    expect(scales(24)).toEqual([1, 2])
  })
})
