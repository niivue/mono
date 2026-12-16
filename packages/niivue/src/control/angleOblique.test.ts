import { expect, spyOn, test } from 'bun:test'
import { mat4 } from 'gl-matrix'
import * as Annotation from '@/annotation'
import { generateShape } from '@/annotation/index'
import { buildScissorsCost } from '@/annotation/livewire'
import { DRAG_MODE } from '@/NVConstants'
import NiiVue from '@/NVControl'
import type { AnnotationPressMode } from '@/NVTypes'
import {
  makePointerCanvas,
  makePointerEvent,
  withMockWindow,
} from '@/testing/pointerRig'
import * as Layout from '@/view/NVSliceLayout'
import { initInteraction } from './interactions'

let point = [0, 0, 0]
function controller(tool: string, tilt = false) {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.drawScene = () => {}
  nv.canvas = makePointerCanvas(200, 200)
  nv.view = {
    hitTest: () => ({ isRender: false, sliceType: 0, tileIndex: 0 }),
    screenSlices: [],
    legendLayout: null,
    graphLayout: null,
  } as never
  nv.model.annotation.isEnabled = true
  nv.model.annotation.tool = tool as never
  nv.model.annotation.mergedGroups = []
  nv.model.annotation.isClickToPlace = true
  nv.model.volumes = [
    { dimsRAS: [3, 100, 100, 100], pixDimsRAS: [1, 1, 1, 1] },
  ] as never
  // Inverse rotate around x by 60 degrees, so picked world points share voxel z=0.
  if (tilt) {
    nv.model.mm2tex = new Float32Array([
      1,
      0,
      0,
      0,
      0,
      0.5,
      -Math.sqrt(3) / 2,
      0,
      0,
      Math.sqrt(3) / 2,
      0.5,
      0,
      0,
      0,
      0,
      1,
    ]) as never
    nv.model.tex2mm = mat4.invert(
      mat4.create(),
      nv.model.mm2tex as mat4,
    ) as never
  }
  initInteraction(nv)
  return nv
}
function press(nv: NiiVue, p: number[], detail = 1) {
  point = p
  const e = makePointerEvent({ detail })
  nv._eventListeners.pointerdown?.(e)
  nv._eventListeners.pointerup?.(e)
}

// R13 audit: on a slice tilted 60° the 2D projection reads 53.13° for a
// physical right angle; the angle must be measured on the drawn plane.
test('an angle on an oblique slice is the physical angle', () =>
  withStubs(() => {
    const nv = controller('measureAngle', true)
    // World arms (10, 5, sqrt(75)) and (10, -5, -sqrt(75)) are orthogonal.
    press(nv, [10, 5, Math.sqrt(75)])
    press(nv, [0, 0, 0])
    press(nv, [10, -5, -Math.sqrt(75)])
    expect(nv.annotations[0]?.stats?.angle).toBeCloseTo(90, 4)
  }))

function withStubs(run: () => void) {
  withMockWindow(() => {
    const pick = spyOn(Layout, 'screenSlicePick').mockImplementation(
      () => point as never,
    )
    try {
      run()
    } finally {
      pick.mockRestore()
    }
  })
}

// Review of #827: browsers report detail 2 for a fast second click; an angle
// has no double-click close, so that click still places its point.
test('a fast second click places an angle point', () =>
  withStubs(() => {
    const nv = controller('measureAngle')
    press(nv, [2, 2, 0])
    press(nv, [2, 3, 0], 2)
    press(nv, [8, 3, 0])
    expect(nv.annotations).toHaveLength(1)
  }))

// Review of #824: a probe pressed on a selected region's control point places
// a probe; it must not start resizing the region.
test('a probe on a selected ROI handle places a probe', () =>
  withStubs(() => {
    const nv = controller('measurePoint')
    const corner = { x: 5, y: 5 }
    const roi = {
      id: 'roi',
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
      style: structuredClone(nv.model.annotation.style),
      shape: { type: 'measureRect', start: corner, end: { x: 9, y: 9 } },
    }
    nv.model.annotations.push(roi as never)
    nv.model._annotationSelection = {
      annotationId: 'roi',
      controlPoints: [corner],
    } as never
    press(nv, [5, 5, 0])
    expect(nv.annotations.map((a) => a.shape?.type).sort()).toEqual([
      'measurePoint',
      'measureRect',
    ])
    expect(nv.annotations.find((a) => a.id === 'roi')?.shape?.end).toEqual({
      x: 9,
      y: 9,
    })
  }))

// Review of #834: a first bidirectional drag is in progress; cancelling it
// ends the drag, so the release commits nothing.
test('cancelAnnotationInProgress ends a bidirectional drag', () =>
  withStubs(() => {
    const nv = controller('bidirectional')
    nv.model.annotation.isClickToPlace = false
    const at = (clientX: number) => makePointerEvent({ clientX })
    point = [0, 0, 0]
    nv._eventListeners.pointerdown?.(at(50))
    point = [20, 0, 0]
    nv._eventListeners.pointermove?.(at(70))
    expect(nv.isAnnotationInProgress).toBe(true)
    expect(nv.cancelAnnotationInProgress()).toBe(true)
    expect(nv.isDragging).toBe(false)
    nv._eventListeners.pointerup?.(at(70))
    expect(nv.annotations).toHaveLength(0)
    expect(nv.isAnnotationInProgress).toBe(false)
  }))

