import type { VoxelBox } from './voxelBox'

/**
 * An undo entry: the whole drawing as bricks, indexed x fastest, each
 * PackBits-encoded row by row.
 * Bricks unchanged since the previous entry share its arrays, so a snapshot
 * and an undo cost the bricks an edit touched, not the volume.
 */
export type DrawUndoEntry = Uint8Array[]

/** Where the drawing may differ from the base entry: a box, 'all', or null for nowhere. */
export type DrawUndoDirty = VoxelBox | 'all' | null

// Brick side in voxels; see benchmarks/undo-bench.ts.
export const UNDO_BRICK = 32

type Dims = readonly [number, number, number]

// Call fn for every brick with its index, origin and size.
function forEachBrick(
  dims: Dims,
  brick: number,
  fn: (i: number, o: Dims, s: Dims) => void,
): void {
  let i = 0
  for (let z = 0; z < dims[2]; z += brick)
    for (let y = 0; y < dims[1]; y += brick)
      for (let x = 0; x < dims[0]; x += brick)
        fn(
          i++,
          [x, y, z],
          [
            Math.min(brick, dims[0] - x),
            Math.min(brick, dims[1] - y),
            Math.min(brick, dims[2] - z),
          ],
        )
}

function brickCount(dims: Dims, brick: number): number {
  return (
    Math.ceil(dims[0] / brick) *
    Math.ceil(dims[1] / brick) *
    Math.ceil(dims[2] / brick)
  )
}

function overlaps(box: VoxelBox, o: Dims, s: Dims): boolean {
  for (let a = 0; a < 3; a++)
    if (box.max[a] < o[a] || box.min[a] > o[a] + s[a] - 1) return false
  return true
}

// PackBits over bitmap[p, end) into out[o...]; returns the new end of out.
// Rows are packed apart so a brick is read and written in place, row by row.
function packRow(
  src: Uint8Array,
  p: number,
  end: number,
  out: Uint8Array,
  o: number,
): number {
  while (p < end) {
    const v = src[p]
    let q = p + 1
    while (q < end && q - p < 128 && src[q] === v) q++
    if (q - p > 1) {
      out[o++] = 257 - (q - p) // int8 1 - n: repeat the next byte n times
      out[o++] = v
      p = q
      continue
    }
    // Literal until the next pair of equal bytes.
    while (q < end && q - p < 128 && (q + 1 === end || src[q] !== src[q + 1]))
      q++
    out[o++] = q - p - 1 // n - 1: copy the next n bytes
    while (p < q) out[o++] = src[p++]
  }
  return o
}

// Unpack rle[r...] into dst[p, end); returns the new read position.
function unpackRow(
  rle: Uint8Array,
  r: number,
  dst: Uint8Array,
  p: number,
  end: number,
): number {
  while (p < end) {
    const h = rle[r++]
    const n = h > 127 ? 257 - h : h + 1
    if (h > 127) dst.fill(rle[r++], p, p + n)
    else {
      dst.set(rle.subarray(r, r + n), p)
      r += n
    }
    p += n
  }
  return r
}

function isSame(a: Uint8Array, b: Uint8Array, n: number): boolean {
  if (a.length !== n) return false
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false
  return true
}

/** Encode `bitmap`, re-encoding only `dirty` bricks and sharing the rest with `base`. */
export function encodeDrawUndo(
  bitmap: Uint8Array,
  dims: Dims,
  base: DrawUndoEntry | null,
  dirty: DrawUndoDirty,
  brick = UNDO_BRICK,
): DrawUndoEntry {
  const isAll =
    !base || dirty === 'all' || base.length !== brickCount(dims, brick)
  const entry = isAll ? [] : base.slice()
  // A re-encoded brick equal to the base's shares its array, so callers can
  // tell an unchanged entry by identity.
  const prev = base?.length === brickCount(dims, brick) ? base : null
  // Worst case 2 bytes a voxel: a 1-byte literal ends at every equal pair.
  const out = new Uint8Array(brick * brick * brick * 2)
  forEachBrick(dims, brick, (i, o, s) => {
    if (!isAll && !(dirty && overlaps(dirty, o, s))) return
    let k = 0
    for (let z = 0; z < s[2]; z++)
      for (let y = 0; y < s[1]; y++) {
        const p = o[0] + dims[0] * (o[1] + y + dims[1] * (o[2] + z))
        k = packRow(bitmap, p, p + s[0], out, k)
      }
    const old = prev?.[i]
    entry[i] = old && isSame(old, out, k) ? old : out.slice(0, k)
  })
  return entry
}

