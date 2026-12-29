import type { NVImage } from '@/NVTypes'
import {
  type BakedTransferFunction,
  type CinematicDrawing,
  type CinematicFrameOptions,
  type CinematicPaqd,
  type CinematicTileInput,
  DISPLAY_PARAM_FLOATS,
  EXT_PARAM_FLOATS,
  MARCH_PARAM_FLOATS,
  MATERIAL_TEXELS,
  packDisplayParams,
  packExtinctionParams,
  TF_H,
  TF_W,
  tileMarchParams,
} from '@/view/NVCinematic'
import {
  type CinematicTileStateBase,
  NVCinematicRendererBase,
} from '@/view/NVCinematicRendererBase'
import marchWGSL from './cinematic.wgsl?raw'
import commonWGSL from './cinematicCommon.wgsl?raw'
import displayWGSL from './cinematicDisplay.wgsl?raw'
import downsampleWGSL from './cinematicDownsample.wgsl?raw'
import extinctionWGSL from './cinematicExtinction.wgsl?raw'
import gradientWGSL from './cinematicGradient.wgsl?raw'
import { paqdEaseAlphaWgsl } from './volumeShaderLib'

/** Per-tile accumulation, keyed by tile index. */
interface TileState extends CinematicTileStateBase {
  accum: GPUBuffer
  depth: GPUBuffer
  params: GPUBuffer
  display: GPUBuffer
  marchBindGroup: GPUBindGroup | null
  marchMode: number
  displayBindGroup: GPUBindGroup
}

// Tiles timed per frame; more render tiles (mosaics) go untimed.
const TIMED_TILES = 8

export class CinematicRenderer extends NVCinematicRendererBase<
  GPUTexture,
  TileState
