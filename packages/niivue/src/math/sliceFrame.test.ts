import { describe, expect, test } from 'bun:test'
import { mat4, quat, vec3 } from 'gl-matrix'
import { createSliceFrame, type SliceFrame } from './sliceFrame'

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

function frameOf(m: mat4): SliceFrame {
  const frame = createSliceFrame(m)
  if (!frame) throw new Error('no frame')
  return frame
}

describe('createSliceFrame', () => {
  test('is exactly the identity on an untilted grid', () => {
    const m = grid([180, 0, 0], [0, 216, 0], [0, 0, 45])
    const { toAligned, halfSpan } = frameOf(m)
    expect(mat4.exactEquals(toAligned, mat4.create())).toBe(true)
    expect([...halfSpan]).toEqual([90, 108, 22.5])
  })

  test.each([
    ['oblique', oblique()],
    ['sheared', SHEARED],
  ])('draws the grid as a box with its true edge lengths: %s', (_, m) => {
    const { toAligned, toWorld, center, halfSpan } = frameOf(m)
    for (const f of [
      [0, 0, 0],
      [1, 0, 0.5],
      [0.2, 0.7, 1],
    ]) {
      const world = at(m, f)
      const aligned = at(toAligned, [...world])
      f.forEach((x, axis) => {
        const edge = Math.hypot(m[4 * axis], m[4 * axis + 1], m[4 * axis + 2])
        expect(halfSpan[axis]).toBeCloseTo(edge / 2, 3)
        expect(aligned[axis]).toBeCloseTo(center[axis] + (x - 0.5) * edge, 3)
      })
      expect(vec3.distance(at(toWorld, [...aligned]), world)).toBeLessThan(1e-3)
    }
  })

  test('is a rotation when there is no shear', () => {
    const linear = mat4.clone(frameOf(oblique()).toAligned)
    for (const i of [12, 13, 14]) linear[i] = 0
    const squared = mat4.create()
    mat4.multiply(squared, mat4.transpose(squared, linear), linear)
    Array.from(squared).forEach((x, i) => {
      expect(x).toBeCloseTo(i % 5 ? 0 : 1, 5)
    })
    expect(mat4.determinant(linear)).toBeCloseTo(1, 5)
  })

  test('rejects a degenerate grid', () => {
    // Parallel off the world axes, so rounding leaves a tiny remainder
    const parallel = grid([100, 30, 20], [50, 15, 10], [0, 0, 10])
    expect(createSliceFrame(parallel)).toBeNull()
    const coplanar = grid([100, 30, 20], [-15, 50, 10], [85, 80, 30])
    expect(createSliceFrame(coplanar)).toBeNull()
    const empty = grid([0, 0, 0], [0, 80, 0], [0, 0, 10])
    expect(createSliceFrame(empty)).toBeNull()
    // Thin, but not flat
    const thin = grid([200, 0, 0], [0, 200, 60], [0, 0, 0.001])
    expect(createSliceFrame(thin)).not.toBeNull()
  })
})
