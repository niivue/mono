/**
 * Random access to one source, a URL or a Blob/File, gzip or not. Gzip can only
 * be read from certain points: between two deflate blocks, with the 32 KiB
 * before them. This keeps such points as it reads, or takes them from an index
 * (`.gzidx`), and starts again from the nearest with an HTTP Range request.
 */

import { log } from '@/logger'
import { bareUrl, fetchOk } from '@/NVLoader'
import { createInflater, type Inflater } from './inflater'
import { concatBytes } from './NVGz'

const WINDOW_BYTES = 32768
/** Keep the windows of a source within 32 MiB, and points at least 1 MiB apart. */
const MAX_POINTS = 1024
const MIN_SPACING = 2 ** 20
/** Browsers allow about 6 connections to a host, so give up an idle one. */
const IDLE_MS = 1000

interface Point {
  /** Offset in the original data. */
  at: number
  /** Offset in the source of the first whole byte. */
  next: number
  /** Bits of the byte before it that belong to the block; -1 at a gzip header. */
  bits: number
  window: Uint8Array
}

const START: Point = { at: 0, next: 0, bits: -1, window: new Uint8Array() }

/**
 * The points of a `.gzidx` index, as written by `pingz --index` (without
 * windows, as its blocks are independent) and the Python package indexed_gzip.
 */
function parseIndex(buffer: ArrayBuffer, sourceSize?: number): Point[] {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const uint64 = (at: number) => Number(view.getBigUint64(at, true))
  if (
    bytes.length < 35 ||
    new TextDecoder('latin1').decode(bytes.subarray(0, 6)) !== 'GZIDX\x01' ||
    view.getUint32(27, true) !== WINDOW_BYTES
  )
    throw new Error('not a .gzidx index')
  if (sourceSize !== undefined && uint64(7) !== sourceSize)
    throw new Error('the .gzidx index belongs to another file')
  const points = [START]
  const count = view.getUint32(31, true)
  let windowAt = 35 + 18 * count
  for (let i = 0; i < count; i++) {
    const entry = 35 + 18 * i
    const hasWindow = bytes[entry + 17] !== 0
    const window = hasWindow
      ? bytes.subarray(windowAt, windowAt + WINDOW_BYTES)
      : new Uint8Array()
    if (hasWindow) windowAt += WINDOW_BYTES
    const at = uint64(entry + 8)
    // The data starts at the gzip header, whose checksum is then verified.
    if (at > 0)
      points.push({ at, next: uint64(entry), bits: bytes[entry + 16], window })
  }
  if (windowAt > bytes.length) throw new Error('the .gzidx index is cut off')
  return points
}

export class SeekStream {
  /** Source length in bytes, when known. */
  size?: number
  private inflater: Inflater | null = null
  private points = [START]
  private spacing = MIN_SPACING
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private request = new AbortController()
  /** Read, but not yet used. */
  private chunk: Uint8Array = new Uint8Array()
  /** Position in the original data, and in the source. */
  private at = 0
  private next = 0
  private hasRanges = true
  private pending: Promise<unknown> = Promise.resolve()
  private idle?: ReturnType<typeof setTimeout>

