import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'

test.use(webgpuUse)

for (const backend of ['webgl2', 'webgpu']) {
  test(`4D graph replaces the render tile and accepts input (${backend})`, async ({
    page,
  }) => {
    const result = await page.evaluate(`(async () => {
      const { default: NiiVue, MULTIPLANAR_TYPE, SHOW_RENDER, SLICE_TYPE } = await import('/src/index.ts')
      const { pointerRig, nextFrame, waitUntil } = window.__e2eHelpers
      const { c, ev } = pointerRig(850, 650)
      const nv = new NiiVue({
        backend: '${backend}', devicePixelRatio: 1,
        isGraphVisible: true, graphPosition: 'multiplanar',
        layoutInset: [30, 20, 15, 10], showRender: SHOW_RENDER.ALWAYS,
        multiplanarType: MULTIPLANAR_TYPE.GRID,
      })
      await nv.attachToCanvas(c)
      await nv.loadVolumes([{ url: '/volumes/mpld_asl.nii.gz', limitFrames4D: 5 }])
      await waitUntil(() => nv.view.graphLayout)
      const vol = nv.volumes[0]
      const key = (key, options = {}) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
        c.dispatchEvent(event)
        return [nv.volumes[0].frame4D, event.defaultPrevented]
      }
      ev('pointermove', 100, 100, { buttons: 0 })
      const disabled = key('ArrowRight')
      nv.isFrameHotKeyEnabled = true
      const keys = [key('ArrowRight'), key('ArrowRight', { altKey: true }), key('ArrowLeft')]
      await nv.whenUpdatesSettle()
      const g = nv.view.graphLayout
      const [x, y, w, h] = g.plotLTWH
      const tileCount = nv.view.screenSlices.length
      ev('pointerdown', x + w * 0.75, y + h / 2)
      ev('pointerup', x + w * 0.75, y + h / 2)
      const clicked = vol.frame4D
      const mx = g.x + g.width - g.fontSize * 1.7
      const my = y + h + g.fontSize * 1.7
      ev('pointerdown', mx, my)
      ev('pointerup', mx, my)
      await waitUntil(() => vol.nFrame4D === vol.nTotalFrame4D)
      nv.isGraphVisible = false
      await nextFrame()
      await nextFrame()
      const render = nv.view.screenSlices.find(s => s.axCorSag === SLICE_TYPE.RENDER)
      const rect = [g.x, g.y, g.width, g.height]
      const sameRect = render?.leftTopWidthHeight.every((v, i) => Math.abs(v - rect[i]) < 0.01)
      nv.isGraphVisible = true
      nv.graphPosition = 'right'
      await nextFrame()
      await nextFrame()
      const side = nv.view.screenSlices.length === 4 && nv.view.graphLayout.x > g.x
      nv.graphPosition = 'multiplanar'
      await nv.loadVolumes([{ url: '/volumes/mni152_mask.nii.gz' }])
      await nextFrame()
      await nextFrame()
      return {
        backend: nv.backend, disabled, keys, tileCount, clicked, frames: vol.nFrame4D,
        sameRect, side, single: nv.view.screenSlices.length === 4 && !nv.view.graphLayout,
        singleKey: key('ArrowRight')[1]
      }
    })()`)
    expect(result).toEqual({
      backend,
      disabled: [0, false],
      keys: [
        [1, true],
        [1, false],
        [0, true],
      ],
      tileCount: 3,
      clicked: 3,
      frames: 25,
      sameRect: true,
      side: true,
      single: true,
      singleKey: false,
    })
  })
}

test('wheel over an independent signal scrubs the signal on a lazy volume', async ({
  page,
}) => {
  const cursor = await page.evaluate(`(async () => {
    const { default: NiiVue } = await import('/src/index.ts')
    const { pointerRig, waitUntil } = window.__e2eHelpers
    const { c } = pointerRig(850, 650)
    const nv = new NiiVue({ backend: 'webgl2', isGraphVisible: true, devicePixelRatio: 1 })
    await nv.attachToCanvas(c)
    await nv.loadVolumes([{ url: '/volumes/mni152_mask.nii.gz' }])
    await nv.loadSignals([{ url: '/signals/svs_se_30.nii.gz' }])
    await waitUntil(() => nv.view.graphLayout)
    const vol = nv.volumes[0]
    vol.frameSource = { count: 5, frame: 0, group: {}, load: async () => vol.img }
    const [x, y, w, h] = nv.view.graphLayout.plotLTWH
    const r = c.getBoundingClientRect()
    c.dispatchEvent(new WheelEvent('wheel', {
      deltaY: 100, clientX: r.left + x + w / 2, clientY: r.top + y + h / 2,
      bubbles: true, cancelable: true
    }))
    return nv.model.signalCursorX
  })()`)
  expect(cursor).toEqual(expect.any(Number))
})

test('the worker reads an extensionless MGZ object by filename', async ({
  page,
}) => {
  await page.route('**/objects/abc?*', (r) =>
    r.fulfill({ path: '../dev-images/images/volumes/wm.mgz' }),
  )
  const voxels = await page.evaluate(`(async () => {
    const { default: NiiVue } = await import('/src/index.ts')
    const nv = new NiiVue()
    await nv.loadVolumes([{ url: '/objects/abc?filename=wm.mgz' }])
    return nv.volumes[0].nVox3D
  })()`)
  expect(voxels).toBe(256 ** 3)
})
