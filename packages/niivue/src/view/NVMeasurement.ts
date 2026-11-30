import type { LineData } from '@niivue/uikit'
import { buildRulerText, rulerSegments, rulerTickNumbers } from '@niivue/uikit'
import type NVModel from '@/NVModel'
import type { GlyphBatch } from './NVFont'
import type { NVFontRenderer } from './NVFontRenderer'
import type { BuildLineFn } from './NVLine'

export type MeasurementResult = { lines: LineData[]; labels: GlyphBatch[] }

/**
 * Unit perpendicular pointing down the screen (right for a vertical ruler),
 * whichever way the ruler was drawn, so numbers and length never share a side.
 */
function downPerp(dx: number, dy: number, len: number): [number, number] {
  const s = dx > 0 || (dx === 0 && dy < 0) ? 1 : -1
  return [(-dy / len) * s, (dx / len) * s]
}

/** Where the length label goes: past the major ticks, opposite the numbers. */
export function rulerLengthLabel(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  tickLength = 6,
): { x: number; y: number; anchorX: number; anchorY: number } {
  const len = Math.hypot(ex - sx, ey - sy)
  const [px, py] = len > 0 ? downPerp(ex - sx, ey - sy, len) : [0, 1]
  const gap = tickLength * 2 + 3
  return {
    x: (sx + ex) * 0.5 - px * gap,
    y: (sy + ey) * 0.5 - py * gap,
    // The text extends away from the ruler: above it, or beside a vertical one.
    anchorX: 0.5 + 0.5 * px,
    anchorY: 0.5 + 0.5 * py,
  }
}

/** A ruler graduation number and where to draw it (canvas pixels). */
export type RulerTickLabel = { str: string; x: number; y: number }

/**
 * Graduation numbers for a ruler between two canvas points: uikit's numbered
 * major ticks (`rulerTickNumbers`, which thins them so they never collide),
 * each placed just past its tick on the screen-down side, so they line up like
 * a real ruler's scale. `numberPx` is a number's drawn height in canvas pixels.
 * Empty for a zero-length or unit-less ruler.
 */
export function rulerTickLabels(
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  units: number,
  tickLength = 6,
  numberPx = 12,
  tickGap = 2 * tickLength,
): RulerTickLabel[] {
  const dx = ex - sx
  const dy = ey - sy
  const len = Math.hypot(dx, dy)
  if (len === 0 || units <= 0) return []
  const [px, py] = downPerp(dx, dy, len)
  const off = tickLength * 3
  return rulerTickNumbers(len, units, tickLength, numberPx, tickGap).map(
    ({ value, t }) => ({
      str: `${value}`,
      x: sx + t * dx + px * off,
      y: sy + t * dy + py * off,
    }),
  )
}

/** Format distance with smart decimals, suffixed with `unit` when shown. */
export function formatDistance(
  dist: number,
  showUnits: boolean,
  unit = 'mm',
): string {
  let decimals = 2
  if (dist > 9) decimals = 1
  if (dist > 99) decimals = 0
  let label = dist.toFixed(decimals)
  if (showUnits) label += ` ${unit}`
  return label
}

/** Translucent backing that keeps measurement text readable on any image. */
export function measureTextBack(textColor: number[]): number[] {
  return textColor[0] + textColor[1] + textColor[2] > 0.8
    ? [0, 0, 0, 0.5]
    : [1, 1, 1, 0.5]
}

/** A ruler between two canvas points, `distance` units long (0: no ticks). */
export type ScreenRuler = {
  sx: number
  sy: number
  ex: number
  ey: number
  distance: number
  /** Replaces the formatted distance. */
  label?: string
}

/** The font renderer, as far as rulers use it. */
export type RulerFont = Pick<
  NVFontRenderer,
  'fontPx' | 'buildText' | 'buildTextItems'
>

/**
 * Graduated rulers as NiiVue draws them: baseline, end caps, per-unit ticks
 * (majors every fifth), graduation numbers and the length at the midpoint.
 */
export function buildRulers(
  rulers: readonly ScreenRuler[],
  style: Pick<
    NVModel['ui'],
    | 'measureLineColor'
    | 'measureTextColor'
    | 'rulerWidth'
    | 'rulerTickWidth'
    | 'rulerTickLength'
    | 'rulerTickGap'
    | 'rulerLabelStyle'
    | 'rulerFontSize'
    | 'isMeasureUnitsVisible'
  >,
  font: RulerFont,
  buildLine: BuildLineFn,
  dpr: number,
  unit = 'mm',
): MeasurementResult {
  // Absolute sizes: rulerFontSize must not depend on the UI font, which may be 0.
  const customPx = style.rulerFontSize * dpr
  const labelPx = customPx > 0 ? customPx : font.fontPx * 0.8
  const numberPx = (customPx > 0 ? customPx : font.fontPx) * 0.5
  const lineColor = style.measureLineColor
  const lineWidth = style.rulerWidth
  const tickWidth = style.rulerTickWidth || lineWidth
  const tickLength = style.rulerTickLength
  // At least 2 CSS px clear between ticks: closer, they merge into a solid bar.
  const tickGap = Math.max(style.rulerTickGap, tickWidth + 2 * dpr)
  const textColor = style.measureTextColor
  const textBack = measureTextBack(textColor)
  const lines: LineData[] = []
  const labels: GlyphBatch[] = []
  for (const { sx, sy, ex, ey, distance, label: custom } of rulers) {
    // rulerSegments yields the baseline and two end caps, then the ticks.
    rulerSegments([sx, sy], [ex, ey], distance, tickLength, tickGap).forEach(
      ([x0, y0, x1, y1], i) => {
        lines.push(
          buildLine(x0, y0, x1, y1, i < 3 ? lineWidth : tickWidth, lineColor),
        )
      },
    )
    const label =
      custom ?? formatDistance(distance, style.isMeasureUnitsVisible, unit)
    if (style.rulerLabelStyle === 'along') {
      // uikit's ruler text: numbers and length turned along the line, outlined.
      const items = buildRulerText({
        a: [sx, sy],
        b: [ex, ey],
        length: distance,
        label,
        sizePx: numberPx * 2,
        tickLength,
        tickGap,
        showTickNumbers: true,
        textColor: [
          textColor[0],
          textColor[1],
          textColor[2],
          textColor[3] ?? 1,
        ],
      })
      const batch = font.buildTextItems(items)
      if (batch.count > 0) labels.push(batch)
      continue
    }
    for (const t of rulerTickLabels(
      sx,
      sy,
      ex,
      ey,
      distance,
      tickLength,
      numberPx,
      tickGap,
    )) {
      const b = font.buildText(
        t.str,
        t.x,
        t.y,
        1,
        textColor,
        0.5,
        0.5,
        undefined,
        numberPx,
      )
      if (b.count > 0) labels.push(b)
    }
    const at = rulerLengthLabel(sx, sy, ex, ey, tickLength)
    const batch = font.buildText(
      label,
      at.x,
      at.y,
      1,
      textColor,
      at.anchorX,
      at.anchorY,
      textBack,
      labelPx,
    )
    if (batch.count > 0) labels.push(batch)
  }
  return { lines, labels }
}
