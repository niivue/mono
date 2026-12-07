import { describe, expect, test } from 'bun:test'
import type { PrecomputedSharding } from './precomputedInfo'
import type { PrecomputedIo } from './precomputedIo'
import {
  decodeMinishardIndex,
  ShardedReader,
  shardedLocation,
} from './shardedReader'

const spec = (over: Partial<PrecomputedSharding>): PrecomputedSharding => ({
  '@type': 'neuroglancer_uint64_sharded_v1',
  preshift_bits: 0,
  hash: 'identity',
  minishard_bits: 6,
  shard_bits: 17,
  minishard_index_encoding: 'gzip',
  data_encoding: 'gzip',
  ...over,
})

describe('shardedLocation', () => {
  test('identity hash: preshift, then minishard bits, then shard bits', () => {
    // MICrONS minnie65 EM: identity, preshift 9, 6 minishard bits, 17 shard bits.
    const key = (0x1abcdn << 15n) | (0x2an << 9n) | 0x1ffn
    const loc = shardedLocation(key, spec({ preshift_bits: 9 }))
    expect(loc.minishard).toBe(0x2a)
    expect(loc.shard).toBe(0x1abcd)
    // 17 shard bits name the file with 5 hex digits.
    expect(loc.file).toBe('1abcd.shard')
  })

  test('shard names are zero padded; no shard bits is shard 0', () => {
    expect(shardedLocation(0n, spec({ shard_bits: 13 })).file).toBe(
      '0000.shard',
    )
    expect(
      shardedLocation(123n, spec({ shard_bits: 0, minishard_bits: 2 })).file,
    ).toBe('0.shard')
  })
})

describe('decodeMinishardIndex', () => {
  test('keys and offsets are delta coded; offsets follow the shard index', () => {
    // Keys 5, 7; chunk 0 at [10, 14), chunk 1 at [14 + 2, 16 + 3).
    const words = [5n, 2n, 10n, 2n, 4n, 3n]
    const bytes = new Uint8Array(words.length * 8)
    const view = new DataView(bytes.buffer)
    for (const [i, w] of words.entries()) view.setBigUint64(i * 8, w, true)
    const index = decodeMinishardIndex(bytes, 1024)
    expect([...index.keys]).toEqual([5n, 7n])
    expect([...index.starts]).toEqual([1034, 1040])
    expect([...index.ends]).toEqual([1038, 1043])
  })
})

describe('ShardedReader', () => {
  // identity hash, no minishard bits: key k lives in shard k; every shard index
  // is one empty [0, 0) minishard, so a read stops after the shard index.
  const tiny = spec({ minishard_bits: 0, shard_bits: 8 })

  test('shard indices count against the index cache budget', async () => {
    const reads: string[] = []
    const io: PrecomputedIo = {
      get: async () => undefined,
      getRange: async (path) => {
        reads.push(path)
        return new Uint8Array(16)
      },
    }
    // Room for two keys: a 16-byte shard index (16 + 64) and its empty
    // minishard (64) each.
    const reader = new ShardedReader(io, '', tiny, 2 * (80 + 64))
    for (let k = 0n; k < 100n; k++) await reader.read(k)
    reads.length = 0
    await reader.read(0n)
    // Shard 0 was evicted long ago, so it is fetched again.
    expect(reads).toEqual(['00.shard'])
    reads.length = 0
    await reader.read(99n)
    expect(reads).toEqual([])
  })

  test('an index read is aborted once every reader waiting on it is', async () => {
    const signals: AbortSignal[] = []
    const io: PrecomputedIo = {
      get: async () => undefined,
      getRange: (_path, _start, _end, signal) => {
        if (signal) signals.push(signal)
        return new Promise(() => {})
      },
    }
    const reader = new ShardedReader(io, '', tiny)
    const a = new AbortController()
    const b = new AbortController()
    const readA = reader.read(1n, a.signal)
    const readB = reader.read(1n, b.signal)
    await Promise.resolve()
    expect(signals).toHaveLength(1)
    a.abort()
    await expect(readA).rejects.toBeDefined()
    expect(signals[0].aborted).toBe(false)
    b.abort()
    await expect(readB).rejects.toBeDefined()
    expect(signals[0].aborted).toBe(true)
  })
  test('a cancelled index read that settles late is not cached', async () => {
    // Two minishards per shard: keys 0 and 1 share shard 0.
    const two = spec({ minishard_bits: 1, shard_bits: 8 })
    const pending: ((v: Uint8Array) => void)[] = []
    const reads: string[] = []
    const io: PrecomputedIo = {
      get: async () => undefined,
      getRange: (path) => {
        reads.push(path)
        if (pending.length === 2) return Promise.resolve(new Uint8Array(0))
        return new Promise((resolve) => pending.push(resolve))
      },
    }
    const reader = new ShardedReader(io, '', two)
    const a = new AbortController()
    const stale = reader.read(0n, a.signal)
    a.abort()
    await expect(stale).rejects.toBeDefined()
    const fresh = reader.read(0n)
    await Promise.resolve()
    pending[1](new Uint8Array(32))
    await fresh
    // The cancelled read now resolves with an index giving minishard 1 data.
    const staleIndex = new Uint8Array(32)
    new DataView(staleIndex.buffer).setBigUint64(24, 24n, true)
    pending[0](staleIndex)
    await new Promise((r) => setTimeout(r, 0))
    reads.length = 0
    await reader.read(1n).catch(() => {})
    expect(reads).toEqual([])
  })
})
