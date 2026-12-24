import { log } from '@/logger'
import { IN_PLANE_AXES, PEN_SHAPE, SLICE_TYPE } from '@/NVConstants'
import { decodeRLE } from './rle'

interface DrawPenBaseParams {
  penValue: number
  drawBitmap: Uint8Array
  dims: number[]
  penSize: number
  penShape?: PEN_SHAPE
  penAxCorSag: number
  penOverwrites?: boolean
  // NIfTI-style [_, mmX, mmY, mmZ] (RAS) for PEN_SHAPE.SPHERE; default 1 mm.
  pixDims?: readonly number[]
}

export interface DrawPointParams extends DrawPenBaseParams {
  x: number
  y: number
  z: number
}

export interface DrawLineParams extends DrawPenBaseParams {
  ptA: number[]
  ptB: number[]
}

interface FloodFillSectionParams {
  img2D: Uint8Array
  dims2D: readonly number[]
  minPt: readonly number[]
  maxPt: readonly number[]
}

export interface DrawPenFilledParams {
  penFillPts: number[][]
  penAxCorSag: number
  drawBitmap: Uint8Array
  dims: number[]
  penValue: number
  fillOverwrites: boolean
  currentUndoBitmap: Uint8Array | null
}

export interface DrawPenFilledResult {
  drawBitmap: Uint8Array
  success: boolean
}

export function voxelIndex(
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
): number {
  return x + y * dx + z * dx * dy
}

export function clampToDimension(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max - 1)
}

export interface DrawSphereParams {
  x: number
  y: number
  z: number
  // Voxels: one number is an isotropic radius (floored); a triple gives per-axis
  // radii (an ellipsoid in voxels, i.e. a ball in mm on anisotropic voxels; 0 on
  // an axis flattens it to a disc in that plane).
  radius: number | readonly number[]
  penValue: number
  drawBitmap: Uint8Array
  dims: number[] // NIfTI-style [ndim, dimX, dimY, dimZ]
  penOverwrites: boolean
}

// Fill bitmap[start..end] (inclusive) with v; skip non-zero voxels when `keep`.
function fillRun(
  bmp: Uint8Array,
  start: number,
  end: number,
  v: number,
  keep: boolean,
): void {
  if (!keep) {
    bmp.fill(v, start, end + 1)
    return
  }
  for (let i = start; i <= end; i++) if (bmp[i] === 0) bmp[i] = v
}

/**
 * Paint a solid voxel ball centred at integer voxel (x,y,z). Unlike `drawPoint`
 * (a disk on a 2D slice plane), this is a true 3D brush: the ball pen
 * (`PEN_SHAPE.SPHERE`), sphere/circle fills, and drawing directly on a 3D render
 * (e.g. exploded blocks), where there is no slice plane. Radius 0 paints a
 * single voxel. Honors `penOverwrites` (skip non-zero voxels when false and not
 * erasing). Walks x-runs clipped to the volume, so no per-voxel bounds test.
 */
export function drawSphere(params: DrawSphereParams): void {
  const { x, y, z, radius, penValue, drawBitmap } = params
  const dx = params.dims[1]
  const dy = params.dims[2]
  const dz = params.dims[3]
  const r = typeof radius === 'number' ? Math.max(0, Math.floor(radius)) : 0
  const [rx, ry, rz] = typeof radius === 'number' ? [r, r, r] : radius
  const keep = params.penOverwrites === false && penValue !== 0
  const iy = Math.floor(ry)
  const iz = Math.floor(rz)
  const z1 = Math.min(dz - 1, z + iz)
  const y0 = Math.max(0, y - iy)
  const y1 = Math.min(dy - 1, y + iy)
  for (let vz = Math.max(0, z - iz); vz <= z1; vz++) {
    const tz = rz > 0 ? ((vz - z) / rz) ** 2 : 0
    for (let vy = y0; vy <= y1; vy++) {
      const rest = 1 - tz - (ry > 0 ? ((vy - y) / ry) ** 2 : 0)
      // 1e-9: keep on-surface voxels that rounding puts a hair outside, e.g.
      // (0,3,4) at radius 5 gives rest = -5.6e-17.
      if (rest < -1e-9) continue
      const hx = Math.floor(rx * Math.sqrt(Math.max(0, rest)) + 1e-9)
      const x0 = Math.max(0, x - hx)
      const x1 = Math.min(dx - 1, x + hx)
      if (x0 > x1) continue
      const row = (vy + vz * dy) * dx
      fillRun(drawBitmap, row + x0, row + x1, penValue, keep)
    }
  }
}

