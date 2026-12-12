import { describe, expect, test } from 'bun:test'
import {
  type ChunkPlan,
  chunkLimitForBytes,
  chunkLodDownsample,
  chunkOwnedTexBox,
  chunkSampleTransform,
  chunksCrossingSlice,
  chunksToKeepResident,
  chunkVolume,
  chunkVolumeGrid,
  chunkVolumeMultiLOD,
  dimsDownsample,
  identityChunkSampleTransform,
  type MultiLodBounds,
  matchChunksByContent,
  multiLodBuildCount,
  needsChunking,
  type Vec3f,
  type Vec3i,
  type VolumeChunkDesc,
} from './chunking'

function eq(a: Vec3i, b: Vec3i): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

function totalDataVoxels(plan: ChunkPlan): number {
  let n = 0
  for (const c of plan.chunks) {
    n += c.voxelDims[0] * c.voxelDims[1] * c.voxelDims[2]
  }
  return n
}

function expectChunkInvariants(plan: ChunkPlan): void {
  for (const c of plan.chunks) {
    for (let a = 0; a < 3; a++) {
      expect(c.voxelDims[a]).toBeGreaterThanOrEqual(1)
      expect(c.texDims[a]).toBe(c.voxelDims[a] + c.haloLow[a] + c.haloHigh[a])
      expect(c.texOrigin[a]).toBe(c.voxelOrigin[a] - c.haloLow[a])
      expect(c.texDims[a]).toBeLessThanOrEqual(plan.deviceLimit)
      expect(c.voxelOrigin[a]).toBeGreaterThanOrEqual(0)
      expect(c.voxelOrigin[a] + c.voxelDims[a]).toBeLessThanOrEqual(
        plan.volumeDims[a],
      )
    }
  }
}

test('needsChunking is true only when an axis exceeds the limit', () => {
  expect(needsChunking([2048, 2048, 2048], 2048)).toBe(false)
  expect(needsChunking([512, 2049, 512], 2048)).toBe(true)
})

describe('chunkVolume — single-chunk cases', () => {
  test('sub-limit and at-limit volumes yield one chunk with no halo', () => {
    const plan = chunkVolume([100, 200, 300], 2048)
    expect(plan.gridDims).toEqual([1, 1, 1])
    expect(plan.chunks).toHaveLength(1)
    const c = plan.chunks[0]
    expect(c.voxelOrigin).toEqual([0, 0, 0])
    expect(c.voxelDims).toEqual([100, 200, 300])
    expect(c.haloLow).toEqual([0, 0, 0])
    expect(c.haloHigh).toEqual([0, 0, 0])
    expect(c.texDims).toEqual([100, 200, 300])
    expect(c.texOrigin).toEqual([0, 0, 0])
    expect(c.gridIndex).toEqual([0, 0, 0])
    const atLimit = chunkVolume([2048, 2048, 2048], 2048)
    expect(atLimit.chunks).toHaveLength(1)
    expect(atLimit.chunks[0].haloHigh).toEqual([0, 0, 0])
  })
})

describe('chunkVolume — multi-chunk cases', () => {
  test('slightly-over-limit axis yields 2 chunks on that axis', () => {
    const plan = chunkVolume([2050, 100, 100], 2048)
    expect(plan.gridDims).toEqual([2, 1, 1])
    expect(plan.chunks).toHaveLength(2)
    expect(plan.stride[0]).toBe(2046)
    expect(plan.stride[1]).toBe(100)
    expect(plan.stride[2]).toBe(100)
    expectChunkInvariants(plan)

    const [a, b] = plan.chunks
    expect(a.voxelOrigin).toEqual([0, 0, 0])
    expect(a.voxelDims).toEqual([2046, 100, 100])
    expect(a.haloLow).toEqual([0, 0, 0])
    expect(a.haloHigh).toEqual([1, 0, 0])
    expect(a.texDims).toEqual([2047, 100, 100])

    expect(b.voxelOrigin).toEqual([2046, 0, 0])
    expect(b.voxelDims).toEqual([4, 100, 100])
    expect(b.haloLow).toEqual([1, 0, 0])
    expect(b.haloHigh).toEqual([0, 0, 0])
    expect(b.texDims).toEqual([5, 100, 100])
    expect(b.texOrigin).toEqual([2045, 0, 0])
  })

  test('cubic 4096 with limit 2048 yields 3×3×3 grid (stride 2046)', () => {
    const plan = chunkVolume([4096, 4096, 4096], 2048)
    expect(plan.gridDims).toEqual([3, 3, 3])
    expect(plan.stride).toEqual([2046, 2046, 2046])
    expect(plan.chunks).toHaveLength(27)
    expectChunkInvariants(plan)
    // First chunk: no low halo, has high halo
    expect(plan.chunks[0].haloLow).toEqual([0, 0, 0])
    expect(plan.chunks[0].haloHigh).toEqual([1, 1, 1])
    expect(plan.chunks[0].texDims).toEqual([2047, 2047, 2047])
    // Last chunk: has low halo, no high halo
    const last = plan.chunks[26]
    expect(last.haloLow).toEqual([1, 1, 1])
    expect(last.haloHigh).toEqual([0, 0, 0])
    expect(last.gridIndex).toEqual([2, 2, 2])
  })

  test('anisotropic volume — only oversized axis splits', () => {
    const plan = chunkVolume([8000, 512, 256], 2048)
    expect(plan.gridDims[0]).toBeGreaterThan(1)
    expect(plan.gridDims[1]).toBe(1)
    expect(plan.gridDims[2]).toBe(1)
    // ceil(8000 / 2046) = 4
    expect(plan.gridDims[0]).toBe(4)
    expectChunkInvariants(plan)

    // Single-chunk axes use 0 halo, multi-chunk axis uses 1 halo on interior faces
    for (const c of plan.chunks) {
      expect(c.haloLow[1]).toBe(0)
      expect(c.haloHigh[1]).toBe(0)
      expect(c.haloLow[2]).toBe(0)
      expect(c.haloHigh[2]).toBe(0)
    }
    // First on x: no low halo. Last on x: no high halo.
    expect(plan.chunks[0].haloLow[0]).toBe(0)
    expect(plan.chunks[plan.chunks.length - 1].haloHigh[0]).toBe(0)
  })

  test('a 3x3x3 plan tiles exactly, in row-major (z, y, x) order, at stride', () => {
    const plan = chunkVolume([4096, 4096, 4096], 2048)
    expect(totalDataVoxels(plan)).toBe(4096 ** 3)
    for (let cz = 0; cz < plan.gridDims[2]; cz++) {
      for (let cy = 0; cy < plan.gridDims[1]; cy++) {
        for (let cx = 0; cx < plan.gridDims[0]; cx++) {
          const c =
            plan.chunks[(cz * plan.gridDims[1] + cy) * plan.gridDims[0] + cx]
          expect(eq(c.gridIndex, [cx, cy, cz])).toBe(true)
          expect(eq(c.voxelOrigin, [cx * 2046, cy * 2046, cz * 2046])).toBe(
            true,
          )
        }
      }
    }
  })
})

