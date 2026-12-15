import type {
  AnnotationPoint,
  AnnotationTool,
  BezierNode,
  PolygonWithHoles,
  VectorAnnotation,
} from '@/NVTypes'
import type { ShapeBoundsUpdate } from './selection'

const ELLIPSE_SEGMENTS = 64

export function ellipseRing(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  n = ELLIPSE_SEGMENTS,
): PolygonWithHoles[] {
  const outer: AnnotationPoint[] = []
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2
    outer.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry })
  }
  return [{ outer, holes: [] }]
}

export function isCircleTool(tool: AnnotationTool): boolean {
  return tool === 'circle' || tool === 'measureCircle'
}

/** Rectangles, ellipses and circles, which are built on two world axes. */
export function isBoxTool(tool: AnnotationTool): boolean {
  return (
    isCircleTool(tool) ||
    tool === 'ellipse' ||
    tool === 'measureEllipse' ||
    tool === 'rectangle' ||
    tool === 'measureRect'
  )
}

function generateEllipse(
  start: AnnotationPoint,
  end: AnnotationPoint,
): PolygonWithHoles[] {
  const cx = (start.x + end.x) / 2
  const cy = (start.y + end.y) / 2
  const rx = Math.abs(end.x - start.x) / 2
  const ry = Math.abs(end.y - start.y) / 2
  if (rx < 0.25 && ry < 0.25) return []
  return ellipseRing(cx, cy, rx, ry)
}

function generateRectangle(
  start: AnnotationPoint,
  end: AnnotationPoint,
): PolygonWithHoles[] {
  const dx = Math.abs(end.x - start.x)
  const dy = Math.abs(end.y - start.y)
  if (dx < 0.25 && dy < 0.25) return []
  const minX = Math.min(start.x, end.x)
  const minY = Math.min(start.y, end.y)
  const maxX = Math.max(start.x, end.x)
  const maxY = Math.max(start.y, end.y)
  const outer: AnnotationPoint[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ]
  return [{ outer, holes: [] }]
}

function perp(dx: number, dy: number, len: number): [number, number] {
  const d = Math.sqrt(dx * dx + dy * dy)
  if (d < 1e-9) return [0, 0]
  return [(-dy / d) * len, (dx / d) * len]
}

/**
 * A line as a thin rectangle `width` wide. Shorter than `minLength` (a click
 * with the line tool, by default) it is nothing; a measured line passes 0, as
 * any nonzero distance it measures is kept.
 */
function generateLine(
  start: AnnotationPoint,
  end: AnnotationPoint,
  width: number,
  minLength = 0.25,
): PolygonWithHoles[] {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const len = Math.sqrt(dx * dx + dy * dy)
  if (len === 0 || len < minLength) return []
  const hw = width / 2
  const [px, py] = perp(dx, dy, hw)
  const outer: AnnotationPoint[] = [
    { x: start.x + px, y: start.y + py },
    { x: end.x + px, y: end.y + py },
    { x: end.x - px, y: end.y - py },
    { x: start.x - px, y: start.y - py },
  ]
  return [{ outer, holes: [] }]
}

function generateArrow(
  start: AnnotationPoint,
  end: AnnotationPoint,
  width: number,
): PolygonWithHoles[] {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const len = Math.sqrt(dx * dx + dy * dy)
  if (len < 0.5) return []
  // Normalize direction
  const ux = dx / len
  const uy = dy / len
  const hw = width / 2
  const headWidth = width * 1.5
  let headLength = width * 4
  if (headLength > len * 0.5) headLength = len * 0.5
  // Shaft end (where arrowhead starts)
  const shaftEndX = end.x - ux * headLength
  const shaftEndY = end.y - uy * headLength
  const [px, py] = perp(dx, dy, hw)
  const [hpx, hpy] = perp(dx, dy, headWidth)
  // 7-point polygon: shaft left → shaft right → head base right → tip → head base left
  const outer: AnnotationPoint[] = [
    { x: start.x + px, y: start.y + py },
    { x: shaftEndX + px, y: shaftEndY + py },
    { x: shaftEndX + hpx, y: shaftEndY + hpy },
    { x: end.x, y: end.y },
    { x: shaftEndX - hpx, y: shaftEndY - hpy },
    { x: shaftEndX - px, y: shaftEndY - py },
    { x: start.x - px, y: start.y - py },
  ]
  return [{ outer, holes: [] }]
}

