import { expect, test } from 'bun:test'
import NiiVue, { SLICE_TYPE } from '@/index'
import { makeSquareAnnotation } from '@/testing/annotationFixtures'

// The controller wiring of `nv.annotationsToSVG()`, which picks the plane(s)
// to export; the serializer itself is tested in annotationSvg.test.ts. In a
// view with no single slice plane on screen (render / multiplanar), every
// plane exports. Previously the controller fell back to
// `annotations[0].sliceType` and silently dropped shapes on other planes.
// No volume is loaded: the export reads only the annotations.

/** An instance holding one square annotation on each of the three planes. */
function threePlanes(): NiiVue {
  const nv = new NiiVue({ backend: 'webgl2' })
  nv.addAnnotation(
    makeSquareAnnotation('ax', 0, 10, { sliceType: SLICE_TYPE.AXIAL }),
  )
  nv.addAnnotation(
    makeSquareAnnotation('co', 0, 10, { sliceType: SLICE_TYPE.CORONAL }),
  )
  nv.addAnnotation(
    makeSquareAnnotation('sa', 0, 10, { sliceType: SLICE_TYPE.SAGITTAL }),
  )
  return nv
}

const paths = (svg: string | null) => svg?.match(/<path /g)?.length

test('multiplanar view exports every plane, not just the first annotation of the first plane', () => {
  const nv = threePlanes()
  nv.sliceType = SLICE_TYPE.MULTIPLANAR
  const svg = nv.annotationsToSVG()
  expect(svg).toContain('data-slice-plane="AXIAL"')
  expect(svg).toContain('data-slice-plane="CORONAL"')
  expect(svg).toContain('data-slice-plane="SAGITTAL"')
  expect(paths(svg)).toBe(3)
  // Panels are laid out left-to-right, so at least one is translated off zero.
  expect(svg).toMatch(/transform="translate\((?!0 0)/)
})

test('render view (no single slice plane) also exports every plane', () => {
  const nv = threePlanes()
  nv.sliceType = SLICE_TYPE.RENDER
  expect(paths(nv.annotationsToSVG())).toBe(3)
})

test('a single-slice view still restricts the export to that plane', () => {
  const nv = threePlanes()
  nv.sliceType = SLICE_TYPE.CORONAL
  const auto = nv.annotationsToSVG()
  // An explicit sliceType overrides the current view.
  const explicit = nv.annotationsToSVG(SLICE_TYPE.SAGITTAL)

  expect(auto).toContain('data-slice-plane="CORONAL"')
  expect(auto).not.toContain('data-slice-plane="AXIAL"')
  expect(paths(auto)).toBe(1)
  expect(explicit).toContain('data-slice-plane="SAGITTAL"')
  expect(paths(explicit)).toBe(1)
})

test('returns null when there are no annotations', () => {
  expect(new NiiVue({ backend: 'webgl2' }).annotationsToSVG()).toBeNull()
})
