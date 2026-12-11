import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'

// Two slides sharing a tile key (both tile (0, 0) of level 0) in one frame: each must draw its
// own tile. Tile textures were cached by tile key alone, so the second slide's
// upload replaced the first's: WebGPU destroyed a texture the open pass bound
// and dropped the whole frame (black, no console error); GL drew correctly but
// re-uploaded both tiles every frame. Two frames, so the second reads the cache.

test.use(webgpuUse)

for (const backend of ['webgl2', 'webgpu'] as const) {
  test(`slides sharing a tile key draw their own tiles (${backend})`, async ({
    page,
  }) => {
    const result = await page.evaluate(`(async () => {
      const h = window.__e2e
      if ('${backend}' === 'webgpu') {
        const skip = await h.requireWebGPU()
        if (skip) return { skip }
      }
      const { NVSlide } = await import('/src/index.ts')
      const n = 4, cell = 16, width = 2 * cell
      const manifest = {
        id: 'same', name: 'same', width: n, height: n, dtype: 'uint8', channels: 'rgba',
        levels: [{ index: 0, width: n, height: n, downsample: 1, tileWidth: n, tileHeight: n,
          columns: 1, rows: 1, codec: 'raw-rgba', tiles: [{ x: 0, y: 0, width: n, height: n }] }],
      }
      const colours = [[255, 0, 0], [0, 0, 255]]
      const screen = { widthCss: width, heightCss: cell, devicePixelRatio: 1 }
      const slides = colours.map((rgb, k) => {
        const bytes = new Uint8Array(n * n * 4)
        for (let i = 0; i < n * n; i++) bytes.set([...rgb, 255], 4 * i)
        const slide = NVSlide.fromSource({ manifest, bind() {}, fetchTileBytes: async () => bytes })
        // Slide k fills cell k.
        slide.setViewport({
          centerX: n / 2 - (cell * (k + 0.5) - width / 2) / (cell / n),
          centerY: n / 2,
          scale: cell / n,
        })
        return slide
      })
      const canvas = h.makeCanvas(width, cell)
      const created = await h.createSlideRenderer('${backend}', canvas)
      if (!created) return { skip: 'SlideRendererGPU unavailable' }
      const { renderer } = created
      const draw = () => renderer.render(slides, screen)
      await h.waitUntil(
        () => slides.every((s) => s.cachedTile(s.tileKey(s.manifest.levels[0], { x: 0, y: 0 }))),
        () => { for (const s of slides) s.requestVisibleTiles(screen) },
      )
      const device = renderer._device
      const errors = []
      // Read in the same task as the draw: a WebGPU canvas drops its texture once presented.
      const centres = async () => {
        device?.pushErrorScope('validation')
        draw()
        const px = h.readPixels(canvas, width, cell)
        const error = await device?.popErrorScope()
        if (error) errors.push(error.message)
        return slides.map((_, k) => {
          const i = 4 * ((cell >> 1) * width + cell * k + (cell >> 1))
          return [...px.slice(i, i + 3)]
        })
      }
      const frames = [await centres(), await centres()]
      const textures = renderer._textures.size
      renderer.destroy()
      canvas.remove()
      return { frames, errors, textures, expected: colours }
    })()`)
    const r = result as {
      skip?: string
      frames: number[][][]
      errors: string[]
      textures: number
      expected: number[][]
    }
    test.skip(Boolean(r.skip), r.skip)
    expect(r.errors).toEqual([])
    expect(r.frames).toEqual([r.expected, r.expected])
    expect(r.textures).toBe(2)
  })
}