> {
  private device: GPUDevice | null = null
  private sampler: GPUSampler | null = null
  private marchModule: GPUShaderModule | null = null
  private marchPipelines: (GPUComputePipeline | null)[] = [null, null, null]
  private extinctionPipeline: GPUComputePipeline | null = null
  private downsamplePipeline: GPUComputePipeline | null = null
  private gradientPipeline: GPUComputePipeline | null = null
  private displayPipeline: GPURenderPipeline | null = null
  private extParams: GPUBuffer | null = null
  // Timestamp queries (when the device has 'timestamp-query'): one pair per
  // timed tile; the read buffer is reused once its last map settles.
  private querySet: GPUQuerySet | null = null
  private queryResolve: GPUBuffer | null = null
  private queryRead: GPUBuffer | null = null
  private timedTiles = 0
  private isQueryMapped = false

  /**
   * Builds the renderer on first use, once: most views never enter CINEMATIC,
   * and WebGPU compiles a pipeline when it is created (~0.5 s of GPU time per
   * view on SwiftShader).
   */
  ensure(
    device: GPUDevice,
    sampleCount: number,
    colorFormat: GPUTextureFormat,
  ): boolean {
    if (!this.initTried) {
      this.initTried = true
      this.init(device, sampleCount, colorFormat)
    }
    return this.isReady
  }

  init(
    device: GPUDevice,
    sampleCount: number,
    colorFormat: GPUTextureFormat,
  ): void {
    this.device = device
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    })
    const compute = (code: string): GPUComputePipeline =>
      device.createComputePipeline({
        layout: 'auto',
        compute: {
          module: device.createShaderModule({ code }),
          entryPoint: 'main',
        },
      })
    this.marchModule = device.createShaderModule({
      code: commonWGSL + paqdEaseAlphaWgsl + marchWGSL,
    })
    this.marchPipelines = [null, null, null]
    this.marchPipelines[0] = this._marchPipeline(0)
    this.extinctionPipeline = compute(commonWGSL + extinctionWGSL)
    this.downsamplePipeline = compute(downsampleWGSL)
    this.gradientPipeline = compute(gradientWGSL)
    const displayModule = device.createShaderModule({ code: displayWGSL })
    // Replaces colour (the background is composited in the shader) and
    // writes depth, so later layers depth-test against the volume.
    this.displayPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: displayModule, entryPoint: 'vs' },
      fragment: {
        module: displayModule,
        entryPoint: 'fs',
        targets: [{ format: colorFormat }],
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: true,
        depthCompare: 'always',
      },
      multisample: { count: sampleCount },
    })
    this.extParams = device.createBuffer({
      size: EXT_PARAM_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    this._clearMaterialIds()
    if (device.features.has('timestamp-query')) {
      this.querySet = device.createQuerySet({
        type: 'timestamp',
        count: 2 * TIMED_TILES,
      })
      // resolveQuerySet destinations must be 256-byte aligned.
      this.queryResolve = device.createBuffer({
        size: 256 * TIMED_TILES,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      })
      this.queryRead = device.createBuffer({
        size: 16 * TIMED_TILES,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      })
    }
    this.matTable = device.createTexture({
      size: [MATERIAL_TEXELS, 1],
      format: 'rgba32float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    this.isReady = true
  }

  private _texture3D(
    dims: readonly number[],
    format: GPUTextureFormat,
    usage: number,
    mipLevelCount = 1,
  ): GPUTexture {
    if (!this.device) throw new Error('cinematic: not initialized')
    return this.device.createTexture({
      size: [dims[0], dims[1], dims[2]],
      dimension: '3d',
      format,
      usage,
      mipLevelCount,
    })
  }

  protected _deleteTexture(tex: GPUTexture | null): void {
    tex?.destroy()
  }

  protected _onOverlayChanged(): void {
    for (const tile of this.tiles.values()) tile.marchBindGroup = null
  }

  protected _uploadIntensity(
    values: Uint16Array,
    dims: readonly number[],
  ): void {
    const device = this.device as GPUDevice
    this.huTex = this._texture3D(
      dims,
      'r16float',
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    )
    device.queue.writeTexture(
      { texture: this.huTex },
      values as Uint16Array<ArrayBuffer>,
      { bytesPerRow: dims[0] * 2, rowsPerImage: dims[1] },
      [dims[0], dims[1], dims[2]],
    )
    this.gradTex = this._texture3D(
      dims,
      'rgba16float',
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    )
  }

  protected _createMaterialIds(dims: readonly number[]): GPUTexture {
    return this._texture3D(
      dims,
      'r8uint',
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    )
  }

  protected _writeMaterialIds(
    ids: Uint8Array,
    dims: readonly number[],
    zMin: number,
    zMax: number,
  ): void {
    if (!this.matIdTex) return
    this.device?.queue.writeTexture(
      { texture: this.matIdTex, origin: [0, 0, zMin] },
      ids as Uint8Array<ArrayBuffer>,
      {
        offset: zMin * dims[0] * dims[1],
        bytesPerRow: dims[0],
        rowsPerImage: dims[1],
      },
      [dims[0], dims[1], zMax - zMin + 1],
    )
  }

  protected _uploadMaterialTable(materials: Float32Array): void {
    if (this.matTable && this.device) {
      this.device.queue.writeTexture(
        { texture: this.matTable },
        materials as Float32Array<ArrayBuffer>,
        { bytesPerRow: MATERIAL_TEXELS * 16 },
        [MATERIAL_TEXELS, 1],
      )
    }
  }

  protected _uploadTF(tf: BakedTransferFunction): void {
    const device = this.device
    if (!device) return
    const make = (
      data: ArrayBufferView,
      format: GPUTextureFormat,
      bytesPerTexel: number,
      h: number,
    ): GPUTexture => {
      const tex = device.createTexture({
        size: [TF_W, h],
        format,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      })
      device.queue.writeTexture(
        { texture: tex },
        data as Uint8Array<ArrayBuffer>,
        { bytesPerRow: TF_W * bytesPerTexel },
        [TF_W, h],
      )
      return tex
    }
    for (const t of [this.tfColor, this.tfMat, this.tfMaxA]) t?.destroy()
    this.tfColor = make(tf.color, 'rgba8unorm', 4, TF_H)
    this.tfMat = make(tf.material, 'rg8unorm', 2, TF_H)
    this.tfMaxA = make(tf.maxAlphaPrefix, 'r16uint', 2, 1)
    this.tf = tf
  }

  /**
   * Bring GPU resources up to date with the scene: intensity (r16float),
   * gradient, transfer function, labels, extinction. Prep passes are
   * recorded into `encoder`. False when there is nothing to draw.
   */
  prepare(
    encoder: GPUCommandEncoder,
    vol: NVImage,
    labelVol: NVImage | null,
    drawing: CinematicDrawing | null,
    options: CinematicFrameOptions,
    overlayTex: GPUTexture | null,
    paqd: CinematicPaqd<GPUTexture> | null,
    overlayVersion: number,
  ): boolean {
    if (!this.device) {
      this.preparedThisFrame = true
      return false
    }
    if (
      !this._prepareScene(
        vol,
        labelVol,
        drawing,
        options,
        overlayTex,
        paqd,
        overlayVersion,
      )
    )
      return false
    if (this.needsGradient) this._encodeGradient(encoder)
    if (this.needsExtinction) this._encodeExtinction(encoder)
    return true
  }

  // Run 3D compute passes in one compute pass; each is [pipeline, entries, size].
  private _dispatch3D(
    encoder: GPUCommandEncoder,
    passes: [GPUComputePipeline, GPUBindGroupEntry[], number[]][],
  ): void {
    const device = this.device
    if (!device) return
    const pass = encoder.beginComputePass()
    for (const [pipeline, entries, size] of passes) {
      pass.setPipeline(pipeline)
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries,
        }),
      )
      pass.dispatchWorkgroups(
        Math.ceil(size[0] / 4),
        Math.ceil(size[1] / 4),
        Math.ceil(size[2] / 4),
      )
    }
    pass.end()
  }

  // 3D Sobel of the intensities, once per intensity upload.
  private _encodeGradient(encoder: GPUCommandEncoder): void {
    if (!this.gradientPipeline || !this.huTex || !this.gradTex) return
    if (!this.geometry) return
    this._dispatch3D(encoder, [
      [
        this.gradientPipeline,
        [
          { binding: 0, resource: this.huTex.createView() },
          { binding: 1, resource: this.gradTex.createView() },
        ],
        this.geometry.dims,
      ],
    ])
    this.needsGradient = false
  }

  // Half-resolution extinction (per mm) with a full mip chain; rebuilt when
  // the intensities, transfer function or labels change, not the camera.
  private _encodeExtinction(encoder: GPUCommandEncoder): void {
    const device = this.device
    const geo = this.geometry
    const tf = this.tf
    if (!device || !geo || !tf || !this.extinctionPipeline) return
    if (!this.downsamplePipeline || !this.extParams || !this.sampler) return
    if (!this.gradTex || !this.tfColor || !this.tfMaxA) return
    if (!this.matIdTex || !this.matTable) return
    const size = geo.dims.map((n) => Math.ceil(n / 2))
    const mips = Math.floor(Math.log2(Math.max(...size))) + 1
    this.extTex?.destroy()
    const extTex = this._texture3D(
      size,
      'rgba16float',
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      mips,
    )
    this.extTex = extTex
    const level = (l: number): GPUTextureView =>
      extTex.createView({ baseMipLevel: l, mipLevelCount: 1 })
    device.queue.writeBuffer(
      this.extParams,
      0,
      packExtinctionParams(
        geo,
        tf,
        this.labelInfo,
        this.options?.opacityCorrection,
      ) as Float32Array<ArrayBuffer>,
    )
    const passes: [GPUComputePipeline, GPUBindGroupEntry[], number[]][] = [
      [
        this.extinctionPipeline,
        [
          { binding: 0, resource: this.tfMaxA.createView() },
          { binding: 1, resource: this.gradTex.createView() },
          { binding: 2, resource: this.tfColor.createView() },
          { binding: 3, resource: this.sampler },
          { binding: 4, resource: { buffer: this.extParams } },
          { binding: 5, resource: level(0) },
          { binding: 6, resource: this.matIdTex.createView() },
          { binding: 7, resource: this.matTable.createView() },
        ],
        size,
      ],
    ]
    for (let l = 1; l < mips; l++) {
      passes.push([
        this.downsamplePipeline,
        [
          { binding: 0, resource: level(l - 1) },
          { binding: 1, resource: level(l) },
        ],
        size.map((n) => Math.max(1, n >> l)),
      ])
    }
    this._dispatch3D(encoder, passes)
    this.needsExtinction = false
    for (const tile of this.tiles.values()) tile.marchBindGroup = null
  }

  protected _createTile(width: number, height: number): TileState {
    const device = this.device
    if (!device || !this.displayPipeline)
      throw new Error('cinematic: not ready')
    const storage = (bytesPerPixel: number): GPUBuffer =>
      device.createBuffer({
        size: width * height * bytesPerPixel,
        usage: GPUBufferUsage.STORAGE,
      })
    const uniform = (size: number): GPUBuffer =>
      device.createBuffer({
        size,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
    const accum = storage(16)
    const depth = storage(4)
    const display = uniform(DISPLAY_PARAM_FLOATS * 4)
    return {
      width,
      height,
      accum,
      depth,
      params: uniform(MARCH_PARAM_FLOATS * 4),
      display,
      marchBindGroup: null,
      marchMode: -1,
      displayBindGroup: device.createBindGroup({
        layout: this.displayPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: accum } },
          { binding: 1, resource: { buffer: display } },
          { binding: 2, resource: { buffer: depth } },
        ],
      }),
      frame: 0,
      key: '',
      maxFrames: 1,
      usedThisFrame: false,
    }
  }

  protected _freeTile(tile: TileState): void {
    tile.accum.destroy()
    tile.depth.destroy()
    tile.params.destroy()
    tile.display.destroy()
  }

  private _marchPipeline(mode: number): GPUComputePipeline | null {
    const existing = this.marchPipelines[mode]
    if (existing) return existing
    if (!this.device || !this.marchModule) return null
    const pipe = this.device.createComputePipeline({
      layout: 'auto',
      compute: {
        module: this.marchModule,
        entryPoint: 'main',
        constants: { LIGHT_MODE: mode },
      },
    })
    this.marchPipelines[mode] = pipe
    return pipe
  }

  private _marchBindGroup(
    tile: TileState,
    mode: number,
    pipeline: GPUComputePipeline,
  ): GPUBindGroup | null {
    if (tile.marchBindGroup && tile.marchMode === mode)
      return tile.marchBindGroup
    const device = this.device
    if (!device || !this.sampler) return null
    if (!this.gradTex || !this.extTex || !this.matIdTex) return null
    if (!this.tfColor || !this.tfMat || !this.matTable) return null
    tile.marchMode = mode
    tile.marchBindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 1, resource: this.gradTex.createView() },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: this.tfColor.createView() },
        { binding: 4, resource: this.tfMat.createView() },
        { binding: 6, resource: { buffer: tile.params } },
        { binding: 7, resource: { buffer: tile.accum } },
        { binding: 8, resource: this.extTex.createView() },
        { binding: 9, resource: this.matIdTex.createView() },
        { binding: 10, resource: this.matTable.createView() },
        { binding: 11, resource: { buffer: tile.depth } },
        {
          binding: 12,
          resource: (this.overlayTex ?? this.gradTex).createView(),
        },
        {
          binding: 13,
          resource: (this.paqd?.tex ?? this.gradTex).createView(),
        },
        {
          binding: 14,
          resource: (this.paqd?.lut ?? this.tfColor).createView(),
        },
      ],
    })
    return tile.marchBindGroup
  }

  /**
   * One render tile: march one more frame into its accumulation (into
   * `encoder`, unless converged), then resolve it into `pass`, whose viewport
   * the caller has set to the tile.
   */
  draw(
    encoder: GPUCommandEncoder,
    pass: GPURenderPassEncoder,
    t: CinematicTileInput,
  ): void {
    const device = this.device
    const options = this.options
    if (!device || !options || !this.geometry || !this.tf) return
    if (!this.displayPipeline) return
    const mode = options.isDeferredLighting
      ? 2
      : options.isStochasticLighting
        ? 1
        : 0
    const pipeline = this._marchPipeline(mode)
    if (!pipeline) return
    const { tile, width, height } = this._acquireTile(t, options)
    const bindGroup = this._marchBindGroup(tile, mode, pipeline)
    if (tile.frame < tile.maxFrames && bindGroup) {
      const params = tileMarchParams(
        t,
        tile.frame,
        this.geometry,
        this.tf,
        options,
        this.labelInfo,
        !!this.overlayTex,
        !!this.paqd,
      )
      device.queue.writeBuffer(
        tile.params,
        0,
        params as Float32Array<ArrayBuffer>,
      )
      if (tile.frame === 0) this.timer.restart()
      const slot =
        this.querySet && !this.isQueryMapped && this.timedTiles < TIMED_TILES
          ? this.timedTiles++
          : -1
      const cp = encoder.beginComputePass(
        this.querySet && slot >= 0
          ? {
              timestampWrites: {
                querySet: this.querySet,
                beginningOfPassWriteIndex: 2 * slot,
                endOfPassWriteIndex: 2 * slot + 1,
              },
            }
          : undefined,
      )
      cp.setPipeline(pipeline)
      cp.setBindGroup(0, bindGroup)
      cp.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8))
      cp.end()
      if (this.querySet && this.queryResolve && this.queryRead && slot >= 0) {
        encoder.resolveQuerySet(
          this.querySet,
          2 * slot,
          2,
          this.queryResolve,
          256 * slot,
        )
        encoder.copyBufferToBuffer(
          this.queryResolve,
          256 * slot,
          this.queryRead,
          16 * slot,
          16,
        )
      }
      tile.frame++
    }
    if (tile.frame === 0) return // nothing accumulated yet
    device.queue.writeBuffer(
      tile.display,
      0,
      packDisplayParams(
        [Math.floor(t.rect[0]), Math.floor(t.rect[1]), width, height],
        tile.frame,
        options.exposure,
        t.background,
      ) as Float32Array<ArrayBuffer>,
    )
    pass.setPipeline(this.displayPipeline)
    pass.setBindGroup(0, tile.displayBindGroup)
    pass.draw(3)
  }

  protected _onEndFrame(): void {
    // Once the gradient pass has been submitted, HU lives in gradTex.w.
    if (!this.needsGradient && this.huTex) {
      this.huTex.destroy()
      this.huTex = null
    }
    this._readTimestamps()
  }

  // Called after submit: maps the pairs this frame's marches wrote.
  private _readTimestamps(): void {
    const read = this.queryRead
    const n = this.timedTiles
    if (!read || n === 0) return
    this.timedTiles = 0
    this.isQueryMapped = true
    const generation = this.timer.generation
    read
      .mapAsync(GPUMapMode.READ, 0, 16 * n)
      .then(() => {
        const t = new BigUint64Array(read.getMappedRange(0, 16 * n))
        let ns = 0n
        for (let i = 0; i < n; i++) ns += t[2 * i + 1] - t[2 * i]
        read.unmap()
        this.timer.add(Number(ns) / 1e6, generation)
      })
      .catch(() => {}) // destroyed while mapping
      .finally(() => {
        this.isQueryMapped = false
      })
  }

  destroy(): void {
    // Never built (see ensure), or already destroyed.
    if (!this.device) return
    for (const tile of this.tiles.values()) this._freeTile(tile)
    this.tiles.clear()
    this._freeVolume()
    this.matIdTex?.destroy()
    this.matTable?.destroy()
    this.extParams?.destroy()
    this.querySet?.destroy()
    this.queryResolve?.destroy()
    this.queryRead?.destroy()
    this.querySet = this.queryResolve = this.queryRead = null
    this.matIdTex = this.matTable = null
    this.extParams = null
    this.marchModule = null
    this.marchPipelines = [null, null, null]
    this.device = null
    this.isReady = false
  }
}
