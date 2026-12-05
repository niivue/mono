import { afterEach, expect, test } from 'bun:test'

globalThis.HTMLCanvasElement ??= class {} as unknown as typeof HTMLCanvasElement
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

// Each render() during streaming ends with a pump whose continuation queues a
// follow-up frame; overlapping pumps must share one queued render.
const streamingRenderer = {
  fadeActive: false,
  pumpChunkUploads: async () => true,
  chunkStreamCounts: () => ({ pending: 1, inFlight: 1 }),
}

for (const [name, View] of [
  ['NVViewGL', NVViewGL],
  ['NVViewGPU', NVViewGPU],
] as const) {
  test(`${name} keeps one pending render while streaming is busy`, async () => {
    const queued = captureRaf()
    const view = Object.assign(Object.create(View.prototype), {
      volumeRenderer: streamingRenderer,
    })
    view._pumpChunkStream()
    view._pumpChunkStream()
    await Promise.resolve()
    await Promise.resolve()
    expect(queued.length).toBe(1)
  })

  test(`${name} drains a stream with one frame in flight, then stops`, async () => {
    const queued = captureRaf()
    let remaining = 5
    const renderer = {
      fadeActive: false,
      pumpChunkUploads: async () =>
        remaining > 0 ? (remaining--, true) : false,
      chunkStreamCounts: () => ({ pending: remaining, inFlight: 0 }),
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
  })
}
