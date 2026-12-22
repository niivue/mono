/**
 * A zipped Zarr store (`.ozx`, RFC-9, or `.zip`) read in place: the directory
 * at the archive's end once, then each key's own byte range. Entries should be
 * stored, not deflated: a deflated one is read and inflated whole, for a range
 * of a shard too.
 */
import { readCapped, settleBy } from '@niivue/niivue'
import type * as zarr from '@niivue/zarrita-rs/inline'
import {
  MAX_BODY,
  rangeReplyError,
  refuseReply,
  slideFetch,
} from '../rangeFetch'
import type { ZarrFetch } from './omeZarrLoader'

export const ZIP_URL = /^[^?#]*\.(ozx|zip)([?#]|$)/i

interface Entry {
  /** Of the local header. */
  offset: number
  nameBytes: number
  /** Bytes in the archive, and inflated. */
  packed: number
  size: number
  /** CRC-32 of the inflated bytes. */
  crc: number
  method: number
  isEncrypted: boolean
  /** Of the data, once its local header has been read. */
  data?: number
  /** Where the next entry's local header, or the directory, starts. */
  end: number
}

/** `length` bytes from `offset`; a negative `offset` reads the file's last `length` (or all of it). */
type Read = (
  offset: number,
  length: number,
  signal?: AbortSignal,
) => Promise<Uint8Array>

const view = (b: Uint8Array) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength)

const EOCD = 22
const EOCD64 = 56
const LOCATOR64 = 20
// The end record with the longest comment.
const TAIL = EOCD + 0xffff + EOCD64 + LOCATOR64
// Extra bytes of a local header read along with its data: all but padded
// archives fit. The directory after the last entry is longer than this, so the
// read stays inside the file.
const EXTRA = 64

const blobRead =
  (blob: Blob): Read =>
  async (offset, length) =>
    new Uint8Array(
      await (offset < 0
        ? blob.slice(Math.max(0, blob.size - length))
        : blob.slice(offset, offset + length)
      ).arrayBuffer(),
    )

function urlRead(url: string, fetchImpl?: ZarrFetch): Read {
  const href = new URL(url, globalThis.location?.href).href
  const send = slideFetch(fetchImpl)
  const range = async (
    offset: number,
    length: number,
    signal?: AbortSignal,
  ) => {
    const header = `bytes=${offset}-${offset + length - 1}`
    const response = await send(href, {
      headers: { Range: header },
      signal,
      cache: 'no-store', // see omeZarrFetchStore
    })
    if (!response.ok)
      return refuseReply(response, `${url}: HTTP ${response.status}`)
    const refused = rangeReplyError(response, header)
    if (refused)
      return refuseReply(
        response,
        `${url}: the server does not serve byte ranges (${refused.kind})`,
      )
    return readCapped(response, length)
  }
  return async (offset, length, signal) => {
    if (offset >= 0) return range(offset, length, signal)
    // Not a suffix range: some hosts answer one with the whole file or its head.
    const head = await send(href, { method: 'HEAD', signal })
    if (!head.ok) throw new Error(`${url}: HTTP ${head.status}`)
    const size = Number(head.headers.get('content-length'))
    if (!size) throw new Error(`${url}: the server does not state its size`)
    return range(Math.max(0, size - length), Math.min(size, length), signal)
  }
}

