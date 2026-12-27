import { expect, mock, test } from 'bun:test'
import type { NIFTI1 } from '@niivue/niivue'

// Vite's inline worker import, as a Bun worker on the same source.
mock.module('./worker?worker&inline', () => ({
  default: class extends Worker {
    constructor() {
      super(new URL('./worker.ts', import.meta.url).href)
    }
  },
}))
const { conform } = await import('./transforms')

/** 16^3 voxels of 2 mm from [16.2, -16, -16] mm, stated in mm (2) or um (3),
 * bright in the first x plane, which lands on the edge of the sampled box. */
async function conformed(code: number) {
  const u = code === 3 ? 1000 : 1
  const hdr = {
    dims: [3, 16, 16, 16, 1, 1, 1, 1],
    pixDims: [1, 2 * u, 2 * u, 2 * u, 1, 0, 0, 0],
    affine: [
      [2 * u, 0, 0, 16.2 * u],
      [0, 2 * u, 0, -16 * u],
      [0, 0, 2 * u, -16 * u],
      [0, 0, 0, 1],
    ],
    xyzt_units: code,
    datatypeCode: 2,
    scl_slope: 1,
    scl_inter: 0,
  } as NIFTI1
  const img = new Uint8Array(16 ** 3).map((_, i) => (i % 16 === 0 ? 255 : 0))
  return conform.apply(hdr, img, { toRAS: true })
}

test('conform makes 1 mm voxels of a volume in um, and keeps its unit', async () => {
  const mm = await conformed(2)
  const um = await conformed(3)
  expect((mm.img as Uint8Array)[112 + 256 * (128 + 256 * 128)]).toBe(255)
  expect(Buffer.compare(um.img as Uint8Array, mm.img as Uint8Array)).toBe(0)
  expect(um.hdr.xyzt_units).toBe(3)
  expect(um.hdr.pixDims.slice(1, 4)).toEqual([1000, 1000, 1000])
  expect(um.hdr.affine.slice(0, 3).flat()).toEqual(
    mm.hdr.affine
      .slice(0, 3)
      .flat()
      .map((v) => v * 1000),
  )
})
