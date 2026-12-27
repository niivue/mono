import { expect, spyOn, test } from 'bun:test'
import { openMicroscopy } from './index'

const utf16 = (text: string) => new Uint8Array(Buffer.from(text, 'utf16le'))

function text(content: string): Uint8Array<ArrayBuffer> {
  const head = Buffer.alloc(13)
  head.writeUInt32LE(0x70, 0)
  head.writeUInt8(0x2a, 8)
  head.writeUInt32LE(content.length, 9)
  return new Uint8Array(Buffer.concat([head, utf16(content)]))
}

/** `axes`: [id, count, bytes to the next, length in meters]. */
const image = (channels: string, axes: number[][]) =>
  `<Data><Image><ImageDescription><Channels>${channels}</Channels><Dimensions>${axes
    .map(
      ([id, count, inc, length = 0]) =>
        `<DimensionDescription DimID="${id}" NumberOfElements="${count}" Origin="4e-07" Length="${length}" Unit="m" BytesInc="${inc}"/>`,
    )
    .join('')}</Dimensions></ImageDescription></Image></Data>`

const channel = (inc: number, lut: string, dye = '') =>
  `<ChannelDescription DataType="0" Resolution="8" LUTName="${lut}" BytesInc="${inc}"><ChannelProperty><Key>DyeName</Key><Value>${dye}</Value></ChannelProperty></ChannelDescription>`

function lif(series: [name: string, xml: string, bytes: number][]): Blob {
  const id = (i: number) => `MemBlock_${i}`
  const xml = series.map(
    ([name, data, bytes], i) =>
      `<Element Name="${name}">${data}<Memory Size="${bytes}" MemoryBlockID="${id(i)}"/></Element>`,
  )
  return new Blob([
    text(
      `<LMSDataContainerHeader Version="2"><Element Name="file"><Children><Element Name="Folder"><Children>${xml.join('')}</Children></Element></Children></Element></LMSDataContainerHeader>`,
    ),
    ...series.flatMap(([, , bytes], i) => {
      const head = Buffer.alloc(22)
      head.writeUInt32LE(0x70, 0)
      head.writeUInt8(0x2a, 8)
      head.writeBigUInt64LE(BigInt(bytes), 9)
      head.writeUInt8(0x2a, 17)
      head.writeUInt32LE(id(i).length, 18)
      // Every byte tells its place.
      return [
        new Uint8Array(head),
        utf16(id(i)),
        Uint8Array.from({ length: bytes }, (_, b) => b),
      ]
    }),
  ])
}

test('samples are found by the byte steps the XML states', async () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {})
  const images = await openMicroscopy(
    lif([
      [
        // Interleaved channels; Y slowest, as an XZY scan stores it.
        'xzy',
        image(channel(0, 'Red', 'Leica/ALEXA 546') + channel(1, 'Gray'), [
          [1, 2, 2, 1e-6],
          [3, 2, 4, 3e-6],
          [2, 2, 8, 2e-6],
        ]),
        16,
      ],
      [
        // Two tiles of two wavelengths.
        'scan',
        image(channel(0, 'Gray'), [
          [1, 2, 1, 1e-6],
          [2, 1, 2],
          [5, 2, 2, 1e-8],
          [10, 2, 4],
        ]),
        8,
      ],
      [
        // One channel in one piece, Y slowest.
        'gray',
        image(channel(0, 'Gray'), [
          [1, 2, 1],
          [3, 2, 2],
          [2, 2, 4],
        ]),
        8,
      ],
      // Two Z axes: neither may be dropped.
      [
        'nested',
        image(channel(0, 'Gray'), [
          [1, 1, 1],
          [3, 2, 1],
          [3, 2, 2],
        ]),
        4,
      ],
      [
        'turned',
        image(channel(0, 'Gray'), [
          [1, 2, 1],
          [6, 2, 2],
        ]),
        4,
      ],
    ]),
  )
  // An image that cannot be shown does not hide the rest.
  expect(warn).toHaveBeenCalledTimes(2)
  warn.mockRestore()
  expect(images.map((i) => [i.name, ...i.dims])).toEqual([
    ['Folder/xzy', 2, 2, 2],
    ['Folder/scan, tile 1', 2, 1, 1],
    ['Folder/scan, tile 2', 2, 1, 1],
    ['Folder/gray', 2, 2, 2],
  ])
  const [xzy, , tile, gray] = images
  expect(xzy.spacingUm?.map(Math.round)).toEqual([1, 2, 3])
  expect(xzy.channels.map((c) => [c.name, ...(c.color ?? [])])).toEqual([
    ['ALEXA 546', 255, 0, 0],
    ['Channel 2', 255, 255, 255],
  ])
  expect((await xzy.read(0, [1])).map((v) => [...v])).toEqual([
    [1, 3, 9, 11, 5, 7, 13, 15],
  ])
  expect([...(await gray.read(0, [0]))[0]]).toEqual([0, 1, 4, 5, 2, 3, 6, 7])
  expect(tile.channels.map((c) => c.name)).toEqual(['400 nm', '410 nm'])
  expect((await tile.read(0, [0, 1])).map((v) => [...v])).toEqual([
    [4, 5],
    [6, 7],
  ])
})

