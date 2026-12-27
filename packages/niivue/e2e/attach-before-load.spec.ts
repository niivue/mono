import { expect } from '@playwright/test'
import { test } from './sharedPage'
import { syntheticVolume } from './syntheticVolume'

// niivue/mono#61: loading a volume while attachToCanvas was still initializing threw
// `createBindGroup ... 'buffer' ... Required member is undefined` and left a random
// subset of canvases blank. attachToCanvas assigned ctrl.view before awaiting
// view.init(), so the `if (!this.view) return` guard in updateGLVolume waved the load
// through to a view whose device already existed but whose buffers did not.
//
// The concurrent-load test only reproduces where a real WebGPU adapter exists (a
// headed run, or a GPU-backed runner). Headless chromium reports no adapter, so init
// fails at its first step and the WebGL2 fallback serves the load. The view-publishing
// test holds the invariant in either environment.

// Import NiiVue and expose a factory for throwaway offscreen canvases.
const setup = `
  const { default: NiiVue } = await import('/src/index.ts')
  const mkCanvas = () => {
    const c = document.createElement('canvas')
    c.width = 64; c.height = 64
    c.style.cssText = 'position:fixed;left:-9999px'
    document.body.appendChild(c)
    return c
  }
`

test('attachToCanvas does not publish the view until init resolves', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const r = await page.evaluate(`(async () => {
    ${setup}
    const nv = new NiiVue({ backend: 'webgpu' })
    const attaching = nv.attachToCanvas(mkCanvas())
    const during = nv.view
    await attaching
    return { duringIsNull: during === null, afterIsSet: nv.view !== null }
  })()`)

  expect(r.duringIsNull).toBe(true)
  expect(r.afterIsSet).toBe(true)
})

test('a volume loaded concurrently with attach still loads', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const r = await page.evaluate(`(async () => {
    ${setup}
    const nv = new NiiVue({ backend: 'webgpu' })
    const attaching = nv.attachToCanvas(mkCanvas())
    let error = null
    const loading = nv
      .loadVolumes([{ url: '/volumes/sphere.nii.gz' }])
      .catch((e) => { error = e.message })
    await Promise.all([attaching, loading])
    return { error, volumes: nv.volumes.length }
  })()`)

  expect(r.error).toBeNull()
  expect(r.volumes).toBe(1)
})

for (const backend of ['webgl2', 'webgpu']) {
  // The view reads the model once while it starts. Loads that commit after that
  // read, but before the view is published, used to leave the canvas blank.
  test(`a volume committed while the view starts is drawn (${backend})`, async ({
    page,
  }) => {
    const lit = await page.evaluate(`(async () => {
        ${setup}
        const synth = ${syntheticVolume}
        const load = (nv) => nv.loadVolumes([{ url: synth() }])
        const count = async (nv) => {
          await nv.whenUpdatesSettle()
          const px = nv.getCanvasImage().data
          let n = 0
          for (let i = 0; i < px.length; i += 4) if (px[i] > 20) n++
          return n
        }
        const opts = { backend: '${backend}', isColorbarVisible: false }
        const before = new NiiVue(opts)
        await before.attachToCanvas(mkCanvas())
        await load(before)
        const want = await count(before)

        const View = before.view.constructor.prototype
        const update = View.updateBindGroups
        const nv = new NiiVue(opts)
        let loading
        View.updateBindGroups = async function (...args) {
          await update.apply(this, args)
          if (loading) return
          // A rejected attach must not end the wait of the pending one.
          await nv.attachTo('no-such-id').catch(() => {})
          loading = load(nv)
          // A load that waits for the view instead commits nothing here.
          for (let i = 0; i < 50 && !nv.volumes.length; i++)
            await new Promise((r) => setTimeout(r, 10))
        }
        try {
          await nv.attachToCanvas(mkCanvas())
          await loading
        } finally {
          View.updateBindGroups = update
        }
        return { want, got: await count(nv) }
      })()`)
    expect(lit.want).toBeGreaterThan(200)
    expect(lit.got).toBe(lit.want)
  })

  test(`a viewer destroyed while attaching stays dead (${backend})`, async ({
    page,
  }) => {
    const r = await page.evaluate(`(async () => {
      ${setup}
      const nv = new NiiVue({ backend: '${backend}' })
      let attached = 0
      nv.addEventListener('viewAttached', () => attached++)
      const attaching = nv.attachToCanvas(mkCanvas())
      nv.destroy()
      await attaching
      return { view: nv.view, attached }
    })()`)
    expect(r).toEqual({ view: null, attached: 0 })
  })
}
