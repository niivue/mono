import { expect, test } from 'bun:test'
import type { mat4 } from 'gl-matrix'
import NiiVue from '@/index'
import { vox2mm } from '@/math/NVTransforms'
import { PEN_SHAPE } from '@/NVConstants'
import { devImageUrl } from '@/testing/headless'
import type { VoxelBox } from './types'

// An edit made through the extension context (`ctx.drawing.update`) used to be
// invisible to Undo: nothing public could push a snapshot. `pushUndo()` /
// `drawAddUndoBitmap()` close that gap.

test('pushUndo before ctx.drawing.update makes the edit undoable', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
  const ctx = nv.createExtensionContext()
  ctx.createEmptyDrawing()
  const dr = ctx.drawing
  if (!dr) throw new Error('no drawing')
  const painted = () => dr.bitmap.reduce((n, v) => (v ? n + 1 : n), 0)
  const stamp = (value: number) => {
    const b = new Uint8Array(dr.bitmap) // copy of the current bitmap
    for (let i = 1000; i < 1100; i++) b[i] = value
    return b
  }

  // (a) An update with no snapshot: Undo has nothing to restore.
  dr.update(stamp(1))
  expect(painted()).toBe(100)
  nv.drawUndo()
  expect(painted()).toBe(100) // nothing on the stack -> edit stays

  // (b) pushUndo, then update: Undo restores the pushed bitmap.
  dr.pushUndo()
  dr.update(stamp(2))
  expect(dr.bitmap[1000]).toBe(2) // the edit wrote value 2 ...
  nv.drawUndo()
  expect(dr.bitmap[1000]).toBe(1) // ... and Undo restored the value-1 bitmap

  // Undo restores INTO the existing array: an extension that installed a
  // SharedArrayBuffer view (MagicWandShared's preview) must still be looking
  // at the live drawing afterwards.
  dr.pushUndo()
  dr.update(stamp(3))
  const imgBeforeUndo = nv.drawingVolume?.img
  nv.drawUndo()
  expect(nv.drawingVolume?.img).toBe(imgBeforeUndo)

  // (c) The controller method is the same thing, usable without a context.
  nv.drawAddUndoBitmap()
  dr.update(new Uint8Array(dr.bitmap.length)) // clear everything
  expect(painted()).toBe(0)
  nv.drawUndo()
  expect(painted()).toBe(100) // the clear was undoable too

  // With no drawing open it is a no-op.
  nv.closeDrawing()
  nv.drawAddUndoBitmap()
  expect(nv.drawUndoBitmaps).toHaveLength(0)
})

// Undo entries share unchanged 32³ bricks (#984): a snapshot must re-encode
// every brick edited since the last one, bounded or not, and an undo must
// decode every brick that differs, or a stale shared brick survives Undo.
test('undo across bricks restores bounded and unbounded edits', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
  const ctx = nv.createExtensionContext()
  ctx.createEmptyDrawing() // 91x109x91: 3x4x3 bricks
  // Fetched afresh: a handle reads the drawing it was taken from.
  const dr = () => {
    const d = ctx.drawing
    if (!d) throw new Error('no drawing')
    return d
  }
  const { dimX, dimY } = dr().dims
  const a = { min: [1, 1, 1], max: [2, 2, 2] } as const // first brick
  const b = { min: [80, 100, 80], max: [81, 101, 81] } as const // last brick
  const at = (p: readonly number[]) =>
    dr().bitmap[p[0] + dimX * (p[1] + dimY * p[2])]
  const paint = (box: typeof a | typeof b, v: number) =>
    dr().updateRegion(
      { min: [...box.min], max: [...box.max] },
      new Uint8Array(8).fill(v),
    )

  const undoBoxes: (VoxelBox | undefined)[] = []
  nv.addEventListener('drawingChanged', (e) => {
    if (e.detail.action === 'undo') undoBoxes.push(e.detail.box)
  })
  dr().pushUndo()
  paint(a, 1)
  dr().pushUndo()
  paint(b, 2)
  nv.drawUndo()
  expect([at(a.min), at(b.min)]).toEqual([1, 0])
  nv.drawUndo()
  expect(at(a.min)).toBe(0)
  // The second undo restores only a's brick, not a box spanning both edits.
  expect(undoBoxes[1]?.max).toEqual([31, 31, 31])

  // An unbounded update may touch any brick.
  dr().pushUndo()
  const full = new Uint8Array(dr().bitmap)
  full[b.min[0] + dimX * (b.min[1] + dimY * b.min[2])] = 3
  dr().update(full)
  nv.drawUndo()
  expect(at(b.min)).toBe(0)

  // Overwrite off: a snapshot must not merge the previous entry's labels
  // back, or an erased voxel comes back at the next edit.
  nv.drawIsFillOverwriting = false
  ctx.createEmptyDrawing()
  paint(a, 5)
  dr().pushUndo()
  paint(a, 0)
  dr().pushUndo()
  expect(at(a.min)).toBe(0)
})

// Redo walks the same ring as undo: the first undo stores the latest state,
// an edit after undo drops the abandoned future, and undo past the oldest
// wraps to the newest, skipping empty slots.
test('drawRedo steps forward through the undo ring', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
  const ctx = nv.createExtensionContext()
  ctx.createEmptyDrawing()
  const dr = () => ctx.drawing as NonNullable<typeof ctx.drawing>
  const set = (v: number) => {
    dr().pushUndo()
    dr().updateRegion({ min: [0, 0, 0], max: [0, 0, 0] }, new Uint8Array([v]))
  }
  const at0 = () => dr().bitmap[0]
  set(1)
  set(2)
  set(3)
  nv.drawUndo()
  nv.drawUndo()
  expect(at0()).toBe(1)
  // A pre-edit snapshot + write that changes nothing (e.g. a blocked pen/wand
  // click or a preview put in and taken out) is no edit and keeps redo intact.
  dr().pushUndo()
  dr().updateRegion({ min: [0, 0, 0], max: [0, 0, 0] }, new Uint8Array([1]))
  nv.drawRedo()
  expect(at0()).toBe(2)
  set(4) // abandons state 3
  nv.drawRedo()
  expect(at0()).toBe(4) // nothing ahead of an edit
  const seen = [0, 1, 2, 3, 4].map(() => {
    nv.drawUndo()
    return at0()
  })
  // 4 -> 2 -> 1 -> 0 -> wrap to 4 (3 is gone)
  expect(seen).toEqual([2, 1, 0, 4, 2])
  nv.drawRedo()
  expect(at0()).toBe(4)
})

// Edits index the drawing with the background's grid: after the background
// changes shape their dirty box no longer locates the voxels, so Undo must
// fall back to the whole drawing.
test('undo removes a shape drawn after the background changed shape', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([{ url: devImageUrl('volumes/hippo.nii.gz') }])
  nv.createEmptyDrawing()
  await nv.loadVolumes([{ url: devImageUrl('volumes/mni152.nii.gz') }])
  const img = () => nv.drawingVolume?.img as Uint8Array
  const bg = nv.volumes[0]
  if (!bg.matRAS) throw new Error('no matRAS')
  // Near the corner, so the misindexed writes still land in the drawing.
  const mm = (v: number[]) => Array.from(vox2mm(null, v, bg.matRAS as mat4))
  nv.drawAddUndoBitmap()
  nv.drawShapeFill(PEN_SHAPE.SPHERE, mm([10, 10, 10]), mm([10, 10, 14]))
  expect(img().some((v) => v)).toBe(true)
  nv.drawUndo()
  expect(img().some((v) => v)).toBe(false)
})
