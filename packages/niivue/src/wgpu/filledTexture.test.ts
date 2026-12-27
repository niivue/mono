import { expect, test } from 'bun:test'
import type { NVImage } from '@/NVTypes'
import {
  createColormapResources,
  createModTexture,
  destroy,
  prepareOrientTextureCache,
} from '@/wgpu/orient'

Object.assign(globalThis, {
  GPUTextureUsage: { TEXTURE_BINDING: 1, COPY_DST: 2 },
  GPUBufferUsage: { UNIFORM: 1, COPY_DST: 2 },
  GPUShaderStage: { COMPUTE: 1 },
})

/** A device whose texture write number `failAt` throws, counting live resources. */
function device(failAt: number) {
  let writes = 0
  const state = { live: 0 }
  const create = () => {
    state.live++
    return { createView: () => ({}), destroy: () => state.live-- }
  }
  const gpu = {
    limits: { maxTextureDimension3D: 2048 },
    createTexture: create,
    createBuffer: create,
    createShaderModule: () => ({}),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipeline: () => ({}),
    createBindGroup: () => ({}),
    createSampler: () => ({}),
    queue: {
      writeBuffer: () => {},
      writeTexture: () => {
        if (++writes === failAt) throw new Error('write failed')
      },
      onSubmittedWorkDone: async () => {},
    },
  } as unknown as GPUDevice
  return { gpu, state }
}

test('a failed texture write leaves no texture behind', async () => {
  const mod = device(1)
  expect(() => createModTexture(mod.gpu, null)).toThrow('write failed')
  expect(mod.state.live).toBe(0)
  const vol = { colormap: 'gray', colormapNegative: 'winter' } as NVImage
  for (const failAt of [1, 2]) {
    const cmap = device(failAt)
    await expect(createColormapResources(cmap.gpu, vol)).rejects.toThrow()
    expect(cmap.state.live).toBe(0)
  }
  // Its source, modulation and two colormap writes, then none that fails.
  const img = new Uint8Array(8)
  const dims = [3, 2, 2, 2]
  const hdr = { datatypeCode: 2, scl_slope: 1, scl_inter: 0 }
  Object.assign(vol, { img, dims, dimsRAS: dims, nVox3D: 8, hdr })
  for (const failAt of [1, 2, 3, 4, 5]) {
    const { gpu, state } = device(failAt)
    const built = prepareOrientTextureCache(gpu, vol, vol, new Float32Array(16))
    if (failAt < 5) await expect(built).rejects.toThrow('write failed')
    else await built
    expect(state.live).toBe(failAt < 5 ? 0 : 6)
    destroy(gpu)
  }
})