// Review of #949: Esc in the demo calls cancelAnnotationInProgress, which must
// end a secondary-drag angle arm as NiiVue's own Esc does.
test('cancelAnnotationInProgress ends a secondary-drag angle', () =>
  withStubs(() => {
    const nv = controller('rectangle')
    nv.model.interaction.secondaryDragMode = DRAG_MODE.angle
    const at = (clientX: number) =>
      makePointerEvent({ button: 2, buttons: 2, clientX })
    point = [0, 0, 0]
    nv._eventListeners.pointerdown?.(at(50))
    point = [20, 0, 0]
    nv._eventListeners.pointermove?.(at(70))
    expect(nv.isAnnotationInProgress).toBe(true)
    expect(nv.cancelAnnotationInProgress()).toBe(true)
    expect(nv.isDragging).toBe(false)
  }))

// Review of #834: a resize records its undo step on release, so cancelling
// one leaves no step behind.
test('a cancelled resize records no undo step', () =>
  withStubs(() => {
    const nv = controller('measureRect')
    const corner = { x: 5, y: 5 }
    nv.model.annotations.push({
      id: 'roi',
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
      style: structuredClone(nv.model.annotation.style),
      shape: { type: 'measureRect', start: corner, end: { x: 9, y: 9 } },
    } as never)
    const select = () => {
      nv.model._annotationSelection = {
        annotationId: 'roi',
        controlPoints: [corner],
      } as never
    }
    const at = (type: string, clientX = 50) =>
      nv._eventListeners[type as 'pointerdown']?.(makePointerEvent({ clientX }))
    point = [5, 5, 0]
    select()
    at('pointerdown')
    expect(nv.isAnnotationInProgress).toBe(true)
    expect(nv.cancelAnnotationInProgress()).toBe(true)
    at('pointerup')
    expect(nv.annotationUndoTop).toBeUndefined()
    // A click on a handle changes nothing and records nothing.
    select()
    at('pointerdown')
    at('pointerup')
    expect(nv.annotationUndoTop).toBeUndefined()
    // A released resize records one.
    select()
    at('pointerdown')
    point = [4, 4, 0]
    at('pointermove', 55)
    at('pointerup', 55)
    const top = nv.annotationUndoTop
    expect(top).toBeDefined()
    // pointercancel (touch interrupted) reverts a moved handle, as a cancel.
    const shape = structuredClone(nv.annotations[0]?.shape)
    select()
    at('pointerdown')
    point = [2, 2, 0]
    at('pointermove', 60)
    expect(nv.annotations[0]?.shape).not.toEqual(shape)
    at('pointercancel')
    expect(nv.annotations[0]?.shape).toEqual(shape)
    expect(nv.annotationUndoTop).toBe(top)
    // A cancel puts back the geometry only: text set mid-drag stays.
    nv.setAnnotationText('roi', 'old')
    point = [4, 4, 0]
    select()
    at('pointerdown')
    point = [2, 2, 0]
    at('pointermove', 60)
    expect(nv.annotations[0]?.shape).not.toEqual(shape)
    nv.setAnnotationText('roi', 'new')
    nv.cancelAnnotationInProgress()
    expect(nv.annotations[0]?.text).toBe('new')
    expect(nv.annotations[0]?.shape).toEqual(shape)
    // So does undoing a released resize.
    nv.setAnnotationText('roi', 'old')
    point = [4, 4, 0]
    select()
    at('pointerdown')
    point = [2, 2, 0]
    at('pointermove', 60)
    nv.setAnnotationText('roi', 'new')
    at('pointerup', 60)
    expect(nv.annotations[0]?.shape).not.toEqual(shape)
    nv.annotationUndo()
    expect(nv.annotations[0]?.text).toBe('new')
    expect(nv.annotations[0]?.shape).toEqual(shape)
    // History cleared mid-drag (after a load): the release records no step.
    point = [4, 4, 0]
    select()
    at('pointerdown')
    point = [2, 2, 0]
    at('pointermove', 60)
    nv.clearAnnotationHistory()
    at('pointerup', 60)
    expect(nv.annotations[0]?.shape).not.toEqual(shape)
    expect(nv.annotationUndoTop).toBeUndefined()
    // A release past the last pointermove is applied.
    point = [4, 4, 0]
    select()
    at('pointerdown')
    point = [3, 3, 0]
    at('pointermove', 55)
    const moved = structuredClone(nv.annotations[0]?.shape)
    point = [1, 1, 0]
    at('pointerup', 58)
    const released = structuredClone(nv.annotations[0]?.shape)
    expect(released).not.toEqual(moved)
    // A drag back to where it began records nothing, so redo survives.
    nv.annotationUndo()
    point = [4, 4, 0]
    select()
    at('pointerdown')
    point = [2, 2, 0]
    at('pointermove', 60)
    point = [4, 4, 0]
    at('pointermove', 50)
    at('pointerup', 50)
    nv.annotationRedo()
    expect(nv.annotations[0]?.shape).toEqual(released)
  }))

