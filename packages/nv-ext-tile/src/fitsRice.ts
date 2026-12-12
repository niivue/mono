// FITS tiled-image convention, sections 4 and 6.1.
export function ricePixels(
  bytes: Uint8Array,
  count: number,
  size: number,
  block: number,
) {
  const out =
    size === 1
      ? new Uint8Array(count)
      : size === 2
        ? new Int16Array(count)
        : new Int32Array(count)
  const fsBits = size === 1 ? 3 : size === 2 ? 4 : 5
  // This code means the block's differences are stored plain.
  const directCode = size === 4 ? 25 : size * 8 - 2
  let at = 0
  let bits = 0
  let buffer = 0
  const take = (n: number) => {
    while (bits < n) {
      if (at >= bytes.length) throw new Error('Short Rice tile')
      buffer = buffer * 256 + bytes[at++]
      bits += 8
    }
    bits -= n
    const divisor = 1 << bits
    const value = Math.floor(buffer / divisor)
    buffer -= value * divisor
    return value
  }
  let last = take(size * 8)
  for (let i = 0; i < count; ) {
    const fs = take(fsBits) - 1
    const end = Math.min(count, i + block)
    if (fs === -1) {
      out.fill(last, i, end)
      i = end
      continue
    }
    if (fs > directCode) throw new Error('Invalid Rice block')
    if (fs === directCode) {
      for (; i < end; i++) {
        const delta = take(size * 8)
        last = (last + ((delta >>> 1) ^ -(delta & 1))) | 0
        out[i] = last
      }
      continue
    }
    for (; i < end; i++) {
      let zeros = 0
      while (!buffer) {
        zeros += bits
        if (at >= bytes.length) throw new Error('Short Rice tile')
        buffer = bytes[at++]
        bits = 8
      }
      const left = 31 - Math.clz32(buffer)
      zeros += bits - left - 1
      buffer ^= 1 << left
      bits = left
      const delta = (zeros << fs) | take(fs)
      last = (last + ((delta >>> 1) ^ -(delta & 1))) | 0
      out[i] = last
    }
  }
  return out
}

// The convention fixes this Park-Miller sequence and its float32 rounding.
const random = new Float32Array(10000)
let seed = 1
for (let i = 0; i < random.length; i++) {
  seed = (16807 * seed) % 2147483647
  random[i] = seed / 2147483647
}

export function unquantize(
  raw: ArrayLike<number>,
  scale: number,
  zero: number,
  blank: number,
  rowSeed: number,
  exactZero: boolean,
  physicalZero: number,
) {
  const out = new Float32Array(raw.length)
  if (rowSeed < 0) {
    for (let i = 0; i < out.length; i++)
      out[i] = raw[i] === blank ? Number.NaN : raw[i] * scale + zero
    return out
  }
  // SUBTRACTIVE_DITHER_2 reserves this value for an exact zero.
  const zeroCode = exactZero ? -2147483646 : Number.NaN
  let seed = rowSeed % random.length
  let next = Math.floor(random[seed] * 500)
  for (let i = 0; i < out.length; i++) {
    const v = raw[i]
    out[i] =
      v === blank
        ? Number.NaN
        : v === zeroCode
          ? physicalZero
          : (v - random[next] + 0.5) * scale + zero
    if (++next === random.length) {
      seed = (seed + 1) % random.length
      next = Math.floor(random[seed] * 500)
    }
  }
  return out
}