export interface DrawShapeFillParams {
  shape: PEN_SHAPE
  // Voxel coordinates (RAS). Circle/sphere: a = centre, b = a point on the
  // edge. Rectangle: opposite corners, in the plane through a.
  a: ArrayLike<number>
  b: ArrayLike<number>
  // Plane of a circle or rectangle (PEN_SLICE_TYPE, else axial); ignored by a sphere.
  sliceType: number
  penValue: number
  drawBitmap: Uint8Array
  dims: number[] // NIfTI-style [ndim, dimX, dimY, dimZ]
  pixDims: readonly number[] // NIfTI-style [_, mmX, mmY, mmZ], RAS
  penOverwrites: boolean
}

/**
 * Fill a circle (slice plane), rectangle (slice plane) or sphere. Radii are
 * measured in mm, so circles and spheres stay round on anisotropic voxels.
 * Returns the largest per-axis voxel radius (the dirty-box margin around `a`).
 */
export function drawShapeFill(p: DrawShapeFillParams): number {
  const a = [Math.round(p.a[0]), Math.round(p.a[1]), Math.round(p.a[2])]
  // axial -> z, coronal -> y, sagittal -> x; multiplanar or render -> axial
  const normal = p.sliceType >= 0 && p.sliceType <= 2 ? 2 - p.sliceType : 2
  if (p.shape === PEN_SHAPE.RECTANGLE) {
    const lo = [0, 0, 0]
    const hi = [0, 0, 0]
    for (let i = 0; i < 3; i++) {
      const b = i === normal ? a[i] : Math.round(p.b[i])
      lo[i] = Math.max(0, Math.min(a[i], b))
      hi[i] = Math.min(p.dims[i + 1] - 1, Math.max(a[i], b))
    }
    const dx = p.dims[1]
    const dy = p.dims[2]
    const keep = p.penOverwrites === false && p.penValue !== 0
    if (lo[0] > hi[0]) return 0
    for (let z = lo[2]; z <= hi[2]; z++) {
      for (let y = lo[1]; y <= hi[1]; y++) {
        const row = (y + z * dy) * dx
        fillRun(p.drawBitmap, row + lo[0], row + hi[0], p.penValue, keep)
      }
    }
    return 0
  }
  const isCircle = p.shape === PEN_SHAPE.CIRCLE
  let r2 = 0
  for (let i = 0; i < 3; i++) {
    if (isCircle && i === normal) continue
    r2 += ((p.b[i] - p.a[i]) * p.pixDims[i + 1]) ** 2
  }
  const rMm = Math.sqrt(r2)
  const radius = [0, 1, 2].map((i) =>
    isCircle && i === normal ? 0 : rMm / p.pixDims[i + 1],
  )
  drawSphere({
    x: a[0],
    y: a[1],
    z: a[2],
    radius,
    penValue: p.penValue,
    drawBitmap: p.drawBitmap,
    dims: p.dims,
    penOverwrites: p.penOverwrites,
  })
  return Math.max(...radius)
}

export interface FloodFill3DParams {
  seed: readonly [number, number, number]
  drawBitmap: Uint8Array
  dims: number[] // NIfTI-style [ndim, dimX, dimY, dimZ]
  penValue: number
  // Returns true for a voxel that belongs to the region being filled (e.g. its
  // source intensity is above the visible-tissue threshold). The seed must pass
  // it too or nothing is filled.
  keep: (x: number, y: number, z: number) => boolean
  // When false, do not repaint already-nonzero draw voxels (unless erasing).
  fillOverwrites: boolean
  // Safety cap so a fill over a huge connected region can't run unbounded.
  maxVoxels?: number
  // When set, confine the grow to a single slice (2D-connected).
  restrictToSlice?: { axis: number; index: number }
}

export interface FloodFill3DResult {
  filled: number
  min: [number, number, number]
  max: [number, number, number]
  hitCap: boolean
}

