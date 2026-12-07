import { expect, spyOn, test } from 'bun:test'
import NiiVue from '@/NVControl'
import type { AnnotationPressMode } from '@/NVTypes'
import * as Layout from '@/view/NVSliceLayout'
import { initInteraction } from './interactions'

let point = [0, 0, 0]

// A rectangle tool (click-to-place) over one rectangle from (5, 5) to (9, 9).
function withViewer(mode: AnnotationPressMode, run: (nv: NiiVue) => void) {
  const savedWindow = globalThis.window
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
  } as never
  const pick = spyOn(Layout, 'screenSlicePick').mockImplementation(
    () => point as never,
  )
  try {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    nv.canvas = {
      width: 200,
      height: 200,
      style: {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 200,
        height: 200,
      }),
      addEventListener() {},
      removeEventListener() {},
      setPointerCapture() {},
      releasePointerCapture() {},
    } as never
    nv.view = {
      hitTest: () => ({ isRender: false, sliceType: 0, tileIndex: 0 }),
      screenSlices: [],
      legendLayout: null,
      graphLayout: null,
    } as never
    nv.model.volumes = [
      { dimsRAS: [3, 100, 100, 100], pixDimsRAS: [1, 1, 1, 1] },
    ] as never
    const cfg = nv.model.annotation
    cfg.isEnabled = true
    cfg.tool = 'rectangle'
    cfg.mergedGroups = []
    cfg.isClickToPlace = true
    cfg.pressMode = mode
    const corner = { x: 5, y: 5 }
    nv.model.annotations.push({
      id: 'old',
      label: 1,
      group: '',
      sliceType: 0,
      slicePosition: 0,
      polygons: [
        {
          outer: [corner, { x: 9, y: 5 }, { x: 9, y: 9 }, { x: 5, y: 9 }],
          holes: [],
        },
      ],
      style: structuredClone(cfg.style),
      shape: { type: 'rectangle', start: corner, end: { x: 9, y: 9 } },
    } as never)
    initInteraction(nv)
    run(nv)
  } finally {
    pick.mockRestore()
    globalThis.window = savedWindow
  }
}

function click(nv: NiiVue, p: number[]) {
  point = p
  const e = {
    button: 0,
    pointerType: 'mouse',
    pointerId: 1,
    detail: 1,
    clientX: 50,
    clientY: 50,
    shiftKey: false,
    preventDefault() {},
  }
  nv._eventListeners.pointerdown?.(e as never)
  nv._eventListeners.pointerup?.(e as never)
}

test("pressMode 'auto': a press inside a shape selects it", () =>
  withViewer('auto', (nv) => {
    click(nv, [7, 7, 0])
    expect(nv.selectedAnnotation).toBe('old')
    expect(nv.annotations).toHaveLength(1)
  }))

test("pressMode 'add': a new shape starts and ends inside another", () =>
  withViewer('add', (nv) => {
    click(nv, [6, 6, 0])
    click(nv, [8, 8, 0])
    expect(nv.annotations).toHaveLength(2)
  }))

test("pressMode 'edit': a press selects any shape and never draws", () =>
  withViewer('edit', (nv) => {
    nv.model.annotation.tool = 'measurePoint'
    click(nv, [20, 20, 0])
    expect(nv.annotations).toHaveLength(1)
    click(nv, [7, 7, 0])
    expect(nv.selectedAnnotation).toBe('old')
    click(nv, [20, 20, 0])
    expect(nv.selectedAnnotation).toBeNull()
    expect(nv.annotations).toHaveLength(1)
  }))

test("pressMode 'edit': a press selects a freehand stroke (no shape)", () =>
  withViewer('edit', (nv) => {
    const old = nv.model.annotations[0] as { shape?: unknown }
    delete old.shape
    click(nv, [7, 7, 0])
    expect(nv.selectedAnnotation).toBe('old')
  }))

test("pressMode 'auto': a tool's press does not select a freehand stroke", () =>
  withViewer('auto', (nv) => {
    const old = nv.model.annotations[0] as { shape?: unknown }
    delete old.shape
    click(nv, [7, 7, 0])
    expect(nv.selectedAnnotation).toBeNull()
  }))

