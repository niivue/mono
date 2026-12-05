// An annotation is drawn and pressable on the same slices (lane-annotation 1, 2).
import { expect, test } from 'bun:test'
import { mat4 } from 'gl-matrix'
import { annotationAnchorMM, isOnSlice } from '@/annotation/sliceProjection'
import { slicePlaneEquation } from '@/math/NVTransforms'
import NiiVue from '@/NVControl'
import type { VectorAnnotation } from '@/NVTypes'
import {
  computeTolerance,
  projectAnnotationScreenShapes,
} from '@/view/NVAnnotation'
import { initInteraction } from './interactions'

type Tile = {
  axCorSag: number
  mvpMatrix: mat4
  planeNormal: number[]
  planePoint: number[]
  leftTopWidthHeight: number[]
}

const style = {
  fillColor: [1, 0, 0, 1] as [number, number, number, number],
  strokeColor: [1, 0, 0, 1] as [number, number, number, number],
  strokeWidth: 2,
}

// A short line from in-plane (0, 0) to `end`, its outline starting at `end`.
function line(
  sliceType: number,
  slicePosition: number,
  end: { x: number; y: number },
  anchorMM?: [number, number, number],
): VectorAnnotation {
  return {
    id: 'a',
    label: 1,
    group: '',
    sliceType,
    slicePosition,
    anchorMM,
    polygons: [{ outer: [end, { x: 0, y: 0 }], holes: [] }],
    shape: { type: 'measureLine', start: { x: 0, y: 0 }, end },
    style,
  }
}

// A 10-voxel cube of `pixDims` (RAS, index 1..3) voxels, centred on the origin
// and turned `deg` about x; `mm2tex` is the model's for it.
function fakeVolume(pixDims: number[], deg = 0, dims = [3, 10, 10, 10]) {
  const frac2mm = mat4.fromXRotation(mat4.create(), (deg * Math.PI) / 180)
  mat4.scale(
    frac2mm,
    frac2mm,
    [1, 2, 3].map((i) => dims[i] * pixDims[i]),
  )
  mat4.translate(frac2mm, frac2mm, [-0.5, -0.5, -0.5])
  const mm2tex = mat4.invert(mat4.create(), frac2mm)
  const vol = { pixDimsRAS: pixDims, dimsRAS: dims, hdr: { xyzt_units: 2 } }
  return { frac2mm, mm2tex, getVolumes: () => [vol] }
}

// One 100 x 100 tile; `pixDims` fakes the first volume's RAS voxel size.
// Returns whether `ann` is drawn on the tile and whether a press on its
// (0, 0) handle, which `tile.mvpMatrix` puts at the canvas centre, grabs it.
function drawnAndGrabbed(
  tile: Tile,
  ann: VectorAnnotation,
  pixDims?: number[],
  add: (nv: NiiVue) => void = (nv) => nv.addAnnotation(ann),
) {
  const savedWindow = globalThis.window
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
  } as never
  try {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    nv.canvas = {
      width: 100,
      height: 100,
      style: {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 100,
        height: 100,
      }),
      addEventListener() {},
      removeEventListener() {},
      setPointerCapture() {},
      releasePointerCapture() {},
    } as never
    if (pixDims) {
      const vol = fakeVolume(pixDims)
      nv.model.getVolumes = vol.getVolumes as never
      nv.model.mm2tex = vol.mm2tex
    }
    nv.view = {
      hitTest: () => ({
        isRender: false,
        sliceType: tile.axCorSag,
        tileIndex: 0,
      }),
      screenSlices: [tile],
      legendLayout: null,
      graphLayout: null,
    } as never
    nv.model.annotation.isHandleGrab = true
    add(nv)
    projectAnnotationScreenShapes(nv.model, [tile] as never)
    const isDrawn = nv.annotationScreenShapes.length > 0
    initInteraction(nv)
    nv._eventListeners.pointerdown?.({
      button: 0,
      buttons: 1,
      pointerType: 'mouse',
      pointerId: 1,
      detail: 1,
      clientX: 50,
      clientY: 50,
      shiftKey: false,
      preventDefault() {},
    } as never)
    return { isDrawn, isGrabbed: nv.selectedAnnotation === ann.id }
  } finally {
    globalThis.window = savedWindow
  }
}

// Axial tile through the origin, tilted 10 deg about x.
const tilt = (10 * Math.PI) / 180
const tiltedAxial: Tile = {
  axCorSag: 0,
  mvpMatrix: mat4.create(),
  planeNormal: [0, Math.sin(tilt), Math.cos(tilt)],
  planePoint: [0, 0, 0],
  leftTopWidthHeight: [0, 0, 100, 100],
}

