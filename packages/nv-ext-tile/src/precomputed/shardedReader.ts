// Reads one key from a `neuroglancer_uint64_sharded_v1` set (a sharded scale's
// chunks, or a sharded mesh or skeleton set). Spec:
// https://github.com/google/neuroglancer/blob/master/src/datasource/precomputed/sharded.md
//
//   hashed    = hash(key >> preshift_bits)
//   minishard = hashed & (2^minishard_bits - 1)
//   shard     = (hashed >> minishard_bits) & (2^shard_bits - 1)
//
// A shard file `<shard in hex, ceil(shard_bits / 4) digits>.shard` opens with
// its shard index: 2^minishard_bits [start, end) uint64 pairs locating each
// minishard index, relative to the end of the shard index. A minishard index is
// 3 x n uint64: keys (delta coded), offsets (delta coded from the end of the
// previous chunk) and sizes, offsets again relative to the end of the shard
// index.

import { ByteLru } from '@niivue/niivue'
import { murmurHash3X86_128Low64 } from './murmurHash3'
import type { PrecomputedSharding } from './precomputedInfo'
import { gunzip, type PrecomputedIo } from './precomputedIo'

/** Where a key's bytes live inside a shard. */
export interface ShardedLocation {
  shard: number
  minishard: number
  /** The shard file, relative to the set's directory. */
  file: string
}

interface MinishardIndex {
  keys: BigUint64Array
  /** Absolute byte offset of each entry in the shard file. */
  starts: Float64Array
  ends: Float64Array
}

const mask = (bits: number): bigint => (1n << BigInt(bits)) - 1n

/** The shard and minishard `key` hashes to under `spec`. */
export function shardedLocation(
  key: bigint,
  spec: PrecomputedSharding,
): ShardedLocation {
  const shifted = key >> BigInt(spec.preshift_bits)
  const hashed =
    spec.hash === 'identity' ? shifted : murmurHash3X86_128Low64(shifted)
  const minishard = Number(hashed & mask(spec.minishard_bits))
  const shard = Number(
    (hashed >> BigInt(spec.minishard_bits)) & mask(spec.shard_bits),
  )
  const digits = Math.ceil(spec.shard_bits / 4)
  const name = shard.toString(16).padStart(digits, '0')
  return { shard, minishard, file: `${name}.shard` }
}

/** Decode a minishard index (already gunzipped) to absolute file offsets. */
export function decodeMinishardIndex(
  bytes: Uint8Array,
  shardIndexBytes: number,
): MinishardIndex {
  if (bytes.byteLength % 24 !== 0)
    throw new Error(
      `precomputed: minishard index of ${bytes.byteLength} bytes is not 3 x n uint64`,
    )
  const n = bytes.byteLength / 24
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u64 = (i: number): bigint => view.getBigUint64(i * 8, true)
  const keys = new BigUint64Array(n)
  const starts = new Float64Array(n)
  const ends = new Float64Array(n)
  let key = 0n
  let end = 0n
  for (let i = 0; i < n; i++) {
    key += u64(i)
    keys[i] = key
    const start = end + u64(n + i)
    end = start + u64(2 * n + i)
    starts[i] = Number(start) + shardIndexBytes
    ends[i] = Number(end) + shardIndexBytes
  }
  return { keys, starts, ends }
}

