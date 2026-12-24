import { vec3 } from 'gl-matrix'
import { SLICE_TYPE } from '@/NVConstants'
import type NiiVue from '@/NVControlBase'
import type { ViewHitTest } from '@/NVTypes'
import { screenSlicePick } from '@/view/NVSliceLayout'

/** Where a 2D tile shows its plane, in world mm. */
export type TileFootprint = {
  /** The tile's top-left corner on its plane. */
  corner: vec3
  /** mm one canvas pixel spans to the right and down the tile. */
  right: vec3
  down: vec3
  /** Tile size in canvas pixels. */
  width: number
  height: number
}

/**
 * Slice tile `tileIndex`'s footprint on its plane, from the projection it
 * cached on its last draw. Null for a render tile or before the first draw.
 */
export function tileFootprint(
  ctrl: NiiVue,
  tileIndex: number,
): TileFootprint | null {
  const tiles = ctrl.view?.screenSlices ?? []
  const tile = tiles[tileIndex]
  const ltwh = tile?.leftTopWidthHeight
  if (!tile || !ltwh || tile.axCorSag === SLICE_TYPE.RENDER) return null
  const hit: ViewHitTest = {
    tileIndex,
    isRender: false,
    sliceType: tile.axCorSag,
    normalizedX: 0,
    normalizedY: 0,
  }
  const [l, t, w, h] = ltwh
  const pick = (x: number, y: number) =>
    screenSlicePick(tiles, ctrl.model, x, y, hit)
  const corner = pick(l, t)
  const right = pick(l + w, t)
  const down = pick(l, t + h)
  if (!corner || !right || !down || w <= 0 || h <= 0) return null
  const step = (end: number[], px: number): vec3 =>
    vec3.scale(
      vec3.create(),
      vec3.subtract(vec3.create(), end as vec3, corner as vec3),
      1 / px,
    )
  return {
    corner: vec3.clone(corner as vec3),
    right: step(right, w),
    down: step(down, h),
    width: w,
    height: h,
  }
}
