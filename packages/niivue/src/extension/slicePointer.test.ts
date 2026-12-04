import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { initInteraction } from '@/control/interactions'
import * as NVTransforms from '@/math/NVTransforms'
import NiiVue from '@/NVControl'
import type { NiiVueOptions } from '@/NVTypes'
import * as Layout from '@/view/NVSliceLayout'
import { computeSlicePointerEvent } from './context'

const right: NiiVueOptions['bounds'] = [
  [0.5, 0],
  [1, 1],
]
let restores: (() => void)[] = []
beforeEach(() => {
  const pick = spyOn(Layout, 'screenSlicePick').mockImplementation(
    () => [0, 0, 0] as never,
  )
  const toVox = spyOn(NVTransforms, 'mm2vox').mockImplementation(
    () => [1, 2, 3] as never,
  )
  // initInteraction binds window keys; the stub is process-wide under bun.
  const savedWindow = globalThis.window
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
  } as never
  restores = [
    () => pick.mockRestore(),
    () => toVox.mockRestore(),
    () => {
      globalThis.window = savedWindow
    },
  ]
})
afterEach(() => {
  for (const r of restores) r()
})

// A 400x200 CSS-pixel canvas; hitTest records the pixels it is asked about.
function setup(opts: Partial<NiiVueOptions>) {
  const nv = new NiiVue({ backend: 'webgl2', devicePixelRatio: 1, ...opts })
  const dpr = nv.effectiveDevicePixelRatio
  nv.drawScene = () => {}
  nv.canvas = {
    width: 400 * dpr,
    height: 200 * dpr,
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
    addEventListener() {},
    removeEventListener() {},
  } as never
  const hits: number[][] = []
  nv.view = {
    hitTest: (x: number, y: number) => {
      hits.push([x, y])
      return { isRender: false, sliceType: 0, tileIndex: 0 }
    },
    screenSlices: [],
    legendLayout: null,
    graphLayout: null,
  } as never
  nv.model.volumes = [
    { matRAS: new Float32Array(16), dimsRAS: [3, 10, 10, 10] },
  ] as never
  const at = (clientX: number) =>
    computeSlicePointerEvent(nv, { clientX, clientY: 50 } as PointerEvent)
  return { nv, hits, at }
}

// A bounded instance on a shared canvas: events are bounds-local, and a press
// over the sibling's half is not ours.
test('computeSlicePointerEvent uses bounds-local pixels for a bounded instance', () => {
  const { hits, at } = setup({ bounds: right })
  const inside = at(300)
  expect(hits).toEqual([[100, 50]])
  expect(inside?.canvasX).toBe(100)
  expect(inside?.voxel).toEqual([1, 2, 3])
  expect(at(100)).toBeNull()
  expect(hits).toHaveLength(1)
})

test('computeSlicePointerEvent uses whole-canvas pixels for an unbounded instance', () => {
  const { hits, at } = setup({})
  expect(at(100)?.canvasX).toBe(100)
  expect(at(300)?.canvasX).toBe(300)
  expect(hits).toEqual([
    [100, 50],
    [300, 50],
  ])
})

test('computeSlicePointerEvent reports device pixels at DPR 2', () => {
  const { hits, at } = setup({ bounds: right, devicePixelRatio: 2 })
  expect(at(300)?.canvasX).toBe(200)
  expect(hits).toEqual([[200, 100]])
  expect(at(100)).toBeNull()
})

// Leaving the instance's tile for a sibling's area on the shared canvas is not
// a canvas pointerleave, so the hover preview would stick without this.
test('moving into a sibling area emits slicePointerLeave once', () => {
  const { nv } = setup({ bounds: right })
  initInteraction(nv)
  const log: string[] = []
  nv.addEventListener('slicePointerMove', () => log.push('move'))
  nv.addEventListener('slicePointerLeave', () => log.push('leave'))
  const move = (clientX: number) =>
    nv._eventListeners.pointermove?.({
      clientX,
      clientY: 50,
      buttons: 0,
      pointerType: 'mouse',
    } as never)
  move(300)
  move(100)
  move(90)
  expect(log).toEqual(['move', 'leave'])
  nv._eventListeners.pointerleave?.({} as never)
  expect(log).toEqual(['move', 'leave'])
  move(300)
  nv._eventListeners.pointerleave?.({} as never)
  expect(log).toEqual(['move', 'leave', 'move', 'leave'])
})

// Annotation hover emits no slicePointerMove, so an earlier hover must end.
test('turning on annotation ends a slice pointer hover', () => {
  const { nv } = setup({ bounds: right })
  initInteraction(nv)
  const log: string[] = []
  nv.addEventListener('slicePointerMove', () => log.push('move'))
  nv.addEventListener('slicePointerLeave', () => log.push('leave'))
  const move = (clientX: number) =>
    nv._eventListeners.pointermove?.({
      clientX,
      clientY: 50,
      buttons: 0,
      pointerType: 'mouse',
    } as never)
  move(300)
  nv.model.annotation.isEnabled = true
  move(100)
  move(90)
  expect(log).toEqual(['move', 'leave'])
})
