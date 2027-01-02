import type { ByteLru } from '@/byteLru'
import { log } from '@/logger'
import {
  invGamma,
  lodGammaExponent,
  lodOpacityScale,
  VOLUME_RENDER_MODE,
} from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import type { DrawingTextureBackend } from '@/view/NVDrawingStore'
import type { RGBATextureCache } from '@/view/NVOrient'
import {
  renderVariantConstants,
  renderVariantKey,
} from '@/view/NVRenderVariant'
import { chunkExplodedMatRAS } from '@/volume/ChunkExplode'
import type { RetiringChunk } from '@/volume/ChunkResidency'
import {
  DEFAULT_CHUNK_RESIDENCY_BYTES,
  MAX_CHUNKS_PER_TILE,
  type StreamEntry,
} from '@/volume/ChunkStreamRenderer'
import {
  type ChunkPlan,
  type ChunkSampleTransform,
  chunkSampleTransform,
  identityChunkSampleTransform,
  planSupportsCubic,
} from '@/volume/chunking'
import type { ModulationTextureParams } from '@/volume/modulation'
import {
  type SingleTexEntryBase,
  type Vec3f,
  VolumeRendererBase,
} from '@/volume/VolumeRendererBase'
import { blendOverlaysGPU } from './blendOverlays'
import { MAX_TILES, UNIFORM_ALIGNMENT } from './mesh'
import * as orient from './orient'
import {
  type ChunkUploaderGPU,
  createChunkUploaderGPU,
  destroyVolumeChunksGPU,
  type VolumeChunkGPU,
} from './orientChunked'
import renderFragment from './render.wgsl?raw'
import { volumeShaderPreamble } from './volumeShaderLib'
import * as wgpu from './wgpu'

/**
 * Maximum simultaneously-drawn tiles a single chunked volume may occupy. The
 * per-chunk uniform regions are sized MAX_CHUNK_TILES * MAX_CHUNKS_PER_TILE
 * (rather than MAX_TILES * MAX_CHUNKS_PER_TILE) — a chunked volume realistically
 * appears in the multiplanar ortho slices + render tile, not a large mosaic, so
 * a smaller tile factor keeps the buffer the same size while quadrupling the
 * chunk cap. A chunked draw at a tileIndex >= MAX_CHUNK_TILES is skipped (the
 * volume still streams in the tiles below the cap), mirroring the existing
 * tileIndex >= MAX_TILES skip for non-chunked draws.
 */
const MAX_CHUNK_TILES = 32

const wgpuDrawingBackend: DrawingTextureBackend<GPUDevice, GPUTexture> = {
  create(device, rgba, width, height, depth) {
    const tex = device.createTexture({
      size: [width, height, depth],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      dimension: '3d',
    })
    device.queue.writeTexture(
      { texture: tex },
      rgba as Uint8Array<ArrayBuffer>,
      { bytesPerRow: width * 4, rowsPerImage: height },
      [width, height, depth],
    )
    return tex
  },
  write(device, tex, rgba, width, height, depth) {
    device.queue.writeTexture(
      { texture: tex },
      rgba as Uint8Array<ArrayBuffer>,
      { bytesPerRow: width * 4, rowsPerImage: height },
      [width, height, depth],
    )
  },
  writeBox(device, tex, box) {
    const [sx, sy] = box.size
    device.queue.writeTexture(
      { texture: tex, origin: box.origin },
      box.bytes as Uint8Array<ArrayBuffer>,
      { bytesPerRow: sx * 4, rowsPerImage: sy },
      box.size,
    )
  },
  destroy(_device, tex) {
    tex.destroy()
  },
}

type SingleTexEntry = SingleTexEntryBase<GPUTexture>

/** Chunked (tiled) volume: one or more axes exceed maxTextureDimension3D. */
type ChunkedTexEntry = StreamEntry<VolumeChunkGPU, ChunkUploaderGPU> & {
  /** Per-chunk cached bind group; null until built or after invalidation. */
  bindGroups: (GPUBindGroup | null)[]
}

const renderParamsSize = 512
const alignedRenderSize =
  Math.ceil(renderParamsSize / UNIFORM_ALIGNMENT) * UNIFORM_ALIGNMENT
const CHUNK_PARAMS_BASE = MAX_TILES * alignedRenderSize
const CHUNK_BANK_SLOTS = MAX_CHUNK_TILES * MAX_CHUNKS_PER_TILE
const OVERLAY_CHUNK_PARAMS_BASE =
  CHUNK_PARAMS_BASE + CHUNK_BANK_SLOTS * alignedRenderSize
const FLOOR_CHUNK_PARAMS_BASE =
  CHUNK_PARAMS_BASE + 2 * CHUNK_BANK_SLOTS * alignedRenderSize

export class VolumeRenderer extends VolumeRendererBase<
  GPUDevice,
  GPUTexture,
  VolumeChunkGPU,
  ChunkUploaderGPU,
  ChunkedTexEntry,
  SingleTexEntry,
  orient.OrientTextureCache