/** The entry of an all-zero drawing, built without reading one. */
export function emptyDrawUndo(dims: Dims, brick = UNDO_BRICK): DrawUndoEntry {
  const entry: DrawUndoEntry = []
  const shared = new Map<string, Uint8Array>()
  forEachBrick(dims, brick, (i, _o, s) => {
    const key = s.join()
    let rle = shared.get(key)
    if (!rle) {
      rle = new Uint8Array(s[1] * s[2] * 2)
      // One run of s[0] zeros per row (s[0] <= 128).
      for (let r = 0; r < rle.length; r += 2) rle[r] = 257 - s[0]
      shared.set(key, rle)
    }
    entry[i] = rle
  })
  return entry
}

type ApplyBrick = (
  rle: Uint8Array,
  bitmap: Uint8Array,
  dims: Dims,
  o: Dims,
  s: Dims,
  row: Uint8Array,
) => boolean

// Unpack a brick into the bitmap; true (it may have changed).
const restoreBrick: ApplyBrick = (rle, bitmap, dims, o, s) => {
  let r = 0
  for (let z = 0; z < s[2]; z++)
    for (let y = 0; y < s[1]; y++) {
      const p = o[0] + dims[0] * (o[1] + y + dims[1] * (o[2] + z))
      r = unpackRow(rle, r, bitmap, p, p + s[0])
    }
  return true
}

// Copy a brick's nonzero labels into the bitmap; whether any voxel changed.
const mergeBrick: ApplyBrick = (rle, bitmap, dims, o, s, row) => {
  let isChanged = false
  let r = 0
  for (let z = 0; z < s[2]; z++)
    for (let y = 0; y < s[1]; y++) {
      const p = o[0] + dims[0] * (o[1] + y + dims[1] * (o[2] + z))
      r = unpackRow(rle, r, row, 0, s[0])
      for (let x = 0; x < s[0]; x++) {
        const v = row[x]
        if (v && bitmap[p + x] !== v) {
          bitmap[p + x] = v
          isChanged = true
        }
      }
    }
  return isChanged
}

/**
 * Write `entry` into `bitmap` (which equals `base` outside `dirty`) where the
 * two may differ. With `isLabelsOnly`, copy only its nonzero labels (the
 * non-overwriting merge). Returns the box of bricks that changed, or null.
 */
export function applyDrawUndo(
  entry: DrawUndoEntry,
  bitmap: Uint8Array,
  dims: Dims,
  base: DrawUndoEntry | null,
  dirty: DrawUndoDirty,
  isLabelsOnly: boolean,
  brick = UNDO_BRICK,
): VoxelBox | null {
  // An entry from a drawing of another size (the ring outlived it) does not apply.
  if (entry.length !== brickCount(dims, brick)) return null
  const isAll = !base || dirty === 'all' || base.length !== entry.length
  const row = new Uint8Array(brick)
  const apply = isLabelsOnly ? mergeBrick : restoreBrick
  let box: VoxelBox | null = null
  forEachBrick(dims, brick, (i, o, s) => {
    if (!isAll && entry[i] === base?.[i] && !(dirty && overlaps(dirty, o, s)))
      return
    if (!apply(entry[i], bitmap, dims, o, s, row)) return
    const max: [number, number, number] = [
      o[0] + s[0] - 1,
      o[1] + s[1] - 1,
      o[2] + s[2] - 1,
    ]
    if (!box) box = { min: [o[0], o[1], o[2]], max }
    else
      for (let a = 0; a < 3; a++) {
        box.min[a] = Math.min(box.min[a], o[a])
        box.max[a] = Math.max(box.max[a], max[a])
      }
  })
  return box
}
