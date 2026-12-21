import type { Shader } from './shader'

/** Fullscreen triangle covering clip space with 3 attribute-less vertices. */
export const FULLSCREEN_TRI_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/** Set filtering and clamp-to-edge wrapping on the texture bound to `target`. */
export function setTexParams(
  gl: WebGL2RenderingContext,
  target: number,
  minFilter: number,
  magFilter = minFilter,
): void {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, minFilter)
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, magFilter)
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  if (target === gl.TEXTURE_3D)
    gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)
}

/**
 * Straight-alpha "over", as WebGPU's ALPHA_BLEND. Plain
 * blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA) also scales destination alpha, so
 * anything translucent left canvas alpha < 1 and the page showed through.
 */
export function blendOver(gl: WebGL2RenderingContext): void {
  gl.blendFuncSeparate(
    gl.SRC_ALPHA,
    gl.ONE_MINUS_SRC_ALPHA,
    gl.ONE,
    gl.ONE_MINUS_SRC_ALPHA,
  )
}

/** Clamped sampler object with `filter` for both minification and magnification. */
export function createSampler(
  gl: WebGL2RenderingContext,
  filter: number,
): WebGLSampler | null {
  const s = gl.createSampler()
  if (!s) return null
  gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, filter)
  gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, filter)
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
    gl.samplerParameteri(s, wrap, gl.CLAMP_TO_EDGE)
  return s
}

/** Unit quad (0-1, triangle strip, vec3 at location 0) in its own VAO. */
export function createUnitQuad(gl: WebGL2RenderingContext): {
  vao: WebGLVertexArrayObject
  vbo: WebGLBuffer
} {
  const vao = gl.createVertexArray()
  if (!vao) throw new Error('Failed to create unit quad VAO')
  const vbo = gl.createBuffer()
  if (!vbo) {
    gl.deleteVertexArray(vao)
    throw new Error('Failed to create unit quad buffer')
  }
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]),
    gl.STATIC_DRAW,
  )
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
  gl.bindVertexArray(null)
  return { vao, vbo }
}

/** Delete a renderer's program, VAO and buffers. GL ignores null handles. */
export function deleteGLObjects(
  gl: WebGL2RenderingContext,
  shader: Shader | null,
  vao: WebGLVertexArrayObject | null,
  ...buffers: (WebGLBuffer | null)[]
): void {
  if (shader) gl.deleteProgram(shader.program)
  gl.deleteVertexArray(vao)
  for (const buffer of buffers) gl.deleteBuffer(buffer)
}

export type IndexedGeometry = {
  vao: WebGLVertexArrayObject
  vbo: WebGLBuffer
  ibo: WebGLBuffer
}

/** VAO over one interleaved float buffer: attribute i is `sizes[i]` floats at location i. */
export function createIndexedGeometry(
  gl: WebGL2RenderingContext,
  sizes: number[],
): IndexedGeometry {
  const vao = gl.createVertexArray()
  const vbo = gl.createBuffer()
  const ibo = gl.createBuffer()
  if (!vao || !vbo || !ibo) throw new Error('Failed to create indexed geometry')
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
  const stride = sizes.reduce((sum, size) => sum + size, 0) * 4
  let offset = 0
  sizes.forEach((size, loc) => {
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset)
    offset += size * 4
  })
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo)
  gl.bindVertexArray(null)
  return { vao, vbo, ibo }
}

/** Re-upload an indexed geometry's vertices and indices. */
export function uploadIndexed(
  gl: WebGL2RenderingContext,
  geom: IndexedGeometry,
  vertices: Float32Array,
  indices: Uint32Array,
): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, geom.vbo)
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, geom.ibo)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW)
}

export type OffscreenGLState = {
  fbo: WebGLFramebuffer | null
  viewport: Int32Array
  program: WebGLProgram | null
  vao: WebGLVertexArrayObject | null
  activeTexture: number
  blend: boolean
  depthTest: boolean
  cull: boolean
  scissor: boolean
  depthMask?: boolean
  depthFunc?: number
}

/** Snapshot GL state before an offscreen FBO pass. */
export function saveOffscreenState(
  gl: WebGL2RenderingContext,
  withDepth = false,
): OffscreenGLState {
  const s: OffscreenGLState = {
    fbo: gl.getParameter(gl.FRAMEBUFFER_BINDING),
    viewport: gl.getParameter(gl.VIEWPORT) as Int32Array,
    program: gl.getParameter(gl.CURRENT_PROGRAM),
    vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING),
    activeTexture: gl.getParameter(gl.ACTIVE_TEXTURE) as number,
    blend: gl.isEnabled(gl.BLEND),
    depthTest: gl.isEnabled(gl.DEPTH_TEST),
    cull: gl.isEnabled(gl.CULL_FACE),
    scissor: gl.isEnabled(gl.SCISSOR_TEST),
  }
  if (withDepth) {
    s.depthMask = gl.getParameter(gl.DEPTH_WRITEMASK) as boolean
    s.depthFunc = gl.getParameter(gl.DEPTH_FUNC) as number
  }
  return s
}

/** Disable blend/depth/cull/scissor and optionally bind a VAO for offscreen passes. */
export function setOffscreenPassState(
  gl: WebGL2RenderingContext,
  vao?: WebGLVertexArrayObject | null,
): void {
  gl.disable(gl.BLEND)
  gl.disable(gl.DEPTH_TEST)
  gl.disable(gl.CULL_FACE)
  gl.disable(gl.SCISSOR_TEST)
  if (vao !== undefined) gl.bindVertexArray(vao)
}

/** Restore GL state saved by {@link saveOffscreenState}. */
export function restoreOffscreenState(
  gl: WebGL2RenderingContext,
  s: OffscreenGLState,
  resetBlendOver = false,
): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo)
  gl.viewport(
    s.viewport[0] ?? 0,
    s.viewport[1] ?? 0,
    s.viewport[2] ?? 0,
    s.viewport[3] ?? 0,
  )
  gl.useProgram(s.program)
  gl.bindVertexArray(s.vao)
  if (s.blend) gl.enable(gl.BLEND)
  else gl.disable(gl.BLEND)
  if (s.depthTest) gl.enable(gl.DEPTH_TEST)
  else gl.disable(gl.DEPTH_TEST)
  if (s.cull) gl.enable(gl.CULL_FACE)
  else gl.disable(gl.CULL_FACE)
  if (s.scissor) gl.enable(gl.SCISSOR_TEST)
  else gl.disable(gl.SCISSOR_TEST)
  if (s.depthMask !== undefined) gl.depthMask(s.depthMask)
  if (s.depthFunc !== undefined) gl.depthFunc(s.depthFunc)
  if (resetBlendOver) blendOver(gl)
  gl.activeTexture(s.activeTexture)
}
