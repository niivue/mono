import { describe, expect, spyOn, test } from 'bun:test'
import { log } from '@/logger'
import {
  NVSlide,
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlidePlacedPiece,
} from '@/slide/NVSlide'
import { slidePlaneTiles } from '@/slide/slidePlane'
import type { SlideTileSource } from '@/slide/slideSource'

// PL2 through NVSlide: 3 frames of 16 px, a 4 px overlap at seam 1|2 split at
// its midpoint (frame 1 keeps 0-13, frame 2 starts at its col 2), so the placed
// width is 44. Sample (tile t, col c) holds 20 t + c.
const PIECES: NVSlidePlacedPiece[] = [
  { tile: 0, sx: 0, sy: 0, sw: 14, sh: 16, dx: 0, dy: 0 },
  { tile: 1, sx: 2, sy: 0, sw: 14, sh: 16, dx: 14, dy: 0 },
  { tile: 2, sx: 0, sy: 0, sw: 16, sh: 16, dx: 28, dy: 0 },
]

function placedSlide(
  pieces = PIECES,
  levels?: NVSlideLevelManifest[],
  maxCacheBytes?: number,
  size = { width: 44, height: 16 },
): NVSlide {
  const level: NVSlideLevelManifest = {
    ...{ index: 0, width: 48, height: 16, downsample: 1, columns: 3, rows: 1 },
    ...{ tileWidth: 16, tileHeight: 16 },
    tiles: [0, 1, 2].map((x) => ({ x, y: 0, width: 16, height: 16 })),
    placement: { width: 44, height: 16, pieces },
  }
  const manifest: NVSlideManifest = {
    ...{ id: 'placed', name: 'placed', ...size },
    ...{ dtype: 'uint8', channels: 'gray', levels: levels ?? [level] },
    channelInfo: [{ name: 'c0', active: true }],
  }
  const source: SlideTileSource = {
    manifest,
    bind: () => {},
    fetchTileBytes: () => Promise.reject(new Error('samples only')),
    fetchTileSamples: async (_level, tile) => {
      const samples = new Uint8Array(256)
      for (let i = 0; i < 256; i++) samples[i] = 20 * tile.x + (i % 16)
      return { samples, width: 16, height: 16, bitsStored: 8, planes: 1 }
    },
  }
  return NVSlide.fromSource(source, { maxCacheBytes })
}

const screen = { widthCss: 44, heightCss: 16, devicePixelRatio: 1 }
const view = { centerX: 22, centerY: 8, scale: 1 }