// Marks voxel `vi` visited and pushes (x, y, z) if new. A module-level helper:
// a closure slowed warm fills in Chromium, an unrolled body slowed first fills.
function pushVoxel(
  visited: Uint32Array,
  stack: Uint16Array | Uint32Array,
  top: number,
  vi: number,
  x: number,
  y: number,
  z: number,
): number {
  // Not `vi >>> 5`: that wraps past 2^32 voxels. Exact while vi < 2^37.
  const w = (vi / 32) >>> 0
  const b = 1 << (vi & 31)
  if ((visited[w] & b) !== 0) return top
  visited[w] |= b
  stack[top] = x
  stack[top + 1] = y
  stack[top + 2] = z
  return top + 3
}

// Separate from floodFill3D: sharing a function with the setup made WebKit's
// warm fill ~2x slower.
function growRegion(
  params: FloodFill3DParams,
  sx: number,
  sy: number,
  sz: number,
  vs: number[],
  nVisited: number,
): FloodFill3DResult {
  const { drawBitmap, dims, penValue, keep, fillOverwrites } = params
  const dx = dims[1]
  const dy = dims[2]
  const dz = dims[3]
  const dxy = dx * dy
  const cap = params.maxVoxels ?? dxy * dz
  const [vx, vy, vz] = vs
  const skipOverwrite = fillOverwrites === false && penValue !== 0
  // Visited marks prevent re-enqueuing; separate from the draw bitmap so an
  // eraser fill (penValue 0) still terminates. 1 bit per voxel.
  const visited = new Uint32Array(Math.ceil(nVisited / 32))
  const useU16 = dx <= 65535 && dy <= 65535 && dz <= 65535
  let stack: Uint16Array | Uint32Array = useU16
    ? new Uint16Array(4096 * 3)
    : new Uint32Array(4096 * 3)
  let top = pushVoxel(
    visited,
    stack,
    0,
    sx * vx + sy * vy + sz * vz,
    sx,
    sy,
    sz,
  )
  let filled = 0
  let hitCap = false
  let min0 = sx
  let min1 = sy
  let min2 = sz
  let max0 = sx
  let max1 = sy
  let max2 = sz
  while (top > 0) {
    const z = stack[--top]
    const y = stack[--top]
    const x = stack[--top]
    if (!keep(x, y, z)) continue
    const flat = x + y * dx + z * dxy
    if (!(skipOverwrite && drawBitmap[flat] !== 0)) {
      // Check the cap before painting so exhausting the region exactly at the
      // cap is a clean finish, not a spurious early stop.
      if (filled >= cap) {
        hitCap = true
        break
      }
      drawBitmap[flat] = penValue
      filled++
      if (x < min0) min0 = x
      if (y < min1) min1 = y
      if (z < min2) min2 = z
      if (x > max0) max0 = x
      if (y > max1) max1 = y
      if (z > max2) max2 = z
    }
    if (top + 18 > stack.length) {
      const next = useU16
        ? new Uint16Array(stack.length * 2)
        : new Uint32Array(stack.length * 2)
      next.set(stack)
      stack = next
    }
    const vi = x * vx + y * vy + z * vz
    if (x + 1 < dx) top = pushVoxel(visited, stack, top, vi + vx, x + 1, y, z)
    if (x > 0) top = pushVoxel(visited, stack, top, vi - vx, x - 1, y, z)
    if (y + 1 < dy) top = pushVoxel(visited, stack, top, vi + vy, x, y + 1, z)
    if (y > 0) top = pushVoxel(visited, stack, top, vi - vy, x, y - 1, z)
    if (z + 1 < dz) top = pushVoxel(visited, stack, top, vi + vz, x, y, z + 1)
    if (z > 0) top = pushVoxel(visited, stack, top, vi - vz, x, y, z - 1)
  }
  return { filled, min: [min0, min1, min2], max: [max0, max1, max2], hitCap }
}

/**
 * 3D region-grow flood fill for drawing on exploded blocks (or one slice with
 * `restrictToSlice`).
 * Seeded at `seed`, grows over 6-connected voxels for which `keep` is true and
 * paints them `penValue`. Honors `fillOverwrites` (skip already-painted voxels
 * when false and not erasing) and stops at `maxVoxels`. Returns the painted-voxel
 * count and inclusive AABB (for the incremental drawing flush); `filled` is 0 and
 * the AABB collapses to the seed when the seed itself fails `keep`.
 */
