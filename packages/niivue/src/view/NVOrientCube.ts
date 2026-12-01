import { mat4 } from 'gl-matrix'
import { deg2rad } from '@/math/NVTransforms'
import type { SliceFrame } from '@/math/sliceFrame'
import { SLICE_TYPE } from '@/NVConstants'
import type NVModel from '@/NVModel'
import type { SliceTile } from './NVSliceLayout'
import { orientCubePosition, orientCubePosition2D } from './NVUILayout'

/**
 * The MVP of a tile's orientation cube, or null to draw none. For both
 * backends. Render and 2D tiles have separate switches; mosaic and global3d
 * tiles have no cube.
 */
export function orientCubeMvp(
  model: NVModel,
  tile: SliceTile,
  dpr: number,
  clipSpaceZeroToOne: boolean,
): mat4 | null {
  const ltwh = tile.leftTopWidthHeight
  if (
    !ltwh ||
    tile.space === 'global3d' ||
    tile.renderOrientation !== undefined ||
    tile.sliceMM !== undefined
  ) {
    return null
  }
  const { ui, scene } = model
  const isRender = tile.axCorSag === SLICE_TYPE.RENDER
  if (!(isRender ? ui.isOrientCubeVisible : ui.isOrientCube2DVisible)) {
    return null
  }
  const pos = isRender
    ? orientCubePosition(ltwh)
    : orientCubePosition2D(ltwh, dpr)
  if (!pos) return null
  const { x, y, sz } = pos
  const azimuth = isRender ? scene.azimuth : (tile.azimuth ?? 0)
  const elevation = isRender ? scene.elevation : (tile.elevation ?? 0)
  const mvp = mat4.create()
  const ortho = clipSpaceZeroToOne ? mat4.orthoZO : mat4.ortho
  ortho(mvp, 0, ltwh[2], 0, ltwh[3], -10 * sz, 10 * sz)
  mat4.translate(mvp, mvp, [x, y, 0])
  mat4.scale(mvp, mvp, [sz, sz, sz])
  // The slice's own clockwise turn
  if (!isRender) mat4.rotateZ(mvp, mvp, deg2rad(-(tile.clipRot ?? 0)))
  mat4.rotateX(mvp, mvp, deg2rad(270 - elevation))
  mat4.rotateZ(mvp, mvp, deg2rad(-azimuth))
  return tile.frame ? mat4.multiply(mvp, mvp, cubeFrame(tile.frame)) : mvp
}

/**
 * A frame's turn (and shear, so the cube distorts as the slice does) in the
 * cube's own space, whose y axis is world -y.
 */
function cubeFrame({ toAligned }: SliceFrame): mat4 {
  const out = mat4.create()
  for (let col = 0; col < 3; col++) {
    for (let row = 0; row < 3; row++) {
      const sign = (col === 1) === (row === 1) ? 1 : -1
      out[4 * col + row] = sign * toAligned[4 * col + row]
    }
  }
  return out
}
