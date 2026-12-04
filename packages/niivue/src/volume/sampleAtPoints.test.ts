import { describe, expect, test } from 'bun:test'
import { sampleVolumeAtPoints } from './sampleAtPoints'

// 3x4x2 grid, 2 frames, 2 mm voxels with voxel 0 at (-2, -4, -2) mm. Values
// grow with i, j and k (frame 1 adds 1000), so the peak of a voxel's
// neighbourhood is its far corner.
const dims = [4, 3, 4, 2, 2]
const affine = [
  [2, 0, 0, -2],
  [0, 2, 0, -4],
  [0, 0, 2, -2],
  [0, 0, 0, 1],
]
const values = new Float32Array(3 * 4 * 2 * 2)
for (let f = 0; f < 2; f++)
  for (let k = 0; k < 2; k++)
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 3; i++)
        values[f * 24 + k * 12 + j * 3 + i] = 1000 * f + i + 10 * j + 100 * k
const mm = (i: number, j: number, k: number) => [
  2 * i - 2,
  2 * j - 4,
  2 * k - 2,
]

describe('sampleVolumeAtPoints', () => {
  test('readsVoxelCentersAndThePeakBetweenThem', () => {
    const points = [...mm(0, 0, 0), ...mm(2, 3, 1), ...mm(0.5, 1.25, 0.5)]
    const out = sampleVolumeAtPoints(dims, affine, values, points)
    expect(Array.from(out.values)).toEqual([0, 132, 1 + 20 + 100])
    expect(out.nInside).toBe(3)
  })

  test('samplesEveryFrameFrameMajor', () => {
    const points = [...mm(1, 2, 1), ...mm(0, 0, 0)]
    const out = sampleVolumeAtPoints(dims, affine, values, points, 2)
    expect(Array.from(out.values)).toEqual([121, 0, 1121, 1000])
  })

  test('keepsTheSignOfTheValueFarthestFromZero', () => {
    const identity = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ]
    const grid = new Float32Array(8)
    grid[0] = -5
    grid[1] = 3
    const at = [0.5, 0, 0]
    expect(
      sampleVolumeAtPoints([3, 2, 2, 2], identity, grid, at).values[0],
    ).toBe(-5)
    // A tie goes to the positive value, as in 0.6.
    grid[1] = 5
    expect(
      sampleVolumeAtPoints([3, 2, 2, 2], identity, grid, at).values[0],
    ).toBe(5)
  })

  test('readsZeroOutsideTheGrid', () => {
    const points = [...mm(-0.1, 0, 0), ...mm(0, 0, 1.1), Number.NaN, 0, 0]
    const out = sampleVolumeAtPoints(dims, affine, values, points)
    expect(Array.from(out.values)).toEqual([0, 0, 0])
    expect(out.nInside).toBe(0)
  })

  test('readsZeroForASingularAffine', () => {
    const flat = affine.map((row) => row.map(() => 0))
    const out = sampleVolumeAtPoints(dims, flat, values, mm(1, 1, 1))
    expect(out.values[0]).toBe(0)
  })
})