describe('chunkVolume — halo variants', () => {
  test('halo [0,0,0] tiles edge-to-edge with no overlap', () => {
    const plan = chunkVolume([4096, 100, 100], 2048, [0, 0, 0])
    expect(plan.stride[0]).toBe(2048)
    expect(plan.gridDims).toEqual([2, 1, 1])
    for (const c of plan.chunks) {
      expect(c.haloLow).toEqual([0, 0, 0])
      expect(c.haloHigh).toEqual([0, 0, 0])
      expect(c.texDims[0]).toBeLessThanOrEqual(plan.deviceLimit)
    }
    expectChunkInvariants(plan)
  })

  test('halo of 2 carves stride accordingly', () => {
    const plan = chunkVolume([5000, 100, 100], 2048, [2, 2, 2])
    expect(plan.stride[0]).toBe(2044)
    // Interior chunks should have halo 2 on both faces; tex dim must fit limit
    for (const c of plan.chunks) {
      expect(c.texDims[0]).toBeLessThanOrEqual(2048)
    }
    expectChunkInvariants(plan)
  })

  test('wildly oversized axis — ceil math does not overflow', () => {
    const plan = chunkVolume([100000, 10, 10], 2048)
    // ceil(100000 / 2046) = 49
    expect(plan.gridDims).toEqual([49, 1, 1])
    expect(plan.chunks).toHaveLength(49)
    expectChunkInvariants(plan)
    // Total data voxels must equal the volume size exactly
    expect(totalDataVoxels(plan)).toBe(100000 * 10 * 10)
    // Last chunk on x has the remainder, not stride
    const last = plan.chunks[48]
    expect(last.voxelOrigin[0]).toBe(48 * 2046)
    expect(last.voxelDims[0]).toBe(100000 - 48 * 2046)
    expect(last.haloHigh[0]).toBe(0)
  })

  test('very thin axis combined with oversized axis', () => {
    const plan = chunkVolume([5000, 1, 1], 2048)
    expect(plan.gridDims).toEqual([3, 1, 1])
    expectChunkInvariants(plan)
    expect(totalDataVoxels(plan)).toBe(5000)
  })

  test('asymmetric per-axis halo', () => {
    const plan = chunkVolume([4096, 4096, 100], 2048, [1, 2, 0])
    expect(plan.stride[0]).toBe(2046)
    expect(plan.stride[1]).toBe(2044)
    expect(plan.stride[2]).toBe(100)
    expectChunkInvariants(plan)
    for (const c of plan.chunks) {
      // z-axis is single-chunk, must have zero halo
      expect(c.haloLow[2]).toBe(0)
      expect(c.haloHigh[2]).toBe(0)
    }
  })
})

describe('chunkVolumeGrid', () => {
  test('forces a 3x3x3 grid for a sub-limit volume', () => {
    const plan = chunkVolumeGrid([240, 90, 150], [3, 3, 3], 256, [3, 3, 3])
    expect(plan.gridDims).toEqual([3, 3, 3])
    expect(plan.stride).toEqual([80, 30, 50])
    expect(plan.chunks).toHaveLength(27)
    expectChunkInvariants(plan)
    expect(totalDataVoxels(plan)).toBe(240 * 90 * 150)
  })

  test('rejects explicit grids that would exceed the device limit', () => {
    expect(() =>
      chunkVolumeGrid([900, 90, 150], [3, 3, 3], 256, [3, 3, 3]),
    ).toThrow(/exceeds deviceLimit/)
  })
})

test('chunkVolume rejects invalid dims, limit and halo', () => {
  expect(() => chunkVolume([10, 10, 10], 0)).toThrow()
  expect(() => chunkVolume([10, 0, 10], 2048)).toThrow()
  expect(() => chunkVolume([10, 10, 10], 2048, [-1, 0, 0])).toThrow()
  // limit must be >= 2*halo + 1
  // 5^3 keeps the limit-3 plan small (stride 1 plans one chunk per voxel)
  expect(() => chunkVolume([5, 5, 5], 2, [1, 1, 1])).toThrow(
    'too small for halo',
  )
  expect(() => chunkVolume([5, 5, 5], 3, [1, 1, 1])).not.toThrow()
})

describe('chunksCrossingSlice', () => {
  test('single-chunk volume returns the one chunk on every axis', () => {
    const plan = chunkVolume([100, 100, 100], 2048)
    for (let axis = 0; axis < 3; axis++) {
      for (const frac of [0, 0.5, 1]) {
        expect(chunksCrossingSlice(plan, axis, frac)).toEqual([0])
      }
    }
  })

  test('returns the full in-plane chunk layer, in plan order, on each axis', () => {
    // 3x3x3 grid, stride 2046
    const plan = chunkVolume([4096, 4096, 4096], 2048)
    for (let axis = 0; axis < 3; axis++) {
      for (const [frac, layer] of [
        [0.01, 0],
        [0.5, 1], // voxel 2048 -> floor(2048/2046) = layer 1
        [1, 2],
      ]) {
        const out = chunksCrossingSlice(plan, axis, frac)
        expect(out).toHaveLength(9)
        for (const i of out) expect(plan.chunks[i].gridIndex[axis]).toBe(layer)
        for (let k = 1; k < out.length; k++) {
          expect(out[k]).toBeGreaterThan(out[k - 1])
        }
      }
    }
  })

  test('clamps fractions at and beyond the [0,1] boundary', () => {
    const plan = chunkVolume([4096, 100, 100], 2048)
    // gridDims on x is 2
    expect(chunksCrossingSlice(plan, 0, -1)).toEqual(
      chunksCrossingSlice(plan, 0, 0),
    )
    const hi = chunksCrossingSlice(plan, 0, 2)
    expect(hi).toEqual(chunksCrossingSlice(plan, 0, 1))
    // frac 1 must not overflow to a non-existent layer
    for (const i of hi) {
      expect(plan.chunks[i].gridIndex[0]).toBe(plan.gridDims[0] - 1)
    }
  })

  test('returned indices are valid and in plan.chunks order', () => {
    const plan = chunkVolume([4096, 4096, 4096], 2048)
    const out = chunksCrossingSlice(plan, 1, 0.5)
    for (let k = 1; k < out.length; k++) {
      expect(out[k]).toBeGreaterThan(out[k - 1])
    }
    for (const i of out) {
      expect(i).toBeGreaterThanOrEqual(0)
      expect(i).toBeLessThan(plan.chunks.length)
    }
  })

  test('multi-LOD: culls by voxel extent, not the degenerate grid index', () => {
    const pyr: Vec3i[] = [
      [512, 512, 512],
      [256, 256, 256],
      [128, 128, 128],
      [64, 64, 64],
    ]
    const plan = chunkVolumeMultiLOD(
      pyr,
      { center: [256, 256, 256] as Vec3i, radius: 16 },
      2048,
      { cellEdge: 32 },
    )
    const axis = 2
    // A slice away from the focus depth, so coarse bricks confined to the other
    // half are excluded (the old grid-index test returned every brick).
    const frac = 0.2
    const voxel = frac * plan.volumeDims[axis]
    const expected = plan.chunks
      .map((c, i) => [c, i] as const)
      .filter(
        ([c]) =>
          voxel >= c.voxelOrigin[axis] &&
          voxel < c.voxelOrigin[axis] + c.voxelDims[axis],
      )
      .map(([, i]) => i)
    expect(chunksCrossingSlice(plan, axis, frac)).toEqual(expected)
    // Culling actually removes bricks (the degenerate path returned all of them).
    expect(expected.length).toBeGreaterThan(0)
    expect(expected.length).toBeLessThan(plan.chunks.length)
  })
})

