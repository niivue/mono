import { expect, test } from 'bun:test'
import NiiVue from '@/NVControl'
import type { NiiVueLocation } from '@/NVTypes'
import { createNiftiArray } from '@/volume/utils'

// Axial slice k holds the value k. An even slice count puts the default
// crosshair between two slices, where float32 noise picks the side.
const slab = (name: string, offset = 0) => {
  const [nx, ny, nz] = [4, 4, 36]
  const img = new Uint8Array(nx * ny * nz).map(
    (_, i) => Math.floor(i / (nx * ny)) + offset,
  )
  const affine = [1, 0, 0, -2, 0, 1, 0, -2, 0, 0, 1.2, -88.13, 0, 0, 0, 1]
  return new File(
    [createNiftiArray([nx, ny, nz], [1, 1, 1.2], affine, 2, img)],
    name,
  )
}

test('the default crosshair reads and steps from the slice drawn', async () => {
  const nv = new NiiVue({})
  const seen: NiiVueLocation[] = []
  nv.addEventListener('locationChange', (e) => seen.push(e.detail))
  await nv.loadVolumes([{ url: slab('a.nii') }])
  const shown = () => Math.floor(nv.model.getSliceTexFrac(2) * 36)
  const first = shown()
  expect(seen.at(-1)?.vox[2]).toBe(first)
  expect(seen.at(-1)?.values[0].value).toBe(first)
  for (const step of [1, -1]) {
    nv.crosshairPos = [0.5, 0.5, 0.5]
    nv.moveCrosshairInVox(0, 0, step)
    expect(shown()).toBe(first + step)
  }
  // Swapping the volume refreshes the readout without moving the crosshair.
  const slice = shown()
  await nv.loadVolumes([{ url: slab('b.nii', 100) }])
  expect(seen.at(-1)?.values[0].value).toBe(slice + 100)
  // An overlay on the same grid reads the same slice, and removal refreshes.
  nv.crosshairPos = [0.5, 0.5, 0.5]
  await nv.addVolume({ url: slab('c.nii') })
  expect(seen.at(-1)?.values.map((v) => v.value)).toEqual([first + 100, first])
  expect(nv.sampleVolumes()[1].value).toBe(first)
  await nv.removeAllVolumes()
  expect(seen.at(-1)).toMatchObject({ values: [], string: '' })
})
