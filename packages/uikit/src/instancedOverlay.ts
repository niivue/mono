// The rect and line overlays' shared body: a record list drawn every frame
// through an instanced renderer pair, on whichever backend is live.

import type { UIKitOverlayFrame, UIKitOverlayRenderer } from './hook'
import type { GlInstancedRenderer } from './render/glInstanced'
import type { WgpuInstancedRenderer } from './render/wgpuInstanced'

export class UIKitInstancedOverlay<T extends { data: Float32Array }>
  implements UIKitOverlayRenderer
{
  constructor(
    protected records: T[],
    private readonly gl: GlInstancedRenderer<T>,
    private readonly wgpu: WgpuInstancedRenderer<T>,
  ) {}

  drawOverlay(frame: UIKitOverlayFrame): void {
    if (this.records.length === 0) return
    const { handle, bounds } = frame
    if (handle.backend === 'webgl2') {
      this.gl.draw(handle.gl, this.records, bounds.width, bounds.height)
    } else {
      this.wgpu.draw(
        handle.device,
        handle.pass,
        handle.colorFormat,
        handle.sampleCount,
        handle.depthFormat,
        this.records,
        bounds.width,
        bounds.height,
      )
    }
  }

  /** Release GPU resources on both backends. */
  destroy(): void {
    this.gl.destroy()
    this.wgpu.destroy()
  }
}
