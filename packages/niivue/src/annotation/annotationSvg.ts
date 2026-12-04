// Serialize voxel vector annotations to a standalone SVG. This is the volume
// analog of SlideVectorLayer.toSVG: annotation polygons live in slice-plane mm
// coordinates (two of the three axes, per sliceType), so we emit one `<path>`
// per polygon (outer ring + holes via fill-rule="evenodd"). y is flipped so the
// export reads the same way up as the on-screen slice (SVG y grows downward, mm
// y grows upward).
//
// A plane's two in-plane axes differ per sliceType (axial x/y, coronal x/z,
// sagittal y/z), so shapes on different planes cannot share one coordinate
// frame. Each plane becomes its own `<g>` panel, laid out left-to-right.
//
// Path coordinates are PANEL-LOCAL (mm scale, origin at the panel's bounding-box
// corner), not absolute mm. Each `<g>` carries `data-origin-mm="minX maxY"` so a
// consumer can recover mm: `mmX = xLocal + minX`, `mmY = maxY - yLocal`.

import type { UIKitFontMetrics } from '@niivue/uikit'
import { textOf, textScaleOf } from '@/annotation/shapes'
import { isAnnotationOnPlane } from '@/annotation/sliceProjection'
import { ubuntu } from '@/assets/fonts/ubuntu'
import { log } from '@/logger'
import { sliceTypeDim } from '@/NVConstants'
import { svgNumber } from '@/NVSvg'
import type { VectorAnnotation } from '@/NVTypes'

export interface AnnotationsToSVGParams {
  annotations: readonly VectorAnnotation[]
  // Only export annotations on this slice plane (AXIAL/CORONAL/SAGITTAL). Omit
  // to export every plane present, each in its own `<g>` panel.
  sliceType?: number
  // When given, restrict to annotations whose slicePosition is within
  // `tolerance` mm of this depth. Omit to export every annotation on the plane.
  // REQUIRES `sliceType`: a slicePosition is a depth along that plane's own axis
  // (z for axial, y for coronal, x for sagittal), so it is meaningless applied
  // across planes. Passing it without `sliceType` warns and is ignored.
  slicePosition?: number
  // The volume's slice plane at `slicePosition` (oblique on a tilted volume),
  // as the viewer places shapes; the axis-aligned plane at that depth otherwise.
  plane?: { normal: ArrayLike<number>; point: ArrayLike<number> } | null
  tolerance?: number
  // Padding (mm) added around each panel's bounding box. Negative is clamped to 0
  // (it would invert the panel and emit a negative viewBox width).
  pad?: number
  // The font text is measured with; the default UI font (Ubuntu) when omitted.
  metrics?: UIKitFontMetrics
}

const PLANE_NAMES: Record<number, string> = {
  0: 'AXIAL',
  1: 'CORONAL',
  2: 'SAGITTAL',
}

const EMPTY_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" width="1" height="1">\n</svg>\n'

const rgba = (c: [number, number, number, number]): string => {
  const chan = (n: number): number =>
    Number.isFinite(n) ? Math.round(Math.max(0, Math.min(1, n)) * 255) : 0
  // A malformed alpha renders opaque rather than silently invisible.
  const alpha = Number.isFinite(c[3]) ? Math.max(0, Math.min(1, c[3])) : 1
  return `rgba(${chan(c[0])},${chan(c[1])},${chan(c[2])},${alpha})`
}

// Text size in mm (times textScale): an export has no screen px to match.
const TEXT_MM = 4

