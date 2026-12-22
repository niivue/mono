import { expect, test } from 'bun:test'
import { crc32, deflateRawSync } from 'node:zlib'
import { openSlide } from '../open'
import { makeXyzStore } from '../testing/zarr'
import { openOmeZarrChunkedSource } from './omeZarrChunkedSource'
import { zipStore } from './zipStore'

interface ZipOptions {
  folder?: string
  isDeflated?: boolean
  /** Local header padding; the directory does not state it. */
  pad?: number
}

/** `files` zipped as RFC-9 recommends: ZIP64 fields throughout. */
function zip(files: Map<string, Uint8Array>, options: ZipOptions = {}) {
  const { folder = '', isDeflated = false, pad = 0 } = options
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let at = 0
  const add = (to: Uint8Array[], b: Uint8Array) => {
    to.push(b)
    at += b.length
  }
  // Each field as [byte size, value].
  const pack = (...fields: [2 | 4 | 8, number][]) => {
    const v = new DataView(
      new ArrayBuffer(fields.reduce((n, f) => n + f[0], 0)),
    )
    let p = 0
    for (const [n, x] of fields) {
      if (n === 2) v.setUint16(p, x, true)
      else if (n === 4) v.setUint32(p, x, true)
      else v.setBigUint64(p, BigInt(x), true)
      p += n
    }
    return new Uint8Array(v.buffer)
  }
  const all = 0xffffffff
  for (const [key, data] of files) {
    const name = new TextEncoder().encode(folder + key.slice(1))
    const body = isDeflated ? new Uint8Array(deflateRawSync(data)) : data
    const method = isDeflated ? 8 : 0
    const offset = at
    add(
      parts,
      pack(
        [4, 0x04034b50],
        [2, 45],
        [2, 0],
        [2, method],
        [4, 0],
        [4, 0],
        [4, all],
        [4, all],
        [2, name.length],
        [2, 20 + pad],
      ),
    )
    add(parts, name)
    add(parts, pack([2, 1], [2, 16], [8, data.length], [8, body.length]))
    add(parts, new Uint8Array(pad))
    add(parts, body)
    directory.push(
      pack(
        [4, 0x02014b50],
        [2, 45],
        [2, 45],
        [2, 0],
        [2, method],
        [4, 0],
        [4, crc32(data)],
        [4, all],
        [4, all],
        [2, name.length],
        [2, 28],
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, all],
      ),
      name,
      pack([2, 1], [2, 24], [8, data.length], [8, body.length], [8, offset]),
    )
  }
  const start = at
  for (const d of directory) add(parts, d)
  const size = at - start
  const end = at
  add(
    parts,
    pack(
      [4, 0x06064b50],
      [8, 44],
      [2, 45],
      [2, 45],
      [4, 0],
      [4, 0],
      [8, files.size],
      [8, files.size],
      [8, size],
      [8, start],
    ),
  )
  add(parts, pack([4, 0x07064b50], [4, 0], [8, end], [4, 1]))
  const comment = new TextEncoder().encode('{"ome":{"version":"0.5"}}')
  add(
    parts,
    pack(
      [4, 0x06054b50],
      [2, 0],
      [2, 0],
      [2, 0xffff],
      [2, 0xffff],
      [4, all],
      [4, all],
      [2, comment.length],
    ),
  )
  add(parts, comment)
  return new Uint8Array(Buffer.concat(parts))
}

/** Serves one file with byte ranges, noting each range's length. */
const server = (bytes: Uint8Array) => {
  const reads: number[] = []
  const fetch = async (_url: string, init?: RequestInit) => {
    if (init?.method === 'HEAD')
      return new Response(null, {
        headers: { 'Content-Length': String(bytes.length) },
      })
    const m = /^bytes=(\d+)-(\d+)$/.exec(
      new Headers(init?.headers).get('range') ?? '',
    )
    if (!m) throw new Error('not a range read')
    const part = bytes.slice(Number(m[1]), Number(m[2]) + 1)
    reads.push(part.length)
    return new Response(part, { status: 206 })
  }
  return { fetch, reads }
}

const plain = makeXyzStore()

test('a zipped store reads as the unpacked one, a chunk per request, also by URL', async () => {
  // Larger than the end-of-archive read, so a whole download would show.
  const files = new Map(plain).set('/unused', new Uint8Array(400_000))
  const layouts: ZipOptions[] = [
    {},
    { folder: 'brain.zarr/', pad: 4096 },
    { isDeflated: true },
  ]
  for (const layout of layouts) {
    const { fetch, reads } = server(zip(files, layout))
    const store = zipStore('https://x.test/a.ozx', fetch)
    for (const [key, bytes] of plain)
      expect(await store.get(key as `/${string}`)).toEqual(bytes)
    expect(await store.get('/0/9.9.9')).toBeUndefined()
    expect(await store.getRange('/0/0.0.0', { suffixLength: 6 })).toEqual(
      (plain.get('/0/0.0.0') as Uint8Array).slice(-6),
    )
    expect(await store.getRange('/0/0.0.0', { offset: 4, length: 8 })).toEqual(
      (plain.get('/0/0.0.0') as Uint8Array).slice(4, 12),
    )
    expect(Math.max(...reads.slice(1))).toBeLessThan(5000)
  }
  const source = await openOmeZarrChunkedSource('https://x.test/a.ozx?v=1', {
    fetch: server(zip(plain)).fetch,
  })
  expect(source.zarr.levels[0].dims).toEqual([2, 3, 4])
  source.dispose?.()
})