// Review of #834: tiles are bounds-local, so the close click must be too.
test('a close click in a bounded viewer commits a spline', () =>
  withStubs(() => {
    const nv = new NiiVue({
      backend: 'webgl2',
      bounds: [
        [0.25, 0],
        [0.75, 1],
      ],
    })
    nv.drawScene = () => {}
    nv.canvas = makePointerCanvas(400, 200)
    nv.view = {
      hitTest: () => ({ isRender: false, sliceType: 0, tileIndex: 0 }),
      screenSlices: [
        {
          mvpMatrix: mat4.create(),
          planeNormal: [0, 0, 1],
          planePoint: [0, 0, 0],
          leftTopWidthHeight: [0, 0, 200, 200],
        },
      ],
      legendLayout: null,
      graphLayout: null,
    } as never
    nv.model.annotation.isEnabled = true
    nv.model.annotation.tool = 'spline'
    nv.model.annotation.isClickToPlace = true
    nv.model.annotation.mergedGroups = []
    nv.model.volumes = [
      { dimsRAS: [3, 100, 100, 100], pixDimsRAS: [1, 1, 1, 1] },
    ] as never
    initInteraction(nv)
    // Client x 200 is bounds-local 100, the tile centre: world (0, 0).
    const clicks = [
      [200, 100, [0, 0, 0]],
      [230, 100, [30, 0, 0]],
      [230, 70, [30, 30, 0]],
      [200, 100, [0, 0, 0]],
    ] as const
    for (const [clientX, clientY, p] of clicks) {
      point = [...p]
      const e = makePointerEvent({ clientX, clientY })
      nv._eventListeners.pointerdown?.(e)
      nv._eventListeners.pointerup?.(e)
    }
    expect(nv.annotations).toHaveLength(1)
  }))

// R15 round 19: a probe drag moves anchorMM too; a cancel restores it.
test('a cancelled probe drag restores its point', () =>
  withStubs(() => {
    const nv = controller('measurePoint')
    const p = { x: 5, y: 5 }
    nv.model.annotations.push({
      id: 'probe',
      label: 1,
      group: '',
      sliceType: 0,
      slicePosition: 0,
      anchorMM: [5, 5, 0],
      polygons: generateShape('measurePoint', p, p, 1),
      style: structuredClone(nv.model.annotation.style),
      shape: { type: 'measurePoint', start: p, end: p, width: 1 },
    } as never)
    nv.model._annotationSelection = {
      annotationId: 'probe',
      controlPoints: [p],
    } as never
    const at = (type: string, clientX = 50) =>
      nv._eventListeners[type as 'pointerdown']?.(makePointerEvent({ clientX }))
    point = [5, 5, 0]
    at('pointerdown')
    point = [20, 20, 0]
    at('pointermove', 70)
    expect(nv.annotations[0]?.anchorMM).toEqual([20, 20, 0])
    expect(nv.cancelAnnotationInProgress()).toBe(true)
    expect(nv.annotations[0]?.anchorMM).toEqual([5, 5, 0])
  }))

// R15 round 19: a new multi-click shape drops the selection, as a drag shape
// does, so Delete does not remove an older (jumped-to) annotation.
test('starting an angle clears the selection', () =>
  withStubs(() => {
    const nv = controller('measureAngle')
    nv.model.annotations.push({
      id: 'old',
      label: 1,
      group: '',
      sliceType: 0,
      slicePosition: 40,
      polygons: [],
      style: structuredClone(nv.model.annotation.style),
    } as never)
    nv.selectAnnotation('old')
    press(nv, [10, 0, 0])
    expect(nv.selectedAnnotation).toBeNull()
  }))

// Review of #834: live wire's points are its snapped path, so the close test
// counts clicks: A, B, back near A retraces one edge and must not close.
test('live wire needs three clicks to close', () =>
  withStubs(() => {
    const w = 20
    const slice = spyOn(Annotation, 'extractLivewireSlice').mockReturnValue({
      image: new Float32Array(w * w),
      scissors: buildScissorsCost(new Float32Array(w * w), w, w, 0, 1),
      width: w,
      height: w,
      depthVox: 0,
      frame: 0,
      toVox: (p: { x: number; y: number }) => p,
      toSlice2D: (x: number, y: number) => ({ x, y }),
    } as never)
    try {
      const nv = controller('livewire')
      // An affine, so the pressed layer resolves and the live wire snaps.
      ;(nv.model.volumes[0] as { matRAS: unknown }).matRAS = mat4.create()
      // Every point projects to the press position: each click is near A.
      const toCentre = new Float32Array(16)
      toCentre[15] = 1
      ;(nv.view as { screenSlices: unknown }).screenSlices = [
        {
          mvpMatrix: toCentre,
          planeNormal: [0, 0, 1],
          planePoint: [0, 0, 0],
          leftTopWidthHeight: [0, 0, 100, 100],
        },
      ] as never
      press(nv, [2, 2, 0])
      press(nv, [12, 2, 0])
      expect(nv._livewireField).not.toBeNull()
      press(nv, [2.2, 2, 0])
      expect(nv.annotations).toHaveLength(0)
      // A third click placed: the next press near A closes.
      press(nv, [2, 2, 0])
      expect(nv.annotations).toHaveLength(1)
    } finally {
      slice.mockRestore()
    }
  }))

