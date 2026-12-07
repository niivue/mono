// MurmurHash3_x86_128 of one uint64 key, as the Neuroglancer Precomputed
// sharded format hashes chunk and segment IDs: the 8 key bytes little-endian,
// seed 0, and the LOW 64 bits of the 128-bit digest (its first two words).

const C1 = 0x239b961b
const C2 = 0xab0e9789
const C3 = 0x38b34ae5

const rotl = (x: number, r: number): number => (x << r) | (x >>> (32 - r))

function fmix(h: number): number {
  let x = h
  x ^= x >>> 16
  x = Math.imul(x, 0x85ebca6b)
  x ^= x >>> 13
  x = Math.imul(x, 0xc2b2ae35)
  x ^= x >>> 16
  return x
}

/** Low 64 bits of MurmurHash3_x86_128(`key` as 8 little-endian bytes, seed 0). */
export function murmurHash3X86_128Low64(key: bigint): bigint {
  const lo = Number(key & 0xffffffffn) | 0
  const hi = Number((key >> 32n) & 0xffffffffn) | 0
  // An 8-byte key has no 16-byte body: only the tail steps for k2 (bytes 4-7)
  // and k1 (bytes 0-3) run.
  let h1 = 0
  let h2 = 0
  let h3 = 0
  let h4 = 0
  let k2 = Math.imul(hi, C2)
  k2 = rotl(k2, 16)
  k2 = Math.imul(k2, C3)
  h2 ^= k2
  let k1 = Math.imul(lo, C1)
  k1 = rotl(k1, 15)
  k1 = Math.imul(k1, C2)
  h1 ^= k1
  h1 ^= 8
  h2 ^= 8
  h3 ^= 8
  h4 ^= 8
  h1 = (h1 + h2 + h3 + h4) | 0
  h2 = (h2 + h1) | 0
  h3 = (h3 + h1) | 0
  h4 = (h4 + h1) | 0
  h1 = fmix(h1)
  h2 = fmix(h2)
  h3 = fmix(h3)
  h4 = fmix(h4)
  h1 = (h1 + h2 + h3 + h4) | 0
  h2 = (h2 + h1) | 0
  return (BigInt(h2 >>> 0) << 32n) | BigInt(h1 >>> 0)
}