export function floodFill3D(params: FloodFill3DParams): FloodFill3DResult {
  const { seed, dims } = params
  const sx = Math.round(seed[0])
  const sy = Math.round(seed[1])
  const sz = Math.round(seed[2])
  const slice = params.restrictToSlice
  if (
    sx < 0 ||
    sy < 0 ||
    sz < 0 ||
    sx >= dims[1] ||
    sy >= dims[2] ||
    sz >= dims[3] ||
    (slice && [sx, sy, sz][slice.axis] !== slice.index) ||
    !params.keep(sx, sy, sz)
  ) {
    return { filled: 0, min: [sx, sy, sz], max: [sx, sy, sz], hitCap: false }
  }
  // Visited strides. A pinned slice gets stride 0 on its axis: the bitset
  // covers one plane, and both off-plane neighbors alias the (visited)
  // current voxel, so the grow stays 4-connected in plane.
  const vs = [0, 0, 0]
  let nVisited = 1
  for (let a = 0; a < 3; a++) {
    if (slice && a === slice.axis) continue
    vs[a] = nVisited
    nVisited *= dims[a + 1]
  }
  return growRegion(params, sx, sy, sz, vs, nVisited)
}

/**
 * Paint bucket: fill the voxels connected to `seed` (6-connected; 4 in a
 * plane) that share its label with `penValue`. An empty seed fills up to any
 * label; a labelled seed recolours that label's region. `plane` (0=x, 1=y,
 * 2=z) keeps the fill in the seed's slice on that axis. Scanline fill: each
 * dequeued voxel paints its whole x-run, then queues one voxel per target run
 * in the neighbouring rows. The FIFO holds flat indices and doubles when
 * full; painting marks a voxel done (target !== penValue), so no visited
 * array. No cap: the drawing is already that size.
 */
export function bucketFill(
  drawBitmap: Uint8Array,
  dims: ArrayLike<number>, // NIfTI-style [ndim, dimX, dimY, dimZ]
  seed: readonly [number, number, number],
  penValue: number,
  plane = -1,
): FloodFill3DResult {
  const dx = dims[1]
  const dxy = dx * dims[2]
  const [sx, sy, sz] = seed
  const min: [number, number, number] = [sx, sy, sz]
  const max: [number, number, number] = [sx, sy, sz]
  const done = { filled: 0, min, max, hitCap: false }
  const lo = [0, 0, 0]
  const hi = [dx - 1, dims[2] - 1, dims[3] - 1]
  for (let i = 0; i < 3; i++)
    if (seed[i] < lo[i] || seed[i] > hi[i]) return done
  if (plane >= 0) lo[plane] = hi[plane] = seed[plane]
  const bm = drawBitmap
  const pen = penValue & 0xff
  const target = bm[sx + sy * dx + sz * dxy]
  if (target === pen) return done
  // 4-byte word view to skip homogeneous target / penValue spans on aligned bitmaps.
  const u32 =
    (bm.byteOffset & 3) === 0
      ? new Uint32Array(bm.buffer, bm.byteOffset, bm.byteLength >>> 2)
      : null
  const t32 = (target * 0x01010101) >>> 0
  const p32 = (pen * 0x01010101) >>> 0
  let queue = new Uint32Array(1024)
  let mask = queue.length - 1
  let head = 0
  let count = 0
  const push = (i: number): void => {
    if (count > mask) {
      const grown = new Uint32Array(queue.length * 2)
      grown.set(queue.subarray(head))
      grown.set(queue.subarray(0, head), queue.length - head)
      queue = grown
      mask = queue.length - 1
      head = 0
    }
    queue[(head + count++) & mask] = i
  }
  // Queue the first voxel of each target run in a neighbouring row's span.
  const scan = u32
    ? (from: number, to: number): void => {
        let i = from
        while (i <= to) {
          while (i <= to && bm[i] !== target) {
            if ((i & 3) === 0) {
              while (i + 3 <= to && u32[i >>> 2] === p32) i += 4
              if (i > to || bm[i] === target) break
            }
            i++
          }
          if (i > to) break
          push(i)
          i++
          while (i <= to && bm[i] === target) {
            if ((i & 3) === 0) {
              while (i + 3 <= to && u32[i >>> 2] === t32) i += 4
              if (i > to || bm[i] !== target) break
            }
            i++
          }
        }
      }
    : (from: number, to: number): void => {
        let inRun = false
        for (let i = from; i <= to; i++) {
          if (bm[i] !== target) inRun = false
          else if (!inRun) {
            inRun = true
            push(i)
          }
        }
      }
  const [loX, loY, loZ] = lo
  const [hiX, hiY, hiZ] = hi
  push(sx + sy * dx + sz * dxy)
  let filled = 0
  while (count > 0) {
    const f = queue[head]
    head = (head + 1) & mask
    count--
    if (bm[f] !== target) continue
    const z = Math.floor(f / dxy)
    const zOff = z * dxy
    const y = Math.floor((f - zOff) / dx)
    const row = zOff + y * dx
    let li = f
    let ri = f
    const minI = row + loX
    const maxI = row + hiX
    if (u32) {
      while (li > minI && bm[li - 1] === target) {
        if ((li & 3) === 0) {
          while (li - 4 >= minI && u32[(li - 4) >>> 2] === t32) li -= 4
          if (li <= minI || bm[li - 1] !== target) break
        }
        li--
      }
      while (ri < maxI && bm[ri + 1] === target) {
        if (((ri + 1) & 3) === 0) {
          while (ri + 4 <= maxI && u32[(ri + 1) >>> 2] === t32) ri += 4
          if (ri >= maxI || bm[ri + 1] !== target) break
        }
        ri++
      }
    } else {
      while (li > minI && bm[li - 1] === target) li--
      while (ri < maxI && bm[ri + 1] === target) ri++
    }
    const l = li - row
    const r = ri - row
    bm.fill(pen, li, ri + 1)
    filled += r - l + 1
    if (l < min[0]) min[0] = l
    if (r > max[0]) max[0] = r
    if (y < min[1]) min[1] = y
    if (y > max[1]) max[1] = y
    if (z < min[2]) min[2] = z
    if (z > max[2]) max[2] = z
    if (y > loY) scan(row - dx + l, row - dx + r)
    if (y < hiY) scan(row + dx + l, row + dx + r)
    if (z > loZ) scan(row - dxy + l, row - dxy + r)
    if (z < hiZ) scan(row + dxy + l, row + dxy + r)
  }
  done.filled = filled
  return done
}

