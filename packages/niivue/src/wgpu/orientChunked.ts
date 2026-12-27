// Per-chunk upload + orient + gradient pipeline for tiled volumes (WebGPU).

import type { ByteLru } from '@/byteLru'
import type { NVImage } from '@/NVTypes'
import { isRgbaDatatype } from '@/view/NVRenderVolumeData'
import type {
  StreamChunk,
  StreamChunkUploader,
} from '@/volume/ChunkStreamRenderer'
import type { ChunkPlan } from '@/volume/chunking'
import {
  assembleChunkUploader,
  destroyVolumeChunks,
  prepareChunkUploadContext,
} from '@/volume/chunkUploaderBase'
import { IDENTITY_MTX, type ModulationTextureParams } from '@/volume/modulation'
import {
  type ColormapResources,
  createColormapResources,
  createModTexture,
  createOrientBindGroup,
  createOrientOutputTexture,
  dispatchCompute3D,
  ensureOrientPipeline,
  getTextureFormat,
  ORIENT_UNIFORM_SIZE,
  writeOrientUniforms,
} from './orient'
import * as wgpu from './wgpu'

export type VolumeChunkGPU = StreamChunk<GPUTexture>
export type ChunkUploaderGPU = StreamChunkUploader<VolumeChunkGPU>

function emptyGradientTextureGPU(device: GPUDevice): GPUTexture {
  return device.createTexture({
    size: [1, 1, 1],
    format: 'rgba8unorm',
    dimension: '3d',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
}

// Per-chunk modulation uniforms (offsets 112..180 of the orient struct): written
// right before each brick's dispatch on the same queue.
function writeChunkModulationUniforms(
  device: GPUDevice,
  uniformBuffer: GPUBuffer,
  mod: ModulationTextureParams,
): void {
  const ab = new ArrayBuffer(17 * 4)
  const dv = new DataView(ab)
  for (let i = 0; i < 16; i++) dv.setFloat32(i * 4, mod.mtx[i], true)
  dv.setFloat32(64, mod.mode, true)
  device.queue.writeBuffer(uniformBuffer, 112, ab)
}

interface OrientMachinery extends ColormapResources {
  format: GPUTextureFormat
  cached: ReturnType<typeof ensureOrientPipeline>
  uniformBuffer: GPUBuffer
  modTexture: GPUTexture
}

async function buildOrientMachinery(
  device: GPUDevice,
  nvimage: NVImage,
  dt: number,
  modulation: ModulationTextureParams | null,
): Promise<OrientMachinery> {
  const { format, pipelineType } = getTextureFormat(dt)
  const cached = ensureOrientPipeline(device, pipelineType)
  return wgpu.buildOwned(async (own) => {
    const uniformBuffer = own(
      device.createBuffer({
        size: ORIENT_UNIFORM_SIZE,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
    )
    writeOrientUniforms(
      device,
      uniformBuffer,
      nvimage,
      IDENTITY_MTX,
      0,
      null,
      false,
      false,
    )
    const cmap = await createColormapResources(device, nvimage)
    own(cmap.colormapTexture)
    if (cmap.hasNegativeColormap) own(cmap.negativeColormapTexture)
    const modTexture = createModTexture(device, modulation)
    return { format, cached, uniformBuffer, ...cmap, modTexture }
  })
}

export async function createChunkUploaderGPU(
  device: GPUDevice,
  nvimage: NVImage,
  plan: ChunkPlan,
  wantsGradient: () => boolean = () => true,
  decoded: ByteLru<string, Uint8Array> | null = null,
  modulation: ModulationTextureParams | null = null,
): Promise<ChunkUploaderGPU> {
  const dt = nvimage.hdr.datatypeCode
  const isRGBA = isRgbaDatatype(dt)
  const bytesPerVoxel = isRGBA
    ? dt === 128
      ? 3
      : 4
    : getTextureFormat(dt).bytesPerVoxel
  const ctx = prepareChunkUploadContext(
    nvimage,
    plan,
    device.limits.maxTextureDimension3D,
    'WebGPU',
    bytesPerVoxel,
    decoded,
    modulation,
  )
  const orient = isRGBA
    ? null
    : await buildOrientMachinery(device, nvimage, dt, ctx.modulation)
  return assembleChunkUploader(
    ctx,
    plan,
    wantsGradient,
    {
      uploadRgba: (rgba, desc) => {
        const tex = device.createTexture({
          size: desc.texDims,
          format: 'rgba8unorm',
          dimension: '3d',
          usage:
            GPUTextureUsage.TEXTURE_BINDING |
            GPUTextureUsage.COPY_DST |
            GPUTextureUsage.COPY_SRC,
        })
        device.queue.writeTexture(
          { texture: tex },
          rgba as Uint8Array<ArrayBuffer>,
          { bytesPerRow: desc.texDims[0] * 4, rowsPerImage: desc.texDims[1] },
          desc.texDims,
        )
        return tex
      },
      uploadScalar: (chunkBytes, desc, chunkMod) => {
        const om = orient as OrientMachinery
        const sourceTexture = device.createTexture({
          size: desc.texDims,
          format: om.format,
          dimension: '3d',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        })
        device.queue.writeTexture(
          { texture: sourceTexture },
          chunkBytes as Uint8Array<ArrayBuffer>,
          {
            bytesPerRow: desc.texDims[0] * bytesPerVoxel,
            rowsPerImage: desc.texDims[1],
          },
          desc.texDims,
        )
        const outputTexture = createOrientOutputTexture(device, desc.texDims)
        if (chunkMod) {
          writeChunkModulationUniforms(device, om.uniformBuffer, chunkMod)
        }
        const bindGroup = createOrientBindGroup(device, om.cached.layout, {
          uniformBuffer: om.uniformBuffer,
          sourceTexture,
          colormapTexture: om.colormapTexture,
          outputTexture,
          sampler: om.sampler,
          negativeColormapTexture: om.negativeColormapTexture,
          modTexture: om.modTexture,
        })
        dispatchCompute3D(device, om.cached.pipeline, bindGroup, desc.texDims)
        sourceTexture.destroy()
        return outputTexture
      },
      computeGradient: (tex) =>
        wgpu.volume2TextureGradientRGBASync(device, tex),
      emptyGradient: () => emptyGradientTextureGPU(device),
      dispose: () => {
        if (!orient) return
        orient.uniformBuffer.destroy()
        orient.colormapTexture.destroy()
        if (orient.hasNegativeColormap) orient.negativeColormapTexture.destroy()
        orient.modTexture.destroy()
      },
    },
    'orientChunked',
  )
}

/** Release all per-chunk GPU textures from a previous build. */
export function destroyVolumeChunksGPU(chunks: VolumeChunkGPU[] | null): void {
  destroyVolumeChunks(chunks, (tex) => tex.destroy())
}
