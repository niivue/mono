import { describe, expect, test } from 'bun:test'
import type { SlideFetch } from '@niivue/niivue'
import { IiifImageSource } from './iiifImageSource'

const size = { width: 8237, height: 5957 }
const tiles = [{ width: 1024, scaleFactors: [16, 1, 2, 4, 8] }]
const v2 = { '@id': 'https://h.test/img', ...size, tiles }
const v3 = { id: 'https://h.test/img', type: 'ImageService3', ...size, tiles }

/** The source of `info`, and the [url, init] of each read. */
async function open(info: object, url = 'https://h.test/x/info.json') {
  const reads: string[] = []
  const fetch: SlideFetch = async (u) => {
    reads.push(u)
    return u === url ? Response.json(info) : new Response(new Uint8Array([1]))
  }
  return { source: await IiifImageSource.fromUrl(url, { fetch }), reads }
}

describe('IiifImageSource', () => {
  test('edge tiles ask for the clipped region at its rounded-up size, under the id', async () => {
    for (const [info, size] of [
      [v2, '6,'],
      [v3, '6,745'],
    ] as const) {
      const { source, reads } = await open(info)
      // Finest first, ending at the first level of one tile.
      expect(source.manifest.levels.map((l) => [l.width, l.height])).toEqual([
        [8237, 5957],
        [4119, 2979],
        [2060, 1490],
        [1030, 745],
        [515, 373],
      ])
      const level = source.manifest.levels[3]
      const tile = level?.tiles[1]
      if (!level || !tile) throw new Error('no tile')
      await source.fetchTileBytes(level, tile, 'T')
      expect(reads[1]).toBe(
        `https://h.test/img/8192,0,45,5957/${size}/0/default.jpg`,
      )
    }
  })

  test('a tile of the whole image asks for the full region', async () => {
    const tiles = [{ width: 1024, scaleFactors: [1, 2] }]
    for (const [info, sizes] of [
      [v2, ['900,', '750,']],
      [v3, ['900,1000', '750,1000']],
    ] as const)
      for (const [width, height, level, size] of [
        [900, 1000, 0, sizes[0]],
        [1500, 2000, 1, sizes[1]],
      ] as const) {
        const { source, reads } = await open({ ...info, width, height, tiles })
        const l = source.manifest.levels[level]
        if (!l?.tiles[0]) throw new Error('no tile')
        await source.fetchTileBytes(l, l.tiles[0], 'T')
        expect(reads[1]).toBe(`https://h.test/img/full/${size}/0/default.jpg`)
      }
  })

  test('takes the tiles that reach full size, or 512 px ones from a level 1 or 2 server', async () => {
    const level = 'http://iiif.io/api/image/2/level'
    const grid = async (change: object) => {
      const { levels } = (await open({ ...v2, ...change })).source.manifest
      return [levels.length, levels[0]?.tileWidth]
    }
    const several = [{ width: 2048, scaleFactors: [4] }, ...tiles]
    expect(await grid({ tiles: several })).toEqual([5, 1024])
    for (const profile of [
      `${level}1.json`,
      [`${level}2.json`, {}],
      { '@id': `${level}2.json` },
      'level2',
    ])
      expect(await grid({ tiles: undefined, profile })).toEqual([6, 512])
    for (const profile of [`${level}0.json`, 'level0', undefined])
      await expect(grid({ tiles: undefined, profile })).rejects.toThrow(
        'the server offers no tiles',
      )
  })

  test('refuses sizes and scale factors that are missing or unbounded', async () => {
    const bad: [object, string][] = [
      [{ tiles: undefined }, 'no tiles'],
      [{ width: 1e12 }, 'width'],
      [{ height: -1 }, 'height'],
      [{ tiles: [{ width: 0, scaleFactors: [1] }] }, 'tile width'],
      [{ tiles: [{ width: 256, scaleFactors: [1, 0.5] }] }, 'scaleFactor'],
      [
        { tiles: [{ width: 256, scaleFactors: Array(1e5).fill(1) }] },
        'over 32',
      ],
      [{ tiles: [{ width: 1, scaleFactors: [1] }] }, 'over the 4194304'],
      [{ '@id': 'javascript:alert(1)' }, 'id'],
    ]
    for (const [change, message] of bad)
      await expect(open({ ...v2, ...change })).rejects.toThrow(message)
  })
})
