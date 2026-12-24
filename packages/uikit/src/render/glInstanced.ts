// The WebGL2 line and rounded-rect renderers, for uikit's overlays and NiiVue
// core's lines and label panels alike: one instanced 4-vertex strip per record,
// expanded in the vertex stage. GL draws at once, so one program, VAO and
// buffer per context and kind serve every renderer (shared.ts).

import { FLOATS_PER_LINE, type LineData } from '../line'
import { FLOATS_PER_RECT, type RectData } from '../rect'
import { blendOver, linkProgram } from './glUtil'
import {
  GL_LINE_FRAG,
  GL_LINE_VERT,
  GL_RECT_FRAG,
  GL_RECT_VERT,
} from './shaders'
import { shared } from './shared'

/** Per-instance attribute: name, float count, byte offset into the record. */
type Attribute = readonly [string, number, number]

interface GlInstancedProgram {
  program: WebGLProgram
  vao: WebGLVertexArrayObject
  buffer: WebGLBuffer
  uCanvasSize: WebGLUniformLocation | null
}

const programs = new WeakMap<
  WebGL2RenderingContext,
  Map<string, GlInstancedProgram>
>()

export class GlInstancedRenderer<T extends { data: Float32Array }> {
  // Reused instance-data scratch, grown as needed, to avoid a per-frame alloc.
  private scratch = new Float32Array(0)

  constructor(
    private readonly vert: string,
    private readonly frag: string,
    private readonly floats: number,
    private readonly attributes: readonly Attribute[],
    private readonly what: string,
  ) {}

  private program(gl: WebGL2RenderingContext): GlInstancedProgram {
    return shared(programs, gl, this.what, () => {
      const program = linkProgram(gl, this.vert, this.frag, this.what)
      const vao = gl.createVertexArray()
      const buffer = gl.createBuffer()
      if (!vao || !buffer)
        throw new Error(`UIKit: failed to create ${this.what} buffers`)
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      for (const [name, size, offset] of this.attributes) {
        const loc = gl.getAttribLocation(program, name)
        gl.enableVertexAttribArray(loc)
        gl.vertexAttribPointer(
          loc,
          size,
          gl.FLOAT,
          false,
          this.floats * 4,
          offset,
        )
        gl.vertexAttribDivisor(loc, 1)
      }
      gl.bindVertexArray(null)
      const uCanvasSize = gl.getUniformLocation(program, 'canvasSize')
      return { program, vao, buffer, uCanvasSize }
    })
  }

  /** Draw `records` in screen-pixel space over a `width` x `height` bounds rect. */
  draw(
    gl: WebGL2RenderingContext,
    records: readonly (T | undefined)[],
    width: number,
    height: number,
  ): void {
    if (records.length === 0) return
    const p = this.program(gl)
    const f = this.floats
    const need = records.length * f
    if (this.scratch.length < need)
      this.scratch = new Float32Array(Math.max(need, this.scratch.length * 2))
    const data = this.scratch
    for (let i = 0; i < records.length; i++) {
      // Zero the slot first: a hole or a short record must not keep a prior
      // frame's record from the reused scratch (zeroed = invisible).
      data.fill(0, i * f, (i + 1) * f)
      const r = records[i]
      if (r) data.set(r.data, i * f)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, p.buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, need)
    gl.useProgram(p.program)
    if (p.uCanvasSize) gl.uniform2f(p.uCanvasSize, width, height)
    gl.depthMask(false)
    gl.disable(gl.DEPTH_TEST)
    blendOver(gl)
    gl.bindVertexArray(p.vao)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, records.length)
    gl.bindVertexArray(null)
    gl.depthMask(true)
    gl.enable(gl.DEPTH_TEST)
  }

  /** Nothing of its own to free: the program is shared per context. */
  destroy(): void {}
}

export class GlLineRenderer extends GlInstancedRenderer<LineData> {
  constructor() {
    super(
      GL_LINE_VERT,
      GL_LINE_FRAG,
      FLOATS_PER_LINE,
      [
        ['lineStart', 2, 0],
        ['lineEnd', 2, 8],
        ['lineThickness', 1, 16],
        ['lineColor', 4, 32],
      ],
      'line',
    )
  }
}

export class GlRectRenderer extends GlInstancedRenderer<RectData> {
  constructor() {
    super(
      GL_RECT_VERT,
      GL_RECT_FRAG,
      FLOATS_PER_RECT,
      [
        ['rectPos', 2, 0],
        ['rectSize', 2, 8],
        ['rectShape', 2, 16],
        ['rectFill', 4, 32],
        ['rectBorder', 4, 48],
      ],
      'rect',
    )
  }
}
