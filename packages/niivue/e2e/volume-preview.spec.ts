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
      // Clip-plane and crosshair keys are off until the host opts in (#992).
      const at = () => [...nv.crosshairPos].join()
      const before = at()
      key('H')
      key('C')
      const shortcutsOff = at() === before && nv.currentClipPlaneIndex === 0
      nv.isKeyboardShortcutEnabled = true
      key('H')
      const shortcutsOn = at() !== before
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
      // nFrame4D is set before the view rebuild finishes; a busy view keeps its old tiles.
      await nv.whenUpdatesSettle()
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
        backend: nv.backend, disabled, shortcutsOff, shortcutsOn, keys, tileCount, clicked, frames: vol.nFrame4D,
        sameRect, side, single: nv.view.screenSlices.length === 4 && !nv.view.graphLayout,
        singleKey: key('ArrowRight')[1]
      }
    })()`)
    expect(result).toEqual({
      backend,
      disabled: [0, false],
      shortcutsOff: true,
      shortcutsOn: true,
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

for (const backend of ['webgl2', 'webgpu']) {
  test(`a signal graph scrubs on a lazy volume and fits the render tile (${backend})`, async ({
    page,
  }) => {
    const result = await page.evaluate(`(async () => {
      const { default: NiiVue, MULTIPLANAR_TYPE, SHOW_RENDER, SLICE_TYPE } = await import('/src/index.ts')
      const { pointerRig, nextFrame, waitUntil } = window.__e2eHelpers
      const { c } = pointerRig(850, 650)
      const nv = new NiiVue({ backend: '${backend}', isGraphVisible: true, devicePixelRatio: 1 })
      await nv.attachToCanvas(c)
      await nv.loadVolumes([{ url: '/volumes/mni152_mask.nii.gz' }])
      await nv.loadSignals([{ url: '/signals/svs_se_30.nii.gz' }])
      await waitUntil(() => nv.view.graphLayout)
      const vol = nv.volumes[0]
      vol.frameSource = { count: 5, frame: 0, group: {}, load: async () => vol.img }
      const r = c.getBoundingClientRect()
      const wheel = () => {
        const [x, y, w, h] = nv.view.graphLayout.plotLTWH
        c.dispatchEvent(new WheelEvent('wheel', {
          deltaY: 100, clientX: r.left + x + w / 2, clientY: r.top + y + h / 2,
          bubbles: true, cancelable: true
        }))
        return nv.model.signalCursorX
      }
      const cursor = wheel()
      // #992: graphPosition applies to signal graphs too.
      nv.layoutInset = [30, 20, 15, 10]
      nv.showRender = SHOW_RENDER.ALWAYS
      nv.multiplanarType = MULTIPLANAR_TYPE.GRID
      nv.graphPosition = 'multiplanar'
      await nextFrame()
      await nextFrame()
      const g = nv.view.graphLayout
      const rect = [g.x, g.y, g.width, g.height]
      const tiles = nv.view.screenSlices.length
      nv.model.signalCursorX = null
      const scrubbed = wheel()
      nv.isGraphVisible = false
      await nextFrame()
      await nextFrame()
      const render = nv.view.screenSlices.find(s => s.axCorSag === SLICE_TYPE.RENDER)
      const sameRect = render?.leftTopWidthHeight.every((v, i) => Math.abs(v - rect[i]) < 0.01)
      return { cursor: typeof cursor, tiles, sameRect, scrubbed: typeof scrubbed }
    })()`)
    expect(result).toEqual({
      cursor: 'number',
      tiles: 3,
      sameRect: true,
      scrubbed: 'number',
    })
  })
}