export function constrainCircleEnd(
  start: AnnotationPoint,
  end: AnnotationPoint,
): AnnotationPoint {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const size = Math.max(Math.abs(dx), Math.abs(dy))
  return {
    x: start.x + Math.sign(dx || 1) * size,
    y: start.y + Math.sign(dy || 1) * size,
  }
}

/**
 * The box corners a drag from `start` to `end` stores for a two-point shape.
 * Circles are square boxes. With `fromCenter` (OHIF/cornerstone's gesture)
 * `start` is the centre: an ellipse's `end` is a corner, a circle's a point on
 * the rim. Shapes stay stored as corners, so selection, resize and erase are
 * unchanged. An arrow points at where the drag began (as in OHIF): its stored
 * `end`, the tip, is the press. `isSquare` (Shift) makes a rectangle a square
 * and an ellipse a circle.
 */
export function dragCorners(
  tool: AnnotationTool,
  start: AnnotationPoint,
  end: AnnotationPoint,
  fromCenter: boolean,
  isSquare = false,
): [AnnotationPoint, AnnotationPoint] {
  if (tool === 'arrow') return [end, start]
  const circle = isCircleTool(tool)
  if (isSquare && !circle && isBoxTool(tool))
    end = constrainCircleEnd(start, end)
  if (
    !fromCenter ||
    !(circle || tool === 'ellipse' || tool === 'measureEllipse')
  )
    return [start, circle ? constrainCircleEnd(start, end) : end]
  const r = circle ? Math.hypot(end.x - start.x, end.y - start.y) : 0
  const dx = circle ? r : Math.abs(end.x - start.x)
  const dy = circle ? r : Math.abs(end.y - start.y)
  return [
    { x: start.x - dx, y: start.y - dy },
    { x: start.x + dx, y: start.y + dy },
  ]
}

function generateCircle(
  start: AnnotationPoint,
  end: AnnotationPoint,
): PolygonWithHoles[] {
  const constrained = constrainCircleEnd(start, end)
  const cx = (start.x + constrained.x) / 2
  const cy = (start.y + constrained.y) / 2
  const r = Math.abs(constrained.x - start.x) / 2
  if (r < 0.25) return []
  return ellipseRing(cx, cy, r, r)
}

// As cornerstone's SplineROI resolution, so spline areas agree.
const SPLINE_SAMPLES_PER_SEGMENT = 20

// Catmull-Rom interpolation of one segment p1->p2 (p0/p3 are the neighbours).
function catmullRom(
  p0: AnnotationPoint,
  p1: AnnotationPoint,
  p2: AnnotationPoint,
  p3: AnnotationPoint,
  t: number,
): AnnotationPoint {
  const t2 = t * t
  const t3 = t2 * t
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t2 +
      (-a + 3 * b - 3 * c + d) * t3)
  return {
    x: f(p0.x, p1.x, p2.x, p3.x),
    y: f(p0.y, p1.y, p2.y, p3.y),
  }
}

/**
 * A closed Catmull-Rom spline through the control points, sampled to a smooth
 * polygon (for SplineROI / livewire contours placed by multi-click). Needs at
 * least 3 points to enclose an area; fewer returns no polygon.
 */
export function generateSplineFromPoints(
  points: readonly AnnotationPoint[],
): PolygonWithHoles[] {
  const n = points.length
  if (n < 3) return []
  const idx = (i: number) => ((i % n) + n) % n
  const outer: AnnotationPoint[] = []
  for (let i = 0; i < n; i++) {
    const p0 = points[idx(i - 1)] as AnnotationPoint
    const p1 = points[idx(i)] as AnnotationPoint
    const p2 = points[idx(i + 1)] as AnnotationPoint
    const p3 = points[idx(i + 2)] as AnnotationPoint
    for (let s = 0; s < SPLINE_SAMPLES_PER_SEGMENT; s++) {
      outer.push(catmullRom(p0, p1, p2, p3, s / SPLINE_SAMPLES_PER_SEGMENT))
    }
  }
  return [{ outer, holes: [] }]
}

/**
 * A closed cubic Bézier through `nodes` (each segment runs from one anchor's
 * out handle to the next one's in handle), sampled as the spline is.
 */
