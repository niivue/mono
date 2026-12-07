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

/**
 * Key reads from one sharded set. Shard and minishard indices are cached
 * (they are small and every chunk read needs them) and shared between
 * concurrent readers; the data reads themselves honour each caller's signal.
 */
export class ShardedReader {
  private readonly shardIndexBytes: number
  // Absent shards cache as null, so a sparse volume does not ask again.
  private readonly shardIndices = new Map<
    string,
    Promise<Float64Array | null>
  >()
  private readonly minishards: ByteLru<string, MinishardIndex | null>
  private readonly pendingMinishards = new Map<
    string,
    Promise<MinishardIndex | null>
  >()

  constructor(
    private readonly io: PrecomputedIo,
    /** The set's directory, relative to the root, without a trailing slash. */
    private readonly dir: string,
    private readonly spec: PrecomputedSharding,
    indexCacheBytes = 32 * 1024 * 1024,
  ) {
    this.shardIndexBytes = 16 * 2 ** spec.minishard_bits
    this.minishards = new ByteLru(indexCacheBytes, (v) =>
      v ? v.keys.byteLength * 3 + 64 : 64,
    )
  }

  private path(file: string): string {
    return this.dir ? `${this.dir}/${file}` : file
  }

  // The whole shard index, as [start, end) pairs (absolute offsets).
  private shardIndex(file: string): Promise<Float64Array | null> {
    let pending = this.shardIndices.get(file)
    if (!pending) {
      pending = this.io
        .getRange(this.path(file), 0, this.shardIndexBytes)
        .then((bytes) => {
          if (!bytes) return null
          const view = new DataView(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          )
          const out = new Float64Array(bytes.byteLength / 8)
          for (let i = 0; i < out.length; i++)
            out[i] =
              Number(view.getBigUint64(i * 8, true)) + this.shardIndexBytes
          return out
        })
      // A failed read is not cached: the next chunk retries it.
      pending.catch(() => this.shardIndices.delete(file))
      this.shardIndices.set(file, pending)
    }
    return pending
  }

  private async minishard(
    loc: ShardedLocation,
  ): Promise<MinishardIndex | null> {
    const id = `${loc.file}#${loc.minishard}`
    if (this.minishards.has(id)) return this.minishards.get(id) ?? null
    let pending = this.pendingMinishards.get(id)
    if (!pending) {
      pending = (async (): Promise<MinishardIndex | null> => {
        const shardIndex = await this.shardIndex(loc.file)
        if (!shardIndex) return null
        const start = shardIndex[loc.minishard * 2]
        const end = shardIndex[loc.minishard * 2 + 1]
        if (end <= start) return null
        let bytes = await this.io.getRange(this.path(loc.file), start, end)
        if (!bytes) return null
        if (this.spec.minishard_index_encoding === 'gzip')
          bytes = await gunzip(bytes)
        return decodeMinishardIndex(bytes, this.shardIndexBytes)
      })()
      this.pendingMinishards.set(id, pending)
      pending
        .then((index) => this.minishards.set(id, index))
        .catch(() => {})
        .finally(() => this.pendingMinishards.delete(id))
    }
    return pending
  }

  /** The bytes stored under `key` (decoded per `data_encoding`), or undefined. */
  async read(
    key: bigint,
    signal?: AbortSignal,
  ): Promise<Uint8Array | undefined> {
    const loc = shardedLocation(key, this.spec)
    const index = await this.minishard(loc)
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