  private constructor(
    private readonly src: string | Blob,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  static async open(
    src: string | Blob,
    fetchImpl?: typeof fetch,
    index?: string | Blob,
  ): Promise<SeekStream> {
    const stream = new SeekStream(src, fetchImpl)
    try {
      await stream.start(0)
      stream.at = 0
      while (stream.chunk.length < 2 && (await stream.pull())) {}
      if (stream.chunk[0] === 0x1f && stream.chunk[1] === 0x8b) {
        stream.inflater = await createInflater()
        stream.inflater.pz_start(-1, 0, 0)
        if (index)
          await stream.useIndex(index).catch((error) => {
            log.warn('reading without the .gzidx index', error)
          })
      }
      return stream
    } catch (error) {
      stream.close()
      throw error
    }
  }

  private async useIndex(index: string | Blob): Promise<void> {
    const source =
      typeof index === 'string' ? await fetchOk(index, this.fetchImpl) : index
    this.points = parseIndex(await source.arrayBuffer(), this.size)
  }

  get isGzip(): boolean {
    return this.inflater !== null
  }

  /** Space the points kept from now on for this much original data. */
  spacePoints(bytes: number): void {
    this.spacing = Math.max(MIN_SPACING, bytes / MAX_POINTS)
  }

  /** `length` bytes of the original data, in a buffer of their own. Reads are
   * done in turn. Rejects if the data ends before. */
  read(
    offset: number,
    length: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const result = this.pending.then(async () => {
      signal?.throwIfAborted()
      clearTimeout(this.idle)
      // Also stops a stalled download, for which the next read would wait.
      const close = () => this.close()
      signal?.addEventListener('abort', close)
      try {
        return await this.fill(offset, length)
      } catch {
        this.close()
        signal?.throwIfAborted()
        // A server may drop a connection that was not read for a while.
        return await this.fill(offset, length)
      } finally {
        signal?.removeEventListener('abort', close)
        this.idle = setTimeout(close, IDLE_MS)
      }
    })
    this.pending = result.catch(() => {})
    return result
  }

  /** Stop the download. A later read starts another. */
  close(): void {
    clearTimeout(this.idle)
    this.request.abort()
    this.reader?.cancel().catch(() => {})
    this.reader = null
  }

  /** Read the source from `next`, or its start if the server has no ranges.
   * The caller then sets `at`. */
  private async start(next: number): Promise<void> {
    this.close()
    this.at = Infinity // start again if this fails
    this.chunk = new Uint8Array()
    let body: ReadableStream<Uint8Array> | null
    if (this.src instanceof Blob) {
      this.size = this.src.size
      body = this.src.slice(next).stream()
    } else {
      this.request = new AbortController()
      // Also for the whole file, as the browser then asks for no encoding.
      const response = await fetchOk(this.src, this.fetchImpl, {
        headers: { Range: `bytes=${next}-` },
        signal: this.request.signal,
      })
      body = response.body
      this.hasRanges = response.status === 206
      if (!this.hasRanges) next = 0
      const length = response.headers.get('content-length')
      const size = length ? next + Number(length) : undefined
      if (
        response.headers.get('content-encoding') ||
        (this.size !== undefined && size !== undefined && size !== this.size)
      ) {
        await body?.cancel()
        throw new Error(`${bareUrl(this.src)} changed, or is encoded`)
      }
      this.size ??= size
    }
    this.reader = body?.getReader() ?? null
    this.next = next
  }

  /** Add to the unused input. False at the end of the source. */
  private async pull(): Promise<boolean> {
    const result = await this.reader?.read()
    if (!result || result.done) return false
    this.chunk = this.chunk.length
      ? concatBytes([this.chunk, result.value])
      : result.value
    return true
  }

  /** Go to the last point at or before `offset`, unless reading on is as good. */
  private async seek(offset: number): Promise<void> {
    const isBehind = !this.reader || offset < this.at
    if (!isBehind && !this.hasRanges) return
    if (!this.inflater) {
      if (isBehind || offset > this.at + MIN_SPACING) {
        await this.start(offset)
        this.at = this.next
      }
      return
    }
    let point = this.points.findLast((p) => p.at <= offset) ?? START
    if (!isBehind && point.at <= this.at) return
    const first = point.next - (point.bits > 0 ? 1 : 0)
    await this.start(first)
    if (this.next !== first) point = START
    let lastByte = 0
    if (point.bits > 0) {
      if (!this.chunk.length) await this.pull()
      lastByte = this.chunk[0]
      this.chunk = this.chunk.subarray(1)
      this.next++
    }
    const { window } = point
    const pz = this.inflater
    new Uint8Array(
      pz.memory.buffer,
      pz.pz_window_buffer() + WINDOW_BYTES - window.length,
      window.length,
    ).set(window)
    if (pz.pz_start(point.bits, lastByte, window.length))
      throw new Error('cannot start from this point of the gzip file')
    this.at = point.at
  }

  private async fill(
    offset: number,
    length: number,
  ): Promise<Uint8Array<ArrayBuffer>> {
    await this.seek(offset)
    const out = new Uint8Array(length)
    const end = offset + length
    while (this.at < end) {
      if (!this.chunk.length) {
        if (!(await this.pull())) throw new Error('the file is cut off')
        continue
      }
      // Ends at `offset`, or `end`: output is never kept for a later read.
      const room = (this.at < offset ? offset : end) - this.at
      const data = this.inflater
        ? this.inflate(this.inflater, room)
        : this.take(room)
      if (this.at >= offset) out.set(data, this.at - offset)
      this.at += data.length
      if (this.inflater) this.keepPoint(this.inflater)
    }
    return out
  }

  private take(length: number): Uint8Array {
    const data = this.chunk.subarray(0, length)
    this.chunk = this.chunk.subarray(data.length)
    this.next += data.length
    return data
  }

  /** A view of the next output, valid until the next call. */
  private inflate(pz: Inflater, room: number): Uint8Array {
    const size = pz.pz_buffer_size()
    const input = this.chunk.subarray(0, size)
    new Uint8Array(pz.memory.buffer, pz.pz_input()).set(input)
    const length = pz.pz_inflate(input.length, Math.min(room, size))
    if (length < 0) throw new Error('the gzip file is damaged, or ends early')
    this.take(pz.pz_used())
    return new Uint8Array(pz.memory.buffer, pz.pz_output(), length)
  }

  private keepPoint(pz: Inflater): void {
    const bits = pz.pz_bits()
    const last = this.points[this.points.length - 1]
    if (bits < 0 || this.at < last.at + this.spacing) return
    const window = new Uint8Array(
      pz.memory.buffer,
      pz.pz_window_buffer(),
      pz.pz_window(),
    ).slice()
    this.points.push({ at: this.at, next: this.next, bits, window })
  }
}