> {
  // WebGPU clip space has z in [0, w]; chunksInFrustum culls against that
  // near plane.
  protected readonly clipSpaceZeroToOne = true
  protected override readonly _limitName = 'maxTextureDimension3D'
  protected override readonly _backendLabel = 'WebGPU'
  pipeline: GPURenderPipeline | null = null
  pipelineChunked: GPURenderPipeline | null = null
  pipelineChunkedMip: GPURenderPipeline | null = null
  bindLayout: GPUBindGroupLayout | null = null
  bindGroup: GPUBindGroup | null = null
  placeholderLut2D: GPUTexture | null = null
  sampler: GPUSampler | null = null
  samplerNearest: GPUSampler | null = null
  paramsBuffer: GPUBuffer | null = null
  vertexBuffer: GPUBuffer | null = null
  indexBuffer: GPUBuffer | null = null
  depthFormat: GPUTextureFormat = 'depth24plus'
  private _device: GPUDevice | null = null
  private _bindTexVol: GPUTexture | null = null
  private _bindTexGrad: GPUTexture | null = null
  private _bindTexMatcap: GPUTexture | null = null
  private _variantPipelines = new Map<number, GPURenderPipeline | null>()
  private _pipelineDesc:
    | ((constants: Record<string, number>) => GPURenderPipelineDescriptor)
    | null = null
  private _bindTexOverlay: GPUTexture | null = null
  private _bindTexPaqd: GPUTexture | null = null
  private _bindTexDraw: GPUTexture | null = null
  private _bindTexLut: GPUTexture | null = null
  private _bindGroupCache: Map<string, GPUBindGroup> = new Map()
  private _activeVolKey: string | null = null
  private _floorBindGroup: GPUBindGroup | null = null
  private _floorWholeBindGroup: {
    key: (GPUTexture | null)[]
    group: GPUBindGroup
  } | null = null
  private _retiringBindGroups = new WeakMap<VolumeChunkGPU, GPUBindGroup>()
  private _bindGroupSharedKey: {
    matcap: GPUTexture | null
    overlay: GPUTexture | null
    paqd: GPUTexture | null
    draw: GPUTexture | null
    lut: GPUTexture | null
  } = { matcap: null, overlay: null, paqd: null, draw: null, lut: null }

  constructor(defaultMatcap = '') {
    super(wgpuDrawingBackend, defaultMatcap)
  }

  async init(
    device: GPUDevice,
    format: GPUTextureFormat,
    msaaCount: number,
    maxTextureDimension3D: number,
    chunkResidencyBytes: number = DEFAULT_CHUNK_RESIDENCY_BYTES,
    depthFormat: GPUTextureFormat = 'depth24plus',
  ): Promise<void> {
    this._device = device
    this.depthFormat = depthFormat
    if (this.isReady) return

    this.maxTextureDimension3D = maxTextureDimension3D
    this._chunkResidencyBytes = chunkResidencyBytes

    // Create samplers
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    })
    this.samplerNearest = device.createSampler({
      magFilter: 'nearest',
      minFilter: 'nearest',
    })

    // Create vertex buffer for cube
    this.vertexBuffer = device.createBuffer({
      size: this.cube.vertices.length * 4,
      usage: GPUBufferUsage.VERTEX,
      mappedAtCreation: true,
    })
    new Float32Array(this.vertexBuffer.getMappedRange()).set(this.cube.vertices)
    this.vertexBuffer.unmap()

    // Create index buffer for cube
    this.indexBuffer = device.createBuffer({
      size: this.cube.indices.length * 2,
      usage: GPUBufferUsage.INDEX,
      mappedAtCreation: true,
    })
    new Uint16Array(this.indexBuffer.getMappedRange()).set(this.cube.indices)
    this.indexBuffer.unmap()

    // Create uniform buffer. Layout (each region alignedRenderSize per slot):
    //   [0, MAX_TILES)                          — one non-chunked draw per tile
    //   base chunk region: CHUNK_BANK_SLOTS slots (base cubes)
    //   overlay chunk region: CHUNK_BANK_SLOTS slots (independent hi-res overlay
    //     cubes — its own region so overlay cube uniforms never collide with
    //     base cube uniforms within a frame).
    //   floor chunk region: CHUNK_BANK_SLOTS slots (coarse-floor cubes — its own
    //     region so a mid-fade chunk can draw its floor cube and its fine cube in
    //     the same frame without uniform collision).
    // where CHUNK_BANK_SLOTS = MAX_CHUNK_TILES * MAX_CHUNKS_PER_TILE.
    // base tile i, chunk j  uses CHUNK_PARAMS_BASE   + (i*MAX_CHUNKS_PER_TILE+j)
    // overlay tile i, chunk j uses OVERLAY_CHUNK_PARAMS_BASE + (i*MAX_...+j)
    // floor tile i, chunk j uses FLOOR_CHUNK_PARAMS_BASE + (i*MAX_...+j)
    this.paramsBuffer = device.createBuffer({
      size: alignedRenderSize * (MAX_TILES + 3 * CHUNK_BANK_SLOTS),
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })

    // Create placeholder 2x2x2 RGBA overlay texture (all zeros - transparent black)
    this.placeholderOverlay = device.createTexture({
      size: [2, 2, 2],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      dimension: '3d',
    })

    // Create placeholder 1x1 2D texture for PAQD LUT (transparent)
    this.placeholderLut2D = device.createTexture({
      size: [1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })

    this.matcapTexture = null

    // Create bind group layout
    this.bindLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
          buffer: {
            type: 'uniform',
            hasDynamicOffset: true,
            minBindingSize: renderParamsSize,
          },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.FRAGMENT | GPUShaderStage.VERTEX,
          texture: { viewDimension: '3d' },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { viewDimension: '2d' },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: 'filtering' },
        },
        {
          binding: 4,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { viewDimension: '3d' },
        },
        {
          binding: 5,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { viewDimension: '3d' },
        },
        {
          binding: 6,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { viewDimension: '3d' },
        },
        {
          binding: 7,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { viewDimension: '3d' },
        },
        {
          binding: 8,
          visibility: GPUShaderStage.FRAGMENT,
          sampler: { type: 'non-filtering' },
        },
        {
          binding: 9,
          visibility: GPUShaderStage.FRAGMENT,
          texture: { viewDimension: '2d' },
        },
      ],
    })

    // Create render pipeline
    const shaderModule = device.createShaderModule({
      code: volumeShaderPreamble + renderFragment,
    })
    const layout = device.createPipelineLayout({
      bindGroupLayouts: [this.bindLayout],
    })
    this._pipelineDesc = (constants) => ({
      layout,
      multisample: { count: msaaCount },
      vertex: {
        module: shaderModule,
        entryPoint: 'vertex_main',
        buffers: [
          {
            arrayStride: 12,
            attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }],
          },
        ],
      },
      fragment: {
        module: shaderModule,
        entryPoint: 'fragment_main',
        constants,
        targets: [
          {
            format: format,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            },
          },
        ],
      },
      depthStencil: {
        depthWriteEnabled: true,
        depthCompare: 'less',
        format: this.depthFormat,
      },
      primitive: {
        topology: 'triangle-strip',
        stripIndexFormat: 'uint16',
        cullMode: 'back',
      },
    })
    this._variantPipelines = new Map()
    // Shader defaults are the generic variant.
    this.pipeline = device.createRenderPipeline(this._pipelineDesc({}))

    const chunkedBindLayout = this.bindLayout
    const chunkedPipeline = (blend: GPUBlendState): GPURenderPipeline =>
      device.createRenderPipeline({
        layout: device.createPipelineLayout({
          bindGroupLayouts: [chunkedBindLayout],
        }),
        multisample: { count: msaaCount },
        vertex: {
          module: shaderModule,
          entryPoint: 'vertex_main',
          buffers: [
            {
              arrayStride: 12,
              attributes: [
                { format: 'float32x3', offset: 0, shaderLocation: 0 },
              ],
            },
          ],
        },
        fragment: {
          module: shaderModule,
          entryPoint: 'fragment_main',
          targets: [{ format: format, blend }],
        },
        // depthCompare 'always' (vs 'less' above): the per-chunk cube draws
        // composite back-to-front with OVER blending and must not depth-test
        // against each other, or a chunk behind an already-drawn chunk is
        // rejected and its contribution is lost.
        depthStencil: {
          depthWriteEnabled: true,
          depthCompare: 'always',
          format: this.depthFormat,
        },
        primitive: {
          topology: 'triangle-strip',
          stripIndexFormat: 'uint16',
          cullMode: 'back',
        },
      })
    this.pipelineChunked = chunkedPipeline({
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    })
    // MIP chunk draws merge by component-wise max (see the pipelineChunkedMip
    // field doc). WebGPU requires 'one' blend factors with the max operation.
    this.pipelineChunkedMip = chunkedPipeline({
      color: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
      alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
    })

    this.isReady = true
  }

  protected _ctx(): GPUDevice | null {
    return this._device
  }

  protected _deviceMax3D(device: GPUDevice): number {
    return device.limits.maxTextureDimension3D
  }

  protected _deleteTexture(_device: GPUDevice, tex: GPUTexture | null): void {
    tex?.destroy()
  }

  protected _orientOneShot(
    device: GPUDevice,
    vol: NVImage,
    target: NVImage,
    mtx: Float32Array,
    overlayOpacity: number,
    outDims?: readonly number[],
    mod: ModulationTextureParams | null = null,
    sharedModTex: GPUTexture | null = null,
    keepColormapAlpha = false,
    isSmooth = false,
  ): Promise<GPUTexture> {
    return orient.volume2Texture(
      device,
      vol,
      target,
      mtx,
      overlayOpacity,
      outDims,
      mod,
      sharedModTex,
      keepColormapAlpha,
      isSmooth,
    )
  }

  protected _orientOverlayChunked(
    device: GPUDevice,
    vol: NVImage,
    baseVol: NVImage,
    mtx: Float32Array,
    plan: ChunkPlan,
    opacity: number,
    mod: ModulationTextureParams | null,
    isSmooth: boolean,
  ): Promise<GPUTexture[]> {
    return orient.overlay2TextureChunked(
      device,
      vol,
      baseVol,
      mtx,
      plan,
      opacity,
      mod,
      isSmooth,
    )
  }

  protected async _prepareOrientCache(
    device: GPUDevice,
    vol: NVImage,
    target: NVImage,
    mtx: Float32Array,
    overlayOpacity: number,
    existing: orient.OrientTextureCache | null,
    mod: ModulationTextureParams | null,
    keepColormapAlpha = false,
    isSmooth = false,
  ): Promise<orient.OrientTextureCache> {
    const cache = await orient.prepareOrientTextureCache(
      device,
      vol,
      target,
      mtx,
      overlayOpacity,
      existing,
      mod,
      keepColormapAlpha,
      isSmooth,
    )
    orient.dispatchOrient(device, cache)
    return cache
  }

  protected _destroyOrientCache(
    _device: GPUDevice,
    cache: orient.OrientTextureCache | null,
  ): void {
    orient.destroyOrientTextureCache(cache)
  }

  protected _prepareRgbaCache(
    device: GPUDevice,
    vol: NVImage,
    existing: RGBATextureCache<GPUTexture> | null,
  ): RGBATextureCache<GPUTexture> {
    return orient.prepareRGBATextureCache(device, vol, existing)
  }

  protected _destroyRgbaCache(
    _device: GPUDevice,
    cache: RGBATextureCache<GPUTexture> | null,
  ): void {
    orient.destroyRGBATextureCache(cache)
  }

  protected _buildGradient(
    device: GPUDevice,
    tex: GPUTexture,
    _dims: Vec3f,
  ): Promise<GPUTexture> {
    return wgpu.volume2TextureGradientRGBA(device, tex)
  }

  protected _buildGradientSync(
    device: GPUDevice,
    tex: GPUTexture,
    _dims: Vec3f,
  ): GPUTexture {
    return wgpu.volume2TextureGradientRGBASync(device, tex)
  }

  protected _loadMatcapTex(
    device: GPUDevice,
    url: string,
  ): Promise<GPUTexture> {
    return wgpu.bitmap2textureOrFallback(device, url)
  }

  protected async _onMatcapUpdated(device: GPUDevice): Promise<void> {
    await device.queue.onSubmittedWorkDone()
  }

  protected _blendOverlays(
    device: GPUDevice,
    textures: GPUTexture[],
    dims: number[],
    alpha: number,
    color: number,
    weights?: number[],
    colorWeights?: number[],
  ): Promise<GPUTexture> {
    return blendOverlaysGPU(
      device,
      textures,
      dims,
      alpha,
      color,
      weights,
      colorWeights,
    )
  }

  protected _createModTex(
    device: GPUDevice,
    mod: ModulationTextureParams,
  ): GPUTexture {
    return orient.createModTexture(device, mod)
  }

  protected _uploadPaqdVolume(
    device: GPUDevice,
    paqdData: Uint8Array,
    dims: number[],
  ): GPUTexture {
    const tex = device.createTexture({
      size: dims,
      format: 'rgba8unorm',
      dimension: '3d',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    device.queue.writeTexture(
      { texture: tex },
      paqdData.buffer as ArrayBuffer,
      { bytesPerRow: dims[0] * 4, rowsPerImage: dims[1] },
      dims,
    )
    return tex
  }

  protected _uploadPaqdChunk(
    device: GPUDevice,
    bytes: Uint8Array,
    dims: readonly [number, number, number],
  ): GPUTexture {
    return wgpuDrawingBackend.create(
      device,
      bytes,
      dims[0],
      dims[1],
      dims[2],
    ) as GPUTexture
  }

  protected _uploadPaqdLut(device: GPUDevice, lut256: Uint8Array): GPUTexture {
    const tex = device.createTexture({
      size: [256, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    device.queue.writeTexture(
      { texture: tex },
      lut256.buffer as ArrayBuffer,
      { bytesPerRow: 256 * 4, rowsPerImage: 1 },
      [256, 1],
    )
    return tex
  }

  protected _createChunkedEntry(
    base: StreamEntry<VolumeChunkGPU, ChunkUploaderGPU>,
    plan: ChunkPlan,
  ): ChunkedTexEntry {
    return { ...base, bindGroups: plan.chunks.map(() => null) }
  }

  protected _destroyChunk(_device: GPUDevice, chunk: VolumeChunkGPU): void {
    destroyVolumeChunksGPU([chunk])
  }

  protected _newChunkUploader(
    device: GPUDevice,
    vol: NVImage,
    plan: ChunkPlan,
    decoded: ByteLru<string, Uint8Array>,
    modulation: ModulationTextureParams | null,
  ): Promise<ChunkUploaderGPU> {
    return createChunkUploaderGPU(
      device,
      vol,
      plan,
      () => this._needsGradient(vol),
      decoded,
      modulation,
    )
  }

  protected override async _uploadsDone(): Promise<void> {
    await this._device?.queue.onSubmittedWorkDone()
  }

  protected _resetChunkBindings(entry: ChunkedTexEntry): void {
    entry.bindGroups = entry.plan.chunks.map(() => null)
  }

  protected _invalidateBaseChunkBinding(chunkIndex: number): void {
    const base = this._activeChunked
    if (base) base.bindGroups[chunkIndex] = null
  }

  protected _onChunkEvicted(
    entry: ChunkedTexEntry,
    ci: number,
    onResidencyChange?: (chunkIndex: number) => void,
  ): void {
    entry.bindGroups[ci] = null
    onResidencyChange?.(ci)
  }

  protected _onStackFuseInvalidated(chunkIndex: number): void {
    const base = this._activeChunked
    if (base) base.bindGroups[chunkIndex] = null
  }

  protected _onFloorCleared(): void {
    this._floorBindGroup = null
  }

  protected _onActiveChunkedBound(cacheKey: string): void {
    this._activeVolKey = cacheKey || null
    this.bindGroup = null
  }

  protected _onActiveSingleBound(cacheKey: string | null): void {
    this._activeVolKey = cacheKey
  }

  protected _isCurrentVolumeCacheOwned(): boolean {
    return this._activeVolKey !== null
  }

  protected _onBindCachedEntry(
    cacheKey: string,
    entry: ChunkedTexEntry | SingleTexEntry,
  ): void {
    this._activeVolKey = cacheKey
    if (entry.kind === 'chunked') {
      this.bindGroup = null
      return
    }
    const cached = this._bindGroupCache.get(cacheKey)
    if (cached) {
      this.bindGroup = cached
      this._bindTexVol = entry.volumeTexture
      this._bindTexGrad = entry.volumeGradientTexture || this.placeholderOverlay
    }
  }

  protected _onSingleGradientBuilt(key: string): void {
    this._bindGroupCache.delete(key)
  }

  protected _onEvictCacheKey(key: string): void {
    this._bindGroupCache.delete(key)
  }

  protected _invalidateBindGroupCache(): void {
    this._bindGroupCache.clear()
    this._floorBindGroup = null
    this._floorWholeBindGroup = null
    this._retiringBindGroups = new WeakMap()
    for (const entry of this._texCache.values()) {
      if (entry.kind === 'chunked') {
        for (let i = 0; i < entry.bindGroups.length; i++) {
          entry.bindGroups[i] = null
        }
      }
    }
  }

  /**
   * Clip the overlay to the background's non-transparent voxels
   * (isBackgroundMasking), leaving cached orient/RGBA textures intact.
   */
  async maskOverlayByBackground(device: GPUDevice): Promise<void> {
    if (!this.volumeTexture) return
    const background = this.volumeTexture
    const mask = orient.maskOverlayByBackground
    const masked =
      this.overlayTexture &&
      (await mask(device, background, this.overlayTexture))
    let linear: GPUTexture | null = null
    try {
      if (this._linearOverlayTexture)
        linear = await mask(
          device,
          background,
          this._linearOverlayTexture,
          true,
        )
    } catch (err) {
      masked?.destroy()
      throw err
    }
    this._deleteNonCachedOverlayTexture(device)
    this.overlayTexture = masked
    this._linearOverlayTexture = linear
  }

  updateBindGroup(device: GPUDevice): void {
    if (
      !this.isReady ||
      !this.bindLayout ||
      !this.paramsBuffer ||
      !this.sampler ||
      !this.samplerNearest
    )
      return
    if (
      !this.matcapTexture ||
      !this.placeholderOverlay ||
      !this.placeholderLut2D
    )
      return

    const overlayTex = this.overlayTexture || this.placeholderOverlay
    const paqdTex = this.paqdTexture || this.placeholderOverlay
    const drawTex = this.drawingTexture || this.placeholderOverlay
    const paqdLutTex = this.paqdLutTexture || this.placeholderLut2D

    // If any shared (non-volume) texture changed since the cache was
    // populated, drop the per-volume bind group cache — its entries
    // reference stale views. This must run for chunked entries too so
    // their per-chunk bind groups get invalidated.
    const shared = this._bindGroupSharedKey
    if (
      shared.matcap !== this.matcapTexture ||
      shared.overlay !== overlayTex ||
      shared.paqd !== paqdTex ||
      shared.draw !== drawTex ||
      shared.lut !== paqdLutTex
    ) {
      this._invalidateBindGroupCache()
      this._bindGroupSharedKey = {
        matcap: this.matcapTexture,
        overlay: overlayTex,
        paqd: paqdTex,
        draw: drawTex,
        lut: paqdLutTex,
      }
    }

    // Chunked volumes build one bind group per chunk inside draw(); there is
    // no single volume bind group to maintain here.
    if (this._activeChunked) return

    // Only the volume texture is required. volumeGradientTexture is legitimately
    // null on an unlit volume (the gradient pass is skipped at upload), and the
    // shader's needsGradient branch is false in exactly that case, so the
    // placeholder bound at binding 4 is never sampled.
    if (!this.volumeTexture) return
    const gradTex = this.volumeGradientTexture || this.placeholderOverlay

    if (
      this.bindGroup &&
      this._bindTexVol === this.volumeTexture &&
      this._bindTexGrad === gradTex &&
      this._bindTexMatcap === this.matcapTexture &&
      this._bindTexOverlay === overlayTex &&
      this._bindTexPaqd === paqdTex &&
      this._bindTexDraw === drawTex &&
      this._bindTexLut === paqdLutTex
    ) {
      return
    }

    this.bindGroup = device.createBindGroup({
      layout: this.bindLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.paramsBuffer, size: renderParamsSize },
        },
        { binding: 1, resource: this.volumeTexture.createView() },
        { binding: 2, resource: this.matcapTexture.createView() },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: gradTex.createView() },
        { binding: 5, resource: overlayTex.createView() },
        { binding: 6, resource: paqdTex.createView() },
        { binding: 7, resource: drawTex.createView() },
        { binding: 8, resource: this.samplerNearest },
        { binding: 9, resource: paqdLutTex.createView() },
      ],
    })
    this._bindTexVol = this.volumeTexture
    this._bindTexGrad = gradTex
    this._bindTexMatcap = this.matcapTexture
    this._bindTexOverlay = overlayTex
    this._bindTexPaqd = paqdTex
    this._bindTexDraw = drawTex
    this._bindTexLut = paqdLutTex
    if (this._activeVolKey) {
      this._bindGroupCache.set(this._activeVolKey, this.bindGroup)
    }
  }

  draw(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    tileIndex: number,
    mvpMatrix: Float32Array | number[],
    normalMatrix: Float32Array | number[],
    matRAS: Float32Array | number[],
    volScale: Float32Array | number[],
    rayDir: Float32Array | number[],
    gradientAmount: number,
    volumeCount: number,
    clipPlaneColor: number[],
    clipPlanes: number[],
    isClipCutaway = false,
    paqdUniforms: readonly number[] = [0, 0, 0, 0],
    earlyTermination = 0.95,
    backOpacity = 1,
  ): void {
    if (
      !this.isReady ||
      !this.pipeline ||
      !this.paramsBuffer ||
      !this.vertexBuffer ||
      !this.indexBuffer
    )
      return

    if (this._activeChunked) {
      this._drawChunked(
        device,
        pass,
        tileIndex,
        mvpMatrix,
        normalMatrix,
        matRAS,
        volScale,
        rayDir,
        gradientAmount,
        volumeCount,
        clipPlaneColor,
        clipPlanes,
        isClipCutaway,
        paqdUniforms,
        earlyTermination,
        backOpacity,
      )
      return
    }

    if (!this.bindGroup || !this.volumeTexture) return

    const renderOffset = Math.trunc(tileIndex * alignedRenderSize)
    if (!Number.isFinite(renderOffset)) return

    // Non-chunked: pass-through (identity) tiled-volume uniforms so the cube
    // renders as its own [0,1] tex space exactly as before.
    this._writeRenderParams(
      device,
      this.paramsBuffer,
      renderOffset,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale,
      rayDir,
      gradientAmount,
      volumeCount,
      isClipCutaway,
      paqdUniforms,
      earlyTermination,
      clipPlaneColor,
      clipPlanes,
      identityChunkSampleTransform([
        this.volumeTexture.width,
        this.volumeTexture.height,
        this.volumeTexture.depthOrArrayLayers,
      ]),
      // Not an overlay layer, never cross-faded, and carrying the base
      // volume's own opacity.
      0,
      1,
      backOpacity,
    )

    // With an overlay, PAQD or drawing layer in the ray march, specialization
    // measured slower on Metal (up to +40%), so those draws stay generic.
    // SLICES has no march loops to specialize away: exempting it measured
    // 0.66 vs 0.72 ms/frame with three overlays, which is below the bench's
    // trustworthy floor, so it stays on the same rule as the rest.
    const hasLayer =
      this._bindTexOverlay !== this.placeholderOverlay ||
      this._bindTexPaqd !== this.placeholderOverlay ||
      this._bindTexDraw !== this.placeholderOverlay
    const variant = hasLayer
      ? null
      : this._variantPipeline(
          device,
          renderVariantKey({
            clipPlanes,
            isClipCutaway,
            renderMode: this.renderMode,
            cubic: this.isCubicInterpolation && this._cubicVolumeSafe,
            gradientAmount,
            gradientOpacity: this.gradientOpacity,
            silhouette: this.silhouette,
          }),
        )
    pass.setPipeline(variant ?? this.pipeline)
    pass.setBindGroup(0, this.bindGroup, [renderOffset])
    pass.setVertexBuffer(0, this.vertexBuffer)
    pass.setIndexBuffer(this.indexBuffer, 'uint16')
    pass.drawIndexed(this.cube.indices.length)
  }

  /**
   * The specialized pipeline for `key`, or null while it compiles. Compiled
   * asynchronously so a state change never stalls a frame; the generic
   * pipeline renders identically in the meantime.
   */
  private _variantPipeline(
    device: GPUDevice,
    key: number,
  ): GPURenderPipeline | null {
    const variants = this._variantPipelines
    const cached = variants.get(key)
    if (cached !== undefined || !this._pipelineDesc) return cached ?? null
    variants.set(key, null)
    device
      .createRenderPipelineAsync(
        this._pipelineDesc(renderVariantConstants(key)),
      )
      .then((p) => variants.set(key, p))
      .catch((e) => log.warn(`Render pipeline variant ${key} failed: ${e}`))
    return null
  }

  /**
   * Draw one chunked volume into a 3D-render tile: one cube draw per chunk,
   * composited back-to-front. Each chunk gets its own bind group (distinct
   * volume + gradient textures) and its own uniform slot. Back-to-front order
   * is required for the premultiplied-alpha framebuffer blend to composite
   * overlapping chunk contributions correctly.
   */
  private _drawChunked(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    tileIndex: number,
    mvpMatrix: Float32Array | number[],
    normalMatrix: Float32Array | number[],
    matRAS: Float32Array | number[],
    volScale: Float32Array | number[],
    rayDir: Float32Array | number[],
    gradientAmount: number,
    volumeCount: number,
    clipPlaneColor: number[],
    clipPlanes: number[],
    isClipCutaway: boolean,
    paqdUniforms: readonly number[],
    earlyTermination: number,
    backOpacity: number,
  ): void {
    this._drawChunkedEntry(
      device,
      pass,
      this._activeChunked,
      false,
      CHUNK_PARAMS_BASE,
      tileIndex,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale,
      rayDir,
      gradientAmount,
      volumeCount,
      clipPlaneColor,
      clipPlanes,
      isClipCutaway,
      paqdUniforms,
      earlyTermination,
      backOpacity,
    )
  }

  /**
   * Draw the independently-streamed hi-res overlay as its own translucent
   * chunk cubes over the base, in the same render pass. Composited via the
   * premultiplied-alpha OVER framebuffer blend. matRAS is the OVERLAY volume's
   * matRAS (its own grid); the camera (mvp/volScale/rayDir) is shared with the
   * base tile.
   *
   * Compositing-order limitation: the base and overlay cube sets are each
   * sorted back-to-front internally, but the overlay set is drawn entirely
   * after the base, so per-pixel the overlay always composites over the base
   * regardless of true depth. Correct for a translucent layer sitting on top of
   * anatomy; an approximation where a base chunk is physically in front of an
   * overlay chunk. A globally-merged order is a future improvement (mirrors the
   * existing per-chunk back-to-front approximation between neighbouring base
   * chunks).
   */
  drawOverlayChunked(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    tileIndex: number,
    mvpMatrix: Float32Array | number[],
    normalMatrix: Float32Array | number[],
    matRAS: Float32Array | number[],
    volScale: Float32Array | number[],
    rayDir: Float32Array | number[],
    gradientAmount: number,
    volumeCount: number,
    clipPlaneColor: number[],
    clipPlanes: number[],
    isClipCutaway = false,
    paqdUniforms: readonly number[] = [0, 0, 0, 0],
    earlyTermination = 0.95,
  ): void {
    if (!this._activeOverlayChunked) return
    this._drawChunkedEntry(
      device,
      pass,
      this._activeOverlayChunked,
      true,
      OVERLAY_CHUNK_PARAMS_BASE,
      tileIndex,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale,
      rayDir,
      gradientAmount,
      volumeCount,
      clipPlaneColor,
      clipPlanes,
      isClipCutaway,
      paqdUniforms,
      earlyTermination,
    )
  }

  /**
   * Shared chunked-cube draw loop for both the base volume and the independent
   * hi-res overlay. `overlayMode` forces the optional overlay/paqd/drawing
   * layers to placeholders (so only the chunk's own volume is ray-marched) and
   * sets overlayLayerMode=1 so the shader skips the base clip-surface/AO/matcap
   * treatment. `chunkSlotBase` selects the per-entry uniform region so the two
   * cube sets never share uniform slots within a frame.
   */
  private _drawChunkedEntry(
    device: GPUDevice,
    pass: GPURenderPassEncoder,
    entry: ChunkedTexEntry | null,
    overlayMode: boolean,
    chunkSlotBase: number,
    tileIndex: number,
    mvpMatrix: Float32Array | number[],
    normalMatrix: Float32Array | number[],
    matRAS: Float32Array | number[],
    volScale: Float32Array | number[],
    rayDir: Float32Array | number[],
    gradientAmount: number,
    volumeCount: number,
    clipPlaneColor: number[],
    clipPlanes: number[],
    isClipCutaway: boolean,
    paqdUniforms: readonly number[],
    // The base volume's own opacity. Left at the neutral 1 by the overlay
    // entry, whose opacity is already baked into its chunk textures.
    earlyTermination: number,
    backOpacity = 1,
  ): void {
    if (
      !entry ||
      !this.pipelineChunked ||
      !this.pipelineChunkedMip ||
      !this.paramsBuffer ||
      !this.vertexBuffer ||
      !this.indexBuffer ||
      !this.bindLayout ||
      !this.sampler ||
      !this.samplerNearest ||
      !this.matcapTexture ||
      !this.placeholderOverlay ||
      !this.placeholderLut2D
    )
      return
    if (entry.manager.chunkCount === 0) return
    // Chunk banks are sized for MAX_CHUNK_TILES tiles (not MAX_TILES); a chunked
    // volume drawn beyond that is skipped rather than overflowing into the next
    // bank. Real layouts (multiplanar/render, modest mosaics) stay well under it.
    if (tileIndex < 0 || tileIndex >= MAX_CHUNK_TILES) return

    const paqdLutTex = this.paqdLutTexture || this.placeholderLut2D
    // The overlay layer draws only its own chunk volume — force the optional
    // overlay/paqd/drawing layers to the transparent placeholder so their
    // shader passes (guarded on textureDimensions > 2) stay inert.
    const overlayTex = overlayMode
      ? this.placeholderOverlay
      : this.overlayTexture || this.placeholderOverlay
    const paqdTex = overlayMode
      ? this.placeholderOverlay
      : this.paqdTexture || this.placeholderOverlay
    const drawTex = overlayMode
      ? this.placeholderOverlay
      : this.drawingTexture || this.placeholderOverlay
    const {
      floorOnly,
      floorActive,
      explode,
      brickOpacity,
      order,
      drawingChunks,
      overlayChunks,
      paqdChunks,
      stackFuse,
      stackRegions,
      stackGen,
      combinedOverlay,
    } = this._prepareChunkDraw(entry, overlayMode, rayDir, volScale, true)

    pass.setPipeline(
      this.renderMode === VOLUME_RENDER_MODE.MAXIMUM
        ? this.pipelineChunkedMip
        : this.pipelineChunked,
    )
    pass.setVertexBuffer(0, this.vertexBuffer)
    pass.setIndexBuffer(this.indexBuffer, 'uint16')

    // Captured (narrowed) locals so the floor-cube closure can reference them
    // without re-deriving non-null narrowing inside the nested scope.
    const paramsBuffer = this.paramsBuffer
    const matcapTexture = this.matcapTexture
    const placeholderOverlay = this.placeholderOverlay
    const bindLayout = this.bindLayout
    const sampler = this.sampler
    const samplerNearest = this.samplerNearest

    // Draw the coarse-floor cube for one chunk region. It uses its own uniform
    // bank (FLOOR_CHUNK_PARAMS_BASE) so a mid-fade chunk's floor cube and fine
    // cube never share a dynamic offset within a frame. Samples the coarse
    // whole-volume texture at the chunk's full-volume fraction: data{Origin,Size}
    // = chunkSub{Origin,Size} makes chunkTexCoord the identity into the
    // (halo-less) coarse texture. The bind group (coarse texture + its gradient
    // + transparent placeholders) is identical for every cube, so it is cached.
    // chunkIndex -1 draws the floor over the whole volume (floor-only render).
    const floorEntries = (
      floorTex: GPUTexture,
      layers: GPUTexture[],
    ): GPUBindGroupEntry[] => [
      {
        binding: 0,
        resource: { buffer: paramsBuffer, size: renderParamsSize },
      },
      { binding: 1, resource: floorTex.createView() },
      { binding: 2, resource: matcapTexture.createView() },
      { binding: 3, resource: sampler },
      {
        binding: 4,
        resource: (this.coarseFloorGradientTexture ?? floorTex).createView(),
      },
      ...layers.map((t, i) => ({ binding: 5 + i, resource: t.createView() })),
      { binding: 8, resource: samplerNearest },
      { binding: 9, resource: paqdLutTex.createView() },
    ]
    const drawFloorCube = (chunkIndex: number, slot: number): void => {
      const floorTex = this.coarseFloorTexture
      if (!floorTex) return
      this._floorBindGroup ??= device.createBindGroup({
        layout: bindLayout,
        entries: floorEntries(floorTex, [
          placeholderOverlay,
          placeholderOverlay,
          placeholderOverlay,
        ]),
      })
      // The whole-volume floor lines up with the shared layers, so it reads
      // them; per-brick layers have no floor counterpart and are omitted.
      const whole = chunkIndex < 0
      let bindGroup = this._floorBindGroup
      if (whole) {
        const key = [
          floorTex,
          this.coarseFloorGradientTexture,
          overlayChunks || stackFuse || combinedOverlay
            ? placeholderOverlay
            : overlayTex,
          paqdChunks ? placeholderOverlay : paqdTex,
          drawingChunks ? placeholderOverlay : drawTex,
        ]
        let cached = this._floorWholeBindGroup
        if (!cached || cached.key.some((t, i) => t !== key[i])) {
          cached = {
            key,
            group: device.createBindGroup({
              layout: bindLayout,
              entries: floorEntries(floorTex, key.slice(2) as GPUTexture[]),
            }),
          }
          this._floorWholeBindGroup = cached
        }
        bindGroup = cached.group
      }
      const floorRenderOffset =
        FLOOR_CHUNK_PARAMS_BASE +
        (tileIndex * MAX_CHUNKS_PER_TILE + slot) * alignedRenderSize
      this._writeRenderParams(
        device,
        paramsBuffer,
        floorRenderOffset,
        mvpMatrix,
        normalMatrix,
        whole
          ? matRAS
          : chunkExplodedMatRAS(entry.plan, chunkIndex, matRAS, explode),
        volScale,
        rayDir,
        gradientAmount,
        volumeCount,
        isClipCutaway,
        paqdUniforms,
        earlyTermination,
        clipPlaneColor,
        clipPlanes,
        this._floorCubeUniforms(entry, chunkIndex),
        0,
        brickOpacity?.[chunkIndex] ?? 1,
        backOpacity,
      )
      pass.setBindGroup(0, bindGroup, [floorRenderOffset])
      pass.drawIndexed(this.cube.indices.length)
    }

    // A retiring brick from a make-before-break swap: its own texture, placed
    // by its own (older) plan, at full strength, without layers (as the floor
    // it stands in for).
    const drawRetiringCube = (
      ref: RetiringChunk<VolumeChunkGPU>,
      slot: number,
    ): void => {
      const chunk = ref.chunk
      let bindGroup = this._retiringBindGroups.get(chunk)
      if (!bindGroup) {
        bindGroup = device.createBindGroup({
          layout: bindLayout,
          entries: [
            {
              binding: 0,
              resource: { buffer: paramsBuffer, size: renderParamsSize },
            },
            { binding: 1, resource: chunk.volumeTexture.createView() },
            { binding: 2, resource: matcapTexture.createView() },
            { binding: 3, resource: sampler },
            { binding: 4, resource: chunk.volumeGradientTexture.createView() },
            { binding: 5, resource: placeholderOverlay.createView() },
            { binding: 6, resource: placeholderOverlay.createView() },
            { binding: 7, resource: placeholderOverlay.createView() },
            { binding: 8, resource: samplerNearest },
            { binding: 9, resource: paqdLutTex.createView() },
          ],
        })
        this._retiringBindGroups.set(chunk, bindGroup)
      }
      const renderOffset =
        chunkSlotBase +
        (tileIndex * MAX_CHUNKS_PER_TILE + slot) * alignedRenderSize
      this._writeRenderParams(
        device,
        paramsBuffer,
        renderOffset,
        mvpMatrix,
        normalMatrix,
        chunkExplodedMatRAS(ref.plan, ref.index, matRAS, null),
        volScale,
        rayDir,
        gradientAmount,
        volumeCount,
        isClipCutaway,
        paqdUniforms,
        earlyTermination,
        clipPlaneColor,
        clipPlanes,
        {
          ...chunkSampleTransform(ref.plan, ref.index),
          // Its own plan's halo decides whether cubic sampling is safe.
          cubicSafe: entry.cubicSafe && planSupportsCubic(ref.plan),
        },
        overlayMode ? 1 : 0,
        1,
        backOpacity,
      )
      pass.setBindGroup(0, bindGroup, [renderOffset])
      pass.drawIndexed(this.cube.indices.length)
    }

    if (floorOnly) {
      drawFloorCube(-1, 0)
      return
    }
    for (let slot = 0; slot < order.length; slot++) {
      const item = order[slot]
      if (item.retiring) {
        drawRetiringCube(item.retiring, slot)
        continue
      }
      const chunkIndex = item.index
      const chunk = entry.manager.getChunk(chunkIndex)
      if (!chunk) {
        if (floorActive) drawFloorCube(chunkIndex, slot)
        continue
      }
      // Cross-fade a freshly-resident fine chunk in over its coarse floor: draw
      // the floor cube first (full strength), then the fine cube composites over
      // it with premultiplied weight `fade`. Once settled (fade === 1) the floor
      // cube is skipped and only the fine cube is drawn.
      const fade = floorActive
        ? entry.manager.fadeFraction(
            chunkIndex,
            this._frameNow,
            this.chunkFadeMs,
          )
        : 1
      if (fade < 1) {
        drawFloorCube(chunkIndex, slot)
        this._fadeActive = true
      }
      let bindGroup = entry.bindGroups[chunkIndex]
      if (!bindGroup) {
        bindGroup = device.createBindGroup({
          layout: this.bindLayout,
          entries: [
            {
              binding: 0,
              resource: { buffer: this.paramsBuffer, size: renderParamsSize },
            },
            { binding: 1, resource: chunk.volumeTexture.createView() },
            { binding: 2, resource: this.matcapTexture.createView() },
            { binding: 3, resource: this.sampler },
            {
              binding: 4,
              resource: chunk.volumeGradientTexture.createView(),
            },
            {
              binding: 5,
              resource: (stackFuse
                ? (stackFuse.get(
                    chunkIndex,
                    stackRegions[chunkIndex],
                    stackGen,
                  ) ?? this.placeholderOverlay)
                : combinedOverlay
                  ? (combinedOverlay.manager.getChunk(chunkIndex)
                      ?.volumeTexture ?? this.placeholderOverlay)
                  : overlayChunks
                    ? overlayChunks[chunkIndex]
                    : overlayTex
              ).createView(),
            },
            {
              binding: 6,
              resource: (paqdChunks
                ? paqdChunks[chunkIndex]
                : paqdTex
              ).createView(),
            },
            {
              binding: 7,
              resource: (drawingChunks
                ? drawingChunks[chunkIndex]
                : drawTex
              ).createView(),
            },
            { binding: 8, resource: this.samplerNearest },
            { binding: 9, resource: paqdLutTex.createView() },
          ],
        })
        entry.bindGroups[chunkIndex] = bindGroup
      }

      const renderOffset =
        chunkSlotBase +
        (tileIndex * MAX_CHUNKS_PER_TILE + slot) * alignedRenderSize
      this._writeRenderParams(
        device,
        this.paramsBuffer,
        renderOffset,
        mvpMatrix,
        normalMatrix,
        chunkExplodedMatRAS(entry.plan, chunkIndex, matRAS, explode),
        volScale,
        rayDir,
        gradientAmount,
        volumeCount,
        isClipCutaway,
        paqdUniforms,
        earlyTermination,
        clipPlaneColor,
        clipPlanes,
        {
          ...chunkSampleTransform(entry.plan, chunkIndex),
          cubicSafe: entry.cubicSafe,
        },
        overlayMode ? 1 : 0,
        // The brick's own opacity (chunkBrickOpacity) rides the fade lane, not
        // backOpacity: a chunked draw applies backOpacity per sample, where a
        // ray through solid tissue saturates whatever the value, so dimming
        // that way barely shows. Scaling the brick's premultiplied result
        // fades its presence and coverage together, and deeper bricks show
        // through it.
        fade * (brickOpacity?.[chunkIndex] ?? 1),
        backOpacity,
      )

      pass.setBindGroup(0, bindGroup, [renderOffset])
      pass.drawIndexed(this.cube.indices.length)
    }
  }

  private _renderParamsScratch = new Float32Array(128)

  private _writeRenderParams(
    device: GPUDevice,
    paramsBuffer: GPUBuffer,
    offset: number,
    mvpMatrix: Float32Array | number[],
    normalMatrix: Float32Array | number[],
    matRAS: Float32Array | number[],
    volScale: Float32Array | number[],
    rayDir: Float32Array | number[],
    gradientAmount: number,
    volumeCount: number,
    isClipCutaway: boolean,
    paqdUniforms: readonly number[],
    earlyTermination: number,
    clipPlaneColor: number[],
    clipPlanes: number[],
    chunkUniforms: ChunkSampleTransform,
    overlayLayerMode = 0,
    fadeAlpha = 1,
    backOpacity = 1,
  ): void {
    const p = this._renderParamsScratch
    let o = 0
    p.set(mvpMatrix, o)
    o += mvpMatrix.length
    p.set(normalMatrix, o)
    o += normalMatrix.length
    p.set(matRAS, o)
    o += matRAS.length
    p.set(volScale, o)
    o += volScale.length
    p[o++] = 1.0
    p.set(rayDir, o)
    o += rayDir.length
    p[o++] = 1.0
    p[o++] = gradientAmount
    p[o++] = volumeCount
    p[o++] = isClipCutaway ? 1.0 : 0.0
    // overlayLayerMode (was numPaqd, unused): 1 for an independent hi-res
    // overlay cube draw (skip clip-surface/AO/matcap), 0 otherwise.
    p[o++] = overlayLayerMode
    p.set(clipPlaneColor, o)
    o += clipPlaneColor.length
    p.set(clipPlanes, o)
    o += clipPlanes.length
    p.set(paqdUniforms, o)
    o += paqdUniforms.length
    p[o++] = earlyTermination
    // clipPlaneOverlay sits at WGSL offset 372 (the f32 immediately after
    // earlyTermination); the following _pad0: vec2f aligns to 384 and ends
    // at 392, and the next vec4f aligns to 400. These 7 floats advance the
    // byte cursor 372 → 400 (to that vec4f), unchanged.
    p[o++] = this.clipPlaneOverlay ? 1.0 : 0.0
    // fadeAlpha (lane after clipPlaneOverlay): streaming cross-fade weight.
    p[o++] = fadeAlpha
    // renderMode (offset 380): 0 = composite (OVER), 1 = maximum-intensity
    // projection. Occupies what used to be implicit padding, so nothing moves.
    p[o++] = this.renderMode
    // cubicFilter (offset 384, was _pad0.x): tricubic B-spline reconstruction
    // in the background fine pass. Forced off for a categorical volume and
    // for a brick whose halo is too thin to feed the kernel (see the GL
    // renderer's identical gate).
    p[o++] =
      this.isCubicInterpolation &&
      this._cubicVolumeSafe &&
      chunkUniforms.cubicSafe !== false
        ? 1
        : 0
    // invGamma (offset 388, was _pad0.y): the shader raises the classified
    // RGB to this power. Two exponents compose here (pow is associative in
    // the exponent): the reciprocal of the user-facing display gamma, and
    // this brick's per-level compensation for the brightness a coarse
    // pyramid level loses in the march. The latter is 1 for every
    // single-level and non-chunked draw -- and for SLICES, which takes one
    // sample per plane and so loses nothing to compensate for. Without that
    // gate a coarse floor brick's planes read brighter than the resident
    // fine ones beside them.
    p[o++] =
      invGamma(this.gamma) *
      lodGammaExponent(
        chunkUniforms.lodDownsample ?? 1,
        // SLICES takes one sample per plane whatever the level, so there is
        // nothing to compensate; 0 makes lodGammaExponent an exact no-op.
        this.renderMode === VOLUME_RENDER_MODE.SLICES
          ? 0
          : this.lodBrightnessCompensation,
      )
    // lodOpacityScale (offset 392, was the first _pad0 lane): scales the
    // step-size opacity exponent for a coarse brick (1 for every
    // single-level and non-chunked draw, and for the default coefficient
    // 0), and by volumeOpacityCorrection.
    p[o++] =
      lodOpacityScale(
        chunkUniforms.lodDownsample ?? 1,
        this.lodOpacityCompensation,
      ) * Math.max(this.opacityCorrection, 1e-6) // pow(0, 0) is undefined
    // backOpacity (offset 396, the last _pad0 lane): the background
    // volume's own opacity, scaling every background sample's alpha.
    // Overlays bake theirs into the overlay texture during the orient
    // pass, so this is the only volume it applies to.
    p[o++] = backOpacity
    p.set(chunkUniforms.volumeDims, o)
    o += chunkUniforms.volumeDims.length
    p[o++] = this.layerDepthFade
    // The next three .w lanes are NOT padding: they carry the crosshair
    // planes for SLICES mode (see sliceFrac() in volumeShaderLib.ts), which
    // is why the 512-byte Params struct does not have to grow for them.
    p.set(chunkUniforms.subOrigin, o)
    o += chunkUniforms.subOrigin.length
    p[o++] = this.sliceFrac[0]
    p.set(chunkUniforms.subSize, o)
    o += chunkUniforms.subSize.length
    p[o++] = this.sliceFrac[1]
    p.set(chunkUniforms.dataOrigin, o)
    o += chunkUniforms.dataOrigin.length
    p[o++] = this.sliceFrac[2]
    p.set(chunkUniforms.dataSize, o)
    o += chunkUniforms.dataSize.length
    // .w: isAlphaClipDark, read by SLICES only (see alphaClipDark()).
    p[o++] = this.isAlphaClipDark ? 1 : 0
    p.set(chunkUniforms.rayStepTexVox, o)
    o += chunkUniforms.rayStepTexVox.length
    // .w lane: ray samples per voxel in the fine march (was pad).
    p[o++] = this.sampleRate
    // layerGradientMode (offset 496): the stencil the overlay and drawing
    // passes use for their own gradient. Trailing f32s -- the struct's
    // 16-byte alignment rounds the size back up to the 512 it already
    // occupied, so no offset above moves and the buffer does not grow.
    p[o++] = this.layerGradientMode
    // gradientOpacity (500) and silhouettePower (504): background-only
    // alpha modulation from the precomputed gradient. 0 is a no-op for both.
    p[o++] = this.gradientOpacity
    p[o++] = this.silhouette
    // overlayOpacityCorrection (508).
    p[o++] = this.isOverlayOpacityCorrected ? 1 : 0
    device.queue.writeBuffer(paramsBuffer, offset, p.buffer, 0, o * 4)
  }

  destroy(): void {
    if (this._device) this._destroyBaseResources(this._device)
    this._bindGroupCache.clear()
    this._activeVolKey = null
    this._floorWholeBindGroup = null
    this._retiringBindGroups = new WeakMap()
    if (this.placeholderLut2D) {
      this.placeholderLut2D.destroy()
      this.placeholderLut2D = null
    }
    if (this.paramsBuffer) {
      this.paramsBuffer.destroy()
      this.paramsBuffer = null
    }
    if (this.vertexBuffer) {
      this.vertexBuffer.destroy()
      this.vertexBuffer = null
    }
    if (this.indexBuffer) {
      this.indexBuffer.destroy()
      this.indexBuffer = null
    }
    this.bindGroup = null
    this.sampler = null
    this.samplerNearest = null
    this.pipeline = null
    this.pipelineChunked = null
    this.pipelineChunkedMip = null
    this._variantPipelines = new Map()
    this._pipelineDesc = null
    this.bindLayout = null
    this._bindTexVol = null
    this._bindTexGrad = null
    this._bindTexMatcap = null
    this._bindTexOverlay = null
    this._bindTexPaqd = null
    this._bindTexDraw = null
    this._bindTexLut = null
    this.isReady = false
    if (this._device) {
      orient.destroy(this._device)
      this._device = null
    }
  }
}