// A text annotation's lines and box in mm, left-middle at its anchor.
function textLayout(
  ann: VectorAnnotation,
  metrics: UIKitFontMetrics,
): {
  lines: string[]
  widths: number[]
  size: number
  box: { x: number; y: number }[]
} {
  const lines = textOf(ann).split('\n')
  const size = TEXT_MM * textScaleOf(ann)
  const { x, y } = ann.shape?.end ?? { x: 0, y: 0 }
  // A glyph the atlas lacks (e.g. CJK) still takes room in the SVG's own font: 1 em.
  const widths = lines.map((l) =>
    [...l].reduce((w, ch) => w + (metrics.glyphs.get(ch)?.xadv ?? 1) * size, 0),
  )
  const w = Math.max(...widths)
  const h = (1.3 * size * lines.length) / 2
  const box = [
    { x, y: y - h },
    { x: x + w, y: y - h },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
  return { lines, widths, size, box }
}

// XML 1.0 forbids C0 controls other than tab and newlines: one would void the
// whole SVG, so they are dropped.
const escapeXml = (str: string): string =>
  str.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripped on purpose
    /[&<>"\x00-\x08\x0B\x0C\x0E-\x1F]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? '',
  )

interface Panel {
  sliceType: number
  annotations: VectorAnnotation[]
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** Bounding box over every point of every polygon. Null when there is no geometry. */
function boundsOf(
  annotations: readonly VectorAnnotation[],
  metrics: UIKitFontMetrics,
): {
  minX: number
  minY: number
  maxX: number
  maxY: number
} | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ann of annotations) {
    const polygons =
      ann.shape?.type === 'text'
        ? [{ outer: textLayout(ann, metrics).box, holes: [] }]
        : ann.polygons
    for (const poly of polygons) {
      for (const ring of [poly.outer, ...poly.holes]) {
        for (const p of ring) {
          if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
          if (p.x < minX) minX = p.x
          if (p.y < minY) minY = p.y
          if (p.x > maxX) maxX = p.x
          if (p.y > maxY) maxY = p.y
        }
      }
    }
  }
  if (!Number.isFinite(minX)) return null
  return { minX, minY, maxX, maxY }
}

/**
 * Serialize the matching vector annotations to an SVG string. Returns a valid
 * empty-body SVG when nothing matches. Each polygon becomes a `<path>` filled
 * with the annotation's fill color and stroked with its stroke color, inside a
 * `<g>` for its slice plane.
 */