export interface MagicWand3DParams {
  seed: readonly [number, number, number]
  drawBitmap: Uint8Array
  dims: number[] // NIfTI-style [ndim, dimX, dimY, dimZ]
  penValue: number
  // Source intensity lookup (RAS voxel order), e.g. from getImageDataRAS.
  sample: (x: number, y: number, z: number) => number
  // Absolute intensity distance from the seed voxel's value; a voxel joins the
  // region when |sample(v) - sample(seed)| <= tolerance.
  tolerance: number
  fillOverwrites: boolean
  maxVoxels?: number
  // When set, confine the region to a single slice: the given axis (0=x, 1=y,
  // 2=z) is pinned to `index`, so the flood cannot leave that plane and the grow
  // is 2D-connected. Omit for a full 3D grow (the default).
  restrictToSlice?: { axis: number; index: number }
}

/**
 * Click-to-segment ("magic wand") for voxel volumes. Grows a 6-connected region
 * out from `seed` over voxels whose source intensity is within `tolerance` of the
 * seed voxel's value, painting them `penValue` in the drawing bitmap. Thin wrapper
 * over {@link floodFill3D} — the connectivity, overwrite, cap, and AABB semantics
 * are identical; only the membership test differs (seed-relative intensity band vs
 * a fixed threshold). With `restrictToSlice` the grow is confined to one plane
 * (2D); otherwise it grows through the whole connected structure (3D). Returns
 * `filled: 0` when the seed is out of bounds.
 */
export function magicWand3D(params: MagicWand3DParams): FloodFill3DResult {
  const dx = params.dims[1]
  const dy = params.dims[2]
  const dz = params.dims[3]
  const sx = Math.round(params.seed[0])
  const sy = Math.round(params.seed[1])
  const sz = Math.round(params.seed[2])
  if (sx < 0 || sy < 0 || sz < 0 || sx >= dx || sy >= dy || sz >= dz) {
    return { filled: 0, min: [sx, sy, sz], max: [sx, sy, sz], hitCap: false }
  }
  const seedValue = params.sample(sx, sy, sz)
  const tol = Math.max(0, params.tolerance)
  return floodFill3D({
    seed: [sx, sy, sz],
    drawBitmap: params.drawBitmap,
    dims: params.dims,
    penValue: params.penValue,
    fillOverwrites: params.fillOverwrites,
    maxVoxels: params.maxVoxels,
    restrictToSlice: params.restrictToSlice,
    keep: (x, y, z) => Math.abs(params.sample(x, y, z) - seedValue) <= tol,
  })
}