describe('chunkVolumeMultiLOD — reservations', () => {
  const pyr: Vec3i[] = [
    [512, 512, 512],
    [256, 256, 256],
    [128, 128, 128],
    [64, 64, 64],
  ]
  const opts = { cellEdge: 32 }
  const focus = { center: [256, 256, 256] as Vec3f, radius: 16 }
  // A one-voxel-thin axial slab away from the focus, spanning the volume.
  const slab: MultiLodBounds = { min: [0, 0, 100], max: [512, 512, 101] }
  const intersects = (c: VolumeChunkDesc, b: MultiLodBounds): boolean => {
    for (let a = 0; a < 3; a++) {
      const lo = c.voxelOrigin[a]
      if (lo >= b.max[a] || lo + c.voxelDims[a] <= b.min[a]) return false
    }
    return true
  }
  const contains = (c: VolumeChunkDesc, p: Vec3f): boolean => {
    for (let a = 0; a < 3; a++) {
      const lo = c.voxelOrigin[a]
      if (p[a] < lo || p[a] >= lo + c.voxelDims[a]) return false
    }
    return true
  }
  const levelsIn = (plan: ChunkPlan, b: MultiLodBounds): Set<number> =>
    new Set(
      plan.chunks
        .filter((c) => intersects(c, b))
        .map((c) => c.sourceLevel ?? 0),
    )

  test('no reservation options: the plan is unchanged', () => {
    const plain = chunkVolumeMultiLOD(pyr, focus, 2048, opts)
    const empty = chunkVolumeMultiLOD(
      pyr,
      { ...focus, reserveBounds: [] },
      2048,
      opts,
    )
    expect(empty.chunks).toEqual(plain.chunks)
    // The slab would otherwise mix levels: that is the seam being removed.
    expect(levelsIn(plain, slab).size).toBeGreaterThan(1)
  })

  test('reserveBounds: every brick touching the slab sits at one level', () => {
    const plan = chunkVolumeMultiLOD(
      pyr,
      { ...focus, reserveBounds: [slab] },
      2048,
      opts,
    )
    for (const c of plan.chunks) {
      for (let a = 0; a < 3; a++) expect(c.texDims[a]).toBeLessThanOrEqual(2048)
    }
    const levels = levelsIn(plan, slab)
    expect(levels.size).toBe(1)
    expect([...levels][0]).toBe(0)
    // Bricks away from the slab and the focus are still coarse.
    expect(
      plan.chunks.some((c) => !intersects(c, slab) && (c.sourceLevel ?? 0) > 0),
    ).toBe(true)
  })

  test('reserveBounds: a tight brick cap coarsens the slab uniformly', () => {
    // 512/32 = 16 -> 256 finest bricks across the slab alone, so the budget
    // pass must raise the level floor; the slab must follow it as a whole.
    const plan = chunkVolumeMultiLOD(
      pyr,
      { ...focus, reserveBounds: [slab] },
      2048,
      { ...opts, maxBricks: 64 },
    )
    for (const c of plan.chunks) {
      for (let a = 0; a < 3; a++) expect(c.texDims[a]).toBeLessThanOrEqual(2048)
    }
    const levels = levelsIn(plan, slab)
    expect(levels.size).toBe(1)
    expect([...levels][0]).toBeGreaterThan(0)
  })

  test('reserveCenter: the brick under the point is finest even when center is biased away', () => {
    const point: Vec3f = [400, 400, 400]
    const biased = { center: [40, 40, 40] as Vec3f, radius: 8 }
    const plain = chunkVolumeMultiLOD(pyr, biased, 2048, opts)
    const plainBrick = plain.chunks.find((c) => contains(c, point))
    expect(plainBrick).toBeDefined()
    expect(plainBrick?.sourceLevel ?? 0).toBeGreaterThan(0)
    const plan = chunkVolumeMultiLOD(
      pyr,
      { ...biased, reserveCenter: point },
      2048,
      opts,
    )
    for (const c of plan.chunks) {
      for (let a = 0; a < 3; a++) expect(c.texDims[a]).toBeLessThanOrEqual(2048)
    }
    const brick = plan.chunks.find((c) => contains(c, point))
    expect(brick).toBeDefined()
    expect(brick?.sourceLevel ?? 0).toBe(0)
    // One extra finest branch, not a re-refined field.
    expect(plan.chunks.length).toBeLessThan(plain.chunks.length + 8 * 3)
  })

  test('reserveCenter: a raised level floor stays a hard cap', () => {
    const point: Vec3f = [400, 400, 400]
    const plan = chunkVolumeMultiLOD(
      pyr,
      { center: [40, 40, 40] as Vec3f, radius: 8, reserveCenter: point },
      2048,
      { ...opts, minLevel: 2 },
    )
    for (const c of plan.chunks)
      expect(c.sourceLevel ?? 0).toBeGreaterThanOrEqual(2)
    const brick = plan.chunks.find((c) => contains(c, point))
    expect(brick?.sourceLevel ?? 0).toBe(2)
  })
})

describe('chunkSampleTransform', () => {
  test('single-chunk plan yields an identity-equivalent transform', () => {
    const plan = chunkVolume([100, 200, 300], 2048)
    const t = chunkSampleTransform(plan, 0)
    expect(t.subOrigin).toEqual([0, 0, 0])
    expect(t.subSize).toEqual([1, 1, 1])
    expect(t.dataOrigin).toEqual([0, 0, 0])
    expect(t.dataSize).toEqual([1, 1, 1])
    expect(t.volumeDims).toEqual([100, 200, 300])
  })

  test('multi-chunk plan — halo offsets, and sub-cubes tile [0,1]', () => {
    // 4092 / 2046 = exactly 2 chunks on x
    const plan = chunkVolume([4092, 100, 100], 2048)
    // chunk 0: voxelOrigin 0, voxelDims 2046, haloLow 0, haloHigh 1, texDims 2047
    const t0 = chunkSampleTransform(plan, 0)
    expect(t0.subOrigin[0]).toBe(0)
    expect(t0.subSize[0]).toBeCloseTo(2046 / 4092, 10)
    expect(t0.dataOrigin[0]).toBe(0)
    expect(t0.dataSize[0]).toBeCloseTo(2046 / 2047, 10)
    // chunk 1: voxelOrigin 2046, voxelDims 2046, haloLow 1, haloHigh 0
    const c = plan.chunks[1]
    const t1 = chunkSampleTransform(plan, 1)
    expect(t1.subOrigin[0]).toBeCloseTo(t0.subOrigin[0] + t0.subSize[0], 10)
    expect(t1.subOrigin[0] + t1.subSize[0]).toBeCloseTo(1, 10)
    expect(t1.dataOrigin[0]).toBeCloseTo(1 / c.texDims[0], 10)
    expect(t1.dataSize[0]).toBeCloseTo(c.voxelDims[0] / c.texDims[0], 10)
  })

  test('halo-expanded draw footprint matches the texture extent', () => {
    const plan = chunkVolume([600, 10, 10], 256, [3, 0, 0])
    const c = plan.chunks[1]
    const t = chunkSampleTransform(plan, 1)
    const drawOrigin =
      t.subOrigin[0] - t.subSize[0] * (t.dataOrigin[0] / t.dataSize[0])
    const drawSize = t.subSize[0] / t.dataSize[0]

    expect(c.texOrigin[0]).toBe(c.voxelOrigin[0] - c.haloLow[0])
    expect(drawOrigin).toBeCloseTo(c.texOrigin[0] / plan.volumeDims[0], 10)
    expect(drawSize).toBeCloseTo(c.texDims[0] / plan.volumeDims[0], 10)
  })
})

test('identityChunkSampleTransform matches a single-chunk plan', () => {
  const t = identityChunkSampleTransform([100, 200, 300])
  expect(t.subSize).toEqual([1, 1, 1])
  expect(t.lodDownsample).toBe(1)
  expect(chunkSampleTransform(chunkVolume([100, 200, 300], 2048), 0)).toEqual(t)
})

test('dimsDownsample is the geometric-mean ratio, 1 when degenerate', () => {
  expect(dimsDownsample([512, 512, 512], [512, 512, 512])).toBe(1)
  // The pawpawsaurus coarse floor: 958/119, 646/161, 1088/136.
  expect(dimsDownsample([958, 646, 1088], [119, 161, 136])).toBeCloseTo(
    Math.cbrt((958 / 119) * (646 / 161) * (1088 / 136)),
    10,
  )
  expect(dimsDownsample([512, 512, 512], [0, 64, 64])).toBe(1)
  expect(dimsDownsample([64, 64, 64], [512, 512, 512])).toBe(1)
})

