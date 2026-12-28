/**
 * A pool of workers that read OME-Zarr chunks, so fetch and decode stop
 * competing with the render loop.
 *
 * Stage B measured the problem (`packages/niivue/notes/caching.md` 2.5): 20 seconds of
 * uninteracted streaming cost the render loop 8.6 seconds over a 24 ms frame
 * budget, of which only 125 ms was texture upload. Everything else was the
 * store read and the decode inside zarrita, and all of it ran on the thread
 * that draws. This pool moves that work; the upload and the gradient pass stay
 * where they must be, next to the GPU context.
 *
 * Each worker opens the store from the metadata the main thread already read
 * (sent with its first message; a worker without it reads it itself) and
 * keeps its own byte LRU, so a request is routed by hashing its region (its
 * shard, on a sharded level) rather than by picking the idlest worker -- see
 * {@link routeChunkToWorker} for why that matters.
 *
 * A worker failure is not automatically fatal: the caller still holds a
 * main-thread source and can read there. Only failures a re-run would repeat
 * (a missing store, a region that will not decode) come back marked final.
 */

import {
  type ByteLruStats,
  type ChunkTimingSnapshot,
  mergeOffThreadChunkTiming,
  NVWorker,
} from '@niivue/niivue'
import {
  chunkRegionKey,
  chunkTimingDelta,
  routeChunkToWorker,
  shardRouteKey,
  sumByteCacheStats,
  sumPersistStats,
} from './chunkWorkerRouting'
import OmeZarrChunkWorker from './omeZarrChunk.worker?worker&inline'
import type {
  DisplayTile,
  FetchOmeZarrChunkedSourceOptions,
  OmeZarrChunkFetch,
} from './omeZarrChunkedSource'
import type {
  PersistentCacheOptions,
  PersistentCacheStats,
} from './persistentByteCache'

/** What one worker returns for one chunk. */
interface ChunkReply {
  bytes: Uint8Array | ImageBitmap
  timing: ChunkTimingSnapshot
  cache: ByteLruStats | null
  persist: PersistentCacheStats | null
  wireBytes?: number
}

/** Options for {@link OmeZarrChunkWorkerPool}. */
export interface OmeZarrChunkPoolOptions {
  /** Workers to start. Clamped to at least one. */
  size: number
  /** Byte budget for EACH worker's store cache. */
  cacheBytesPerWorker: number
  /**
   * The persistent tier EACH worker opens, already sized to its share, or
   * false for no tier at all. The workers share one backing store and are
   * given a scope apiece; routing is deterministic, so a brick returns to the
   * worker that holds it and the scopes partition the store.
   */
  persistPerWorker: PersistentCacheOptions | false
  /** Per opened level, its shard extent ({@link shardExtents}), routed by shard. */
  shards?: readonly (readonly number[] | null)[]
}

export class OmeZarrChunkWorkerPool {
  private readonly workers: NVWorker[]
  private readonly lastTiming: (ChunkTimingSnapshot | null)[]
  private readonly lastCache: (ByteLruStats | null)[]
  private readonly lastPersist: (PersistentCacheStats | null)[]
  private readonly workerOptions: FetchOmeZarrChunkedSourceOptions[]
  /** Response bytes each worker had read at its last reply. */
  private readonly lastWire: number[]
  /** Called with the response bytes each reply's worker read since its last one. */
  onWireBytes: ((bytes: number) => void) | null = null
  /** Workers already sent {@link metadata}. */
  private readonly seeded: boolean[]
  private readonly url: string
  private nextTaskId = 0
  private disposed = false

  constructor(
    url: string,
    options: FetchOmeZarrChunkedSourceOptions,
    private readonly pool: OmeZarrChunkPoolOptions,
    /** The store's metadata reads, by key, as the main thread's open made them. */
    private readonly metadata?: Map<string, Uint8Array | undefined>,
    createWorker: () => Worker = () => new OmeZarrChunkWorker(),
  ) {
    // Absolute: a worker would resolve a relative URL against its own (blob) URL.
    this.url = new URL(url, globalThis.location?.href).href
    const size = Math.max(1, Math.floor(pool.size) || 1)
    this.workers = Array.from(
      { length: size },
      () => new NVWorker(createWorker),
    )
    this.seeded = new Array(size).fill(false)
    this.lastWire = new Array(size).fill(0)
    this.lastTiming = new Array(size).fill(null)
    this.lastCache = new Array(size).fill(null)
    this.lastPersist = new Array(size).fill(null)
    // Rebuild the options the worker needs rather than forwarding whatever
    // came in: `fetch` is a function and would not survive the clone (the
    // caller declines the pool when one is set), and the worker must not build
    // a pool of its own.
    //
    // `levels` and `ignoreMissingLevels` MUST cross: they decide which
    // datasets get opened, and `levelIndex` is an index into that opened list.
    // Drop them and every request would silently address the wrong level.
    //
    // The persistent tier is the one option that differs per worker: each gets
    // its own scope over the shared backing, plus the full list so a worker
    // can tell a sibling's keys (leave them) from the leftovers of a
    // differently sized pool (delete them).
    const scopes = Array.from({ length: size }, (_, i) => `w${i}/`)
    this.workerOptions = scopes.map((scope) => ({
      channel: options.channel,
      timepoint: options.timepoint,
      levels: options.levels,
      ignoreMissingLevels: options.ignoreMissingLevels,
      zarrVersion: options.zarrVersion,
      storedOrder: options.storedOrder,
      cacheBytes: pool.cacheBytesPerWorker,
      persist: pool.persistPerWorker
        ? { ...pool.persistPerWorker, scope, scopes }
        : false,
      workers: 0,
    }))
  }

