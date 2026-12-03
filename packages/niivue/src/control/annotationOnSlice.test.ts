// An annotation is drawn and pressable on the same slices (lane-annotation 1, 2).
import { expect, test } from 'bun:test'
import { mat4 } from 'gl-matrix'
import NiiVue from '@/NVControl'
import { applyDocumentToModel } from '@/NVDocument'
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
    if (pixDims)
      nv.model.getVolumes = () =>
        [{ pixDimsRAS: pixDims, hdr: { xyzt_units: 2 } }] as never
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

test('B7: addAnnotation and loadAnnotationsJSON fill anchorMM', () => {
  const added = line(0, 0, { x: 0, y: 20 })
  drawnAndGrabbed(tiltedAxial, added)
  expect(added.anchorMM).toEqual([0, 20, 0])
  const json = JSON.stringify([line(0, 0, { x: 0, y: 20 })])
  const load = (nv: NiiVue) => {
    nv.loadAnnotationsJSON(json)
    expect(nv.annotations[0]?.anchorMM).toEqual([0, 20, 0])
  }
  expect(drawnAndGrabbed(tiltedAxial, added, undefined, load)).toEqual({
    isDrawn: false,
    isGrabbed: false,
  })
})

test('B7: replaceAnnotations and document load fill anchorMM', () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.drawScene = () => {}
  const replaced = line(0, 0, { x: 0, y: 20 })
  nv.replaceAnnotations([], [replaced])
  expect(replaced.anchorMM).toEqual([0, 20, 0])
  // A probe is placed at its point, not its dot's rim.
  const probe = line(0, 3, { x: 1, y: 2 })
  probe.shape = {
    type: 'measurePoint',
    start: { x: 1, y: 2 },
    end: { x: 1, y: 2 },
  }
  applyDocumentToModel(nv.model, { annotations: [probe] } as never)
  expect(nv.annotations[0]?.anchorMM).toEqual([1, 2, 3])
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
  const model = { getVolumes: () => [{ pixDimsRAS: thickAxial }] } as never
  expect(computeTolerance(model, [0, 1, 0])).toBe(0.5)
  expect(computeTolerance(model, [0, 0, 1])).toBe(2.5)
  expect(computeTolerance(model)).toBe(2.5)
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
