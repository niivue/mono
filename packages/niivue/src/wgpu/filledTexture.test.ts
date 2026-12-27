import { expect, test } from 'bun:test'
import type { NVImage } from '@/NVTypes'
import { createColormapResources, createModTexture } from '@/wgpu/orient'

Object.assign(globalThis, {
  GPUTextureUsage: { TEXTURE_BINDING: 1, COPY_DST: 2 },
})

/** A device whose texture write number `failAt` throws, counting live textures. */
function device(failAt: number) {
  let writes = 0
  const state = { live: 0 }
  const gpu = {
    limits: { maxTextureDimension3D: 2048 },
    createTexture: () => {
      state.live++
      return { destroy: () => state.live-- }
    },
    createSampler: () => ({}),
    queue: {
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
})
