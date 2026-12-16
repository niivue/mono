import { mat4, vec3 } from 'gl-matrix'
import { mmPerPixel2D } from '@/math/NVTransforms'
import { RING_RADIUS } from '@/mesh/compass'
import { SLICE_TYPE } from '@/NVConstants'
import type NVModel from '@/NVModel'
import { HIDDEN_ARM_ALPHA } from './NVCrosshair'
import { type SliceTile, tileAtZoom, tilePanUV } from './NVSliceLayout'

/** Tiles with a shorter side than this many CSS px get no compass. */
const MIN_TILE_SIDE = 120

/**
 * A compass to draw: its tile's rect (canvas px, y down) and its uniforms:
 * mat4 mvp; vec4 slice normal toward the camera, hidden opacity; vec4 studio light
 * in model space, w unused.
 */
export type SliceCompass = {
  rect: number[]
  uniforms: Float32Array<ArrayBuffer>
}

export const COMPASS_FLOATS = 24

/**
 * The compasses of a drawn frame, for both backends. All are the same size, set
 * by the smallest tile that shows one. Mosaic, global3d and custom tiles with
 * `sliceMM` have none.
 *
 * Each slice cuts through its compass's center. The 2D camera is orthographic,
 * so the depth of that center does not matter. The cut faces the camera only
 * when the slice does, which a tilted slice in world space does not.
 */
export function sliceCompasses(
  model: NVModel,
  tiles: readonly SliceTile[],
  dpr: number,
  clipSpaceZeroToOne: boolean,
): SliceCompass[] {
  const size = model.ui.sliceCompassSize
  if (!(size > 0)) return []
  // Sized on the unzoomed tile, so the compass does not grow as a tile grows with zoom.
  const sideOf = (tile: SliceTile) => {
    const r = tileAtZoom(tile, 1).leftTopWidthHeight
    return r ? Math.min(r[2], r[3]) : 0
  }
  const shown = tiles.filter(
    (tile) =>
      tile.axCorSag <= SLICE_TYPE.SAGITTAL &&
      tile.space !== 'global3d' &&
      tile.sliceMM === undefined &&
      sideOf(tile) >= MIN_TILE_SIDE * dpr,
  )
  const side = Math.min(...shown.map(sideOf))
  const diameter = Math.min(
    size * Math.min(Math.max(0.05 * side, 24 * dpr), 40 * dpr),
    side / 2,
  )
  // Room for the letters, and for shear
  const inset = 0.75 * diameter + 4 * dpr
  return shown.flatMap((tile) => {
    const { leftTopWidthHeight: rect, mvpMatrix, planeNormal, screen } = tile
    const inverse = mvpMatrix && mat4.invert(mat4.create(), mvpMatrix)
    if (!rect || !inverse || !planeNormal || !screen) return []
    const mmPerPixel = mmPerPixel2D(
      screen.mnMM,
      screen.mxMM,
      rect,
      tilePanUV(tile, model.scene.pan2Dxyzmm),
      tile.clipRot,
    )
    const radiusMM = (diameter / 2 / RING_RADIUS) * mmPerPixel
    const depthScale =
      0.3 / Math.hypot(mvpMatrix[2], mvpMatrix[6], mvpMatrix[10])
    const uniforms = new Float32Array(COMPASS_FLOATS)
    for (let col = 0; col < 3; col++) {
      uniforms[4 * col] = mvpMatrix[4 * col] * radiusMM
      uniforms[4 * col + 1] = mvpMatrix[4 * col + 1] * radiusMM
      // Its own depth range, as the slice's may be too thin for it
      uniforms[4 * col + 2] = mvpMatrix[4 * col + 2] * depthScale
    }
    uniforms[12] = 1 - (2 * inset) / rect[2]
    uniforms[13] = 1 - (2 * inset) / rect[3]
    uniforms[14] = clipSpaceZeroToOne ? 0.5 : 0
    uniforms[15] = 1
    const toCamera = vec3.fromValues(-inverse[8], -inverse[9], -inverse[10])
    vec3.normalize(toCamera, toCamera)
    const sign = vec3.dot(planeNormal, toCamera) < 0 ? -1 : 1
    uniforms.set(vec3.scale(vec3.create(), planeNormal, sign), 16)
    uniforms[19] = HIDDEN_ARM_ALPHA
    // The mesh studio light, 25 degrees above the viewer, in model space
    const up = vec3.fromValues(inverse[4], inverse[5], inverse[6])
    vec3.scale(up, vec3.normalize(up, up), 0.422618)
    const light = vec3.scaleAndAdd(up, up, toCamera, 0.906308)
    uniforms.set(vec3.normalize(light, light), 20)
    return [{ rect, uniforms }]
  })
}
