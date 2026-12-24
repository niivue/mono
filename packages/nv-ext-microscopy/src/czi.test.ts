import { expect, test } from 'bun:test'
import { decodeBlock } from './czi'
import { loadMicroscopyVolumes, openMicroscopy } from './index'
import {
  type Block,
  czi as cziBytes,
  JPEG_XR,
  RAW,
  ZSTD_HEADER,
} from './testing/czi'

const czi = (blocks: Block[]) => new Blob([cziBytes(blocks)])

// [[1000, 1001], [1256, 65535]], from imagecodecs.jpegxr_encode(level=100)
const JXR = Uint8Array.fromBase64(
  'SUm8ASAAAAAkw91vA07+S7GFPXd2jckLAAAAAAAAAAAIAAG8AQAQAAAACAAAAAK8BAABAAAAAAAAAIC8BAABAAAAAgAAAIG8BAABAAAAAgAAAIK8CwABAAAAAADAQoO8CwABAAAAAADAQsC8BAABAAAAhgAAAMG8BAABAAAAPQEAAAAAAABXTVBIT1RPABEBwAIAAQABAACAIAgAAARv/wABAAABAIWCq1eF48DC8ahBQlGF0MjC6DhBPUIJ6hhaTxhaSBBNSIJfCCXwgkjwSRgi5ubjXfTUrUXw3DgBhtAEiDJrsYbwPgw2DfRhkfMIM4Zhhtf1DDSZYIMq8RhmUUIMpwhBhcngzhogy8l4bqcvmG1jz0w1Xlu56MN1A/zDavK6YarXsx6N7MUx4bqcvmG1jz0w1Xl8x4b4gQgxPIIMzwRhvu1jDQokINFeIw0KJjDba9EGhRMQZx4QQZmIiDE83hmeDhjBro3szuvxrldGG6gf0YbV5WjDVa9uvRv7ndeGVgQw3wDxhfMIg1lWiDWVaMN9nEQaKphhrKtGGrawYbbAhBo+miC+YfDF/uGVf/Tx5XRv7u6/jeJdPFiS2TsNsA==',
)

test('scenes hold their own channels and slices, raw or Zstandard', async () => {
  const plane = (S: number, C: number, Z: number, value: number): Block => ({
    // Scenes lie at different places on the slide.
    at: { X: 100 * S, C, Z, S },
    pixels: [value, value + 1, value + 0x100, value + 0x200],
    compression: C ? ZSTD_HEADER : RAW,
  })
  const file = czi([
    plane(1, 0, 0, 1000),
    plane(1, 1, 0, 2000),
    // Channel 2 was recorded in the first slice only.
    plane(1, 0, 1, 3000),
    plane(0, 0, 0, 4000),
    plane(0, 1, 0, 5000),
    { at: { S: 0, C: 0, Z: 0 }, pixels: [9, 9, 9, 9], isPyramid: true },
    { at: { S: 0, C: 0, Z: 0 }, pixels: [9], stored: [1, 1] },
  ])
  const images = await openMicroscopy(file)
  expect(images.map((i) => [i.name, ...i.dims])).toEqual([
    ['A1', 2, 2, 1],
    ['B&2', 2, 2, 2],
  ])
  expect(images[1].channels.map((c) => [c.name, ...(c.color ?? [])])).toEqual([
    ['DAPI', 0, 0, 255],
    ['GFP', 0, 255, 0x33],
  ])
  expect(images[1].spacingUm?.map((s) => s.toFixed(3))).toEqual([
    '0.100',
    '0.200',
    '0.100',
  ])
  const [a, b] = await images[1].read(0, [0, 1])
  expect([...a]).toEqual([1000, 1001, 1256, 1512, 3000, 3001, 3256, 3512])
  expect([...b]).toEqual([2000, 2001, 2256, 2512, 0, 0, 0, 0])
  expect(await loadMicroscopyVolumes(images, { image: 1 })).toHaveLength(2)
})

test('channels keep their names, and are blank where they skip a time point', async () => {
  const block = (T: number, C: number, S = 0): Block => ({
    at: { T, C, S },
    pixels: [T, C, 0, 9],
  })
  // Scene -1 belongs to every scene.
  const [image] = await openMicroscopy(
    czi([block(0, 1), block(1, 1), block(2, 1), block(1, 0, -1)]),
  )
  expect(image.channels.map((c) => c.name)).toEqual(['DAPI', 'GFP'])
  expect(image.timepoints).toBe(3)
  expect((await image.read(2, [0, 1])).map((v) => [...v])).toEqual([
    [0, 0, 0, 0],
    [2, 1, 0, 9],
  ])
  const [second] = await openMicroscopy(czi([block(0, 1)]))
  expect(second.channels.map((c) => c.name)).toEqual(['GFP'])
  expect([...(await second.read(0, [0]))[0]]).toEqual([0, 1, 0, 9])
})

test('JPEG XR planes are decoded, and refused when damaged', async () => {
  const at = { C: 0 }
  const file = czi([
    { at: { ...at, Z: 0 }, pixels: JXR, compression: JPEG_XR },
    { at: { ...at, Z: 1 }, pixels: [1, 2, 3, 4], compression: JPEG_XR },
  ])
  const [image] = await openMicroscopy(file)
  const [voxels] = await image.read(0, [0])
  expect([...voxels]).toEqual([1000, 1001, 1256, 65535, 1, 2, 3, 4])
  // As long as its pixels would be, but still JPEG XR.
  const pixels = JXR.subarray(0, 8)
  const [damaged] = await openMicroscopy(
    czi([{ at, pixels, compression: JPEG_XR }]),
  )
  await expect(damaged.read(0, [0])).rejects.toThrow('damaged')
})

test('mosaics are refused', async () => {
  const pixels = [1, 2, 3, 4]
  const tiles = [0, 2].map((X) => ({ at: { X, M: X / 2, C: 0 }, pixels }))
  await expect(openMicroscopy(czi(tiles))).rejects.toThrow('mosaic')
})

test('slices far apart cannot make a small file a huge stack', async () => {
  const pixels = [1, 2, 3, 4]
  const sparse = [0, 10000].map((Z) => ({ at: { C: 0, Z }, pixels }))
  await expect(openMicroscopy(czi(sparse))).rejects.toThrow('2 slices')
})

test('Zstandard output stops at the plane size', async () => {
  const bomb = new Uint8Array(Bun.zstdCompressSync(new Uint8Array(64 << 20)))
  await expect(decodeBlock(bomb, 5, 8, 2)).rejects.toThrow('damaged')
  // Without a size, zstddec would unpack all 64 MB first.
  await expect(decodeBlock(bomb, 5, 0, 2)).rejects.toThrow('no pixels')
})

test('a Zstandard frame as long as its plane is still decoded', async () => {
  const pixels = new Uint8Array(18)
  pixels[17] = 7 // 17 zeros and a 7 compress to exactly 18 bytes
  const frame = new Uint8Array(Bun.zstdCompressSync(pixels))
  expect(frame.length).toBe(pixels.length)
  expect([...(await decodeBlock(frame, 5, 18, 1))]).toEqual([...pixels])
})