export function drawPoint(params: DrawPointParams): void {
  const {
    x: inputX,
    y: inputY,
    z: inputZ,
    penValue,
    drawBitmap,
    dims,
    penSize,
    penShape = PEN_SHAPE.RECTANGLE,
    penAxCorSag,
    penOverwrites,
  } = params
  const skip = penOverwrites === false && penValue !== 0

  const dx = dims[1]
  const dy = dims[2]
  const dz = dims[3]

  const x = clampToDimension(inputX, dx)
  const y = clampToDimension(inputY, dy)
  const z = clampToDimension(inputZ, dz)

  if (penShape === PEN_SHAPE.SPHERE) {
    // Diameter: penSize voxels along the finest axis, so the ball is round in mm.
    const [, sx = 1, sy = 1, sz = 1] = params.pixDims ?? []
    const r = (penSize * Math.min(sx, sy, sz)) / 2
    drawSphere({
      x,
      y,
      z,
      radius: [r / sx, r / sy, r / sz],
      penValue,
      drawBitmap,
      dims,
      penOverwrites: penOverwrites !== false,
    })
    return
  }

  const idx = voxelIndex(x, y, z, dx, dy)
  const isPlanar =
    penAxCorSag === SLICE_TYPE.AXIAL ||
    penAxCorSag === SLICE_TYPE.CORONAL ||
    penAxCorSag === SLICE_TYPE.SAGITTAL
  if (!skip || drawBitmap[idx] === 0) {
    drawBitmap[idx] = penValue
  }

  if (penSize > 1 && isPlanar) {
    const halfPenSize = Math.floor(penSize / 2)
    // Circle brush: keep voxels whose centre lies within penSize / 2 of the
    // pen centre. `>` (not `>=`) so even sizes keep their on-axis extremes.
    const radiusSq = (penSize / 2) ** 2
    const isCircle = penShape === PEN_SHAPE.CIRCLE
    // In-plane axes (centre, extent, stride) of the slice. Offsets past the
    // slice would only land on edge voxels already painted, so the loops are
    // bounded to it: a huge pen stays O(slice), and no per-voxel clamp is needed.
    const isAx = penAxCorSag === SLICE_TYPE.AXIAL
    const isSag = penAxCorSag === SLICE_TYPE.SAGITTAL
    const ci = isSag ? z : x
    const ni = isSag ? dz : dx
    const si = isSag ? dx * dy : 1
    const cj = isAx || isSag ? y : z
    const nj = isAx || isSag ? dy : dz
    const sj = isAx || isSag ? dx : dx * dy
    const iLo = Math.max(-halfPenSize, -ci)
    const iHi = Math.min(halfPenSize, ni - 1 - ci)
    const jLo = Math.max(-halfPenSize, -cj)
    const jHi = Math.min(halfPenSize, nj - 1 - cj)
    for (let i = iLo; i <= iHi; i++) {
      for (let j = jLo; j <= jHi; j++) {
        if (isCircle && i * i + j * j > radiusSq) continue
        const vi = idx + i * si + j * sj
        if (!skip || drawBitmap[vi] === 0) {
          drawBitmap[vi] = penValue
        }
      }
    }
  }
}

