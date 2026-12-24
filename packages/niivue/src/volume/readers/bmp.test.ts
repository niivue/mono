import { afterEach, expect, test } from 'bun:test'
import { NiiDataType } from '@/NVConstants'
import { read } from './bmp'

// bun has no image decoder: stand in for createImageBitmap + OffscreenCanvas
// with a 2x1 image of the given RGBA pixels.
function stubDecoder(rgba: number[]): void {
  g.createImageBitmap = async () => ({ width: 2, height: 1, close() {} })
  g.OffscreenCanvas = class {
    getContext() {
      return {
        drawImage() {},
        getImageData: () => ({
          width: 2,
          height: 1,
          data: new Uint8ClampedArray(rgba),
        }),
      }
    }
  }
}

const g = globalThis as Record<string, unknown>
const saved = {
  createImageBitmap: g.createImageBitmap,
  OffscreenCanvas: g.OffscreenCanvas,
}

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete g[key]
    else g[key] = value
  }
})

// A PNG signature and IHDR declaring 2x1, enough for imageSize().
function png2x1(): ArrayBuffer {
  const v = new DataView(new ArrayBuffer(24))
  v.setUint32(0, 0x89504e47)
  v.setUint32(4, 0x0d0a1a0a)
  v.setUint32(16, 2)
  v.setUint32(20, 1)
  return v.buffer
}

// A saved NIfTI takes bitpix from numBitsPerVoxel: 8 with RGBA32 made readers
// size the data at a quarter (the top quarter of a pasted image).
test('colour image is RGBA32 with 32 bits per voxel', async () => {
  stubDecoder([255, 0, 0, 255, 0, 0, 255, 255])
  const { hdr, img } = await read(png2x1())
  expect(hdr.datatypeCode).toBe(NiiDataType.DT_RGBA32)
  expect(hdr.numBitsPerVoxel).toBe(32)
  expect((img as ArrayBuffer).byteLength).toBe(2 * 4)
})

test('grayscale image is UINT8 with 8 bits per voxel', async () => {
  stubDecoder([7, 7, 7, 255, 9, 9, 9, 255])
  const { hdr, img } = await read(png2x1())
  expect(hdr.datatypeCode).toBe(NiiDataType.DT_UINT8)
  expect(hdr.numBitsPerVoxel).toBe(8)
  expect(Array.from(img as Uint8Array)).toEqual([7, 9])
})
