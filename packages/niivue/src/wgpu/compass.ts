import { createCompass } from '@/mesh/compass'
import { BYTES_PER_VERTEX, VERTEX_BUFFER_LAYOUT } from '@/mesh/vertexFormat'
import { NVRenderer } from '@/view/NVRenderer'
import { COMPASS_FLOATS, type SliceCompass } from '@/view/NVSliceCompass'
import shaderCode from './compass.wgsl?raw'
import { alphaPipelineDesc, uniformBuffer } from './pipeline'

// One compass's uniforms per slot; 256 is WebGPU's default
// minUniformBufferOffsetAlignment.
const SLOT_BYTES = 256

/** Draws the slices' compasses (mirrors gl/compass.ts). */
export class CompassRenderer extends NVRenderer {
  private pipelines: GPURenderPipeline[] = []
  private bindLayout: GPUBindGroupLayout | null = null
  private bindGroup: GPUBindGroup | null = null
  private vertexBuffer: GPUBuffer | null = null
  private slotBuffer: GPUBuffer | null = null

  async init(
    device: GPUDevice,
    format: GPUTextureFormat,
    msaaCount: number,
  ): Promise<void> {
    if (this.isReady) return
    this.bindLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: { type: 'uniform', hasDynamicOffset: true },
        },
      ],
    })
    const module = device.createShaderModule({ code: shaderCode })
    const desc = alphaPipelineDesc(device, {
      module,
      bindGroupLayouts: [this.bindLayout],
      format,
      msaaCount,
      primitive: { topology: 'triangle-list' },
      buffers: [VERTEX_BUFFER_LAYOUT],
    })
    const depth = (depthCompare: GPUCompareFunction): GPUDepthStencilState => ({
      depthWriteEnabled: true,
      depthCompare,
      format: 'depth24plus',
    })
    const noColor = [{ format, writeMask: 0 }]
    const hidden = { module, entryPoint: 'fragment_hidden' }
    this.pipelines = [
      {
        ...desc,
        vertex: { ...desc.vertex, entryPoint: 'vertex_reset' },
        fragment: { module, entryPoint: 'fragment_reset', targets: noColor },
        depthStencil: depth('always'),
      },
      { ...desc, depthStencil: depth('less') },
      // Depth first, so only the nearest hidden surface is blended
      {
        ...desc,
        fragment: { ...hidden, targets: noColor },
        depthStencil: depth('less'),
      },
      {
        ...desc,
        fragment: { ...hidden, targets: desc.fragment?.targets ?? [] },
        depthStencil: depth('equal'),
      },
    ].map((d) => device.createRenderPipeline(d))
    const vertices = createCompass()
    this.vertexBuffer = device.createBuffer({
      size: vertices.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    })
    device.queue.writeBuffer(this.vertexBuffer, 0, vertices)
    this.isReady = true
  }

  /** The caller restores the viewport. */
  draw(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    compasses: SliceCompass[],
  ): void {
    if (!this.isReady || !this.bindLayout || !this.vertexBuffer) return
    if (compasses.length === 0) return
    const bytes = compasses.length * SLOT_BYTES
    if (!this.slotBuffer || this.slotBuffer.size < bytes) {
      this.slotBuffer?.destroy()
      this.slotBuffer = uniformBuffer(device, bytes)
      this.bindGroup = device.createBindGroup({
        layout: this.bindLayout,
        entries: [
          {
            binding: 0,
            resource: {
              buffer: this.slotBuffer,
              size: COMPASS_FLOATS * 4,
            },
          },
        ],
      })
    }
    pass.setVertexBuffer(0, this.vertexBuffer)
    for (const [i, { rect, uniforms }] of compasses.entries()) {
      device.queue.writeBuffer(this.slotBuffer, i * SLOT_BYTES, uniforms)
      pass.setViewport(rect[0], rect[1], rect[2], rect[3], 0, 1)
      pass.setBindGroup(0, this.bindGroup, [i * SLOT_BYTES])
      for (const pipeline of this.pipelines) {
        pass.setPipeline(pipeline)
        pass.draw(this.vertexBuffer.size / BYTES_PER_VERTEX)
      }
    }
  }

  destroy(): void {
    this.vertexBuffer?.destroy()
    this.slotBuffer?.destroy()
    this.vertexBuffer = null
    this.slotBuffer = null
    this.bindGroup = null
    this.bindLayout = null
    this.pipelines = []
    this.isReady = false
  }
}
