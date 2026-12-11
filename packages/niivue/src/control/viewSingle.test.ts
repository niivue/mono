import { expect, test } from 'bun:test'
import type NVViewGL from '@/gl/NVViewGL'
import {
  fakeCanvas,
  fakeViewCtrl,
  installCanvasGlobals,
} from '@/testing/viewMocks'
import {
  getCanvasInstances,
  getCanvasViewport,
  registerCanvasInstance,
  setCanvasViewport,
} from './canvasRegistry'
import { singleBackendLifecycle } from './viewLifecycle'

installCanvasGlobals()

class FakeView {
  async init() {}
  resize() {}
  destroy() {}
}
const { attachToCanvas, recreateView } = singleBackendLifecycle(
  'webgl2',
  FakeView as unknown as typeof NVViewGL,
)

const fakeCtrl = (canvas: HTMLCanvasElement, bounds?: number[][]) =>
  fakeViewCtrl(canvas, { bounds })

test('recreateView keeps the canvas viewport and registry', async () => {
  const viewport = { pan: [0.25, 0.1] as [number, number], zoom: 2 }
  const shared = fakeCanvas()
  const left = fakeCtrl(shared, [
    [0, 0],
    [0.5, 1],
  ])
  const right = fakeCtrl(shared, [
    [0.5, 0],
    [1, 1],
  ])
  registerCanvasInstance(left, shared)
  registerCanvasInstance(right, shared)
  setCanvasViewport(shared, viewport)
  await recreateView(left)
  expect(left.canvas).toBe(shared)
  expect(getCanvasInstances(shared)).toEqual(new Set([left, right]))

  const old = fakeCanvas()
  const ctrl = fakeCtrl(old)
  registerCanvasInstance(ctrl, old)
  setCanvasViewport(old, viewport)
  await recreateView(ctrl)
  expect(ctrl.canvas).not.toBe(old)
  expect(getCanvasViewport(ctrl.canvas)).toEqual(viewport)
  expect(getCanvasInstances(ctrl.canvas)).toEqual(new Set([ctrl]))
  expect(getCanvasInstances(old)).toBeNull()

  // A detached canvas stays the caller's: they may attach it later.
  const detached = fakeCanvas(false)
  const lone = fakeCtrl(detached)
  await recreateView(lone)
  expect(lone.canvas).toBe(detached)
})

test('recreateView restores the drawing and reports the view swap', async () => {
  const events: string[] = []
  let refreshes = 0
  const ctrl = fakeViewCtrl(fakeCanvas(), {
    model: { drawingVolume: {} },
    extra: {
      emit: (name: string) => events.push(name),
      refreshDrawing: () => refreshes++,
    },
  })
  await recreateView(ctrl)
  expect(refreshes).toBe(1)
  expect(events).toEqual(['viewDestroyed', 'viewAttached'])
})

test('attachToCanvas reports the attached view', async () => {
  const canvas = fakeCanvas()
  const events: unknown[] = []
  const ctrl = fakeViewCtrl(canvas, {
    extra: { emit: (...args: unknown[]) => events.push(args) },
  })
  await attachToCanvas(ctrl, canvas)
  expect(events).toEqual([['viewAttached', { canvas, backend: 'webgl2' }]])
})

test('a failing thumbnail reload still finishes the rebuild', async () => {
  class BadThumbnailView extends FakeView {
    async loadThumbnail() {
      throw new Error('thumbnail 404')
    }
  }
  const lifecycle = singleBackendLifecycle(
    'webgl2',
    BadThumbnailView as unknown as typeof NVViewGL,
  )
  const events: string[] = []
  let rebuilt = false
  const ctrl = fakeViewCtrl(fakeCanvas(), {
    opts: { thumbnail: 'bad.png' },
    model: { ui: { isThumbnailVisible: true } },
    extra: {
      emit: (name: string) => events.push(name),
      _rebuildViewResources: async () => {
        rebuilt = true
      },
    },
  })
  await lifecycle.recreateView(ctrl)
  expect(rebuilt).toBe(true)
  expect(events).toEqual(['viewDestroyed', 'viewAttached'])
})

test('WebGPU changes antialias per view, even on a shared canvas', async () => {
  const gpu = singleBackendLifecycle(
    'webgpu',
    FakeView as unknown as typeof NVViewGL,
  )
  const ctrlFor = (canvas: HTMLCanvasElement) => {
    const ctrl = fakeViewCtrl(canvas, { opts: { isAntiAlias: false } })
    Object.defineProperty(ctrl, 'isAntiAlias', {
      get: () => ctrl.opts.isAntiAlias,
    })
    return ctrl
  }
  const options = { backend: 'webgpu', isAntiAlias: true } as const
  const shared = fakeCanvas()
  const [a, b] = [ctrlFor(shared), ctrlFor(shared)]
  registerCanvasInstance(a, shared)
  registerCanvasInstance(b, shared)
  expect(await gpu.reinitializeView(a, options)).toBe(true)
  expect(a.opts.isAntiAlias).toBe(true)
  expect(a.canvas).toBe(shared)

  const detached = fakeCanvas(false)
  const solo = ctrlFor(detached)
  expect(await gpu.reinitializeView(solo, options)).toBe(true)
  expect(solo.canvas).toBe(detached)
})

test('a failed attach leaves the canvas unregistered', async () => {
  class FailingView extends FakeView {
    async init() {
      throw new Error('no context')
    }
  }
  const failing = singleBackendLifecycle(
    'webgl2',
    FailingView as unknown as typeof NVViewGL,
  )
  // Not laid out, so the failure message has nothing to cover.
  const canvas = fakeCanvas({
    extra: { getBoundingClientRect: () => ({ width: 0, height: 0 }) },
  })
  const hadDocument = 'document' in globalThis
  globalThis.document ??= {
    createElement: () => ({ setAttribute() {}, style: {} }),
  } as unknown as Document
  await expect(
    failing.attachToCanvas(fakeCtrl(canvas), canvas),
  ).rejects.toThrow('no context')
  if (!hadDocument) Reflect.deleteProperty(globalThis, 'document')
  expect(getCanvasInstances(canvas)?.size ?? 0).toBe(0)

  // A failure after init (an overlay throwing on the first resize) too.
  let destroyed = false
  class ThrowingResizeView extends FakeView {
    resize() {
      throw new Error('resize')
    }
    destroy() {
      destroyed = true
    }
  }
  // An interactive sibling already on the canvas keeps its touch policy.
  const survivor = fakeViewCtrl(canvas, {
    opts: { isInteractionEnabled: true },
  })
  registerCanvasInstance(survivor, canvas)
  canvas.style.touchAction = 'none'
  const late = fakeCtrl(canvas)
  await expect(
    singleBackendLifecycle(
      'webgl2',
      ThrowingResizeView as unknown as typeof NVViewGL,
    ).attachToCanvas(late, canvas),
  ).rejects.toThrow('resize')
  expect(destroyed).toBe(true)
  expect(late.view).toBeNull()
  expect(late.resizeObserver).toBeNull()
  expect(getCanvasInstances(canvas)).toEqual(new Set([survivor]))
  expect(canvas.style.touchAction).toBe('none')
})