  /** Workers running. */
  get size(): number {
    return this.workers.length
  }

  /**
   * Start every worker now, so the first zoom does not wait for them. Rejects
   * when one cannot run.
   */
  async warm(): Promise<void> {
    await Promise.all(
      this.workers.map((worker, i) => {
        this.seeded[i] = true
        return worker.execute({
          url: this.url,
          options: this.workerOptions[i],
          metadata: this.metadata,
          warm: true,
        })
      }),
    )
  }

  /**
   * Read one chunk on a worker. Rejects with an `AbortError` when `req.signal`
   * fires, and with the worker's own error otherwise; the caller decides
   * whether that error is worth a main-thread retry. `display` reads an RGB
   * slide tile instead; the caller closes a bitmap.
   */
  fetchChunk(req: OmeZarrChunkFetch): Promise<Uint8Array>
  fetchChunk(
    req: OmeZarrChunkFetch,
    display: DisplayTile,
  ): Promise<Uint8Array | ImageBitmap>
  async fetchChunk(
    req: OmeZarrChunkFetch,
    display?: DisplayTile,
  ): Promise<Uint8Array | ImageBitmap> {
    // A read that arrives after dispose belongs to a volume being torn down.
    // Reporting it as an abort keeps the caller from "recovering" by reading
    // the same bytes on the main thread for a view that no longer wants them.
    if (this.disposed) throw abortError('OME-Zarr chunk pool: already disposed')
    const { levelIndex, texOrigin, texDims, bytesPerVoxel, frame, channel } =
      req
    const { signal } = req
    signal?.throwIfAborted()
    const shard = this.pool.shards?.[levelIndex]
    const index = routeChunkToWorker(
      shard
        ? shardRouteKey(req, shard)
        : chunkRegionKey({ levelIndex, texOrigin, texDims, frame }),
      this.workers.length,
    )
    const worker = this.workers[index]
    const taskId = this.nextTaskId++
    // The cancel reaches the worker's own read, not just its queue: an abort
    // while the bytes are already on the wire is the case worth cancelling.
    // Not after dispose: `notify` would re-create the very worker `terminate`
    // just tore down, to cancel a task that died with it.
    const onAbort = (): void => {
      if (!this.disposed) worker.notify({ cancel: taskId })
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      // Metadata goes once per worker, outside `options` (the worker keys its
      // opened sources by those).
      const metadata = this.seeded[index] ? undefined : this.metadata
      this.seeded[index] = true
      const reply = await worker.execute<ChunkReply>({
        taskId,
        url: this.url,
        options: this.workerOptions[index],
        req: { levelIndex, texOrigin, texDims, bytesPerVoxel, frame, channel },
        display,
        ...(metadata ? { metadata } : {}),
      })
      this.merge(index, reply)
      return reply.bytes
    } catch (err) {
      // `terminate` rejects everything outstanding with a plain error. Once
      // disposed, that is teardown rather than worker failure, so it reports
      // as an abort for the same reason the guard above does.
      if (this.disposed) throw abortError('OME-Zarr chunk pool: disposed')
      throw err
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  /**
   * The pool's byte caches, summed. The numbers are as of each worker's last
   * reply, so an idle pool reports its last known state rather than nothing.
   */
  byteCacheStats(): ByteLruStats {
    return sumByteCacheStats(
      this.lastCache,
      this.pool.cacheBytesPerWorker * this.workers.length,
    )
  }

  /**
   * The pool's persistent tiers, summed, as of each worker's last reply. The
   * budget reported is the pool's total, so a hit rate here reads against the
   * same disk a single-threaded run would have used.
   */
  persistStats(): PersistentCacheStats {
    const perWorker = this.pool.persistPerWorker
    return sumPersistStats(
      this.lastPersist,
      (perWorker ? (perWorker.maxBytes ?? 0) : 0) * this.workers.length,
    )
  }

  /** Terminate every worker and reject whatever is outstanding. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const worker of this.workers) worker.terminate()
  }

  private merge(index: number, reply: ChunkReply): void {
    const timing =
      reply.timing && chunkTimingDelta(reply.timing, this.lastTiming[index])
    if (reply.timing && timing) {
      mergeOffThreadChunkTiming(timing)
      this.lastTiming[index] = reply.timing
    }
    if (reply.cache) this.lastCache[index] = reply.cache
    if (reply.persist) this.lastPersist[index] = reply.persist
    if (reply.wireBytes !== undefined) {
      // Cumulative: a snapshot behind the last one merged adds nothing.
      const delta = reply.wireBytes - this.lastWire[index]
      if (delta > 0) {
        this.lastWire[index] = reply.wireBytes
        this.onWireBytes?.(delta)
      }
    }
  }
}

/**
 * An error the rest of the pipeline treats as "nobody wants this any more":
 * never retried, never fallen back to the main thread, never logged.
 */
function abortError(message: string): Error {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}
