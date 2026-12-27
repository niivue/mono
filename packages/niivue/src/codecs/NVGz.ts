/**
 * NVGz.ts
 *
 * Handles gzip compression and decompression using the Web Streams API.
 */
import { log } from '@/logger'

export async function compress(data: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('gzip')
  const writer = stream.writable.getWriter()
  writer
    .write(new Uint8Array(data))
    .catch((e) => log.error('NVGz compress write error', e))
  const closePromise = writer
    .close()
    .catch((e) => log.error('NVGz compress close error', e))
  const response = new Response(stream.readable)
  const result = new Uint8Array(await response.arrayBuffer())
  await closePromise
  return result
}

/** Concatenate byte chunks. */
export function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0]
  let total = 0
  for (const chunk of chunks) total += chunk.byteLength
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

/** Inflate into a standalone ArrayBuffer (slices only when view is partial). */
export async function decompressToArrayBuffer(
  data: Uint8Array,
  maxBytes = Infinity,
  format?: CompressionFormat,
): Promise<ArrayBuffer> {
  const raw = await decompress(data, maxBytes, format)
  if (raw.byteOffset === 0 && raw.byteLength === raw.buffer.byteLength)
    return raw.buffer as ArrayBuffer
  return raw.buffer.slice(
    raw.byteOffset,
    raw.byteOffset + raw.byteLength,
  ) as ArrayBuffer
}

/**
 * A copy of the voxels in a detached data file, inflated if gzip. The gzip may
 * be no smaller than the raw voxels, and raw voxels may start with the gzip
 * magic. Only an exact-length file can be raw, so any other inflate failure is
 * a damaged file and must not load as voxels.
 */
export async function inflateDetached(
  data: ArrayBuffer,
  nBytes: number,
): Promise<ArrayBuffer> {
  const stored = new Uint8Array(data)
  const isGz = stored[0] === 0x1f && stored[1] === 0x8b && stored[2] === 8
  if (isGz || stored.length < nBytes) {
    try {
      return await decompressToArrayBuffer(stored)
    } catch (err) {
      if (stored.length !== nBytes) throw err
    }
  }
  return data.slice(0)
}

/** Decompress if gzip, otherwise return as-is. */
export async function maybeDecompress(
  buffer: ArrayBuffer | ArrayBufferLike | Uint8Array,
  maxBytes = Infinity,
): Promise<ArrayBuffer> {
  const view = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  if (view.byteLength >= 2 && view[0] === 0x1f && view[1] === 0x8b) {
    return decompressToArrayBuffer(view, maxBytes)
  }
  if (buffer instanceof Uint8Array) {
    if (
      buffer.byteOffset === 0 &&
      buffer.byteLength === buffer.buffer.byteLength
    )
      return buffer.buffer as ArrayBuffer
    return buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer
  }
  return buffer as ArrayBuffer
}

/**
 * Inflate gzip/zlib/raw-deflate. Throws once the output passes `maxBytes`,
 * cancelling the stream so a decompression bomb stops at the cap instead of
 * exhausting memory.
 */
export async function decompress(
  data: Uint8Array,
  maxBytes = Infinity,
  format?: CompressionFormat,
): Promise<Uint8Array> {
  const fmt: CompressionFormat =
    format ??
    (data[0] === 31 && data[1] === 139 && data[2] === 8
      ? 'gzip'
      : data[0] === 120 &&
          (data[1] === 1 ||
            data[1] === 94 ||
            data[1] === 156 ||
            data[1] === 218)
        ? 'deflate'
        : 'deflate-raw')
  // Feed bounded input slices so the decompressor, which inflates a whole write
  // before the reader sees any of it, overshoots the cap by at most a slice or
  // two of inflation (deflate peaks near 1032:1). Uncapped: one slice.
  const step = Number.isFinite(maxBytes)
    ? Math.min(65536, Math.max(1024, Math.floor(maxBytes / 1032)))
    : Math.max(1, data.byteLength)
  let pos = 0
  const reader = new ReadableStream<Uint8Array<ArrayBuffer>>(
    {
      pull(controller) {
        if (pos >= data.byteLength) return controller.close()
        // slice copies: a SharedArrayBuffer view cannot be enqueued
        controller.enqueue(data.slice(pos, pos + step))
        pos += step
      },
    },
    { highWaterMark: 0 },
  )
    .pipeThrough(new DecompressionStream(fmt))
    .getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new RangeError(`NVGz: inflated data exceeds ${maxBytes} bytes`)
    }
    chunks.push(value)
  }
  return concatBytes(chunks)
}
