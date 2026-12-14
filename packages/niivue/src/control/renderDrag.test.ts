import { expect, test } from 'bun:test'
import { DRAG_MODE } from '@/NVConstants'
import NiiVue from '@/NVControl'
import type { RenderDragMode } from '@/NVTypes'
import {
  makePointerCanvas,
  makePointerEvent,
  withMockWindow,
} from '@/testing/pointerRig'
import { initInteraction } from './interactions'

// A left drag on the render tile, 10 px up, through the real pointer handlers.
function renderDrag(mode: RenderDragMode, setup: (nv: NiiVue) => void) {
  return withMockWindow(() => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    nv.canvas = makePointerCanvas(100, 100)
    nv.view = {
      screenSlices: [{ leftTopWidthHeight: [0, 0, 100, 100], axCorSag: 4 }],
      hitTest: () => ({ tileIndex: 0, isRender: true, sliceType: 4 }),
    } as never
    nv.renderDragMode = mode
    setup(nv)
    initInteraction(nv)
    const at = (clientY: number) => makePointerEvent({ clientY })
    nv._eventListeners.pointerdown?.(at(50))
    nv._eventListeners.pointermove?.(at(40))
    nv._eventListeners.pointerup?.(at(40))
    return nv
  })
}

test('renderDragMode rotate keeps the render rotating under a 2D pan drag', () => {
  let start = 0
  const nv = renderDrag('rotate', (v) => {
    v.primaryDragMode = DRAG_MODE.pan
    start = v.model.scene.elevation
  })
  expect(nv.model.scene.elevation).not.toBe(start)
  expect(Array.from(nv.model.scene.renderPan)).toEqual([0, 0])
})

test('renderDragMode zoom zooms the render, and yoked, the slices by the same ratio', () => {
  const nv = renderDrag('zoom', (v) => {
    v.isYoked3DTo2DZoom = true
  })
  const ratio = Math.exp(0.1)
  expect(nv.model.scene.scaleMultiplier).toBeCloseTo(ratio)
  expect(nv.model.scene.pan2Dxyzmm[3]).toBeCloseTo(ratio)
})