describe('chunkLodDownsample', () => {
  const desc = (sourceLevel?: number): VolumeChunkDesc => ({
    voxelOrigin: [0, 0, 0],
    voxelDims: [64, 64, 64],
    haloLow: [0, 0, 0],
    haloHigh: [0, 0, 0],
    texDims: [64, 64, 64],
    texOrigin: [0, 0, 0],
    gridIndex: [0, 0, 0],
    ...(sourceLevel === undefined ? {} : { sourceLevel }),
  })

  const planWith = (levelDims: Vec3i[]): ChunkPlan => ({
    gridDims: [8, 8, 8],
    stride: [64, 64, 64],
    chunks: [],
    volumeDims: [512, 512, 512],
    deviceLimit: 2048,
    haloSize: [0, 0, 0],
    levelDims,
  })

  test('is the geometric-mean level ratio, 1 when single-level or degenerate', () => {
    const single = chunkVolume([100, 200, 300], 2048)
    expect(chunkLodDownsample(single, single.chunks[0])).toBe(1)
    // 4x in x, 2x in y, 1x in z -> cbrt(8) = 2; level 2 has a zero dim.
    const plan = planWith([
      [512, 512, 512],
      [128, 256, 512],
      [0, 256, 256],
    ])
    expect(chunkLodDownsample(plan, desc(0))).toBe(1)
    expect(chunkLodDownsample(plan, desc(1))).toBeCloseTo(2, 10)
    expect(chunkLodDownsample(plan, desc(2))).toBe(1)
    expect(chunkLodDownsample(plan, desc(5))).toBe(1)
  })

  test('a real multi-LOD plan reports each brick its level ratio', () => {
    const plan = chunkVolumeMultiLOD(
      [
        [512, 512, 512],
        [256, 256, 256],
        [128, 128, 128],
        [64, 64, 64],
      ],
      { center: [256, 256, 256], radius: 8 },
      2048,
      { cellEdge: 64 },
    )
    plan.chunks.forEach((c, i) => {
      const k = chunkLodDownsample(plan, c)
      expect(k).toBeCloseTo(2 ** (c.sourceLevel ?? 0), 10)
      // The sampling transform carries the same factor to the slice shaders.
      expect(chunkSampleTransform(plan, i).lodDownsample).toBeCloseTo(k, 10)
    })
  })
})

