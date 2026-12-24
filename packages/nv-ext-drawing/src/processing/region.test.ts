import { expect, test } from 'bun:test'
import type { DrawingDims } from './drawing'
import { type MagicWandOptions, magicWand } from './magicWand'
import { boxDims, cropBox, magicWandBox, type VoxelBox } from './region'

const dims: DrawingDims = { dimX: 40, dimY: 30, dimZ: 20 }
const nVox = dims.dimX * dims.dimY * dims.dimZ

test('magicWandBox: the reach of the wand, clipped to the volume', () => {
  // 10 mm at 2 x 5 x 3 mm voxels reaches 5, 2 and 4 voxels.
  expect(
    magicWandBox([20, 15, 10], dims, { maxDistanceMM: 10 }, [2, 5, 3]),
  ).toEqual({ min: [15, 13, 6], max: [25, 17, 14] })
  // Near a corner the box stops at the volume.
  expect(magicWandBox([1, 29, 0], dims, { maxDistanceMM: 3 })).toEqual({
    min: [0, 26, 0],
    max: [4, 29, 3],
  })
  // No maximum distance: the whole volume.
  expect(magicWandBox([20, 15, 10], dims)).toEqual({
    min: [0, 0, 0],
    max: [39, 29, 19],
  })
  // The wand squares the distance: a negative one reaches as far.
  expect(magicWandBox([1, 29, 0], dims, { maxDistanceMM: -3 })).toEqual(
    magicWandBox([1, 29, 0], dims, { maxDistanceMM: 3 }),
  )
  expect(magicWandBox([40, 0, 0], dims)).toBeNull()
  expect(magicWandBox([0, -1, 0], dims)).toBeNull()
})

test('magicWandBox: a 2D wand is one voxel thick across its slice', () => {
  const seed: [number, number, number] = [20, 15, 10]
  const box = (sliceAxis: number) =>
    magicWandBox(seed, dims, { is2D: true, sliceAxis, maxDistanceMM: 2 })
  expect(box(0)).toEqual({ min: [18, 13, 10], max: [22, 17, 10] }) // axial
  expect(box(1)).toEqual({ min: [18, 15, 8], max: [22, 15, 12] }) // coronal
  expect(box(2)).toEqual({ min: [20, 13, 8], max: [20, 17, 12] }) // sagittal
  expect(magicWandBox(seed, dims, { is2D: true, sliceAxis: 0 })).toEqual({
    min: [0, 0, 10],
    max: [39, 29, 10],
  })
})

test('cropBox copies the box, x fastest', () => {
  const volume = Uint8Array.from({ length: nVox }, (_, i) => i % 251)
  const box: VoxelBox = { min: [3, 4, 5], max: [5, 5, 6] }
  const out = cropBox(volume, dims, box, new Uint8Array(3 * 2 * 2))
  const at = (x: number, y: number, z: number) =>
    volume[x + dims.dimX * (y + dims.dimY * z)]
  // biome-ignore format: one row of the box per line
  expect([...out]).toEqual([
    at(3, 4, 5), at(4, 4, 5), at(5, 4, 5),
    at(3, 5, 5), at(4, 5, 5), at(5, 5, 5),
    at(3, 4, 6), at(4, 4, 6), at(5, 4, 6),
    at(3, 5, 6), at(4, 5, 6), at(5, 5, 6),
  ])
})

// Smooth blobs: fills are large, irregular and cut by the distance limit.
const image = Float32Array.from({ length: nVox }, (_, i) => {
  const x = i % dims.dimX
  const y = Math.floor(i / dims.dimX) % dims.dimY
  const z = Math.floor(i / (dims.dimX * dims.dimY))
  return 100 + 60 * Math.sin(x / 4) * Math.cos(y / 5) + 30 * Math.sin(z / 3)
})

/** The wand run inside its box, pasted back into a copy of `bitmap`. */
function fillInBox(
  seed: [number, number, number],
  bitmap: Uint8Array,
  options: MagicWandOptions,
  voxelSizeMM?: [number, number, number],
) {
  const out = bitmap.slice()
  const box = magicWandBox(seed, dims, options, voxelSizeMM)
  if (!box) return { out, filledCount: 0 }
  const d = boxDims(box)
  const n = d.dimX * d.dimY * d.dimZ
  const voxels = cropBox(bitmap, dims, box, new Uint8Array(n))
  const result = magicWand(
    [seed[0] - box.min[0], seed[1] - box.min[1], seed[2] - box.min[2]],
    voxels,
    d,
    cropBox(image, dims, box, new Float32Array(n)),
    options,
    undefined,
    voxelSizeMM,
  )
  let o = 0
  for (let z = box.min[2]; z <= box.max[2]; z++)
    for (let y = box.min[1]; y <= box.max[1]; y++)
      for (let x = box.min[0]; x <= box.max[0]; x++)
        out[x + dims.dimX * (y + dims.dimY * z)] = voxels[o++]
  return { out, filledCount: result.filledCount }
}

// biome-ignore format: one case per line
const cases: [string, MagicWandOptions, [number, number, number]?][] = [
  ['3D, 6 mm', { tolerance: 25, maxDistanceMM: 6 }],
  ['3D, 9 mm, anisotropic voxels', { tolerance: 25, maxDistanceMM: 9 }, [1, 2.5, 3]],
  ['3D, 26-connected', { tolerance: 15, maxDistanceMM: 5, connectivity: 26 }],
  ['axial slice', { tolerance: 25, is2D: true, sliceAxis: 0, maxDistanceMM: 8 }],
  ['coronal slice, no limit', { tolerance: 25, is2D: true, sliceAxis: 1 }],
  ['sagittal slice', { tolerance: 25, is2D: true, sliceAxis: 2, maxDistanceMM: 7 }],
  ['no limit', { tolerance: 10 }],
]

for (const [name, options, voxelSizeMM] of cases) {
  test(`filling inside the box paints what the whole volume does (${name})`, () => {
    // Existing labels must survive, in and out of the box.
    const bitmap = Uint8Array.from({ length: nVox }, (_, i) =>
      i % 17 === 0 ? 3 : 0,
    )
    for (const seed of [
      [20, 15, 10],
      [2, 27, 1],
      [39, 0, 19],
    ] as [number, number, number][]) {
      const whole = bitmap.slice()
      const expected = magicWand(
        seed,
        whole,
        dims,
        image,
        { ...options, penValue: 2 },
        undefined,
        voxelSizeMM,
      )
      const got = fillInBox(
        seed,
        bitmap,
        { ...options, penValue: 2 },
        voxelSizeMM,
      )
      expect(got.filledCount).toBe(expected.filledCount)
      expect(got.filledCount).toBeGreaterThan(1)
      expect(got.out).toEqual(whole)
    }
  })
}

test('a large fill takes linear time', () => {
  // 1.5 million voxels in one region: a queue that shifted its head would
  // move the whole array for each of them.
  const big: DrawingDims = { dimX: 250, dimY: 200, dimZ: 30 }
  const n = big.dimX * big.dimY * big.dimZ
  const bitmap = new Uint8Array(n)
  const t0 = performance.now()
  const r = magicWand([125, 100, 15], bitmap, big, new Float32Array(n), {})
  expect(r.filledCount).toBe(n)
  expect(bitmap.every((v) => v === 1)).toBe(true)
  expect(performance.now() - t0).toBeLessThan(5000)
})
