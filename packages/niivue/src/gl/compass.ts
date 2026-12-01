import { createCompass } from '@/mesh/compass'
import { BYTES_PER_VERTEX } from '@/mesh/vertexFormat'
import { NVRenderer } from '@/view/NVRenderer'
import type { SliceCompass } from '@/view/NVSliceCompass'
import { compassFragShader, compassVertShader } from './compassShader'
import { blendOver, deleteGLObjects } from './glUtil'
import { setVertexAttribs } from './mesh'
import { Shader } from './shader'

// Match the shader's `stage`
const RESET = 0
const SOLID = 1
const HIDDEN = 2

/** Draws the slices' compasses (mirrors wgpu/compass.ts). */
export class CompassRenderer extends NVRenderer {
  private _gl: WebGL2RenderingContext | null = null
  private _shader: Shader | null = null
  private _vao: WebGLVertexArrayObject | null = null
  private _buffer: WebGLBuffer | null = null
  private _count = 0

  init(gl: WebGL2RenderingContext): void {
    if (this.isReady) return
    this._gl = gl
    this._shader = new Shader(gl, compassVertShader, compassFragShader)
    this._vao = gl.createVertexArray()
    this._buffer = gl.createBuffer()
    const vertices = createCompass()
    this._count = vertices.byteLength / BYTES_PER_VERTEX
    gl.bindVertexArray(this._vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this._buffer)
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW)
    setVertexAttribs(gl, 0, 1, 2)
    gl.bindVertexArray(null)
    this.isReady = true
  }

  /** `origin` is the GL pixel of the bounds' top left. The caller restores the viewport. */
  draw(
    gl: WebGL2RenderingContext,
    compasses: SliceCompass[],
    origin: [number, number],
  ): void {
    if (!this.isReady || !this._shader || compasses.length === 0) return
    this._shader.use(gl)
    const { mvp, slice, toCamera, stage } = this._shader.uniforms
    const pass = (value: number, depthFunc: number, hasColor: boolean) => {
      gl.uniform1i(stage, value)
      gl.depthFunc(depthFunc)
      gl.colorMask(hasColor, hasColor, hasColor, hasColor)
      gl.drawArrays(gl.TRIANGLES, 0, this._count)
    }
    gl.enable(gl.DEPTH_TEST)
    gl.depthMask(true)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    blendOver(gl)
    gl.bindVertexArray(this._vao)
    for (const { rect, uniforms } of compasses) {
      const [x, y, w, h] = rect
      gl.viewport(origin[0] + x, origin[1] - y - h, w, h)
      gl.uniformMatrix4fv(mvp, false, uniforms, 0, 16)
      gl.uniform4fv(slice, uniforms, 16, 4)
      gl.uniform4fv(toCamera, uniforms, 20, 4)
      pass(RESET, gl.ALWAYS, false)
      pass(SOLID, gl.LESS, true)
      // Depth first, so only the nearest hidden surface is blended
      pass(HIDDEN, gl.LESS, false)
      pass(HIDDEN, gl.EQUAL, true)
    }
    gl.bindVertexArray(null)
    gl.depthFunc(gl.LESS)
    gl.enable(gl.CULL_FACE)
  }

  destroy(): void {
    if (!this._gl) return
    deleteGLObjects(this._gl, this._shader, this._vao, this._buffer)
    this.isReady = false
    this._shader = null
    this._vao = null
    this._buffer = null
    this._gl = null
  }
}
