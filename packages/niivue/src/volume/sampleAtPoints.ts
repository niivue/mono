import { mat4 } from 'gl-matrix'

/**
 * Sample a volume at world-space (mm) points as 0.6 did for a voxel layer on a
 * mesh or tract: of the (up to) 8 voxels around a point, the value farthest
 * from zero, with its sign. Unlike blending, this keeps statistical peaks and
 * whole label values. Points outside the voxel grid read 0. The volume and
 * points must share a space: nothing is registered.
 *
 * @param dims - NIfTI `dims` (dims[1..3] are nx, ny, nz)
 * @param affine - row-major voxel-to-mm matrix (`hdr.affine`)
 * @param values - voxel values, x fastest; frames follow one another
 * @param points - x, y, z triples in mm
 * @param nFrame - frames to sample, from the first
 * @returns frame-major samples (nPoints * nFrame), and how many points fell
 *   inside the grid
 */
export function sampleVolumeAtPoints(
  dims: ArrayLike<number>,
  affine: number[][],
  values: ArrayLike<number>,
  points: ArrayLike<number>,
  nFrame = 1,
): { values: Float32Array; nInside: number } {
  const nx = dims[1]
  const ny = dims[2]
  const nz = dims[3]
  const nxy = nx * ny
  const nVox = nxy * nz
  const nPoints = points.length / 3
  // Read as column-major, the row-major flat affine is its transpose, and the
  // inverse of a transpose is the transposed inverse: m is the row-major
  // mm-to-voxel matrix. Float64: a float32 inverse (1/3 rounded up) moves a
  // voxel center off its plane, onto a neighbour or past the last plane.
  const m = new Float64Array(16)
  const out = new Float32Array(nPoints * nFrame)
  if (!mat4.invert(m as unknown as mat4, affine.flat() as mat4))
    return { values: out, nInside: 0 }
  // Roundoff of float32 points, in voxels along i, j and k: it grows with the
  // distance from the origin. Under a half, so a midpoint has both neighbours.
  const size = [nx, ny, nz, 1]
  const reach = affine
    .slice(0, 3)
    .map((row) => row.reduce((sum, v, c) => sum + Math.abs(v * size[c]), 0))
  const [ei, ej, ek] = [0, 4, 8].map((r) => {
    const voxels = reach.reduce((sum, v, c) => sum + v * Math.abs(m[r + c]), 0)
    return Math.min(0.25, Math.max(1e-4, voxels * 2 ** -22))
  })
  let nInside = 0
  for (let p = 0, j = 0; p < nPoints; p++, j += 3) {
    const x = points[j]
    const y = points[j + 1]
    const z = points[j + 2]
    const fi = m[0] * x + m[1] * y + m[2] * z + m[3]
    const fj = m[4] * x + m[5] * y + m[6] * z + m[7]
    const fk = m[8] * x + m[9] * y + m[10] * z + m[11]
    // Negated test so NaN coordinates also read 0. Roundoff leaves a point on
    // a voxel plane (a voxel center, a marching-cubes vertex of this grid) a
    // hair off it: within that roundoff it is on the plane, so it neither reads a
    // neighbour nor falls past the last plane.
    if (
      !(
        fi >= -ei &&
        fj >= -ej &&
        fk >= -ek &&
        fi <= nx - 1 + ei &&
        fj <= ny - 1 + ej &&
        fk <= nz - 1 + ek
      )
    )
      continue
    nInside++
    const i0 = Math.floor(fi + ei)
    const j0 = Math.floor(fj + ej)
    const k0 = Math.floor(fk + ek)
    // A point on a voxel plane has no neighbour past it, so the last plane
    // never reads outside the grid.
    const di = fi - i0 > ei ? 1 : 0
    const dj = fj - j0 > ej ? nx : 0
    const dk = fk - k0 > ek ? nxy : 0
    for (let f = 0, v = i0 + j0 * nx + k0 * nxy; f < nFrame; f++, v += nVox) {
      const a = values[v]
      const b = values[v + di]
      const c = values[v + dj]
      const d = values[v + dj + di]
      const e = values[v + dk]
      const g = values[v + dk + di]
      const h = values[v + dk + dj]
      const l = values[v + dk + dj + di]
      const hi = Math.max(a, b, c, d, e, g, h, l)
      const lo = Math.min(a, b, c, d, e, g, h, l)
      // Any NaN neighbour makes both, so best, NaN.
      const best = -lo > hi ? lo : hi
      out[f * nPoints + p] = Number.isNaN(best)
        ? farthestFromZeroSkippingNaN(a, b, c, d, e, g, h, l)
        : best
    }
  }
  return { values: out, nInside }
}

/** A NaN neighbour (outside an SPM mask, say) must not hide the others; all
 * NaN reads 0, as outside the grid. Off the hot path: only when one is NaN. */
function farthestFromZeroSkippingNaN(...vals: number[]): number {
  let hi = -Infinity
  let lo = Infinity
  for (const v of vals) {
    if (v > hi) hi = v
    if (v < lo) lo = v
  }
  return hi < lo ? 0 : -lo > hi ? lo : hi
}