function lookup(index: MinishardIndex, key: bigint): number {
  // Keys are sorted (delta coded upwards): binary search.
  let lo = 0
  let hi = index.keys.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const k = index.keys[mid]
    if (k === key) return mid
    if (k < key) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

// One fetch shared by every reader that needs it, aborted once all of them have.
interface SharedFetch<T> {
  promise: Promise<T>
  controller: AbortController
  waiters: number
}

/**
 * Key reads from one sharded set. Shard and minishard indices are cached under
 * one byte budget (they are small and every chunk read needs them); an index
 * fetch is shared between concurrent readers and aborted when all of them are.
 */
export class ShardedReader {
  private readonly shardIndexBytes: number
  // Absent shards and minishards cache as null, so a sparse volume does not
  // ask again. Keys: `<file>` for a shard index, `<file>#<n>` for a minishard.
  private readonly indices: ByteLru<
    string,
    Float64Array | MinishardIndex | null
  >
  private readonly pending = new Map<
    string,
    SharedFetch<Float64Array | MinishardIndex | null>
  >()

  constructor(
    private readonly io: PrecomputedIo,
    /** The set's directory, relative to the root, without a trailing slash. */
    private readonly dir: string,
    private readonly spec: PrecomputedSharding,
    indexCacheBytes = 32 * 1024 * 1024,
  ) {
    this.shardIndexBytes = 16 * 2 ** spec.minishard_bits
    this.indices = new ByteLru(indexCacheBytes, (v) =>
      v instanceof Float64Array
        ? v.byteLength + 64
        : v
          ? v.keys.byteLength * 3 + 64
          : 64,
    )
  }

  private path(file: string): string {
    return this.dir ? `${this.dir}/${file}` : file
  }

  // The cached index under `id`, else one shared fetch of it. Failed or
  // aborted fetches are not cached: the next read retries.
  private index<T extends Float64Array | MinishardIndex>(
    id: string,
    fetch: (signal: AbortSignal) => Promise<T | null>,
    signal?: AbortSignal,
  ): Promise<T | null> {
    if (this.indices.has(id))
      return Promise.resolve((this.indices.get(id) as T | undefined) ?? null)
    signal?.throwIfAborted()
    let entry = this.pending.get(id)
    if (!entry || entry.controller.signal.aborted) {
      const controller = new AbortController()
      const created: SharedFetch<Float64Array | MinishardIndex | null> = {
        controller,
        waiters: 0,
        promise: fetch(controller.signal),
      }
      created.promise
        // A cancelled fetch that settles late must not replace a newer index.
        .then((v) => {
          if (!controller.signal.aborted) this.indices.set(id, v)
        })
        .catch(() => {})
        .finally(() => {
          if (this.pending.get(id) === created) this.pending.delete(id)
        })
      this.pending.set(id, created)
      entry = created
    }
    const shared = entry
    shared.waiters++
    if (!signal) return shared.promise as Promise<T | null>
    return new Promise<T | null>((resolve, reject) => {
      const onAbort = () => {
        if (--shared.waiters === 0) shared.controller.abort(signal.reason)
        reject(signal.reason)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      shared.promise.then((v) => resolve(v as T | null), reject)
      shared.promise
        .catch(() => {})
        .finally(() => signal.removeEventListener('abort', onAbort))
    })
  }

  // The whole shard index, as [start, end) pairs (absolute offsets).
  private shardIndex(
    file: string,
    signal?: AbortSignal,
  ): Promise<Float64Array | null> {
    return this.index(
      file,
      async (s) => {
        const bytes = await this.io.getRange(
          this.path(file),
          0,
          this.shardIndexBytes,
          s,
        )
        if (!bytes) return null
        const view = new DataView(
          bytes.buffer,
          bytes.byteOffset,
          bytes.byteLength,
        )
        const out = new Float64Array(bytes.byteLength / 8)
        for (let i = 0; i < out.length; i++)
          out[i] = Number(view.getBigUint64(i * 8, true)) + this.shardIndexBytes
        return out
      },
      signal,
    )
  }

  private minishard(
    loc: ShardedLocation,
    signal?: AbortSignal,
  ): Promise<MinishardIndex | null> {
    return this.index(
      `${loc.file}#${loc.minishard}`,
      async (s) => {
        const shardIndex = await this.shardIndex(loc.file, s)
        if (!shardIndex) return null
        const start = shardIndex[loc.minishard * 2]
        const end = shardIndex[loc.minishard * 2 + 1]
        if (end <= start) return null
        let bytes = await this.io.getRange(this.path(loc.file), start, end, s)
        if (!bytes) return null
        if (this.spec.minishard_index_encoding === 'gzip')
          bytes = await gunzip(bytes)
        return decodeMinishardIndex(bytes, this.shardIndexBytes)
      },
      signal,
    )
  }

  /** The bytes stored under `key` (decoded per `data_encoding`), or undefined. */
  async read(
    key: bigint,
    signal?: AbortSignal,
  ): Promise<Uint8Array | undefined> {
    const loc = shardedLocation(key, this.spec)
    const index = await this.minishard(loc, signal)
    signal?.throwIfAborted()
    if (!index) return undefined
    const i = lookup(index, key)
    if (i < 0) return undefined
    const bytes = await this.io.getRange(
      this.path(loc.file),
      index.starts[i],
      index.ends[i],
      signal,
    )
    if (!bytes) return undefined
    return this.spec.data_encoding === 'gzip' ? gunzip(bytes) : bytes
  }
}
