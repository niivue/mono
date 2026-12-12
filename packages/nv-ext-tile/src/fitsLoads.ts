import { ByteLru, settleBy } from '@niivue/niivue'
import { anySignal, MAX_BODY } from './rangeFetch'
import { copyStrided } from './zarr/copyStrided'

/**
 * Loads shared between callers and cached. One caller's abort stops only its
 * own wait; the load stops when nobody waits for it. A failed load is dropped,
 * and all of them once `closed` aborts.
 */
export function sharedLoads<T extends { byteLength: number } = Float32Array>(
  closed: AbortSignal,
  budget: number,
) {
  type Levels = T[]
  const cache = new ByteLru<string, Levels>(
    budget,
    (levels) => levels.reduce((n, l) => n + l.byteLength, 0),
    undefined,
    true, // an entry over the budget would else load again for every tile
  )
  closed.addEventListener('abort', () => cache.clear())
  type Job = { work: Promise<Levels>; abort: AbortController; waiting: number }
  const jobs = new Map<string, Job>()
  const forget = (key: string, job: Job) => {
    if (jobs.get(key) === job) jobs.delete(key)
  }
  const start = (key: string, load: (s: AbortSignal) => Promise<Levels>) => {
    const abort = new AbortController()
    const work = load(anySignal(abort.signal, closed)).then((levels) => {
      if (!closed.aborted) cache.set(key, levels)
      return levels
    })
    const job = { work, abort, waiting: 0 }
    const done = () => forget(key, job)
    work.then(done, done)
    jobs.set(key, job)
    return job
  }
  return async (
    key: string,
    load: (s: AbortSignal) => Promise<Levels>,
    signal?: AbortSignal,
  ): Promise<Levels> => {
    signal?.throwIfAborted()
    const hit = cache.get(key)
    if (hit) return hit
    const job = jobs.get(key) ?? start(key, load)
    job.waiting++
    try {
      return await settleBy(signal, job.work)
    } finally {
      if (!--job.waiting) {
        // A later caller must not join a load being stopped.
        forget(key, job)
        job.abort.abort()
      }
    }
  }
}

/** Runs at most `max` jobs at once, in the order asked. */
export function limiter(max: number) {
  let free = max
  const waiting: (() => void)[] = []
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (free) free--
    else await new Promise<void>((go) => waiting.push(go))
    try {
      return await job()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else free++
    }
  }
}

/** An image stored as tiles; its axes are in FITS order, axis 1 fastest. */
export interface TileGrid {
  dims: readonly number[]
  tile: readonly number[]
  /** The `count` samples of tile `index`; tiles count along axis 1 first. */
  decode(
    index: number,
    count: number,
    signal: AbortSignal,
  ): Promise<Float32Array>
}

/** Coarse levels use every 4th sample or fewer, so only those are kept. */
export const THIN = 4

/** Reads parts of planes of tiled images, keeping `budget` bytes of tiles. */
export function tileReader(
  closed: AbortSignal,
  tileBytes: number,
  budget: number,
) {
  // Tiles load together, at most 64 MiB of them (a coarse view of a large plane
  // touches all) and 1024 (thousands of waiting abort signals are slow).
  const together = Math.min(1024, Math.floor(MAX_BODY / tileBytes))
  const limited = limiter(Math.max(1, together))
  const tiles = sharedLoads(closed, budget)
  const thinned = sharedLoads(closed, 64 * 1024 * 1024)

  /** Writes every `step`-th sample of plane `z` from x0, y0 to `out`, w x h. */
  return async (
    { dims, tile, decode }: TileGrid,
    out: Float32Array,
    pitch: number,
    z: number,
    [x0, y0]: [number, number],
    [w, h]: [number, number],
    step: number,
    signal?: AbortSignal,
  ) => {
    const grid = dims.map((n, i) => Math.ceil(n / tile[i]))
    let tilePlane = 0
    let planeInTile = 0
    let planeCount = 1
    let planes = 1
    for (let i = 2; i < dims.length; i++) {
      const axis = z % dims[i]
      z = Math.floor(z / dims[i])
      const band = Math.floor(axis / tile[i])
      tilePlane += band * planes
      planes *= grid[i]
      planeInTile += (axis % tile[i]) * planeCount
      planeCount *= Math.min(tile[i], dims[i] - band * tile[i])
    }
    // One tile's failure stops the others.
    const failed = new AbortController()
    const stop = anySignal(failed.signal, signal)
    const jobs: Promise<void>[] = []
    for (let y = 0; y < h; ) {
      const baseY = y0 + y * step
      const ty = Math.floor(baseY / tile[1])
      const top = ty * tile[1]
      const th = Math.min(tile[1], dims[1] - top)
      const rows = Math.min(h - y, Math.ceil((top + th - baseY) / step))
      for (let x = 0; x < w; ) {
        const baseX = x0 + x * step
        const tx = Math.floor(baseX / tile[0])
        const left = tx * tile[0]
        const tw = Math.min(tile[0], dims[0] - left)
        const cols = Math.min(w - x, Math.ceil((left + tw - baseX) / step))
        const index = (tilePlane * grid[1] + ty) * grid[0] + tx
        const at = y * pitch + x
        jobs.push(
          limited(async () => {
            const samples = tw * th * planeCount
            const thin = step < THIN ? 1 : THIN
            const plane = planeInTile * th * tw
            const [dx, dy] = [baseX - left, baseY - top]
            // The tile's first kept sample, and how many it keeps.
            const [fx, fy] = [dx % thin, dy % thin]
            const kw = Math.ceil((tw - fx) / thin)
            const kh = Math.ceil((th - fy) / thin)
            const load = async (s: AbortSignal) => {
              const all = await decode(index, samples, s)
              if (thin === 1) return [all]
              const kept = new Float32Array(kw * kh)
              const strides = [thin, thin * tw, 0]
              const base = plane + fy * tw + fx
              copyStrided(kept, all, [kw, kh, 1], strides, kw, 0, base)
              return [kept]
            }
            const [data] =
              thin === 1
                ? await tiles(`${index}`, load, stop)
                : await thinned(`${index}/${planeInTile}`, load, stop)
            const skip = step / thin
            const strides = [skip, skip * kw, 0]
            const base =
              ((dy - fy) / thin) * kw +
              (dx - fx) / thin +
              (thin === 1 ? plane : 0)
            const size = [cols, rows, 1]
            copyStrided(out.subarray(at), data, size, strides, pitch, 0, base)
          }),
        )
        x += cols
      }
      y += rows
    }
    try {
      await Promise.all(jobs)
    } catch (error) {
      failed.abort()
      throw error
    }
  }
}