// Review of #858: with no live-wire slice the clicks still count toward a close.
test('live wire without a slice closes near its first click', () =>
  withStubs(() => {
    const slice = spyOn(Annotation, 'extractLivewireSlice').mockReturnValue(
      null,
    )
    try {
      const nv = controller('livewire')
      const toCentre = new Float32Array(16)
      toCentre[15] = 1
      ;(nv.view as { screenSlices: unknown }).screenSlices = [
        {
          mvpMatrix: toCentre,
          planeNormal: [0, 0, 1],
          planePoint: [0, 0, 0],
          leftTopWidthHeight: [0, 0, 100, 100],
        },
      ] as never
      press(nv, [2, 2, 0])
      press(nv, [12, 2, 0])
      press(nv, [12, 12, 0])
      press(nv, [2, 2, 0])
      expect(nv.annotations).toHaveLength(1)
      // Clicks on one spot place one point, so no degenerate contour closes.
      for (let i = 0; i < 4; i++) press(nv, [40, 40, 0])
      expect(nv.annotations).toHaveLength(1)
    } finally {
      slice.mockRestore()
    }
  }))

// Review of #921: with a volume-to-texture map the seed press snaps on its
// tile's own layer (a mosaic slice's sliceMM), not the anchor's.
test('live wire snaps on the pressed mosaic tile layer', () =>
  withStubs(() => {
    const slice = spyOn(Annotation, 'extractLivewireSlice').mockReturnValue(
      null,
    )
    try {
      const nv = controller('livewire')
      // 100 voxels over 100 mm: texture fraction is mm / 100.
      nv.model.mm2tex = mat4.fromScaling(mat4.create(), [0.01, 0.01, 0.01])
      ;(nv.view as { screenSlices: unknown }).screenSlices = [
        {
          mvpMatrix: mat4.create(),
          planeNormal: [0, 0, 1],
          planePoint: [0, 0, 37.5],
          leftTopWidthHeight: [0, 0, 100, 100],
          sliceMM: 37.5,
        },
      ] as never
      press(nv, [2, 2, 37.5])
      expect(slice.mock.calls.map((c) => c[2])).toEqual([37])
    } finally {
      slice.mockRestore()
    }
  }))

// Review of #920: a None drag on a 2D tile fell through to the 3D handler,
// rotating the render (primary) and moving the clip plane (secondary).
test('a None drag on a 2D tile leaves the 3D view and clip plane alone', () =>
  withStubs(() => {
    const nv = controller('')
    nv.model.annotation.isEnabled = false
    nv.model.interaction.primaryDragMode = DRAG_MODE.none
    nv.model.interaction.secondaryDragMode = DRAG_MODE.none
    const { azimuth, elevation } = nv.model.scene
    const clip = nv.getClipPlaneDepthAziElev(nv.activeClipPlaneIndex)
    drag(nv, [0, 0, 0], [30, 30, 0], 0)
    drag(nv, [0, 0, 0], [30, 30, 0], 2)
    expect([nv.model.scene.azimuth, nv.model.scene.elevation]).toEqual([
      azimuth,
      elevation,
    ])
    expect(nv.getClipPlaneDepthAziElev(nv.activeClipPlaneIndex)).toEqual(clip)
  }))

// One axial tile, mm (x, y) at canvas (100 + x, 100 - y); `tilt` is the
// 60-degree slice of controller(tool, true).
function tile(nv: NiiVue, tilt = false) {
  ;(nv.view as { screenSlices: unknown }).screenSlices = [
    {
      axCorSag: 0,
      mvpMatrix: mat4.fromScaling(mat4.create(), [0.01, 0.01, 0.01]),
      planeNormal: tilt ? [0, -Math.sqrt(3) / 2, 0.5] : [0, 0, 1],
      planePoint: [0, 0, 0],
      leftTopWidthHeight: [0, 0, 200, 200],
    },
  ]
}
// Press at world `a`, drag to `b`, release (screen from the x, y mm).
// A pointer event at `p` (mm); `point` is what the stubbed pick returns.
function at(p: number[], button = 0) {
  point = p
  return makePointerEvent({
    button,
    buttons: button ? 2 : 1,
    clientX: 100 + (p[0] as number),
    clientY: 100 - (p[1] as number),
  })
}
function drag(nv: NiiVue, a: number[], b: number[], button = 0, release = b) {
  nv._eventListeners.pointerdown?.(at(a, button))
  nv._eventListeners.pointermove?.(at(b, button))
  nv._eventListeners.pointerup?.(at(release, button))
}
function grabMode(nv: NiiVue) {
  nv.model._annotationSelection = null
  nv.model.annotation.isEnabled = false
  nv.model.annotation.isHandleGrab = true
}

