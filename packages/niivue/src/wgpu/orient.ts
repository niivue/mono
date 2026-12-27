import * as NVCmaps from '@/cmap/NVCmaps'
import type { NVImage, TypedVoxelArray } from '@/NVTypes'
import {
  type RGBATextureCache as BaseRGBATextureCache,
  buildOrientUniforms,
  dimensionsMatch,
  filterSupportedModulation,
  labelLutTexels,
  orientColormapKey,
  prepareRGBAData,
  prepareRGBATextureCacheBase,
} from '@/view/NVOrient'
import { isRgbaDatatype, rgbaOverlayMatrix } from '@/view/NVRenderVolumeData'
import { type ChunkPlan, chunkTexBox } from '@/volume/chunking'
import { IDENTITY_MTX, type ModulationTextureParams } from '@/volume/modulation'
import {
  chunkModulationParams,
  chunkOverlayMatrix,
} from '@/volume/orientChunked'
import { destroyBlend } from './blendOverlays'
import orientWGSL from './orient.wgsl?raw'
import * as wgpu from './wgpu'

// Uniform buffer: 13 vec4 = matrix(4) + params/negParams/flags(3) + modMtx(4) + modFlags(1) + isSmooth(1)
export const ORIENT_UNIFORM_SIZE = 13 * 16

function supportedModulation(
  device: GPUDevice,
  mod: ModulationTextureParams | null,
): ModulationTextureParams | null {
  return filterSupportedModulation(
    mod,
    device.limits.maxTextureDimension3D,
    'WebGPU',
  )
}

function safeUploadBytes(view: Uint8Array): Uint8Array<ArrayBuffer> {
  return (
    typeof SharedArrayBuffer !== 'undefined' &&
    view.buffer instanceof SharedArrayBuffer
      ? new Uint8Array(view)
      : view
  ) as Uint8Array<ArrayBuffer>
}

/** Create an r32float 3D modulation-weight texture, or a 1x1x1 placeholder. */
export function createModTexture(
  device: GPUDevice,
  mod: ModulationTextureParams | null,
): GPUTexture {
  const dims = modTextureDims(mod)
  const tex = device.createTexture({
    size: dims,
    format: 'r32float',
    dimension: '3d',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  try {
    writeModTexture(device, tex, mod)
  } catch (err) {
    tex.destroy()
    throw err
  }
  return tex
}

function modTextureDims(
  mod: ModulationTextureParams | null,
): [number, number, number] {
  return mod ? [mod.dims[0], mod.dims[1], mod.dims[2]] : [1, 1, 1]
}

/** Overwrite a texture made by createModTexture(mod) with mod's weights. */
function writeModTexture(
  device: GPUDevice,
  tex: GPUTexture,
  mod: ModulationTextureParams | null,
): void {
  const dims = modTextureDims(mod)
  const data = mod ? mod.weight : new Float32Array([1])
  device.queue.writeTexture(
    { texture: tex },
    data as Float32Array<ArrayBuffer>,
    { bytesPerRow: dims[0] * 4, rowsPerImage: dims[1] },
    dims,
  )
}

/** Whether `tex` (a mod texture) has the grid createModTexture(mod) would. */
function modTextureFits(
  tex: GPUTexture,
  mod: ModulationTextureParams | null,
): boolean {
  const [x, y, z] = modTextureDims(mod)
  return tex.width === x && tex.height === y && tex.depthOrArrayLayers === z
}

type PipelineCacheEntry = {
  pipeline: GPUComputePipeline
  layout: GPUBindGroupLayout
}
const _deviceCache = new WeakMap<
  GPUDevice,
  Record<string, PipelineCacheEntry>
>()

export function ensureOrientPipeline(
  device: GPUDevice,
  pipelineType: string,
): PipelineCacheEntry {
  let perDevice = _deviceCache.get(device)
  if (!perDevice) {
    perDevice = {}
    _deviceCache.set(device, perDevice)
  }
  if (perDevice[pipelineType]) {
    return perDevice[pipelineType]
  }
  let shaderSource = orientWGSL
  let sampleType: GPUTextureSampleType = 'uint'
  if (pipelineType === 'float' || pipelineType === 'rgba') {
    shaderSource = shaderSource.replaceAll('texture_3d<u32>', 'texture_3d<f32>')
    sampleType = 'unfilterable-float'
  } else if (pipelineType === 'sint') {
    shaderSource = shaderSource.replaceAll('texture_3d<u32>', 'texture_3d<i32>')
    sampleType = 'sint'
  }
  const module = device.createShaderModule({ code: shaderSource })
  const layout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type: 'uniform' },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: sampleType, viewDimension: '3d' },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        texture: { viewDimension: '2d' },
      },
      {
        binding: 3,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { format: 'rgba8unorm', viewDimension: '3d' },
      },
      {
        binding: 4,
        visibility: GPUShaderStage.COMPUTE,
        sampler: { type: 'filtering' },
      },
      {
        binding: 5,
        visibility: GPUShaderStage.COMPUTE,
        texture: { viewDimension: '2d' },
      },
      {
        binding: 6,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: 'unfilterable-float', viewDimension: '3d' },
      },
    ],
  })
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: {
      module,
      entryPoint: 'main',
      constants: { IS_RGBA: pipelineType === 'rgba' ? 1 : 0 },
    },
  })
  perDevice[pipelineType] = { pipeline, layout }
  return perDevice[pipelineType]
}

