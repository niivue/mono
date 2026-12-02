import { expect, test } from 'bun:test'
import NiiVue from '@niivue/niivue'
import { keepCrosshair } from './keepCrosshair'
import { DEFAULT_OPTIONS } from './NiivueViewport'

// An n-voxel uint8 cube of 1 mm voxels, the first centred on the origin.
function cube(nv: NiiVue, n: number) {
  const view = new DataView(new ArrayBuffer(352 + n ** 3))
  view.setInt32(0, 348, true)
  for (const [i, d] of [3, n, n, n].entries())
    view.setInt16(40 + 2 * i, d, true)
  view.setInt16(70, 2, true) // uint8
  view.setInt16(72, 8, true)
  for (let i = 0; i < 4; i++) view.setFloat32(76 + 4 * i, 1, true)
  view.setFloat32(108, 352, true)
  view.setInt16(254, 1, true) // sform_code
  for (let i = 0; i < 3; i++) view.setFloat32(280 + 20 * i, 1, true)
  view.setUint32(344, 0x00312b6e, true) // 'n+1\0'
  return nv.prepareVolume({ url: new File([view.buffer], `cube${n}.nii`) })
}

// x is off the base's voxels, then outside its box (a wider linked pane's).
test.each([
  1.25, 6,
])('adding, removing or reloading volumes keeps the crosshair at x = %p', async (x) => {
  globalThis.requestAnimationFrame ??= () => 0
  const nv = new NiiVue(DEFAULT_OPTIONS)
  const [base, overlay, reloaded] = await Promise.all(
    [4, 8, 4].map((n) => cube(nv, n)),
  )
  if (!base || !overlay || !reloaded) throw new Error('no volume')
  await nv.loadVolumes([base])
  nv.crosshairPos = nv.model.mm2scene([x, 2, 3])
  const expectKept = () => {
    for (const [i, v] of [x, 2, 3].entries())
      expect(nv.getCrosshairPos()[i]).toBeCloseTo(v, 4)
  }
  await keepCrosshair(nv, 'volumeLoaded', () => nv.addVolume(overlay))
  expectKept()
  await keepCrosshair(nv, 'volumeRemoved', () => nv.removeVolume(1))
  expectKept()
  await nv.addVolume(overlay)
  nv.crosshairPos = nv.model.mm2scene([x, 2, 3])
  await keepCrosshair(nv, 'volumeLoaded', () => nv.loadVolumes([reloaded]))
  expectKept()
})
