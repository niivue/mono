import { describe, expect, spyOn, test } from 'bun:test'
import { deflateSync } from 'node:zlib'
import { loadMicroscopyVolumes, openMicroscopy } from './index'

type Tree = [string, number | string | boolean | Uint8Array | Tree][]

const utf16 = (text: string) => Buffer.from(`${text}\0`, 'utf16le')

/** The binary metadata of ND2 3.x; every number a double. */
function binary(tree: Tree): Buffer {
  return Buffer.concat(
    tree.map(([name, value]) => {
      const head = (type: number) =>
        Buffer.concat([Buffer.from([type, name.length + 1]), utf16(name)])
      if (typeof value === 'number') {
        const data = Buffer.alloc(8)
        data.writeDoubleLE(value)
        return Buffer.concat([head(6), data])
      }
      if (typeof value === 'string')
        return Buffer.concat([head(8), utf16(value)])
      if (typeof value === 'boolean')
        return Buffer.concat([head(1), Buffer.from([Number(value)])])
      const size = Buffer.alloc(8)
      if (value instanceof Uint8Array) {
        size.writeBigUInt64LE(BigInt(value.length))
        return Buffer.concat([head(9), size, value])
      }
      const items = binary(value)
      const count = Buffer.alloc(4)
      count.writeUInt32LE(value.length)
      size.writeBigUInt64LE(BigInt(head(11).length + 12 + items.length))
      const index = Buffer.alloc(8 * value.length)
      return Buffer.concat([head(11), count, size, items, index])
    }),
  )
}

/** The XML metadata of ND2 2.x. */
function xml(tree: Tree): Buffer {
  const nodes = (items: Tree): string =>
    items
      .map(([name, value]) => {
        const tag = name || 'no_name'
        if (value instanceof Uint8Array || typeof value === 'object')
          return `<${tag} runtype="CLxListVariant">${nodes(value as Tree)}</${tag}>`
        const type = { number: 'double', boolean: 'bool' }[
          typeof value as string
        ]
        return `<${tag} runtype="${type ?? 'CLxStringW'}" value="${value}"/>`
      })
      .join('')
  return Buffer.from(
    `<?xml version="1.0"?><variant version="1.0">${nodes([['', tree]])}</variant>`,
  )
}

function nd2(chunks: [string, Uint8Array][]): Blob {
  const parts: Uint8Array[] = []
  const map: Uint8Array[] = []
  let at = 0
  const add = (name: string, data: Uint8Array, padding = 0) => {
    const label = Buffer.alloc(name.length + padding)
    label.write(name)
    const head = Buffer.alloc(16)
    head.writeUInt32LE(0x0abeceda, 0)
    head.writeUInt32LE(label.length, 4)
    head.writeBigUInt64LE(BigInt(data.length), 8)
    const place = Buffer.alloc(16)
    place.writeBigUInt64LE(BigInt(at), 0)
    place.writeBigUInt64LE(BigInt(data.length), 8)
    map.push(Buffer.from(name), place)
    parts.push(head, label, data)
    at += 16 + label.length + data.length
  }
  add('ND2 FILE SIGNATURE CHUNK NAME01!', Buffer.alloc(64))
  for (const [i, [name, data]] of chunks.entries()) add(`${name}!`, data, i % 3)
  const end = Buffer.from('ND2 CHUNK MAP SIGNATURE 0000001!')
  const location = Buffer.alloc(8)
  location.writeBigUInt64LE(BigInt(at))
  add('ND2 FILEMAP SIGNATURE NAME 0001!', Buffer.concat([...map, end]))
  return new Blob([...parts, end, location] as Uint8Array<ArrayBuffer>[])
}

/** Frame `f`: a time, then rows of 2 pixels (gray, B, G, R) and 1 spare byte. */
const frame = (f: number) => {
  const row = [f, 1, 2, 3, f + 100, 4, 5, 6, 255]
  return Buffer.concat([
    Buffer.alloc(8),
    deflateSync(Buffer.from([...row, ...row])),
  ])
}

