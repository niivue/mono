// A UIKit text label: free text placed on any canvas, anchored at its left
// middle, optionally on a backing. `layoutTextLabel` measures it once; its box
// is exactly what is drawn (the backing, padding included), so a host picks
// and moves the label by that box. `buildTextLabel` turns a layout into draw
// data. Pure and unit-testable; the overlay (textLabelOverlay.ts) drags it, and
// NiiVue draws its text annotations with the same two functions.

import type { UIKitGeometry } from './overlayParts'
import { buildRect, rectContains, type UIKitBox } from './rect'
import { scaleKeys } from './style'
import type { UIKitFontMetrics } from './text/font'
import { capHeight, measureWidth, type RGBA } from './text/layout'

export interface TextLabelStyle {
  /** Text height (em size) in pixels. */
  sizePx: number
  color: RGBA
  /** Text outline width in pixels; 0 for none. */
  outlineWidthPx: number
  /** Backing colour; fully transparent draws none. */
  background: RGBA
}

export const DEFAULT_TEXT_LABEL_STYLE: TextLabelStyle = {
  sizePx: 16,
  color: [1, 1, 1, 1],
  outlineWidthPx: 2,
  background: [0, 0, 0, 0],
}

export interface TextLabelSpec {
  id: string
  /** The left middle of the text, in pixels. */
  x: number
  y: number
  /** One line per `\n`. */
  text: string
  /** False: still drawn, but not pressed or dragged (like a disabled button). */
  enabled?: boolean
  style?: Partial<TextLabelStyle>
  /** The pointer went down on the label (to select it, or open a menu). */
  onPress?: (id: string) => void
  /** A drag ended with the label at a new left middle, in spec units. */
  onMove?: (id: string, x: number, y: number) => void
}

export interface TextLabelLayout extends UIKitBox {
  /** Each line's baseline start. */
  rows: { str: string; x: number; y: number }[]
  /** The style lengths the rows were laid out at. */
  sizePx: number
  outlineWidthPx: number
  color: RGBA
  background: RGBA
}

// Line pitch, backing padding and corner radius in ems: NiiVue's boxed labels'.
const LINE_HEIGHT = 1.2
const PADDING = 0.3
const RADIUS = 0.25

export function scaleTextLabel(
  spec: TextLabelSpec,
  style: TextLabelStyle,
  k: number,
): { spec: TextLabelSpec; style: TextLabelStyle } {
  if (k === 1) return { spec, style }
  return {
    spec: scaleKeys(spec, ['x', 'y'], k),
    style: scaleKeys(style, ['sizePx', 'outlineWidthPx'], k),
  }
}

export function layoutTextLabel(
  spec: TextLabelSpec,
  style: TextLabelStyle,
  metrics: UIKitFontMetrics,
): TextLabelLayout {
  const { sizePx } = style
  const lines = spec.text.split('\n')
  const lead = LINE_HEIGHT * sizePx
  const pad = PADDING * sizePx
  const top = spec.y - (lines.length * lead) / 2
  // Capitals centred in each line, whatever the string's descenders.
  const drop = (lead + capHeight(metrics) * sizePx) / 2
  const width = Math.max(...lines.map((l) => measureWidth(metrics, l, sizePx)))
  return {
    x: spec.x - pad,
    y: top - pad,
    width: width + 2 * pad,
    height: lines.length * lead + 2 * pad,
    rows: lines.map((str, i) => ({ str, x: spec.x, y: top + drop + i * lead })),
    sizePx,
    outlineWidthPx: style.outlineWidthPx,
    color: style.color,
    background: style.background,
  }
}

export const textLabelContains = rectContains

export function buildTextLabel(layout: TextLabelLayout): UIKitGeometry {
  const { sizePx, outlineWidthPx, color, background } = layout
  return {
    rects:
      background[3] > 0
        ? [buildRect({ ...layout, radius: RADIUS * sizePx, fill: background })]
        : [],
    lines: [],
    text: layout.rows.map((row) => ({ ...row, sizePx, color, outlineWidthPx })),
  }
}
