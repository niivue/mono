/**
 * N5 (Saalfeld lab, Janelia) read as OME-Zarr v2, so `openOmeZarr` and the
 * streaming path take an N5 multiscale group unchanged.
 *
 * N5 lists dimensions x first (Zarr lists z first), stores each block under
 * `<dataset>/x/y/z` with a big-endian header, and truncates edge blocks. The
 * store answers `.zgroup`, `.zattrs` (OME multiscales from the root's
 * `downsamplingFactors` or `scales`, `resolution` or `pixelResolution`, and
 * `units`) and each level's `.zarray`, and serves each chunk decoded and padded
 * to the full block, its dtype declared big-endian so zarrita swaps it.
 */
import * as zarr from '@niivue/zarrita-rs/inline'

type Json = Record<string, unknown>
type Decode = (bytes: Uint8Array) => Promise<Uint8Array>

interface N5Dataset {
  dimensions: number[]
  blockSize: number[]
  dtype: string
  bytesPerVoxel: number
  decode: Decode
}

export const DTYPES: Record<string, string> = {
  uint8: '|u1',
  int8: '|i1',
  uint16: '>u2',
  int16: '>i2',
  uint32: '>u4',
  int32: '>i4',
  float32: '>f4',
  float64: '>f8',
}

const AXIS_TYPES: Record<string, string> = { c: 'channel', t: 'time' }
// N5 writes SI symbols; OME names time units (lengths take either).
const TIME_UNITS: Record<string, string> = {
  h: 'hour',
  min: 'minute',
  s: 'second',
  ms: 'millisecond',
  us: 'microsecond',
  µs: 'microsecond', // micro sign
  μs: 'microsecond', // Greek mu
  ns: 'nanosecond',
}

const encoder = new TextEncoder()
export const json = (value: unknown) => encoder.encode(JSON.stringify(value))
/** A v2 `.zarray` of raw chunks, one chunk unless `chunks` says otherwise. */
export const zarray = (shape: number[], dtype: string, chunks = shape) =>
  json({
    zarr_format: 2,
    shape,
    chunks,
    dtype,
    compressor: null,
    fill_value: 0,
    order: 'C',
    filters: null,
  })
/** An OME-Zarr 0.4 `.zattrs`: one scale per level, then `extra`. */
export const zattrs = (
  axes: unknown[],
  scales: number[][],
  extra: Record<string, unknown> = {},
) =>
  json({
    multiscales: [
      {
        version: '0.4',
        axes,
        datasets: scales.map((scale, index) => ({
          path: String(index),
          coordinateTransformations: [{ type: 'scale', scale }],
        })),
      },
    ],
    ...extra,
  })
export const reversed = <T>(list: T[]) => [...list].reverse()
const product = (list: number[], start = 1) =>
  list.reduce((p, s) => p * s, start)

