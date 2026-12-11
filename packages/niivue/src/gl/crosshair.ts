import { BYTES_PER_VERTEX } from '@/mesh/vertexFormat'
import type NVModel from '@/NVModel'
import type { NVMesh, WebGLMeshGPU } from '@/NVTypes'
import {
  CrosshairGeometryCache,
  getCylinderIndices,
  shouldCullCylinder,
  VERTS_PER_CYLINDER,
} from '@/view/NVCrosshair'
import { NVRenderer } from '@/view/NVRenderer'
import * as mesh from './mesh'

// drawWithGpu takes opacity and 'phong' as arguments; the unset material draws the defaults.
const PHONG_MESH = { opacity: 1.0, shaderType: 'phong' } as NVMesh

export type CrosshairResources = WebGLMeshGPU & {
  shaderType: string
}

export class CrosshairRenderer extends NVRenderer {
  private gl: WebGL2RenderingContext | null = null
  private cylinders: CrosshairResources[] = []
  private readonly _cache = new CrosshairGeometryCache(1)

  init(
    gl: WebGL2RenderingContext,
    aPosition: number,
    aNormal: number,
    aColor: number,
  ): void {
    this.gl = gl
    this.destroy()

    const indices = getCylinderIndices()

    // Create 6 cylinders (2 per axis: X-, X+, Y-, Y+, Z-, Z+)
    for (let i = 0; i < 6; i++) {
      // Create VAO
      const vao = gl.createVertexArray()
      if (!vao) {
        throw new Error('Failed to create crosshair VAO')
      }
      gl.bindVertexArray(vao)

      // Create vertex buffer with DYNAMIC_DRAW for frequent updates
      const vertexBuffer = gl.createBuffer()
      if (!vertexBuffer) {
        gl.bindVertexArray(null)
        throw new Error('Failed to create crosshair vertex buffer')
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer)
      // Allocate buffer with initial size, data will be written in update()
      gl.bufferData(
        gl.ARRAY_BUFFER,
        VERTS_PER_CYLINDER * BYTES_PER_VERTEX,
        gl.DYNAMIC_DRAW,
      )

      mesh.setVertexAttribs(gl, aPosition, aNormal, aColor)

      // Create index buffer (static, same topology)
      const indexBuffer = gl.createBuffer()
      if (!indexBuffer) {
        gl.bindVertexArray(null)
        throw new Error('Failed to create crosshair index buffer')
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)

      gl.bindVertexArray(null)

      this.cylinders.push({
        vao,
        vertexBuffer,
        indexBuffer,
        indexCount: indices.length,
        shaderType: 'phong',
      })
    }

    this.isReady = true
  }

  /**
   * Rebuild the six cylinders at `radiusMM`, the world radius that renders
   * `ui.crosshairWidth` canvas pixels thick on the tile about to be drawn
   * (see `crosshairRadiusMM`). Call it immediately before each tile's draw:
   * unlike the WebGPU renderer this keeps a single buffer set, so the last
   * upload is what the next draw uses. Uploads are skipped when nothing that
   * shapes the geometry has moved since the previous call.
   */
  update(model: NVModel, radiusMM: number): void {
    if (!this.gl || !this.isReady) return
    const gl = this.gl
    const uploaded = this._cache.update(model, radiusMM, 0, (i, vertexData) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.cylinders[i].vertexBuffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertexData)
    })
    if (uploaded) gl.bindBuffer(gl.ARRAY_BUFFER, null)
  }

  getCylinders(): CrosshairResources[] {
    return this.cylinders
  }

  draw(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    sliceType: number,
  ): void {
    this._drawCylinders(gl, mvpMatrix, normalMatrix, sliceType, 1.0, false)
  }

  drawXRay(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    sliceType: number,
    xrayAlpha: number,
  ): void {
    this._drawCylinders(gl, mvpMatrix, normalMatrix, sliceType, xrayAlpha, true)
  }

  private _drawCylinders(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    sliceType: number,
    opacity: number,
    xray: boolean,
  ): void {
    if (!this.isReady) return
    for (let cylIdx = 0; cylIdx < this.cylinders.length; cylIdx++) {
      if (shouldCullCylinder(cylIdx, sliceType)) continue
      const cyl = this.cylinders[cylIdx]
      if (!cyl.vao) continue
      mesh.drawWithGpu(
        gl,
        PHONG_MESH,
        cyl,
        mvpMatrix,
        normalMatrix,
        opacity,
        'phong',
        undefined,
        undefined,
        xray,
      )
    }
  }

  destroy(): void {
    if (!this.gl) return
    const gl = this.gl

    for (const cyl of this.cylinders) {
      if (cyl.vao) gl.deleteVertexArray(cyl.vao)
      if (cyl.vertexBuffer) gl.deleteBuffer(cyl.vertexBuffer)
      if (cyl.indexBuffer) gl.deleteBuffer(cyl.indexBuffer)
    }
    this.cylinders = []
    this._cache.reset()
    this.isReady = false
  }
}
