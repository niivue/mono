import { describe, expect, test } from 'bun:test'
import { mat4, quat, vec3 } from 'gl-matrix'
import { commonHalfSpan, createSliceFrame, type SliceFrame } from './sliceFrame'

const PLANES = [0, 1, 2]
const AXES = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 2, 0],
]

/** tex2mm from the mm edges of the whole grid and its origin. */
function grid(i: number[], j: number[], k: number[], o = [-70, 30, 12]): mat4 {
  return mat4.fromValues(
    ...([...i, 0, ...j, 0, ...k, 0, ...o, 1] as Parameters<
      typeof mat4.fromValues
    >),
  )
}

// dev-images shear.nii.gz: gantry-tilted CT, j-k at 71.5 degrees
const SHEARED = grid([147.6, 0, 0], [0, 193.1, 64.6], [0, 0, 128])

/** A 20 x 30 x 10 degree oblique grid with anisotropic extents. */
function oblique(): mat4 {
  const q = quat.fromEuler(quat.create(), 20, 30, 10)
  const edge = (x: number, y: number, z: number) => [
    ...vec3.transformQuat(vec3.create(), [x, y, z], q),
  ]
  return grid(edge(256, 0, 0), edge(0, 200, 0), edge(0, 0, 27))
}

const at = (m: mat4, f: number[]) =>
  vec3.transformMat4(vec3.create(), f as vec3, m)

function frameOf(m: mat4, plane: number, stackAxis = 2): SliceFrame {
  const frame = createSliceFrame(m, plane, stackAxis)
  if (!frame) throw new Error('no frame')
  return frame
}

/** World and aligned positions of in-plane fractions on one slice. */
function slicePoints(m: mat4, plane: number, depth: number, stackAxis = 2) {
  const [h, v, d] = AXES[plane]
  const frame = frameOf(m, plane, stackAxis)
  return [
    [0, 0],
    [1, 0],
    [1, 1],
    [0.2, 0.7],
  ].map(([a, b]) => {
    const f = [0, 0, 0]
    f[h] = a
    f[v] = b
    f[d] = depth
    const world = at(m, f)
    return { world, aligned: at(frame.toAligned, [...world]) }
  })
}

describe('createSliceFrame', () => {
  test('is exactly the identity on an untilted grid', () => {
    const m = grid([180, 0, 0], [0, 216, 0], [0, 0, 45])
    for (const plane of PLANES) {
      const { toAligned, halfSpan } = frameOf(m, plane)
      expect(mat4.exactEquals(toAligned, mat4.create())).toBe(true)
      expect([...halfSpan]).toEqual([90, 108, 22.5])
    }
  })

  test.each([
    ['oblique', oblique()],
    ['sheared', SHEARED],
  ])('keeps in-slice distances and holds every slice still: %s', (_, m) => {
    for (const plane of PLANES) {
      const [h, v, d] = AXES[plane]
      const first = slicePoints(m, plane, 0.05)
      for (const depth of [0.05, 0.5, 0.95]) {
        const points = slicePoints(m, plane, depth)
        points.forEach((p, i) => {
          for (const q of points.slice(i + 1)) {
            expect(vec3.distance(p.aligned, q.aligned)).toBeCloseTo(
              vec3.distance(p.world, q.world),
              3,
            )
          }
          // One slice is at one depth, and lands where every other slice does
          expect(p.aligned[d]).toBeCloseTo(points[0].aligned[d], 3)
          expect(p.aligned[h]).toBeCloseTo(first[i].aligned[h], 3)
          expect(p.aligned[v]).toBeCloseTo(first[i].aligned[v], 3)
        })
      }
    }
  })

  test('is one rotation for all planes when there is no shear', () => {
    const frames = PLANES.map((plane) => frameOf(oblique(), plane))
    for (const f of frames) {
      expect(mat4.determinant(f.toAligned)).toBeCloseTo(1, 5)
      Array.from(f.toAligned).forEach((x, i) => {
        expect(x).toBeCloseTo(frames[0].toAligned[i], 4)
      })
    }
  })

  test('keeps the stack direction of a sheared plane on a screen axis', () => {
    const edge = (stackAxis: number, f: number[]) => {
      const frame = frameOf(SHEARED, 2, stackAxis)
      const a = at(frame.toAligned, [...at(SHEARED, [0.5, 0, 0])])
      const b = at(frame.toAligned, [...at(SHEARED, f)])
      return vec3.subtract(vec3.create(), b, a)
    }
    expect(edge(2, [0.5, 0, 1])[1]).toBeCloseTo(0, 3) // k is upright
    expect(edge(1, [0.5, 1, 0])[2]).toBeCloseTo(0, 3) // j is level
    expect(edge(0, [0.5, 0, 1])[1]).toBeCloseTo(0, 3) // not in plane: vertical
  })

  test('toWorld undoes toAligned', () => {
    const { toAligned, toWorld } = frameOf(SHEARED, 0)
    const p = vec3.fromValues(12, -40, 33)
    const back = at(toWorld, [...at(toAligned, [...p])])
    expect(vec3.distance(back, p)).toBeLessThan(1e-3)
  })

  test('rejects a degenerate grid', () => {
    const flat = grid([100, 0, 0], [50, 0, 0], [0, 0, 10])
    expect(createSliceFrame(flat, 0, 2)).toBeNull()
    // Parallel off the world axes, so rounding leaves a tiny remainder
    const parallel = grid([100, 30, 20], [50, 15, 10], [0, 0, 10])
    expect(createSliceFrame(parallel, 0, 2)).toBeNull()
    // The depth edge lies in the slice plane
    const coplanar = grid([100, 30, 20], [-15, 50, 10], [85, 80, 30])
    expect(createSliceFrame(coplanar, 0, 2)).toBeNull()
    const empty = grid([0, 0, 0], [0, 80, 0], [0, 0, 10])
    for (const plane of PLANES) {
      expect(createSliceFrame(empty, plane, 2)).toBeNull()
    }
  })
})

describe('commonHalfSpan', () => {
  test('takes the longest length any plane needs along an axis', () => {
    const frames = PLANES.map((plane) => frameOf(SHEARED, plane))
    const common = commonHalfSpan(frames, PLANES)
    frames.forEach((frame, plane) => {
      for (const axis of AXES[plane].slice(0, 2)) {
        expect(common[axis]).toBeGreaterThanOrEqual(frame.halfSpan[axis])
      }
    })
    // Axial needs the full j edge; sagittal, whose k is upright, only part of it
    expect(common[1]).toBeCloseTo(frames[0].halfSpan[1], 4)
    expect(frames[2].halfSpan[1]).toBeLessThan(common[1] - 1)
  })

  test('one plane keeps its own size and depth', () => {
    const frame = frameOf(SHEARED, 0)
    expect([...commonHalfSpan([frame], [0])]).toEqual([...frame.halfSpan])
  })
})