export function generateBezierFromNodes(
  nodes: readonly BezierNode[],
): PolygonWithHoles[] {
  const n = nodes.length
  if (n < 2) return []
  const outer: AnnotationPoint[] = []
  for (let i = 0; i < n; i++) {
    const a = nodes[i] as BezierNode
    const b = nodes[(i + 1) % n] as BezierNode
    for (let s = 0; s < SPLINE_SAMPLES_PER_SEGMENT; s++) {
      const t = s / SPLINE_SAMPLES_PER_SEGMENT
      const u = 1 - t
      const [w0, w1, w2, w3] = [
        u * u * u,
        3 * u * u * t,
        3 * u * t * t,
        t * t * t,
      ]
      outer.push({
        x: w0 * a.anchor.x + w1 * a.out.x + w2 * b.in.x + w3 * b.anchor.x,
        y: w0 * a.anchor.y + w1 * a.out.y + w2 * b.in.y + w3 * b.anchor.y,
      })
    }
  }
  return [{ outer, holes: [] }]
}

/**
 * A closed polygon straight from a dense point list (the live-wire snapped path),
 * with no smoothing. Needs at least 3 points to enclose an area.
 */
export function generatePolygonFromPoints(
  points: readonly AnnotationPoint[],
): PolygonWithHoles[] {
  if (points.length < 3) return []
  return [{ outer: points.map((p) => ({ x: p.x, y: p.y })), holes: [] }]
}

export function generateShape(
  tool: AnnotationTool,
  start: AnnotationPoint,
  end: AnnotationPoint,
  strokeWidth: number,
): PolygonWithHoles[] {
  switch (tool) {
    case 'ellipse':
    case 'measureEllipse':
      return generateEllipse(start, end)
    case 'rectangle':
    case 'measureRect':
      return generateRectangle(start, end)
    case 'line':
      return generateLine(start, end, strokeWidth)
    case 'measureLine':
      // Any nonzero length a measurement measures is kept, drawn or edited.
      return generateLine(start, end, strokeWidth, 0)
    case 'arrow':
      return generateArrow(start, end, strokeWidth)
    case 'circle':
    case 'measureCircle':
      return generateCircle(start, end)
    case 'measurePoint':
    case 'text':
      // A dot of radius strokeWidth mm; 16 sides suffice at that size.
      return ellipseRing(end.x, end.y, strokeWidth, strokeWidth, 16)
    default:
      return []
  }
}

/**
 * A bidirectional's automatic short axis: perpendicular through the long axis
 * midpoint, 2/3 its length (cornerstone's default width).
 */
export function bidirectionalShortAxis(
  start: AnnotationPoint,
  end: AnnotationPoint,
): { start: AnnotationPoint; end: AnnotationPoint } {
  const mx = (start.x + end.x) / 2
  const my = (start.y + end.y) / 2
  // The long axis rotated 90 degrees, scaled to 1/3 its length per side.
  const px = -(end.y - start.y) / 3
  const py = (end.x - start.x) / 3
  return {
    start: { x: mx - px, y: my - py },
    end: { x: mx + px, y: my + py },
  }
}

/** The outline a shape draws: a bezier from its nodes, others from bounds. */
export function shapeOutline(
  shape: { type: AnnotationTool } & ShapeBoundsUpdate,
  strokeWidth: number,
): PolygonWithHoles[] {
  return shape.nodes
    ? generateBezierFromNodes(shape.nodes)
    : generateShape(
        shape.type,
        shape.start,
        shape.end,
        shape.width ?? strokeWidth,
      )
}

/**
 * True when the eraser has cut into a drawn shape: its polygons no longer match
 * the outline its bounds (a bezier: its nodes) generate. Only shapes that can
 * be rebuilt (rect, ellipse, circle, line, arrow, bezier) are judged; contours,
 * bidirectional, text and freehand annotations return false.
 */
export function isAnnotationErased(
  ann: VectorAnnotation,
  strokeWidth = ann.style.strokeWidth,
): boolean {
  const { shape } = ann
  // Text is laid out from its end, whatever its polygons (MCP may give none).
  if (!shape || shape.type === 'text') return false
  const intact = shapeOutline(shape, strokeWidth)
  return (
    intact.length > 0 && JSON.stringify(intact) !== JSON.stringify(ann.polygons)
  )
}

/** `textScale`, or 1 when a document's value is unusable (non-finite, <= 0). */
export const textScaleOf = ({ textScale = 1 }: { textScale?: number }) =>
  textScale > 0 && Number.isFinite(textScale) ? textScale : 1

// Blank text (empty, spaces, newlines) draws no glyphs, so no box: show a placeholder.
export const textOf = ({ text }: { text?: string }) =>
  text?.trim() ? text : 'Text'
