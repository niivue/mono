/**
 * Neuroglancer Precomputed image volume read as OME-Zarr v2, so `openOmeZarr`
 * and the streaming path take it unchanged, as {@link n5Store} does for N5.
 *
 * The root `info` lists scales finest first; each one not `hidden` becomes
 * dataset `s<i>`, read from its `key` (which may be a relative path). Chunks
 * are x fastest (C order c/z/y/x): raw little-endian, or a grey or RGB jpeg of
 * x*y*z pixels in any frame shape. More than one channel adds a leading `c`
 * axis, so 3 uint8 channels open as an RGB slide. Unsharded chunks are files
 * `<key>/<x0>-<x1>_<y0>-<y1>_<z0>-<z1>` from `voxel_offset`; sharded ones are
 * found through each shard's minishard index. Edge chunks are truncated, so
 * each is served padded to the full chunk.
 */
import type * as zarr from '@niivue/zarrita-rs/inline'
import { DTYPES, json, padBlock, reversed } from './n5Store'

interface Sharding {
  '@type': string
  preshift_bits: number
  hash: string
  minishard_bits: number
  shard_bits: number
  minishard_index_encoding?: string
  data_encoding?: string
}

interface Scale {
  key: string
  size: number[]
  resolution: number[]
  voxel_offset: number[] // filled in when absent
  chunk_sizes: number[][]
  encoding: string
  sharding?: Sharding
  hidden?: boolean
}

// arrayBuffer, not bytes(): Response.bytes needs Chrome 132 / Safari 18.
const gunzip = async (bytes: Uint8Array) =>
  new Uint8Array(
    await new Response(
      new Blob([bytes as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream('gzip')),
    ).arrayBuffer(),
  )

const fmix = (h: number) => {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return h ^ (h >>> 16)
}
const rotl = (x: number, r: number) => (x << r) | (x >>> (32 - r))

/** Low 64 bits of MurmurHash3_x86_128 (seed 0) of a uint64's 8 LE bytes. */
export function murmur64(key: bigint): bigint {
  const lo = Number(key & 0xffffffffn)
  const hi = Number(key >> 32n)
  // An 8-byte key is all tail: k1 from bytes 0-3, k2 from 4-7; h3, h4 = len.
  let h1 = Math.imul(rotl(Math.imul(lo, 0x239b961b), 15), 0xab0e9789) ^ 8
  let h2 = Math.imul(rotl(Math.imul(hi, 0xab0e9789), 16), 0x38b34ae5) ^ 8
  let h3 = 8
  let h4 = 8
  h1 = (h1 + h2 + h3 + h4) | 0
  h2 = fmix((h2 + h1) | 0)
  h3 = fmix((h3 + h1) | 0)
  h4 = fmix((h4 + h1) | 0)
  h1 = (fmix(h1) + h2 + h3 + h4) | 0
  h2 = (h2 + h1) | 0
  return (BigInt(h2 >>> 0) << 32n) | BigInt(h1 >>> 0)
}

// A grey or RGB jpeg chunk as one byte per voxel per channel, channels planar. The frame may be any shape with
// x*y*z pixels (Neuroglancer suggests x by y*z or x*y by z), so its size comes
// from the SOF header. Not a canvas: WebKit's shifts about a third of the grey
// values by 1-3 levels.
async function decodeJpeg(
  bytes: Uint8Array,
  voxels: number,
  channels: number,
): Promise<Uint8Array> {
  // Skip marker segments to the frame header (SOF0-15; C4, C8, CC are not).
  let at = 2
  while (at + 9 < bytes.length) {
    const m = bytes[at + 1]
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) break
    // A 0xff fill byte may precede any marker.
    at += m === 0xff ? 1 : 2 + ((bytes[at + 2] << 8) | bytes[at + 3])
  }
  const width = (bytes[at + 7] << 8) | bytes[at + 8]
  const height = (bytes[at + 5] << 8) | bytes[at + 6]
  // The decoder allocates the frame the header claims: check it first.
  if (width * height !== voxels)
    throw new Error(`Precomputed: jpeg frame ${width} x ${height}`)
  const { getDecoder } = await import('@niivue/geotiff-rs')
  const decoder = await getDecoder(7, {
    tileWidth: width,
    tileHeight: height,
    bitsPerSample: channels === 1 ? 8 : Array(channels).fill(8),
    samplesPerPixel: channels,
    planarConfiguration: 1,
    predictor: 1,
  })
  const pixels = new Uint8Array(
    await decoder.decode(new Uint8Array(bytes).buffer),
  )
  if (channels === 1) return pixels
  const planar = new Uint8Array(pixels.length)
  for (let c = 0; c < channels; c++)
    for (let i = 0; i < voxels; i++)
      planar[c * voxels + i] = pixels[i * channels + c]
  return planar
}

