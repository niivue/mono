import { expect, test } from 'bun:test'
import type { NVImage, NVMesh } from '@/NVTypes'
import { sampleMeshes, sampleVolumes } from './sampling'

/** A 2 x 1 x 1 volume whose first voxel is at world x = `x0`. */
const volume = (name: string, x0: number, extra: object = {}) =>
  ({
    id: name,
    name,
    hdr: { intent_code: 0, datatypeCode: 16, scl_slope: 1, scl_inter: 0 },
    img: new Float32Array([0, 5]),
    nVox3D: 2,
    dimsRAS: [3, 2, 1, 1],
    img2RASstep: [1, 2, 2],
    img2RASstart: [0, 0, 0],
    matRAS: new Float32Array([1, 0, 0, x0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    ...extra,
  }) as unknown as NVImage

test('a stored zero is told from a miss, a frame not loaded and a coarse read', () => {
  const colormapLabel = {
    lut: new Uint8ClampedArray(8),
    min: 0,
    labels: ['background', 'cortex'],
  }
  const samples = sampleVolumes(
    [
      volume('base', 0, { colormapLabel }),
      volume('offset', 10),
      volume('partial 4D', 0, { frame4D: 1 }),
      volume('streamed', 0, {
        img: null,
        voxelValue: () => ({ value: 3, exact: false }),
      }),
    ],
    [0.2, 0, 0],
  )
  expect(samples).toMatchObject([
    { index: 0, vox: [0, 0, 0], value: 0, label: 'background' },
    { index: 1, vox: [-10, 0, 0], value: null, outside: true },
    { index: 2, frame: 1, value: null },
    { index: 3, value: 3, approximate: true },
  ])
  expect(samples[2]).not.toHaveProperty('outside')
})

test('the nearest vertex reads the shown frame of a label layer', () => {
  const mesh = {
    kind: 'mesh',
    name: 'lh.pial',
    positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]),
    layers: [
      {
        name: 'atlas',
        frame4D: 1,
        values: new Float32Array([1, 1, 1, 1, 2, 1]),
        colormapLabel: {
          lut: new Uint8ClampedArray(8),
          min: 1,
          labels: ['insula', 'precuneus'],
        },
      },
      { frame4D: 0, values: new Float32Array([0, Number.NaN, 0]) },
    ],
  }
  const tract = { ...mesh, kind: 'tract' }
  expect(
    sampleMeshes([tract, mesh] as unknown as NVMesh[], [10, 0, 2]),
  ).toEqual([
    {
      index: 1,
      name: 'lh.pial',
      vertex: 1,
      position: [10, 0, 0],
      distanceMM: 2,
      layers: [
        { index: 0, name: 'atlas', frame: 1, value: 2, label: 'precuneus' },
        { index: 1, frame: 0, value: null },
      ],
    },
  ])
})