export type OrientTextureCache = {
  sourceTexture: GPUTexture
  outputTexture: GPUTexture
  uniformBuffer: GPUBuffer
  colormapTexture: GPUTexture
  negativeColormapTexture: GPUTexture
  sampler: GPUSampler
  bindGroup: GPUBindGroup
  dimsIn: number[]
  dimsOut: number[]
  datatypeCode: number
  frame4D: number
  colormapKey: string
  /** The source view, not its buffer: two volumes can share one buffer. */
  image: TypedVoxelArray
  /** `nvimage._dataVersion` the source texture was last uploaded from. */
  dataVersion: number
  pipelineType: string
  hasNegativeColormap: boolean
  modTexture: GPUTexture
  modKey: string
}

function createRGBATexture(
  device: GPUDevice,
  texDims: readonly number[],
): GPUTexture {
  return device.createTexture({
    size: [texDims[0], texDims[1], texDims[2]],
    format: 'rgba8unorm',
    dimension: '3d',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.COPY_SRC,
  })
}

function writeRGBATexture(
  device: GPUDevice,
  texture: GPUTexture,
  rgbaData: Uint8Array,
  texDims: readonly number[],
): void {
  device.queue.writeTexture(
    { texture },
    safeUploadBytes(rgbaData),
    { bytesPerRow: texDims[0] * 4, rowsPerImage: texDims[1] },
    [texDims[0], texDims[1], texDims[2]],
  )
}

function rgba2Texture(device: GPUDevice, nvimage: NVImage): GPUTexture {
  const { rgbaData, texDims } = prepareRGBAData(nvimage)
  const rgbaTexture = createRGBATexture(device, texDims)
  writeRGBATexture(device, rgbaTexture, rgbaData, texDims)
  return rgbaTexture
}

export type RGBATextureCache = BaseRGBATextureCache<GPUTexture>

export function prepareRGBATextureCache(
  device: GPUDevice,
  nvimage: NVImage,
  existing: RGBATextureCache | null,
): RGBATextureCache {
  return prepareRGBATextureCacheBase(
    nvimage,
    existing,
    (dims) => createRGBATexture(device, dims),
    (tex, data, dims) => writeRGBATexture(device, tex, data, dims),
    (tex) => tex.destroy(),
  )
}

export function destroyRGBATextureCache(cache: RGBATextureCache | null): void {
  cache?.texture.destroy()
}

type SourceTextureFormat = {
  format: GPUTextureFormat
  pipelineType: string
  bytesPerVoxel: number
}

