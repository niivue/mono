// Chunk addressing and decoding for one Precomputed scale: where a chunk's
// bytes live (an unsharded file name or a sharded key), and how its encoded
// bytes become x-fastest voxels of one channel.

import type { PrecomputedDataType, PrecomputedScale } from './precomputedInfo'
import { gunzip } from './precomputedIo'

export type Vec3 = [number, number, number]

export const BYTES_PER_VOXEL: Record<PrecomputedDataType, number> = {
  uint8: 1,
  int8: 1,
  uint16: 2,
  int16: 2,
  uint32: 4,
  int32: 4,
  uint64: 8,
  float32: 4,
}

/** Chunks along each axis. */
export function chunkGrid(scale: PrecomputedScale): Vec3 {
  return [0, 1, 2].map((d) =>
    Math.ceil(scale.size[d] / scale.chunkSize[d]),
  ) as Vec3
}

/** Voxels of chunk `c` along each axis (edge chunks are clipped to the scale). */
export function chunkDims(scale: PrecomputedScale, c: Vec3): Vec3 {
  return [0, 1, 2].map((d) =>
    Math.min(scale.chunkSize[d], scale.size[d] - c[d] * scale.chunkSize[d]),
  ) as Vec3
}

/** An unsharded chunk's file, relative to the root: `<key>/<x0>-<x1>_<y0>-<y1>_<z0>-<z1>`. */
export function unshardedChunkPath(scale: PrecomputedScale, c: Vec3): string {
  const dims = chunkDims(scale, c)
  const span = [0, 1, 2].map((d) => {
    const start = scale.voxelOffset[d] + c[d] * scale.chunkSize[d]
    return `${start}-${start + dims[d]}`
  })
  return `${scale.key}/${span.join('_')}`
}

/**
 * The sharded key of chunk `c`: its grid position as a compressed Morton
 * code, which interleaves x, y, z bits from the lowest up and drops an axis
 * once its grid needs no more bits.
 */
export function compressedMortonCode(c: Vec3, grid: Vec3): bigint {
  const bits = grid.map((g) => (g <= 1 ? 0 : Math.ceil(Math.log2(g))))
  const maxBits = Math.max(...bits)
  let code = 0n
  let j = 0n
  for (let i = 0; i < maxBits; i++) {
    for (let d = 0; d < 3; d++) {
      if (i < bits[d]) {
        code |= BigInt(Math.floor(c[d] / 2 ** i) % 2) << j
        j++
      }
    }
  }
  if (j > 64n)
    throw new Error('precomputed: chunk grid needs more than 64 Morton bits')
  return code
}

/**
 * Decodes an image-encoded (JPEG/PNG) chunk to RGBA bytes, `width` x `height`.
 * The default uses `createImageBitmap` and an `OffscreenCanvas`, so it runs in
 * a page or a worker; supply one where neither exists (tests, Node).
 */
export type PrecomputedImageDecoder = (
  bytes: Uint8Array,
  mime: 'image/jpeg' | 'image/png',
  width: number,
  height: number,
) => Promise<Uint8ClampedArray | Uint8Array>

export const browserImageDecoder: PrecomputedImageDecoder = async (
  bytes,
  mime,
  width,
  height,
) => {
  const bitmap = await createImageBitmap(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }),
    { colorSpaceConversion: 'none', premultiplyAlpha: 'none' },
  )
  try {
    if (bitmap.width !== width || bitmap.height !== height)
      throw new Error(
        `precomputed: ${mime} chunk is ${bitmap.width}x${bitmap.height}, expected ${width}x${height}`,
      )
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx)
      throw new Error('precomputed: no 2D canvas context to decode images')
    ctx.drawImage(bitmap, 0, 0)
    return ctx.getImageData(0, 0, width, height).data
  } finally {
    bitmap.close()
  }
}

export interface DecodeChunkOptions {
  dataType: PrecomputedDataType
  numChannels: number
  channel: number
  decodeImage: PrecomputedImageDecoder
  /** Return channels 0-2 of a 3-channel uint8 chunk interleaved as RGB, not `channel`. */
  rgb?: boolean
}

/**
 * One channel of a chunk as x-fastest, then y, then z voxels (little-endian),
 * `dims` being the chunk's clipped size.
 */
export async function decodeChunk(
  scale: PrecomputedScale,
  bytes: Uint8Array,
  dims: Vec3,
  { dataType, numChannels, channel, decodeImage, rgb }: DecodeChunkOptions,
): Promise<Uint8Array> {
  const bpv = BYTES_PER_VOXEL[dataType]
  const plane = dims[0] * dims[1] * dims[2]
  switch (scale.encoding) {
    case 'raw': {
      let data = bytes
      const expected = plane * numChannels * bpv
      // Some writers store raw chunks gzipped without a Content-Encoding header.
      // Raw voxels can start with the gzip magic too: keep them when they do
      // not inflate, or inflate to the wrong size while already the right one.
      if (data[0] === 0x1f && data[1] === 0x8b) {
        const inflated = await gunzip(data).catch(() => null)
        if (
          inflated &&
          (inflated.byteLength === expected || data.byteLength !== expected)
        )
          data = inflated
      }
      if (data.byteLength !== expected)
        throw new Error(
          `precomputed: raw chunk of ${data.byteLength} bytes, expected ${expected} (${dims.join('x')} x ${numChannels} channel(s) x ${bpv} bytes)`,
        )
      if (rgb) {
        // Channel is the slowest axis: interleave the three planes.
        const out = new Uint8Array(plane * 3)
        for (let i = 0; i < plane; i++) {
          out[i * 3] = data[i]
          out[i * 3 + 1] = data[plane + i]
          out[i * 3 + 2] = data[2 * plane + i]
        }
        return out
      }
      // Channel is the slowest axis, so one channel is one contiguous run.
      const run = data.subarray(
        channel * plane * bpv,
        (channel + 1) * plane * bpv,
      )
      // Copy a part so the chunk cache does not hold the whole decoded buffer.
      return run.byteLength === run.buffer.byteLength ? run : run.slice()
    }
    case 'jpeg':
    case 'png': {
      if (dataType !== 'uint8')
        throw new Error(
          `precomputed: ${scale.encoding} chunks of ${dataType} are not supported`,
        )
      if (numChannels !== 1 && numChannels !== 3)
        throw new Error(
          `precomputed: ${scale.encoding} chunks need 1 or 3 channels`,
        )
      // z slices stacked vertically: an image dims[0] wide, dims[1] * dims[2] tall,
      // so its row-major pixels are already x, then y, then z.
      const rgba = await decodeImage(
        bytes,
        scale.encoding === 'jpeg' ? 'image/jpeg' : 'image/png',
        dims[0],
        dims[1] * dims[2],
      )
      if (rgba.length !== plane * 4)
        throw new Error(
          `precomputed: image decoder returned ${rgba.length} bytes, expected ${plane * 4}`,
        )
      if (rgb) {
        const out = new Uint8Array(plane * 3)
        for (let i = 0; i < plane; i++) {
          out[i * 3] = rgba[i * 4]
          out[i * 3 + 1] = rgba[i * 4 + 1]
          out[i * 3 + 2] = rgba[i * 4 + 2]
        }
        return out
      }
      const out = new Uint8Array(plane)
      // A grey JPEG decodes to R = G = B; channel 0 is R either way.
      const offset = numChannels === 1 ? 0 : channel
      for (let i = 0; i < plane; i++) out[i] = rgba[i * 4 + offset]
      return out
    }
    default:
      throw new Error(
        `precomputed: '${scale.encoding}' chunks are not supported yet`,
      )
  }
}
