import {
  areaPaths,
  booleanOp,
  booleanOpWithPolyTree,
  ClipType,
  EndType,
  FillRule,
  inflatePaths,
  isPositive,
  JoinType,
  type Path64,
  type Paths64,
  type PolyPath64,
  PolyTree64,
  trimCollinear,
} from 'clipper2-ts'
import type { AnnotationPoint, PolygonWithHoles } from '@/NVTypes'

type Shape = { outer: AnnotationPoint[]; holes?: AnnotationPoint[][] }

/**
 * Steps per mm of the integer grid that clips `shapes`: 100 for anatomy,
 * which also flattens noise, and finer for smaller shapes, as far as products
 * of scaled coordinates stay exact in doubles.
 */
function gridScale(shapes: readonly Shape[]): number {
  let smallest = Infinity
  let furthest = 0
  for (const { outer, holes = [] } of shapes)
    for (const ring of [outer, ...holes]) {
      let size = 0
      for (const { x, y } of ring) {
        size = Math.max(size, Math.abs(x - ring[0].x), Math.abs(y - ring[0].y))
        furthest = Math.max(furthest, Math.abs(x), Math.abs(y))
      }
      if (size > 0) smallest = Math.min(smallest, size)
    }
  const wanted = Math.ceil(4 - Math.log10(smallest))
  const exact = Math.floor(7.5 - Math.log10(furthest || 1))
  return 10 ** Math.max(2, Math.min(wanted, exact))
}

function scaled(points: AnnotationPoint[], scale: number): Path64 {
  return points.map((p) => ({
    x: Math.round(p.x * scale),
    y: Math.round(p.y * scale),
  }))
}

// A ring doubling back on itself (a live-wire trace retracing its pixels)
// leaves collinear spikes on which clipper2-ts's sweep never ends.
function toPath64(points: AnnotationPoint[], scale: number): Path64 {
  let path = scaled(points, scale)
  for (;;) {
    const trimmed = trimCollinear(path) // may bring the next spike together
    if (trimmed.length === path.length) return path
    path = trimmed
  }
}

function fromPath64(path: Path64, scale: number): AnnotationPoint[] {
  return path.map((p) => ({ x: p.x / scale, y: p.y / scale }))
}

function reversePath(path: Path64): Path64 {
  return [...path].reverse()
}

function toSubjectPaths(
  polygons: Shape[],
  scale: number,
  reverseHoles = false,
): Paths64 {
  const paths: Paths64 = []
  for (const poly of polygons) {
    const outerPath = toPath64(poly.outer, scale)
    if (outerPath.length < 3) continue
    paths.push(isPositive(outerPath) ? outerPath : reversePath(outerPath))
    if (poly.holes) {
      for (const hole of poly.holes) {
        const holePath = toPath64(hole, scale)
        if (holePath.length < 3) continue
        if (reverseHoles) {
          paths.push(isPositive(holePath) ? reversePath(holePath) : holePath)
        } else {
          paths.push(holePath)
        }
      }
    }
  }
  return paths
}

function extractPolyTree(tree: PolyTree64, scale: number): PolygonWithHoles[] {
  const results: PolygonWithHoles[] = []
  for (let i = 0; i < tree.count; i++) {
    const outerNode = tree.child(i) as PolyPath64
    if (!outerNode.polygon || outerNode.polygon.length < 3) continue
    const holes: AnnotationPoint[][] = []
    for (let j = 0; j < outerNode.count; j++) {
      const holeNode = outerNode.child(j) as PolyPath64
      if (!holeNode.polygon || holeNode.polygon.length < 3) continue
      holes.push(fromPath64(holeNode.polygon, scale))
      if (holeNode.count > 0) {
        const nested = extractPolyTree(holeNode as unknown as PolyTree64, scale)
        results.push(...nested)
      }
    }
    results.push({ outer: fromPath64(outerNode.polygon, scale), holes })
  }
  return results
}

export function clipperUnion(polygons: Shape[]): PolygonWithHoles[] {
  if (polygons.length === 0) return []
  if (
    polygons.length === 1 &&
    (!polygons[0]?.holes || polygons[0]?.holes.length === 0)
  ) {
    return [{ outer: [...(polygons[0]?.outer ?? [])], holes: [] }]
  }
  const scale = gridScale(polygons)
  const subject = toSubjectPaths(polygons, scale, true)
  const tree = new PolyTree64()
  booleanOpWithPolyTree(ClipType.Union, subject, null, tree, FillRule.NonZero)
  return extractPolyTree(tree, scale)
}

export function clipperIntersects(a: Shape, b: Shape): boolean {
  const scale = gridScale([a, b])
  const subjectPaths = toSubjectPaths([a], scale)
  const clipPaths = toSubjectPaths([b], scale)
  const tree = new PolyTree64()
  booleanOpWithPolyTree(
    ClipType.Intersection,
    subjectPaths,
    clipPaths,
    tree,
    FillRule.EvenOdd,
  )
  return tree.count > 0
}

export function clipperDifference(
  subject: Shape,
  clip: Shape,
): PolygonWithHoles[] {
  const scale = gridScale([subject, clip])
  const subjectPaths = toSubjectPaths([subject], scale)
  const clipPaths = toSubjectPaths([clip], scale)
  const tree = new PolyTree64()
  booleanOpWithPolyTree(
    ClipType.Difference,
    subjectPaths,
    clipPaths,
    tree,
    FillRule.EvenOdd,
  )
  return extractPolyTree(tree, scale)
}