async function readDirectory(read: Read, name: string, signal?: AbortSignal) {
  const fail = (why: string) => new Error(`${name}: ${why}`)
  const tail = await read(-1, TAIL, signal)
  const t = view(tail)
  let end = tail.length - EOCD
  while (
    end >= 0 &&
    !(
      t.getUint32(end, true) === 0x06054b50 &&
      end + EOCD + t.getUint16(end + 20, true) === tail.length
    )
  )
    end--
  if (end < 0) throw fail('not a ZIP archive, or an incomplete one')
  let count = t.getUint16(end + 10, true)
  let bytes = t.getUint32(end + 12, true)
  let start = t.getUint32(end + 16, true)
  const locator = end - LOCATOR64
  if (locator >= 0 && t.getUint32(locator, true) === 0x07064b50) {
    const at = Number(t.getBigUint64(locator + 8, true))
    const r = view(await read(at, EOCD64, signal))
    if (r.byteLength < EOCD64 || r.getUint32(0, true) !== 0x06064b50)
      throw fail('damaged ZIP64 end record')
    count = Number(r.getBigUint64(32, true))
    bytes = Number(r.getBigUint64(40, true))
    start = Number(r.getBigUint64(48, true))
  }
  if (bytes > MAX_BODY)
    throw fail(
      `a ZIP directory of ${bytes} bytes (${count} entries): use shards`,
    )
  const d = bytes ? await read(start, bytes, signal) : new Uint8Array()
  if (d.length !== bytes) throw fail('incomplete ZIP directory')
  const v = view(d)
  const text = new TextDecoder()
  const entries = new Map<string, Entry>()
  let p = 0
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes || v.getUint32(p, true) !== 0x02014b50)
      throw fail('damaged ZIP directory')
    const nameBytes = v.getUint16(p + 28, true)
    const extraAt = p + 46 + nameBytes
    const next = extraAt + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
    if (next > bytes) throw fail('damaged ZIP directory')
    const e: Entry = {
      offset: v.getUint32(p + 42, true),
      nameBytes,
      packed: v.getUint32(p + 20, true),
      size: v.getUint32(p + 24, true),
      crc: v.getUint32(p + 16, true),
      method: v.getUint16(p + 10, true),
      isEncrypted: (v.getUint16(p + 8, true) & 1) !== 0,
      end: start,
    }
    // ZIP64 extra field: only the values that overflow, in this order.
    for (
      let x = extraAt, stop = extraAt + v.getUint16(p + 30, true);
      x + 4 <= stop;
      x += 4 + v.getUint16(x + 2, true)
    ) {
      if (v.getUint16(x, true) !== 1) continue
      let q = x + 4
      const last = Math.min(stop, q + v.getUint16(x + 2, true))
      for (const key of ['size', 'packed', 'offset'] as const) {
        if (e[key] !== 0xffffffff) continue
        if (q + 8 > last) throw fail('damaged ZIP64 entry')
        e[key] = Number(v.getBigUint64(q, true))
        q += 8
      }
    }
    if (e.method === 0 && e.size !== e.packed) throw fail('damaged ZIP entry')
    if (e.offset + 30 + nameBytes + e.packed > start)
      throw fail('incomplete ZIP archive')
    entries.set(text.decode(d.subarray(p + 46, extraAt)), e)
    p = next
  }
  // Such as a count past 65,535 without ZIP64: a lost entry would read as empty.
  if (p !== bytes) throw fail('damaged ZIP directory')
  const byOffset = [...entries.values()].sort((a, b) => a.offset - b.offset)
  for (let i = 1; i < byOffset.length; i++)
    (byOffset[i - 1] as Entry).end = (byOffset[i] as Entry).offset
  // The folders with Zarr metadata. The store's holds the others: RFC-9's
  // root, else the one a zipped folder adds.
  const folders = [...entries.keys()].flatMap(
    (key) =>
      /^(.*\/|)(zarr\.json|\.zgroup|\.zattrs|\.zarray)$/.exec(key)?.[1] ?? [],
  )
  if (!folders.length) throw fail('the ZIP archive holds no Zarr store')
  const root = folders.reduce((a, b) => (b.length < a.length ? b : a))
  return { entries, root, isOne: folders.every((f) => f.startsWith(root)) }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function crc32(bytes: Uint8Array): number {
  let c = -1
  for (let i = 0; i < bytes.length; i++)
    c = (CRC_TABLE[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8)
  return ~c >>> 0
}

const inflate = (bytes: Uint8Array, size: number, signal?: AbortSignal) =>
  readCapped(
    new Response(
      new Blob([bytes as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw')),
    ),
    size,
    signal,
  )

/** The Zarr store in a ZIP archive: a URL whose server serves byte ranges, or a local file. */
export function zipStore(
  source: string | Blob,
  fetchImpl?: ZarrFetch,
): zarr.AsyncReadable & {
  getRange: NonNullable<zarr.AsyncReadable['getRange']>
} {
  const name =
    typeof source === 'string'
      ? source
      : source instanceof File
        ? source.name
        : 'ZIP'
  const read =
    typeof source === 'string' ? urlRead(source, fetchImpl) : blobRead(source)
  let directory: Awaited<ReturnType<typeof readDirectory>> | undefined
  // Shared by concurrent readers, stopped when the last leaves; a failure is not kept.
  let finding:
    | {
        job: ReturnType<typeof readDirectory>
        readers: number
        stop: AbortController
      }
    | undefined
  const find = async (key: string, signal?: AbortSignal) => {
    if (!directory) {
      if (!finding) {
        const stop = new AbortController()
        finding = {
          job: readDirectory(read, name, stop.signal),
          readers: 0,
          stop,
        }
      }
      const job = finding
      job.readers++
      try {
        directory = await settleBy(signal, job.job)
      } finally {
        if (--job.readers === 0 && finding === job) {
          finding = undefined
          if (!directory) job.stop.abort()
        }
      }
    }
    const { entries, root, isOne } = directory
    if (!isOne)
      throw new Error(`${name}: the ZIP archive holds several Zarr stores`)
    const e = entries.get(root + key.slice(1))
    if (e && (e.isEncrypted || (e.method !== 0 && e.method !== 8)))
      throw new Error(
        `${name}: ${key} is encrypted or uses ZIP method ${e.method}`,
      )
    return e
  }
  /** Where the data starts, from the local header. */
  const dataStart = (e: Entry, header: Uint8Array): number => {
    const h = view(header)
    if (header.length < 30 || h.getUint32(0, true) !== 0x04034b50)
      throw new Error(`${name}: damaged ZIP entry`)
    const data = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true)
    // A local extra field that grew would shift ranges into the next entry.
    if (data + e.packed > e.end) throw new Error(`${name}: damaged ZIP entry`)
    e.data = data
    return data
  }
  const exact = async (
    offset: number,
    length: number,
    signal?: AbortSignal,
  ) => {
    const bytes = await read(offset, length, signal)
    if (bytes.length !== length)
      throw new Error(`${name}: ${bytes.length} of ${length} bytes`)
    return bytes
  }
  const whole = async (e: Entry, signal?: AbortSignal) => {
    if (e.method === 8 && Math.max(e.packed, e.size) > MAX_BODY)
      throw new Error(`${name}: a ${e.size}-byte entry is deflated: store it`)
    if (e.packed === 0) return new Uint8Array()
    let packed: Uint8Array
    if (e.data !== undefined) packed = await exact(e.data, e.packed, signal)
    else {
      // Header and data in one read.
      const got = await exact(
        e.offset,
        30 + e.nameBytes + EXTRA + e.packed,
        signal,
      )
      const at = dataStart(e, got) - e.offset
      packed =
        at + e.packed <= got.length
          ? got.subarray(at, at + e.packed)
          : await exact(e.offset + at, e.packed, signal) // a padded header
    }
    const damaged = new Error(`${name}: damaged ZIP entry`)
    const bytes = e.method
      ? await inflate(packed, e.size, signal).catch((error) => {
          throw signal?.aborted ? error : damaged
        })
      : packed
    if (bytes.length !== e.size || crc32(bytes) !== e.crc) throw damaged
    return bytes
  }
  // Deflated entries being read for ranges. A shard's chunks are asked for
  // together: one inflation serves them, and stops when the last reader leaves.
  const inflating = new Map<
    Entry,
    { bytes: Promise<Uint8Array>; readers: number; stop: AbortController }
  >()
  const inflated = async (e: Entry, signal?: AbortSignal) => {
    let job = inflating.get(e)
    if (!job) {
      const stop = new AbortController()
      job = { bytes: whole(e, stop.signal), readers: 0, stop }
      inflating.set(e, job)
    }
    job.readers++
    try {
      return await settleBy(signal, job.bytes)
    } finally {
      if (--job.readers === 0) {
        inflating.delete(e)
        job.stop.abort()
      }
    }
  }
  return {
    async get(key, opts) {
      const e = await find(key, opts?.signal)
      return e && whole(e, opts?.signal)
    },
    async getRange(key, range, opts) {
      const signal = opts?.signal
      const e = await find(key, signal)
      if (!e) return undefined
      const length = 'suffixLength' in range ? range.suffixLength : range.length
      const offset = 'suffixLength' in range ? e.size - length : range.offset
      if (offset < 0 || offset + length > e.size)
        throw new Error(`${name}: ${key} ends at ${e.size} bytes`)
      if (e.method !== 0)
        // A copy: a cached view would keep the whole entry in memory.
        return (await inflated(e, signal)).slice(offset, offset + length)
      const data = e.data ?? dataStart(e, await exact(e.offset, 30, signal))
      return exact(data + offset, length, signal)
    },
  }
}

/** Whether a local file is a zipped Zarr store (or several): `.ozx` by name, any other archive by its directory. */
export const isZarrZip = async (file: File): Promise<boolean> =>
  /\.ozx$/i.test(file.name) ||
  readDirectory(blobRead(file), file.name).then(
    () => true,
    () => false,
  )
