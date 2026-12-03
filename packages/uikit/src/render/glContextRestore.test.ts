import { expect, test } from 'bun:test'
import { layoutMagnifier } from '../magnifier'
import { GlImageRenderer } from './glImageRenderer'
import { GlLensRenderer } from './glLensRenderer'
import { GlTextRenderer } from './glTextRenderer'

// A WebGL2 stand-in whose objects die on `lose()`, as a same-canvas context
// restore does: the context object survives, its resources do not.
function fakeGl() {
  const calls: Record<string, number> = {}
  const live = new Set<object>()
  const bound: Record<string, unknown> = {}
  const canvas = new EventTarget()
  const target = { canvas, drawingBufferWidth: 100, drawingBufferHeight: 100 }
  const gl = new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key as keyof typeof t]
      if (/^[A-Z_0-9]+$/.test(key)) return 0
      return (...args: unknown[]) => {
        calls[key] = (calls[key] ?? 0) + 1
        if (key === 'isTexture') return live.has(args[0] as object)
        if (key === 'isContextLost') return false
        if (key === 'bindTexture') bound.texture = args[1]
        if (key === 'bindFramebuffer') bound.fbo = args[1]
        if (key.startsWith('drawArrays')) bound.drawnWith = bound.texture
        if (key === 'getParameter') return null
        if (key === 'getContextAttributes') return {}
        if (key.startsWith('create')) {
          const obj = { kind: key }
          live.add(obj)
          return obj
        }
        return key.startsWith('get') ? {} : true
      }
    },
  })
  const lose = () => {
    live.clear()
    canvas.dispatchEvent(new Event('webglcontextlost'))
  }
  return {
    gl: gl as unknown as WebGL2RenderingContext,
    calls,
    live,
    bound,
    lose,
  }
}

test('an image overlay draws a live texture after a same-canvas context restore', () => {
  const { gl, calls, live, bound, lose } = fakeGl()
  const source = { width: 4, height: 4 } as unknown as HTMLCanvasElement
  const box = { x: 0, y: 0, width: 10, height: 10 }
  const image = new GlImageRenderer()
  image.draw(gl, source, 0, box, 100, 100)
  expect(calls.createProgram).toBe(1)
  lose()
  image.draw(gl, source, 0, box, 100, 100)
  expect(calls.createProgram).toBe(2)
  expect(calls.createTexture).toBe(2)
  expect(calls.drawArrays).toBe(2)
  expect(live.has(bound.drawnWith as object)).toBe(true)
  // Liveness is tracked from the loss event, not a sync isTexture per draw.
  expect(calls.isTexture).toBeUndefined()
  image.destroy()
  expect(calls.deleteTexture).toBe(1)
})

test('text draws a live atlas after a same-canvas context restore', () => {
  const { gl, calls, live, bound, lose } = fakeGl()
  const atlas = { width: 8, height: 8 } as unknown as ImageBitmap
  const glyphs = new Float32Array(16)
  const text = new GlTextRenderer()
  text.draw(gl, atlas, glyphs, 1, 100, 100)
  lose()
  text.draw(gl, atlas, glyphs, 1, 100, 100)
  expect(calls.createTexture).toBe(2)
  expect(live.has(bound.drawnWith as object)).toBe(true)
  expect(calls.isTexture).toBeUndefined()
  // The restored hold is the only one: destroy frees the new atlas.
  text.destroy()
  expect(calls.deleteTexture).toBe(1)
})

test('magnifier lenses blit into a live scene copy after a same-canvas context restore', () => {
  const { gl, calls, live, bound, lose } = fakeGl()
  const layout = layoutMagnifier({
    x: 50,
    y: 50,
    width: 100,
    height: 100,
    dpr: 1,
    radiusCss: 20,
    zoom: 3,
  })
  if (!layout) throw new Error('no layout')
  const bounds = { x: 0, y: 0, width: 100, height: 100 }
  const fill = [0, 0, 0, 1]
  const a = new GlLensRenderer()
  const b = new GlLensRenderer()
  const idle = new GlLensRenderer()
  idle.draw(gl, bounds, layout, fill, {})
  lose()
  const frame2 = {}
  a.draw(gl, bounds, layout, fill, frame2)
  b.draw(gl, bounds, layout, fill, frame2)
  expect(calls.createProgram).toBe(2)
  expect(calls.createFramebuffer).toBe(2)
  // Both lenses share the new copy: one blit for the frame.
  expect(calls.blitFramebuffer).toBe(2)
  expect(live.has(bound.drawnWith as object)).toBe(true)
  // The new copy goes with the last lens; the dead one is not deleted, even
  // when a lens that never drew again was its last user.
  idle.destroy()
  a.destroy()
  expect(calls.deleteFramebuffer).toBeUndefined()
  b.destroy()
  expect(calls.deleteFramebuffer).toBe(1)
})

test('a stale renderer destroyed after a restore leaves a live neighbour intact', () => {
  const { gl, calls, live, bound, lose } = fakeGl()
  const atlas = { width: 8, height: 8 } as unknown as ImageBitmap
  const source = { width: 4, height: 4 } as unknown as HTMLCanvasElement
  const glyphs = new Float32Array(16)
  const box = { x: 0, y: 0, width: 10, height: 10 }
  const textA = new GlTextRenderer()
  const textB = new GlTextRenderer()
  const imageA = new GlImageRenderer()
  const imageB = new GlImageRenderer()
  const drawB = () => {
    textB.draw(gl, atlas, glyphs, 1, 100, 100)
    expect(live.has(bound.drawnWith as object)).toBe(true)
    imageB.draw(gl, source, 0, box, 100, 100)
    expect(live.has(bound.drawnWith as object)).toBe(true)
  }
  textA.draw(gl, atlas, glyphs, 1, 100, 100)
  imageA.draw(gl, source, 0, box, 100, 100)
  drawB()
  lose()
  drawB()
  const created = calls.createTexture
  // A's texture and atlas hold died with the context: nothing to delete.
  textA.destroy()
  imageA.destroy()
  expect(calls.deleteTexture).toBeUndefined()
  drawB()
  expect(calls.createTexture).toBe(created)
  textB.destroy()
  imageB.destroy()
  expect(calls.deleteTexture).toBe(2)
})
