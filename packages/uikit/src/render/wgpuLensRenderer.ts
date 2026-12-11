// UIKit's WebGPU magnifier lens: takes the host's copy of the frame drawn so
// far (`captureScene`, which moves the frame onto a fresh pass) and draws it
// enlarged in a circle. Nothing is drawn on a host without `captureScene`.

import type { UIKitBackendHandle } from '../hook'
import type { MagnifierLayout } from '../magnifier'
import { WGSL_LENS } from './shaders'
import { type TexturedQuadPipeline, texturedQuadPipeline } from './wgpuUtil'

type WebGPUHandle = Extract<UIKitBackendHandle, { backend: 'webgpu' }>

export class WgpuLensRenderer {
  private device: GPUDevice | null = null
  private quad: TexturedQuadPipeline | null = null
  private uniformBuffer: GPUBuffer | null = null
  private bindGroup: GPUBindGroup | null = null
  private boundTexture: GPUTexture | null = null
  private key = ''
  private readonly uniforms = new Float32Array(16)

  private ensurePipeline(handle: WebGPUHandle): void {
    const { device, colorFormat, sampleCount, depthFormat } = handle
    const key = `${colorFormat}|${sampleCount}|${depthFormat ?? 'none'}`
    if (this.device === device && this.quad && this.key === key) return
    if (this.device && this.device !== device) this.destroy()
    this.device = device
    this.key = key
    this.uniformBuffer ??= device.createBuffer({
      size: this.uniforms.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    this.quad = texturedQuadPipeline(
      device,
      WGSL_LENS,
      GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
      colorFormat,
      sampleCount,
      depthFormat,
      false, // no blend: the lens replaces the frame, alpha included,
    )
    this.bindGroup = null
  }

  /** Append the lens to the frame; `width` x `height` is the drawable size. */
  draw(
    handle: WebGPUHandle,
    layout: MagnifierLayout,
    fill: readonly number[],
    width: number,
    height: number,
  ): void {
    const scene = handle.captureScene?.()
    if (!scene) return
    // After the capture: the handle now describes the continuation pass.
    this.ensurePipeline(handle)
    const { device } = handle
    const quad = this.quad
    if (!quad || !this.uniformBuffer) return
    if (!this.bindGroup || this.boundTexture !== scene) {
      this.bindGroup = device.createBindGroup({
        layout: quad.bindLayout,
        entries: [
          { binding: 0, resource: { buffer: this.uniformBuffer } },
          { binding: 1, resource: scene.createView() },
          { binding: 2, resource: quad.sampler },
        ],
      })
      this.boundTexture = scene
    }
    const u = this.uniforms
    const { lens } = layout
    u.set([width, height, scene.width, scene.height], 0)
    u.set([lens.x, lens.y, lens.width, lens.height], 4)
    u.set([layout.centerX, layout.centerY, layout.radius, layout.zoom], 8)
    u.set(fill.slice(0, 4), 12)
    device.queue.writeBuffer(this.uniformBuffer, 0, u)
    handle.pass.setPipeline(quad.pipeline)
    handle.pass.setBindGroup(0, this.bindGroup)
    handle.pass.draw(4)
  }

  destroy(): void {
    this.uniformBuffer?.destroy()
    this.device = null
    this.quad = null
    this.uniformBuffer = null
    this.bindGroup = null
    this.boundTexture = null
  }
}
