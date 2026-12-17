import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'
import { syntheticVolume } from './syntheticVolume'

// A mosaic tile past the volume edge must draw nothing, not the clamped edge
// slice: the pick on it returns null (snapToShownSlice), so a visible slice
// there would show voxels the pointer cannot reach.

test.use(webgpuUse)

type Result = { skip?: string; below?: number; inside?: number }

for (const backend of ['webgl2', 'webgpu'] as const) {
  test(`mosaic tile below the volume draws nothing (${backend})`, async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const result: Result = await page.evaluate(`(async () => {
      const h = window.__e2eHelpers
      if ('${backend}' === 'webgpu') {
        const skip = await h.requireWebGPU()
        if (skip) return { skip }
      }
      const { default: NiiVue, SLICE_TYPE } = await import('/src/index.ts')
      const synth = ${syntheticVolume}
      const W = 256
      const H = 128
      const canvas = h.makeCanvas(W, H)
      const nv = new NiiVue({
        backend: '${backend}',
        sliceType: SLICE_TYPE.AXIAL,
        crosshairWidth: 0,
        backgroundColor: [0, 0, 0, 1],
        isOrientCubeVisible: false,
        isOrientationTextVisible: false,
        isColorbarVisible: false,
      })
      await nv.attachToCanvas(canvas)
      if ('${backend}' === 'webgpu' && nv.backend !== 'webgpu') {
        return { skip: 'WebGPU init fell back to ' + nv.backend }
      }
      await nv.loadVolumes([{ url: synth() }])
      // Uniform gray, so the edge slice a clamped sample would show is not black.
      await nv.updateVolumeData(0, new Uint8Array(nv.volumes[0].nVox3D).fill(128))
      const zMin = nv.model.extentsMin[2]
      const zMid = (zMin + nv.model.extentsMax[2]) / 2
      nv.mosaicString = 'A ' + (zMin - 50) + ' ' + zMid
      const img = nv.getCanvasImage()
      // Fraction of non-black pixels in the left (below) and right (inside) halves.
      const lit = (x0) => {
        let n = 0
        for (let y = 0; y < H; y++)
          for (let x = x0; x < x0 + W / 2; x++) {
            const i = (y * W + x) * 4
            if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 24) n++
          }
        return n / ((W / 2) * H)
      }
      return { below: lit(0), inside: lit(W / 2) }
    })()`)
    test.skip(!!result.skip, result.skip)
    expect(result.inside).toBeGreaterThan(0.05)
    expect(result.below).toBe(0)
  })
}