/** `subject` inside ring `clip`, even-odd: a self-crossing ring's lobes count. */
export function clipperIntersection(
  subject: PolygonWithHoles[],
  clip: AnnotationPoint[],
): PolygonWithHoles[] {
  const scale = gridScale([...subject, { outer: clip }])
  const tree = new PolyTree64()
  booleanOpWithPolyTree(
    ClipType.Intersection,
    toSubjectPaths(subject, scale),
    // A collapsed ring (under 3 points) clips everything away.
    toSubjectPaths([{ outer: clip }], scale),
    tree,
    FillRule.EvenOdd,
  )
  return extractPolyTree(tree, scale)
}

/** A stroke's size and reach, for gridScale: at least as wide as its brush. */
const brushShape = (
  [p, ...path]: AnnotationPoint[],
  radius: number,
): Shape => ({
  outer: [p, ...path, { x: p.x + 2 * radius, y: p.y }],
})

export function clipperInflatePath(
  brushPath: AnnotationPoint[],
  radius: number,
): PolygonWithHoles[] {
  if (brushPath.length === 0 || radius <= 0) return []
  const scale = gridScale([brushShape(brushPath, radius)])
  const scaledRadius = Math.round(radius * scale)
  const scaledBrush = scaled(brushPath, scale)
  const inflated = inflatePaths(
    [scaledBrush],
    scaledRadius,
    JoinType.Round,
    EndType.Round,
  )
  if (inflated.length === 0) return []
  const tree = new PolyTree64()
  booleanOpWithPolyTree(ClipType.Union, inflated, null, tree, FillRule.NonZero)
  return extractPolyTree(tree, scale)
}

export function clipperSubtractBrush(
  subject: Shape,
  brushPath: AnnotationPoint[],
  radius: number,
): PolygonWithHoles[] {
  if (brushPath.length === 0 || radius <= 0) {
    return [{ outer: [...subject.outer], holes: [...(subject.holes ?? [])] }]
  }
  const scale = gridScale([subject, brushShape(brushPath, radius)])
  const scaledRadius = Math.round(radius * scale)
  const scaledBrush = scaled(brushPath, scale)
  const inflated = inflatePaths(
    [scaledBrush],
    scaledRadius,
    JoinType.Round,
    EndType.Round,
  )
  if (inflated.length === 0) {
    return [{ outer: [...subject.outer], holes: [...(subject.holes ?? [])] }]
  }
  const subjectPaths = toSubjectPaths([subject], scale)
  // A brush that misses the subject leaves it as given: a Difference would
  // still snap every vertex to the clipper grid, and isAnnotationErased would
  // then read an untouched shape as erased.
  const hit = new PolyTree64()
  booleanOpWithPolyTree(
    ClipType.Intersection,
    subjectPaths,
    inflated,
    hit,
    FillRule.EvenOdd,
  )
  if (hit.count === 0) {
    return [{ outer: [...subject.outer], holes: [...(subject.holes ?? [])] }]
  }
  const tree = new PolyTree64()
  booleanOpWithPolyTree(
    ClipType.Difference,
    subjectPaths,
    inflated,
    tree,
    FillRule.EvenOdd,
  )
  return extractPolyTree(tree, scale)
}

/**
 * Area of an ROI as the voxel mask reads it: the union of its pieces, each
 * inside its outer ring by even-odd (pointInRing's rule, so a self-crossing
 * ring's lobes add instead of cancelling as in a signed shoelace sum) and
 * inside none of its holes.
 */
export function clipperRegionArea(polygons: PolygonWithHoles[]): number {
  const scale = gridScale(polygons)
  const region = (ring: AnnotationPoint[]) =>
    booleanOp(
      ClipType.Union,
      toSubjectPaths([{ outer: ring }], scale),
      null,
      FillRule.EvenOdd,
    )
  // Clipper's output rings wind consistently, so NonZero unions overlapping
  // holes, and overlapping pieces.
  const pieces = polygons.flatMap((poly) =>
    booleanOp(
      ClipType.Difference,
      region(poly.outer),
      poly.holes.flatMap(region),
      FillRule.NonZero,
    ),
  )
  const area = areaPaths(
    booleanOp(ClipType.Union, pieces, null, FillRule.NonZero),
  )
  return Math.abs(area) / scale ** 2
}

/**
 * A polygon set operation on two sets of polygons with holes (slice-2D mm):
 * union, difference (a minus b), intersection or xor. Overlaps within a set
 * union first (non-zero), so each set is a region.
 */
export function polygonBoolean(
  op: 'union' | 'difference' | 'intersection' | 'xor',
  a: readonly PolygonWithHoles[],
  b: readonly PolygonWithHoles[],
): PolygonWithHoles[] {
  const type = {
    union: ClipType.Union,
    difference: ClipType.Difference,
    intersection: ClipType.Intersection,
    xor: ClipType.Xor,
  }[op]
  const scale = gridScale([...a, ...b])
  const tree = new PolyTree64()
  booleanOpWithPolyTree(
    type,
    toSubjectPaths([...a], scale, true),
    toSubjectPaths([...b], scale, true),
    tree,
    FillRule.NonZero,
  )
  return extractPolyTree(tree, scale)
}
