// UIKit's WebGL2 image renderer: one textured quad at a canvas-pixel box.
// Lazily initialized from the live context like the rect renderer; the texture
// is re-uploaded only when the caller bumps `version` (or hands a new source).

import type { UIKitBox } from '../rect'
import { linkProgram } from './glUtil'
import { GL_IMAGE_FRAG, GL_IMAGE_VERT } from './shaders'
import { contextEpoch, shared } from './shared'

export type UIKitImageSource = ImageBitmap | OffscreenCanvas | HTMLCanvasElement

interface GlImageProgram {
  program: WebGLProgram
  // Empty VAO: the quad comes from gl_VertexID, and the host's bound VAO must not leak in.
  vao: WebGLVertexArrayObject | null
  uCanvasSize: WebGLUniformLocation | null
  uBox: WebGLUniformLocation | null
  uImage: WebGLUniformLocation | null
}

const programs = new WeakMap<
  WebGL2RenderingContext,
  Map<string, GlImageProgram>
>()

function imageProgram(gl: WebGL2RenderingContext): GlImageProgram {
  return shared(programs, gl, 'image', () => {
    const program = linkProgram(gl, GL_IMAGE_VERT, GL_IMAGE_FRAG, 'image')
    return {
      program,
      vao: gl.createVertexArray(),
      uCanvasSize: gl.getUniformLocation(program, 'canvasSize'),
      uBox: gl.getUniformLocation(program, 'box'),
      uImage: gl.getUniformLocation(program, 'image'),
    }
  })
}

export class GlImageRenderer {
  private gl: WebGL2RenderingContext | null = null
  private texture: WebGLTexture | null = null
  // The contextEpoch the texture was made under.
  private epoch: object | null = null
  private source: UIKitImageSource | null = null
  private version = -1

  private ensureTexture(
    gl: WebGL2RenderingContext,
    source: UIKitImageSource,
    version: number,
  ): void {
    if (this.gl && this.gl !== gl) this.destroy()
    this.gl = gl
    // A same-canvas restore keeps the context object but kills its textures.
    const epoch = contextEpoch(gl)
    if (this.epoch !== epoch) this.texture = null
    this.epoch = epoch
    if (this.texture && this.source === source && this.version === version)
      return
    this.texture ??= gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.bindTexture(gl.TEXTURE_2D, null)
    this.source = source
    this.version = version
  }

  /** Draw `source` stretched over `box` (canvas px) in a `width` x `height` canvas. */
  draw(
    gl: WebGL2RenderingContext,
    source: UIKitImageSource,
    version: number,
    box: UIKitBox,
    width: number,
    height: number,
  ): void {
    const p = imageProgram(gl)
    this.ensureTexture(gl, source, version)
    if (!this.texture) return
    gl.useProgram(p.program)
    gl.uniform2f(p.uCanvasSize, width, height)
    gl.uniform4f(p.uBox, box.x, box.y, box.width, box.height)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.uniform1i(p.uImage, 0)
    gl.depthMask(false)
    gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    gl.bindVertexArray(p.vao)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    gl.bindVertexArray(null)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.depthMask(true)
    gl.enable(gl.DEPTH_TEST)
  }

  /** Free this renderer's texture; the program is shared. */
  destroy(): void {
    const gl = this.gl
    if (gl && this.texture && this.epoch === contextEpoch(gl))
      gl.deleteTexture(this.texture)
    this.gl = null
    this.texture = null
    this.epoch = null
    this.source = null
    this.version = -1
  }
}
