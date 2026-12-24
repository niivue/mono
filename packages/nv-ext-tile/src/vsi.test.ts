import { expect, test } from 'bun:test'
import { openSlide } from './open'

/** A metadata record of `fields`; a nested record is data without a size. */
function record(
  fields: [tag: number, data: Uint8Array | number, key?: number][],
) {
  const parts: Buffer[] = []
  let next = 24
  for (const [i, [tag, value, key]] of fields.entries()) {
    // A number is stored in place of the size.
    const data = typeof value === 'number' ? Buffer.alloc(0) : value
    const head = Buffer.alloc(key === undefined ? 16 : 20)
    const isRecord = data[2] === 0x49 && data[3] === 0x53
    head[3] = (isRecord ? 0x90 : 0) | (key === undefined ? 0 : 0x08)
    head.writeUInt32LE(tag, 4)
    next += head.length + data.length
    head.writeUInt32LE(i === fields.length - 1 ? 0 : next, 8)
    head.writeUInt32LE(typeof value === 'number' ? value : data.length, 12)
    if (key !== undefined) head.writeUInt32LE(key, 16)
    parts.push(head, Buffer.from(data))
  }
  const start = Buffer.from([24, 0, 0x49, 0x53, ...Array(20).fill(0)])
  start.writeUInt32LE(24, 8)
  start.writeUInt32LE(fields.length, 16)
  return Buffer.concat([start, ...parts])
}

const utf16 = (text: string) => Buffer.from(`${text}\0`, 'utf16le')

const scan = (name: string, width: number, height: number, type = 0) =>
  record([
    [
      2002,
      record([
        [2037, words(0)],
        [2018, record([[2053, words(0, 0, width, height)]])],
      ]),
    ],
    [
      2005,
      record([
        [2019, Buffer.from(new Float64Array([0.5, 0.25]).buffer)],
        [2020, utf16('10^-6m^1')],
        [2030, utf16(name)],
        [2074, type],
      ]),
    ],
  ])

const words = (...values: number[]) =>
  Buffer.from(new Uint32Array(values).buffer)

/** Tiles of 4 x 4 pixels, each a single byte: its number in `tiles`. */
function ets(compression: number, tiles: [x: number, y: number, z: number][]) {
  const at = 176
  return Buffer.concat([
    Buffer.from('SIS\0'),
    words(64, 2, 4, 64, 0, 40, 0, at + tiles.length, 0, tiles.length),
    Buffer.alloc(20),
    Buffer.from('ETS\0'),
    words(0, 2, 3, 4, compression, 90, 4, 4, 1),
    Buffer.alloc(68),
    words(0xcccccc),
    Buffer.from(tiles.map((_, i) => i)),
    ...tiles.map(([x, y, zoom], i) => words(4, x, y, 0, zoom, at + i, 0, 1, 0)),
  ])
}

function file(path: string, data: Uint8Array) {
  const f = new File([new Uint8Array(data)], path.split('/').pop() ?? '')
  Object.defineProperty(f, 'webkitRelativePath', { value: path })
  return f
}

test('a .vsi lists the scans its folder holds, and why others do not open', async () => {
  const metadata = record([
    [
      2000,
      record([
        [2001, scan('Overview', 2, 2), 1],
        [2001, scan('20x', 7, 5), 10001],
        [2001, scan('20x', 7, 5), 10001],
        [2001, scan('40x', 3, 3), 10002],
        [2001, scan('Etikett', 8, 8, 256), 10003],
        [2001, scan('Empty', 1, 1), 10004],
      ]),
    ],
  ])
  const tiles = ets(2, [
    [1, 1, 0],
    [0, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ])
  const { kind, candidates, skipped } = await openSlide([
    file('a/S.vsi', Buffer.concat([Buffer.from('II*\0\0\0\0\0'), metadata])),
    file('a/_S_/stack1/frame_t.ets', ets(5, [[0, 0, 0]])),
    // Another slide's folder has the same file names.
    file('b/_S_/stack10001/frame_t.ets', ets(5, [[0, 0, 0]])),
    file('a/_S_/stack10001/frame_t.ets', tiles),
    file('a/_S_/stack10003/frame_t.ets', tiles),
    file('a/_S_/stack10004/frame_t.ets', ets(2, [[9, 9, 0]])),
  ])
  expect(kind).toBe('vsi')
  // The label is larger, but never first.
  expect(candidates.map((c) => [c.label, c.isLabel])).toEqual([
    ['20x, S.vsi', false],
    ['Etikett, S.vsi', true],
  ])
  expect(skipped?.map((s) => s.reason)).toEqual([
    '_S_/stack10002/frame_t.ets is missing: open the whole folder',
    'lossless JPEG is not supported',
    'it has no tiles',
  ])

  const source = await candidates[0].open()
  const { levels, pixelSpacingMM, backgroundColor } = source.manifest
  expect(backgroundColor).toEqual([0.8, 0.8, 0.8, 1])
  expect(pixelSpacingMM).toEqual([0.0005, 0.00025])
  expect(levels.map((l) => [l.width, l.height])).toEqual([
    [7, 5],
    [4, 3],
  ])
  const read = await Promise.all(
    levels.flatMap((level) =>
      level.tiles.map(
        async (t) => t && (await source.fetchTileBytes(level, t, ''))[0],
      ),
    ),
  )
  expect(read).toEqual([1, null, 2, 0, 3])
})

test('a damaged .vsi is named in the error', async () => {
  const metadata = record([[2000, record([[2001, scan('20x', 7, 5), 1]])]])
  const cut = Buffer.concat([Buffer.from('II*\0\0\0\0\0'), metadata]).subarray(
    0,
    40,
  )
  const tiles = file('a/_S_/stack1/frame_t.ets', ets(2, [[0, 0, 0]]))
  await expect(openSlide([file('a/S.vsi', cut), tiles])).rejects.toThrow(
    'S.vsi is damaged',
  )
})
