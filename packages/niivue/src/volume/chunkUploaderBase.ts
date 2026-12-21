import type { ByteLru } from '@/byteLru'
import type { NVImage } from '@/NVTypes'
import { filterSupportedModulation } from '@/view/NVOrient'
import { isRgbaDatatype } from '@/view/NVRenderVolumeData'
import type { StreamChunk, StreamChunkUploader } from './ChunkStreamRenderer'
import { createChunkFetcher } from './chunkFetch'
import type { ChunkPlan, VolumeChunkDesc } from './chunking'
import { recordChunkPhase } from './chunkTiming'
import type { ModulationTextureParams } from './modulation'
import { chunkModulationForDesc, chunkRGBA } from './orientChunked'
import { rgbAlphaLut } from './utils'

export interface ChunkUploadContext {
  dt: number
  isRGBA: boolean
  /** Windowed alpha of a resident RGB24 volume; a streamed one is opaque. */
  rgbAlpha: Uint8Array | null
  modulation: ModulationTextureParams | null
  fetcher: ReturnType<typeof createChunkFetcher>
}

export interface ChunkUploadBackend<TTex> {
  uploadRgba(rgbaBytes: Uint8Array, desc: VolumeChunkDesc): Promise<TTex> | TTex
  uploadScalar(
    chunkBytes: Uint8Array,
    desc: VolumeChunkDesc,
    chunkMod: ModulationTextureParams | null,
  ): Promise<TTex> | TTex
  computeGradient(
    volumeTexture: TTex,
    desc: VolumeChunkDesc,
  ): Promise<TTex> | TTex
  emptyGradient(): TTex
  dispose?: () => void
}

/** Validate inputs, filter modulation, and build the chunk fetcher before GPU allocation. */
export function prepareChunkUploadContext(
  nvimage: NVImage,
  plan: ChunkPlan,
  maxTexture3D: number,
  backendName: string,
  bytesPerVoxel: number,
  decoded: ByteLru<number, Uint8Array> | null,
  modulation: ModulationTextureParams | null,
): ChunkUploadContext {
  const mod = filterSupportedModulation(modulation, maxTexture3D, backendName)
  if (!nvimage.dimsRAS) {
    throw new Error(`${backendName}: missing dimsRAS`)
  }
  if (!nvimage.img && !nvimage.chunkSource) {
    throw new Error(`${backendName}: missing image data`)
  }
  const dt = nvimage.hdr.datatypeCode
  const isRGBA = isRgbaDatatype(dt)
  const fetcher = createChunkFetcher(nvimage, plan, bytesPerVoxel, decoded)
  const rgbAlpha =
    dt === 128 && !nvimage.chunkSource
      ? rgbAlphaLut(nvimage.calMin, nvimage.calMax)
      : null
  return { dt, isRGBA, rgbAlpha, modulation: mod, fetcher }
}

export function assembleChunkUploader<TTex>(
  ctx: ChunkUploadContext,
  plan: ChunkPlan,
  wantsGradient: () => boolean,
  backend: ChunkUploadBackend<TTex>,
  label: string,
): StreamChunkUploader<StreamChunk<TTex>> {
  const { dt, isRGBA, rgbAlpha, modulation, fetcher } = ctx
  return {
    async uploadChunk(index: number): Promise<StreamChunk<TTex>> {
      const desc = plan.chunks[index]
      if (!desc) {
        throw new Error(`${label}: chunk index ${index} out of range`)
      }
      const chunkBytes = await fetcher.takeChunkBytes(index)
      const uploadStart = performance.now()
      const volumeTexture = isRGBA
        ? await backend.uploadRgba(chunkRGBA(chunkBytes, dt, rgbAlpha), desc)
        : await backend.uploadScalar(
            chunkBytes,
            desc,
            chunkModulationForDesc(modulation, desc, plan),
          )
      recordChunkPhase(
        'upload',
        performance.now() - uploadStart,
        chunkBytes.byteLength,
      )
      const hasGradient = wantsGradient()
      const gradStart = performance.now()
      const volumeGradientTexture = hasGradient
        ? await backend.computeGradient(volumeTexture, desc)
        : backend.emptyGradient()
      recordChunkPhase('gradient', performance.now() - gradStart)
      return { volumeTexture, volumeGradientTexture, desc, hasGradient }
    },
    prefetchChunk: fetcher.prefetchChunk,
    cancelChunk: fetcher.cancelChunk,
    dispose(): void {
      fetcher.abortAll()
      backend.dispose?.()
    },
  }
}

export function destroyVolumeChunks<TTex>(
  chunks: StreamChunk<TTex>[] | null,
  destroyTex: (tex: TTex) => void,
): void {
  if (!chunks) return
  for (const c of chunks) {
    destroyTex(c.volumeTexture)
    destroyTex(c.volumeGradientTexture)
  }
}