// annotation.isHandleGrab: a press on a shown shape's handle drags it with
// annotation mode off (another tool active) and no selecting click first.
test('isHandleGrab drags a Length end with annotation mode off', () =>
  withStubs(() => {
    const nv = controller('measureLine')
    press(nv, [10, 10, 0])
    press(nv, [30, 10, 0])
    grabMode(nv)
    tile(nv)
    drag(nv, [30, 10, 0], [30, 40, 0])
    expect(nv.annotations).toHaveLength(1)
    expect(nv.annotations[0]?.shape?.end).toEqual({ x: 30, y: 40 })
    expect(nv.annotations[0]?.stats?.length).toBeCloseTo(Math.hypot(20, 30), 6)
  }))

// Review of #868: a cancelled grab leaves nothing selected, as pointerup does.
test('isHandleGrab cancelled by pointercancel reverts and deselects', () =>
  withStubs(() => {
    const nv = controller('measureLine')
    press(nv, [10, 10, 0])
    press(nv, [30, 10, 0])
    grabMode(nv)
    tile(nv)
    const at = (type: string, p: number[]) => {
      point = p
      nv._eventListeners[type as 'pointerdown']?.(
        makePointerEvent({
          clientX: 100 + (p[0] as number),
          clientY: 100 - (p[1] as number),
        }),
      )
    }
    at('pointerdown', [30, 10, 0])
    at('pointermove', [30, 40, 0])
    expect(nv.model._annotationSelection).not.toBeNull()
    at('pointercancel', [30, 40, 0])
    expect(nv.annotations[0]?.shape?.end).toEqual({ x: 30, y: 10 })
    expect(nv.model._annotationSelection).toBeNull()
  }))

// Review of #871: only a grab deselects; a plain click away from the shape keeps
// a selection made through the API (an OHIF panel row, nv-mcp select).
test('a click outside annotation mode keeps an API selection', () =>
  withStubs(() => {
    const nv = controller('measureLine')
    press(nv, [10, 10, 0])
    press(nv, [30, 10, 0])
    grabMode(nv)
    tile(nv)
    nv._setCrosshairPos = () => {}
    ;(nv.model.volumes[0] as { matRAS?: mat4 }).matRAS = mat4.create()
    const id = nv.annotations[0]?.id ?? ''
    nv.selectAnnotation(id)
    drag(nv, [60, 60, 0], [60, 60, 0])
    expect(nv.selectedAnnotation).toBe(id)
  }))

// External audit: on a tilted slice a bidirectional's handle drag kept slice-2D
// right angles and lengths, which are not physical there.
test('a bidirectional resized on an oblique slice stays perpendicular in mm', () =>
  withStubs(() => {
    const nv = controller('measureBidirectional', true)
    press(nv, [0, 0, 0])
    press(nv, [20, 0, 0])
    grabMode(nv)
    tile(nv, true)
    drag(nv, [20, 0, 0], [20, 10, Math.sqrt(300)])
    const ann = nv.annotations[0]
    const s = ann?.shape
    if (!s?.start2 || !s.end2) throw new Error('no short axis')
    // World vector of a slice-2D step on this plane: z = sqrt(3) y.
    const world = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ) => [b.x - a.x, b.y - a.y, Math.sqrt(3) * (b.y - a.y)]
    const u = world(s.start, s.end)
    const v = world(s.start2, s.end2)
    expect(ann?.stats?.length).toBeCloseTo(
      Math.hypot(20, 10, Math.sqrt(300)),
      5,
    )
    const cos =
      (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) /
      Math.hypot(...u) /
      Math.hypot(...v)
    expect(cos).toBeCloseTo(0, 6)
    // Re-audit: crossing arms share a centre; each polygon moves with one arm.
    expect(ann?.polygons).toHaveLength(2)
    const xs = (ann?.polygons[0]?.outer ?? []).map((p) => p.x)
    expect(Math.min(...xs)).toBeLessThan(0.5)
    expect(Math.max(...xs)).toBeGreaterThan(19.5)
  }))

// External audit: editing one arm of an erased angle rebuilt the other whole.
test('resizing one arm of an angle keeps the erased gap in the other', () =>
  withStubs(() => {
    const nv = controller('measureAngle')
    press(nv, [0, 20, 0])
    press(nv, [0, 0, 0])
    press(nv, [20, 0, 0])
    tile(nv)
    nv.model.annotation.tool = 'freehand'
    nv.model.annotation.isErasing = true
    nv.model.annotation.brushRadius = 2
    drag(nv, [-3, 10, 0], [3, 10, 0])
    const gap = { x: 0, y: 10 }
    expect(
      Annotation.hitTestAnnotationPolygon(gap, nv.annotations[0] as never),
    ).toBe(-1)
    nv.model.annotation.isErasing = false
    grabMode(nv)
    drag(nv, [20, 0, 0], [30, 0, 0])
    expect(nv.annotations[0]?.shape?.end2).toEqual({ x: 30, y: 0 })
    expect(
      Annotation.hitTestAnnotationPolygon(gap, nv.annotations[0] as never),
    ).toBe(-1)
  }))

