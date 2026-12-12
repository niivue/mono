import type { Annotation3DRenderData } from '@/view/NVAnnotation'
import { NVRenderer } from '@/view/NVRenderer'
import {
  alphaPipelineDesc,
  GrowableBuffer,
  uniformBindGroup,
  uniformBuffer,
  uniformOnlyLayout,
} from './pipeline'
import shaderCode from './polygon3d.wgsl?raw'

// Uniform: mat4x4f (64 bytes) + f32 opacityMultiplier (4 bytes) + 12 bytes padding = 80 bytes
const UNIFORM_SIZE = 80
const GROWTH_FACTOR = 2

export class Polygon3DRenderer extends NVRenderer {
  private _pipeline: GPURenderPipeline | null = null
  private _xrayPipeline: GPURenderPipeline | null = null
  private _uniformBuffer: GPUBuffer | null = null
  private _xrayUniformBuffer: GPUBuffer | null = null
  private _bindGroupLayout: GPUBindGroupLayout | null = null
  private _bindGroup: GPUBindGroup | null = null
  private _xrayBindGroup: GPUBindGroup | null = null
  private _vertexBuf = new GrowableBuffer('vertex', 256 * 28, GROWTH_FACTOR)
  private _indexBuf = new GrowableBuffer('index', 512 * 4, GROWTH_FACTOR)
  private _uniformData = new Float32Array(UNIFORM_SIZE / 4)

  async init(
    device: GPUDevice,
    format: GPUTextureFormat,
    msaaCount: number,
  ): Promise<void> {
    if (this.isReady) return

    this._uniformBuffer = uniformBuffer(device, UNIFORM_SIZE)
    this._xrayUniformBuffer = uniformBuffer(device, UNIFORM_SIZE)

    this._bindGroupLayout = uniformOnlyLayout(device, GPUShaderStage.VERTEX)
    this._bindGroup = uniformBindGroup(
      device,
      this._bindGroupLayout,
      this._uniformBuffer,
    )
    this._xrayBindGroup = uniformBindGroup(
      device,
      this._bindGroupLayout,
      this._xrayUniformBuffer,
    )

    const desc = alphaPipelineDesc(device, {
      module: device.createShaderModule({ code: shaderCode }),
      bindGroupLayouts: [this._bindGroupLayout],
      format,
      msaaCount,
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      buffers: [
        {
          arrayStride: 28, // 7 floats: x, y, z, r, g, b, a
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x3' },
            { shaderLocation: 1, offset: 12, format: 'float32x4' },
          ],
        },
      ],
    })
    const depth = (depthCompare: GPUCompareFunction): GPUDepthStencilState => ({
      depthWriteEnabled: false,
      depthCompare,
      format: 'depth24plus',
    })
    // Normal pass: depth less; x-ray pass: depth greater (only occluded fragments)
    this._pipeline = device.createRenderPipeline({
      ...desc,
      depthStencil: depth('less'),
    })
    this._xrayPipeline = device.createRenderPipeline({
      ...desc,
      depthStencil: depth('greater'),
    })

    this.isReady = true
  }

  private _uploadBuffers(
    device: GPUDevice,
    data: Annotation3DRenderData,
  ): void {
    this._vertexBuf.write(device, data.vertices as Float32Array<ArrayBuffer>)
    this._indexBuf.write(device, data.indices as Uint32Array<ArrayBuffer>)
  }

  private _writeUniform(
    device: GPUDevice,
    buffer: GPUBuffer,
    mvpMatrix: Float32Array,
    opacityMul: number,
  ): void {
    this._uniformData.set(mvpMatrix, 0)
    this._uniformData[16] = opacityMul
    device.queue.writeBuffer(
      buffer,
      0,
      this._uniformData as Float32Array<ArrayBuffer>,
    )
  }

  draw(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    data: Annotation3DRenderData,
    mvpMatrix: Float32Array,
  ): void {
    if (
      !this.isReady ||
      !this._pipeline ||
      !this._bindGroup ||
      !this._uniformBuffer
    )
      return
    if (data.vertices.length === 0 || data.indices.length === 0) return

    // Upload vertex/index data once — shared with drawXRay
    this._uploadBuffers(device, data)
    this._writeUniform(device, this._uniformBuffer, mvpMatrix, 1.0)

    pass.setPipeline(this._pipeline)
    pass.setBindGroup(0, this._bindGroup)
    pass.setVertexBuffer(0, this._vertexBuf.buffer as GPUBuffer)
    pass.setIndexBuffer(this._indexBuf.buffer as GPUBuffer, 'uint32')
    pass.drawIndexed(data.indices.length)
  }

  drawXRay(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    data: Annotation3DRenderData,
    mvpMatrix: Float32Array,
    opacityMul: number,
  ): void {
    if (
      !this.isReady ||
      !this._xrayPipeline ||
      !this._xrayBindGroup ||
      !this._xrayUniformBuffer
    )
      return
    if (data.vertices.length === 0 || data.indices.length === 0) return

    // Buffers already uploaded by draw() — only write x-ray uniform
    this._writeUniform(device, this._xrayUniformBuffer, mvpMatrix, opacityMul)

    pass.setPipeline(this._xrayPipeline)
    pass.setBindGroup(0, this._xrayBindGroup)
    pass.setVertexBuffer(0, this._vertexBuf.buffer as GPUBuffer)
    pass.setIndexBuffer(this._indexBuf.buffer as GPUBuffer, 'uint32')
    pass.drawIndexed(data.indices.length)
  }

  destroy(): void {
    this._vertexBuf.destroy()
    this._indexBuf.destroy()
    this._uniformBuffer?.destroy()
    this._xrayUniformBuffer?.destroy()
    this._uniformBuffer = null
    this._xrayUniformBuffer = null
    this._pipeline = null
    this._xrayPipeline = null
    this._bindGroupLayout = null
    this._bindGroup = null
    this._xrayBindGroup = null
    this.isReady = false
  }
}