const attributes: Tree = [
  ['uiWidth', 2],
  ['uiWidthBytes', 9],
  ['uiHeight', 2],
  ['uiComp', 4],
  ['uiBpcInMemory', 8],
  ['eCompression', 0],
]
const plane = (name: string, samples: number): Tree => [
  ['sDescription', name],
  ['uiCompCount', samples],
  ['uiColor', 0x0000ff],
]
const picture: Tree = [
  ['dCalibration', 0.5],
  [
    'sPicturePlanes',
    [
      ['uiCount', 2],
      [
        'sPlaneNew',
        [
          ['a0', plane('GFP &amp; co', 1)],
          ['a1', plane('', 3)],
        ],
      ],
    ],
  ],
]
const loop = (eType: number, parameters: Tree, next: Tree = []): Tree => [
  ['eType', eType],
  ['uLoopPars', parameters],
  ['ppNextLevelEx', next.length ? [['', next]] : []],
]
const zStack = loop(4, [
  ['uiCount', 2],
  ['dZStep', -3],
])

const voxels = async (file: string | File) =>
  new Uint8Array(await (file as File).arrayBuffer()).slice(352)

// 3 x 2 uint16: v+1 to v+5, then 60000, for v = 0, 10, 20, 30, 40.
const CODESTREAMS = [
  'GwAB/5PP/DAkCInaVlsZIRww/9k=',
  'HAAB/5PP/DAoCInaVlsYXnDHvf/Z',
  'HQAB/5PP/DAsCInaVlsOPmguCJ//2Q==',
  'HQAB/5PP/DAsCInaVlr0go05RT//2Q==',
  'HQAB/5PP/DAsCInaVlriTeNbpU//2Q==',
].map((tile) =>
  Buffer.concat([
    Buffer.from(
      '/0//UQApAAAAAAADAAAAAgAAAAAAAAAAAAAAAwAAAAIAAAAAAAAAAAABDwEB/1IADAAAAAEAAAQEAAH/XAAEQID/kAAKAAAAAAA=',
      'base64',
    ),
    Buffer.from(tile, 'base64'),
  ]),
)

/** A file from before 2009: JPEG 2000 boxes, then Nikon's map of them. */
function oldNd2(experiment: [name: string, tree: Tree]): Blob {
  const header = Buffer.alloc(22)
  header.writeUInt32BE(22)
  header.write('ihdr', 4)
  header.writeUInt32BE(2, 8)
  header.writeUInt32BE(3, 12)
  header.set([0, 1, 15, 7], 16)
  const picture: Tree = [
    ['dCalibration', 0.5],
    ['bCalibrated', true],
    [
      'sPicturePlanes',
      [
        ['uiCount', 2],
        ['uiCompCount', 2],
      ],
    ],
  ]
  const boxes: [type: string, label: string, data: Buffer][] = [
    ['jP  ', 'LUNK', Buffer.from([0x0d, 0x0a, 0x87, 0x0a])],
    ['jp2h', 'LUNK', header],
    ...CODESTREAMS.map((c): [string, string, Buffer] => ['jp2c', 'LUNK', c]),
    ['xml ', experiment[0], xml(experiment[1])],
    ['xml ', 'VIMD', xml(picture)],
  ]
  const parts: Buffer<ArrayBuffer>[] = []
  const map = Buffer.alloc(4 + 16 * boxes.length + 40)
  map.writeUInt32BE(boxes.length)
  let at = 0
  for (const [i, [type, label, data]] of boxes.entries()) {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(8 + data.length)
    head.write(type, 4)
    map.write(type + label, 4 + 16 * i)
    map.writeBigUInt64LE(BigInt(at), 12 + 16 * i)
    parts.push(head, Buffer.from(data))
    at += 8 + data.length
  }
  map.write('LABORATORY IMAGING ND BOX MAP 00', map.length - 40)
  map.writeBigUInt64LE(BigInt(map.length), map.length - 8)
  return new Blob([...parts, map])
}