// Re-audit: with annotation mode on, a shape the host hides must not be
// resized through the selected-handle path the grab falls back to.
test('a hidden shape stays put when its selected handle is dragged', () =>
  withStubs(() => {
    const nv = controller('measureLine')
    press(nv, [0, 0, 0])
    press(nv, [20, 0, 0])
    tile(nv)
    nv.model.annotation.isHandleGrab = true
    drag(nv, [20, 0, 0], [30, 0, 0])
    expect(nv.selectedAnnotation).toBe(nv.annotations[0]?.id ?? '')
    nv.annotationIsGrabbable = () => false
    drag(nv, [30, 0, 0], [40, 0, 0])
    expect(nv.annotations[0]?.shape?.end).toEqual({ x: 30, y: 0 })
  }))

// Contour segmentation (nv-ohif): on a tilted slice the mm depth of a press
// varies across the slice, so two overlapping strokes on it still merge.
test('overlapping shapes on one oblique slice merge', () =>
  withStubs(() => {
    const nv = controller('rectangle', true)
    nv.model.annotation.mergedGroups = null
    const onSlice = (x: number, y: number) => [x, y, Math.sqrt(3) * y]
    press(nv, onSlice(0, 0))
    press(nv, onSlice(10, 10))
    press(nv, onSlice(5, 5))
    press(nv, onSlice(15, 15))
    expect(nv.annotations).toHaveLength(1)
  }))

// A shape drawn wholly inside one the host locks (a locked contour segment of
// another label) stores nothing, so it records no undo step either.
test('a stroke swallowed by a locked shape records no undo step', () =>
  withStubs(() => {
    const nv = controller('rectangle')
    nv.model.annotation.mergedGroups = null
    press(nv, [0, 0, 0])
    press(nv, [20, 20, 0])
    nv.model.annotation.tool = 'measureLine'
    press(nv, [40, 40, 0])
    press(nv, [60, 40, 0])
    nv.model.annotation.tool = 'rectangle'
    // A host's replace appends the shape after the measurement; the store
    // puts measurements last, a reorder that is no edit.
    const rect = nv.annotations.find((a) => a.shape?.type === 'rectangle')
    if (rect) nv.replaceAnnotations([rect.id], [rect])
    const steps = nv.annotationUndoTop
    nv.annotationIsGrabbable = () => false
    nv.model.annotation.activeLabel = 2
    press(nv, [5, 5, 0])
    press(nv, [10, 10, 0])
    expect(nv.annotations).toHaveLength(2)
    expect(nv.annotationUndoTop).toBe(steps)
  }))

// Boxes and circles are built on world axes, so an image-space slice would
// show them turned or stretched.
test('image-space slices refuse new boxes and circles only', () =>
  withStubs(() => {
    const drawn = (tool: string, frame?: object) => {
      const nv = controller(tool)
      const tile = { axCorSag: 0, ...(frame && { frame }) }
      nv.view = { ...nv.view, screenSlices: [tile] } as never
      drag(nv, [20, 20, 0], [60, 50, 0])
      return nv.annotations.length
    }
    for (const tool of [
      'rectangle',
      'measureRect',
      'ellipse',
      'measureEllipse',
      'circle',
      'measureCircle',
    ]) {
      expect([tool, drawn(tool, {}), drawn(tool)]).toEqual([tool, 0, 1])
    }
    for (const tool of ['line', 'arrow', 'measureLine']) {
      expect([tool, drawn(tool, {})]).toEqual([tool, 1])
    }
  }))

test('a circle started on a world tile cannot be finished in image space', () =>
  withStubs(() => {
    const finish = (tool: string) => {
      const nv = controller(tool)
      press(nv, [20, 20, 0])
      expect(nv._annotationClickStart).not.toBeNull()
      // As when a mosaic, which stays in world space, is closed
      nv.view = {
        ...nv.view,
        screenSlices: [{ axCorSag: 0, frame: {} }],
      } as never
      press(nv, [60, 50, 0])
      return nv.annotations.length
    }
    expect(finish('circle')).toBe(0)
    expect(finish('line')).toBe(1)
  }))

test('an existing box can still be selected on an image-space slice', () =>
  withStubs(() => {
    const nv = controller('rectangle')
    press(nv, [20, 20, 0])
    press(nv, [60, 50, 0])
    const [box] = nv.annotations
    const selected = () => nv.model._annotationSelection?.annotationId
    nv.model._annotationSelection = null
    const hits = spyOn(Annotation, 'hitTestAnnotationPolygon')
    nv.view = {
      ...nv.view,
      screenSlices: [{ axCorSag: 0, frame: {} }],
    } as never
    try {
      press(nv, [40, 35, 0])
      expect(hits).toHaveBeenCalled()
      expect(nv.annotations).toEqual([box])
      expect(selected()).toBe(box?.id)
    } finally {
      hits.mockRestore()
    }
  }))

