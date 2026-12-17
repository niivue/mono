import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'
import { syntheticVolume } from './syntheticVolume'

// rotation2D / flips on real GPUs: a square axial tile of the (asymmetric)
// synthetic phantom must come out as the unturned capture rotated clockwise or
// mirrored on screen. Unit tests pin the matrices; only this pins the sign on
// each backend's clip space and framebuffer. A mosaic tile past the volume
// edge must draw nothing (not the clamped edge slice) and take no pen stroke.

test.use(webgpuUse)

type Result = {
  skip?: string
  // Fraction of pixels off by more than the tolerance, per state.
  mismatch?: Record<string, number>
  // Fraction of pixels a quarter turn changes at all (the phantom is not symmetric).
  changed?: number
  // Non-black pixels on the past-the-edge (left) and inside (right) mosaic tile.
  lit?: number[]
  penned?: boolean
}

for (const backend of ['webgl2', 'webgpu'] as const) {
  test(`2D rotate, flip and an out-of-volume mosaic tile (${backend})`, async ({
    page,
  }) => {
    test.setTimeout(60_000)
    const result: Result = await page.evaluate(`(async () => {
      const h = window.__e2eHelpers
      if ('${backend}' === 'webgpu') {
        const skip = await h.requireWebGPU()
        if (skip) return { skip }
      }
      const { default: NiiVue, SLICE_TYPE } = await import('/src/index.ts')
      const synth = ${syntheticVolume}
      const W = 128
      const { c: canvas, drag } = h.pointerRig(W)
      const nv = new NiiVue({
        backend: '${backend}',
        sliceType: SLICE_TYPE.AXIAL,
        crosshairWidth: 0,
        isOrientCubeVisible: false,
        isOrientationTextVisible: false,
        isColorbarVisible: false,
      })
      await nv.attachToCanvas(canvas)
      if ('${backend}' === 'webgpu' && nv.backend !== 'webgpu') {
        return { skip: 'WebGPU init fell back to ' + nv.backend }
      }
      await nv.loadVolumes([{ url: synth() }])
      const grab = (state) => {
        nv.rotation2D = state[0]
        nv.isFlipped2DHorizontal = state[1]
        nv.isFlipped2DVertical = state[2]
        const img = nv.getCanvasImage()
        return img.data
      }
      const base = grab([0, false, false])
      // Where each state's pixel (x, y) comes from in the base capture.
      const from = {
        rot90: (x, y) => [y, W - 1 - x],
        rot180: (x, y) => [W - 1 - x, W - 1 - y],
        rot270: (x, y) => [W - 1 - y, x],
        flipH: (x, y) => [W - 1 - x, y],
        flipV: (x, y) => [x, W - 1 - y],
        rot90flipH: (x, y) => [y, x],
        flipHV: (x, y) => [W - 1 - x, W - 1 - y],
      }
      const states = {
        rot90: [90, false, false],
        rot180: [180, false, false],
        rot270: [270, false, false],
        flipH: [0, true, false],
        flipV: [0, false, true],
        rot90flipH: [90, true, false],
        flipHV: [0, true, true],
      }
      const diff = (img, map, tol) => {
        let bad = 0
        for (let y = 0; y < W; y++)
          for (let x = 0; x < W; x++) {
            const [sx, sy] = map(x, y)
            const a = 4 * (y * W + x)
            const b = 4 * (sy * W + sx)
            for (let c = 0; c < 3; c++)
              if (Math.abs(img[a + c] - base[b + c]) > tol) {
                bad++
                break
              }
          }
        return bad / (W * W)
      }
      const mismatch = {}
      let changed = 0
      for (const [name, state] of Object.entries(states)) {
        const img = grab(state)
        mismatch[name] = diff(img, from[name], 8)
        if (name === 'rot90') changed = diff(img, (x, y) => [x, y], 0)
      }
      nv.isFlipped2DHorizontal = nv.isFlipped2DVertical = false
      // Gray fill: the phantom's edge slices are black, so a clamped one would pass.
      await nv.updateVolumeData(0, new Uint8Array(nv.volumes[0].nVox3D).fill(128))
      const y0 = nv.model.extentsMin[1]
      nv.mosaicString = 'C ' + (y0 - 50) + ' ' + (y0 + nv.model.extentsMax[1]) / 2
      const lit = [0, 0]
      const img = nv.getCanvasImage().data
      for (let i = 0; i < img.length; i += 4)
        if (img[i] + img[i + 1] + img[i + 2] > 24) lit[(i / 4) % W < W / 2 ? 0 : 1]++
      nv.createEmptyDrawing()
      nv.drawIsEnabled = true
      drag([[W / 4, W / 2], [W / 4 + 8, W / 2]])
      const penned = nv.drawingVolume.img.some((v) => v !== 0)
      nv.destroy()
      canvas.remove()
      return { mismatch, changed, lit, penned }
    })()`)
    test.skip(!!result.skip, result.skip)
    expect(result.changed).toBeGreaterThan(0.05)
    for (const [state, bad] of Object.entries(result.mismatch ?? {}))
      expect(bad, state).toBeLessThan(0.01)
    expect(result.lit?.[0]).toBe(0)
    expect(result.lit?.[1]).toBeGreaterThan(100)
    expect(result.penned).toBe(false)
  })
}
