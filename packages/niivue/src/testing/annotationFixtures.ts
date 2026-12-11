import { SLICE_TYPE } from '@/NVConstants'
import type {
  AnnotationPoint,
  AnnotationStyle,
  VectorAnnotation,
} from '@/NVTypes'

export const DEFAULT_ANNOTATION_STYLE: AnnotationStyle = {
  fillColor: [1, 0, 0, 0.3],
  strokeColor: [1, 0, 0, 1],
  strokeWidth: 2,
}

/** CCW square ring spanning `[min, max]` on both axes. */
export function squareRing(min = 0, max = 10): AnnotationPoint[] {
  return [
    { x: min, y: min },
    { x: max, y: min },
    { x: max, y: max },
    { x: min, y: max },
  ]
}

/** CCW axis-aligned rectangle ring starting at `(x, y)` of size `(w, h)`. */
export function rectRing(
  x: number,
  y: number,
  w: number,
  h = w,
): AnnotationPoint[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
}

/** Default axial square annotation with optional field overrides. */
export function makeAnnotation(
  overrides: Partial<VectorAnnotation> = {},
): VectorAnnotation {
  return {
    id: 'a1',
    label: 1,
    group: 'g',
    sliceType: SLICE_TYPE.AXIAL,
    slicePosition: 0,
    polygons: [{ outer: squareRing(0, 10), holes: [] }],
    style: { ...DEFAULT_ANNOTATION_STYLE },
    ...overrides,
  }
}

/** Square annotation spanning `[min, max]` with id and optional overrides. */
export function makeSquareAnnotation(
  id: string,
  min = 0,
  max = 10,
  overrides: Partial<VectorAnnotation> = {},
): VectorAnnotation {
  return makeAnnotation({
    id,
    polygons: [{ outer: squareRing(min, max), holes: [] }],
    ...overrides,
  })
}
