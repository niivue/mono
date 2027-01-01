import { expect } from '@playwright/test'
import { test } from './sharedPage'

test('is3DCrosshairVisible leaves the crosshair on slices', async ({
  page,
}) => {
  const red = await page.evaluate(async () => {
    const { default: NiiVue } = await import('/src/index.ts')
    const { createNiftiArray } = await import('/src/volume/utils.ts')
    const h = window.__e2eHelpers
    const canvas = h.makeCanvas(200, 200)
    const nv = new NiiVue({
      backend: 'webgl2',
      devicePixelRatio: 1,
      is3DCrosshairVisible: false,
      isOrientCubeVisible: false,
      isOrientationTextVisible: false,
    })
    await nv.attachToCanvas(canvas)
    const img = new Uint8Array(8 ** 3).fill(1)
    const affine = [1, 0, 0, -4, 0, 1, 0, -4, 0, 0, 1, -4, 0, 0, 0, 1]
    const nii = createNiftiArray([8, 8, 8], [1, 1, 1], affine, 2, img)
    await nv.loadVolumes([{ url: new File([nii], 'v.nii') }])
    const count = async (sliceType: number, width = 2) => {
      nv.sliceType = sliceType
      nv.crosshairWidth = width
      nv.drawScene()
      await h.nextFrame()
      const px = h.readPixels(canvas, 200, 200)
      let n = 0
      for (let i = 0; i < px.length; i += 4)
        if (px[i] > 100 && px[i + 1] < 60) n++
      return n
    }
    const axial = await count(0)
    const hidden = await count(0, 0)
    const render = await count(4)
    nv.is3DCrosshairVisible = true
    return { axial, hidden, render, render3D: await count(4) }
  })
  expect(red.axial).toBeGreaterThan(50)
  expect(red.hidden).toBe(0)
  expect(red.render).toBe(0)
  expect(red.render3D).toBeGreaterThan(50)
})