test('B7: a shape off a tilted plane is neither drawn nor grabbed', () => {
  // Its outline starts at y = 20: 20 sin 10 = 3.47 mm off the plane.
  const ann = line(0, 0, { x: 0, y: 20 })
  const pushed = (nv: NiiVue) => nv.model.annotations.push(ann)
  expect(drawnAndGrabbed(tiltedAxial, ann, undefined, pushed)).toEqual({
    isDrawn: false,
    isGrabbed: false,
  })
})

test('B7: a shape on a tilted plane by its outline is drawn and grabbed', () => {
  // slicePosition puts its first outline point on the plane.
  const ann = line(0, -20 * Math.tan(tilt), { x: 0, y: 20 })
  const pushed = (nv: NiiVue) => nv.model.annotations.push(ann)
  expect(drawnAndGrabbed(tiltedAxial, ann, undefined, pushed)).toEqual({
    isDrawn: true,
    isGrabbed: true,
  })
})

test('B7: a host moves a listed shape by its slicePosition', () => {
  // nv-mcp lists a shape and replaces it with an edited copy: no stored anchor
  // may pin it to its old slice.
  const move = (nv: NiiVue) => {
    nv.addAnnotation(line(0, 0, { x: 0.5, y: 0 }))
    const [listed] = nv.annotations
    if (listed) nv.replaceAnnotations(['a'], [{ ...listed, slicePosition: 20 }])
  }
  const ann = line(0, 20, { x: 0.5, y: 0 })
  expect(drawnAndGrabbed(axialAt(20), ann, undefined, move)).toEqual({
    isDrawn: true,
    isGrabbed: true,
  })
  expect(drawnAndGrabbed(axialAt(0), ann, undefined, move)).toEqual({
    isDrawn: false,
    isGrabbed: false,
  })
})

test("B7: a probe is placed at its point, not its dot's rim", () => {
  const probe = line(0, 3, { x: 1, y: 2 })
  probe.shape = {
    type: 'measurePoint',
    start: { x: 1, y: 2 },
    end: { x: 1, y: 2 },
  }
  expect(annotationAnchorMM(probe)).toEqual([1, 2, 3])
})

// Coronal tile at depth y; the view looks along y, so in-plane z is screen y.
const coronalAt = (y: number): Tile => ({
  axCorSag: 1,
  mvpMatrix: mat4.fromXRotation(mat4.create(), -Math.PI / 2),
  planeNormal: [0, 1, 0],
  planePoint: [0, y, 0],
  leftTopWidthHeight: [0, 0, 100, 100],
})
const axialAt = (z: number): Tile => ({
  axCorSag: 0,
  mvpMatrix: mat4.create(),
  planeNormal: [0, 0, 1],
  planePoint: [0, 0, z],
  leftTopWidthHeight: [0, 0, 100, 100],
})
const thickAxial = [1, 1, 1, 5]

test('B8: tolerance is half a voxel along the tile depth', () => {
  const model = fakeVolume(thickAxial) as never
  expect(computeTolerance(model, [0, 1, 0])).toBeCloseTo(0.5)
  expect(computeTolerance(model, [0, 0, 1])).toBeCloseTo(2.5)
  expect(computeTolerance(model)).toBe(2.5)
})

test('B8: a turned 0.5 x 0.5 x 5 coronal shape shows on one coronal layer', () => {
  for (const deg of [20, 30]) {
    const vol = fakeVolume([3, 0.5, 0.5, 5], deg, [3, 256, 256, 30])
    const layer = (k: number) =>
      slicePlaneEquation(vol.frac2mm, 1, (k + 0.5) / 256)
    const drawn = layer(128)
    const tol = computeTolerance(vol as never, drawn?.normal)
    let shown = 0
    for (let k = 120; k <= 137; k++) {
      const tile = layer(k)
      if (drawn && tile && isOnSlice(drawn.point, tile.normal, tile.point, tol))
        shown++
    }
    expect(shown).toBe(1)
  }
})

test('B8: on 1x1x5 voxels a coronal shape shows on one coronal slice', () => {
  const coronal = () => line(1, 0, { x: 0.5, y: 0 }, [0, 0, 0])
  expect(drawnAndGrabbed(coronalAt(2), coronal(), thickAxial)).toEqual({
    isDrawn: false,
    isGrabbed: false,
  })
  expect(drawnAndGrabbed(coronalAt(0.4), coronal(), thickAxial)).toEqual({
    isDrawn: true,
    isGrabbed: true,
  })
})

test('B8: on 1x1x5 voxels an axial shape still shows 2 mm away', () => {
  const axial = line(0, 0, { x: 0.5, y: 0 }, [0, 0, 0])
  expect(drawnAndGrabbed(axialAt(2), axial, thickAxial)).toEqual({
    isDrawn: true,
    isGrabbed: true,
  })
})
