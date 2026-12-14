import { describe, expect, test } from 'bun:test'
import type { AnnotationPoint, VectorAnnotation } from '@/NVTypes'
import { clipperSubtractBrush } from './clipper'
import {
  bidirectionalShortAxis,
  dragCorners,
  generateBezierFromNodes,
  generateShape,
  generateSplineFromPoints,
  isAnnotationErased,
  textScaleOf,
} from './shapes'

describe('generateSplineFromPoints', () => {
  test('returns no polygon for fewer than 3 control points', () => {
    expect(generateSplineFromPoints([])).toEqual([])
    expect(generateSplineFromPoints([{ x: 0, y: 0 }])).toEqual([])
    expect(
      generateSplineFromPoints([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ]),
    ).toEqual([])
  })

  test('produces a closed sampled polygon through the control points', () => {
    const pts: AnnotationPoint[] = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ]
    const [poly] = generateSplineFromPoints(pts)
    expect(poly).toBeDefined()
    if (!poly) throw new Error('no polygon')
    // 4 control points * 20 samples per segment.
    expect(poly.outer.length).toBe(80)
    expect(poly.holes).toEqual([])
    // The spline passes through each control point at segment starts (t=0).
    expect(poly.outer[0]).toEqual({ x: 0, y: 0 })
    expect(poly.outer[20]).toEqual({ x: 10, y: 0 })
    expect(poly.outer[40]).toEqual({ x: 10, y: 10 })
    expect(poly.outer[60]).toEqual({ x: 0, y: 10 })
  })

  test('stays within the control-point bounding box (no wild overshoot)', () => {
    const pts: AnnotationPoint[] = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ]
    const [poly] = generateSplineFromPoints(pts)
    if (!poly) throw new Error('no polygon')
    for (const p of poly.outer) {
      expect(p.x).toBeGreaterThanOrEqual(-5)
      expect(p.x).toBeLessThanOrEqual(25)
      expect(p.y).toBeGreaterThanOrEqual(-5)
      expect(p.y).toBeLessThanOrEqual(25)
    }
  })
})

describe('isAnnotationErased', () => {
  const start = { x: 0, y: 0 }
  const end = { x: 10, y: 5 }
  const rect = (polygons = generateShape('measureRect', start, end, 1)) =>
    ({
      polygons,
      style: { strokeWidth: 1 },
      shape: { type: 'measureRect', start, end },
    }) as unknown as VectorAnnotation

  test('an intact shape is not erased', () => {
    expect(isAnnotationErased(rect())).toBe(false)
  })

  test('a text note is never erased, even with no polygons', () => {
    const text = {
      ...rect([]),
      shape: { type: 'text', start: end, end },
    } as VectorAnnotation
    expect(isAnnotationErased(text)).toBe(false)
  })

  test('a shape whose polygons were cut is erased', () => {
    const cut = [{ outer: [start, { x: 10, y: 0 }, end], holes: [] }]
    expect(isAnnotationErased(rect(cut))).toBe(true)
  })

  test('a bezier is judged against its nodes', () => {
    const corner = (x: number, y: number) => {
      const p = { x, y }
      return { anchor: p, in: p, out: p }
    }
    const nodes = [corner(0, 0), corner(10, 0), corner(5, 5)]
    const bezier = (polygons: ReturnType<typeof generateBezierFromNodes>) =>
      ({
        polygons,
        style: { strokeWidth: 1 },
        shape: { type: 'bezier', start, end, nodes },
      }) as unknown as VectorAnnotation
    expect(isAnnotationErased(bezier(generateBezierFromNodes(nodes)))).toBe(
      false,
    )
    const cut = [{ outer: [start, { x: 10, y: 0 }, end], holes: [] }]
    expect(isAnnotationErased(bezier(cut))).toBe(true)
  })

  test('a brush that passes near a shape without touching it does not erase it', () => {
    // Inside the ellipse's bounds plus the brush radius, but clear of the
    // curve: the eraser clips it, and the clip must leave it untouched.
    const ellipse = {
      ...rect(generateShape('measureEllipse', start, end, 1)),
      shape: { type: 'measureEllipse', start, end },
    } as VectorAnnotation
    const brush = [
      { x: 9.8, y: 4.8 },
      { x: 9.9, y: 4.9 },
    ]
    const polygons = ellipse.polygons.flatMap((p) =>
      clipperSubtractBrush(p, brush, 0.5),
    )
    expect(isAnnotationErased({ ...ellipse, polygons })).toBe(false)
  })

  test('a tool generateShape cannot rebuild is never erased', () => {
    const spline = { ...rect(), shape: { type: 'measureSpline', start, end } }
    expect(isAnnotationErased(spline as VectorAnnotation)).toBe(false)
  })

  test('a freehand annotation has no shape to compare', () => {
    const ann = { ...rect(), shape: undefined }
    expect(isAnnotationErased(ann)).toBe(false)
  })
})

describe('dragCorners', () => {
  const c = { x: 10, y: 20 }
  const e = { x: 13, y: 24 }
  test('from the centre: ellipse end is a corner, circle end is on the rim', () => {
    expect(dragCorners('measureEllipse', c, e, true)).toEqual([
      { x: 7, y: 16 },
      { x: 13, y: 24 },
    ])
    // |e - c| = 5
    expect(dragCorners('measureCircle', c, e, true)).toEqual([
      { x: 5, y: 15 },
      { x: 15, y: 25 },
    ])
    // Other shapes ignore it.
    expect(dragCorners('rectangle', c, e, true)).toEqual([c, e])
  })
  test('Shift squares a box on its larger side, in the drag direction', () => {
    const up = { x: 7, y: 16 }
    expect(dragCorners('rectangle', c, up, false, true)).toEqual([
      c,
      { x: 6, y: 16 },
    ])
    // From the centre: an ellipse becomes a circle.
    expect(dragCorners('ellipse', c, e, true, true)).toEqual([
      { x: 6, y: 16 },
      { x: 14, y: 24 },
    ])
  })
  test('an arrow ends (its tip) where the drag began', () => {
    expect(dragCorners('arrow', c, e, false)).toEqual([e, c])
  })
})

test('bidirectionalShortAxis: perpendicular through the midpoint, 2/3 the long axis', () => {
  // Long axis 195 mm: cornerstone's default width is 130.
  const start = { x: 0, y: 0 }
  const end = { x: 117, y: 156 }
  const short = bidirectionalShortAxis(start, end)
  const sx = short.end.x - short.start.x
  const sy = short.end.y - short.start.y
  expect(Math.hypot(sx, sy)).toBeCloseTo(130, 9)
  expect(sx * end.x + sy * end.y).toBeCloseTo(0, 9)
  expect((short.start.x + short.end.x) / 2).toBeCloseTo(58.5, 9)
  expect((short.start.y + short.end.y) / 2).toBeCloseTo(78, 9)
})

describe('textScaleOf', () => {
  test('falls back to 1 for a document value that cannot size text', () => {
    for (const bad of [Number.NaN, 0, -2, Number.POSITIVE_INFINITY])
      expect(textScaleOf({ textScale: bad })).toBe(1)
    expect(textScaleOf({})).toBe(1)
    expect(textScaleOf({ textScale: 1.5 })).toBe(1.5)
  })
})
