import { expect, test } from 'bun:test'
import { mat4 } from 'gl-matrix'
import NiiVue, { SLICE_TYPE } from '@/index'
import type { VectorAnnotation } from '@/NVTypes'

// A volume tilted 30 degrees about x (texture = mm here), crosshair at the origin.
function tilted(): NiiVue {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.drawScene = () => {}
  const tex2mm = mat4.fromXRotation(mat4.create(), Math.PI / 6)
  nv.model.tex2mm = tex2mm
  nv.model.mm2tex = mat4.invert(mat4.create(), tex2mm)
  nv.model.scene2mm = () => new Float32Array([0, 0, 0]) as never
  return nv
}

function ring(id: string, anchorMM?: [number, number, number]) {
  return {
    id,
    label: 1,
    group: 'g',
    sliceType: SLICE_TYPE.AXIAL,
    slicePosition: 0,
    anchorMM,
    polygons: [
      {
        outer: [
          { x: 0, y: 10 },
          { x: 5, y: 10 },
          { x: 5, y: 15 },
        ],
        holes: [],
      },
    ],
    style: {
      fillColor: [1, 0, 0, 0],
      strokeColor: [1, 0, 0, 1],
      strokeWidth: 2,
    },
  } as VectorAnnotation
}

test('an annotation added without an anchor is anchored on the tilted layer it is drawn on', () => {
  const nv = tilted()
  nv.addAnnotation(ring('a'))
  nv.replaceAnnotations([], [ring('b')])
  for (const ann of nv.annotations) {
    const [x, y, z] = ann.anchorMM as number[]
    expect([x, y]).toEqual([0, 10])
    // The layer through the origin rises tan(30 degrees) mm per mm of y.
    expect(Math.abs(z as number)).toBeCloseTo(10 * Math.tan(Math.PI / 6), 4)
  }
})

test('a given anchor is kept', () => {
  const nv = tilted()
  nv.addAnnotation(ring('a', [0, 10, 0]))
  expect(nv.annotations[0]?.anchorMM).toEqual([0, 10, 0])
})

test('a shape given without polygons gets them, as a drawn one does', () => {
  const nv = tilted()
  nv.addAnnotation({
    ...ring('e'),
    polygons: [],
    shape: { type: 'ellipse', start: { x: -5, y: 5 }, end: { x: 5, y: 15 } },
  })
  const ann = nv.annotations[0] as VectorAnnotation
  expect(ann.polygons[0]?.outer.length).toBeGreaterThan(8)
  expect(ann.anchorMM?.[1]).toBeCloseTo(ann.polygons[0]?.outer[0]?.y as number)
})
