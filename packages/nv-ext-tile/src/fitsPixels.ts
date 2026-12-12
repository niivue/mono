import { swapBytesInPlace } from '@niivue/niivue'

/** Sample arrays by BITPIX. */
export const RAW = {
  8: Uint8Array,
  16: Int16Array,
  32: Int32Array,
  64: BigInt64Array,
  [-32]: Float32Array,
  [-64]: Float64Array,
}
export type Bitpix = keyof typeof RAW

export interface FitsPixelFormat {
  bitpix: Bitpix
  scale: number
  zero: number
  /** Stored value of a missing pixel, exact for 64-bit integers. */
  blank?: bigint
}

/**
 * Big-endian samples as float32 physical values, NaN where blank.
 * ponytail: float32 rounds integers past 2^24 and float64; keep the stored type
 * when a file's exact IDs, flags, dates or huge values (past 3.4e38) matter.
 */
export function decodeSamples(
  bytes: Uint8Array,
  format: FitsPixelFormat,
): Float32Array {
  return physicalSamples(rawSamples(bytes, format.bitpix), format)
}

export function rawSamples(bytes: Uint8Array, bitpix: Bitpix) {
  const size = Math.abs(bitpix) / 8
  // A copy: aligned, and safe to swap in place.
  const owned = bytes.slice()
  if (size > 1) swapBytesInPlace(owned, size)
  return new RAW[bitpix](owned.buffer)
}

export function physicalSamples(
  raw: ReturnType<typeof rawSamples>,
  { scale, zero, blank }: FitsPixelFormat,
) {
  const isIdentity = scale === 1 && zero === 0
  if (raw instanceof Float32Array && isIdentity) return raw
  const out = new Float32Array(raw.length)
  if (raw instanceof BigInt64Array) {
    // Offset as integers: unsigned 64-bit data is stored minus 2^63.
    const isOffset = scale === 1 && Number.isInteger(zero)
    const offset = isOffset ? BigInt(zero) : 0n
    const rest = isOffset ? 0 : zero
    for (let i = 0; i < raw.length; i++) {
      const v = raw[i] as bigint
      out[i] = v === blank ? Number.NaN : Number(v + offset) * scale + rest
    }
  } else if (blank !== undefined) {
    const missing = Number(blank)
    for (let i = 0; i < raw.length; i++) {
      const v = raw[i]
      out[i] = v === missing ? Number.NaN : v * scale + zero
    }
  } else {
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] * scale + zero
  }
  return out
}
