import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'
import { syntheticVolume } from './syntheticVolume'

// A pen stroke on an unchunked volume re-uploads only its dirty box into the
// drawing textures (2D slices and 3D render each keep one). The frame must be
// the one a whole-drawing upload gives, erased voxels included, and voxels
// outside the box must not be uploaded: that is what makes the upload bounded.

test.use(webgpuUse)

type Result = {
  skip?: string
  painted?: { visible: boolean; sameAsFull: boolean }
  erased?: { changed: boolean; sameAsFull: boolean }
  unmarked?: { heldBack: boolean; shownByFull: boolean }
}

for (const backend of ['webgl2', 'webgpu'] as const) {
  test(`a pen stroke's box upload matches a full upload (${backend})`, async ({
    page,
  }) => {
    test.setTimeout(60_000)

    const result: Result = await page.evaluate(`(async () => {
      if ('${backend}' === 'webgpu') {
        if (!navigator.gpu) return { skip: 'no navigator.gpu' }
        let adapter = null
        try {
          adapter = await navigator.gpu.requestAdapter()
        } catch (e) {
          return { skip: 'requestAdapter threw: ' + e }
        }
        if (!adapter) return { skip: 'no WebGPU adapter' }
      }
      const { default: NiiVue, SLICE_TYPE, SHOW_RENDER } = await import('/src/index.ts')
      const synth = ${syntheticVolume}
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 256
      document.body.appendChild(canvas)
      // Slices and the 3D render: both drawing textures are on screen.
      const nv = new NiiVue({
        backend: '${backend}',
        sliceType: SLICE_TYPE.MULTIPLANAR,
        showRender: SHOW_RENDER.ALWAYS,
        isOrientCubeVisible: false,
        isColorbarVisible: false,
      })
      await nv.attachToCanvas(canvas)
      if ('${backend}' === 'webgpu' && nv.backend !== 'webgpu') {
        return { skip: 'WebGPU init fell back to ' + nv.backend }
      }
      await nv.loadVolumes([{ url: synth() }])
      nv.createEmptyDrawing()
      const n = 64
      const bitmap = nv.drawingVolume.img
      const at = (x, y, z) => x + n * (y + n * z)
      // getCanvasImage flushes the drawing and renders in the same task.
      const shot = () => nv.getCanvasImage().data
      const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
      // Edit the bitmap as the pen does: write voxels, mark their box, refresh.
      const stroke = (min, max, value) => {
        for (let z = min[2]; z <= max[2]; z++)
          for (let y = min[1]; y <= max[1]; y++)
            for (let x = min[0]; x <= max[0]; x++) bitmap[at(x, y, z)] = value
        nv.markDrawDirty(...min)
        nv.markDrawDirty(...max)
        nv.refreshDrawing()
      }
      const full = () => {
        nv.refreshDrawing() // no stroke marked: everything is uploaded
        return shot()
      }
      const empty = shot() // first build of the textures

      stroke([20, 20, 28], [43, 43, 35], 1)
      const paintedBox = shot()
      const painted = {
        visible: !same(paintedBox, empty),
        sameAsFull: same(paintedBox, full()),
      }

      stroke([20, 20, 28], [31, 43, 35], 0)
      const erasedBox = shot()
      const erased = {
        changed: !same(erasedBox, paintedBox),
        sameAsFull: same(erasedBox, full()),
      }

      // A voxel block changed without being marked stays off the GPU through a
      // stroke elsewhere, until a full upload.
      for (let z = 28; z <= 35; z++)
        for (let y = 20; y <= 43; y++)
          for (let x = 4; x <= 12; x++) bitmap[at(x, y, z)] = 2
      stroke([40, 40, 30], [40, 40, 30], 1) // already 1: no visible change
      const unmarked = { heldBack: same(shot(), erasedBox) }
      unmarked.shownByFull = !same(full(), erasedBox)
      return { painted, erased, unmarked }
    })()`)

    test.skip(!!result.skip, result.skip)
    expect(result.painted).toEqual({ visible: true, sameAsFull: true })
    expect(result.erased).toEqual({ changed: true, sameAsFull: true })
    expect(result.unmarked).toEqual({ heldBack: true, shownByFull: true })
  })
}