const RGBA_TEXTURE_FORMAT: SourceTextureFormat = {
  format: 'rgba8unorm',
  pipelineType: 'rgba',
  bytesPerVoxel: 4,
}

export function getTextureFormat(dt: number): SourceTextureFormat {
  if (dt === 2)
    return { format: 'r8uint', pipelineType: 'uint', bytesPerVoxel: 1 }
  if (dt === 256)
    return { format: 'r8sint', pipelineType: 'sint', bytesPerVoxel: 1 }
  if (dt === 4)
    return { format: 'r16sint', pipelineType: 'sint', bytesPerVoxel: 2 }
  if (dt === 8)
    return { format: 'r32sint', pipelineType: 'sint', bytesPerVoxel: 4 }
  if (dt === 16 || dt === 32)
    return { format: 'r32float', pipelineType: 'float', bytesPerVoxel: 4 }
  if (dt === 512)
    return { format: 'r16uint', pipelineType: 'uint', bytesPerVoxel: 2 }
  if (dt === 768)
    return { format: 'r32uint', pipelineType: 'uint', bytesPerVoxel: 4 }
  throw new Error(`Unsupported NIfTI datatype ${dt}`)
}

export type ColormapResources = {
  colormapTexture: GPUTexture
  negativeColormapTexture: GPUTexture
  hasNegativeColormap: boolean
  sampler: GPUSampler
}

export async function createColormapResources(
  device: GPUDevice,
  nvimage: NVImage,
): Promise<ColormapResources> {
  const isLabelVol =
    nvimage.colormapLabel !== null && nvimage.colormapLabel !== undefined
  if (isLabelVol) {
    const labelLut = NVCmaps.shownLabelLut(nvimage)?.lut
    if (!labelLut) throw new Error('Label colormap LUT is undefined')
    const texels = labelLutTexels(labelLut)
    const colormapTexture = device.createTexture({
      size: [texels.width, texels.height, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    await wgpu.filledTexture(colormapTexture, () =>
      device.queue.writeTexture(
        { texture: colormapTexture },
        texels.data,
        { bytesPerRow: texels.width * 4, rowsPerImage: texels.height },
        [texels.width, texels.height],
      ),
    )
    return {
      colormapTexture,
      negativeColormapTexture: colormapTexture,
      hasNegativeColormap: false,
      sampler: device.createSampler({
        magFilter: 'nearest',
        minFilter: 'nearest',
      }),
    }
  }
  const colormapTexture = await wgpu.lutBytes2texture(
    device,
    NVCmaps.lutrgba8(nvimage.colormap, nvimage.isColormapInverted),
  )
  const hasNegativeColormap = !!(
    nvimage.colormapNegative && nvimage.colormapNegative.length > 0
  )
  let negativeColormapTexture = colormapTexture
  if (hasNegativeColormap)
    await wgpu.filledTexture(colormapTexture, async () => {
      negativeColormapTexture = await wgpu.lutBytes2texture(
        device,
        NVCmaps.lutrgba8(nvimage.colormapNegative, nvimage.isColormapInverted),
      )
    })
  return {
    colormapTexture,
    negativeColormapTexture,
    hasNegativeColormap,
    sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }),
  }
}

export function createOrientOutputTexture(
  device: GPUDevice,
  dims: readonly number[],
): GPUTexture {
  return device.createTexture({
    size: [dims[0], dims[1], dims[2]],
    format: 'rgba8unorm',
    dimension: '3d',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.COPY_SRC,
  })
}

export function createOrientBindGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  res: {
    uniformBuffer: GPUBuffer
    sourceTexture: GPUTexture
    colormapTexture: GPUTexture
    outputTexture: GPUTexture
    sampler: GPUSampler
    negativeColormapTexture: GPUTexture
    modTexture: GPUTexture
  },
): GPUBindGroup {
  return device.createBindGroup({
    layout,
    entries: [
      { binding: 0, resource: { buffer: res.uniformBuffer } },
      { binding: 1, resource: res.sourceTexture.createView() },
      { binding: 2, resource: res.colormapTexture.createView() },
      { binding: 3, resource: res.outputTexture.createView() },
      { binding: 4, resource: res.sampler },
      { binding: 5, resource: res.negativeColormapTexture.createView() },
      { binding: 6, resource: res.modTexture.createView() },
    ],
  })
}

