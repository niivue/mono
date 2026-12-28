import { robustMinMax } from '@niivue/niivue'

// A slide source's default windows come from a GRID x GRID grid of tiles
// spread over the coarsest level, at most SPAN square from the middle of each:
// a sample reads at most GRID^2 tiles per channel whatever the level's size
// (Zarr samples up to two finer levels when the coarsest is flat), and a level
// of up to GRID x GRID tiles is read whole. The spread, not the centre alone,
// keeps a background-heavy centre from collapsing the window.
const GRID = 4
const SPAN = 1024
// Reads in flight per channel.
const READS = 4
// The 2-98% window is taken from at most this many samples (8 MiB of float64,
// one at a seeded random offset in each stride, so a periodic image cannot
// phase-lock it); min and max from every sample.
const MAX_KEPT = 1 << 20
// A window of fewer histogram bins is measured exactly.
const FEW_BINS = 10

/** [start, end) ranges along one axis of `n` samples in tiles of `tile`. */
function spread(n: number, tile: number): [number, number][] {
  const count = Math.ceil(n / tile)
  const starts = new Set<number>()
  for (let i = 0; i < GRID; i++)
    starts.add(Math.max(0, Math.round((i * (count - 1)) / (GRID - 1))) * tile)
  return [...starts].map((a) => {
    const len = Math.min(tile, n - a)
    const k = Math.min(len, SPAN)
    const b = a + Math.floor((len - k) / 2)
    return [b, b + k]
  })
}

/**
 * `[p2, p98, min, max]` of the finite values of a level's sample grid (the
 * volume rule, `robustMinMax`), min and max for p2 and p98 when those are
 * equal; `[Infinity, -Infinity, ...]` when none is finite. `read(y, x)` returns
 * the samples of one cell, any order. A failed read rejects at once; reads
 * already started (at most READS - 1) finish unawaited, so a stalled one cannot
 * hold the open.
 */
export async function sampleLevel(
  width: number,
  height: number,
  tileWidth: number,
  tileHeight: number,
  read: (
    y: [number, number],
    x: [number, number],
  ) => Promise<ArrayLike<number>>,
): Promise<[number, number, number, number]> {
  const xs = spread(width, tileWidth)
  const cells = spread(height, tileHeight).flatMap((y) =>
    xs.map((x): [typeof y, typeof x] => [y, x]),
  )
  const area = ([y, x]: (typeof cells)[number]) => (y[1] - y[0]) * (x[1] - x[0])
  const total = cells.reduce((s, c) => s + area(c), 0)
  const stride = Math.max(1, Math.ceil(total / MAX_KEPT))
  // Each cell keeps ceil(len / stride) samples.
  const kept = new Float64Array(Math.ceil(total / stride) + cells.length)
  let n = 0
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  let next = 0
  let failed = false
  const worker = async () => {
    while (!failed && next < cells.length) {
      const cell = next++
      const [y, x] = cells[cell]
      try {
        const data = await read(y, x)
        // xorshift32 seeded per cell: the same window whatever order reads finish.
        let seed = Math.imul(cell + 1, 0x9e3779b9)
        // One pass: keep one sample per stride, min/max over all.
        for (let i = 0; i < data.length; i += stride) {
          const end = Math.min(i + stride, data.length)
          seed ^= seed << 13
          seed ^= seed >>> 17
          seed ^= seed << 5
          kept[n++] = data[i + ((seed >>> 0) % (end - i))]
          for (let j = i; j < end; j++) {
            const v = data[j]
            if (!Number.isFinite(v)) continue
            if (v < lo) lo = v
            if (v > hi) hi = v
          }
        }
      } catch (e) {
        failed = true
        throw e
      }
    }
  }
  await Promise.all(Array.from({ length: READS }, worker))
  // Kept non-finite samples are left out of the percentiles too.
  const robust = robustMinMax(kept.subarray(0, n))
  if (!robust) return [lo, hi, lo, hi]
  const [low, high] = exactRange(kept.subarray(0, n), robust) ?? robust
  // A few values among zeros can miss the kept samples; min and max have them.
  return high > low ? [low, high, lo, hi] : [lo, hi, lo, hi]
}

/**
 * The 2-98% range by sorting a subset, when `robustMinMax`'s 1000 bins are too
 * coarse for it: a few very bright stars put all else in one bin (it then
 * returns the full range, and the image would open black) or in a handful.
 * Null otherwise.
 */
function exactRange(
  values: Float64Array,
  [low, high, min, max]: readonly number[],
): [number, number] | null {
  if (min === max) return null
  const bin = (max - min) / 1000
  // Not equality: the bin arithmetic can land just short of the maximum.
  const isFull = low <= min + bin / 2 && high >= max - bin / 2
  if (!isFull && high - low > FEW_BINS * bin) return null
  // Up to 64K samples, one per stride; the golden ratio varies the place in it,
  // so a pattern in the image cannot keep step.
  const stride = (values.length >> 15) | 1
  const picked: number[] = []
  for (let k = 0; k * stride < values.length; k++) {
    const v = values[k * stride + Math.floor(((k * 0.618034) % 1) * stride)]
    if (v !== 0 && Number.isFinite(v)) picked.push(v)
  }
  const sorted = Float64Array.from(picked).sort()
  const at = (f: number) => sorted[Math.round((sorted.length - 1) * f)]
  const [p2, p98] = [at(0.02), at(0.98)]
  return p98 > p2 && p98 - p2 <= FEW_BINS * bin ? [p2, p98] : null
}
