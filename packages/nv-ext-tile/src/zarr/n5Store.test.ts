import { expect, test } from 'bun:test'
import { gzipSync } from 'node:zlib'
import { n5Store } from './n5Store'
import { omeZarrChunkedSource } from './omeZarrChunkedSource'
import { openOmeZarr } from './omeZarrLoader'

const json = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))

// x=5, y=3, z=2 in 4x2x2 blocks: x and y end in truncated blocks. Voxel value
// 100z + 10y + x, written big-endian, so axis order, byte order and padding
// each change the result.
function makeN5(): Map<string, Uint8Array> {
  const dims = [5, 3, 2]
  const block = [4, 2, 2]
  const store = new Map<string, Uint8Array>()
  store.set(
    '/attributes.json',
    json({
      downsamplingFactors: [[1, 1, 1]],
      resolution: [0.5, 0.5, 2],
      units: ['um', 'um', 'um'],
    }),
  )
  store.set(
    '/s0/attributes.json',
    json({
      dimensions: dims,
      blockSize: block,
      dataType: 'uint16',
      compression: { type: 'gzip' },
    }),
  )
  for (let bx = 0; bx < 2; bx++)
    for (let by = 0; by < 2; by++) {
      const size = [Math.min(4, 5 - 4 * bx), Math.min(2, 3 - 2 * by), 2]
      const n = size[0] * size[1] * size[2]
      const data = new DataView(new ArrayBuffer(2 * n))
      let i = 0
      for (let z = 0; z < size[2]; z++)
        for (let y = 0; y < size[1]; y++)
          for (let x = 0; x < size[0]; x++)
            data.setUint16(
              2 * i++,
              100 * z + 10 * (2 * by + y) + 4 * bx + x,
              false,
            )
      const header = new DataView(new ArrayBuffer(16))
      header.setUint16(2, 3)
      size.forEach((s, k) => {
        header.setUint32(4 + 4 * k, s)
      })
      const payload = gzipSync(new Uint8Array(data.buffer))
      const bytes = new Uint8Array(16 + payload.length)
      bytes.set(new Uint8Array(header.buffer))
      bytes.set(payload, 16)
      store.set(`/s0/${bx}/${by}/0`, bytes)
    }
  return store
}

test('an N5 multiscale group opens and streams as OME-Zarr', async () => {
  const backing = makeN5()
  const source = await openOmeZarr(
    n5Store({ get: async (key: string) => backing.get(key) }),
  )
  expect(source.levels[0].dims).toEqual([5, 3, 2])
  expect(source.levels[0].spacingUm).toEqual([0.5, 0.5, 2])
  const read = await omeZarrChunkedSource(source, {
    storedOrder: true,
  }).fetchChunk({
    levelIndex: 0,
    texOrigin: [0, 0, 0],
    texDims: [5, 3, 2],
    bytesPerVoxel: 2,
  })
  const out = new Uint16Array(read.buffer, read.byteOffset, 30)
  for (let z = 0; z < 2; z++)
    for (let y = 0; y < 3; y++)
      for (let x = 0; x < 5; x++)
        expect(out[x + 5 * (y + 3 * z)]).toBe(100 * z + 10 * y + x)
})
