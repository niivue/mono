import { expect, test } from 'bun:test'
import type { mat4 } from 'gl-matrix'
import NiiVue from '@/index'
import { vox2mm } from '@/math/NVTransforms'
import { PEN_SHAPE } from '@/NVConstants'
import { devImageUrl } from '@/testing/headless'

// The flush hands the view the drawing as RGBA. Stand in for the view while it
// runs (and only then, so no frame renders through the stand-in) and record
// what it is given.
async function flushHarness() {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
  nv.createEmptyDrawing()
  const uploads: Uint8Array[] = []
  const view = { refreshDrawing: (rgba: Uint8Array) => uploads.push(rgba) }
  const flush = () => {
    Object.assign(nv, { view })
    ;(nv as unknown as { _flushDrawing(): void })._flushDrawing()
    Object.assign(nv, { view: null })
  }
  const d = nv.volumes[0].dimsRAS as number[]
  const index = (x: number, y: number, z: number) => x + d[1] * (y + d[2] * z)
  const alpha = (x: number, y: number, z: number) =>
    uploads[uploads.length - 1][index(x, y, z) * 4 + 3]
  return { nv, uploads, flush, index, alpha }
}

test('a pen stroke converts only its dirty box into the kept RGBA', async () => {
  const { nv, uploads, flush, index, alpha } = await flushHarness()
  const bitmap = nv.drawingVolume?.img as Uint8Array
  flush() // first build: everything
  bitmap[index(5, 5, 5)] = 1
  bitmap[index(20, 20, 20)] = 1 // changed, but no stroke marked it
  nv.markDrawDirty(5, 5, 5, 1)
  flush()
  expect(uploads[1]).toBe(uploads[0])
  expect(alpha(5, 5, 5)).toBeGreaterThan(0)
  expect(alpha(20, 20, 20)).toBe(0)
  // Erasing inside a marked box clears the RGBA again.
  bitmap[index(5, 5, 5)] = 0
  nv.markDrawDirty(5, 5, 5, 1)
  flush()
  expect(alpha(5, 5, 5)).toBe(0)
})

test('a flush with no stroke, or a new opacity, converts everything', async () => {
  const { nv, flush, index, alpha } = await flushHarness()
  const bitmap = nv.drawingVolume?.img as Uint8Array
  flush()
  bitmap[index(20, 20, 20)] = 1
  flush() // undo, clear, an extension's update: no box
  expect(alpha(20, 20, 20)).toBeGreaterThan(0)
  bitmap[index(30, 30, 30)] = 1
  nv.model.draw.opacity = 0.25
  nv.markDrawDirty(5, 5, 5, 1)
  flush() // the opacity is baked into every voxel
  expect(alpha(30, 30, 30)).toBeGreaterThan(0)
  expect(alpha(20, 20, 20)).toBe(alpha(30, 30, 30))
})

test('closing the drawing drops the kept RGBA', async () => {
  const { nv, uploads, flush } = await flushHarness()
  flush()
  nv.closeDrawing()
  nv.createEmptyDrawing()
  flush()
  expect(uploads[1]).not.toBe(uploads[0])
})

test('after the background changes shape, a shape edit uploads in full', async () => {
  const { nv, uploads, flush } = await flushHarness()
  await nv.loadVolumes([{ url: devImageUrl('volumes/mni152.nii.gz') }])
  flush()
  const bg = nv.volumes[0]
  const mm = (v: number[]) => Array.from(vox2mm(null, v, bg.matRAS as mat4))
  // Near the corner, so the background-grid writes land in the drawing.
  nv.drawShapeFill(PEN_SHAPE.SPHERE, mm([10, 10, 10]), mm([10, 10, 14]))
  flush()
  const bitmap = nv.drawingVolume?.img as Uint8Array
  const rgba = uploads[uploads.length - 1]
  let painted = 0
  for (let i = 0; i < bitmap.length; i++) {
    if (!bitmap[i]) continue
    painted++
    expect(rgba[i * 4 + 3]).toBeGreaterThan(0)
  }
  expect(painted).toBeGreaterThan(0)
})
