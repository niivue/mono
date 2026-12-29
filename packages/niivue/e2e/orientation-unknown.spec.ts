import { expect } from '@playwright/test'
import { webgpuUse } from './launchOptions'
import { test } from './sharedPage'
import { syntheticVolume } from './syntheticVolume'

// A background that records no orientation (a PNG, or a NIfTI with qform_code
// and sform_code 0, read in the load worker) shows no edge letters, compass or
// cube; the settings stay as set, so an oriented NIfTI background shows them.

test.use(webgpuUse)

type Result = {
  skip?: string
  shown: Record<string, number[]>
  settings: unknown[]
}

for (const backend of ['webgl2', 'webgpu'] as const) {
  test(`orientation aids follow the background (${backend})`, async ({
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
      const c = new OffscreenCanvas(32, 32)
      c.getContext('2d').fillRect(8, 8, 16, 16)
      const png = new File([await c.convertToBlob()], 'a.png')
      const nifti = synth({ name: 'b.nii' })
      const bytes = await nifti.arrayBuffer()
      new DataView(bytes).setInt16(254, 0, true)
      const uncoded = new File([bytes], 'c.nii')

      const nv = new NiiVue({ backend: '${backend}', sliceCompassSize: 2 })
      await nv.attachToCanvas(h.makeCanvas(400, 400))
      if (nv.backend !== '${backend}') return { skip: 'fell back to ' + nv.backend }
      const settings = () =>
        [nv.isOrientationTextVisible, nv.sliceCompassSize, nv.isOrientCubeVisible]
      const set = (v) => {
        ;[nv.isOrientationTextVisible, nv.sliceCompassSize, nv.isOrientCubeVisible] = v
      }
      // Pixels each aid draws: letters, compass, cube.
      const drawn = async () => {
        await nv.whenUpdatesSettle()
        const on = settings()
        const frame = (sliceType, v) => {
          nv.sliceType = sliceType
          set(v)
          return new Uint32Array(nv.getCanvasImage().data.buffer)
        }
        const counts = [
          [SLICE_TYPE.AXIAL, [true, 0, false]],
          [SLICE_TYPE.AXIAL, [false, 2, false]],
          [SLICE_TYPE.RENDER, [false, 0, true]],
        ].map(([type, aid]) => {
          const off = frame(type, [false, 0, false])
          return frame(type, aid).reduce((n, p, i) => n + (p !== off[i]), 0)
        })
        set(on)
        return counts
      }
      const shown = {}
      await nv.loadVolumes([{ url: png }])
      shown.png = await drawn()
      const saved = nv.serializeDocument()
      await nv.loadVolumes([{ url: nifti }, { url: png }])
      shown.nifti = await drawn()
      await nv.loadVolumes([{ url: uncoded }])
      shown.uncoded = await drawn()
      await nv.loadDocument(new File([saved], 'a.nvd'))
      shown.document = await drawn()
      return { shown, settings: settings() }
    })()`)
    test.skip(!!result.skip, result.skip)
    expect(result.shown.png).toEqual([0, 0, 0])
    expect(result.shown.uncoded).toEqual([0, 0, 0])
    expect(Math.min(...result.shown.nifti)).toBeGreaterThan(20)
    expect(result.shown.document).toEqual([0, 0, 0])
    expect(result.settings).toEqual([true, 2, true])
  })
}