test('concurrent ranges of a deflated entry share one read, each with its own abort', async () => {
  const { fetch, reads } = server(zip(plain, { isDeflated: true }))
  const store = zipStore('https://x.test/a.ozx', fetch)
  await store.get('/.zgroup')
  reads.length = 0
  const stop = new AbortController()
  const range = (offset: number, signal?: AbortSignal) =>
    store.getRange('/0/0.0.0', { offset, length: 4 }, { signal })
  const all = Promise.allSettled([range(0, stop.signal), range(4), range(8)])
  await Promise.resolve()
  stop.abort()
  const chunk = plain.get('/0/0.0.0') as Uint8Array
  expect((await all).map((r) => r.status === 'fulfilled' && r.value)).toEqual([
    false,
    chunk.slice(4, 8),
    chunk.slice(8, 12),
  ])
  expect(reads.length).toBe(1)
})

test('aborting the last reader stops finding the directory, and a later read retries', async () => {
  const { fetch } = server(zip(plain))
  const methods: string[] = []
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const store = zipStore('https://x.test/a.ozx', async (url, init) => {
    init?.signal?.throwIfAborted() // as fetch does
    methods.push(init?.method ?? 'GET')
    if (methods.length === 1) await held
    return fetch(url, init)
  })
  const stop = new AbortController()
  const first = store.get('/.zgroup', { signal: stop.signal })
  while (!methods.length) await Promise.resolve()
  stop.abort()
  await expect(first).rejects.toThrow()
  release()
  await new Promise((resolve) => setTimeout(resolve, 10))
  expect(methods).toEqual(['HEAD'])
  expect(await store.get('/.zgroup')).toEqual(plain.get('/.zgroup'))
})

test('an archive that cannot be read says why', async () => {
  const bytes = zip(plain)
  const get = (b: Uint8Array) =>
    zipStore('https://x.test/a.ozx', server(b).fetch).get('/.zgroup')
  await expect(get(bytes.slice(0, -40))).rejects.toThrow('incomplete')
  // A count that lost entries would leave their chunks blank.
  const short = bytes.slice()
  const end64 = Buffer.from(short.buffer).lastIndexOf('PK\x06\x06')
  short[end64 + 32] -= 1
  await expect(get(short)).rejects.toThrow('damaged')
  await expect(
    get(zip(new Map([['/readme.txt', new Uint8Array(3)]]))),
  ).rejects.toThrow('holds no Zarr store')
  // The deeper one would be ignored.
  const two = zip(
    new Map(
      [...plain].flatMap(([k, v]) => [
        [`/a${k}`, v] as const,
        [`/sub/b${k}`, v] as const,
      ]),
    ),
  )
  await expect(get(two)).rejects.toThrow('several Zarr stores')
  const slide = await openSlide(new File([two as BlobPart], 'two.zip'))
  await expect(slide.candidates[0]?.open()).rejects.toThrow('several')
  const flipped = bytes.slice()
  const name = Buffer.from(flipped.buffer).indexOf('0/0.0.0')
  flipped[name + 7 + 20 + 1] ^= 1 // past the name and extra field
  await expect(
    zipStore(new Blob([flipped as BlobPart])).get('/0/0.0.0'),
  ).rejects.toThrow('damaged')
  // A range is not CRC-checked: a local header claiming one more extra byte
  // would shift it into the next entry.
  const shifted = bytes.slice()
  const at = Buffer.from(shifted.buffer).indexOf('0/0.0.0') - 2
  shifted[at] += 1
  await expect(
    zipStore(new Blob([shifted as BlobPart])).getRange('/0/0.0.0', {
      offset: 0,
      length: 8,
    }),
  ).rejects.toThrow('damaged')
  const whole = zipStore('https://x.test/a.ozx', async (_u, init) =>
    init?.method === 'HEAD'
      ? new Response(null, { headers: { 'Content-Length': '9999' } })
      : new Response(bytes),
  )
  await expect(whole.get('/.zgroup')).rejects.toThrow('byte ranges')
})

test('openSlide lists a local .ozx as Zarr and leaves other archives alone', async () => {
  const file = (name: string, files: Map<string, Uint8Array>) =>
    new File([zip(files) as BlobPart], name)
  const opened = await openSlide(file('a.zip', plain))
  expect(opened.kind).toBe('zarr')
  const slide = await opened.candidates[0]?.open()
  expect(slide?.manifest.levels[0]).toMatchObject({ width: 2, height: 3 })
  slide?.dispose?.()
  const other = await openSlide(
    file('docs.zip', new Map([['/readme.txt', new Uint8Array(3)]])),
  )
  expect(other.kind).toBe('dicom')
  expect(other.candidates).toEqual([])
})
