import { describe, expect, test } from 'bun:test'
import { chunkVolume } from '@/volume/chunking'
import {
  drawingBitmapToRGBA,
  drawingBitmapToRGBAInto,
  drawingBoxUpload,
  drawingChunkUploads,
} from './NVDrawingTexture'

// 4x2x2 RGBA drawing split into two 2x2x2 chunks along x.
const dims = [4, 2, 2]
const plan = chunkVolume([4, 2, 2], 2, [0, 0, 0])
const rgba = Uint8Array.from({ length: 4 * 2 * 2 * 4 }, (_, i) => i)

function uploads(reuse: boolean, dirty?: number[]) {
  return Array.from(
    drawingChunkUploads(rgba, dims, plan, reuse, dirty),
    ([i, bytes, texDims]) => ({ i, first: bytes[0], texDims }),
  )
}

describe('drawingChunkUploads', () => {
  test('uploads every chunk when textures are new', () => {
    expect(uploads(false, [1])).toEqual([
      { i: 0, first: 0, texDims: [2, 2, 2] },
      { i: 1, first: 8, texDims: [2, 2, 2] },
    ])
  })

  test('re-uploads only dirty chunks when reusing textures', () => {
    expect(uploads(true, [1]).map((u) => u.i)).toEqual([1])
    expect(uploads(true).map((u) => u.i)).toEqual([0, 1])
  })
})

describe('drawingBitmapToRGBAInto', () => {
  // Labels 1 and 2 are coloured; 3 is outside the LUT, so transparent.
  const lut = Uint8ClampedArray.from([
    0, 0, 0, 0, 10, 20, 30, 200, 40, 50, 60, 100,
  ])
  const dims = [4, 3, 2] as const
  const bitmap = Uint8Array.from({ length: 4 * 3 * 2 }, (_, i) => i % 4)
  const voxel = (rgba: Uint8Array, x: number, y: number, z: number) => {
    const o = (x + dims[0] * (y + dims[1] * z)) * 4
    return Array.from(rgba.subarray(o, o + 4))
  }

  test('without a box converts every voxel, scaling alpha by opacity', () => {
    const rgba = new Uint8Array(bitmap.length * 4).fill(255)
    drawingBitmapToRGBAInto(bitmap, rgba, lut, 0, 0.5)
    expect(voxel(rgba, 0, 0, 0)).toEqual([0, 0, 0, 0])
    expect(voxel(rgba, 1, 0, 0)).toEqual([10, 20, 30, 100])
    expect(voxel(rgba, 2, 2, 1)).toEqual([40, 50, 60, 50])
    expect(voxel(rgba, 3, 1, 1)).toEqual([0, 0, 0, 0])
    expect(Array.from(rgba)).toEqual(
      Array.from(drawingBitmapToRGBA(bitmap, lut, 0, 0.5)),
    )
  })

  test('with a box converts only its voxels, erased ones included', () => {
    const rgba = drawingBitmapToRGBA(bitmap, lut, 0, 1)
    const before = rgba.slice()
    const edited = bitmap.slice()
    edited[1 + 4 * (1 + 3 * 0)] = 0 // erase (1,1,0), inside the box
    edited[2 + 4 * (2 + 3 * 1)] = 1 // recolour (2,2,1), inside the box
    edited[0] = 2 // paint (0,0,0), outside the box
    const box = {
      min: [1, 1, 0] as [number, number, number],
      max: [2, 2, 1] as [number, number, number],
    }
    drawingBitmapToRGBAInto(edited, rgba, lut, 0, 1, dims, box)
    expect(voxel(rgba, 1, 1, 0)).toEqual([0, 0, 0, 0])
    expect(voxel(rgba, 2, 2, 1)).toEqual([10, 20, 30, 200])
    // Outside the box nothing is touched, changed bitmap or not.
    expect(voxel(rgba, 0, 0, 0)).toEqual(voxel(before, 0, 0, 0))
    const full = drawingBitmapToRGBA(edited, lut, 0, 1)
    for (let z = 0; z < dims[2]; z++)
      for (let y = 0; y < dims[1]; y++)
        for (let x = 0; x < dims[0]; x++) {
          const inBox = x >= 1 && x <= 2 && y >= 1 && y <= 2
          expect(voxel(rgba, x, y, z)).toEqual(
            voxel(inBox ? full : before, x, y, z),
          )
        }
  })
})

describe('drawingBoxUpload', () => {
  test('cuts the box out of the whole-volume rgba, x fastest', () => {
    // 4x2x2 RGBA whose first byte per voxel is the voxel's flat index.
    const whole = Uint8Array.from({ length: 4 * 2 * 2 * 4 }, (_, i) =>
      i % 4 === 0 ? i / 4 : 255,
    )
    const { origin, size, bytes } = drawingBoxUpload(whole, [4, 2, 2], {
      min: [1, 0, 1],
      max: [2, 1, 1],
    })
    expect(origin).toEqual([1, 0, 1])
    expect(size).toEqual([2, 2, 1])
    expect(bytes.length).toBe(2 * 2 * 1 * 4)
    expect([bytes[0], bytes[4], bytes[8], bytes[12]]).toEqual([9, 10, 13, 14])
  })
})