export function dispatchCompute3D(
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  bindGroup: GPUBindGroup,
  dims: readonly number[],
): void {
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, bindGroup)
  pass.dispatchWorkgroups(
    Math.ceil(dims[0] / 8),
    Math.ceil(dims[1] / 8),
    Math.ceil(dims[2] / 4),
  )
  pass.end()
  device.queue.submit([encoder.finish()])
}

/**
 * `outline` false turns atlasOutline off: it probes neighbours in the source
 * texture, and a chunk's texture is a tile of the volume, so probes at a seam
 * would read the neighbouring chunk's edge and draw a spurious border.
 */
export function writeOrientUniforms(
  device: GPUDevice,
  uniformBuffer: GPUBuffer,
  nvimage: NVImage,
  mtx: Float32Array,
  overlayOpacity: number,
  mod: ModulationTextureParams | null = null,
  keepColormapAlpha = false,
  outline = true,
  isSmooth = false,
): void {
  const ab = new ArrayBuffer(ORIENT_UNIFORM_SIZE)
  const dv = new DataView(ab)
  for (let i = 0; i < 16; i++) dv.setFloat32(i * 4, mtx[i], true)
  const u = buildOrientUniforms(nvimage, overlayOpacity)
  dv.setFloat32(64, u.slope, true)
  dv.setFloat32(68, u.intercept, true)
  dv.setFloat32(72, u.calMin, true)
  dv.setFloat32(76, u.calMax, true)
  dv.setFloat32(80, u.mnNeg, true)
  dv.setFloat32(84, u.mxNeg, true)
  dv.setFloat32(88, u.isAlphaThreshold, true)
  dv.setFloat32(92, u.isColorbarFromZero, true)
  dv.setFloat32(96, u.overlayOpacity, true)
  dv.setFloat32(100, u.isLabel, true)
  dv.setFloat32(104, u.labelMin, true)
  dv.setFloat32(108, u.labelWidth, true)
  // modMtx (offset 112, 4 vec4s) + modFlags (offset 176)
  const modMtx = mod ? mod.mtx : IDENTITY_MTX
  for (let i = 0; i < 16; i++) dv.setFloat32(112 + i * 4, modMtx[i], true)
  dv.setFloat32(176, mod ? mod.mode : 0, true)
  dv.setFloat32(180, outline ? u.atlasOutline : 0, true)
  dv.setFloat32(
    184,
    keepColormapAlpha || nvimage.isColormapAlphaKept ? 1 : 0,
    true,
  )
  dv.setFloat32(188, u.offTableAlpha, true)
  dv.setFloat32(192, isSmooth ? 1 : 0, true)
  device.queue.writeBuffer(uniformBuffer, 0, ab)
}

export function destroyOrientTextureCache(
  cache: OrientTextureCache | null,
): void {
  if (!cache) return
  cache.sourceTexture.destroy()
  cache.outputTexture.destroy()
  cache.uniformBuffer.destroy()
  cache.colormapTexture.destroy()
  if (cache.hasNegativeColormap) cache.negativeColormapTexture.destroy()
  cache.modTexture.destroy()
}

/** Upload the current frame of `nvimage.img` into the orient source texture. */
function writeSourceTexture(
  device: GPUDevice,
  sourceTexture: GPUTexture,
  nvimage: NVImage,
  dimsIn: number[],
  bytesPerVoxel: number,
): void {
  if (!nvimage.img) throw new Error('overlay2Texture: missing image data')
  const frame4D = nvimage.frame4D ?? 0
  const frameByteOffset = frame4D * nvimage.nVox3D * bytesPerVoxel
  const frameByteLength = nvimage.nVox3D * bytesPerVoxel
  const imgView = new Uint8Array(
    nvimage.img.buffer,
    nvimage.img.byteOffset + frameByteOffset,
    frameByteLength,
  )
  device.queue.writeTexture(
    { texture: sourceTexture },
    safeUploadBytes(imgView),
    {
      bytesPerRow: Math.floor(dimsIn[0] * bytesPerVoxel),
      rowsPerImage: dimsIn[1],
    },
    dimsIn,
  )
}

