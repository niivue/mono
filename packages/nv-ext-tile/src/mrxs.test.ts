import { expect, test } from 'bun:test'
import { deflateSync } from 'node:zlib'
import { readFile } from './fileTiles'
import { openSlide } from './open'

function file(path: string, data: string | Uint8Array) {
  const bytes = typeof data === 'string' ? data : new Uint8Array(data)
  const f = new File([bytes], path.split('/').pop() ?? '')
  Object.defineProperty(f, 'webkitRelativePath', { value: path })
  return f
}

const ints = (...values: number[]) => Buffer.from(new Int32Array(values).buffer)

/** An index of records, each a list of pages of items. */
function index(id: string, hier: number[][][][], nonhier: number[][][][]) {
  const start = 5 + id.length
  const parts: Buffer[] = []
  let end = start + 8
  const add = (...values: number[]) => {
    const at = end
    parts.push(ints(...values))
    end += 4 * values.length
    return at
  }
  const root = (records: number[][][][]) =>
    add(
      ...records.map((pages) => {
        let next = 0
        for (const page of pages.toReversed())
          next = add(page.length, next, ...page.flat())
        return add(0, add(0, next))
      }),
    )
  const roots = [root(hier), root(nonhier)]
  return Buffer.concat([Buffer.from(`01.02${id}`), ints(...roots), ...parts])
}

// Three photos of 8 x 8 pixels, in 2 x 2 images each; the last was not taken.
const INI = `\uFEFF[GENERAL]
SLIDE_ID = AB12
IMAGENUMBER_X = 6
IMAGENUMBER_Y = 2
CURRENT_SLIDE_VERSION = 1.9
SLIDE_TYPE = SLIDE_TYPE_BRIGHTFIELD
CameraImageDivisionsPerSide = 2
[HIERARCHICAL]
INDEXFILE = Index.dat
HIER_COUNT = 2
HIER_0_NAME = Slide filter level
HIER_0_COUNT = 2
HIER_1_NAME = Slide zoom level
HIER_1_COUNT = 2
HIER_1_VAL_0_SECTION = L0
HIER_1_VAL_1_SECTION = L1
NONHIER_COUNT = 2
NONHIER_0_NAME = Scan data layer
NONHIER_0_COUNT = 1
NONHIER_1_NAME = VIMSLIDE_POSITION_BUFFER
NONHIER_1_COUNT = 1
[DATAFILE]
FILE_0 = Data0000.dat
FILE_1 = Data0001.dat
[L0]
IMAGE_FILL_COLOR_BGR = 16777215
MICROMETER_PER_PIXEL_X = 0.5
MICROMETER_PER_PIXEL_Y = 0.25
DIGITIZER_WIDTH = 4
DIGITIZER_HEIGHT = 4
IMAGE_CONCAT_FACTOR = 0
IMAGE_FORMAT = JPEG
[L1]
IMAGE_CONCAT_FACTOR = 2
IMAGE_FORMAT = JPEG
`.replaceAll('\n', '\r\n')

const FLUORESCENCE = `${INI.replace('BRIGHTFIELD', 'FLUORESCENCE')
  .replace('IMAGE_FORMAT = JPEG', 'IMAGE_FORMAT = PNG')
  .replace(
    'HIER_0_COUNT',
    'HIER_0_VAL_0_SECTION = F0\nHIER_0_VAL_1_SECTION = F1\nHIER_0_COUNT',
  )}
[F0]
FILTER_NAME = DAPI
COLOR_R = 0
COLOR_G = 0
COLOR_B = 255
STORING_CHANNEL_NUMBER = 0
DATA_IN_THIS_FILTER_LEVEL = FilterLevel_0
[F1]
FILTER_NAME = TRITC
COLOR_R = 255
COLOR_G = 0
COLOR_B = 0
STORING_CHANNEL_NUMBER = 2
DATA_IN_THIS_FILTER_LEVEL = FilterLevel_0
`

const photo = (taken: number, x: number, y: number) =>
  Buffer.concat([Buffer.from([taken]), ints(x, y)])

// A JPEG's start with a JFIF segment of 2 bytes, then its data.
const JFIF = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xdb]