describe('chunkVolumeMultiLOD', () => {
  // A 4-level power-of-two pyramid: finest 512^3 down to 64^3.
  const pyramid: Vec3i[] = [
    [512, 512, 512],
    [256, 256, 256],
    [128, 128, 128],
    [64, 64, 64],
  ]
  const centerFocus = { center: [256, 256, 256] as Vec3i, radius: 96 }

  const brickVolume = (d: { voxelDims: Vec3i }): number =>
    d.voxelDims[0] * d.voxelDims[1] * d.voxelDims[2]

  test('tiles the whole common grid with no gaps or overlaps', () => {
    const plan = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
    })
    // World placement is in the common (finest) grid.
    expect(plan.volumeDims).toEqual([512, 512, 512])
    // Sum of brick world volumes equals the whole volume (necessary for an
    // exact, gap-free, non-overlapping tiling).
    const total = 512 * 512 * 512
    const sum = plan.chunks.reduce((s, c) => s + brickVolume(c), 0)
    expect(sum).toBe(total)
    // Every sampled voxel lies in exactly one brick (sufficient with the sum).
    const contains = (c: (typeof plan.chunks)[number], p: Vec3i): boolean =>
      p[0] >= c.voxelOrigin[0] &&
      p[0] < c.voxelOrigin[0] + c.voxelDims[0] &&
      p[1] >= c.voxelOrigin[1] &&
      p[1] < c.voxelOrigin[1] + c.voxelDims[1] &&
      p[2] >= c.voxelOrigin[2] &&
      p[2] < c.voxelOrigin[2] + c.voxelDims[2]
    const samples: Vec3i[] = [
      [0, 0, 0],
      [256, 256, 256],
      [511, 511, 511],
      [100, 400, 50],
      [255, 256, 257],
      [383, 0, 480],
    ]
    for (const p of samples) {
      const hits = plan.chunks.filter((c) => contains(c, p)).length
      expect(hits).toBe(1)
    }
  })

  test('brick source level rises with distance from the focus', () => {
    // Tight focus so the scale-relative falloff is exercised across the volume
    // (a large radius would refine the whole small volume to the finest level).
    const tightFocus = { center: [256, 256, 256] as Vec3i, radius: 8 }
    const plan = chunkVolumeMultiLOD(pyramid, tightFocus, 2048, {
      cellEdge: 64,
    })
    const levelAt = (p: Vec3i): number => {
      for (const c of plan.chunks) {
        if (
          p[0] >= c.voxelOrigin[0] &&
          p[0] < c.voxelOrigin[0] + c.voxelDims[0] &&
          p[1] >= c.voxelOrigin[1] &&
          p[1] < c.voxelOrigin[1] + c.voxelDims[1] &&
          p[2] >= c.voxelOrigin[2] &&
          p[2] < c.voxelOrigin[2] + c.voxelDims[2]
        ) {
          return c.sourceLevel ?? 0
        }
      }
      throw new Error('uncovered point')
    }
    // At the focus centre: finest level.
    expect(levelAt([256, 256, 256])).toBe(0)
    // A far corner: coarser than the centre.
    expect(levelAt([8, 8, 8])).toBeGreaterThan(levelAt([256, 256, 256]))
  })

  test('a thin remainder root is not cut into thinner slabs', () => {
    // Chameleon store: 512-slice roots leave a 28-slice top at level 1, which
    // octant splitting used to cut into four 7-slice slabs (128 bricks).
    const chameleon: Vec3i[] = [
      [512, 512, 540],
      [256, 256, 270],
      [128, 128, 135],
    ]
    const plan = chunkVolumeMultiLOD(
      chameleon,
      { center: [256, 256, 270], radius: 1e6 },
      256,
      { cellEdge: 128 },
    )
    expect(Math.min(...plan.chunks.map((c) => c.voxelDims[2]))).toBe(28)
  })

  test('every brick fetches the level voxels it covers (uneven pyramid)', () => {
    // x/y shrink 4x per level, z 2x: a near-cubic split leaves x/y unsplit at
    // level 1, so level-0 bricks of 192 voxels exceeded the 128 texture. The
    // second pyramid's rounded level interval plus halo just tops 128 (129).
    const cases: [Vec3i[], number][] = [
      [
        [
          [384, 384, 504],
          [96, 96, 252],
          [24, 24, 126],
        ],
        0,
      ],
      [
        [
          [2275, 960, 64],
          [759, 480, 32],
          [253, 480, 16],
          [253, 120, 8],
        ],
        1,
      ],
    ]
    for (const [levels, minLevel] of cases) {
      const l0 = levels[0]
      const plan = chunkVolumeMultiLOD(
        levels,
        { center: [l0[0] / 2, l0[1] / 2, l0[2] / 2], radius: 1e5 },
        128,
        { maxBricks: 240, minLevel },
      )
      for (const c of plan.chunks) {
        const ld = levels[c.sourceLevel ?? 0]
        for (let a = 0; a < 3; a++) {
          const s = ld[a] / l0[a]
          const need =
            Math.ceil((c.voxelOrigin[a] + c.voxelDims[a]) * s) -
            Math.floor(c.voxelOrigin[a] * s)
          expect(c.texDims[a] - c.haloLow[a] - c.haloHigh[a]).toBe(need)
        }
      }
    }
  })

  test('octree is 2:1 balanced (face-adjacent bricks differ by <= 1 level)', () => {
    const plan = chunkVolumeMultiLOD(
      pyramid,
      { center: [256, 256, 256] as Vec3i, radius: 8 },
      2048,
      { cellEdge: 64 },
    )
    const faceAdjacent = (a: VolumeChunkDesc, b: VolumeChunkDesc): boolean => {
      let adjacent = 0
      let overlapping = 0
      for (let k = 0; k < 3; k++) {
        const a0 = a.voxelOrigin[k]
        const a1 = a0 + a.voxelDims[k]
        const b0 = b.voxelOrigin[k]
        const b1 = b0 + b.voxelDims[k]
        if (a1 <= b0 || b1 <= a0) {
          if (a1 === b0 || b1 === a0) adjacent++
          else return false
        } else {
          overlapping++
        }
      }
      return adjacent === 1 && overlapping === 2
    }
    let maxDiff = 0
    for (let i = 0; i < plan.chunks.length; i++) {
      for (let j = i + 1; j < plan.chunks.length; j++) {
        if (faceAdjacent(plan.chunks[i], plan.chunks[j])) {
          const d = Math.abs(
            (plan.chunks[i].sourceLevel ?? 0) -
              (plan.chunks[j].sourceLevel ?? 0),
          )
          maxDiff = Math.max(maxDiff, d)
        }
      }
    }
    expect(maxDiff).toBeLessThanOrEqual(1)
  })

  test('every brick texture fits the device limit', () => {
    const deviceLimit = 256
    const plan = chunkVolumeMultiLOD(pyramid, centerFocus, deviceLimit, {
      cellEdge: 128,
    })
    for (const c of plan.chunks) {
      expect(c.texDims[0]).toBeLessThanOrEqual(deviceLimit)
      expect(c.texDims[1]).toBeLessThanOrEqual(deviceLimit)
      expect(c.texDims[2]).toBeLessThanOrEqual(deviceLimit)
      expect(c.sourceLevel).toBeGreaterThanOrEqual(0)
      expect(c.sourceLevel).toBeLessThanOrEqual(3)
    }
    // levelDims is carried for per-brick ray-step density.
    expect(plan.levelDims?.[0]).toEqual([512, 512, 512])
    expect(plan.levelDims?.length).toBe(4)
  })

  test('byte budget coarsens the assignment until it fits', () => {
    const bytesOf = (plan: ChunkPlan): number =>
      plan.chunks.reduce(
        (s, c) => s + c.texDims[0] * c.texDims[1] * c.texDims[2] * 8,
        0,
      )
    const unbudgeted = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
    })
    const budget = Math.floor(bytesOf(unbudgeted) / 2)
    const budgeted = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
      budgetBytes: budget,
    })
    expect(bytesOf(budgeted)).toBeLessThanOrEqual(budget)
    // Coarsening never drops coverage.
    const sum = budgeted.chunks.reduce((s, c) => s + brickVolume(c), 0)
    expect(sum).toBe(512 * 512 * 512)
  })

  test('an unlit plan (4 B/voxel) keeps more detail for the same budget', () => {
    const texVoxels = (plan: ChunkPlan): number =>
      plan.chunks.reduce(
        (s, c) => s + c.texDims[0] * c.texDims[1] * c.texDims[2],
        0,
      )
    const unbudgeted = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
    })
    // An eighth of the unbudgeted lit bytes: the plans step coarser in levels,
    // so the budget must sit between two steps for the pricing to show.
    const budget = texVoxels(unbudgeted)
    const lit = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
      budgetBytes: budget,
    })
    const unlit = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
      budgetBytes: budget,
      bytesPerVoxel: 4,
    })
    expect(texVoxels(lit) * 8).toBeLessThanOrEqual(budget)
    expect(texVoxels(unlit) * 4).toBeLessThanOrEqual(budget)
    expect(texVoxels(unlit)).toBeGreaterThan(texVoxels(lit))
    expect(unlit.chunks.length).toBeGreaterThan(lit.chunks.length)
  })

  test('an unlit plan with a covering focus prices its lower bound at 4 B/voxel', () => {
    // A covering radius (range.js's uniform plan) reaches the lattice lower
    // bound, which must use the same per-voxel price as the budget pass.
    const covering = { center: [352, 352, 352] as Vec3i, radius: 2000 }
    const big: Vec3i[] = [
      [704, 704, 704],
      [352, 352, 352],
      [176, 176, 176],
      [88, 88, 88],
    ]
    const opts = { cellEdge: 128, budgetBytes: 2048 * 1024 * 1024 }
    const lit = chunkVolumeMultiLOD(big, covering, 2048, opts)
    const unlit = chunkVolumeMultiLOD(big, covering, 2048, {
      ...opts,
      bytesPerVoxel: 4,
    })
    // L0 is 1412 MiB at 4 B/voxel: it fits unlit, not lit.
    expect(new Set(lit.chunks.map((c) => c.sourceLevel ?? 0))).toEqual(
      new Set([1]),
    )
    expect(new Set(unlit.chunks.map((c) => c.sourceLevel ?? 0))).toEqual(
      new Set([0]),
    )
  })

  test('minLevel caps the finest level even at the focus', () => {
    const plan = chunkVolumeMultiLOD(pyramid, centerFocus, 2048, {
      cellEdge: 64,
      minLevel: 1,
    })
    // No brick is finer than level 1, including at the focus centre.
    for (const c of plan.chunks) {
      expect(c.sourceLevel ?? 0).toBeGreaterThanOrEqual(1)
    }
    // Geometry (common grid) is still level 0.
    expect(plan.volumeDims).toEqual([512, 512, 512])
  })

  test('a single-level pyramid yields one uniform level', () => {
    const plan = chunkVolumeMultiLOD([[256, 256, 256]], centerFocus, 2048, {
      cellEdge: 128,
    })
    for (const c of plan.chunks) {
      expect(c.sourceLevel).toBe(0)
    }
    const sum = plan.chunks.reduce((s, c) => s + brickVolume(c), 0)
    expect(sum).toBe(256 * 256 * 256)
  })

  test('maxBricks coarsens the root grid until the cap is met', () => {
    // A small cellEdge tiles this pyramid into a 4x4x4 = 64-box root grid. The
    // detail/floor passes refine toward the focus but never coarsen the ROOT
    // grid, so honoring a small maxBricks requires growing the root cell. A tight
    // focus keeps refinement (and thus the test) cheap.
    const tightFocus = { center: [256, 256, 256] as Vec3i, radius: 8 }
    const uncapped = chunkVolumeMultiLOD(pyramid, tightFocus, 2048, {
      cellEdge: 16,
    })
    expect(uncapped.chunks.length).toBeGreaterThan(8)
    const capped = chunkVolumeMultiLOD(pyramid, tightFocus, 2048, {
      cellEdge: 16,
      maxBricks: 8,
    })
    expect(capped.chunks.length).toBeLessThanOrEqual(8)
    // Coarsening the root never drops coverage.
    const sum = capped.chunks.reduce((s, c) => s + brickVolume(c), 0)
    expect(sum).toBe(512 * 512 * 512)
  })
})

