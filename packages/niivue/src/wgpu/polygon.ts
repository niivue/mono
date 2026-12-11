import type { AnnotationRenderData } from '@/view/NVAnnotation'
import { NVRenderer } from '@/view/NVRenderer'
import {
  alphaPipelineDesc,
  GrowableBuffer,
  overlayDepth,
  uniformBindGroup,
  uniformBuffer,
  uniformOnlyLayout,
} from './pipeline'
import shaderCode from './polygon.wgsl?raw'

export class PolygonRenderer extends NVRenderer {
  private _pipeline: GPURenderPipeline | null = null
  private _uniformBuffer: GPUBuffer | null = null
  private _bindGroupLayout: GPUBindGroupLayout | null = null
  private _bindGroup: GPUBindGroup | null = null
  private _vertexBuf = new GrowableBuffer('vertex', 256 * 24)
  private _indexBuf = new GrowableBuffer('index', 512 * 4)

  async init(
    device: GPUDevice,
    format: GPUTextureFormat,
    msaaCount: number,
  ): Promise<void> {
    if (this.isReady) return

    this._uniformBuffer = uniformBuffer(device, 16)

    this._bindGroupLayout = uniformOnlyLayout(device, GPUShaderStage.VERTEX)
    this._bindGroup = uniformBindGroup(
      device,
      this._bindGroupLayout,
      this._uniformBuffer,
    )

    this._pipeline = device.createRenderPipeline(
      alphaPipelineDesc(device, {
        module: device.createShaderModule({ code: shaderCode }),
        bindGroupLayouts: [this._bindGroupLayout],
        format,
        msaaCount,
        depthStencil: overlayDepth(),
        primitive: { topology: 'triangle-list' },
        buffers: [
          {
            arrayStride: 24, // 6 floats: x, y, r, g, b, a
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x2' }, // position
              { shaderLocation: 1, offset: 8, format: 'float32x4' }, // color
            ],
          },
        ],
      }),
    )

    this.isReady = true
  }

  resize(device: GPUDevice, width: number, height: number): void {
    if (!this.isReady || !this._uniformBuffer) return
    device.queue.writeBuffer(
      this._uniformBuffer,
      0,
      new Float32Array([width, height, 0, 0]),
    )
  }

  draw(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    data: AnnotationRenderData,
  ): void {
    if (!this.isReady || !this._pipeline || !this._bindGroup) return
    if (data.fillVertices.length === 0 || data.fillIndices.length === 0) return

    const vbo = this._vertexBuf.write(
      device,
      data.fillVertices as Float32Array<ArrayBuffer>,
    )
    const ibo = this._indexBuf.write(
      device,
      data.fillIndices as Uint32Array<ArrayBuffer>,
    )

    pass.setPipeline(this._pipeline)
    pass.setBindGroup(0, this._bindGroup)
    pass.setVertexBuffer(0, vbo)
    pass.setIndexBuffer(ibo, 'uint32')
    pass.drawIndexed(data.fillIndices.length)
  }

  destroy(): void {
    this._vertexBuf.destroy()
    this._indexBuf.destroy()
    this._uniformBuffer?.destroy()
    this._uniformBuffer = null
    this._pipeline = null
    this._bindGroupLayout = null
    this._bindGroup = null
    this.isReady = false
  }
}