export function drawLine(params: DrawLineParams): void {
  const {
    ptA,
    ptB,
    penValue,
    drawBitmap,
    dims,
    penSize,
    penShape,
    penAxCorSag,
    penOverwrites,
    pixDims,
  } = params

  const dx = Math.abs(ptA[0] - ptB[0])
  const dy = Math.abs(ptA[1] - ptB[1])
  const dz = Math.abs(ptA[2] - ptB[2])

  const xs = ptB[0] > ptA[0] ? 1 : -1
  const ys = ptB[1] > ptA[1] ? 1 : -1
  const zs = ptB[2] > ptA[2] ? 1 : -1

  let x1 = ptA[0]
  let y1 = ptA[1]
  let z1 = ptA[2]

  const x2 = ptB[0]
  const y2 = ptB[1]
  const z2 = ptB[2]

  const pointParams: DrawPointParams = {
    x: 0,
    y: 0,
    z: 0,
    penValue,
    drawBitmap,
    dims,
    penSize,
    penShape,
    penAxCorSag,
    penOverwrites,
    pixDims,
  }

  // One loop per major axis: a shared loop that steps coordinates by axis
  // index ran 20-50% slower (short strokes are dominated by per-stroke setup).
  if (dx >= dy && dx >= dz) {
    let p1 = 2 * dy - dx
    let p2 = 2 * dz - dx
    while (x1 !== x2) {
      x1 += xs
      if (p1 >= 0) {
        y1 += ys
        p1 -= 2 * dx
      }
      if (p2 >= 0) {
        z1 += zs
        p2 -= 2 * dx
      }
      p1 += 2 * dy
      p2 += 2 * dz
      pointParams.x = x1
      pointParams.y = y1
      pointParams.z = z1
      drawPoint(pointParams)
    }
  } else if (dy >= dx && dy >= dz) {
    let p1 = 2 * dx - dy
    let p2 = 2 * dz - dy
    while (y1 !== y2) {
      y1 += ys
      if (p1 >= 0) {
        x1 += xs
        p1 -= 2 * dy
      }
      if (p2 >= 0) {
        z1 += zs
        p2 -= 2 * dy
      }
      p1 += 2 * dx
      p2 += 2 * dz
      pointParams.x = x1
      pointParams.y = y1
      pointParams.z = z1
      drawPoint(pointParams)
    }
  } else {
    let p1 = 2 * dy - dz
    let p2 = 2 * dx - dz
    while (z1 !== z2) {
      z1 += zs
      if (p1 >= 0) {
        y1 += ys
        p1 -= 2 * dz
      }
      if (p2 >= 0) {
        x1 += xs
        p2 -= 2 * dz
      }
      p1 += 2 * dy
      p2 += 2 * dx
      pointParams.x = x1
      pointParams.y = y1
      pointParams.z = z1
      drawPoint(pointParams)
    }
  }
}

export function floodFillSection(params: FloodFillSectionParams): void {
  const { img2D, dims2D, minPt, maxPt } = params

  const w = dims2D[0]
  const [minX, minY] = minPt
  const [maxX, maxY] = maxPt

  const capacity = (maxX - minX + 1) * (maxY - minY + 1)
  const queue = new Int32Array(capacity * 2)
  let head = 0
  let tail = 0

  function enqueue(x: number, y: number): void {
    if (x < minX || x > maxX || y < minY || y > maxY) return
    const idx = x + y * w
    if (img2D[idx] !== 0) return
    img2D[idx] = 2
    queue[tail++] = x
    queue[tail++] = y
  }

  for (let x = minX; x <= maxX; x++) {
    enqueue(x, minY)
    enqueue(x, maxY)
  }
  for (let y = minY + 1; y <= maxY - 1; y++) {
    enqueue(minX, y)
    enqueue(maxX, y)
  }

  while (head < tail) {
    const x = queue[head++]
    const y = queue[head++]
    enqueue(x - 1, y)
    enqueue(x + 1, y)
    enqueue(x, y - 1)
    enqueue(x, y + 1)
  }
}

function drawLine2D(
  img2D: Uint8Array,
  dims2D: number[],
  ptA: number[],
  ptB: number[],
  pen: number,
): void {
  const dx = Math.abs(ptA[0] - ptB[0])
  const dy = Math.abs(ptA[1] - ptB[1])

  img2D[ptA[0] + ptA[1] * dims2D[0]] = pen
  img2D[ptB[0] + ptB[1] * dims2D[0]] = pen

  const xs = ptB[0] > ptA[0] ? 1 : -1
  const ys = ptB[1] > ptA[1] ? 1 : -1

  let x1 = ptA[0]
  let y1 = ptA[1]
  const x2 = ptB[0]
  const y2 = ptB[1]

  if (dx >= dy) {
    let p1 = 2 * dy - dx
    while (x1 !== x2) {
      x1 += xs
      if (p1 >= 0) {
        y1 += ys
        p1 -= 2 * dx
      }
      p1 += 2 * dy
      img2D[x1 + y1 * dims2D[0]] = pen
    }
  } else {
    let p1 = 2 * dx - dy
    while (y1 !== y2) {
      y1 += ys
      if (p1 >= 0) {
        x1 += xs
        p1 -= 2 * dy
      }
      p1 += 2 * dx
      img2D[x1 + y1 * dims2D[0]] = pen
    }
  }
}

