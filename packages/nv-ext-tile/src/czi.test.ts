import { expect, test } from 'bun:test'
import type { SlideTileSource } from '@niivue/niivue'
import { BGR24, type Block, czi } from '../../nv-ext-microscopy/src/testing/czi'
import { openSlide } from './open'

/** A color block whose blue and green name a pixel's column, in every row. */
function block(
  at: Block['at'],
  size: [number, number],
  red: number,
  more: Partial<Block> = {},
): Block {
  const [width, height] = more.stored ?? size
  const pixels = Uint8Array.from({ length: width * height * 3 }, (_, i) => {
    const x = Math.floor(i / 3) % width
    return [x % 256, x >> 8, red][i % 3] as number
  })
  return { at, size, pixels, pixelType: BGR24, ...more }
}

/** Row `y` of a level as drawn: [red, column in its block] of each pixel. */
async function drawnRow(source: SlideTileSource, index: number, y: number) {
  const level = source.manifest.levels[index]
  const row: number[][] = []
  for (const p of level?.placement?.pieces ?? []) {
    const tile = level?.tiles[p.tile]
    if (!level || !tile || y < p.dy || y >= p.dy + p.sh) continue
    const rgb = await source.fetchTileBytes?.(level, tile, '')
    for (let x = 0; x < p.sw; x++) {
      const at = ((p.sy + y - p.dy) * tile.width + p.sx + x) * 3
      const [r = 0, g = 0, b = 0] = rgb?.subarray(at, at + 3) ?? []
      row[p.dx + x] = [r, g * 256 + b]
    }
  }
  return row
}

test('each scene of a CZI file is a slide of overlapping tiles', async () => {
  const file = new File(
    [
      czi([
        // Listed first, drawn last. No pyramid: one is made.
        block({ S: 0, X: -900, Y: 7, M: 1 }, [1500, 2], 20),
        block({ S: 0, X: -2300, Y: 7, M: 0 }, [1500, 2], 10),
        block({ S: 1, X: 50, Y: 9, M: 0 }, [4, 4], 30),
        // Starts before the camera's tile and ends after it.
        block({ S: 1, X: 48, Y: 9 }, [8, 4], 40, {
          stored: [4, 2],
          isPyramid: true,
        }),
        { at: { S: 2, Z: 0 }, pixels: [1, 2, 3, 4] },
        { at: { S: 2, Z: 1 }, pixels: [1, 2, 3, 4] },
      ]),
    ],
    'a.czi',
  )
  const { kind, candidates, skipped } = await openSlide(file)
  expect(kind).toBe('czi')
  expect(candidates.map((c) => c.label)).toEqual(['A1, a.czi', 'B&2, a.czi'])
  expect(skipped?.[0]?.reason).toContain('focal planes')

  const first = await candidates[0]?.open()
  const second = await candidates[1]?.open()
  if (!first || !second) throw new Error('not opened')
  expect(first.manifest).toMatchObject({ width: 2900, height: 2 })
  expect(first.manifest.pixelSpacingMM?.map((v) => v.toFixed(6))).toEqual([
    '0.000100',
    '0.000200',
  ])
  expect(first.manifest.levels.map((l) => l.downsample)).toEqual([1, 2])
  const full = await drawnRow(first, 0, 1)
  expect(full).toHaveLength(2900)
  expect([0, 1399, 1400, 2899].map((x) => full[x])).toEqual([
    [10, 0],
    [10, 1399],
    [20, 0],
    [20, 1499],
  ])
  const half = await drawnRow(first, 1, 0)
  expect(half).toHaveLength(1450)
  // Columns 1398 and 1399, then 100 and 101, averaged.
  expect([half[699], half[750]]).toEqual([
    [10, 5 * 256 + 119],
    [20, 101],
  ])

  expect(second.manifest).toMatchObject({ width: 4, height: 4 })
  expect(await drawnRow(second, 1, 1)).toEqual([
    [40, 1],
    [40, 2],
  ])
})

test('a block holding more pixels than it covers is refused', async () => {
  const file = new File(
    [
      czi([
        block({ X: 0 }, [4, 4], 10),
        block({ X: 0 }, [1, 4], 10, { stored: [4, 4] }),
      ]),
    ],
    'a.czi',
  )
  const { candidates, skipped } = await openSlide(file)
  expect(candidates).toHaveLength(0)
  expect(skipped?.[0]?.reason).toContain('damaged')
})

test('a block shrunk unevenly in x and y is refused', async () => {
  const file = new File(
    [
      czi([
        block({ X: 0 }, [4, 4], 10),
        block({ X: 0 }, [4, 4], 10, { stored: [2, 4], isPyramid: true }),
      ]),
    ],
    'a.czi',
  )
  const { candidates, skipped } = await openSlide(file)
  expect(candidates).toHaveLength(0)
  expect(skipped?.[0]?.reason).toContain('unevenly')
})

