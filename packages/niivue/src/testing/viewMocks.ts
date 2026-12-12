import { spyOn } from 'bun:test'
import type NVViewGL from '@/gl/NVViewGL'
import type NiiVue from '@/NVControlBase'
import type NVViewGPU from '@/wgpu/NVViewGPU'

export function installCanvasGlobals(): void {
  globalThis.HTMLCanvasElement ??=
    class {} as unknown as typeof HTMLCanvasElement
  globalThis.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

export async function withStubWindow<T>(fn: () => Promise<T> | T): Promise<T> {
  const g = globalThis as { window?: unknown }
  const hadWindow = 'window' in g
  g.window ??= {
    addEventListener() {},
    removeEventListener() {},
    devicePixelRatio: 1,
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
  }
  try {
    return await fn()
  } finally {
    if (!hadWindow) delete g.window
  }
}

export type FakeCanvasOpts = {
  attached?: boolean
  parent?: unknown
  listeners?: Set<unknown>
  onClone?: (clone: HTMLCanvasElement) => void
  cloneNode?: () => HTMLCanvasElement
  extra?: Record<string, unknown>
}

export function fakeCanvas(
  opts: boolean | FakeCanvasOpts = true,
): HTMLCanvasElement {
  const cfg: FakeCanvasOpts =
    typeof opts === 'boolean' ? { attached: opts } : opts
  const attached = cfg.attached ?? true
  const parent = cfg.parent ?? (attached ? { replaceChild() {} } : null)
  const { listeners, onClone } = cfg
  const canvas = Object.assign(Object.create(HTMLCanvasElement.prototype), {
    parentNode: attached ? parent : null,
    style: {},
    cloneNode:
      cfg.cloneNode ??
      (() => {
        const clone = fakeCanvas(cfg)
        onClone?.(clone)
        return clone
      }),
    addEventListener(_t: string, f: unknown) {
      listeners?.add(f)
    },
    removeEventListener(_t: string, f: unknown) {
      listeners?.delete(f)
    },
    ...cfg.extra,
  }) as HTMLCanvasElement
  return canvas
}

export type FakeViewCtrlOpts = {
  view?: unknown
  bounds?: number[][]
  opts?: Record<string, unknown>
  model?: Record<string, unknown>
  extra?: Record<string, unknown>
}

export function fakeViewCtrl(
  canvas: HTMLCanvasElement | null,
  over: FakeViewCtrlOpts = {},
): NiiVue {
  return {
    canvas,
    view: over.view ?? null,
    opts: {
      isInteractionEnabled: false,
      ...(over.bounds ? { bounds: over.bounds } : {}),
      ...over.opts,
    },
    model: {
      clearAllGPUResources() {},
      ui: {},
      ...over.model,
    },
    _eventListeners: {},
    _wireViewHooks() {},
    _unwireViewHooks() {},
    async _rebuildViewResources() {},
    restoreSlidePlaneView() {},
    drawScene() {},
    resize() {},
    emit() {},
    ...over.extra,
  } as unknown as NiiVue
}

export function spyViewPrototypes(
  GLView: typeof NVViewGL,
  GPUView?: typeof NVViewGPU,
  glCanvases?: unknown[],
): void {
  spyOn(GLView.prototype, 'init').mockImplementation(async function (
    this: InstanceType<typeof NVViewGL>,
  ) {
    glCanvases?.push(this.canvas)
  })
  spyOn(GLView.prototype, 'resize').mockImplementation(() => {})
  spyOn(GLView.prototype, 'destroy').mockImplementation(() => {})
  if (GPUView) {
    spyOn(GPUView.prototype, 'init').mockRejectedValue(
      new Error('requestAdapter returned null'),
    )
    spyOn(GPUView.prototype, 'destroy').mockImplementation(() => {})
  }
}
