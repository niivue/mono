import { expect, test } from 'bun:test'
import { mat4, vec4 } from 'gl-matrix'
import NiiVue, { SLICE_TYPE } from '@/index'
import { sliceTypeDim } from '@/NVConstants'
import type { VectorAnnotation } from '@/NVTypes'
import { makeAnnotation } from '@/testing/annotationFixtures'

// A volume placed by `tex2mm`, crosshair at `cross` (mm).
function tilted(tex2mm: mat4, cross = [0, 0, 0]): NiiVue {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.drawScene = () => {}
  nv.model.tex2mm = tex2mm
  nv.model.mm2tex = mat4.invert(mat4.create(), tex2mm)
  nv.model.scene2mm = () => new Float32Array(cross) as never
  return nv
}

// Tilted 30 degrees about x (texture = mm otherwise).
const turned = () => mat4.fromXRotation(mat4.create(), Math.PI / 6)

const ring = (
  id: string,
  anchorMM?: [number, number, number],
  sliceType: number = SLICE_TYPE.AXIAL,
  slicePosition = 0,
): VectorAnnotation =>
  makeAnnotation({
    id,
    sliceType,
    slicePosition,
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
  })

const texAt = (m: mat4, p: ArrayLike<number>) =>
  vec4.transformMat4(
    vec4.create(),
    vec4.fromValues(p[0] as number, p[1] as number, p[2] as number, 1),
    m,
  )

test('an annotation placed without an anchor is anchored on the tilted layer it is drawn on', () => {
  const ann = tilted(turned()).placeAnnotation(ring('a'))
  const [x, y, z] = ann.anchorMM as number[]
  expect([x, y]).toEqual([0, 10])
  // The layer through the origin rises tan(30 degrees) mm per mm of y.
  expect(z as number).toBeCloseTo(10 * Math.tan(Math.PI / 6), 4)
})

test('on each slice type of a scaled, shifted, tilted volume the anchor sits on the layer at slicePosition', () => {
  const tex2mm = mat4.fromTranslation(mat4.create(), [3, -4, 5])
  mat4.rotateX(tex2mm, tex2mm, 0.2)
  mat4.rotateZ(tex2mm, tex2mm, 0.3)
  mat4.scale(tex2mm, tex2mm, [120, 140, 90])
  const cross = [7, -9, 11]
  const nv = tilted(tex2mm, cross)
  const mm2tex = nv.model.mm2tex as mat4
  for (const sliceType of [
    SLICE_TYPE.AXIAL,
    SLICE_TYPE.CORONAL,
    SLICE_TYPE.SAGITTAL,
  ]) {
    const d = sliceTypeDim(sliceType)
    const anchor = nv.placeAnnotation(ring('a', undefined, sliceType, 20))
      .anchorMM as number[]
    // The slice at 20 mm through the crosshair cuts this texture layer.
    const slice = [...cross]
    slice[d] = 20
    expect(texAt(mm2tex, anchor)[d] as number).toBeCloseTo(
      texAt(mm2tex, slice)[d] as number,
      6,
    )
    // In-plane, the anchor is the outline's first point.
    const inPlane = anchor.filter((_, i) => i !== d)
    expect(inPlane[0] as number).toBeCloseTo(0, 6)
    expect(inPlane[1] as number).toBeCloseTo(10, 6)
  }
})

test('add and replace store what they are given; a given anchor is kept', () => {
  // As nv-ohif's SR import adds one: slicePosition from its own point, crosshair elsewhere.
  const nv = tilted(turned(), [0, 40, 0])
  nv.addAnnotation(ring('a'))
  nv.replaceAnnotations([], [ring('b')])
  expect(nv.annotations.map((a) => a.anchorMM)).toEqual([undefined, undefined])
  expect(nv.placeAnnotation(ring('c', [0, 10, 0])).anchorMM).toEqual([0, 10, 0])
  const given = ring('d', [0, 10, 0])
  expect(nv.placeAnnotation(given)).not.toBe(given) // always a copy
})

test('a shape given without polygons is outlined at its width, as a drawn one is', () => {
  const nv = tilted(turned())
  const shape = {
    type: 'line' as const,
    start: { x: 0, y: 5 },
    end: { x: 0, y: 15 },
  }
  const thin = nv.placeAnnotation({ ...ring('e'), polygons: [], shape })
  const wide = nv.placeAnnotation({
    ...ring('e'),
    polygons: [],
    shape: { ...shape, width: 6 },
  })
  const span = (a: VectorAnnotation) => {
    const xs = a.polygons[0]?.outer.map((p) => p.x) as number[]
    return Math.max(...xs) - Math.min(...xs)
  }
  expect(span(wide)).toBeGreaterThan(span(thin))
  expect(thin.anchorMM?.[1]).toBeCloseTo(
    thin.polygons[0]?.outer[0]?.y as number,
  )
  // Too small to draw: no outline.
  expect(
    nv.placeAnnotation({
      ...ring('e'),
      polygons: [],
      shape: { type: 'ellipse', start: { x: 1, y: 1 }, end: { x: 1.2, y: 1 } },
    }).polygons,
  ).toEqual([])
})

test('a probe is anchored at its end, as drawn', () => {
  const ann = tilted(turned()).placeAnnotation({
    ...ring('p'),
    shape: {
      type: 'measurePoint',
      start: { x: 2, y: 3 },
      end: { x: 2, y: 3 },
    },
  })
  expect(ann.anchorMM?.slice(0, 2)).toEqual([2, 3])
})
