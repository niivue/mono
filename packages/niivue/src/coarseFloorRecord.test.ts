import { expect, test } from 'bun:test'
import NiiVue from '@/NVControlBase'

test('a floor whose upload fails is not recorded', async () => {
  const nv = new NiiVue({}, {} as never)
  nv.drawScene = () => {}
  const a = { id: 'a' } as never
  nv.view = { setCoarseFloor: async () => {} } as never
  await nv.setBaseCoarseFloor(a)
  expect(nv._baseCoarseFloor).toBe(a)
  expect(nv._baseCoarseFloorSets).toBe(1)
  // A failed upload leaves the old floor drawn, so the record must not move.
  nv.view = {
    setCoarseFloor: async () => {
      throw new Error('upload failed')
    },
  } as never
  await expect(nv.setBaseCoarseFloor({ id: 'b' } as never)).rejects.toThrow(
    'upload failed',
  )
  expect(nv._baseCoarseFloor).toBe(a)
  expect(nv._baseCoarseFloorSets).toBe(1)
})

test('an explicit floor write drops a queued retry', async () => {
  const nv = new NiiVue({}, {} as never)
  nv.drawScene = () => {}
  nv.view = {
    setCoarseFloor: async () => {},
    updateBindGroups: async () => {
      throw new Error('frame upload failed')
    },
  } as never
  const frame1 = { id: 'frame 1' } as never
  nv._queueBaseCoarseFloor(frame1)
  await nv._updateGLChanged().catch(() => {})
  expect(nv._queuedCoarseFloor?.floor).toBe(frame1) // kept for a retry
  // The next frame switch tests queue ownership by reference: a stale retry
  // would claim the floor and undo this clear.
  await nv.setBaseCoarseFloor(null)
  expect(nv._queuedCoarseFloor).toBeNull()
})

test('a failed install restores the owed frame floor unless a write committed', async () => {
  const nv = new NiiVue({}, {} as never)
  nv.drawScene = () => {}
  const frame1 = { id: 'frame 1' } as never
  const a = { id: 'a' } as never
  const b = { id: 'b' } as never
  let releaseA = () => {}
  nv.view = {
    setCoarseFloor: (floor: unknown) =>
      floor === a
        ? new Promise<void>((r) => {
            releaseA = r
          })
        : floor === b
          ? Promise.reject(new Error('upload failed'))
          : Promise.resolve(),
    updateBindGroups: async () => {},
  } as never
  // A supersedes frame 1 but never commits; B supersedes A and fails.
  nv._queueBaseCoarseFloor(frame1)
  const first = nv.setBaseCoarseFloor(a)
  await expect(nv.setBaseCoarseFloor(b)).rejects.toThrow('upload failed')
  releaseA()
  await first
  await nv._updateGLChanged()
  expect(nv._baseCoarseFloor).toBe(frame1)
  // A committed clear settles the debt: a later failure restores nothing.
  nv._queueBaseCoarseFloor(frame1)
  await nv.setBaseCoarseFloor(null)
  await expect(nv.setBaseCoarseFloor(b)).rejects.toThrow('upload failed')
  await nv._updateGLChanged()
  expect(nv._baseCoarseFloor).toBeNull()
})