test("pressMode 'edit': dragging a shape's body moves it, one undo step", () =>
  withViewer('edit', (nv) => {
    const e = {
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      detail: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: false,
      buttons: 1,
      preventDefault() {},
    }
    point = [7, 7, 0]
    nv._eventListeners.pointerdown?.(e as never)
    point = [17, 9, 0]
    nv._eventListeners.pointermove?.({ ...e, clientX: 60 } as never)
    nv._eventListeners.pointerup?.(e as never)
    const moved = nv.annotations[0]
    expect(moved.shape?.start).toEqual({ x: 15, y: 7 })
    expect(moved.polygons[0].outer[0]).toEqual({ x: 15, y: 7 })
    nv.annotationUndo()
    expect(nv.annotations[0].shape?.start).toEqual({ x: 5, y: 5 })
  }))

test("pressMode 'edit': a move ends where the pointer is released", () =>
  withViewer('edit', (nv) => {
    const e = {
      button: 0,
      pointerType: 'mouse',
      pointerId: 1,
      detail: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: false,
      buttons: 1,
      preventDefault() {},
    }
    point = [7, 7, 0]
    nv._eventListeners.pointerdown?.(e as never)
    point = [17, 9, 0]
    nv._eventListeners.pointermove?.({ ...e, clientX: 60 } as never)
    point = [27, 9, 0]
    nv._eventListeners.pointerup?.({ ...e, clientX: 70 } as never)
    expect(nv.annotations[0].shape?.start).toEqual({ x: 25, y: 7 })
  }))

test("pressMode 'edit': moving polygon-free text records one undo step", () =>
  withViewer('edit', (nv) => {
    const ann = nv.model.annotations[0]
    ann.polygons = []
    ann.shape = {
      type: 'text',
      start: { x: 5, y: 5 },
      end: { x: 9, y: 9 },
    } as typeof ann.shape
    nv.activeTileHit = { isRender: false, sliceType: 0, tileIndex: 0 } as never
    // Text without polygons is placed through the API, not grabbed by a press.
    nv._moveGrab = {
      ann,
      from: { x: 7, y: 7 },
      fromMM: [7, 7, 0],
      original: structuredClone(ann),
      undo: structuredClone(nv.model.annotations),
    } as never
    const push = spyOn(nv._annotationUndoStack, 'push')
    point = [17, 9, 0]
    nv._eventListeners.pointerup?.({
      button: 0,
      pointerId: 1,
      clientX: 50,
      clientY: 50,
      preventDefault() {},
    } as never)
    expect(ann.shape?.start).toEqual({ x: 15, y: 7 })
    expect(push).toHaveBeenCalledTimes(1)
  }))

test("pressMode 'edit': overlapping shapes keep the selected one, then the topmost", () =>
  withViewer('edit', (nv) => {
    const old = nv.model.annotations[0]
    old.polygons[0].outer = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ]
    old.shape = {
      type: 'rectangle',
      start: { x: 0, y: 0 },
      end: { x: 20, y: 20 },
    }
    nv.model.annotations.push({
      ...structuredClone(old),
      id: 'top',
      polygons: [
        {
          outer: [
            { x: 4, y: 4 },
            { x: 16, y: 4 },
            { x: 16, y: 16 },
            { x: 4, y: 16 },
          ],
          holes: [],
        },
      ],
      shape: {
        type: 'rectangle',
        start: { x: 4, y: 4 },
        end: { x: 16, y: 16 },
      },
    })
    click(nv, [10, 10, 0])
    expect(nv.selectedAnnotation).toBe('top')
    nv.selectAnnotation('old')
    click(nv, [10, 10, 0])
    expect(nv.selectedAnnotation).toBe('old')
  }))

test("pressMode 'edit': a click without a drag adds no undo step", () =>
  withViewer('edit', (nv) => {
    const events: string[] = []
    nv.addEventListener('annotationChanged', (e) =>
      events.push(e.detail.action),
    )
    const push = spyOn(nv._annotationUndoStack, 'push')
    click(nv, [7, 7, 0])
    expect(push).not.toHaveBeenCalled()
    expect(events).not.toContain('move')
  }))
