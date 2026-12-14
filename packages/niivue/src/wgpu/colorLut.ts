// The slide colour tables (NVSlide.displayColorLut) as WebGPU 3D textures and bind groups.
import { ColorLutCache } from '@/slide/colorLutCache'
import type { NVSlideColorLut } from '@/slide/NVSlide'

/** Bindings: 0 3D texture, 1 sampler (a slide colour table, see slide/colorLutShader.ts). */
export function colorLutLayout(device: GPUDevice): GPUBindGroupLayout {
  return device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { viewDimension: '3d' },
      },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    ],
  })
}

/** One 3D texture and bind group per slide colour table, uploaded on first use. */
export class ColorLutTexturesGPU {
  private readonly _cache = new ColorLutCache<{
    texture: GPUTexture
    group: GPUBindGroup
  }>()

  constructor(
    private readonly device: GPUDevice,
    private readonly layout: GPUBindGroupLayout,
    private readonly sampler: GPUSampler,
  ) {}

  group(lut: NVSlideColorLut): GPUBindGroup {
    // Evicted textures are left to GC (not destroyed) because an open pass this
    // frame may still reference them.
    const entry = this._cache.getOrCreate(lut, (l) => {
      const n = l.size
      const texture = this.device.createTexture({
        size: [n, n, n],
        dimension: '3d',
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      })
      this.device.queue.writeTexture(
        { texture },
        l.data as Uint8Array<ArrayBuffer>,
        { bytesPerRow: n * 4, rowsPerImage: n },
        [n, n, n],
      )
      const group = this.device.createBindGroup({
        layout: this.layout,
        entries: [
          { binding: 0, resource: texture.createView({ dimension: '3d' }) },
          { binding: 1, resource: this.sampler },
        ],
      })
      return { texture, group }
    })
    return (entry as { texture: GPUTexture; group: GPUBindGroup }).group
  }

  clear(): void {
    this._cache.clear(({ texture }) => texture.destroy())
  }
}