export function getSliceIndices(axCorSag: number): [number, number] {
  const [h, v] = IN_PLANE_AXES[axCorSag] ?? IN_PLANE_AXES[0]
  return [h, v]
}

export function drawPenFilled(
  params: DrawPenFilledParams,
): DrawPenFilledResult {
  const {
    penFillPts,
    penAxCorSag,
    drawBitmap,
    dims,
    penValue,
    fillOverwrites,
    currentUndoBitmap,
  } = params

  const nPts = penFillPts.length
  if (nPts < 2) {
    return { drawBitmap, success: false }
  }

  const [h, v] = getSliceIndices(penAxCorSag)
  const dimH = dims[h + 1]
  const dimV = dims[v + 1]
  const maxH = dimH - 1
  const maxV = dimV - 1
  const pen = 1

  let minX = clampToDimension(penFillPts[0][h], dimH)
  let minY = clampToDimension(penFillPts[0][v], dimV)
  let maxX = minX
  let maxY = minY
  for (let i = 1; i < nPts; i++) {
    const x = clampToDimension(penFillPts[i][h], dimH)
    const y = clampToDimension(penFillPts[i][v], dimV)
    if (x < minX) minX = x
    else if (x > maxX) maxX = x
    if (y < minY) minY = y
    else if (y > maxY) maxY = y
  }

  // Pad by 1 voxel (clamped to slice) so exterior flood can flow around the contour.
  const boxX0 = minX > 0 ? minX - 1 : 0
  const boxY0 = minY > 0 ? minY - 1 : 0
  const boxX1 = maxX < maxH ? maxX + 1 : maxH
  const boxY1 = maxY < maxV ? maxY + 1 : maxV
  const bw = boxX1 - boxX0 + 1
  const bh = boxY1 - boxY0 + 1
  const boxDims = [bw, bh]
  const img2D = new Uint8Array(bw * bh)

  const startPt = [
    clampToDimension(penFillPts[0][h], dimH) - boxX0,
    clampToDimension(penFillPts[0][v], dimV) - boxY0,
  ]
  let prevPt = startPt
  for (let i = 1; i < nPts; i++) {
    const pt = [
      clampToDimension(penFillPts[i][h], dimH) - boxX0,
      clampToDimension(penFillPts[i][v], dimV) - boxY0,
    ]
    drawLine2D(img2D, boxDims, prevPt, pt, pen)
    prevPt = pt
  }
  drawLine2D(img2D, boxDims, startPt, prevPt, pen)

  const startTime = Date.now()
  floodFillSection({
    img2D,
    dims2D: boxDims,
    minPt: [0, 0],
    maxPt: [bw - 1, bh - 1],
  })
  log.debug(`FloodFill ${Date.now() - startTime}`)

  const slice = penFillPts[0][3 - (h + v)]

  if (penAxCorSag === 0) {
    const sliceOffset = slice * dimH * dimV
    for (let ly = 0; ly < bh; ly++) {
      const srcRow = ly * bw
      const dstRow = sliceOffset + (boxY0 + ly) * dimH + boxX0
      for (let lx = 0; lx < bw; lx++) {
        if (img2D[srcRow + lx] !== 2) {
          drawBitmap[dstRow + lx] = penValue
        }
      }
    }
  } else {
    let xStride = 1
    const yStride = dims[1] * dims[2]
    let zOffset = slice * dims[1]

    if (penAxCorSag === 2) {
      xStride = dims[1]
      zOffset = slice
    }

    for (let ly = 0; ly < bh; ly++) {
      const srcRow = ly * bw
      const dstRow = (boxY0 + ly) * yStride + zOffset + boxX0 * xStride
      for (let lx = 0; lx < bw; lx++) {
        if (img2D[srcRow + lx] !== 2) {
          drawBitmap[dstRow + lx * xStride] = penValue
        }
      }
    }
  }

  if (!fillOverwrites && currentUndoBitmap && currentUndoBitmap.length > 0) {
    const nv = drawBitmap.length
    const bmp = decodeRLE(currentUndoBitmap, nv)
    for (let i = 0; i < nv; i++) {
      if (bmp[i] === 0) continue
      drawBitmap[i] = bmp[i]
    }
  }

  return { drawBitmap, success: true }
}

export function isSamePoint(ptA: number[], ptB: number[]): boolean {
  return ptA[0] === ptB[0] && ptA[1] === ptB[1] && ptA[2] === ptB[2]
}
