import { mat4, vec3 } from 'gl-matrix'

/**
 * Maps world mm to the aligned space a 2D tile is drawn in when slices follow
 * the image grid. There, the tile's voxel plane lies on the matching standard
 * plane, so the world-aligned 2D camera can draw it unchanged.
 */
export type SliceFrame = {
  toAligned: mat4
  toWorld: mat4
  /** The volume center, which the mapping does not move. */
  center: vec3
  /**
   * Half the size in aligned X, Y and Z, about `center`. The in-plane values
   * bound every slice.
   */
  halfSpan: vec3
}

// [horizontal, vertical, depth] axis of the axial, coronal and sagittal planes
const PLANE_AXES = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 2, 0],
] as const

// Edges this close to parallel (sine of the angle) make a degenerate grid
const FLAT = 1e-5

/**
 * The frame of one slice plane, or null if the grid is degenerate.
 *
 * Distances and angles within a slice are kept. The view projects along the
 * depth voxel axis `c`, not the plane normal `n`: S = I - t n' / (n.c), where
 * t is the in-plane part of c. So every slice lands in the same place, and one
 * matrix serves them all. Without shear t is 0 and the mapping is rigid. With
 * shear, only geometry off the slice is sheared.
 *
 * A sheared plane stays a parallelogram. Its `stackAxis` edge is kept upright
 * (or level, if that edge is horizontal); a plane without that axis keeps its
 * vertical edge upright.
 *
 * @param tex2mm - volume texture fraction to world mm, on the RAS grid
 * @param plane - 0 axial, 1 coronal, 2 sagittal
 * @param stackAxis - the RAS axis that the stored slices step along
 */
export function createSliceFrame(
  tex2mm: mat4,
  plane: number,
  stackAxis: number,
): SliceFrame | null {
  const axes = PLANE_AXES[plane]
  if (!axes) return null
  const [h, v, d] = axes
  const edges = [0, 4, 8].map((i) =>
    vec3.fromValues(tex2mm[i], tex2mm[i + 1], tex2mm[i + 2]),
  )
  const [kept, other] = stackAxis === h ? [h, v] : [v, h]
  const rows: vec3[] = []
  rows[kept] = vec3.normalize(vec3.create(), edges[kept])
  const skew = vec3.dot(edges[other], rows[kept])
  rows[other] = vec3.scaleAndAdd(vec3.create(), edges[other], rows[kept], -skew)
  // Rounding leaves a tiny remainder when the edges are parallel. The test is
  // negated so that NaN also fails.
  if (!(vec3.length(rows[other]) > FLAT * vec3.length(edges[other]))) {
    return null
  }
  vec3.normalize(rows[other], rows[other])
  const normal = vec3.cross(vec3.create(), rows[h], rows[v])
  // (X, Z, Y) is an odd permutation: flip it to keep the frame right-handed
  if (plane === 1) vec3.negate(normal, normal)
  rows[d] = normal

  // A row of toAligned is a row of R S = R - (R t) n' / (n.c)
  const depth = vec3.dot(normal, edges[d])
  if (!(Math.abs(depth) > FLAT * vec3.length(edges[d]))) return null
  const linear = mat4.create()
  for (let r = 0; r < 3; r++) {
    const slide = r === d ? 0 : vec3.dot(rows[r], edges[d]) / depth
    for (let c = 0; c < 3; c++)
      linear[4 * c + r] = rows[r][c] - slide * normal[c]
  }
  const center = vec3.transformMat4(vec3.create(), [0.5, 0.5, 0.5], tex2mm)
  const toAligned = mat4.fromTranslation(mat4.create(), center)
  mat4.multiply(toAligned, toAligned, linear)
  mat4.translate(toAligned, toAligned, vec3.negate(vec3.create(), center))
  const toWorld = mat4.create()
  if (
    !Array.from(toAligned).every(Number.isFinite) ||
    !mat4.invert(toWorld, toAligned)
  ) {
    return null
  }
  const halfSpan = vec3.create()
  for (const axis of [h, v]) {
    halfSpan[axis] =
      (Math.abs(vec3.dot(edges[h], rows[axis])) +
        Math.abs(vec3.dot(edges[v], rows[axis]))) /
      2
  }
  halfSpan[d] = Math.abs(depth) / 2
  return { toAligned, toWorld, center, halfSpan }
}

/**
 * Half-size of the box that fits several planes at one scale. Sheared planes
 * can need different lengths along a shared axis: each axis takes the longest,
 * so the shorter tiles are padded rather than stretched. An axis in none of
 * the planes takes its depth.
 */
export function commonHalfSpan(
  frames: readonly SliceFrame[],
  planes: readonly number[],
): vec3 {
  const out = vec3.create()
  const depth = vec3.create()
  frames.forEach((frame, i) => {
    const [h, v, d] = PLANE_AXES[planes[i]]
    for (const axis of [h, v])
      out[axis] = Math.max(out[axis], frame.halfSpan[axis])
    depth[d] = Math.max(depth[d], frame.halfSpan[d])
  })
  for (let i = 0; i < 3; i++) if (out[i] === 0) out[i] = depth[i]
  return out
}
