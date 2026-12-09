import { expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import { murmur64, precomputedStore } from './precomputedStore'

// x=5, y=3, z=2 in 4x2x2 chunks at voxel_offset (10, 20, 30): x and y end in
// truncated chunks, and the offset shifts every file name. The key is a
// relative path, the dtype upper case and a hidden jpeg scale is skipped.
test('a raw Precomputed volume reads as Zarr v2', async () => {
  const info = {
    type: 'image',
    data_type: 'UINT16',
    num_channels: 1,
    scales: [
      {
        key: '../shared',
        size: [5, 3, 2],
        resolution: [500, 500, 2000],
        voxel_offset: [10, 20, 30],
        chunk_sizes: [[4, 2, 2]],
        encoding: 'raw',
      },
      { key: 'hidden', hidden: true, encoding: 'jpeg' },
    ],
  }
  const u16 = (values: number[]) =>
    new Uint8Array(new Uint16Array(values).buffer)
  const full = Array.from({ length: 16 }, (_, i) => i + 1)
  const backing = new Map<string, Uint8Array>([
    ['/info', new TextEncoder().encode(JSON.stringify(info))],
    ['/../shared/10-14_20-22_30-32', u16(full)],
    // The x = 4, y = 2 edge column, one voxel per z.
    ['/../shared/14-15_22-23_30-32', u16([7, 8])],
  ])
  const get = async (key: string) => backing.get(key)
  const store = precomputedStore({ get })
  const text = async (key: `/${string}`) =>
    JSON.parse(new TextDecoder().decode(await store.get(key)))
  expect((await text('/.zattrs')).multiscales[0].datasets).toEqual([
    {
      path: 's0',
      coordinateTransformations: [
        { type: 'scale', scale: [2000, 500, 500] },
        { type: 'translation', translation: [61000, 10250, 5250] },
      ],
    },
  ])
  expect(await text('/s0/.zarray')).toMatchObject({
    shape: [2, 3, 5],
    chunks: [2, 2, 4],
    dtype: '<u2',
  })
  // Chunk keys are z.y.x; the edge chunk is padded to 4x2x2 (x fastest).
  expect(await store.get('/s0/0.0.0')).toEqual(u16(full))
  // A chunk gzipped without Content-Encoding is inflated (Neuroglancer sniffs it).
  backing.set('/../shared/10-14_20-22_30-32', gzipSync(u16(full)))
  expect(await store.get('/s0/0.0.0')).toEqual(u16(full))
  // Even when the gzip is exactly the voxel size.
  const sparse = [243, 244, 245, 246, 247, ...new Array(11).fill(0)]
  const sameSize = gzipSync(u16(sparse))
  expect(sameSize.byteLength).toBe(32)
  backing.set('/../shared/10-14_20-22_30-32', sameSize)
  expect(await store.get('/s0/0.0.0')).toEqual(u16(sparse))
  const edge = new Array(16).fill(0)
  edge[0] = 7
  edge[8] = 8
  expect(await store.get('/s0/0.1.1')).toEqual(u16(edge))
  // A key on another origin would take the store's query string and headers.
  for (const key of ['//evil.example/x', 'https:evil.example', ['s0'], '/']) {
    info.scales[0].key = key as string
    backing.set('/info', new TextEncoder().encode(JSON.stringify(info)))
    await expect(precomputedStore({ get }).get('/.zattrs')).rejects.toThrow(
      'leaves the store',
    )
  }
})

// A 6x2x2 uint8 volume in 2x2x2 chunks, all in shard 0 (identity hash,
// one minishard bit, one shard bit): chunk x = 0 and 1 stored, gzip index and
// data; x = 2 (id 2, minishard 0) is absent.
test('sharded and jpeg Precomputed scales read their chunks', async () => {
  const info = {
    type: 'image',
    data_type: 'uint8',
    num_channels: 1,
    scales: [
      {
        key: 's',
        size: [6, 2, 2],
        resolution: [1, 1, 1],
        chunk_sizes: [[2, 2, 2]],
        encoding: 'raw',
        sharding: {
          '@type': 'neuroglancer_uint64_sharded_v1',
          preshift_bits: 0,
          hash: 'identity',
          minishard_bits: 1,
          shard_bits: 1,
          minishard_index_encoding: 'gzip',
          data_encoding: 'gzip',
        },
      },
      // A grey jpeg edge chunk stored x*y wide by z tall (6 x 2), with a fill byte
      // before its frame header, padded to 4 x 2 x 2.
      {
        key: 'j',
        size: [3, 2, 2],
        resolution: [1, 1, 1],
        chunk_sizes: [[4, 2, 2]],
        encoding: 'jpeg',
      },
    ],
  }
  const data = [0, 1].map((x) => gzipSync(new Uint8Array(8).fill(10 + x)))
  // Minishard m holds chunk id m at its data offset; chunk 2 is in neither.
  const at = [0, data[0].length]
  const index = [0, 1].map((m) =>
    gzipSync(
      new Uint8Array(
        new BigUint64Array([BigInt(m), BigInt(at[m]), BigInt(data[m].length)])
          .buffer,
      ),
    ),
  )
  const body = Buffer.concat([...data, ...index])
  const header = new BigUint64Array(4)
  let start = data[0].length + data[1].length
  for (let m = 0; m < 2; m++) {
    header[2 * m] = BigInt(start)
    start += index[m].length
    header[2 * m + 1] = BigInt(start)
  }
  const shard = Buffer.concat([new Uint8Array(header.buffer), body])
  const backing = new Map<string, Uint8Array>([
    ['/info', new TextEncoder().encode(JSON.stringify(info))],
    ['/s/0.shard', shard],
    [
      '/j/0-3_0-2_0-2',
      Buffer.from(
        '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT//8AACwgAAgAGAQERAP/EABQAAQAAAAAAAAAAAAAAAAAAAAL/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AA//2Q==',
        'base64',
      ),
    ],
  ])
  const store = precomputedStore({
    get: async (key: string) => backing.get(key),
    getRange: async (key: string, r: { offset: number; length: number }) =>
      backing.get(key)?.subarray(r.offset, r.offset + r.length),
  } as never)
  expect(await store.get('/s0/0.0.0')).toEqual(new Uint8Array(8).fill(10))
  expect(await store.get('/s0/0.0.1')).toEqual(new Uint8Array(8).fill(11))
  expect(await store.get('/s0/0.0.2')).toBeUndefined()
  // Constant 127 decodes exactly (a canvas in WebKit gave 125-128).
  expect(await store.get('/s1/0.0.0')).toEqual(
    new Uint8Array([
      127, 127, 127, 0, 127, 127, 127, 0, 127, 127, 127, 0, 127, 127, 127, 0,
    ]),
  )
  // MurmurHash3_x86_128 low 64 bits, from Python mmh3 (seed 0).
  expect(murmur64(864691134064155671n)).toBe(0x1607ce564acc135dn)
})

// An RGB jpeg, x = 3 in 2-wide chunks: the 1-pixel edge chunk deinterleaves
// to planar channels and pads each channel's row, not the channels as one row.
test('channels read as a leading c axis', async () => {
  const info = {
    type: 'image',
    data_type: 'uint8',
    num_channels: 3,
    scales: [
      {
        key: 's',
        size: [3, 1, 1],
        resolution: [1, 1, 1],
        chunk_sizes: [[2, 1, 1]],
        encoding: 'jpeg',
      },
    ],
  }
  // rgb(200, 100, 50), quality 100, no chroma subsampling.
  const pixel = Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2wBDAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAARCAABAAEDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAABv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAJ/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8APivNg//Z',
    'base64',
  )
  const backing = new Map<string, Uint8Array>([
    ['/info', new TextEncoder().encode(JSON.stringify(info))],
    ['/s/2-3_0-1_0-1', pixel],
  ])
  const store = precomputedStore({ get: async (key) => backing.get(key) })
  const text = async (key: `/${string}`) =>
    JSON.parse(new TextDecoder().decode(await store.get(key)))
  const ms = (await text('/.zattrs')).multiscales[0]
  expect(ms.axes[0]).toEqual({ name: 'c', type: 'channel' })
  expect(ms.datasets[0].coordinateTransformations[0].scale).toEqual([
    1, 1, 1, 1,
  ])
  expect(await text('/s0/.zarray')).toMatchObject({
    shape: [3, 1, 1, 3],
    chunks: [3, 1, 1, 2],
  })
  expect(await store.get('/s0/0.0.0.1')).toEqual(
    new Uint8Array([200, 0, 100, 0, 50, 0]),
  )
})