test('a time point is read without the ones between its rows', async () => {
  const axes = [
    [1, 2, 1],
    [4, 40, 2],
    [2, 3, 80],
  ]
  const file = lif([['xty', image(channel(0, 'Gray'), axes), 240]])
  const [xty] = await openMicroscopy(file)
  const slice = spyOn(file, 'slice')
  expect([...(await xty.read(3, [0]))[0]]).toEqual([6, 7, 86, 87, 166, 167])
  const bytes = slice.mock.calls.map(([from = 0, to = 0]) => to - from)
  expect(bytes).toEqual([2, 2, 2])
})

test('a stack in one piece is one read, which can be cancelled', async () => {
  const axes = [
    [1, 2, 1],
    [2, 2, 2],
    [3, 2, 4],
  ]
  const file = lif([['xyz', image(channel(0, 'Gray'), axes), 8]])
  const [xyz] = await openMicroscopy(file)
  const slice = spyOn(file, 'slice')
  expect([...(await xyz.read(0, [0]))[0]]).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  const stop = new AbortController()
  const stopped = xyz.read(0, [0], stop.signal)
  stop.abort()
  await expect(stopped).rejects.toThrow('abort')
  await expect(xyz.read(0, [0], stop.signal)).rejects.toThrow('abort')
  expect(slice).toHaveBeenCalledTimes(2)
})

test('an abort stops a long read part way', async () => {
  const side = 6 * 2 ** 10
  const axes = [
    [1, side, 1],
    [2, side, side],
    [3, 2, side * side],
  ]
  const size = 2 * side * side // 72 MiB: three pieces
  const file = lif([['xyz', image(channel(0, 'Gray'), axes), size]])
  const [xyz] = await openMicroscopy(file)
  const whole = (await xyz.read(0, [0]))[0]
  expect([whole[5], whole[33 * 2 ** 20 + 5], whole[size - 1]]).toEqual([
    5, 5, 255,
  ])
  const slice = spyOn(file, 'slice')
  const stop = new AbortController()
  const stopped = xyz.read(0, [0], stop.signal)
  stop.abort()
  await expect(stopped).rejects.toThrow('abort')
  expect(slice).toHaveBeenCalledTimes(2)
})

test('a LOF file describes its pixels after them', async () => {
  const head = Buffer.alloc(19)
  for (const mark of [0, 5, 10]) head.writeUInt8(0x2a, mark)
  head.writeBigUInt64LE(4n, 11)
  const file = new Blob([
    text('LMS_Object_File'),
    new Uint8Array(head),
    Uint8Array.of(1, 2, 3, 4),
    text(
      image(channel(0, 'Gray'), [
        [1, 2, 1],
        [2, 2, 2],
      ]),
    ),
  ])
  const [lof] = await openMicroscopy(file)
  expect([...(await lof.read(0, [0]))[0]]).toEqual([1, 2, 3, 4])
})

test('steps that overlap cannot make a small block a huge stack', async () => {
  const axes = [1, 2, 3].map((id) => [id, 1500, 1])
  const file = lif([['overlap', image(channel(0, 'Gray'), axes), 4500]])
  await expect(openMicroscopy(file)).rejects.toThrow('more samples')
})
