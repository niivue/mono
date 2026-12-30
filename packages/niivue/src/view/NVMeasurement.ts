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
  let label =
    dist > 0 && dist < 0.1
      ? String(Number(dist.toPrecision(3)))
      : dist.toFixed(decimals)
  if (showUnits) label += ` ${unit}`
  return label
}

type XY = { x: number; y: number }

/**
 * Where a bidirectional measurement's label points, in the axes' own
 * coordinates (a volume's slice mm, a slide's pixels: unchanged by pan and
 * zoom, so a view change cannot flip it): from where the axes cross, between
 * the shorter half of each axis, so the label covers the least of what was
 * measured. `dir` is a unit vector.
 */
export function bidirectionalLabelDir(
  start: XY,
  end: XY,
  start2: XY,
  end2: XY,
): { cross: XY; dir: XY } {
  const [ux, uy] = [end.x - start.x, end.y - start.y]
  const [vx, vy] = [end2.x - start2.x, end2.y - start2.y]
  const [wx, wy] = [start2.x - start.x, start2.y - start.y]
  const ulen = Math.hypot(ux, uy)
  const det = ux * vy - uy * vx
  const t = (wx * vy - wy * vx) / det
  const s = (wx * uy - wy * ux) / det
  // Axes that do not cross (two separate drags) or are parallel (t and s
  // NaN or infinite): the long axis's midpoint. The margin keeps a short axis
  // that editing clamped to the long axis's end crossing there.
  const inside = (v: number) => v >= -1e-6 && v <= 1 + 1e-6
  const tc = Math.min(Math.max(t, 0), 1)
  const cross =
    inside(t) && inside(s)
      ? { x: start.x + tc * ux, y: start.y + tc * uy }
      : { x: start.x + ux / 2, y: start.y + uy / 2 }
  // Lengths below this are float residue (an endpoint on the crossing).
  const tiny = 1e-6 * (ulen + Math.hypot(vx, vy))
  const arm = (p: XY) => {
    const dx = p.x - cross.x
    const dy = p.y - cross.y
    const len = Math.hypot(dx, dy)
    return len <= tiny
      ? { len: 0, x: 0, y: 0 }
      : { len, x: dx / len, y: dy / len }
  }
  // The shorter half; on a tie (automatic axes bisect each other) the one
  // pointing towards +x or +y in shape coordinates, else the second endpoint.
  const shorter = (p: XY, q: XY) => {
    const a = arm(p)
    const b = arm(q)
    const d = a.x + a.y - (b.x + b.y)
    const [short, other] =
      Math.abs(a.len - b.len) > tiny
        ? a.len < b.len
          ? [a, b]
          : [b, a]
        : d > 1e-3
          ? [a, b]
          : [b, a]
    // A zero-length half (the crossing at an end) points beyond that end.
    return short.len ? short : { len: 0, x: -other.x, y: -other.y }
  }
  const a = shorter(start, end)
  const b = shorter(start2, end2)
  let [sx, sy] = [a.x + b.x, a.y + b.y]
  if (Math.hypot(sx, sy) < 1e-3) {
    // The halves cancel (collinear axes): beside the long axis.
    const len = ulen || 1
    ;[sx, sy] = [-uy / len, ux / len]
  }
  const n = Math.hypot(sx, sy) || 1
  return { cross, dir: { x: sx / n, y: sy / n } }
}

/**
 * A label `gap` px from `cross` towards `tip` (both on screen), growing away
 * from `cross`: buildText's anchor, easing to centred as the direction nears
 * an axis (continuous, so no rounding can flip it).
 */
export function labelAway(
  cross: XY,
  tip: XY,
  gap: number,
): { x: number; y: number; anchor: [number, number] } {
  const n = Math.hypot(tip.x - cross.x, tip.y - cross.y) || 1
  const [dx, dy] = [(tip.x - cross.x) / n, (tip.y - cross.y) / n]
  const side = (d: number) => 0.5 - 0.5 * Math.min(Math.max(d / 0.25, -1), 1)
  return {
    x: cross.x + dx * gap,
    y: cross.y + dy * gap,
    anchor: [side(dx), side(dy)],
  }
}

/**
 * Shift a `w` x `h` text block anchored at (x, y) by `anchor` (buildText's)
 * so it lies `pad` px inside `bounds` [x0, y0, x1, y1] (room for its backing
 * or outline); its left/top edge wins when it does not fit.
 */
export function fitLabel(
  x: number,
  y: number,
  w: number,
  h: number,
  anchor: [number, number],
  bounds: [number, number, number, number],
  pad = 0,
): XY {
  const fit = (v: number, size: number, lo: number, hi: number, a: number) =>
    Math.max(lo + pad + a * size, Math.min(v, hi - pad - (1 - a) * size))
  return {
    x: fit(x, w, bounds[0], bounds[2], anchor[0]),
    y: fit(y, h, bounds[1], bounds[3], anchor[1]),
  }
}

/** Whether segment p-q touches `bounds` [x0, y0, x1, y1] (Liang-Barsky). */
export function segmentInBounds(
  p: XY,
  q: XY,
  [x0, y0, x1, y1]: [number, number, number, number],
): boolean {
  const dx = q.x - p.x
  const dy = q.y - p.y
  let t0 = 0
  let t1 = 1
  for (const [d, room] of [
    [-dx, p.x - x0],
    [dx, x1 - p.x],
    [-dy, p.y - y0],
    [dy, y1 - p.y],
  ] as const) {
    if (d === 0) {
      if (room < 0) return false
    } else if (d < 0) t0 = Math.max(t0, room / d)
    else t1 = Math.min(t1, room / d)
  }
  return t0 <= t1
}

/** Translucent backing that keeps measurement text readable on any image. */
export function measureTextBack(textColor: number[]): number[] {
  // Fades with the text, so a hidden label leaves no box.
  const alpha = 0.5 * (textColor[3] ?? 1)
  return textColor[0] + textColor[1] + textColor[2] > 0.8
    ? [0, 0, 0, alpha]
    : [1, 1, 1, alpha]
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
  'fontPx' | 'buildText' | 'buildTextItems' | 'measureText'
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
