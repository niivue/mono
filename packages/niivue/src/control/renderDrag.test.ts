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

type Gesture = 'left' | 'right' | 'wheel' | 'trackpad' | 'touch'

// A gesture on the render tile through the real handlers: a drag 10 px up, a
// wheel notch up, or a pinch that spreads.
function renderGesture(
  mode: RenderDragMode,
  setup: (nv: NiiVue) => void,
  gesture: Gesture = 'left',
) {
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
    const on = nv._eventListeners
    if (gesture === 'wheel' || gesture === 'trackpad') {
      const ctrlKey = gesture === 'trackpad'
      on.wheel?.({ ...makePointerEvent(), deltaY: -10, ctrlKey } as never)
    } else if (gesture === 'touch') {
      const at = (pointerId: number, clientX: number) =>
        makePointerEvent({ pointerType: 'touch', pointerId, clientX })
      on.pointerdown?.(at(1, 40))
      on.pointerdown?.(at(2, 60))
      on.pointermove?.(at(2, 70))
      on.pointerup?.(at(2, 70))
      on.pointerup?.(at(1, 40))
    } else {
      const button = gesture === 'left' ? 0 : 2
      const at = (clientY: number) => makePointerEvent({ clientY, button })
      on.pointerdown?.(at(50))
      on.pointermove?.(at(40))
      on.pointerup?.(at(40))
    }
    return nv
  })
}

test('renderDragMode rotate keeps the render rotating under a 2D pan drag', () => {
  let start = 0
  const nv = renderGesture('rotate', (v) => {
    v.primaryDragMode = DRAG_MODE.pan
    start = v.model.scene.elevation
  })
  expect(nv.model.scene.elevation).not.toBe(start)
  expect(Array.from(nv.model.scene.renderPan)).toEqual([0, 0])
})

test('renderDragMode zoom zooms the render, and yoked, the slices by the same ratio', () => {
  const nv = renderGesture('zoom', (v) => {
    v.isYoked3DTo2DZoom = true
  })
  const ratio = Math.exp(0.1)
  expect(nv.model.scene.scaleMultiplier).toBeCloseTo(ratio)
  expect(nv.model.scene.pan2Dxyzmm[3]).toBeCloseTo(ratio)
})

test('the mode, not a visible clip plane, decides what render gestures move', () => {
  const plane = [0.1, 180, 20]
  const run = (mode: RenderDragMode, gesture: Gesture, clip = plane) => {
    const nv = renderGesture(mode, (v) => v.setClipPlane(clip), gesture)
    const { elevation, scaleMultiplier } = nv.model.scene
    const [depth, , tilt] = nv.getClipPlaneDepthAziElev(0)
    return { elevation, scaleMultiplier, depth, tilt }
  }
  const { elevation } = new NiiVue().model.scene

  for (const gesture of ['wheel', 'trackpad', 'touch'] as const) {
    const camera = run('match', gesture)
    expect(camera.scaleMultiplier).toBeGreaterThan(1)
    expect(camera.depth).toBeCloseTo(0.1)
    const clip = run('clipPlane', gesture)
    expect(clip.scaleMultiplier).toBe(1)
    expect(clip.depth).toBeLessThan(0.09)
    // With the plane off there is nothing to move, and the camera stays.
    const off = run('clipPlane', gesture, [2, 180, 20])
    expect([off.scaleMultiplier, off.depth]).toEqual([1, 2])
  }

  expect(run('match', 'left').tilt).toBeCloseTo(20)
  const turned = run('clipPlane', 'left')
  expect(turned.elevation).toBe(elevation)
  expect(turned.tilt).toBeCloseTo(30)
  // Past the pole the azimuth would flip half a turn.
  expect(run('clipPlane', 'left', [0.1, 180, 85]).tilt).toBeCloseTo(89)
  for (const mode of ['match', 'clipPlane'] as const) {
    const right = run(mode, 'right')
    expect(right.elevation).not.toBe(elevation)
    expect(right.tilt).toBeCloseTo(20)
  }
})
