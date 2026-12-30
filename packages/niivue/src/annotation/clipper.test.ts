import { expect, test } from 'bun:test'
import { squareRing as square } from '@/testing/annotationFixtures'
import { clipperIntersects, clipperRegionArea, polygonBoolean } from './clipper'

// nv-ohif's contour operations (merge, subtract, intersect segments per slice).
test('polygonBoolean keeps holes and each set as one region', () => {
  const ring = [{ outer: square(0, 10), holes: [square(4, 6)] }]
  const b = [{ outer: square(5, 15), holes: [] }]
  const area = (op: Parameters<typeof polygonBoolean>[0]) =>
    clipperRegionArea(polygonBoolean(op, ring, b))
  // 100 - 4 (hole) and 100, sharing 25 - 1 (the hole's corner inside b).
  expect(area('union')).toBeCloseTo(96 + 100 - 24, 6)
  expect(area('intersection')).toBeCloseTo(24, 6)
  expect(area('difference')).toBeCloseTo(96 - 24, 6)
  expect(area('xor')).toBeCloseTo(96 + 100 - 48, 6)
})

// A live-wire trace retraces its pixels (minimized from a rig hang): clipper2-ts's
// sweep never returned until toPath64 dropped the zero-width spike.
test('a ring that doubles back on itself is clipped', () => {
  const p = (pts: number[][]) =>
    pts.map(([x = 0, y = 0]) => ({ x: x / 100, y: y / 100 }))
  const a = {
    outer: p([
      [3208, 4225],
      [3208, 4734],
      [3208, 5243],
    ]),
  }
  const b = {
    outer: p([
      [4465, -3859],
      [4332, -3859],
      [4199, -3859],
      [4731, -3859],
      [4864, -3761],
      [7790, -4152],
      [7923, -4152],
      [8189, -1028],
    ]),
  }
  expect(clipperIntersects(a, b)).toBe(false)
})

// A 0.01 mm grid lost a fifth of this union: 13 um squares on a 0.65 um/px slide.
test('cell-sized polygons in mm keep their area', () => {
  const at = (lo: number) => [{ outer: square(lo, lo + 0.013), holes: [] }]
  const union = polygonBoolean('union', at(0), at(0.0065))
  expect(clipperRegionArea(union) / (2 * 0.013 ** 2 - 0.0065 ** 2)).toBeCloseTo(
    1,
    3,
  )
})
