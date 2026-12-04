import { describe, expect, test } from 'bun:test'
import type { NVTractData } from '@/NVTypes'
import { niftiBytes } from '@/testing/headless'
import { loadTractScalars } from './scalars'

function makeTract(): NVTractData {
  return {
    // One streamline along x, last vertex outside the 2x2x2 grid.
    vertices: new Float32Array([0, 0, 0, 0.5, 0, 0, 1, 1, 1, 3, 0, 0]),
    offsets: new Uint32Array([0, 4]),
    dpv: {},
    dps: {},
    groups: {},
    dpvMeta: {},
    dpsMeta: {},
  }
}

describe('loadTractScalars', () => {
  // 0.6 demo tracts.layer.voxel: color streamlines by a co-registered volume.
  test('samplesAVolumeAtEveryVertex', async () => {
    // value = 2 * x, identity affine
    const nii = niftiBytes({
      dims: [2, 2, 2],
      datatype: 'float32',
      voxel: (i) => 2 * (i % 2),
    })
    const tract = makeTract()
    await loadTractScalars(tract, [{ url: new File([nii], 'lesion.nii.gz') }])
    expect(Array.from(tract.dpv.lesion)).toEqual([0, 2, 2, 0])
  })

  test('skipsAFileThatIsNeitherScalarsNorAVolume', async () => {
    const tract = makeTract()
    await loadTractScalars(tract, [{ url: new File(['x'], 'notes.md') }])
    expect(Object.keys(tract.dpv)).toEqual([])
  })
})
