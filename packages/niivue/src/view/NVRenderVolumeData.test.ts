import { expect, test } from 'bun:test'
import NiiVue from '@/index'
import { createNiftiArray } from '@/volume/utils'
import { preparePaqdOverlayData } from './NVRenderVolumeData'

const nii = (datatype: number, img: Uint8Array, isFlipped = false) => {
  const affine = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  if (isFlipped) affine.splice(0, 4, -1, 0, 0, 3)
  const bytes = createNiftiArray([4, 1, 1], [1, 1, 1], affine, datatype, img)
  if (datatype === 2304) new DataView(bytes.buffer).setInt16(68, 1002, true)
  return new File([bytes], 'a.nii')
}

test('paqdAtlasesMergeOnTheBaseGrid', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const table = (I: number[], R: number[]) => {
    const zeros = R.map(() => 0)
    return { I, R, G: zeros, B: zeros, labels: R.map(String) }
  }
  // High ids: reserving every id up to the highest would not fit both.
  nv.addColormap('paqdTestA', table([200, 201], [10, 20]))
  nv.addColormap('paqdTestB', table([210, 211], [30, 40]))
  // Voxels [label1, label2, prob1, prob2].
  const a = [200, 201, 200, 9, 0, 0, 0, 0, 200, 201, 90, 50, 200, 201, 90, 50]
  // Stored right to left: its last voxel lies over A's first.
  const b = [210, 211, 70, 60, 210, 211, 120, 99, 211, 0, 80, 0, 0, 0, 0, 0]
  await nv.loadVolumes([
    { url: nii(2, new Uint8Array(4)) },
    { url: nii(2304, Uint8Array.from(a)), colormap: 'paqdTestA' },
    { url: nii(2304, Uint8Array.from(b), true), colormap: 'paqdTestB' },
  ])
  const [base, atlasA, atlasB] = nv.volumes
  const dims = [4, 1, 1]
  const single = preparePaqdOverlayData(base, [atlasB], dims)
  expect(Array.from(single?.paqdData ?? [])).toEqual([
    0, 0, 0, 0, 211, 0, 80, 0, 210, 211, 120, 99, 210, 211, 70, 60,
  ])
  const frame1 = { ...atlasB, img: Uint8Array.from([...a, ...b]), frame4D: 1 }
  expect(preparePaqdOverlayData(base, [frame1], dims)).toEqual(single)
  const merged = preparePaqdOverlayData(base, [atlasA, atlasB], dims)
  expect(Array.from(merged?.paqdData ?? [])).toEqual([
    1, 2, 200, 9, 4, 0, 80, 0, 3, 4, 120, 99, 1, 3, 90, 70,
  ])
  expect([1, 2, 3, 4].map((k) => merged?.lut256[4 * k])).toEqual([
    10, 20, 30, 40,
  ])
})
