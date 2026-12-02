import { describe, expect, test } from 'bun:test'
import { SLICE_TYPE } from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import {
  buildScissorsCost,
  livewireBacktrack,
  livewireFieldScissors,
} from './livewire'
import {
  extractLivewireSlice,
  gridToSlice2D,
  slice2DToGrid,
} from './livewireSlice'

// A W x H image with a bright vertical stripe at column `stripeX`.
function stripeImage(w: number, h: number, stripeX: number): Float32Array {
  const img = new Float32Array(w * h)
  for (let y = 0; y < h; y++) img[y * w + stripeX] = 100
  return img
}

describe('livewire', () => {
  test('backtracked path is seed-first, 8-connected, ends at the target', () => {
    const w = 20
    const h = 20
    const sc = buildScissorsCost(stripeImage(w, h, 10), w, h, 0, 100)
    const prev = livewireFieldScissors(sc, w, h, 10, 2)
    const path = livewireBacktrack(prev, w, 10, 17)
    expect(path[0]).toEqual({ x: 10, y: 2 })
    expect(path[path.length - 1]).toEqual({ x: 10, y: 17 })
    for (let i = 1; i < path.length; i++) {
      const dx = Math.abs(path[i].x - path[i - 1].x)
      const dy = Math.abs(path[i].y - path[i - 1].y)
      expect(dx).toBeLessThanOrEqual(1)
      expect(dy).toBeLessThanOrEqual(1)
      expect(dx + dy).toBeGreaterThan(0)
    }
  })

  // From seeds 3 columns off a step edge, the path still runs along the edge.
  test('the path runs along a step edge', () => {
    const w = 24
    const h = 24
    const img = new Float32Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 12; x < w; x++) img[y * w + x] = 100
    const sc = buildScissorsCost(img, w, h, 0, 100)
    const path = livewireBacktrack(
      livewireFieldScissors(sc, w, h, 9, 2),
      w,
      9,
      21,
    )
    const mid = path.filter((p) => p.y >= 6 && p.y <= 17)
    expect(mid.length).toBeGreaterThan(0)
    for (const p of mid) expect(Math.abs(p.x - 11.5)).toBeLessThanOrEqual(1.5)
  })
})

// A sheared volume (z mm = k + 0.3 j): the shown axial voxel layer's mm depth
// varies across the slice. Live wire sampled the world plane through the
// slice's origin and mapped clicks through it: wrong layer, shifted pixels.
test('live wire samples and maps the shown voxel layer of a sheared volume', () => {
  const M = 20
  const img = new Float32Array(M * M * M)
  for (let k = 0; k < M; k++) img.fill(k, k * M * M, (k + 1) * M * M)
  const vol = {
    img,
    hdr: { scl_slope: 1, scl_inter: 0 },
    dimsRAS: [3, M, M, M],
    pixDimsRAS: [1, 1, 1, 1],
    matRAS: new Float32Array([
      1, 0, 0, 0, 0, 1, 0, 0, 0, 0.3, 1, 0, 0, 0, 0, 1,
    ]),
    img2RASstart: [0, 0, 0],
    img2RASstep: [1, M, M * M],
    nVox3D: M * M * M,
    calMin: 0,
    calMax: M,
  } as unknown as NVImage
  // Layer 5 is shown; voxel (15, 15, 5) is at mm (15, 15, 9.5), where the
  // world plane through the slice's origin would be layer 10.
  const slice = extractLivewireSlice(vol, SLICE_TYPE.AXIAL, 5)
  if (!slice) throw new Error('no slice')
  const g = slice2DToGrid(slice, { x: 15, y: 15 })
  expect(g).toEqual({ x: 15, y: 15 })
  expect(slice.image[g.y * slice.width + g.x]).toBe(5)
  const back = gridToSlice2D(slice, 15, 15)
  expect([back.x, back.y]).toEqual([15, 15])
})
