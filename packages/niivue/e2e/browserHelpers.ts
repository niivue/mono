/**
 * Browser-side helpers attached to `window.__e2eHelpers` inside `sharedPage.ts`
 * BEFORE the globals snapshot so `__e2eReset()` preserves them across tests.
 * Expects `lib` (`await import('/src/index.ts')`) in enclosing scope.
 */
export const BROWSER_HELPERS_INSTALL = `
  window.__e2eHelpers = {
    async requireWebGPU() {
      if (!navigator.gpu) return 'no navigator.gpu'
      let adapter = null
      try {
        adapter = await navigator.gpu.requestAdapter()
      } catch (e) {
        return 'requestAdapter threw: ' + e
      }
      return adapter ? null : 'no WebGPU adapter'
    },
    makeCanvas(w, h = w, cssText) {
      const c = document.createElement('canvas')
      if (cssText) {
        c.style.cssText = cssText
      } else {
        c.width = w
        c.height = h
        c.style.width = w + 'px'
        c.style.height = h + 'px'
      }
      document.body.appendChild(c)
      return c
    },
    async createSlideRenderer(backend, canvas, opts) {
      if (backend.startsWith('webgpu')) {
        const renderer = await lib.SlideRendererGPU.create(canvas, opts)
        return renderer ? { renderer, gl: null } : null
      }
      const gl = canvas.getContext('webgl2', {
        preserveDrawingBuffer: true,
        ...(opts?.antialias !== undefined ? { antialias: opts.antialias } : {}),
      })
      const renderer = new lib.SlideRenderer(opts)
      renderer.init(gl)
      return { renderer, gl }
    },
    readPixels(canvas, w = canvas.width, h = canvas.height) {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')
      ctx.drawImage(canvas, 0, 0)
      return ctx.getImageData(0, 0, w, h).data
    },
    readPixel(canvas, x, y, w = canvas.width, h = canvas.height) {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')
      ctx.drawImage(canvas, 0, 0)
      return [...ctx.getImageData(x, y, 1, 1).data]
    },
    tick(ms = 20) {
      return new Promise((r) => setTimeout(r, ms))
    },
    nextFrame() {
      return new Promise((r) => requestAnimationFrame(r))
    },
    async waitUntil(check, step, max = 100, delayMs = 20) {
      for (let i = 0; i < max && !check(); i++) {
        step?.()
        await new Promise((r) => setTimeout(r, delayMs))
      }
    },
  }
`

/** Skip the current Playwright test when a browser evaluation reports `{ skip }`. */
export function skipIfUnavailable(
  result: { skip?: string } | null | undefined,
  testObj: { skip: (condition: boolean, description?: string) => void },
): boolean {
  if (!result?.skip) return false
  testObj.skip(true, result.skip)
  return true
}