test('changing sliceAlignment drops a half-drawn shape', () =>
  withStubs(() => {
    const nv = controller('circle')
    press(nv, [20, 20, 0])
    expect(nv._annotationClickStart).not.toBeNull()
    nv.sliceAlignment = 'world' // no change, so the shape stays
    expect(nv._annotationClickStart).not.toBeNull()
    nv.sliceAlignment = 'image'
    expect(nv._annotationClickStart).toBeNull()
  }))

// Codex 924-r13: a text note with no polygons (as MCP may add it) is erased
// when the brush crosses its anchor.
test('the eraser removes a text note that has no polygons', () =>
  withStubs(() => {
    const nv = controller('text')
    press(nv, [2, 3, 0])
    tile(nv)
    expect(nv.annotations).toHaveLength(1)
    nv.model.annotations = nv.annotations.map((a) => ({ ...a, polygons: [] }))
    nv.model.annotation.tool = 'freehand'
    nv.model.annotation.isErasing = true
    nv.model.annotation.brushRadius = 2
    drag(nv, [1, 3, 0], [3, 3, 0])
    expect(nv.annotations).toHaveLength(0)
  }))

// Press modes, over rectangle 'old' (5..9); the rectangle tool places by clicks.
function rect(id: string, min: number, max: number) {
  const [a, b] = [
    { x: min, y: min },
    { x: max, y: max },
  ]
  return {
    id,
    label: 1,
    group: '',
    sliceType: 0,
    slicePosition: 0,
    polygons: [
      { outer: [a, { x: max, y: min }, b, { x: min, y: max }], holes: [] },
    ],
    style: {
      fillColor: [1, 0, 0, 0.5],
      strokeColor: [1, 0, 0, 1],
      strokeWidth: 1,
    },
    shape: { type: 'rectangle', start: a, end: b },
  } as never
}
// Audit 981-r3: Clear mid eraser stroke left its preview drawn until release.
test('clearAnnotations ends an eraser stroke under way', () =>
  withStubs(() => {
    const nv = controller('freehand')
    nv.model.annotations = [rect('old', 5, 9)]
    nv.model.annotation.isErasing = true
    nv.model.annotation.brushRadius = 2
    nv._eventListeners.pointerdown?.(at([4, 7, 0]))
    nv._eventListeners.pointermove?.(at([6, 7, 0]))
    expect(nv.model._annotationErasePreview).not.toBeNull()
    nv.clearAnnotations()
    expect(nv.isDragging).toBe(false)
    expect(nv.model._annotationErasePreview).toBeNull()
  }))
function withPressMode(
  mode: AnnotationPressMode,
  run: (nv: NiiVue) => void,
  isFreehand = false,
) {
  withStubs(() => {
    const nv = controller('rectangle')
    nv.model.annotation.pressMode = mode
    const old = rect('old', 5, 9) as { shape?: unknown }
    if (isFreehand) delete old.shape
    nv.model.annotations.push(old as never)
    run(nv)
  })
}

test("pressMode 'auto' selects a shape under a press, not a freehand stroke", () => {
  withPressMode('auto', (nv) => {
    press(nv, [7, 7, 0])
    expect(nv.selectedAnnotation).toBe('old')
    expect(nv.annotations).toHaveLength(1)
  })
  withPressMode(
    'auto',
    (nv) => {
      press(nv, [7, 7, 0])
      expect(nv.selectedAnnotation).toBeNull()
    },
    true,
  )
})

test("pressMode 'add': a new shape starts and ends inside another", () =>
  withPressMode('add', (nv) => {
    press(nv, [6, 6, 0])
    press(nv, [8, 8, 0])
    expect(nv.annotations).toHaveLength(2)
  }))

test("pressMode 'edit': a press selects any shape, never draws, and a click records nothing", () => {
  withPressMode('edit', (nv) => {
    nv.model.annotation.tool = 'measurePoint'
    const push = spyOn(nv._annotationUndoStack, 'push')
    press(nv, [20, 20, 0])
    expect(nv.annotations).toHaveLength(1)
    press(nv, [7, 7, 0])
    expect(nv.selectedAnnotation).toBe('old')
    press(nv, [20, 20, 0])
    expect(nv.selectedAnnotation).toBeNull()
    expect(nv.annotations).toHaveLength(1)
    expect(push).not.toHaveBeenCalled()
  })
  withPressMode(
    'edit',
    (nv) => {
      press(nv, [7, 7, 0])
      expect(nv.selectedAnnotation).toBe('old')
    },
    true,
  )
})

test("pressMode 'edit': a body drag moves to the release point, one undo step", () =>
  withPressMode('edit', (nv) => {
    const e = {
      button: 0,
      buttons: 1,
      pointerId: 1,
      detail: 1,
      clientX: 50,
      clientY: 50,
      preventDefault() {},
    }
    point = [7, 7, 0]
    nv._eventListeners.pointerdown?.(e as never)
    point = [17, 9, 0]
    nv._eventListeners.pointermove?.({ ...e, clientX: 60 } as never)
    point = [27, 9, 0]
    nv._eventListeners.pointerup?.({ ...e, clientX: 70 } as never)
    expect(nv.annotations[0]?.shape?.start).toEqual({ x: 25, y: 7 })
    expect(nv.annotations[0]?.polygons[0]?.outer[0]).toEqual({ x: 25, y: 7 })
    nv.annotationUndo()
    expect(nv.annotations[0]?.shape?.start).toEqual({ x: 5, y: 5 })
  }))