describe('ND2', () => {
  test('reads JPEG 2000 files, whose last frame can lack a channel', async () => {
    const parameters: Tree = [['', [['uiCount', 3]]]]
    const time: Tree = [
      ['eType', 1],
      ['uLoopPars', parameters],
    ]
    const spectrum: Tree = [
      ['eType', 6],
      ['uLoopPars', parameters],
    ]
    for (const experiment of [
      [
        'AIM1',
        [
          ['vMetadata', time],
          ['Version', 1],
        ],
      ],
      [
        'AIMD',
        [
          ['LoopNo00', spectrum],
          ['LoopNo01', time],
        ],
      ],
    ] as [string, Tree][]) {
      const [image] = await openMicroscopy(oldNd2(experiment))
      expect(image.dims).toEqual([3, 2, 1])
      expect(image.spacingUm).toEqual([0.5, 0.5, 0.5])
      expect(image.timepoints).toBe(2)
      expect((await image.read(1, [1, 0])).map((v) => [...v])).toEqual([
        [31, 32, 33, 34, 35, 60000],
        [21, 22, 23, 24, 25, 60000],
      ])
    }
  })

  test('a JPEG 2000 box count past its map is refused before it is used', async () => {
    const bytes = new Uint8Array(await oldNd2(['AIM1', []]).arrayBuffer())
    const length = new DataView(bytes.buffer).getUint32(bytes.length - 8, true)
    bytes[bytes.length - length + 3]++
    await expect(openMicroscopy(new Blob([bytes]))).rejects.toThrow('box map')
  })

  test('3.x: times, then positions, then slices; the unfinished time is not offered', async () => {
    const positions = loop(
      2,
      [
        [
          'Points',
          [
            ['', [['dPosName', 'A1']]],
            ['', [['dPosName', 'skipped']]],
            ['', [['dPosName', '']]],
          ],
        ],
      ],
      zStack,
    )
    positions.push(['pItemValid', new Uint8Array([1, 0, 1])])
    // 3 times x 2 positions x 2 slices, cut off in the last position.
    const frames = Array.from({ length: 11 }, (_, f): [string, Uint8Array] => [
      `ImageDataSeq|${f}`,
      frame(f),
    ])
    const file = nd2([
      ...frames,
      ['ImageAttributesLV', binary([['SLxImageAttributes', attributes]])],
      [
        'ImageMetadataLV',
        binary([['SLxExperiment', loop(1, [['uiCount', 3]], positions)]]),
      ],
      ['ImageMetadataSeqLV|0', binary([['SLxPictureMetadata', picture]])],
    ])

    const images = await openMicroscopy(file)
    expect(images.map((i) => [i.name, i.timepoints])).toEqual([
      ['A1', 3],
      ['Position 2', 2],
    ])
    expect(images[0].dims).toEqual([2, 2, 2])

    const channels = [0, 1]
    const [gray, color] = await loadMicroscopyVolumes(images, {
      image: 1,
      timepoint: 1,
      channels,
    })
    channels.reverse() // the caller's list; later time points must not follow it
    // Time 1, position 1: frames 6 and 7.
    expect([...(await voxels(gray.url))]).toEqual([
      6, 106, 6, 106, 7, 107, 7, 107,
    ])
    const stop = new AbortController()
    const stopped = images[0].read(0, [0], stop.signal)
    stop.abort()
    await expect(stopped).rejects.toThrow('abort')
    expect([...(await voxels(color.url)).slice(0, 6)]).toEqual([
      3, 2, 1, 6, 5, 4,
    ])
    expect(color.name).toBe('Channel 2')

    // Both channels of a frame come from one read.
    const read = spyOn(images[1], 'read')
    const { signal } = new AbortController()
    const [first, second] = await Promise.all(
      [gray, color].map((v) => v.frameSource?.load(0, signal)),
    )
    expect([first?.[0], first?.[4], second?.[0]]).toEqual([2, 3, 3])
    expect(read).toHaveBeenCalledTimes(1)
    await expect(loadMicroscopyVolumes(images, { image: 2 })).rejects.toThrow(
      'Image 2 is out of range (the file has 2)',
    )
  })

  test('2.x: XML metadata, uneven times, calibrated 16-bit frames', async () => {
    const run = (count: number): Tree => [['uiCount', count]]
    const periods: Tree = [
      ['_00', run(1)],
      ['_01', run(9)],
      ['_02', run(1)],
    ]
    const used: Tree = [
      ['_00', 1],
      ['_01', 0],
      ['_02', 1],
    ]
    const times = loop(8, [
      [
        '',
        [
          ['pPeriod', periods],
          ['pPeriodValid', used],
        ],
      ],
    ])
    // The first channel records one slice, the second both.
    const single = loop(4, [['uiCount', 1]])
    times[2] = [
      'ppNextLevelEx',
      [
        ['', single],
        ['', zStack],
      ],
    ]
    // Two more frames than the experiment counts, as stopped recordings have.
    const frames = [0, 1, 2, 3, 4, 5].map((f): [string, Uint8Array] => [
      `ImageDataSeq|${f}`,
      new Uint8Array(
        new Uint16Array([0, 0, 0, 0, f, 1000, f + 256, 2000]).buffer,
      ),
    ])
    // The last one lost a pixel: what follows it is the next chunk, not pixels.
    frames[3][1] = frames[3][1].slice(0, -2)
    const file = nd2([
      [
        'ImageAttributes',
        xml([
          ['uiWidth', 2],
          ['uiHeight', 2],
          ['uiComp', 1],
          ['uiBpcInMemory', 16],
          ['eCompression', 2],
        ]),
      ],
      ['ImageMetadata', xml(times)],
      [
        'ImageMetadataSeq|0',
        xml([
          ['dCalibration', 0.5],
          ['bCalibrated', true],
          [
            'sPicturePlanes',
            [
              ['uiCount', 1],
              ['sPlane', [['a0', plane('GFP &amp; co', 1)]]],
            ],
          ],
        ]),
      ],
      ...frames,
    ])
    const [image] = await openMicroscopy(file)
    expect(image).toMatchObject({
      dims: [2, 2, 2],
      spacingUm: [0.5, 0.5, 3],
      timepoints: 2,
    })
    await expect(image.read(1, [0])).rejects.toThrow('cut short')
    const [volume] = await loadMicroscopyVolumes([image])
    expect([volume.name, volume.colormap]).toEqual(['GFP & co', 'red'])
    expect(volume.isOrientationUnknown).toBe(true)
    const nifti = await (volume.url as File).arrayBuffer()
    expect([...new Uint16Array(nifti, 352)]).toEqual([
      0, 1000, 256, 2000, 1, 1000, 257, 2000,
    ])
    // Micrometers, centered, rows and slices running down.
    const header = new DataView(nifti)
    expect(header.getUint8(123) & 7).toBe(3)
    const row = (at: number) =>
      [0, 4, 8, 12].map((i) => header.getFloat32(at + i, true))
    expect([row(280), row(296), row(312)]).toEqual([
      [0.5, 0, 0, -0.25],
      [0, -0.5, 0, 0.25],
      [0, 0, -3, 1.5],
    ])
  })

  test('refuses damaged metadata that would never end', async () => {
    // Two billion items, the first of which claims to be zero bytes long.
    const level = Buffer.alloc(32)
    level.set([11, 1, 0, 0, 255, 255, 255, 127])
    level.set([11, 1], 16)
    await expect(
      openMicroscopy(nd2([['ImageAttributesLV', level]])),
    ).rejects.toThrow('damaged')
  })

  test('refuses zlib that inflates past its size', async () => {
    const metadata = (name: string, data: Buffer): [string, Uint8Array] => [
      name,
      Buffer.concat([Buffer.from('L'), Buffer.alloc(11), deflateSync(data)]),
    ]
    const tooLong = Buffer.concat([
      Buffer.alloc(8),
      deflateSync(Buffer.alloc(19)), // a frame holds 18 bytes
    ])
    const [image] = await openMicroscopy(
      nd2([
        ['ImageDataSeq|0', tooLong],
        metadata(
          'ImageAttributesLV',
          binary([['SLxImageAttributes', attributes]]),
        ),
        ['ImageMetadataSeqLV|0', binary([['SLxPictureMetadata', picture]])],
      ]),
    )
    await expect(image.read(0, [0])).rejects.toThrow('larger than its image')
    const bomb = metadata('ImageAttributesLV', Buffer.alloc(65 * 2 ** 20))
    await expect(openMicroscopy(nd2([bomb]))).rejects.toThrow(
      'metadata too large',
    )
  })
})
