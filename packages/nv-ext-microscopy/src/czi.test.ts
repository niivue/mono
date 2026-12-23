import { expect, test } from 'bun:test'
import { decodeBlock } from './czi'
import { loadMicroscopyVolumes, openMicroscopy } from './index'

const RAW = 0
const JPEG_XR = 4
const ZSTD_HEADER = 6

interface Block {
  at: Record<string, number>
  pixels: number[]
  compression?: number
  isPyramid?: boolean
  stored?: number
}

/** 2 x 2 pixels of 16 bits per block. */
function czi(blocks: Block[]): Blob {
  const parts: Buffer[] = []
  let at = 0
  const segment = (id: string, data: Buffer) => {
    const header = Buffer.alloc(32)
    header.write(id)
    header.writeBigInt64LE(BigInt(data.length), 16)
    header.writeBigInt64LE(BigInt(data.length), 24)
    parts.push(header, data)
    at += 32 + data.length
    return at - 32 - data.length
  }
  const head = Buffer.alloc(80)
  segment('ZISRAWFILE', head)
  const entries = blocks.map((block) => {
    const { compression = RAW, stored = 2 } = block
    const raw = Buffer.from(new Uint16Array(block.pixels).buffer)
    const split = Buffer.from([
      ...raw.filter((_, i) => i % 2 === 0),
      ...raw.filter((_, i) => i % 2 === 1),
    ])
    const data =
      compression === ZSTD_HEADER
        ? Buffer.concat([Buffer.from([3, 1, 1]), Bun.zstdCompressSync(split)])
        : raw
    const dims = Object.entries({ X: 0, Y: 0, ...block.at })
    const entry = Buffer.alloc(32 + 20 * dims.length)
    entry.write('DV')
    entry.writeInt32LE(1, 2) // Gray16
    entry.writeBigInt64LE(BigInt(at), 6)
    entry.writeInt32LE(compression, 18)
    entry.writeUInt8(Number(block.isPyramid ?? false), 22)
    entry.writeInt32LE(dims.length, 28)
    for (const [i, [name, start]] of dims.entries()) {
      const from = 32 + 20 * i
      const isPlane = name === 'X' || name === 'Y'
      entry.write(name, from)
      entry.writeInt32LE(start, from + 4)
      entry.writeInt32LE(isPlane ? 2 : 1, from + 8)
      entry.writeInt32LE(isPlane ? stored : 0, from + 16)
    }
    const sizes = Buffer.alloc(16)
    const note = Buffer.from('<METADATA/>')
    sizes.writeInt32LE(note.length, 0)
    sizes.writeBigInt64LE(BigInt(data.length), 8)
    const padded = Buffer.alloc(Math.max(240, entry.length))
    entry.copy(padded)
    segment('ZISRAWSUBBLOCK', Buffer.concat([sizes, padded, note, data]))
    return entry
  })
  const count = Buffer.alloc(128)
  count.writeInt32LE(entries.length)
  head.writeBigInt64LE(
    BigInt(segment('ZISRAWDIRECTORY', Buffer.concat([count, ...entries]))),
    52,
  )
  const xml =
    Buffer.from(`<?xml version="1.0"?><ImageDocument><Metadata><Information><Image><Dimensions>
    <Channels><Channel Id="a" Name="Ch1"/><Channel Id="b" Name="Ch2"><Color>#FF00FF33</Color></Channel></Channels>
    <S><Scenes><Scene Index="0" Name="A1"/><Scene Index="1" Name="B&amp;2"/></Scenes></S>
    </Dimensions></Image></Information>
    <Scaling><Items><Distance Id="X"><Value>1E-07</Value></Distance><Distance Id="Y"><Value>2E-07</Value></Distance></Items></Scaling>
    <DisplaySetting><Channels><Channel Id="b" Name="GFP"/><Channel Id="a" Name="DAPI"><Color>#0000FF</Color></Channel></Channels></DisplaySetting>
    </Metadata></ImageDocument>`)
  const length = Buffer.alloc(256)
  length.writeInt32LE(xml.length)
  head.writeBigInt64LE(
    BigInt(segment('ZISRAWMETADATA', Buffer.concat([length, xml]))),
    60,
  )
  return new Blob([new Uint8Array(Buffer.concat(parts))])
}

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
    { at: { S: 0, C: 0, Z: 0 }, pixels: [9], stored: 1 },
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

test('mosaics and JPEG XR are refused', async () => {
  const pixels = [1, 2, 3, 4]
  const tiles = [0, 2].map((X) => ({ at: { X, M: X / 2, C: 0 }, pixels }))
  await expect(openMicroscopy(czi(tiles))).rejects.toThrow('mosaic')
  await expect(
    openMicroscopy(czi([{ at: { C: 0 }, pixels, compression: JPEG_XR }])),
  ).rejects.toThrow('JPEG XR')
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