export async function prepareOrientTextureCache(
  device: GPUDevice,
  nvimage: NVImage,
  nvimageTarget: NVImage,
  mtx: Float32Array,
  overlayOpacity = 1,
  existingCache: OrientTextureCache | null = null,
  mod: ModulationTextureParams | null = null,
  keepColormapAlpha = false,
  isSmooth = false,
): Promise<OrientTextureCache> {
  mod = supportedModulation(device, mod)
  if (!nvimage.dimsRAS || !nvimageTarget.dimsRAS)
    throw new Error('overlay2Texture: missing dimsRAS')
  if (!nvimage.img) throw new Error('overlay2Texture: missing image data')
  const { format, pipelineType, bytesPerVoxel } = getTextureFormat(
    nvimage.hdr.datatypeCode,
  )
  const dimsIn = [nvimage.dims[1], nvimage.dims[2], nvimage.dims[3]]
  const dimsOut = [
    nvimageTarget.dimsRAS[1],
    nvimageTarget.dimsRAS[2],
    nvimageTarget.dimsRAS[3],
  ]
  const frame4D = nvimage.frame4D ?? 0
  const colormapKey = orientColormapKey(nvimage)
  const modKey = mod ? mod.key : ''
  const canReuse =
    existingCache &&
    existingCache.datatypeCode === nvimage.hdr.datatypeCode &&
    existingCache.pipelineType === pipelineType &&
    existingCache.frame4D === frame4D &&
    existingCache.image === nvimage.img &&
    dimensionsMatch(existingCache.dimsIn, dimsIn) &&
    dimensionsMatch(existingCache.dimsOut, dimsOut) &&
    // A modulator edited in place keeps its grid: its weights are rewritten
    // below. A new grid needs a new texture and so a new bind group.
    (existingCache.modKey === modKey ||
      modTextureFits(existingCache.modTexture, mod))
  if (canReuse) {
    // Refresh colormap resources before checking dataVersion so any in-place
    // voxel edit landing during the await is still uploaded below.
    if (existingCache.colormapKey !== colormapKey) {
      const prevCmap = existingCache.colormapTexture
      const prevNeg = existingCache.hasNegativeColormap
        ? existingCache.negativeColormapTexture
        : null
      const cmap = await createColormapResources(device, nvimage)
      const cached = ensureOrientPipeline(device, pipelineType)
      existingCache.colormapTexture = cmap.colormapTexture
      existingCache.negativeColormapTexture = cmap.negativeColormapTexture
      existingCache.hasNegativeColormap = cmap.hasNegativeColormap
      existingCache.sampler = cmap.sampler
      existingCache.bindGroup = createOrientBindGroup(device, cached.layout, {
        uniformBuffer: existingCache.uniformBuffer,
        sourceTexture: existingCache.sourceTexture,
        outputTexture: existingCache.outputTexture,
        modTexture: existingCache.modTexture,
        ...cmap,
      })
      prevCmap.destroy()
      if (prevNeg) prevNeg.destroy()
      existingCache.colormapKey = colormapKey
    }
    // Same buffer, but the voxels may have been edited in place
    // (updateVolumeData): rewrite the source texture without reallocating it.
    const dataVersion = nvimage._dataVersion ?? 0
    if (existingCache.dataVersion !== dataVersion) {
      writeSourceTexture(
        device,
        existingCache.sourceTexture,
        nvimage,
        dimsIn,
        bytesPerVoxel,
      )
      existingCache.dataVersion = dataVersion
    }
    if (existingCache.modKey !== modKey) {
      writeModTexture(device, existingCache.modTexture, mod)
      existingCache.modKey = modKey
    }
    writeOrientUniforms(
      device,
      existingCache.uniformBuffer,
      nvimage,
      mtx,
      overlayOpacity,
      mod,
      keepColormapAlpha,
      true,
      isSmooth,
    )
    return existingCache
  }
  destroyOrientTextureCache(existingCache)
  const cached = ensureOrientPipeline(device, pipelineType)
  const uploadedImage = nvimage.img
  return wgpu.buildOwned(async (own) => {
    const sourceTexture = own(
      device.createTexture({
        size: dimsIn,
        format,
        dimension: '3d',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      }),
    )
    writeSourceTexture(device, sourceTexture, nvimage, dimsIn, bytesPerVoxel)
    // Record what was just uploaded NOW: the colormap uploads below await, and an
    // updateVolumeData landing in that gap bumps the version. Reading it after the
    // awaits would mark those newer voxels as uploaded when they are not.
    const uploadedVersion = nvimage._dataVersion ?? 0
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
      mtx,
      overlayOpacity,
      mod,
      keepColormapAlpha,
      true,
      isSmooth,
    )
    const modTexture = own(createModTexture(device, mod))
    const outputTexture = own(createOrientOutputTexture(device, dimsOut))
    const cmap = await createColormapResources(device, nvimage)
    const bindGroup = createOrientBindGroup(device, cached.layout, {
      uniformBuffer,
      sourceTexture,
      outputTexture,
      modTexture,
      ...cmap,
    })
    return {
      sourceTexture,
      outputTexture,
      uniformBuffer,
      ...cmap,
      bindGroup,
      dimsIn,
      dimsOut,
      datatypeCode: nvimage.hdr.datatypeCode,
      frame4D,
      colormapKey,
      image: uploadedImage,
      dataVersion: uploadedVersion,
      pipelineType,
      modTexture,
      modKey,
    }
  })
}

