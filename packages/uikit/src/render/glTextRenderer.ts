// The WebGL2 MSDF text renderer, for uikit's overlays and NiiVue core's labels
// alike: one instanced quad per glyph record (text/layout.ts FLOATS_PER_GLYPH).
// Program and atlas are shared per context (shared.ts).

import { FLOATS_PER_GLYPH } from '../text/layout'
import { blendOver, linkProgram } from './glUtil'
import { GL_TEXT_FRAG, GL_TEXT_VERT } from './shaders'
import { AtlasCache, contextEpoch, shared } from './shared'

/** An atlas image the text renderers upload: a decoded bitmap or a loaded `<img>`. */
export type UIKitAtlasSource = ImageBitmap | HTMLImageElement

const atlases = new AtlasCache<WebGL2RenderingContext, WebGLTexture>(
  (gl, atlas) => {
    // While the context is lost a texture would be dead: throw, not cache it.
    const texture = gl.isContextLost() ? null : gl.createTexture()
    if (!texture) throw new Error('UIKit: failed to create the font texture')
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas)
    } catch (err) {
      gl.deleteTexture(texture)
      throw err
    }
    return texture
  },
  (gl, texture) => gl.deleteTexture(texture),
)

interface GlTextProgram {
  program: WebGLProgram
  vao: WebGLVertexArrayObject
  buffer: WebGLBuffer
  uCanvasSize: WebGLUniformLocation | null
  uTexSize: WebGLUniformLocation | null
  uFontTexture: WebGLUniformLocation | null
}

// GL draws at once, so one program, VAO and buffer serve every text renderer.
const programs = new WeakMap<
  WebGL2RenderingContext,
  Map<string, GlTextProgram>
>()

function textProgram(gl: WebGL2RenderingContext): GlTextProgram {
  return shared(programs, gl, 'text', () => {
    const program = linkProgram(gl, GL_TEXT_VERT, GL_TEXT_FRAG, 'text')
    const vao = gl.createVertexArray()
    const buffer = gl.createBuffer()
    if (!vao || !buffer) throw new Error('UIKit: failed to create text buffers')
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const stride = FLOATS_PER_GLYPH * 4
    const attrs: [string, number][] = [
      ['glyphRect', 0],
      ['glyphUvRect', 16],
      ['glyphColor', 32],
      ['glyphParams', 48],
    ]
    for (const [name, offset] of attrs) {
      const loc = gl.getAttribLocation(program, name)
      gl.enableVertexAttribArray(loc)
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, stride, offset)
      gl.vertexAttribDivisor(loc, 1)
    }
    gl.bindVertexArray(null)
    return {
      program,
      vao,
      buffer,
      uCanvasSize: gl.getUniformLocation(program, 'canvasSize'),
      uTexSize: gl.getUniformLocation(program, 'texSize'),
      uFontTexture: gl.getUniformLocation(program, 'fontTexture'),
    }
  })
}

export class GlTextRenderer {
  private gl: WebGL2RenderingContext | null = null
  private texture: WebGLTexture | null = null
  private atlas: UIKitAtlasSource | null = null
  // The contextEpoch the texture was acquired under.
  private epoch: object | null = null

  private ensureTexture(
    gl: WebGL2RenderingContext,
    atlas: UIKitAtlasSource,
  ): void {
    if (this.gl && this.gl !== gl) this.destroy()
    this.gl = gl
    // A texture from before a context loss is dead, and its hold died with
    // the cache's entry: fetch a fresh one without releasing the old.
    const epoch = contextEpoch(gl)
    const isLive = !!this.texture && this.epoch === epoch
    if (isLive && this.atlas === atlas) return
    // Acquire first: a failed upload leaves this renderer's hold unchanged.
    const texture = atlases.acquire(gl, atlas)
    if (this.atlas && isLive) atlases.release(gl, this.atlas)
    this.texture = texture
    this.atlas = atlas
    this.epoch = epoch
  }

  /**
   * Draw `count` glyph records from `glyphs` (screen pixels) over a `width` x
   * `height` bounds rect, in one instanced draw.
   */
  draw(
    gl: WebGL2RenderingContext,
    atlas: UIKitAtlasSource,
    glyphs: Float32Array,
    count: number,
    width: number,
    height: number,
  ): void {
    if (count === 0) return
    this.ensureTexture(gl, atlas)
    const p = textProgram(gl)
    gl.bindBuffer(gl.ARRAY_BUFFER, p.buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      glyphs,
      gl.DYNAMIC_DRAW,
      0,
      count * FLOATS_PER_GLYPH,
    )
    gl.useProgram(p.program)
    if (p.uCanvasSize) gl.uniform2f(p.uCanvasSize, width, height)
    if (p.uTexSize) gl.uniform2f(p.uTexSize, atlas.width, atlas.height)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    if (p.uFontTexture) gl.uniform1i(p.uFontTexture, 0)
    // The quad winds clockwise on screen: draw with culling off, then put the
    // host's state back.
    const cull = gl.isEnabled(gl.CULL_FACE)
    gl.disable(gl.CULL_FACE)
    gl.depthMask(false)
    gl.disable(gl.DEPTH_TEST)
    blendOver(gl)
    gl.bindVertexArray(p.vao)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count)
    gl.bindVertexArray(null)
    gl.depthMask(true)
    gl.enable(gl.DEPTH_TEST)
    if (cull) gl.enable(gl.CULL_FACE)
  }

  /** Release this renderer's hold on the atlas; the program is shared. */
  destroy(): void {
    // A hold from before a context loss died with the cache's entry.
    const gl = this.gl
    if (gl && this.atlas && this.texture && this.epoch === contextEpoch(gl))
      atlases.release(gl, this.atlas)
    this.gl = null
    this.texture = null
    this.epoch = null
    this.atlas = null
  }
}
