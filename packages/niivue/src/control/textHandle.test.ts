// Codex 924-r15: a text note's handle is grabbable only where the note is drawn.
import { expect, test } from 'bun:test'
import { mat4 } from 'gl-matrix'
import NiiVue from '@/NVControl'
import type { AnnotationPoint } from '@/NVTypes'
import {
  makePointerCanvas,
  makePointerEvent,
  withMockWindow,
} from '@/testing/pointerRig'
import { projectAnnotationScreenShapes } from '@/view/NVAnnotation'
import { initInteraction } from './interactions'

// Text is projected only with font metrics; one glyph is enough to lay it out.
const font = {
  fontPx: 24,
  metrics: {
    distanceRange: 4,
    size: 32,
    textureSize: [64, 64],
    glyphs: new Map(
      [...'Text'].map((c) => [
        c,
        { plane: [0, 0, 1, 1], uv: [0, 0, 1, 1], xadv: 0.5 },
      ]),
    ),
  },
} as never

// Presses at canvas (clientX, 50) on one 100 x 100 axial tile (identity MVP:
// mm x -1..1 spans it) holding a polygon-free text note at `at`; returns
// whether the note was drawn and whether the press selected it.
function pressNote(
  at: AnnotationPoint,
  clientX: number,
  planeNormal = [0, 0, 1],
  planePoint = [0, 0, 0],
) {
  return withMockWindow(() => {
    const nv = new NiiVue({ backend: 'webgl2' })
    nv.drawScene = () => {}
    nv.canvas = makePointerCanvas(100, 100)
    const tile = {
      axCorSag: 0,
      mvpMatrix: mat4.create(),
      planeNormal,
      planePoint,
      leftTopWidthHeight: [0, 0, 100, 100],
    }
    nv.view = {
      hitTest: () => ({ isRender: false, sliceType: 0, tileIndex: 0 }),
      screenSlices: [tile],
      legendLayout: null,
      graphLayout: null,
    } as never
    nv.model.annotation.isHandleGrab = true
    nv.model.annotations.push({
      id: 't',
      label: 1,
      group: '',
      sliceType: 0,
      slicePosition: 0,
      polygons: [],
      shape: { type: 'text', start: at, end: at },
      style: {
        fillColor: [1, 0, 0, 1],
        strokeColor: [1, 0, 0, 1],
        strokeWidth: 2,
      },
    })
    projectAnnotationScreenShapes(nv.model, [tile] as never, font, 1)
    const isDrawn = nv.annotationScreenShapes.length > 0
    initInteraction(nv)
    nv._eventListeners.pointerdown?.(makePointerEvent({ clientX }))
    return { isDrawn, selected: nv.selectedAnnotation }
  })
}

test('a text note drawn in its tile is grabbed by its handle', () => {
  expect(pressNote({ x: 0, y: 0 }, 50)).toEqual({
    isDrawn: true,
    selected: 't',
  })
})

test('a text note just outside its tile is neither drawn nor grabbed', () => {
  // Anchored 3 px left of the tile; the press is within GRAB_PX of it.
  expect(pressNote({ x: -1.06, y: 0 }, 1)).toEqual({
    isDrawn: false,
    selected: null,
  })
})

test('a text note off an oblique plane is neither drawn nor grabbed', () => {
  expect(
    pressNote({ x: 0, y: 0 }, 50, [Math.SQRT1_2, 0, Math.SQRT1_2], [10, 0, 0]),
  ).toEqual({ isDrawn: false, selected: null })
})