export function dispatchOrient(
  device: GPUDevice,
  cache: OrientTextureCache,
): void {
  const cached = ensureOrientPipeline(device, cache.pipelineType)
  dispatchCompute3D(device, cached.pipeline, cache.bindGroup, cache.dimsOut)
}

/**
 * Transform a scalar volume to an RGBA8 3D texture by applying a spatial
 * transformation matrix, calibration (slope/intercept), and colormap lookup.
 * Matches the WebGL2 gl/orientOverlay.ts implementation for identical results.
 */
export async function volume2Texture(
  device: GPUDevice,
  nvimage: NVImage,
  nvimageTarget: NVImage,
  mtx: Float32Array,
  overlayOpacity = 1,
  outDimsOverride?: readonly number[],
  mod: ModulationTextureParams | null = null,
  sharedModTexture: GPUTexture | null = null,
  keepColormapAlpha = false,
  isSmooth = false,
  shared?: { source: GPUTexture; cmap: ColormapResources },
): Promise<GPUTexture> {
  mod = supportedModulation(device, mod)
  if (!nvimage.dimsRAS || !nvimageTarget.dimsRAS) {
    throw new Error('overlay2Texture: missing dimsRAS')
  }
  if (!nvimage.img) {
    throw new Error('overlay2Texture: missing image data')
  }
  const dt = nvimage.hdr.datatypeCode
  let rgba: ReturnType<typeof prepareRGBAData> | undefined
  if (isRgbaDatatype(dt)) {
    const rgbaMtx = rgbaOverlayMatrix(nvimageTarget, nvimage)
    if (!rgbaMtx) return rgba2Texture(device, nvimage)
    rgba = prepareRGBAData(nvimage)
    mtx = rgbaMtx
  }
  const { format, pipelineType, bytesPerVoxel } = rgba
    ? RGBA_TEXTURE_FORMAT
    : getTextureFormat(dt)
  const dimsIn = rgba?.texDims ?? [
    nvimage.dims[1],
    nvimage.dims[2],
    nvimage.dims[3],
  ]
  const dimsOut = outDimsOverride
    ? [outDimsOverride[0], outDimsOverride[1], outDimsOverride[2]]
    : [
        nvimageTarget.dimsRAS[1],
        nvimageTarget.dimsRAS[2],
        nvimageTarget.dimsRAS[3],
      ]
  const cached = ensureOrientPipeline(device, pipelineType)
  const sourceTexture =
    shared?.source ??
    device.createTexture({
      size: dimsIn,
      format,
      dimension: '3d',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
  let uniformBuffer: GPUBuffer | undefined
  let modTexture = sharedModTexture
  let outputTexture: GPUTexture | undefined
  let cmap = shared?.cmap
  try {
    if (rgba) {
      writeRGBATexture(device, sourceTexture, rgba.rgbaData, dimsIn)
    } else if (!shared) {
      writeSourceTexture(device, sourceTexture, nvimage, dimsIn, bytesPerVoxel)
    }
    uniformBuffer = device.createBuffer({
      size: ORIENT_UNIFORM_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    modTexture ??= createModTexture(device, mod)
    outputTexture = createOrientOutputTexture(device, dimsOut)
    writeOrientUniforms(
      device,
      uniformBuffer,
      nvimage,
      mtx,
      overlayOpacity,
      mod,
      keepColormapAlpha,
      true,
      isSmooth,
    )
    cmap ??= await createColormapResources(device, nvimage)
    const bindGroup = createOrientBindGroup(device, cached.layout, {
      uniformBuffer,
      sourceTexture,
      outputTexture,
      modTexture,
      ...cmap,
    })
    dispatchCompute3D(device, cached.pipeline, bindGroup, dimsOut)
    // Shared chunk resources skip the wait: WebGPU defers destroy() until
    // submitted work using the resource completes.
    if (!shared) await device.queue.onSubmittedWorkDone()
    return outputTexture
  } catch (err) {
    outputTexture?.destroy()
    throw err
  } finally {
    if (!shared) {
      sourceTexture.destroy()
      cmap?.colormapTexture.destroy()
      if (cmap?.hasNegativeColormap) cmap.negativeColormapTexture.destroy()
    }
    if (!sharedModTexture) modTexture?.destroy()
    uniformBuffer?.destroy()
  }
}

/**
 * Build one RGBA8 overlay texture per chunk for a chunked oversized volume.
 *
 * Each chunk is oriented independently: the output texture is sized to the
 * chunk's `texDims` (halo included) and `volume2Texture` runs with the matrix
 * from `chunkOverlayMatrix`, which folds the chunk-local -> full-volume affine
 * lift into the overlay matrix. The per-chunk textures align 1:1 with the
 * volume chunks (shared ChunkPlan), so the renderer's per-chunk uniforms and
 * `chunkTexCoord` sample them seam-free. Returns one texture per `plan.chunks`.
 *
 * `mod` is the overlay's full-volume modulation (see `buildModulationParams`);
 * its matrix is re-targeted per chunk with `chunkModulationParams` so the
 * modulator is sampled at the same voxels the whole-volume path would use.
 */
export async function overlay2TextureChunked(
  device: GPUDevice,
  nvimage: NVImage,
  nvimageTarget: NVImage,
  mtx: Float32Array,
  plan: ChunkPlan,
  overlayOpacity = 1,
  mod: ModulationTextureParams | null = null,
  isSmooth = false,
): Promise<GPUTexture[]> {
  mod = supportedModulation(device, mod)
  const out: GPUTexture[] = []
  const dt = nvimage.hdr.datatypeCode
  const isRgba = dt === 2304 || dt === 128
  const sharedModTexture = mod ? createModTexture(device, mod) : null
  let source: GPUTexture | undefined
  let cmap: ColormapResources | undefined
  try {
    if (!isRgba && nvimage.img) {
      const { format, bytesPerVoxel } = getTextureFormat(dt)
      const dimsIn = [nvimage.dims[1], nvimage.dims[2], nvimage.dims[3]]
      source = device.createTexture({
        size: dimsIn,
        format,
        dimension: '3d',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      })
      writeSourceTexture(device, source, nvimage, dimsIn, bytesPerVoxel)
      cmap = await createColormapResources(device, nvimage)
    }
    const shared = source && cmap ? { source, cmap } : undefined
    for (const desc of plan.chunks) {
      const { scale, offset } = chunkTexBox(plan, desc)
      out.push(
        await volume2Texture(
          device,
          nvimage,
          nvimageTarget,
          chunkOverlayMatrix(mtx, scale, offset),
          overlayOpacity,
          desc.texDims,
          chunkModulationParams(mod, scale, offset),
          sharedModTexture,
          false,
          isSmooth,
          shared,
        ),
      )
    }
  } catch (err) {
    for (const tex of out) tex.destroy()
    throw err
  } finally {
    source?.destroy()
    if (cmap) {
      cmap.colormapTexture.destroy()
      if (cmap.hasNegativeColormap) cmap.negativeColormapTexture.destroy()
    }
    sharedModTexture?.destroy()
  }
  return out
}

const maskShaderCode = `
override CLEARS_COLOR: bool = false;
@group(0) @binding(0) var background: texture_3d<f32>;
@group(0) @binding(1) var overlayIn: texture_3d<f32>;
@group(0) @binding(2) var overlayOut: texture_storage_3d<rgba8unorm, write>;

@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let dims = textureDimensions(background, 0);
    if (gid.x >= dims.x || gid.y >= dims.y || gid.z >= dims.z) { return; }
    let coord = vec3i(gid);
    let bg = textureLoad(background, coord, 0);
    let ov = textureLoad(overlayIn, coord, 0);
    if (bg.a == 0.0) {
        textureStore(overlayOut, coord, vec4f(select(ov.rgb, vec3f(0.0), CLEARS_COLOR), 0.0));
    } else {
        textureStore(overlayOut, coord, ov);
    }
}
`

function ensureMaskPipeline(
  device: GPUDevice,
  clearsColor: boolean,
): PipelineCacheEntry {
  const key = clearsColor ? 'maskColor' : 'mask'
  let perDevice = _deviceCache.get(device)
  if (!perDevice) {
    perDevice = {}
    _deviceCache.set(device, perDevice)
  }
  const cached = perDevice[key]
  if (cached) return cached
  const module = device.createShaderModule({ code: maskShaderCode })
  const layout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.COMPUTE,
        texture: { viewDimension: '3d' },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        texture: { viewDimension: '3d' },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { format: 'rgba8unorm', viewDimension: '3d' },
      },
    ],
  })
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: {
      module,
      entryPoint: 'main',
      constants: { CLEARS_COLOR: clearsColor ? 1 : 0 },
    },
  })
  const entry = { pipeline, layout }
  perDevice[key] = entry
  return entry
}

