// Per-chunk upload + orient + gradient pipeline for tiled volumes (WebGL2).

import type { ByteLru } from '@/byteLru'
import type { NVImage } from '@/NVTypes'
import type {
  StreamChunk,
  StreamChunkUploader,
} from '@/volume/ChunkStreamRenderer'
import { bytesPerSourceVoxel } from '@/volume/chunkBudget'
import type { ChunkPlan } from '@/volume/chunking'
import {
  assembleChunkUploader,
  destroyVolumeChunks,
  prepareChunkUploadContext,
} from '@/volume/chunkUploaderBase'
import type { ModulationTextureParams } from '@/volume/modulation'
import { setTexParams } from './glUtil'
import * as gradient from './gradient'
import {
  createModTexture,
  orientChunkToTexture,
  rgba2TextureChunk,
} from './orientOverlay'

export type VolumeChunkGL = StreamChunk<WebGLTexture>
export type ChunkUploaderGL = StreamChunkUploader<VolumeChunkGL>

function emptyGradientTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture()
  if (!tex)
    throw new Error('orientChunkedGL: failed to allocate gradient texture')
  gl.bindTexture(gl.TEXTURE_3D, tex)
  setTexParams(gl, gl.TEXTURE_3D, gl.LINEAR)
  gl.texImage3D(
    gl.TEXTURE_3D,
    0,
    gl.RGBA8,
    1,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  )
  gl.bindTexture(gl.TEXTURE_3D, null)
  return tex
}

export function createChunkUploaderGL(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
  plan: ChunkPlan,
  wantsGradient: () => boolean = () => true,
  decoded: ByteLru<number, Uint8Array> | null = null,
  modulation: ModulationTextureParams | null = null,
): ChunkUploaderGL {
  const dt = nvimage.hdr.datatypeCode
  if (dt === 64) {
    throw new Error(
      'orientChunkedGL: float64 (64) is not supported for chunked volumes',
    )
  }
  const bytesPerVoxel = bytesPerSourceVoxel(dt)
  if (bytesPerVoxel === 0) {
    throw new Error(`orientChunkedGL: unsupported NIfTI datatype ${dt}`)
  }
  const ctx = prepareChunkUploadContext(
    nvimage,
    plan,
    gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number,
    'WebGL',
    bytesPerVoxel,
    decoded,
    modulation,
  )
  let modTexture: WebGLTexture | null = null
  const ensureModTexture = (): WebGLTexture | null => {
    if (!ctx.modulation) return null
    if (!modTexture) modTexture = createModTexture(gl, ctx.modulation)
    return modTexture
  }
  return assembleChunkUploader(
    ctx,
    plan,
    wantsGradient,
    {
      uploadRgba: (rgba, desc) => rgba2TextureChunk(gl, rgba, desc.texDims),
      uploadScalar: (bytes, desc, chunkMod) =>
        orientChunkToTexture(
          gl,
          bytes,
          dt,
          desc.texDims,
          nvimage,
          chunkMod,
          ensureModTexture(),
        ),
      computeGradient: (tex, desc) =>
        gradient.volume2TextureGradientRGBA(gl, tex, [
          desc.texDims[0],
          desc.texDims[1],
          desc.texDims[2],
        ]),
      emptyGradient: () => emptyGradientTexture(gl),
      dispose: () => {
        if (modTexture) {
          gl.deleteTexture(modTexture)
          modTexture = null
        }
      },
    },
    'orientChunkedGL',
  )
}

/** Release all per-chunk GPU textures from a previous build. */
export function destroyVolumeChunksGL(
  gl: WebGL2RenderingContext,
  chunks: VolumeChunkGL[] | null,
): void {
  destroyVolumeChunks(chunks, (tex) => gl.deleteTexture(tex))
}