/** A 16-bit block whose values count up from `first` along each row. */
const gray = (at: Block['at'], first: number, width = 1500): Block => ({
  at,
  size: [width, 2],
  pixels: Array.from({ length: width * 2 }, (_, i) => first + (i % width)),
})

test('the channels of a fluorescence mosaic stay apart, on made levels too', async () => {
  const file = new File(
    [
      czi([
        gray({ C: 1, X: 1400, M: 1 }, 40000),
        gray({ C: 0, X: 1400, M: 1 }, 20000),
        gray({ C: 0, X: 0, M: 0 }, 10000),
        gray({ C: 1, X: 0, M: 0 }, 30000),
      ]),
    ],
    'a.czi',
  )
  const source = await (await openSlide(file)).candidates[0]?.open()
  if (!source?.fetchTileSamples) throw new Error('not opened')
  const { manifest } = source
  expect(manifest).toMatchObject({ width: 2900, height: 2, dtype: 'uint16' })
  expect(manifest.channelInfo).toEqual([
    { name: 'DAPI', rgb: [0, 0, 255], active: true },
    { name: 'GFP', rgb: [0, 255, 51], active: true },
  ])
  // The second tile's first part, its channels asked for in another order.
  const firsts = async (index: number, channels: number[]) => {
    const level = manifest.levels[index]
    const tile = level?.tiles[level.columns]
    if (!level || !tile) throw new Error('no tile')
    const tiles = await source.fetchTileSamples?.(level, tile, channels)
    const size = tile.width * tile.height
    return channels.map((_, plane) => tiles?.samples[plane * size + 5])
  }
  expect(await firsts(0, [1, 0])).toEqual([40005, 20005])
  expect(await firsts(0, [1])).toEqual([40005])
  // Columns 10 and 11, averaged.
  expect(await firsts(1, [1, 0])).toEqual([40011, 20011])
})

test('a mosaic lacking a tile of one channel is refused', async () => {
  const file = new File(
    [
      czi([
        gray({ C: 0, X: 0, M: 0 }, 0, 2),
        gray({ C: 1, X: 0, M: 0 }, 0, 2),
        gray({ C: 0, X: 2, M: 1 }, 0, 2),
      ]),
    ],
    'a.czi',
  )
  const { candidates, skipped } = await openSlide(file)
  expect(candidates).toHaveLength(0)
  expect(skipped?.[0]?.reason).toContain('same tiles')
})

test('the files of a split mosaic are one slide, or say what is amiss', async () => {
  const part = (name: string, M: number, sizeM = 3) =>
    new File([czi([gray({ X: 2 * M, M }, 1000 * (M + 1), 2)], sizeM)], name)
  const whole = new File([czi([gray({ X: 0, M: 0 }, 7, 2)], 1)], 'a(9).czi')
  const set = [part('a(2).czi', 2), part('a.czi', 0), part('a (1).czi', 1)]

  const { candidates, skipped } = await openSlide([whole, ...set])
  expect(candidates.map((c) => c.label)).toEqual(['a(9).czi', 'a.czi'])
  expect(skipped).toEqual([])
  const source = await candidates[1]?.open()
  if (!source?.fetchTileSamples) throw new Error('not opened')
  const [level] = source.manifest.levels
  expect(source.manifest).toMatchObject({ width: 6, height: 2 })
  expect(level?.placement?.pieces.map((p) => p.dx)).toEqual([0, 2, 4])
  // The blocks lie at the same offset, each in its own file.
  const firsts: (number | undefined)[] = []
  for (const tile of level?.tiles ?? [])
    if (level && tile)
      firsts.push((await source.fetchTileSamples(level, tile, [0])).samples[0])
  expect(firsts).toEqual([1000, 2000, 3000])

  const reasons = async (...files: File[]) => {
    const opened = await openSlide(files)
    expect(opened.candidates).toHaveLength(0)
    return opened.skipped?.map((s) => s.reason).join()
  }
  expect(await reasons(...set.slice(0, 2))).toContain('missing M=1')
  expect(await reasons(...set, part('a(3).czi', 1))).toContain(
    'a (1).czi and a(3).czi both hold mosaic tile M=1',
  )
  expect(await reasons(part('a(1).czi', 1, 4), part('a.czi', 0))).toContain(
    'a.czi and a(1).czi differ in number of mosaic tiles',
  )
  await expect(openSlide(part('a.czi', 0))).rejects.toThrow('holds 1 of 3')
})
