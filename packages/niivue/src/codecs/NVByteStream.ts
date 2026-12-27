/**
 * Forward-only reader over one source: a URL (one GET), a Blob/File, or a
 * stream. A gzip source, found by its magic bytes rather than its name, is
 * inflated with the native `DecompressionStream` as it is read; `close` stops
 * the download and the inflation, so a reader takes only the bytes it asks for.
 * An uncompressed Blob is read by `slice`, so it can exceed 2 GiB.
 */

import { bareUrl } from '@/NVLoader'
import { concatBytes } from './NVGz'

const isGzip = (b: Uint8Array): boolean => b[0] === 0x1f && b[1] === 0x8b
// Deflate expands at most ~1032:1, so a compressed length bounds the output.
const MAX_INFLATE_RATIO = 1032
// Chromium cannot read 2 GiB from a Blob at once.
const BLOB_CHUNK_BYTES = 2 ** 28
const INFLATE_SLICE_BYTES = 2 ** 16

// DecompressionStream's writable is typed `BufferSource`, wider than
// `Uint8Array`, which trips pipeThrough's invariant check; we only write bytes.
const gunzip = (stream: ReadableStream<Uint8Array>) =>
  stream
    .pipeThrough(
      // WebKit delivers up to 20 MB at once and inflates each write whole,
      // which runs out of memory on a sparse map.
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          for (let i = 0; i < chunk.length; i += INFLATE_SLICE_BYTES)
            controller.enqueue(chunk.subarray(i, i + INFLATE_SLICE_BYTES))
        },
      }),
    )
    .pipeThrough(
      new DecompressionStream('gzip') as unknown as ReadableWritablePair<
        Uint8Array,
        Uint8Array
      >,
    )

export class ByteStream {
  /** Bytes consumed so far, inflated. */
  private pos = 0
  /** True when the source was gzip and is being inflated. */
  gzip = false
  /** Source length in bytes when known and not gzip (Blob size, or an
   * unencoded response's Content-Length). */
  size?: number
  /** Most bytes the source can yield: a read is never allocated past it, so a
   * header claiming more than the file holds cannot force a huge buffer. */
  private limit = Number.POSITIVE_INFINITY
  private tail: Uint8Array = new Uint8Array()

  private constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array> | null,
    private readonly blob: Blob | null = null,
  ) {}

  /** Throws on an HTTP error. */
  static async open(src: string | Blob): Promise<ByteStream> {
    if (src instanceof Blob) {
      const magic = new Uint8Array(await src.slice(0, 2).arrayBuffer())
      if (!isGzip(magic))
        return Object.assign(new ByteStream(null, src), {
          size: src.size,
          limit: src.size,
        })
      return Object.assign(new ByteStream(gunzip(src.stream()).getReader()), {
        gzip: true,
        limit: src.size * MAX_INFLATE_RATIO,
      })
    }
    const response = await fetch(src)
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new Error(
        `fetchVolume failed to load ${bareUrl(src)}: ${response.status} ${response.statusText}`,
      )
    }
    const length = response.headers.get('content-length')
    // Cross-origin hides Content-Encoding; a compressed length then just
    // fails to match whatever it is compared with.
    const size =
      length && !response.headers.get('content-encoding') ? +length : undefined
    // Nor can a CORS length bound allocations: it may count compressed bytes.
    const bound = response.type === 'cors' ? Infinity : (size ?? Infinity)
    const raw = new ByteStream(response.body.getReader())
    // Peek the magic: hold the first chunks as the unread tail.
    let head: Uint8Array = new Uint8Array()
    while (head.length < 2) {
      const chunk = await raw.next()
      if (!chunk) break
      head = head.length ? concatBytes([head, chunk]) : chunk
    }
    raw.tail = head
    if (!isGzip(head)) return Object.assign(raw, { size, limit: bound })
    const rest = new ReadableStream<Uint8Array>(
      {
        pull: async (c) => {
          const chunk = await raw.next()
          if (chunk) c.enqueue(chunk)
          else c.close()
        },
        cancel: () => raw.close(),
      },
      { highWaterMark: 0 },
    )
    return Object.assign(new ByteStream(gunzip(rest).getReader()), {
      gzip: true,
      limit: bound * MAX_INFLATE_RATIO,
    })
  }

  /** The next chunk, the held tail first; null at the end. */
  private async next(): Promise<Uint8Array | null> {
    if (this.tail.length) {
      const chunk = this.tail
      this.tail = new Uint8Array()
      return chunk
    }
    for (;;) {
      const result = await this.reader?.read()
      if (!result || result.done) return null
      if (result.value.length) return result.value
    }
  }

  /** Fill `out` from the current position; fewer bytes only at the end. */
  async readInto(out: Uint8Array): Promise<number> {
    let n = 0
    while (this.blob && n < out.length) {
      const at = this.pos + n
      const bytes = await this.blob
        .slice(at, at + Math.min(BLOB_CHUNK_BYTES, out.length - n))
        .arrayBuffer()
      if (!bytes.byteLength) break
      out.set(new Uint8Array(bytes), n)
      n += bytes.byteLength
    }
    while (!this.blob && n < out.length) {
      const chunk = await this.next()
      if (!chunk) break
      const take = Math.min(out.length - n, chunk.length)
      out.set(chunk.subarray(0, take), n)
      if (take < chunk.length) this.tail = chunk.subarray(take)
      n += take
    }
    this.pos += n
    return n
  }

  /** The next `length` bytes, as a fresh buffer at byteOffset 0; shorter only
   * at the end. A RangeError (no room for the buffer) consumes nothing. */
  async read(length: number): Promise<Uint8Array> {
    const size = Math.max(0, Math.min(length, this.limit - this.pos))
    if (this.blob && size <= BLOB_CHUNK_BYTES) {
      const end = this.pos + size
      const bytes = await this.blob.slice(this.pos, end).arrayBuffer()
      this.pos = end
      return new Uint8Array(bytes)
    }
    let out: Uint8Array
    try {
      out = new Uint8Array(size)
    } catch {
      // Firefox throws the string "out of memory".
      throw new RangeError(`no room for ${size} bytes`)
    }
    const n = await this.readInto(out)
    return n < out.length ? out.slice(0, n) : out
  }

  /** Stop reading; cancels the download and the inflation. */
  async close(): Promise<void> {
    this.tail = new Uint8Array()
    await this.reader?.cancel().catch(() => {})
  }
}