async function codec(compression: Json | undefined): Promise<Decode> {
  const type = compression?.type ?? 'raw'
  // A plain view: a Node Buffer's slice() would alias the cached block, and
  // zarrita swaps big-endian data in place after slicing.
  if (type === 'raw')
    return async (b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
  // ponytail: decodes on the calling thread (~4 ms per 4 MB blosc block); hand
  // full blocks to zarrita's wasm workers if profiles show it.
  const name =
    type === 'gzip' ? (compression?.useZlib ? 'zlib' : 'gzip') : String(type)
  const entry = zarr.registry.get(name)
  if (!entry || !['gzip', 'zlib', 'blosc', 'zstd'].includes(name))
    throw new Error(`N5: unsupported compression '${type}'`)
  const decoder = (await entry()).fromConfig(compression as never, {} as never)
  return async (bytes) => (await decoder.decode(bytes)) as Uint8Array
}

/**
 * A truncated edge block (x fastest, `size` within `blockSize`) copied into
 * the full, zero-filled block; a full block is returned as is.
 */
export function padBlock(
  data: Uint8Array,
  size: number[],
  blockSize: number[],
  bytesPerVoxel: number,
): Uint8Array {
  if (size.every((s, i) => s === blockSize[i])) return data
  const out = new Uint8Array(product(blockSize, bytesPerVoxel))
  const row = size[0] * bytesPerVoxel
  const rows = product(size.slice(1))
  for (let r = 0; r < rows; r++) {
    let dst = 0
    for (let i = 1, rest = r, stride = blockSize[0]; i < size.length; i++) {
      dst += (rest % size[i]) * stride
      rest = Math.floor(rest / size[i])
      stride *= blockSize[i]
    }
    out.set(data.subarray(r * row, (r + 1) * row), dst * bytesPerVoxel)
  }
  return out
}

/** A multiscale N5 group over `store` (e.g. a `zarr.FetchStore`), as Zarr v2. */
export function n5Store(store: zarr.Readable): zarr.AsyncReadable {
  const readJson = async (path: string): Promise<Json | undefined> => {
    const bytes = await store.get(`${path}/attributes.json` as `/${string}`)
    return bytes && JSON.parse(new TextDecoder().decode(bytes))
  }

  // Each level's attributes, read once; undefined for a group. A failed read
  // is dropped, so a later open retries it.
  const datasets = new Map<string, Promise<N5Dataset | undefined>>()
  const dataset = (path: string) => {
    let entry = datasets.get(path)
    if (!entry) {
      entry = readJson(path).then(async (attrs) => {
        if (!attrs?.dimensions) return undefined
        const dtype = DTYPES[String(attrs.dataType)]
        if (!dtype)
          throw new Error(`N5: unsupported dataType ${attrs.dataType}`)
        return {
          dimensions: attrs.dimensions as number[],
          blockSize: attrs.blockSize as number[],
          dtype,
          bytesPerVoxel: Number(dtype.slice(2)),
          decode: await codec(attrs.compression as Json | undefined),
        }
      })
      entry.catch(() => datasets.delete(path))
      datasets.set(path, entry)
    }
    return entry
  }

  const rootAttrs = async () => {
    const attrs = await readJson('')
    const factors = (attrs?.downsamplingFactors ?? attrs?.scales) as
      | number[][]
      | undefined
    if (!attrs || !factors)
      throw new Error('N5: not a multiscale group (no downsamplingFactors)')
    const pixel = attrs.pixelResolution as Json | undefined
    const resolution = (attrs.resolution ?? pixel?.dimensions) as
      | number[]
      | undefined
    const n = factors[0].length
    const units = (attrs.units as string[] | undefined) ?? []
    const names = (attrs.axes as string[] | undefined) ?? ['x', 'y', 'z']
    if (names.length < n) throw new Error(`N5: ${n} dimensions need named axes`)
    return {
      multiscales: [
        {
          version: '0.4',
          axes: reversed(
            names.slice(0, n).map((name, i) =>
              // c and t keep a unit only where one is stated.
              AXIS_TYPES[name]
                ? {
                    name,
                    type: AXIS_TYPES[name],
                    unit: TIME_UNITS[units[i]] ?? units[i],
                  }
                : {
                    name,
                    type: 'space',
                    unit: units[i] ?? pixel?.unit ?? 'um',
                  },
            ),
          ),
          datasets: factors.map((f, level) => ({
            path: `s${level}`,
            coordinateTransformations: [
              {
                type: 'scale',
                scale: reversed(f.map((k, i) => k * (resolution?.[i] ?? 1))),
              },
            ],
          })),
        },
      ],
    }
  }

  const block = async (path: string, key: string, options: unknown) => {
    const bytes = await store.get(
      `${path}/${key.split('.').reverse().join('/')}` as `/${string}`,
      options as never,
    )
    if (!bytes) return undefined
    const ds = await dataset(path)
    if (!ds) throw new Error(`N5: no dataset at ${path}`)
    const { blockSize, bytesPerVoxel, decode } = ds
    const header = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    )
    // Modes 1 (varlength) and 2 (object) do not hold one scalar per voxel.
    const mode = header.getUint16(0)
    if (mode !== 0) throw new Error(`N5: unsupported block mode ${mode}`)
    const n = header.getUint16(2)
    const size = Array.from({ length: n }, (_, i) =>
      header.getUint32(4 + 4 * i),
    )
    const data = await decode(bytes.subarray(4 + 4 * n))
    if (data.byteLength !== product(size, bytesPerVoxel))
      throw new Error(`N5: block ${path}/${key} is ${data.byteLength} bytes`)
    return padBlock(data, size, blockSize, bytesPerVoxel)
  }

  return {
    async get(key, options) {
      const slash = key.lastIndexOf('/')
      const path = key.slice(0, slash)
      const leaf = key.slice(slash + 1)
      if (key === '/.zgroup') return json({ zarr_format: 2 })
      if (key === '/.zattrs') return json(await rootAttrs())
      if (leaf === '.zarray') {
        // Fails at open for an unsupported dtype or codec.
        const ds = await dataset(path)
        return (
          ds &&
          zarray(reversed(ds.dimensions), ds.dtype, reversed(ds.blockSize))
        )
      }
      if (/^\d+(\.\d+)*$/.test(leaf)) return block(path, leaf, options)
      return undefined
    },
  }
}
