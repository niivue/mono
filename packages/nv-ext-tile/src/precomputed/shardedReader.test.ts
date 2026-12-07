import { describe, expect, test } from 'bun:test'
import type { PrecomputedSharding } from './precomputedInfo'
import { decodeMinishardIndex, shardedLocation } from './shardedReader'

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