/**
 * Mask overlay texture by background volume: zero out overlay alpha wherever
 * the background volume alpha is zero. Returns a new texture; the input is
 * left alone, since an orient or RGBA cache may own it and write to it again.
 * `clearsColor` also zeroes RGB, for a texture drawn without its alpha.
 */
export async function maskOverlayByBackground(
  device: GPUDevice,
  volumeTexture: GPUTexture,
  overlayTexture: GPUTexture,
  clearsColor = false,
): Promise<GPUTexture> {
  const dims = [
    overlayTexture.width,
    overlayTexture.height,
    overlayTexture.depthOrArrayLayers,
  ]
  const cached = ensureMaskPipeline(device, clearsColor)
  const outputTexture = createOrientOutputTexture(device, dims)
  return wgpu.filledTexture(outputTexture, () => {
    const bindGroup = device.createBindGroup({
      layout: cached.layout,
      entries: [
        { binding: 0, resource: volumeTexture.createView() },
        { binding: 1, resource: overlayTexture.createView() },
        { binding: 2, resource: outputTexture.createView() },
      ],
    })
    dispatchCompute3D(device, cached.pipeline, bindGroup, dims)
    return device.queue.onSubmittedWorkDone()
  })
}

export function destroy(device: GPUDevice): void {
  _deviceCache.delete(device)
  destroyBlend(device)
}
