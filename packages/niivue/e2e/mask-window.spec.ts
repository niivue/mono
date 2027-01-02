import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'

test.use(webgpuUse)

for (const backend of ['webgl2', 'webgpu'] as const) {
  test(`a negative mask with equal limits shows (${backend})`, async ({
    page,
  }) => {
    const result = await page.evaluate(async (backend) => {
      const { default: NiiVue } = await import('/src/index.ts')
      const { createNiftiArray } = await import('/src/volume/utils.ts')
      const canvas = document.createElement('canvas')
      canvas.style.cssText = 'width:128px;height:128px'
      document.body.appendChild(canvas)
      const nv = new NiiVue({
        backend,
        sliceType: 0,
        crosshairWidth: 0,
        isOrientationTextVisible: false,
        isColorbarVisible: false,
      })
      await nv.attachToCanvas(canvas)
      const file = (img: Float32Array) =>
        new File(
          [
            createNiftiArray(
              [2, 2, 2],
              [1, 1, 1],
              [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
              16,
              img,
            ),
          ],
          'mask.nii',
        )
      const pixel = (x: number) => {
        const { data, width, height } = nv.getCanvasImage()
        const i = 4 * (Math.floor(height / 2) * width + Math.floor(x * width))
        return Array.from(data.slice(i, i + 3))
      }
      await nv.loadVolumes([
        {
          url: file(new Float32Array([-1, 0, -1, 0, -1, 0, -1, 0])),
          calMin: 0,
          calMax: 1,
          colormapNegative: 'gray',
          calMinNeg: -1,
          calMaxNeg: -1,
        },
      ])
      const negative = [pixel(0.25), pixel(0.75)]
      return { backend: nv.backend, negative }
    }, backend)
    expect(result.backend).toBe(backend)
    expect(result.negative[1]).toEqual([0, 0, 0])
    expect(Math.min(...result.negative[0])).toBeGreaterThan(240)
  })
}
