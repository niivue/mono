// Shared WebGPU plumbing for uikit's renderers.

import { shared } from './shared'

/**
 * An overlay pipeline for the open pass: a 4-vertex triangle strip, alpha
 * "over" blending (or none, to replace the frame), no depth write or test, and
 * a depth-stencil state only when the pass has a depth attachment (the main
 * NiiVue view does; the slide viewer does not).
 */
export function overlayPipeline(
  device: GPUDevice,
  module: GPUShaderModule,
  bindLayout: GPUBindGroupLayout,
  colorFormat: GPUTextureFormat,
  sampleCount: number,
  depthFormat: GPUTextureFormat | undefined,
  blend = true,
): GPURenderPipeline {
  return device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [bindLayout] }),
    multisample: { count: sampleCount },
    vertex: { module, entryPoint: 'vertex_main' },
    fragment: {
      module,
      entryPoint: 'fragment_main',
      targets: [
        {
          format: colorFormat,
          ...(blend
            ? {
                blend: {
                  color: {
                    srcFactor: 'src-alpha',
                    dstFactor: 'one-minus-src-alpha',
                  },
                  alpha: {
                    srcFactor: 'one',
                    dstFactor: 'one-minus-src-alpha',
                  },
                },
              }
            : {}),
        },
      ],
    },
    ...(depthFormat
      ? {
          depthStencil: {
            depthWriteEnabled: false,
            depthCompare: 'always' as const,
            format: depthFormat,
          },
        }
      : {}),
    primitive: { topology: 'triangle-strip' },
  })
}

export interface TexturedQuadPipeline {
  bindLayout: GPUBindGroupLayout
  pipeline: GPURenderPipeline
  sampler: GPUSampler
}

const texturedQuads = new WeakMap<
  GPUDevice,
  Map<string, TexturedQuadPipeline>
>()

/**
 * The pipeline and linear sampler for one quad sampling a texture, shared per
 * device, shader and pass format: binding 0 is a uniform buffer seen by
 * `uniformStages`, 1 the texture, 2 the sampler.
 */
export function texturedQuadPipeline(
  device: GPUDevice,
  wgsl: string,
  uniformStages: GPUShaderStageFlags,
  colorFormat: GPUTextureFormat,
  sampleCount: number,
  depthFormat: GPUTextureFormat | undefined,
  blend = true,
): TexturedQuadPipeline {
  const key = `${wgsl}|${uniformStages}|${blend}|${colorFormat}|${sampleCount}|${depthFormat ?? 'none'}`
  return shared(texturedQuads, device, key, () => {
    const bindLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: uniformStages, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
      ],
    })
    const pipeline = overlayPipeline(
      device,
      device.createShaderModule({ code: wgsl }),
      bindLayout,
      colorFormat,
      sampleCount,
      depthFormat,
      blend,
    )
    const sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    })
    return { bindLayout, pipeline, sampler }
  })
}
