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
  // mm-to-voxel matrix.
  const m = mat4.create()
  const out = new Float32Array(nPoints * nFrame)
  if (!mat4.invert(m, affine.flat() as mat4)) return { values: out, nInside: 0 }
  let nInside = 0
  for (let p = 0, j = 0; p < nPoints; p++, j += 3) {
    const x = points[j]
    const y = points[j + 1]
    const z = points[j + 2]
    const fi = m[0] * x + m[1] * y + m[2] * z + m[3]
    const fj = m[4] * x + m[5] * y + m[6] * z + m[7]
    const fk = m[8] * x + m[9] * y + m[10] * z + m[11]
    // Negated test so NaN coordinates also read 0.
    if (
      !(
        fi >= 0 &&
        fj >= 0 &&
        fk >= 0 &&
        fi <= nx - 1 &&
        fj <= ny - 1 &&
        fk <= nz - 1
      )
    )
      continue
    nInside++
    const i0 = Math.floor(fi)
    const j0 = Math.floor(fj)
    const k0 = Math.floor(fk)
    // A point on a voxel plane has no neighbour past it, so the last plane
    // never reads outside the grid.
    const di = fi > i0 ? 1 : 0
    const dj = fj > j0 ? nx : 0
    const dk = fk > k0 ? nxy : 0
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
      out[f * nPoints + p] = -lo > hi ? lo : hi
    }
  }
  return { values: out, nInside }
}
