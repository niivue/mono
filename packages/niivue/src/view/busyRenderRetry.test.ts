import { afterEach, expect, test } from 'bun:test'
import { installCanvasGlobals } from '@/testing/viewMocks'

installCanvasGlobals()
const { default: NVViewGL } = await import('@/gl/NVViewGL')
const { default: NVViewGPU } = await import('@/wgpu/NVViewGPU')

const realRaf = globalThis.requestAnimationFrame
afterEach(() => {
  globalThis.requestAnimationFrame = realRaf
})

function captureRaf(): FrameRequestCallback[] {
  const queued: FrameRequestCallback[] = []
  globalThis.requestAnimationFrame = (cb) => queued.push(cb)
  return queued
}

function expectOneRetryChain(view: { isBusy: boolean; render(): boolean }) {
  const queued = captureRaf()
  for (let i = 0; i < 5; i++) expect(view.render()).toBe(false)
  expect(queued.length).toBe(1)
  // Still busy when the retry fires: it re-arms exactly one more.
  queued.shift()?.(0)
  view.render()
  expect(queued.length).toBe(1)
}

test('NVViewGL keeps one pending render retry while busy', () => {
  const view = Object.assign(Object.create(NVViewGL.prototype), {
    gl: { isContextLost: () => false },
    _contextLost: false,
    isBusy: true,
  })
  expectOneRetryChain(view)
})

test('NVViewGPU keeps one pending render retry while busy', () => {
  const view = Object.assign(Object.create(NVViewGPU.prototype), {
    device: {},
    context: {},
    depthTexture: {},
    _deviceLost: false,
    canvas: { parentNode: {} },
    fontRenderer: { isReady: false },
    isBusy: false,
  })
  expectOneRetryChain(view)
})

for (const [name, View] of [
  ['NVViewGL', NVViewGL],
  ['NVViewGPU', NVViewGPU],
] as const) {
  test(`${name} drains a stream with one frame in flight, then stops`, async () => {
    const queued = captureRaf()
    let remaining = 5
    let held = { count: 0, holds: [] as Promise<unknown>[] }
    const renderer = {
      fadeActive: false,
      uploadFailed: false,
      pumpChunkUploads: async () =>
        remaining > 0 ? (remaining--, true) : false,
      chunkStreamCounts: () => ({ pending: remaining, inFlight: 0 }),
      heldUploads: () => held,
    }
    const view = Object.assign(Object.create(View.prototype), {
      volumeRenderer: renderer,
    })
    // Stand-in for render(): its tail is the pump, which is all this loop needs.
    view.render = () => {
      view._pumpChunkStream()
      return true
    }
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
    view.render()
    view.render()
    await settle()
    let frames = 0
    while (queued.length > 0 && frames < 50) {
      expect(queued.length).toBe(1)
      queued.shift()?.(0)
      // An external drawScene in the same frame must not fork a second chain.
      view.render()
      frames++
      await settle()
    }
    expect(remaining).toBe(0)
    expect(queued.length).toBe(0)
    expect(frames).toBeLessThan(10)
    // Held uploads sleep until the hold ends.
    let release = () => {}
    const hold = new Promise<void>((r) => {
      release = r
    })
    remaining = 1
    held = { count: 1, holds: [hold] }
    renderer.pumpChunkUploads = async () => false
    view.render()
    await settle()
    expect(queued.length).toBe(0)
    release()
    await settle()
    expect(queued.length).toBe(1)
    queued.length = 0
    view._renderScheduled = false
    held = { count: 0, holds: [] }
    // A store that is down is asked again later, not on the next frame, also
    // for the last brick, whose failure leaves the queue empty.
    remaining = 0
    renderer.uploadFailed = true
    view.render()
    await settle()
    expect(queued.length).toBe(0)
    expect(view._retryTimer).toBeTruthy()
    clearTimeout(view._retryTimer)
  })
}
