import { expect, it } from 'bun:test'
import NiiVue, { SLICE_TYPE } from '@niivue/niivue'
import {
  getNiivueEntry,
  registerNiivue,
  unregisterNiivue,
} from './niivueRegistry'
import { cineStep } from './sliceCine'
import { nifti1 } from './testNifti'

// 1x1x3 uint8 NIfTI-1: three axial slices.
const nifti = (): File =>
  new File([nifti1([1, 1, 3], new Uint8Array(3))], 'stack.nii')

it('slice cine loops back to the first slice after the last', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.drawScene = () => {}
  await nv.loadVolumes([{ url: nifti() }])
  nv.sliceType = SLICE_TYPE.AXIAL
  registerNiivue('cine', nv)
  const entry = getNiivueEntry('cine') as NonNullable<
    ReturnType<typeof getNiivueEntry>
  >
  nv.moveCrosshairInVox(0, 0, -10)
  const z = () => Math.floor((nv.crosshairPos[2] ?? 0) * 3)
  const seen = [z()]
  for (let i = 0; i < 3; i++) {
    cineStep(entry)
    seen.push(z())
  }
  expect(seen).toEqual([0, 1, 2, 0])
  unregisterNiivue('cine')
})