describe('placed tiles through NVSlide (SRC-20)', () => {
  test('the 2D walk draws each piece cropped at its placed origin', () => {
    const slide = placedSlide()
    slide.setViewport(view)
    const { tiles } = slide.visibleTiles(screen)
    expect(
      tiles.map((t) => [t.tile.x, t.screenX, t.screenWidth, t.src?.x]),
    ).toEqual([
      [0, 0, 14, 0],
      [1, 14, 14, 2],
      [2, 28, 16, 0],
    ])
    slide.dispose()
  })

  test('a sized thumbnail picks its level by placed extent and drawn tiles', () => {
    // As MIRAX: a sparse glass-wide grid, whose size or stored tiles would
    // mislead. Every level stores one tile more than it draws.
    const level = (index: number, drawn: number): NVSlideLevelManifest => ({
      ...{ index, width: 3200, height: 16, columns: 200, rows: 1 },
      ...{ tileWidth: 16, tileHeight: 16, downsample: 70 / drawn },
      tiles: Array.from({ length: 200 }, (_, x) =>
        x <= drawn ? { x, y: 0, width: 16, height: 16 } : null,
      ),
      placement: {
        ...{ width: 16 * drawn, height: 16 },
        pieces: Array.from({ length: drawn }, (_, tile) => ({
          ...{ tile, sx: 0, sy: 0, sw: 16, sh: 16, dx: 16 * tile, dy: 0 },
        })),
      },
    })
    const levels = [level(0, 70), level(1, 8), level(2, 1)]
    const slide = placedSlide(PIECES, levels)
    // Room for 23 tiles, 17 of them the view's: 8 more would evict those.
    const small = placedSlide(PIECES, levels, 12000)
    let invalid: NVSlide | undefined
    const want = spyOn(slide, 'tileKey')
    const saved = globalThis.OffscreenCanvas
    globalThis.OffscreenCanvas = class {} as unknown as typeof OffscreenCanvas
    const picked = (maxPx?: number) => {
      want.mockClear()
      const before = slide.stats.requested
      slide.thumbnailBitmap(undefined, maxPx)
      return [want.mock.calls[0]?.[0].index, slide.stats.requested - before]
    }
    try {
      expect(picked()).toEqual([2, 1])
      expect(picked(160)).toEqual([1, 8]) // 128 px, near enough
      expect(picked(1000)).toEqual([1, 0]) // level 0 draws 70 tiles: too many
      // Levels may differ in tile size: past a level of too many tiles, a finer
      // one can be whole.
      slide.manifest.levels.push(level(3, 70))
      expect(picked(160)).toEqual([1, 0])
      small.thumbnailBitmap(undefined, 160)
      expect(small.stats.requested).toBe(1) // level 2's
      // An invalid placement draws as the grid: 70 tiles, not its 8 pieces.
      const bad = level(1, 8)
      bad.tiles = level(0, 70).tiles
      if (bad.placement) bad.placement.pieces[0].sx = -1
      invalid = placedSlide(PIECES, [level(0, 70), bad, level(2, 1)])
      invalid.thumbnailBitmap(undefined, 160)
      expect(invalid.stats.requested).toBe(1) // level 2's
    } finally {
      globalThis.OffscreenCanvas = saved
      invalid?.dispose()
      slide.dispose()
      small.dispose()
    }
  })

  // Bytes: room for 23 tiles, or 6, where a thumbnail resized and back still
  // gets one.
  test.each([
    12000, 3072,
  ])('a thumbnail past its budget leaves the view its place in the cache (%i)', async (bytes) => {
    const columns = 100
    const level: NVSlideLevelManifest = {
      ...{ index: 0, width: 16 * columns, height: 16, columns, rows: 1 },
      ...{ tileWidth: 16, tileHeight: 16, downsample: 1 },
      tiles: Array.from({ length: columns }, (_, x) => ({
        ...{ x, y: 0, width: 16, height: 16 },
      })),
    }
    const slide = placedSlide(PIECES, [level], bytes)
    const key = (x: number) => slide.tileKey(level, { x, y: 0 })
    const saved = globalThis.OffscreenCanvas
    globalThis.OffscreenCanvas = class {
      getContext() {
        return null
      }
    } as unknown as typeof OffscreenCanvas
    try {
      for (let x = 0; x < columns; x++) {
        await slide.loadSampleAt(((x + 0.5) * 44) / columns, 8)
        // A frame: the renderer draws the view's tile, then the minimap.
        expect(slide.cachedTile(key(0))).not.toBeNull()
        slide.thumbnailBitmap(undefined, x === 1 ? 160 : 150)
      }
      expect(slide.cachedTile(key(1))).toBeNull() // the cache did overflow
      expect(slide.cachedTile(key(49))).not.toBeNull() // the thumbnail's own
    } finally {
      globalThis.OffscreenCanvas = saved
      slide.dispose()
    }
  })

  // Room for `slots` tiles, `shown` of them the view's. The given level needs 4,
  // or 16: all the room the view leaves. Last, that is one tile for the two.
  test.each([
    [4, 32, 64, 48, 256, 112, 80],
    [3, 64, 64, 48, 256, 112, 80],
    [4, 32, 4, 3, 264, 40, 10],
  ])('a second thumbnail, of level %i, does not set the first one and the view reloading', async (given, maxPx, slots, shown, center, widthCss, heightCss) => {
    const T = 16
    const grid = (index: number, n: number): NVSlideLevelManifest => ({
      ...{ index, width: n * T, height: n * T, columns: n, rows: n },
      ...{ tileWidth: T, tileHeight: T, downsample: 32 / n, bitsStored: 8 },
      tiles: Array.from({ length: n * n }, (_, i) => ({
        ...{ x: i % n, y: Math.floor(i / n), width: T, height: T },
      })),
    })
    const levels = [32, 16, 8, 4, 2, 1].map((n, i) => grid(i, n))
    const slide = placedSlide(PIECES, levels, T * T * slots, {
      ...{ width: 512, height: 512 },
    })
    slide.levelChoice = 0
    slide.setViewport({ centerX: center, centerY: center, scale: 1 })
    const saved = globalThis.OffscreenCanvas
    globalThis.OffscreenCanvas = class {
      getContext() {
        return null
      }
    } as unknown as typeof OffscreenCanvas
    let settled = 0
    try {
      for (let frame = 0; frame < 30; frame++) {
        const { tiles } = slide.requestVisibleTiles({
          ...{ widthCss, heightCss, devicePixelRatio: 1 },
        })
        expect(tiles.length).toBe(shown)
        for (const t of tiles) slide.cachedTile(t.key)
        slide.thumbnailBitmap(undefined, 64) // the minimap
        slide.thumbnailBitmap(levels[given], maxPx) // a colour reference
        await new Promise((r) => setTimeout(r, 1))
        if (frame === 15) settled = slide.stats.requested
      }
      expect(slide.stats.requested).toBe(settled)
    } finally {
      globalThis.OffscreenCanvas = saved
      slide.dispose()
    }
  })

  test('readout follows the placement (PL2): x 13 is frame 1 col 13, x 14 frame 2 col 2', async () => {
    const slide = placedSlide()
    const at = async (x: number) =>
      (await slide.loadSampleAt(x, 4))[0]?.stored ?? null
    expect(await at(13)).toBe(13)
    expect(await at(14)).toBe(22)
    expect(await at(43)).toBe(55)
    slide.dispose()
  })

  test('the 3D plane places the same quads as the 2D walk (PL9)', () => {
    const slide = placedSlide()
    slide.setViewport(view)
    const flat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    const level = slide.manifest.levels[0] as NVSlideLevelManifest
    const quads = slidePlaneTiles(slide, level, flat)
    const tiles = slide.visibleTiles(screen).tiles
    expect(quads.map((q) => [q.corners[0][0], q.corners[3][0]])).toEqual(
      tiles.map((t) => [t.screenX, t.screenX + t.screenWidth]),
    )
    expect(quads.map((q) => q.src)).toEqual(tiles.map((t) => t.src))
    slide.dispose()
  })

  test('an invalid placement warns and draws the grid', () => {
    const warn = spyOn(log, 'warn').mockImplementation(() => {})
    const bad = [...PIECES, { ...PIECES[0], tile: 9 } as NVSlidePlacedPiece]
    const slide = placedSlide(bad)
    slide.setViewport({ centerX: 22, centerY: 8, scale: 1 })
    const { tiles } = slide.visibleTiles(screen)
    expect(tiles.every((t) => t.src === undefined)).toBe(true)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    slide.dispose()
  })
})
