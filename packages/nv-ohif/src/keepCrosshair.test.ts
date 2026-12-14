import { expect, test } from 'bun:test'
import NiiVue from '@niivue/niivue'
import { keepCrosshair } from './keepCrosshair'
import { DEFAULT_OPTIONS } from './NiivueViewport'
import { nifti1 } from './testNifti'

// An n-voxel uint8 cube of 1 mm voxels, the first centred on the origin.
function cube(nv: NiiVue, n: number) {
  const nii = nifti1([n, n, n], new Uint8Array(n ** 3), {
    pixdim: [1, 1, 1, 1],
    srow: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  })
  return nv.prepareVolume({ url: new File([nii], `cube${n}.nii`) })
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
