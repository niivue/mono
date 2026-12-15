import { expect, test } from 'bun:test'
import NiiVue from '@/index'
import type { DrawingChangedDetail } from '@/NVEvents'
import { devImageUrl } from '@/testing/headless'
import type { VoxelBox } from './types'

// Bounded counterparts of `ctx.drawing.update` and `ctx.backgroundVolume.imgRAS`:
// an edit confined to a box reads and writes only that box.

async function context(volume: string) {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: devImageUrl(`volumes/${volume}`) }])
  const ctx = nv.createExtensionContext()
  ctx.createEmptyDrawing()
  const dr = ctx.drawing
  const bg = ctx.backgroundVolume
  if (!dr || !bg) throw new Error('no drawing or background volume')
  return { nv, ctx, dr, bg }
}

const box: VoxelBox = { min: [3, 4, 5], max: [6, 5, 7] } // 4 x 2 x 3

test('updateRegion writes the box, x fastest, and nothing else', async () => {
  const { dr } = await context('hippo.nii.gz')
  const { dimX, dimY } = dr.dims
  const voxels = Uint8Array.from({ length: 4 * 2 * 3 }, (_, i) => i + 1)
  dr.updateRegion(box, voxels)
  const at = (x: number, y: number, z: number) =>
    dr.bitmap[x + dimX * (y + dimY * z)]
  expect(at(3, 4, 5)).toBe(1)
  expect(at(6, 4, 5)).toBe(4)
  expect(at(3, 5, 5)).toBe(5)
  expect(at(3, 4, 6)).toBe(9)
  expect(at(6, 5, 7)).toBe(24)
  expect(dr.bitmap.reduce((n, v) => (v ? n + 1 : n), 0)).toBe(24)
})

test('updateRegion is bounded: it reports and marks only the box', async () => {
  const { nv, dr } = await context('hippo.nii.gz')
  const details: DrawingChangedDetail[] = []
  nv.addEventListener('drawingChanged', (e) => details.push(e.detail))
  dr.updateRegion(box, new Uint8Array(24).fill(1))
  expect(details).toEqual([{ action: 'update', box }])
  // What the next drawing flush converts and uploads.
  expect(nv._drawDirtyBox).toEqual(box)
  // A whole-bitmap update reports no box.
  dr.update(new Uint8Array(dr.bitmap.length))
  expect(details[1]).toEqual({ action: 'update' })
})

test('updateRegion rejects a box off the drawing or voxels of another size', async () => {
  const { dr } = await context('hippo.nii.gz')
  const { dimX } = dr.dims
  expect(() => dr.updateRegion(box, new Uint8Array(23))).toThrow(RangeError)
  expect(() =>
    dr.updateRegion(
      { min: [dimX - 1, 0, 0], max: [dimX, 0, 0] },
      new Uint8Array(2),
    ),
  ).toThrow(RangeError)
  expect(dr.bitmap.some((v) => v)).toBe(false)
})

// PIL is stored posterior-inferior-left: RAS order is a reordered read.
for (const volume of ['mni152.nii.gz', 'PIL.nii.gz']) {
  test(`imgRASRegion is the box of imgRAS (${volume})`, async () => {
    const { bg } = await context(volume)
    // An asymmetric box around the centre, where the image has structure.
    const c = [bg.dims.dimX >> 1, bg.dims.dimY >> 1, bg.dims.dimZ >> 1]
    const mid: VoxelBox = {
      min: [c[0] - 4, c[1] - 1, c[2] - 2],
      max: [c[0] + 3, c[1] + 2, c[2]],
    }
    const whole = bg.imgRAS
    const region = bg.imgRASRegion(mid)
    if (!whole || !region) throw new Error('no image data')
    const { dimX, dimY } = bg.dims
    const expected: number[] = []
    for (let z = mid.min[2]; z <= mid.max[2]; z++)
      for (let y = mid.min[1]; y <= mid.max[1]; y++)
        for (let x = mid.min[0]; x <= mid.max[0]; x++)
          expected.push(whole[x + dimX * (y + dimY * z)])
    expect(Array.from(region)).toEqual(expected)
    expect(new Set(expected).size).toBeGreaterThan(1)
  })
}

test('imgRASRegion rejects a box off the volume', async () => {
  const { bg } = await context('hippo.nii.gz')
  expect(() => bg.imgRASRegion({ min: [0, 0, -1], max: [1, 1, 1] })).toThrow(
    RangeError,
  )
})

test('updateRegion copies rows within the drawing without reading its own writes', async () => {
  const { dr } = await context('hippo.nii.gz')
  const { dimX } = dr.dims
  dr.bitmap.fill(1, 0, dimX)
  dr.bitmap.fill(2, dimX, 2 * dimX)
  // Rows 0..1 moved down one: the first row written is the second one read.
  dr.updateRegion(
    { min: [0, 1, 0], max: [dimX - 1, 2, 0] },
    dr.bitmap.subarray(0, 2 * dimX),
  )
  expect([dr.bitmap[dimX], dr.bitmap[2 * dimX]]).toEqual([1, 2])
})

test('updateRegion addresses the drawing, not a reshaped background', async () => {
  const { nv, ctx } = await context('hippo.nii.gz')
  await nv.loadVolumes([{ url: devImageUrl('volumes/mni152.nii.gz') }])
  const dr = ctx.drawing
  const d = nv.drawingVolume?.dimsRAS
  if (!dr || !d) throw new Error('drawing closed by the new background')
  expect([dr.dims.dimX, dr.dims.dimY, dr.dims.dimZ]).toEqual([d[1], d[2], d[3]])
  expect([...dr.voxelSizeMM]).toEqual(
    (nv.drawingVolume?.pixDimsRAS as number[]).slice(1, 4),
  )
  const details: DrawingChangedDetail[] = []
  nv.addEventListener('drawingChanged', (e) => details.push(e.detail))
  dr.updateRegion({ min: [0, 1, 0], max: [0, 1, 0] }, new Uint8Array([7]))
  expect(dr.bitmap[d[1]]).toBe(7)
  // Still bounded: the box is in the drawing's grid.
  expect(details[0].box).toEqual({ min: [0, 1, 0], max: [0, 1, 0] })
})
