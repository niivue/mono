import { describe, expect, test } from 'bun:test'
import { murmurHash3X86_128Low64 } from './murmurHash3'

// Reference values: Python mmh3.hash_bytes(key.to_bytes(8, 'little'), 0,
// x64arch=False), low 8 bytes read little-endian.
const VECTORS: [bigint, bigint][] = [
  [0n, 0x4772b084e028ae41n],
  [1n, 0xe8bd67d616d4ce9an],
  [2n, 0xd62f9cd21b013f5an],
  [0x123456789abcdef0n, 0x535693d33dd34552n],
  [864691134064155671n, 0x1607ce564acc135dn],
  [0xffffffffffffffffn, 0x574f66bd212b5d1an],
]

describe('murmurHash3X86_128Low64', () => {
  test.each(VECTORS)('key %p', (key, expected) => {
    expect(murmurHash3X86_128Low64(key)).toBe(expected)
  })
})