describe('chunkVolumeMultiLOD — floor search', () => {
  // Slide-shaped 8-level pyramid (issue #201): the level-0 lattice is far over
  // maxBricks 240, and level 4 (96 near-cubic bricks) is the finest that fits.
  const slide: Vec3i[] = Array.from(
    { length: 8 },
    (_, i) => [16821, 7494, 2070].map((d) => Math.ceil(d / 2 ** i)) as Vec3i,
  )
  const opts = { cellEdge: 128, maxBricks: 240 }
  const plan = (focus: Parameters<typeof chunkVolumeMultiLOD>[1]) => {
    const before = multiLodBuildCount()
    const p = chunkVolumeMultiLOD(slide, focus, 2048, opts)
    return { builds: multiLodBuildCount() - before, chunks: p.chunks }
  }

  test('a covering focus builds only the floor that fits', () => {
    const { builds, chunks } = plan({
      center: [8410, 3747, 1035],
      radius: 20000,
    })
    expect(builds).toBe(1)
    expect(chunks.length).toBe(96)
    expect(chunks.every((c) => c.sourceLevel === 4)).toBe(true)
  })

  test('skips floors whose reserved slab alone is over the cap', () => {
    const { builds, chunks } = plan({
      center: [8410, 3747, 1035],
      radius: 500,
      reserveBounds: [{ min: [0, 0, 1000], max: [16821, 7494, 1001] }],
    })
    // Floors 0-2: the slab alone is over 240 bricks, so no build. Floor 3
    // builds and is rejected; floor 4 fits.
    expect(builds).toBe(2)
    expect(chunks.length).toBeLessThanOrEqual(240)
  })

  test('a byte budget alone also skips floors that cannot fit', () => {
    const before = multiLodBuildCount()
    const p = chunkVolumeMultiLOD(
      slide,
      { center: [8410, 3747, 1035], radius: 20000 },
      2048,
      { cellEdge: 128, budgetBytes: 64 * 1024 ** 2 },
    )
    expect(multiLodBuildCount() - before).toBe(1)
    const bytes = p.chunks.reduce(
      (sum, c) => sum + c.texDims[0] * c.texDims[1] * c.texDims[2] * 8,
      0,
    )
    expect(bytes).toBeLessThanOrEqual(64 * 1024 ** 2)
  })

  test('a pyramid down to a few voxels roots at a full cell', () => {
    // 11 levels down to 6 x 9 x 4: rooted there, every brick stayed that
    // small. Rooted at 44 x 67 x 27, the finest level within a cell.
    const em = Array.from(
      { length: 11 },
      (_, i) => [5573, 8508, 3413].map((d) => Math.ceil(d / 2 ** i)) as Vec3i,
    )
    const p = chunkVolumeMultiLOD(
      em,
      { center: [2786, 4254, 1706], radius: 20000 },
      2048,
      opts,
    )
    expect(p.chunks.length).toBe(32)
    expect(p.chunks.every((c) => c.sourceLevel === 5)).toBe(true)
    // A top level under a cell is still the budget's last floor.
    const small = chunkVolumeMultiLOD(
      [256, 128, 64].map((d) => [d, d, d] as Vec3i),
      { center: [128, 128, 128], radius: 1000 },
      2048,
      { cellEdge: 128, budgetBytes: 8 * 1024 ** 2 },
    )
    expect(small.chunks.map((c) => c.sourceLevel)).toEqual([2])
  })

  test('a non-covering focus keeps its mixed-level plan', () => {
    // Rooted at 76^3, the finest level within a cell; a 301^3 finest level
    // would now plan every brick at level 0.
    const cube: Vec3i[] = [1201, 601, 301, 151, 76, 38].map(
      (d) => [d, d, d] as Vec3i,
    )
    const p = chunkVolumeMultiLOD(
      cube,
      { center: [40, 40, 40], radius: 128 },
      2048,
      opts,
    )
    expect(p.chunks.length).toBe(162)
    expect(p.chunks.filter((c) => c.sourceLevel === 0).length).toBe(88)
  })
})

describe('chunkVolumeMultiLOD — per-axis radius', () => {
  const pyramid: Vec3i[] = [
    [512, 512, 512],
    [256, 256, 256],
    [128, 128, 128],
    [64, 64, 64],
  ]
  // A long thin pyramid (8:1:1), the shape a scalar radius serves worst.
  const thin: Vec3i[] = [
    [1024, 128, 128],
    [512, 64, 64],
    [256, 32, 32],
    [128, 16, 16],
  ]
  const thinCenter: Vec3f = [512, 64, 64]

  /** Order- and content-sensitive digest of a plan's brick list (FNV-1a). */
  const planDigest = (plan: ChunkPlan): string => {
    const s = plan.chunks
      .map(
        (c) =>
          `${c.sourceLevel ?? 0}|${c.voxelOrigin.join(',')}|${c.voxelDims.join(',')}` +
          `|${c.texOrigin.join(',')}|${c.texDims.join(',')}` +
          `|${c.haloLow.join(',')}|${c.haloHigh.join(',')}`,
      )
      .join(';')
    let h = 2166136261
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    return `${plan.chunks.length}:${h.toString(16)}`
  }

  test('scalar plans are bit-identical to the pre-change snapshots', () => {
    // Digests recorded against the implementation BEFORE the per-axis radius
    // landed, so the scalar path provably still emits the exact same bricks
    // in the exact same order (including through the budget and reservation
    // passes). If a change here is intentional, re-record the digests.
    const slab: MultiLodBounds = { min: [0, 0, 100], max: [512, 512, 101] }
    const a = chunkVolumeMultiLOD(
      pyramid,
      { center: [256, 256, 256] as Vec3f, radius: 96 },
      2048,
      { cellEdge: 64 },
    )
    expect(planDigest(a)).toBe('512:697e3290')
    const b = chunkVolumeMultiLOD(
      pyramid,
      { center: [256, 256, 256] as Vec3f, radius: 8 },
      2048,
      { cellEdge: 64, maxBricks: 100 },
    )
    expect(planDigest(b)).toBe('64:6281c2b0')
    const c = chunkVolumeMultiLOD(
      pyramid,
      { center: [256, 256, 256] as Vec3f, radius: 16, reserveBounds: [slab] },
      2048,
      { cellEdge: 32 },
    )
    expect(planDigest(c)).toBe('1044:c808c962')
  })

  test('an anisotropic radius refines the long axis further than the short-extent ball', () => {
    // Isotropic ball sized to the SHORT half-extent vs. the ellipsoid of the
    // volume's own half-extents: the ellipsoid must carry finest bricks
    // further along x (the long axis the scalar starves).
    const iso = chunkVolumeMultiLOD(
      thin,
      { center: thinCenter, radius: 64 },
      2048,
      { cellEdge: 32 },
    )
    const aniso = chunkVolumeMultiLOD(
      thin,
      { center: thinCenter, radius: [512, 64, 64] as Vec3f },
      2048,
      { cellEdge: 32 },
    )
    const finest = (plan: ChunkPlan): VolumeChunkDesc[] =>
      plan.chunks.filter((c) => (c.sourceLevel ?? 0) === 0)
    const spanX = (cs: VolumeChunkDesc[]): number => {
      let lo = Number.POSITIVE_INFINITY
      let hi = Number.NEGATIVE_INFINITY
      for (const c of cs) {
        lo = Math.min(lo, c.voxelOrigin[0])
        hi = Math.max(hi, c.voxelOrigin[0] + c.voxelDims[0])
      }
      return hi - lo
    }
    expect(finest(aniso).length).toBeGreaterThan(finest(iso).length)
    expect(spanX(finest(aniso))).toBeGreaterThan(spanX(finest(iso)))
  })

  test('zero/negative radius components widen to the largest axis, matching a scalar', () => {
    const guarded = chunkVolumeMultiLOD(
      pyramid,
      { center: [256, 256, 256] as Vec3f, radius: [96, 0, -5] as Vec3f },
      2048,
      { cellEdge: 64 },
    )
    const full = chunkVolumeMultiLOD(
      pyramid,
      { center: [256, 256, 256] as Vec3f, radius: 96 },
      2048,
      { cellEdge: 64 },
    )
    expect(guarded.chunks).toEqual(full.chunks)
  })

  test('the budget pass still bounds an anisotropic plan', () => {
    const budget = 128 * 1024 * 1024
    const plan = chunkVolumeMultiLOD(
      thin,
      { center: thinCenter, radius: [512, 64, 64] as Vec3f },
      2048,
      { cellEdge: 32, budgetBytes: budget, maxBricks: 48 },
    )
    const bytes = plan.chunks.reduce(
      (s, c) => s + c.texDims[0] * c.texDims[1] * c.texDims[2] * 8,
      0,
    )
    expect(bytes).toBeLessThanOrEqual(budget)
    expect(plan.chunks.length).toBeLessThanOrEqual(48)
    // Coarsening never drops coverage.
    const sum = plan.chunks.reduce(
      (s, c) => s + c.voxelDims[0] * c.voxelDims[1] * c.voxelDims[2],
      0,
    )
    expect(sum).toBe(1024 * 128 * 128)
  })

  test('reserveBounds stays uniform under a per-axis radius', () => {
    const slab: MultiLodBounds = { min: [0, 0, 100], max: [512, 512, 101] }
    const plan = chunkVolumeMultiLOD(
      pyramid,
      {
        center: [256, 256, 256] as Vec3f,
        radius: [256, 64, 64] as Vec3f,
        reserveBounds: [slab],
      },
      2048,
      { cellEdge: 32 },
    )
    const intersects = (c: VolumeChunkDesc): boolean => {
      for (let a = 0; a < 3; a++) {
        const lo = c.voxelOrigin[a]
        if (lo >= slab.max[a] || lo + c.voxelDims[a] <= slab.min[a]) {
          return false
        }
      }
      return true
    }
    const levels = new Set(
      plan.chunks.filter(intersects).map((c) => c.sourceLevel ?? 0),
    )
    expect(levels.size).toBe(1)
  })
})