test('a .mrxs places overlapping photos from tiles that can hold several', async () => {
  const positions = [photo(1, 100, 51), photo(1, 107, 50), photo(0, 0, 0)]
  const plain = Buffer.concat(positions)
  const zipped = deflateSync(plain)
  const layout = (size: number) =>
    index(
      'AB12',
      [
        [],
        [],
        // Image number, offset, length, file. The second photo lacks one.
        [
          [
            [0, 0, 1, 1],
            [1, 1, 1, 1],
            [2, 2, 1, 1],
            [3, 3, 1, 1],
          ],
          [
            [6, 4, 1, 1],
            [7, 5, 1, 1],
            [8, 6, 1, 1],
          ],
        ],
        // The second is not on this level's grid.
        [
          [
            [0, 7, 1, 1],
            [8, 0, 1, 1],
          ],
        ],
      ],
      [[], [[[0, 0, 0, size, 0]]]],
    )
  const folder = (
    name: string,
    ini: string,
    indexBytes = layout(27),
    data = plain,
    tiles = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]),
  ) => [
    file(`a/${name}/Slidedat.ini`, ini),
    file(`a/${name}/Index.dat`, indexBytes),
    file(`a/${name}/Data0000.dat`, data),
    file(`a/${name}/Data0001.dat`, tiles),
  ]
  // The last level's page leads to itself.
  const loop = layout(27)
  const page = loop.indexOf(ints(2, 0, 0, 7))
  loop.writeInt32LE(page, page + 4)
  // The first of level 0's two pages states a negative count.
  const negative = layout(27)
  negative.writeInt32LE(-4, negative.indexOf(ints(0, 0, 1, 1, 1, 1, 1, 1)) - 8)
  // The first tile names a data file the slide does not list.
  const noFile = layout(27)
  noFile.writeInt32LE(7, noFile.indexOf(ints(0, 0, 1, 1, 1, 1, 1, 1)) + 12)
  const far = Buffer.concat([photo(1, 2 ** 31 - 1, 51), ...positions.slice(1)])
  const {
    kind,
    candidates,
    index: dicom,
    skipped,
  } = await openSlide([
    file('a/S.mrxs', 'a photo'),
    ...folder('S', INI),
    file('a/New.mrxs', 'a photo'),
    ...folder(
      'New',
      INI.replace('VIMSLIDE_POSITION_BUFFER', 'StitchingIntensityLayer'),
      layout(zipped.length),
      zipped,
    ),
    file('a/Old.mrxs', 'a photo'),
    ...folder('Old', INI.replace('1.9', '1.6').replace('VIMSLIDE_', '')),
    file('a/Glow.mrxs', 'a photo'),
    ...folder('Glow', FLUORESCENCE, layout(27), plain, Buffer.from(JFIF)),
    file('a/Four.mrxs', 'a photo'),
    ...folder('Four', FLUORESCENCE.replace(/_0(?=\s*$)/, '_1')),
    file('a/Twice.mrxs', 'a photo'),
    ...folder('Twice', FLUORESCENCE.replace('NUMBER = 2', 'NUMBER = 0')),
    file('a/Alone.mrxs', 'a photo'),
    file('a/Loop.mrxs', 'a photo'),
    ...folder('Loop', INI, loop),
    file('a/Negative.mrxs', 'a photo'),
    ...folder('Negative', INI, negative),
    file('a/Other.mrxs', 'a photo'),
    ...folder('Other', INI.replace('AB12', 'AB13')),
    file('a/Size.mrxs', 'a photo'),
    ...folder('Size', INI, layout(10 ** 6)),
    file('a/NoFile.mrxs', 'a photo'),
    ...folder('NoFile', INI, noFile),
    file('a/Far.mrxs', 'a photo'),
    ...folder('Far', INI, layout(27), far),
    // A slide folder given without its .mrxs.
    ...folder('Bare', INI),
  ])
  expect([kind, candidates.map((c) => c.label)]).toEqual([
    'mrxs',
    ['S.mrxs', 'New.mrxs', 'Glow.mrxs', 'Bare.mrxs'],
  ])
  expect(dicom).toBeUndefined()
  expect(skipped?.map((s) => s.reason)).toEqual([
    'Error: slide version 1.6 is not supported',
    'Error: only one to three fluorescence channels, each stored once, are supported',
    'Error: only one to three fluorescence channels, each stored once, are supported',
    'Error: a/Alone/Slidedat.ini is missing: open both',
    'Error: its index is damaged',
    'Error: its index is damaged',
    'Error: its index is of another slide',
    'Error: its index is damaged',
    'Error: its index is damaged',
    'Error: its photo positions are damaged',
  ])

  const source = await candidates[0].open()
  const newer = await candidates[1].open()
  expect(newer.manifest.levels).toEqual(source.manifest.levels)
  const { width, height, pixelSpacingMM, levels } = source.manifest
  expect([width, height, pixelSpacingMM]).toEqual([15, 9, [0.0005, 0.00025]])
  expect(levels.map((l) => l.downsample)).toEqual([1, 4])
  expect(levels[1]?.tiles[1]).toBeNull()
  const placed = await Promise.all(
    levels.map(({ placement, ...level }) =>
      Promise.all(
        (placement?.pieces ?? []).map(async (p) => {
          const tile = level.tiles[p.tile]
          const byte = tile && (await source.fetchTileBytes(level, tile, ''))[0]
          return [byte, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy]
        }),
      ),
    ),
  )
  expect(placed).toEqual([
    [
      [1, 0, 0, 4, 4, 0, 1],
      [2, 0, 0, 4, 4, 4, 1],
      [3, 0, 0, 4, 4, 7, 0],
      [4, 0, 0, 4, 4, 11, 0],
      [5, 0, 0, 4, 4, 0, 5],
      [6, 0, 0, 4, 4, 4, 5],
      [7, 0, 0, 4, 4, 7, 4],
    ],
    // One tile holds both photos, a quarter of their size.
    [
      [8, 0, 0, 2, 2, 0, 0.25],
      [8, 2, 0, 2, 2, 1.75, 0],
    ],
  ])
  const glow = await candidates[2].open()
  expect(glow.manifest.channelInfo).toEqual([
    { name: 'DAPI', rgb: [0, 0, 255], active: true },
    { name: 'TRITC', rgb: [255, 0, 0], active: true },
  ])
  // Each "decodes" to one pixel of red 10, green 20, blue 30.
  const decoded: number[][] = []
  const g = globalThis as Record<string, unknown>
  const saved = [g.createImageBitmap, g.OffscreenCanvas]
  g.createImageBitmap = async (blob: Blob) => {
    decoded.push([...new Uint8Array(await blob.arrayBuffer())])
    return { width: 1, height: 1, close() {} }
  }
  g.OffscreenCanvas = class {
    getContext = () => ({
      drawImage() {},
      getImageData: () => ({ data: [10, 20, 30, 255] }),
    })
  }
  try {
    const samples = async (offset: number, length: number) => {
      const tile = { x: 0, y: 0, width: 1, height: 1, offset, length }
      const at = { ...tile, fileUrl: 'Data0001.dat' }
      const level = glow.manifest.levels[0] as (typeof levels)[0]
      const read = await glow.fetchTileSamples?.(level, at, [0, 1])
      return [...(read?.samples ?? [])]
    }
    // A JPEG keeps the stored order, blue first; a PNG decodes to red first.
    expect(await samples(0, JFIF.length)).toEqual([10, 30])
    expect(await samples(1, 1)).toEqual([30, 10])
  } finally {
    ;[g.createImageBitmap, g.OffscreenCanvas] = saved
  }
  // The JPEG's JFIF segment gave way to Adobe's, which says RGB.
  const adobe = [...Buffer.from('Adobe'), 0, 100, 0, 0, 0, 0, 0]
  expect(decoded[0]).toEqual([
    ...[0xff, 0xd8, 0xff, 0xee, 0, 14, ...adobe],
    ...JFIF.slice(8),
  ])
})

test('a local read before the start of a file is refused', async () => {
  const f = new File([new Uint8Array(10)], 'Data0000.dat')
  await expect(readFile(f, -4, 2)).rejects.toThrow('cut short')
})
