import { expect, test } from 'bun:test'
import { openOmeZarr } from '@niivue/nv-ext-tile/zarr'
import { maskedRgbChunkedSource, rgbChunkedSource } from './rgbChunkedSource'

test('streams two RGB voxels from planar Zarr channels', async () => {
  const json = (value: unknown) =>
    new TextEncoder().encode(JSON.stringify(value))
  const store = new Map([
    ['/.zgroup', json({ zarr_format: 2 })],
    [
      '/.zattrs',
      json({
        multiscales: [
          {
            version: '0.4',
            axes: ['c', 'z', 'y', 'x'],
            datasets: [{ path: '0' }],
          },
        ],
      }),
    ],
    [
      '/0/.zarray',
      json({
        zarr_format: 2,
        shape: [3, 1, 1, 2],
        chunks: [3, 1, 1, 2],
        dtype: '|u1',
        order: 'C',
        fill_value: 0,
        compressor: null,
        filters: null,
      }),
    ],
    ['/0/0.0.0.0', Uint8Array.of(1, 2, 3, 4, 5, 6)],
  ])
  const source = rgbChunkedSource(await openOmeZarr(store))
  const req = {
    levelIndex: 0,
    texOrigin: [0, 0, 0] as [number, number, number],
    texDims: [2, 1, 1] as [number, number, number],
    bytesPerVoxel: 3,
  }
  expect(await source.fetchChunk(req)).toEqual(Uint8Array.of(1, 3, 5, 2, 4, 6))
  const masked = maskedRgbChunkedSource(source, {
    ...source,
    fetchChunk: async () => Uint8Array.of(0, 128),
  })
  expect(await masked.fetchChunk({ ...req, bytesPerVoxel: 4 })).toEqual(
    Uint8Array.of(0, 0, 0, 0, 2, 4, 6, 128),
  )
})
