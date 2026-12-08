import { describe, expect, test } from 'bun:test'
import {
  chunkDims,
  chunkGrid,
  compressedMortonCode,
  decodeChunk,
  unshardedChunkPath,
} from './precomputedChunks'
import type { PrecomputedScale } from './precomputedInfo'

const scale = (over: Partial<PrecomputedScale> = {}): PrecomputedScale => ({
  key: 's0',
  size: [70, 45, 21],
  resolution: [8, 8, 40],
  voxelOffset: [0, 0, 0],
  chunkSize: [16, 16, 8],
  encoding: 'raw',
  ...over,
})

describe('compressedMortonCode', () => {
  test('interleaves x, y, z from the lowest bit', () => {
    const grid: [number, number, number] = [4, 4, 4]
    expect(compressedMortonCode([0, 0, 0], grid)).toBe(0n)
    expect(compressedMortonCode([1, 0, 0], grid)).toBe(1n)
    expect(compressedMortonCode([0, 1, 0], grid)).toBe(2n)
    expect(compressedMortonCode([0, 0, 1], grid)).toBe(4n)
    expect(compressedMortonCode([1, 1, 1], grid)).toBe(7n)
    expect(compressedMortonCode([2, 0, 0], grid)).toBe(8n)
    expect(compressedMortonCode([3, 3, 3], grid)).toBe(63n)
  })

  test('drops an axis once its grid needs no more bits', () => {
    // x needs 3 bits, y none, z 1: x0 z0 x1 x2.
    const grid: [number, number, number] = [8, 1, 2]
    expect(compressedMortonCode([0, 0, 1], grid)).toBe(2n)
    expect(compressedMortonCode([2, 0, 0], grid)).toBe(4n)
    expect(compressedMortonCode([4, 0, 0], grid)).toBe(8n)
    expect(compressedMortonCode([7, 0, 1], grid)).toBe(15n)
  })
})

describe('chunk geometry', () => {
  test('grid and clipped edge chunks', () => {
    const s = scale()
    expect(chunkGrid(s)).toEqual([5, 3, 3])
    expect(chunkDims(s, [0, 0, 0])).toEqual([16, 16, 8])
    expect(chunkDims(s, [4, 2, 2])).toEqual([6, 13, 5])
  })

  test('unsharded file names are in dataset voxels', () => {
    const s = scale({ key: '4_4_40', voxelOffset: [10, 6, 0] })
    expect(unshardedChunkPath(s, [0, 0, 0])).toBe('4_4_40/10-26_6-22_0-8')
    expect(unshardedChunkPath(s, [4, 2, 2])).toBe('4_4_40/74-80_38-51_16-21')
  })
})

describe('decodeChunk', () => {
  test('raw takes one channel of a multi-channel chunk', async () => {
    const s = scale({ chunkSize: [2, 2, 1], size: [2, 2, 1] })
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
    const opts = {
      dataType: 'uint8' as const,
      numChannels: 2,
      decodeImage: async () => new Uint8Array(),
    }
    expect([
      ...(await decodeChunk(s, bytes, [2, 2, 1], { ...opts, channel: 1 })),
    ]).toEqual([5, 6, 7, 8])
  })

  test('raw copies one channel rather than holding the whole chunk', async () => {
    const s = scale({ chunkSize: [2, 2, 1], size: [2, 2, 1] })
    const bytes = new Uint8Array(12)
    const got = await decodeChunk(s, bytes, [2, 2, 1], {
      dataType: 'uint8',
      numChannels: 3,
      channel: 1,
      decodeImage: async () => new Uint8Array(),
    })
    expect(got.buffer.byteLength).toBe(4)
  })

  test('raw inflates a gzipped chunk the same size as its voxels', async () => {
    // Grow an incompressible prefix until the gzip stream is exactly 64 bytes.
    const voxels = new Uint8Array(64)
    let gz = Bun.gzipSync(voxels)
    for (let k = 1; gz.byteLength !== 64; k++) {
      for (let i = 0; i < k; i++) voxels[i] = (i * 151 + 17) & 255
      gz = Bun.gzipSync(voxels)
    }
    const got = await decodeChunk(scale(), gz, [4, 4, 4], {
      dataType: 'uint8',
      numChannels: 1,
      channel: 0,
      decodeImage: async () => new Uint8Array(),
    })
    expect([...got]).toEqual([...voxels])
  })

  test('raw refuses a chunk of the wrong size', async () => {
    const s = scale()
    await expect(
      decodeChunk(s, new Uint8Array(10), [2, 2, 2], {
        dataType: 'uint16',
        numChannels: 1,
        channel: 0,
        decodeImage: async () => new Uint8Array(),
      }),
    ).rejects.toThrow('expected 16')
  })

  test('jpeg reads z slices stacked vertically, red channel', async () => {
    const s = scale({ encoding: 'jpeg' })
    let asked: number[] = []
    const decodeImage = async (
      _b: Uint8Array,
      _m: string,
      w: number,
      h: number,
    ) => {
      asked = [w, h]
      const rgba = new Uint8Array(w * h * 4)
      for (let i = 0; i < w * h; i++) rgba[i * 4] = i
      return rgba
    }
    const out = await decodeChunk(s, new Uint8Array([0xff, 0xd8]), [3, 2, 2], {
      dataType: 'uint8',
      numChannels: 1,
      channel: 0,
      decodeImage,
    })
    expect(asked).toEqual([3, 4])
    expect([...out]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
  })

  test('jpeg rgb interleaves R, G and B', async () => {
    const decodeImage = async () => new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255])
    const out = await decodeChunk(
      scale({ encoding: 'jpeg' }),
      new Uint8Array([0xff, 0xd8]),
      [2, 1, 1],
      { dataType: 'uint8', numChannels: 3, channel: 0, decodeImage, rgb: true },
    )
    expect([...out]).toEqual([1, 2, 3, 4, 5, 6])
  })

  test('compressed_segmentation is refused for now', async () => {
    await expect(
      decodeChunk(
        scale({ encoding: 'compressed_segmentation' }),
        new Uint8Array(4),
        [1, 1, 1],
        {
          dataType: 'uint32',
          numChannels: 1,
          channel: 0,
          decodeImage: async () => new Uint8Array(),
        },
      ),
    ).rejects.toThrow('not supported yet')
  })
})