describe('chunkVolumeMultiLOD — budget pass cost', () => {
  test('a slide-sized pyramid under a brick cap fits the cap and covers the grid', () => {
    // 8192 x 4096 x 1024 over seven levels with the finest core spanning most
    // of the volume: every floor-0 candidate is a mixed-level plan of ~160k
    // bricks whose 2:1 balance pass is quadratic (7 to 35 s each). The octree
    // lower bound rules those out unbalanced (~0.4 s here, 2.6 s seen under
    // contention); a regression (236 s end to end) blows the 10 s timeout.
    const levels: Vec3i[] = []
    let d: Vec3i = [8192, 4096, 1024]
    for (let i = 0; i < 7; i++) {
      levels.push([d[0], d[1], d[2]])
      d = [Math.ceil(d[0] / 2), Math.ceil(d[1] / 2), Math.ceil(d[2] / 2)]
    }
    const plan = chunkVolumeMultiLOD(
      levels,
      { center: [4096.37, 2048.29, 512.41], radius: [4096, 2048, 512] },
      2048,
      { cellEdge: 128, maxBricks: 240 },
    )
    expect(plan.chunks.length).toBeLessThanOrEqual(240)
    // Multi-LOD bricks place in the common grid but fetch from their own
    // level, so the single-level tex/voxel identity does not apply; check the
    // device cap, the common-grid bounds and gap-free coverage instead.
    for (const c of plan.chunks) {
      for (let a = 0; a < 3; a++) {
        expect(c.texDims[a]).toBeLessThanOrEqual(2048)
        expect(c.voxelOrigin[a]).toBeGreaterThanOrEqual(0)
        expect(c.voxelOrigin[a] + c.voxelDims[a]).toBeLessThanOrEqual(
          plan.volumeDims[a],
        )
      }
    }
    expect(totalDataVoxels(plan)).toBe(8192 * 4096 * 1024)
  }, 10_000)
})

describe('chunkVolumeMultiLOD — pinned gridDims lattice', () => {
  // Deliberately NOT power-of-two per axis, so an exact lattice cannot fall out
  // of a scalar cellEdge (which is the reason the option exists).
  const pyramid: Vec3i[] = [
    [512, 384, 640],
    [256, 192, 320],
    [128, 96, 160],
  ]
  const anyFocus = { center: [10, 10, 10] as Vec3i, radius: 4 }

  test('builds exactly the asked-for lattice at minLevel, tiling the grid in order', () => {
    const plan = chunkVolumeMultiLOD(pyramid, anyFocus, 512, {
      haloSize: [3, 3, 3],
      minLevel: 1,
      gridDims: [2, 3, 4],
    })
    expect(plan.gridDims).toEqual([2, 3, 4])
    expect(plan.chunks.length).toBe(24)
    for (const c of plan.chunks) expect(c.sourceLevel).toBe(1)
    expect(totalDataVoxels(plan)).toBe(512 * 384 * 640)
    expect(plan.chunks[0].gridIndex).toEqual([0, 0, 0])
    expect(plan.chunks[23].gridIndex).toEqual([1, 2, 3])
  })

  test('grows an axis whose brick would not fit the device limit', () => {
    // One brick per axis at level 0 would need 512 voxels of texture.
    const plan = chunkVolumeMultiLOD(pyramid, anyFocus, 128, {
      haloSize: [2, 2, 2],
      minLevel: 0,
      gridDims: [1, 1, 1],
    })
    for (const c of plan.chunks) {
      expect(Math.max(...c.texDims)).toBeLessThanOrEqual(128)
    }
    expect(plan.chunks.length).toBe(
      plan.gridDims[0] * plan.gridDims[1] * plan.gridDims[2],
    )
    expect(plan.gridDims[0]).toBeGreaterThan(1)
  })

  test('ignores the focus, radius and brick cap it replaces', () => {
    const opts = { minLevel: 1, gridDims: [2, 2, 2] as Vec3i }
    const near = chunkVolumeMultiLOD(pyramid, anyFocus, 512, opts)
    const far = chunkVolumeMultiLOD(
      pyramid,
      { center: [500, 380, 630], radius: 400 },
      512,
      { ...opts, maxBricks: 2, budgetBytes: 1 },
    )
    expect(far.chunks.length).toBe(8)
    expect(far.chunks).toEqual(near.chunks)
  })
})

describe('matchChunksByContent', () => {
  const pyramid: Vec3i[] = [
    [512, 512, 512],
    [256, 256, 256],
    [128, 128, 128],
    [64, 64, 64],
  ]

  test('matches identical bricks and skips changed ones', () => {
    const a = chunkVolumeMultiLOD(
      pyramid,
      { center: [128, 256, 256], radius: 96 },
      2048,
      { cellEdge: 64 },
    )
    const b = chunkVolumeMultiLOD(
      pyramid,
      { center: [384, 256, 256], radius: 96 },
      2048,
      { cellEdge: 64 },
    )
    const map = matchChunksByContent(a, b)
    // Some bricks are shared (far from both foci) -> non-empty, and every match
    // points at a content-identical brick.
    expect(map.size).toBeGreaterThan(0)
    for (const [oi, ni] of map) {
      expect(a.chunks[oi].sourceLevel).toBe(b.chunks[ni].sourceLevel)
      expect(a.chunks[oi].voxelOrigin).toEqual(b.chunks[ni].voxelOrigin)
      expect(a.chunks[oi].texOrigin).toEqual(b.chunks[ni].texOrigin)
    }
    // The focus shifted, so it is not a full 1:1 identity map.
    expect(map.size).toBeLessThan(a.chunks.length)
    // An identical plan maps every brick to itself.
    const self = matchChunksByContent(a, a)
    expect(self.size).toBe(a.chunks.length)
    for (const [oi, ni] of self) expect(oi).toBe(ni)
  })
})

