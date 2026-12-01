import { mat4, vec3 } from 'gl-matrix'

/**
 * Maps world mm to the aligned space 2D tiles are drawn in when slices follow
 * the image grid. There, the voxel axes lie on X, Y and Z, so the world-aligned
 * 2D camera can draw every plane unchanged.
 */
export type SliceFrame = {
  toAligned: mat4
  toWorld: mat4
  /** The volume center, which the mapping does not move. */
  center: vec3
  /** Half the mm length of each voxel axis: the grid's half size when aligned. */
  halfSpan: vec3
}

// A unit cell with less volume than this is flat, give or take rounding
const FLAT = 1e-5

/**
 * The frame of a volume, or null if its grid is degenerate.
 *
 * Lengths along each voxel axis are kept, so voxels are rectangles of their
 * physical size and every slice lands in the same place. Without shear this is
 * a rotation, which also keeps angles and all other distances. With shear, it
 * straightens the grid: angles and diagonal distances on sheared planes are not
 * true on screen, so measure in world mm.
 *
 * @param tex2mm - volume texture fraction to world mm, on the RAS grid
 */
export function createSliceFrame(tex2mm: mat4): SliceFrame | null {
  const halfSpan = vec3.create()
  // Columns are the unit voxel axes
  const axes = mat4.create()
  for (let i = 0; i < 3; i++) {
    const edge = [0, 1, 2].map((r) => tex2mm[4 * i + r])
    const length = Math.hypot(...edge)
    halfSpan[i] = length / 2
    for (let r = 0; r < 3; r++) axes[4 * i + r] = edge[r] / length
  }
  // Negated so that NaN, from a zero-length edge, also fails
  if (!(Math.abs(mat4.determinant(axes)) > FLAT)) return null
  const center = vec3.transformMat4(vec3.create(), [0.5, 0.5, 0.5], tex2mm)
  const toWorld = mat4.fromTranslation(mat4.create(), center)
  mat4.multiply(toWorld, toWorld, axes)
  mat4.translate(toWorld, toWorld, vec3.negate(vec3.create(), center))
  const toAligned = mat4.create()
  if (!mat4.invert(toAligned, toWorld)) return null
  return { toAligned, toWorld, center, halfSpan }
}