export function annotationsToSVG(params: AnnotationsToSVGParams): string {
  const { annotations, sliceType, slicePosition, tolerance = 0.5 } = params
  const rawPad = params.pad ?? 2
  const pad = Number.isFinite(rawPad) ? Math.max(0, rawPad) : 0
  const metrics = params.metrics ?? ubuntu.metrics

  // A depth only means something within one plane (z for axial, y for coronal,
  // x for sagittal), so an all-planes export cannot honor it.
  let depth = slicePosition
  if (depth !== undefined && sliceType === undefined) {
    log.warn(
      'annotationsToSVG: slicePosition ignored without a sliceType — a slice depth is measured along its own plane axis, so it cannot select across planes.',
    )
    depth = undefined
  }
  // The plane at `depth`, tested as the renderer tests a tile: the given
  // volume plane, else the axis-aligned one.
  const axis = sliceType === undefined ? -1 : sliceTypeDim(sliceType)
  const axisPlane = (v: number) => [0, 1, 2].map((i) => (i === axis ? v : 0))
  const planeNormal = params.plane?.normal ?? axisPlane(1)
  const planePoint = params.plane?.point ?? axisPlane(depth ?? 0)

  const selected = annotations.filter(
    (a) =>
      (sliceType === undefined || a.sliceType === sliceType) &&
      // Text is laid out from its anchor, so it needs no region polygons.
      (a.polygons.length > 0 || (a.shape?.type === 'text' && !!a.shape.end)) &&
      (depth === undefined ||
        isAnnotationOnPlane(a, planeNormal, planePoint, tolerance)),
  )

  // One panel per slice plane, in ascending plane order.
  const byPlane = new Map<number, VectorAnnotation[]>()
  for (const ann of selected) {
    const list = byPlane.get(ann.sliceType)
    if (list) list.push(ann)
    else byPlane.set(ann.sliceType, [ann])
  }
  const panels: Panel[] = []
  for (const plane of [...byPlane.keys()].sort((a, b) => a - b)) {
    const anns = byPlane.get(plane) ?? []
    const b = boundsOf(anns, metrics)
    if (!b) continue
    panels.push({
      sliceType: plane,
      annotations: anns,
      minX: b.minX - pad,
      minY: b.minY - pad,
      maxX: b.maxX + pad,
      maxY: b.maxY + pad,
    })
  }
  if (panels.length === 0) return EMPTY_SVG

  const gap = pad * 2
  const totalWidth =
    panels.reduce((sum, p) => sum + (p.maxX - p.minX), 0) +
    gap * (panels.length - 1)
  const totalHeight = Math.max(...panels.map((p) => p.maxY - p.minY))

  const groups: string[] = []
  let dx = 0
  for (const panel of panels) {
    // Panel-local coordinates: shift x to the panel's left edge and flip y
    // within the panel's own bounds, so the panel sits at its own (0,0).
    const lx = (x: number): number => x - panel.minX
    const ly = (y: number): number => panel.maxY - y

    const ringPath = (ring: { x: number; y: number }[]): string => {
      // Drop non-finite vertices rather than letting svgNumber map them to 0 —
      // that would move them to the panel's origin and silently distort the shape
      // (a self-intersecting ring changes what fill-rule="evenodd" fills).
      const finite = ring.filter(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
      )
      if (finite.length === 0) return ''
      const pts = finite
        .map(
          (p, i) =>
            `${i === 0 ? 'M' : 'L'} ${svgNumber(lx(p.x))} ${svgNumber(ly(p.y))}`,
        )
        .join(' ')
      return `${pts} Z`
    }

    const paths: string[] = []
    for (const ann of panel.annotations) {
      const fill = rgba(ann.style.fillColor)
      const stroke = rgba(ann.style.strokeColor)
      // A non-finite stroke width falls back to SVG's initial value (1), not 0 —
      // a 0-width stroke is invisible, which reads as "the export is broken".
      const sw = svgNumber(ann.style.strokeWidth, 1)
      if (ann.shape?.type === 'text') {
        const { lines, widths, size, box } = textLayout(ann, metrics)
        // box[3]: its top-left, in mm with y up.
        const top = box[3] as { x: number; y: number }
        lines.forEach((line, i) => {
          const y = ly(top.y) + size * (1 + 1.3 * i)
          // textLength fits the viewer's font to the measured box, which framed the viewBox.
          const fit = widths[i]
            ? ` textLength="${svgNumber(widths[i])}" lengthAdjust="spacingAndGlyphs"`
            : ''
          paths.push(
            `    <text x="${svgNumber(lx(top.x))}" y="${svgNumber(y)}" font-size="${svgNumber(size)}"${fit} fill="${stroke}">${escapeXml(line)}</text>`,
          )
        })
        continue
      }
      for (const poly of ann.polygons) {
        const d = [poly.outer, ...poly.holes]
          .map(ringPath)
          .filter(Boolean)
          .join(' ')
        if (!d) continue
        paths.push(
          `    <path d="${d}" fill="${fill}" fill-rule="evenodd" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
        )
      }
    }
    const name = PLANE_NAMES[panel.sliceType] ?? 'UNKNOWN'
    // Panel coordinates are local, so record the mm origin they were shifted from:
    // mmX = xLocal + originX, mmY = originY - yLocal. Without this the export is
    // not invertible back to mm.
    const originMM = `${svgNumber(panel.minX)} ${svgNumber(panel.maxY)}`
    groups.push(
      `  <g data-slice-type="${svgNumber(panel.sliceType)}" data-slice-plane="${name}" data-origin-mm="${originMM}" transform="translate(${svgNumber(dx)} 0)">\n${paths.join('\n')}\n  </g>`,
    )
    dx += panel.maxX - panel.minX + gap
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgNumber(totalWidth)} ${svgNumber(totalHeight)}" width="${svgNumber(totalWidth)}" height="${svgNumber(totalHeight)}">\n${groups.join('\n')}\n</svg>\n`
}