test("pressMode 'edit': overlapping shapes keep the selected one, then the topmost", () =>
  withPressMode('edit', (nv) => {
    nv.model.annotations = [rect('old', 0, 20), rect('top', 4, 16)]
    press(nv, [10, 10, 0])
    expect(nv.selectedAnnotation).toBe('top')
    nv.selectAnnotation('old')
    press(nv, [10, 10, 0])
    expect(nv.selectedAnnotation).toBe('old')
  }))

test("pressMode 'edit': moving polygon-free text records one undo step", () =>
  withPressMode('edit', (nv) => {
    const ann = nv.model.annotations[0]
    ann.polygons = []
    ann.shape = { type: 'text', start: { x: 5, y: 5 }, end: { x: 9, y: 9 } }
    nv.activeTileHit = { isRender: false, sliceType: 0, tileIndex: 0 } as never
    // Text without polygons is placed through the API, not grabbed by a press.
    nv._editDrag = {
      ann,
      original: {
        shape: structuredClone(ann.shape),
        polygons: ann.polygons,
        anchorMM: ann.anchorMM,
        stats: ann.stats,
      },
      cpIdx: -1,
      lastXY: [0, 0],
      isErased: false,
      pressXY: [0, 0],
      from: { mm: [7, 7, 0], plane: null },
    }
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

test("pressMode 'edit': a moved pen curve is redrawn, not read as erased", () =>
  withPressMode('edit', (nv) => {
    const at = (x: number, y: number) => ({
      anchor: { x, y },
      in: { x, y },
      out: { x, y },
    })
    const nodes = [at(0.1, 0.1), at(10.3, 0.2), at(10.6, 10.7), at(0.9, 10.4)]
    const pen = {
      ...(rect('pen', 0, 0) as object),
      shape: {
        type: 'bezier',
        start: { x: 0.1, y: 0.1 },
        end: { x: 10.6, y: 10.7 },
        nodes,
      },
      polygons: Annotation.generateBezierFromNodes(nodes),
    }
    nv.model.annotations = [pen as never]
    point = [5, 5, 0]
    nv._eventListeners.pointerdown?.(makePointerEvent({ clientX: 50 }))
    point = [5.1, 5.1, 0]
    nv._eventListeners.pointerup?.(makePointerEvent({ clientX: 70 }))
    const moved = nv.annotations[0]
    expect(moved?.shape?.nodes?.[0]?.anchor.x).toBeCloseTo(0.2)
    expect(moved && Annotation.isAnnotationErased(moved)).toBe(false)
  }))

test('a pen drag pulls only its own anchor handles; a pinch and Clear drop half-placed anchors', () =>
  withStubs(() => {
    const nv = controller('bezier')
    nv.model.annotation.isClickToPlace = false
    tile(nv)
    drag(nv, [50, 50, 0], [60, 60, 0])
    drag(nv, [70, 50, 0], [70, 50, 0])
    // A pinch's first finger placed an anchor: the pinch takes it back, and
    // the open contour stays shown through both lifts.
    const touch = (type: 'pointerdown' | 'pointerup', pointerId: number) =>
      nv._eventListeners[type]?.(
        makePointerEvent({ pointerType: 'touch', pointerId, clientX: 120 }),
      )
    point = [90, 20, 0]
    touch('pointerdown', 1)
    touch('pointerdown', 2)
    touch('pointerup', 1)
    touch('pointerup', 2)
    expect(nv._annotationPolyPoints).toHaveLength(2)
    expect(nv.model._annotationPreview).not.toBeNull()
    nv.clearAnnotations()
    const hover = (p: [number, number, number]) => {
      point = p
      nv._eventListeners.pointermove?.(
        makePointerEvent({
          buttons: 0,
          clientX: 100 + p[0],
          clientY: 100 - p[1],
        }),
      )
    }
    drag(nv, [0, 0, 0], [0, 0, 0])
    hover([30, 10, 0])
    // Released past the last move: the handle ends at the release.
    drag(nv, [30, 10, 0], [35, 10, 0], 0, [40, 10, 0])
    // The open contour stays shown after the release (touch has no hover).
    expect(nv.model._annotationPreview).not.toBeNull()
    hover([20, -30, 0])
    drag(nv, [20, -30, 0], [10, -30, 0])
    hover([0, 0, 0])
    drag(nv, [0, 0, 0], [0, 0, 0])
    const nodes = nv.annotations[0]?.shape?.nodes
    expect(nodes?.map((n) => [n.anchor, n.out])).toEqual([
      [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
      [
        { x: 30, y: 10 },
        { x: 40, y: 10 },
      ],
      [
        { x: 20, y: -30 },
        { x: 10, y: -30 },
      ],
    ])
  }))