/**
 * A Precomputed volume over `store` (e.g. a `zarr.FetchStore`), as Zarr v2.
 * Sharded scales read byte ranges, so the store needs `getRange`. `info`
 * states no anatomy, so the axes take the default turn (Neuroglancer's
 * x right, y down, z away) unless `orientation` gives x, y and z an RFC-4
 * direction (e.g. `'left-to-right'`).
 */
export function precomputedStore(
  store: zarr.Readable,
  orientation?: [string, string, string],
): zarr.AsyncReadable {
  // A failed read is dropped, so a later open retries it.
  let info:
    | Promise<{ dtype: string; channels: number; scales: Scale[] }>
    | undefined
  const readInfo = () => {
    info ??= (async () => {
      const bytes = await store.get('/info')
      if (!bytes) throw new Error('Precomputed: no info')
      const attrs = JSON.parse(new TextDecoder().decode(bytes))
      // Enum strings are case-insensitive.
      const type = String(attrs.data_type).toLowerCase()
      const dtype = DTYPES[type]?.replace('>', '<')
      const channels = attrs.num_channels
      // ponytail: compressed_segmentation and uint64 need their own decoders
      // when a dataset asks.
      if (
        String(attrs.type).toLowerCase() !== 'image' ||
        !(Number.isInteger(channels) && channels >= 1) ||
        !dtype
      )
        throw new Error(
          `Precomputed: unsupported ${attrs.type} ${type} x${attrs.num_channels}`,
        )
      const scales = (attrs.scales as Scale[]).filter((s) => !s.hidden)
      for (const s of scales) {
        s.encoding = String(s.encoding).toLowerCase()
        s.voxel_offset ??= [0, 0, 0]
        // ponytail: no png; it needs its own decoder when a dataset asks.
        if (
          !(
            s.encoding === 'raw' ||
            (s.encoding === 'jpeg' &&
              dtype === '|u1' &&
              (channels === 1 || channels === 3))
          )
        )
          throw new Error(`Precomputed: scale ${s.key} is ${s.encoding}`)
        const sh = s.sharding
        if (
          sh &&
          (sh['@type'] !== 'neuroglancer_uint64_sharded_v1' ||
            !['identity', 'murmurhash3_x86_128'].includes(sh.hash))
        )
          throw new Error(`Precomputed: scale ${s.key} sharding unsupported`)
        // A key is read relative to the store; one that leaves its origin
        // (any scheme, or protocol-relative) would carry the store's query
        // string and headers there. Tested with a file name appended, as read
        // (a key of `/` makes `//<name>`); a non-string (an array) would dodge
        // the colon test and stringify later.
        if (
          typeof s.key !== 'string' ||
          s.key.includes(':') ||
          new URL(`${s.key}/0-1_0-1_0-1`, 'https://store.invalid/a/').host !==
            'store.invalid'
        )
          throw new Error(`Precomputed: scale key ${s.key} leaves the store`)
      }
      return { dtype, channels, scales }
    })()
    info.catch(() => {
      info = undefined
    })
    return info
  }

  // The leading `c` axis (index and transform entry) when there is one.
  const lead = <T>(channels: number, c: T): T[] => (channels > 1 ? [c] : [])

  const zattrs = async () => {
    const { channels, scales } = await readInfo()
    return {
      multiscales: [
        {
          version: '0.4',
          axes: [
            ...lead(channels, { name: 'c', type: 'channel' }),
            ...['z', 'y', 'x'].map((name, i) => ({
              name,
              type: 'space',
              unit: 'nanometer',
              ...(orientation && {
                orientation: { type: 'anatomical', value: orientation[2 - i] },
              }),
            })),
          ],
          datasets: scales.map((s, level) => ({
            path: `s${level}`,
            coordinateTransformations: [
              {
                type: 'scale',
                scale: [...lead(channels, 1), ...reversed(s.resolution)],
              },
              // Neuroglancer puts voxel corners on the grid, OME voxel centres.
              {
                type: 'translation',
                translation: [
                  ...lead(channels, 0),
                  ...reversed(
                    s.resolution.map((r, i) => r * (s.voxel_offset[i] + 0.5)),
                  ),
                ],
              },
            ],
          })),
        },
      ],
    }
  }

  // Exactly `length` bytes or undefined (absent shard). A server that ignores
  // Range, or a corrupt index (length <= 0), would otherwise hand back the
  // whole shard.
  const range = async (
    path: string,
    offset: number,
    length: number,
    opts?: unknown,
  ) => {
    if (!store.getRange)
      throw new Error(
        'Precomputed: a sharded scale needs a store with getRange',
      )
    if (!(length > 0)) throw new Error(`Precomputed: ${path} range ${length}`)
    const bytes = await store.getRange(
      `/${path}`,
      { offset, length },
      opts as never,
    )
    if (bytes && bytes.byteLength !== length)
      throw new Error(
        `Precomputed: ${path} sent ${bytes.byteLength} of ${length} bytes`,
      )
    return bytes
  }

  // Each minishard's chunk id -> [byte offset, length] in its shard, read once
  // without the caller's signal, as other chunks wait on it.
  // Read ones are kept least recently used first (a MICrONS minishard holds
  // ~500 chunks); one being read is shared until it settles, never evicted.
  const minishards = new Map<string, Map<bigint, number[]>>()
  const reading = new Map<string, Promise<Map<bigint, number[]>>>()
  const minishard = async (file: string, sh: Sharding, which: number) => {
    const cacheKey = `${file}:${which}`
    const done = minishards.get(cacheKey)
    if (done) {
      minishards.delete(cacheKey)
      minishards.set(cacheKey, done)
      return done
    }
    let entries = reading.get(cacheKey)
    if (!entries) {
      entries = (async () => {
        const chunks = new Map<bigint, number[]>()
        // The shard index: [start, end) of each minishard index, uint64 LE,
        // in bytes after the shard index itself.
        const indexEnd = 16 * 2 ** sh.minishard_bits
        const header = await range(file, 16 * which, 16)
        if (!header) return chunks // no shard: every chunk is absent
        const [start, end] = new BigUint64Array(new Uint8Array(header).buffer)
        if (start === end) return chunks
        let bytes = await range(
          file,
          indexEnd + Number(start),
          Number(end - start),
        )
        if (!bytes) throw new Error(`Precomputed: ${file} is truncated`)
        if (sh.minishard_index_encoding === 'gzip') bytes = await gunzip(bytes)
        // Three uint64 columns: chunk ids (delta), offsets (delta from the
        // previous chunk's end), sizes.
        const column = new BigUint64Array(new Uint8Array(bytes).buffer)
        const n = column.length / 3
        let id = 0n
        let at = BigInt(indexEnd)
        for (let i = 0; i < n; i++) {
          id += column[i]
          at += column[n + i]
          chunks.set(id, [Number(at), Number(column[2 * n + i])])
          at += column[2 * n + i]
        }
        return chunks
      })()
      reading.set(cacheKey, entries)
      entries
        .then((chunks) => {
          minishards.set(cacheKey, chunks)
          if (minishards.size > 256)
            minishards.delete(minishards.keys().next().value as string)
        })
        .catch(() => {})
        .finally(() => reading.delete(cacheKey))
    }
    return entries
  }

  const shardedChunk = async (s: Scale, index: number[], opts: unknown) => {
    const sh = s.sharding as Sharding
    const grid = s.size.map((n, d) => Math.ceil(n / s.chunk_sizes[0][d]))
    // Compressed Morton code: x, y, z bits interleaved while each axis has any.
    let id = 0n
    let bit = 0n
    for (let i = 0; i < 32; i++)
      for (let d = 0; d < 3; d++)
        if (2 ** i < grid[d]) id |= BigInt((index[d] >>> i) & 1) << bit++
    const key = id >> BigInt(sh.preshift_bits)
    const hash = sh.hash === 'identity' ? key : murmur64(key)
    const bits = BigInt(sh.minishard_bits)
    const shard = (hash >> bits) & ((1n << BigInt(sh.shard_bits)) - 1n)
    const file = `${s.key}/${shard.toString(16).padStart(Math.ceil(sh.shard_bits / 4), '0')}.shard`
    const hit = (
      await minishard(file, sh, Number(hash & ((1n << bits) - 1n)))
    ).get(id)
    if (!hit) return undefined
    const data = await range(file, hit[0], hit[1], opts)
    return data && sh.data_encoding === 'gzip' ? gunzip(data) : data
  }

  const chunk = async (
    s: Scale,
    dtype: string,
    channels: number,
    leaf: string,
    opts: unknown,
  ) => {
    const chunkSize = s.chunk_sizes[0]
    // x, y, z; a `c` index (always 0: one chunk holds every channel) is last.
    const index = reversed(leaf.split('.').map(Number)).slice(0, 3)
    const lo = index.map((k, i) => k * chunkSize[i])
    const hi = lo.map((v, i) => Math.min(v + chunkSize[i], s.size[i]))
    const name = lo
      .map((v, i) => `${v + s.voxel_offset[i]}-${hi[i] + s.voxel_offset[i]}`)
      .join('_')
    // Unsharded gzip usually arrives as Content-Encoding, which fetch inflates.
    const stored = s.sharding
      ? await shardedChunk(s, index, opts)
      : await store.get(`/${s.key}/${name}`, opts as never)
    if (!stored) return undefined
    const size = hi.map((v, i) => v - lo[i])
    const bytesPerVoxel = Number(dtype.slice(2))
    const expected = size[0] * size[1] * size[2] * channels * bytesPerVoxel
    let bytes =
      s.encoding === 'raw'
        ? stored
        : await decodeJpeg(stored, size[0] * size[1] * size[2], channels)
    // Some writers store raw chunks gzipped without Content-Encoding (Neuroglancer
    // sniffs the magic). Raw voxels may start with it too, and a small gzip can
    // match the voxel size: keep the inflated bytes at the right size, or when
    // the stored ones are not. Sharded chunks are already decoded.
    if (
      s.encoding === 'raw' &&
      !s.sharding &&
      bytes[0] === 0x1f &&
      bytes[1] === 0x8b &&
      bytes[2] === 0x08
    ) {
      const inflated = await gunzip(bytes).catch(() => null)
      if (
        inflated &&
        (inflated.byteLength === expected || bytes.byteLength !== expected)
      )
        bytes = inflated
    }
    if (bytes.byteLength !== expected)
      throw new Error(
        `Precomputed: ${s.key} chunk ${name} is ${bytes.byteLength} bytes`,
      )
    // Channels are the slowest axis, padded like a fourth spatial one.
    return padBlock(
      bytes,
      [...size, channels],
      [...chunkSize, channels],
      bytesPerVoxel,
    )
  }

  return {
    async get(key, options) {
      if (key === '/.zgroup') return json({ zarr_format: 2 })
      if (key === '/.zattrs') return json(await zattrs())
      const [, path, leaf] = key.split('/')
      const { dtype, channels, scales } = await readInfo()
      const s = /^s\d+$/.test(path) ? scales[Number(path.slice(1))] : undefined
      if (!s) return undefined
      if (leaf === '.zarray')
        return json({
          zarr_format: 2,
          shape: [...lead(channels, channels), ...reversed(s.size)],
          chunks: [...lead(channels, channels), ...reversed(s.chunk_sizes[0])],
          dtype,
          compressor: null,
          fill_value: 0,
          order: 'C',
          filters: null,
        })
      if ((channels > 1 ? /^0(\.\d+){3}$/ : /^\d+(\.\d+){2}$/).test(leaf))
        return chunk(s, dtype, channels, leaf, options)
      return undefined
    },
  }
}
