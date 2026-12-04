import { describe, expect, test } from 'bun:test'
import { loadLayersFromOptions } from '@/mesh/layers'
import { NiiDataType } from '@/NVConstants'
import { niftiBytes } from '@/testing/headless'
import { loadVolume, nii2volume } from './NVVolume'

async function load(
  dims: number[],
  datatype: 'complex64' | 'complex128',
  parts: number[],
) {
  const nii = niftiBytes({ dims, datatype, voxel: (i) => parts[i] })
  const { hdr, img } = await loadVolume(new File([nii], 'c.nii'))
  return nii2volume(hdr, img, 'c.nii')
}

// 0.6 demo "complex": a complex NIfTI shows its real part.
describe('complex volumes', () => {
  test('complex64ShowsTheRealPartOfEveryFrame', async () => {
    // Two voxels, two frames, (real, imaginary) pairs.
    const vol = await load([2, 1, 1, 2], 'complex64', [1, 9, -2, 9, 3, 9, 4, 9])
    expect(vol.hdr.datatypeCode).toBe(NiiDataType.DT_FLOAT32)
    expect(vol.hdr.numBitsPerVoxel).toBe(32)
    expect(Array.from(vol.img as Float32Array)).toEqual([1, -2, 3, 4])
  })

  test('complex128ShowsTheRealPartAsFloat32', async () => {
    const vol = await load([2, 1, 1], 'complex128', [0.5, 7, 1.5, 7])
    expect(vol.hdr.datatypeCode).toBe(NiiDataType.DT_FLOAT32)
    expect(Array.from(vol.img as Float32Array)).toEqual([0.5, 1.5])
  })

  test('aComplexMeshLayerUsesTheRealPart', async () => {
    const nii = niftiBytes({
      dims: [2, 1, 1],
      datatype: 'complex64',
      voxel: (i) => [7, 9, -3, 9][i],
    })
    const [layer] = await loadLayersFromOptions(
      [{ url: new File([nii], 'c.nii') }],
      new Float32Array(2 * 3),
    )
    expect(Array.from(layer.values)).toEqual([7, -3])
  })
})