describe('chunkOwnedTexBox', () => {
  // The real hoa_heart pyramid: NOT exact halvings, which is what makes the
  // level grid disagree with the common grid in the first place.
  const heart: Vec3i[] = [
    [5787, 5943, 7865],
    [2894, 2972, 3933],
    [1447, 1486, 1967],
    [724, 743, 984],
    [362, 372, 492],
    [181, 186, 246],
    [91, 93, 123],
  ]

  test('is the halo-inset data box for a single-level plan', () => {
    const plan = chunkVolume([600, 300, 700], 256)
    expect(plan.chunks.length).toBeGreaterThan(1)
    for (const c of plan.chunks) {
      const { origin, size } = chunkOwnedTexBox(plan, c)
      for (let a = 0; a < 3; a++) {
        // Exact equality, not toBeCloseTo: a single-level plan must be
        // bit-identical to what the renderer computed before this helper.
        expect(origin[a]).toBe(c.haloLow[a] / c.texDims[a])
        expect(size[a]).toBe(
          (c.texDims[a] - c.haloLow[a] - c.haloHigh[a]) / c.texDims[a],
        )
      }
    }
  })

  test('maps a common-grid point to its true level coordinate', () => {
    const plan = chunkVolumeMultiLOD(
      heart,
      { center: [2800, 3000, 4000], radius: 256 },
      256,
      { cellEdge: 128, budgetBytes: 1.5 * 1024 ** 3, maxBricks: 240 },
    )
    expect(plan.chunks.length).toBeGreaterThan(1)
    // At least one brick must be off the finest level, or the case under test
    // (level grid != common grid) never arises.
    expect(plan.chunks.some((c) => (c.sourceLevel ?? 0) > 0)).toBe(true)

    for (const c of plan.chunks) {
      const dims = plan.levelDims?.[c.sourceLevel ?? 0] ?? plan.volumeDims
      const { origin, size } = chunkOwnedTexBox(plan, c)
      // Walk the brick's own [0,1] cube, the same parameter the vertex shader
      // interpolates, and check the texture coordinate the fragment shader
      // derives lands on the level voxel the common position actually names.
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        for (let a = 0; a < 3; a++) {
          const common = c.voxelOrigin[a] + f * c.voxelDims[a]
          const scale = dims[a] / plan.volumeDims[a]
          const texFrac = origin[a] + f * size[a]
          const levelCoord = c.texOrigin[a] + texFrac * c.texDims[a]
          expect(levelCoord).toBeCloseTo(common * scale, 6)
          // And the sample stays inside the uploaded texture.
          expect(texFrac).toBeGreaterThanOrEqual(0)
          expect(texFrac).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  test('neighbours agree on the level coordinate at a shared face', () => {
    const plan = chunkVolumeMultiLOD(
      heart,
      { center: [2800, 3000, 4000], radius: 256 },
      256,
      { cellEdge: 128, budgetBytes: 1.5 * 1024 ** 3, maxBricks: 240 },
    )
    // Level coordinate a brick assigns to a common-grid position, via the
    // exact chain the shaders walk.
    const levelAt = (
      c: (typeof plan.chunks)[number],
      a: number,
      common: number,
    ): number => {
      const { origin, size } = chunkOwnedTexBox(plan, c)
      const f = (common - c.voxelOrigin[a]) / c.voxelDims[a]
      return c.texOrigin[a] + (origin[a] + f * size[a]) * c.texDims[a]
    }
    let shared = 0
    for (const c of plan.chunks) {
      for (const n of plan.chunks) {
        if (n === c || (n.sourceLevel ?? 0) !== (c.sourceLevel ?? 0)) continue
        for (let a = 0; a < 3; a++) {
          // n sits immediately above c on axis a and overlaps it elsewhere.
          if (n.voxelOrigin[a] !== c.voxelOrigin[a] + c.voxelDims[a]) continue
          const face = n.voxelOrigin[a]
          shared++
          expect(levelAt(c, a, face)).toBeCloseTo(levelAt(n, a, face), 6)
        }
      }
    }
    expect(shared).toBeGreaterThan(0)
  })
})

describe('chunksToKeepResident', () => {
  const oldToNew = new Map([
    [0, 0],
    [1, 2],
  ])
  const lit = (ci: number) => ci === 1
  // Three 10^3 bricks: 4000 B each unlit, 8000 B lit.
  const newPlan = {
    chunks: [0, 1, 2].map(() => ({ texDims: [10, 10, 10] })),
  } as unknown as ChunkPlan

  test('drops lit bricks only when unlit and over budget', () => {
    expect(chunksToKeepResident(oldToNew, false, lit, newPlan, 0)).toEqual(
      oldToNew,
    )
    // 4000 + 4000 + 8000 > 15000; the decoded-tier map stays whole.
    expect(chunksToKeepResident(oldToNew, true, lit, newPlan, 15000)).toEqual(
      new Map([[0, 0]]),
    )
    expect(oldToNew.size).toBe(2)
    expect(chunksToKeepResident(oldToNew, true, lit, newPlan, 16000)).toEqual(
      oldToNew,
    )
  })
})

describe('chunkVolumeMultiLOD — slices placement', () => {
  test('bricks follow the plane under the floor, prefetch is bounded, empty keeps one', () => {
    const pyr: Vec3i[] = [
      [64, 64, 64],
      [32, 32, 32],
      [16, 16, 16],
    ]
    // An axial plane on a brick face (z = 32), whole slice, wanting L0.
    const axial = {
      point: [0, 0, 32] as Vec3f,
      normal: [0, 0, 1] as Vec3f,
      min: [0, 0, 32] as Vec3f,
      max: [64, 64, 32] as Vec3f,
      level: 0,
    }
    const plan = (maxBricks: number, views = [axial]) =>
      chunkVolumeMultiLOD(pyr, { center: [0, 0, 0], radius: 1 }, 256, {
        cellEdge: 16,
        haloSize: [0, 0, 0],
        maxBricks,
        slices: {
          views,
          floorLevel: 2,
          precacheFraction: 0.25,
          focus: [8, 8, 40],
        },
      }).chunks
    const onPlane = (c: VolumeChunkDesc) => c.voxelOrigin[2] === 32
    // 16 L0 bricks cover the plane, taking only the brick above the face
    // (as chunksCrossingSlice samples); 8 more slots go to the slabs beside it.
    const roomy = plan(24)
    expect(roomy.filter(onPlane).length).toBe(16)
    expect(roomy.every((c) => c.sourceLevel === 0)).toBe(true)
    expect(roomy.length).toBe(24)
    // The prefetch (slabs at z 16..32 and 48..64, equally far from z = 40)
    // goes nearest the focus first: the bricks nearest (x, y) = (8, 8).
    expect(
      roomy
        .filter((c) => !onPlane(c))
        .every((c) => c.voxelOrigin[0] + c.voxelOrigin[1] <= 32),
    ).toBe(true)
    // Six visible slots cannot hold 16 L0 bricks: the view coarsens to L1
    // (four 32-voxel bricks), never to the floor level.
    const tight = plan(8)
    expect(tight.filter((c) => c.voxelOrigin[2] === 32).length).toBe(4)
    expect(tight.every((c) => c.sourceLevel === 1)).toBe(true)
    expect(tight.length).toBeLessThanOrEqual(8)
    // Too few slots for even L1: the nearest L1 bricks, not the floor brick.
    const starved = plan(3)
    expect(starved.length).toBe(3)
    expect(starved.every((c) => c.sourceLevel === 1)).toBe(true)
    // No drawn slice: one brick, the floor-level cell holding the focus.
    const none = plan(24, [])
    expect(none.length).toBe(1)
    expect(none[0].sourceLevel).toBe(2)
    expect(none[0].voxelOrigin[2]).toBeLessThanOrEqual(40)
    // A detail cap coarser than the floor plans nothing: the one brick still
    // matches the floor, not the cap.
    const capped = chunkVolumeMultiLOD(
      pyr,
      { center: [0, 0, 0], radius: 1 },
      256,
      {
        cellEdge: 16,
        haloSize: [0, 0, 0],
        maxBricks: 24,
        minLevel: 2,
        slices: {
          views: [axial],
          floorLevel: 1,
          precacheFraction: 0.25,
          focus: [8, 8, 40],
        },
      },
    ).chunks
    expect(capped.map((c) => c.sourceLevel)).toEqual([1])
  })
})

describe('chunkLimitForBytes', () => {
  test('splits a volume that fits every axis but not one texture', () => {
    // A 1024x1440x256 tomogram: 1.5 GB as RGBA8 drew black on WebGL2.
    const dims: Vec3i = [1024, 1440, 256]
    const limit = chunkLimitForBytes(dims, 2048, 2 ** 30)
    const { chunks } = chunkVolume(dims, limit, [3, 3, 3])
    expect(chunks.length).toBe(2)
    for (const { texDims } of chunks)
      expect(texDims[0] * texDims[1] * texDims[2] * 4).toBeLessThanOrEqual(
        2 ** 30,
      )
    expect(chunkLimitForBytes([512, 512, 512], 2048, 2 ** 30)).toBe(2048)
  })
})
