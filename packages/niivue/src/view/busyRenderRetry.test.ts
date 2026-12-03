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
