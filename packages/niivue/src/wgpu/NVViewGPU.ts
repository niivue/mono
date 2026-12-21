import { type LineData, WgpuLineRenderer } from '@niivue/uikit'
import { mat4, type vec3 } from 'gl-matrix'
import { effectiveDevicePixelRatio } from '@/devicePixelRatio'
import { defaultMatcap } from '@/documentMatcap'
import { log } from '@/logger'
import * as NVTransforms from '@/math/NVTransforms'
import { meshMaterial } from '@/mesh/meshMaterial'
import type NVModel from '@/NVModel'
import type {
  NVImage,
  NVMesh,
  NVViewOptions,
  ViewHitTest,
  WebGPUMeshGPU,
} from '@/NVTypes'
import type { SlidePlaneState, SlidePlaneTile } from '@/slide/slidePlane'
import type { MeshUploadStamp } from '@/view/meshGpuSync'
import type * as NVAnnotation from '@/view/NVAnnotation'
import type { BoxTile } from '@/view/NVBoxEdges'
import type {
  CinematicDrawing,
  CinematicFrameOptions,
  CinematicTileInput,
} from '@/view/NVCinematic'
import type { GlyphBatch } from '@/view/NVFont'
import { markEnd, markSubmitStart } from '@/view/NVPerfMarks'
import type { SliceCompass } from '@/view/NVSliceCompass'
import type { SliceTile } from '@/view/NVSliceLayout'
import {
  type ActiveChunkedSlice,
  type DepthPickResult,
  type MeshGpuBase,
  NVViewBase,
  type SliceRenderModel,
  type ViewRenderReady,
} from '@/view/NVViewBase'
import {
  type ChunkSampleTransform,
  chunkSampleTransform,
} from '@/volume/chunking'
import type { SliceInterpolation } from '@/volume/interpolation'
import { version } from '../../package.json'
import { WGPUBench } from './bench'
import { maxBlendSliceDim } from './blendOverlays'
import { BoxLineRenderer } from './boxLine'
import { CinematicRenderer } from './cinematic'
import { ColorbarRenderer } from './colorbar'
import { CompassRenderer } from './compass'
import { CrosshairRenderer } from './crosshair'
import * as depthPick from './depthPick'
import { FontRenderer } from './font'
import * as mesh from './mesh'
import { PolygonRenderer } from './polygon'
import { Polygon3DRenderer } from './polygon3d'
import { VolumeRenderer } from './render'
import { SceneCapture } from './sceneCapture'
import { SliceRenderer } from './slice'
import { SlidePlaneRendererGPU } from './slidePlaneRender'
import { ThumbnailRenderer } from './thumbnail'
import * as wgpu from './wgpu'

type MeshGpuWithShader = WebGPUMeshGPU & MeshGpuBase

type WgpuFrameTarget = {
  device: GPUDevice
  canvasTexture: GPUTexture
  renderView: GPUTextureView
  resolveTarget: GPUTextureView | undefined
  depthView: GPUTextureView
  isSub: boolean
}

type WgpuFramePass = {
  device: GPUDevice
  commandEncoder: GPUCommandEncoder
  pass: GPURenderPassEncoder
  canvasTexture: GPUTexture
  isSub: boolean
  cinematicEncoder: GPUCommandEncoder | null
  crosshairSlot: number
}

/** Shared GPU context per canvas for multi-instance bounds support */
type SharedGPUContext = {
  device: GPUDevice
  context: GPUCanvasContext
  format: GPUTextureFormat
  maxTextureDimension2D: number
  maxTextureDimension3D: number
  refCount: number
  views: Set<NVView>
}
const sharedGPUContexts = new WeakMap<HTMLCanvasElement, SharedGPUContext>()

function copyBoundsRect(
  commandEncoder: GPUCommandEncoder,
  source: GPUTexture,
  dest: GPUTexture,
  cw: number,
  ch: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
): void {
  if (source.width < bw || source.height < bh) return
  const srcX = Math.max(0, -bx)
  const srcY = Math.max(0, -by)
  const dstX = Math.max(0, bx)
  const dstY = Math.max(0, by)
  const visW = Math.min(bw - srcX, cw - dstX)
  const visH = Math.min(bh - srcY, ch - dstY)
  if (visW <= 0 || visH <= 0) return
  commandEncoder.copyTextureToTexture(
    { texture: source, origin: { x: srcX, y: srcY } },
    { texture: dest, origin: { x: dstX, y: dstY } },
    { width: visW, height: visH },
  )
}

const DEPTH_FORMAT: GPUTextureFormat = 'depth24plus'

const MESH_SHADERS: ReadonlyArray<{
  name: string
  frag: string
  vert?: string
  xray?: boolean
}> = [
  { name: 'phong', frag: 'fragment_phong', xray: true },
  { name: 'crevice', frag: 'fragment_crevice', xray: true },
  { name: 'flat', frag: 'fragment_flat', vert: 'vertex_flat', xray: true },
  { name: 'harmonics', frag: 'fragment_harmonics', xray: true },
  { name: 'matte', frag: 'fragment_matte', xray: true },
  { name: 'studio', frag: 'fragment_studio', xray: true },
  { name: 'outline', frag: 'fragment_outline', xray: true },
  { name: 'rim', frag: 'fragment_rim', xray: true },
  { name: 'silhouette', frag: 'fragment_silhouette', xray: true },
  { name: 'toon', frag: 'fragment_toon', xray: true },
  { name: 'vertexColor', frag: 'fragment_vertexColor', xray: true },
]

export default class NVView extends NVViewBase<
  GPUDevice,
  GPUTexture,
  WgpuFrameTarget,
  WgpuFramePass,
  MeshGpuWithShader
> {
  protected readonly _backendName = 'WebGPU' as const
  protected readonly _isWebGPU = true
  protected readonly _cinematicUnavailableMsg =
    'cinematic unavailable; drawing COMPOSITE'

  private get sampleCount(): 1 | 4 {
    return this.isAntiAlias ? 4 : 1
  }

  device: GPUDevice | null = null
  private _deviceLost = false
  private _destroyed = false
  context: GPUCanvasContext | null = null
  preferredCanvasFormat: GPUTextureFormat = 'bgra8unorm'
  msaaTexture: GPUTexture | null = null
  depthTexture: GPUTexture | null = null
  crosshairRenderer = new CrosshairRenderer()
  maxTextureDimension2D = 0
  maxTextureDimension3D = 0
  lineRenderer = new WgpuLineRenderer()
  boxLineRenderer = new BoxLineRenderer()
  compassRenderer = new CompassRenderer()
  polygonRenderer = new PolygonRenderer()
  polygon3DRenderer = new Polygon3DRenderer()
  fontRenderer = new FontRenderer()
  colorbarRenderer = new ColorbarRenderer()
  sliceRenderer = new SliceRenderer()
  volumeRenderer: VolumeRenderer
  meshBindGroupLayout: GPUBindGroupLayout | null = null
  crosscut2BindGroupLayout: GPUBindGroupLayout | null = null
  meshPipelines: Record<string, GPURenderPipeline> | null = null
  meshXRayPipelines: Record<string, GPURenderPipeline> | null = null
  orientCubeGpu: WebGPUMeshGPU | null = null
  thumbnailRenderer = new ThumbnailRenderer()
  slidePlaneRenderer = new SlidePlaneRendererGPU()
  cinematicRenderer = new CinematicRenderer()
  private _boundsColorTexture: GPUTexture | null = null
  private readonly _sceneCapture = new SceneCapture()
  private _depthTextureView: GPUTextureView | null = null
  private _msaaTextureView: GPUTextureView | null = null
  private _uniformScratch = new Float32Array(mesh.MESH_UNIFORM_SIZE / 4)
  private _bench: WGPUBench | null = null

  suppressSubCanvasBounds(): () => void {
    const saved = this._isSubCanvasBounds
    this._isSubCanvasBounds = false
    return () => {
      this._isSubCanvasBounds = saved
    }
  }

  constructor(
    canvas: HTMLCanvasElement,
    model: NVModel,
    options: NVViewOptions = {},
  ) {
    super(canvas, model, options, 'NVView')
    this.volumeRenderer = new VolumeRenderer(defaultMatcap(options.matcaps))
    this.sliceRenderer.setDrawingStore(this.volumeRenderer.drawingStore)
  }

  async init(): Promise<void> {
    await this._initWebGPU()
    await this._createResources()
    await this._createPipelines()
    await this.updateBindGroups()
  }

  async _createPipelines(): Promise<void> {
    const device = this.device
    if (!device) return
    this.meshBindGroupLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
          buffer: {
            type: 'uniform',
            hasDynamicOffset: true,
            minBindingSize: mesh.MESH_UNIFORM_SIZE,
          },
        },
      ],
    })
    const format = this.preferredCanvasFormat
    const msaa = this.sampleCount
    const layoutBGL = this.meshBindGroupLayout
    const meshPipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [layoutBGL],
    })
    this.crosscut2BindGroupLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage' },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.VERTEX,
          buffer: { type: 'read-only-storage', hasDynamicOffset: true },
        },
      ],
    })
    const crosscut2PipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [layoutBGL, this.crosscut2BindGroupLayout],
    })
    const pipelines: Record<string, GPURenderPipeline> = {}
    const xrayPipelines: Record<string, GPURenderPipeline> = {}
    for (const s of MESH_SHADERS) {
      pipelines[s.name] = mesh.createMeshPipeline(
        device,
        format,
        msaa,
        meshPipelineLayout,
        s.frag,
        DEPTH_FORMAT,
        s.vert ?? 'vertex_main',
      )
      if (s.xray) {
        xrayPipelines[s.name] = mesh.createMeshPipeline(
          device,
          format,
          msaa,
          meshPipelineLayout,
          s.frag,
          DEPTH_FORMAT,
          s.vert ?? 'vertex_main',
          'greater',
          false,
        )
      }
    }
    const crosscutPipe = mesh.createMeshPipeline(
      device,
      format,
      msaa,
      meshPipelineLayout,
      'fragment_crosscut',
      DEPTH_FORMAT,
      'vertex_main',
      'always',
      false,
      'none',
    )
    pipelines.crosscut = crosscutPipe
    xrayPipelines.crosscut = crosscutPipe
    pipelines.crosscut2 = mesh.createCrosscut2Pipeline(
      device,
      format,
      msaa,
      crosscut2PipelineLayout,
    )
    pipelines.vertexColorNoDepth = mesh.createMeshPipeline(
      device,
      format,
      msaa,
      meshPipelineLayout,
      'fragment_vertexColor',
      DEPTH_FORMAT,
      'vertex_main',
      'always',
      false,
    )
    this.meshPipelines = pipelines
    this.meshXRayPipelines = xrayPipelines
    this.crosshairRenderer.init(device, layoutBGL)
    this._createOrientCube(device, layoutBGL)
    depthPick.init(
      device,
      this.volumeRenderer.bindLayout,
      this.meshBindGroupLayout,
    )
  }

  _createOrientCube(
    device: GPUDevice,
    bindGroupLayout: GPUBindGroupLayout,
  ): void {
    const { vertexData, indices } = this._createOrientCubeGeometry()
    const vertexBuffer = device.createBuffer({
      size: vertexData.byteLength,
      usage: GPUBufferUsage.VERTEX,
      mappedAtCreation: true,
    })
    new Uint8Array(vertexBuffer.getMappedRange()).set(
      new Uint8Array(vertexData),
    )
    vertexBuffer.unmap()
    const indexBuffer = device.createBuffer({
      size: indices.byteLength,
      usage: GPUBufferUsage.INDEX,
      mappedAtCreation: true,
    })
    new Uint32Array(indexBuffer.getMappedRange()).set(indices)
    indexBuffer.unmap()
    const uniformBuffer = device.createBuffer({
      size: mesh.alignedMeshSize * mesh.MAX_TILES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    const bindGroup = device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: uniformBuffer, size: mesh.MESH_UNIFORM_SIZE },
        },
      ],
    })
    this.orientCubeGpu = {
      vertexBuffer,
      indexBuffer,
      uniformBuffer,
      indexCount: indices.length,
      bindGroup,
      alignedMeshSize: mesh.alignedMeshSize,
    }
  }

  get bench(): WGPUBench {
    if (!this._bench) this._bench = new WGPUBench(this)
    return this._bench
  }

  protected _getDevice(): GPUDevice | null {
    return this.device
  }

  protected _isDeviceLost(): boolean {
    return this._deviceLost
  }

  protected _checkRenderReady(): ViewRenderReady {
    if (
      !this.device ||
      !this.context ||
      !this.depthTexture ||
      this._deviceLost ||
      !this.canvas.parentNode
    ) {
      return 'skip'
    }
    if (this.isBusy || !this.fontRenderer.isReady) return 'retry'
    return 'ok'
  }

  protected _prepareFrameTarget(): WgpuFrameTarget | null {
    const device = this.device
    if (!device || !this.context || !this.depthTexture) return null
    const canvasTexture =
      this._bench?.targetOverride ?? this.context.getCurrentTexture()
    const isSub = !!(this._isSubCanvasBounds && this._boundsColorTexture)
    const colorTarget = isSub
      ? this._boundsColorTexture?.createView()
      : canvasTexture.createView()
    if (!colorTarget) return null
    const resolveTarget =
      this.isAntiAlias && this.msaaTexture ? colorTarget : undefined
    if (this.isAntiAlias && this.msaaTexture && !this._msaaTextureView) {
      this._msaaTextureView = this.msaaTexture.createView()
    }
    const renderView =
      this.isAntiAlias && this._msaaTextureView
        ? this._msaaTextureView
        : colorTarget
    if (!this._depthTextureView) {
      this._depthTextureView = this.depthTexture.createView()
    }
    return {
      device,
      canvasTexture,
      renderView,
      resolveTarget,
      depthView: this._depthTextureView,
      isSub,
    }
  }

  protected _renderThumbnail(target: WgpuFrameTarget, md: NVModel): void {
    const commandEncoder = target.device.createCommandEncoder()
    const pass = commandEncoder.beginRenderPass({
      colorAttachments: [
        {
          view: target.renderView,
          resolveTarget: target.resolveTarget,
          loadOp: 'clear',
          clearValue: md.scene.backgroundColor,
          storeOp: target.resolveTarget ? 'discard' : 'store',
        },
      ],
      depthStencilAttachment: {
        view: target.depthView,
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    })
    pass.setViewport(0, 0, this._boundsWidth, this._boundsHeight, 0.0, 1.0)
    this.thumbnailRenderer.draw(target.device, pass)
    pass.end()
    if (target.isSub) {
      this._copyBoundsToCanvas(commandEncoder, target.canvasTexture)
    }
    markSubmitStart()
    target.device.queue.submit([commandEncoder.finish()])
  }

  protected _setColorbarContentRect(
    device: GPUDevice,
    rect: [number, number, number, number] | null,
  ): void {
    this.colorbarRenderer.setContentRect(device, rect)
  }

  protected _beginMainPass(
    target: WgpuFrameTarget,
    md: NVModel,
  ): WgpuFramePass {
    const commandEncoder = target.device.createCommandEncoder()
    const pass = commandEncoder.beginRenderPass({
      colorAttachments: [
        {
          view: target.renderView,
          resolveTarget: target.resolveTarget,
          loadOp: 'clear',
          clearValue: md.scene.backgroundColor,
          storeOp: target.resolveTarget ? 'discard' : 'store',
        },
      ],
      depthStencilAttachment: {
        view: target.depthView,
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'discard',
      },
    })
    return {
      device: target.device,
      commandEncoder,
      pass,
      canvasTexture: target.canvasTexture,
      isSub: target.isSub,
      cinematicEncoder: null,
      crosshairSlot: 0,
    }
  }

  protected _ensureCinematic(device: GPUDevice): boolean {
    return this.cinematicRenderer.ensure(
      device,
      this.sampleCount,
      this.preferredCanvasFormat,
    )
  }

  protected _prepareCinematic(
    ctx: WgpuFramePass,
    base: NVImage,
    labels: NVImage | null,
    drawn: CinematicDrawing | null,
    opts: CinematicFrameOptions,
    overlay: GPUTexture | null,
    overlayVersion: number,
  ): boolean {
    ctx.cinematicEncoder = ctx.device.createCommandEncoder()
    return this.cinematicRenderer.prepare(
      ctx.cinematicEncoder,
      base,
      labels,
      drawn,
      opts,
      overlay,
      overlayVersion,
    )
  }

  protected _tileRect(ltwh: number[]): number[] {
    return ltwh
  }

  protected _setTileViewport(ctx: WgpuFramePass, ltwh: number[]): void {
    ctx.pass.setViewport(ltwh[0], ltwh[1], ltwh[2], ltwh[3], 0.0, 1.0)
  }

  protected _afterBindTileVolume(ctx: WgpuFramePass): void {
    this.volumeRenderer.updateBindGroup(ctx.device)
  }

  protected _drawChunkedSliceFloor(
    ctx: WgpuFramePass,
    tileIndex: number,
    vol: NVImage,
    floorTex: GPUTexture,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    floorTransform: ChunkSampleTransform,
  ): void {
    this.sliceRenderer.draw(
      ctx.device,
      ctx.pass,
      vol,
      sliceMd,
      mvpMatrix,
      axCorSag,
      sliceFrac,
      tileIndex,
      numVolumes,
      interpolation,
      1,
      0,
      this.model.volume.paqdUniforms,
      this.model.volume.isV1SliceShader,
      {
        volumeTexture: floorTex,
        transform: floorTransform,
        slot: 0,
        chunkIndex: -1,
        useBaseSlot: true,
      },
    )
  }

  protected _drawChunkedSliceTile(
    ctx: WgpuFramePass,
    tileIndex: number,
    vol: NVImage,
    chunked: ActiveChunkedSlice<GPUTexture>,
    ci: number,
    chunkTex: GPUTexture,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    numPaqd: number,
  ): void {
    this.sliceRenderer.draw(
      ctx.device,
      ctx.pass,
      vol,
      sliceMd,
      mvpMatrix,
      axCorSag,
      sliceFrac,
      tileIndex,
      numVolumes,
      interpolation,
      1,
      numPaqd,
      this.model.volume.paqdUniforms,
      this.model.volume.isV1SliceShader,
      {
        volumeTexture: chunkTex,
        transform: chunkSampleTransform(chunked.plan, ci),
        slot: ci,
        chunkIndex: ci,
        overlayTexture: chunked.overlayChunks
          ? chunked.overlayChunks[ci]
          : undefined,
        paqdTexture: chunked.paqdChunks ? chunked.paqdChunks[ci] : undefined,
        fadeAlpha: this.volumeRenderer.activeChunkedSliceFade(ci),
      },
    )
  }

  protected _drawSingleSlice(
    ctx: WgpuFramePass,
    tileIndex: number,
    vol: NVImage,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    numPaqd: number,
  ): void {
    this.sliceRenderer.draw(
      ctx.device,
      ctx.pass,
      vol,
      sliceMd,
      mvpMatrix,
      axCorSag,
      sliceFrac,
      tileIndex,
      numVolumes,
      interpolation,
      1,
      numPaqd,
      this.model.volume.paqdUniforms,
      this.model.volume.isV1SliceShader,
    )
  }

  protected _drawCinematicTile(
    ctx: WgpuFramePass,
    input: CinematicTileInput,
  ): void {
    if (!ctx.cinematicEncoder) return
    this.cinematicRenderer.draw(ctx.cinematicEncoder, ctx.pass, input)
  }

  protected _drawVolume3D(
    ctx: WgpuFramePass,
    tileIndex: number,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
    volScale: number[],
    rayDir: Float32Array,
    numVolumes: number,
    backOpacity: number,
  ): void {
    const md = this.model
    this.volumeRenderer.draw(
      ctx.device,
      ctx.pass,
      tileIndex,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale as unknown as Float32Array,
      rayDir,
      md.volume.illumination,
      numVolumes,
      md.scene.clipPlaneColor,
      md.clipPlanes,
      md.scene.isClipPlaneCutaway,
      md.volume.paqdUniforms,
      md.volume.transmittanceCutoff,
      backOpacity,
    )
  }

  protected _drawOverlayChunked3D(
    ctx: WgpuFramePass,
    tileIndex: number,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
    volScale: number[],
    rayDir: Float32Array,
    numVolumes: number,
  ): void {
    const md = this.model
    this.volumeRenderer.drawOverlayChunked(
      ctx.device,
      ctx.pass,
      tileIndex,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale as unknown as Float32Array,
      rayDir,
      md.volume.illumination,
      numVolumes,
      md.scene.clipPlaneColor,
      md.clipPlanes,
      md.scene.isClipPlaneCutaway,
      md.volume.paqdUniforms,
      md.volume.transmittanceCutoff,
    )
  }

  protected _drawTileCrosshair(
    ctx: WgpuFramePass,
    tileIndex: number,
    tileCount: number,
    axCorSag: number,
    chRadiusMM: number,
    chMvp: Float32Array,
    normalMatrix: Float32Array,
    hiddenAlpha: number,
  ): number {
    const pipeline = this.meshPipelines?.phong
    if (!pipeline) return -1
    const chSlot = ctx.crosshairSlot++
    this.crosshairRenderer.update(this.model, chRadiusMM, chSlot)
    this.crosshairRenderer.draw(
      ctx.device,
      ctx.pass,
      pipeline,
      chMvp,
      normalMatrix,
      tileIndex,
      axCorSag,
      chSlot,
    )
    const hiddenTile = tileIndex + tileCount
    const hiddenPipeline = this.meshXRayPipelines?.phong
    if (hiddenAlpha > 0 && hiddenPipeline && hiddenTile < mesh.MAX_TILES) {
      this.crosshairRenderer.drawXRay(
        ctx.device,
        ctx.pass,
        hiddenPipeline,
        chMvp,
        normalMatrix,
        hiddenTile,
        axCorSag,
        hiddenAlpha,
        chSlot,
      )
    }
    return chSlot
  }

  private _writeMeshUniform(
    device: GPUDevice,
    mGpu: MeshGpuWithShader,
    m: NVMesh,
    slotIndex: number,
    mvp: Float32Array,
    normalMatrix: Float32Array,
    opacity: number,
    ccMM: number[],
    ccPlanes: Float32Array,
  ): number | null {
    if (!mGpu.uniformBuffer) return null
    const meshStride = mGpu.alignedMeshSize ?? mesh.alignedMeshSize
    const dynamicOffset = Math.trunc(slotIndex * meshStride)
    if (!Number.isFinite(dynamicOffset)) return null
    const s = this._uniformScratch
    s.set(mvp, 0)
    s.set(normalMatrix, 16)
    s.set(m.clipPlane as ArrayLike<number>, 32)
    s[36] = opacity
    s.set(meshMaterial(m), 37)
    s.set(ccMM, 40)
    s.set(ccPlanes, 44)
    device.queue.writeBuffer(mGpu.uniformBuffer, dynamicOffset, s)
    return dynamicOffset
  }

  protected _drawTileMeshes(
    ctx: WgpuFramePass,
    tileIndex: number,
    tileCount: number,
    axCorSag: number,
    ltwh: number[],
    meshes: NVMesh[],
    mvpMatrix: Float32Array,
    meshMvp: Float32Array,
    normalMatrix: Float32Array,
    hasSlab: boolean,
    isSlice: boolean,
    ccMM: number[],
    ccPlanes: Float32Array,
    xrayAlpha: number,
    chMvp: Float32Array,
    chSlot: number,
  ): void {
    const { device, pass } = ctx
    const setDepthMax = (z: number) =>
      pass.setViewport(ltwh[0], ltwh[1], ltwh[2], ltwh[3], 0, z)
    if (hasSlab) setDepthMax(NVTransforms.SLAB_DEPTH_MAX)
    if (meshes.length > 0 && this.meshPipelines) {
      for (const m of meshes) {
        const mGpu = this._getMeshGpu(m)
        if (!mGpu?.uniformBuffer || !mGpu.vertexBuffer || !mGpu.indexBuffer)
          continue
        const shaderType =
          (isSlice && mGpu.sliceShaderType) || mGpu.shaderType || 'phong'
        const isCrosscut2 = shaderType === 'crosscut2'
        const dynamicOffset = this._writeMeshUniform(
          device,
          mGpu,
          m,
          tileIndex,
          isCrosscut2 ? mvpMatrix : meshMvp,
          normalMatrix,
          m.opacity ?? 1.0,
          ccMM,
          ccPlanes,
        )
        if (dynamicOffset === null) continue
        const pipeline = this.meshPipelines[shaderType]
        if (!pipeline) continue
        pass.setPipeline(pipeline)
        pass.setBindGroup(0, mGpu.bindGroup, [dynamicOffset])
        if (!isCrosscut2) {
          pass.setVertexBuffer(0, mGpu.vertexBuffer)
          pass.setIndexBuffer(mGpu.indexBuffer, 'uint32')
          pass.drawIndexed(mGpu.indexCount)
        } else if (this.crosscut2BindGroupLayout) {
          mesh.drawCrosscut2(
            device,
            pass,
            this.crosscut2BindGroupLayout,
            m,
            mGpu,
            ccPlanes,
            tileIndex,
            tileCount,
          )
        }
      }
    }
    if (hasSlab) setDepthMax(1)
    const xrayTile = tileIndex + tileCount
    if (xrayAlpha > 0 && this.meshXRayPipelines) {
      if (chSlot >= 0) {
        const xPipeline = this.meshXRayPipelines.phong
        if (xPipeline) {
          this.crosshairRenderer.drawXRay(
            device,
            pass,
            xPipeline,
            chMvp,
            normalMatrix,
            xrayTile,
            axCorSag,
            xrayAlpha,
            chSlot,
          )
        }
      }
      if (meshes.length > 0) {
        if (hasSlab) setDepthMax(NVTransforms.SLAB_DEPTH_MAX)
        for (const m of meshes) {
          const mGpu = this._getMeshGpu(m)
          if (!mGpu?.uniformBuffer || !mGpu.vertexBuffer || !mGpu.indexBuffer)
            continue
          const dynamicOffset = this._writeMeshUniform(
            device,
            mGpu,
            m,
            xrayTile,
            meshMvp,
            normalMatrix,
            (m.opacity ?? 1.0) * xrayAlpha,
            ccMM,
            ccPlanes,
          )
          if (dynamicOffset === null) continue
          const shaderType =
            (isSlice && mGpu.sliceShaderType) || mGpu.shaderType || 'phong'
          const xPipeline = this.meshXRayPipelines[shaderType]
          if (xPipeline) {
            pass.setPipeline(xPipeline)
            pass.setBindGroup(0, mGpu.bindGroup, [dynamicOffset])
            pass.setVertexBuffer(0, mGpu.vertexBuffer)
            pass.setIndexBuffer(mGpu.indexBuffer, 'uint32')
            pass.drawIndexed(mGpu.indexCount)
          }
        }
        if (hasSlab) setDepthMax(1)
      }
    }
  }

  protected _drawAnnotations3D(
    ctx: WgpuFramePass,
    ann3DData: NVAnnotation.Annotation3DRenderData,
    mvpMatrix: Float32Array,
  ): void {
    this.polygon3DRenderer.draw(ctx.device, ctx.pass, ann3DData, mvpMatrix)
    this.polygon3DRenderer.drawXRay(
      ctx.device,
      ctx.pass,
      ann3DData,
      mvpMatrix,
      0.5,
    )
  }

  protected _drawSlidePlane(
    ctx: WgpuFramePass,
    mvpMatrix: Float32Array,
    drawn: SlidePlaneTile[],
    slidePlane: SlidePlaneState,
  ): void {
    this.slidePlaneRenderer.draw(
      ctx.device,
      ctx.pass,
      mvpMatrix,
      drawn,
      slidePlane.slide,
      slidePlane.pixelToWorld,
    )
    if (slidePlane.annotation) {
      this.slidePlaneRenderer.drawAnnotation(
        ctx.device,
        ctx.pass,
        mvpMatrix,
        slidePlane.annotation,
      )
    }
  }

  protected _canDrawOrientCube(): boolean {
    return this.orientCubeGpu !== null && this.meshPipelines !== null
  }

  protected _drawOrientCube(
    ctx: WgpuFramePass,
    tileIndex: number,
    cubeMVP: Float32Array,
  ): void {
    const gpu = this.orientCubeGpu
    const pipeline = this.meshPipelines?.vertexColorNoDepth
    if (!gpu || !pipeline) return
    const identNorm = mat4.create()
    const dynamicOffset = Math.trunc(tileIndex * (gpu.alignedMeshSize ?? 0))
    const s = this._uniformScratch
    s.set(cubeMVP, 0)
    s.set(identNorm as unknown as ArrayLike<number>, 16)
    s.fill(0, 32)
    s[36] = 1.0
    ctx.device.queue.writeBuffer(
      gpu.uniformBuffer as GPUBuffer,
      dynamicOffset,
      s,
    )
    ctx.pass.setPipeline(pipeline)
    ctx.pass.setBindGroup(0, gpu.bindGroup, [dynamicOffset])
    ctx.pass.setVertexBuffer(0, gpu.vertexBuffer as GPUBuffer)
    ctx.pass.setIndexBuffer(gpu.indexBuffer as GPUBuffer, 'uint32')
    ctx.pass.drawIndexed(gpu.indexCount)
  }

  protected _drawCompasses(
    ctx: WgpuFramePass,
    compasses: SliceCompass[],
  ): void {
    this.compassRenderer.draw(ctx.device, ctx.pass, compasses)
  }

  protected _setFullViewport(ctx: WgpuFramePass): void {
    ctx.pass.setViewport(0, 0, this._boundsWidth, this._boundsHeight, 0.0, 1.0)
  }

  protected _drawColorbars(ctx: WgpuFramePass): void {
    this.colorbarRenderer.draw(ctx.device, ctx.pass)
  }

  protected _drawPolygonsAndText(
    ctx: WgpuFramePass,
    annotation: NVAnnotation.AnnotationRenderData | null,
    labels: GlyphBatch[],
  ): void {
    if (annotation) this.polygonRenderer.draw(ctx.device, ctx.pass, annotation)
    this.fontRenderer.draw(ctx.device, ctx.pass, labels)
  }

  protected _drawLinesAndBoxes(
    ctx: WgpuFramePass,
    lines: LineData[],
    boxEdges: Float32Array<ArrayBuffer> | null,
    boxTiles: BoxTile[],
  ): void {
    const bw = this._boundsWidth
    const bh = this._boundsHeight
    this.lineRenderer.draw(
      ctx.device,
      ctx.pass,
      this.preferredCanvasFormat,
      this.sampleCount,
      DEPTH_FORMAT,
      lines,
      bw,
      bh,
    )
    if (boxEdges) {
      const tw = ctx.isSub ? bw : ctx.canvasTexture.width
      const th = ctx.isSub ? bh : ctx.canvasTexture.height
      this.boxLineRenderer.draw(
        ctx.device,
        ctx.pass,
        boxEdges,
        boxTiles,
        tw,
        th,
      )
      ctx.pass.setViewport(0, 0, bw, bh, 0, 1)
      ctx.pass.setScissorRect(0, 0, tw, th)
    }
  }

  protected _finishFrame(ctx: WgpuFramePass, settled: boolean): void {
    const handle = this._sceneCapture.handle(
      ctx.device,
      ctx.commandEncoder,
      ctx.pass,
      ctx.isSub ? (this._boundsColorTexture as GPUTexture) : ctx.canvasTexture,
      this.preferredCanvasFormat,
      this.sampleCount,
      DEPTH_FORMAT,
    )
    if (this.overlayDraw) {
      this.overlayDraw({
        handle,
        bounds: {
          x: this._boundsOffsetX,
          y: this._boundsOffsetY,
          width: this._boundsWidth,
          height: this._boundsHeight,
        },
        dpr: this._dpr,
        settled,
      })
    }
    handle.pass.end()
    if (ctx.isSub) {
      this._copyBoundsToCanvas(ctx.commandEncoder, ctx.canvasTexture)
    }
    markSubmitStart()
    ctx.device.queue.submit(
      ctx.cinematicEncoder
        ? [ctx.cinematicEncoder.finish(), ctx.commandEncoder.finish()]
        : [ctx.commandEncoder.finish()],
    )
    markEnd()
  }

  protected _scheduleCinematicRefine(ctx: WgpuFramePass): void {
    ctx.device.queue
      .onSubmittedWorkDone()
      .then(() => {
        requestAnimationFrame(() => {
          this._cinematicScheduled = false
          if (!this._destroyed) this.render()
        })
      })
      .catch(() => {
        this._cinematicScheduled = false
      })
  }

  protected async _buildColorbars(device: GPUDevice): Promise<void> {
    await this.colorbarRenderer.buildColorbars(
      device,
      this.model.collectColorbars(),
      this.model.scene.backgroundColor,
    )
  }

  protected _clearOverlay(): void {
    this.volumeRenderer.clearOverlay()
  }

  protected async _maskOverlayByBackground(device: GPUDevice): Promise<void> {
    await this.volumeRenderer.maskOverlayByBackground(device)
  }

  protected override _afterVolumeBindings(device: GPUDevice): void {
    this.volumeRenderer.updateBindGroup(device)
    if (this.volumeRenderer.volumeTexture) {
      this.sliceRenderer.updateBindGroup(
        device,
        this.volumeRenderer.volumeTexture,
        this.volumeRenderer.sliceOverlayTexture,
        this.volumeRenderer.paqdTexture,
        this.volumeRenderer.paqdLutTexture,
      )
    }
  }

  protected override _afterDrawingChange(
    device: GPUDevice,
    needsRebind: boolean,
  ): void {
    if (!needsRebind) return
    this.sliceRenderer.invalidateDrawingBindGroups()
    if (this.volumeRenderer.volumeTexture) {
      this.sliceRenderer.updateBindGroup(
        device,
        this.volumeRenderer.volumeTexture,
        this.volumeRenderer.sliceOverlayTexture,
        this.volumeRenderer.paqdTexture,
        this.volumeRenderer.paqdLutTexture,
      )
    }
    this.volumeRenderer.updateBindGroup(device)
  }

  protected _destroyDrawing(): void {
    this.volumeRenderer.destroyDrawing()
    this.sliceRenderer.invalidateDrawingBindGroups()
  }

  protected override _canRebuildMeshes(
    device: GPUDevice | null,
  ): device is GPUDevice {
    return device !== null && this.meshBindGroupLayout !== null
  }

  protected _writeMeshVertices(
    device: GPUDevice,
    m: NVMesh,
    gpu: MeshGpuWithShader,
  ): boolean {
    return mesh.writeMeshVertices(device, m, gpu)
  }

  protected _uploadMeshGpu(
    device: GPUDevice,
    m: NVMesh,
    shaderType: string,
    sliceShaderType: string,
    uploadStamp: MeshUploadStamp,
  ): MeshGpuWithShader {
    const layout = this.meshBindGroupLayout as GPUBindGroupLayout
    const gpuData = mesh.uploadMeshGPU(device, m, { shaderType })
    const uniformBuffer = gpuData.uniformBuffer
    return {
      vertexBuffer: gpuData.vertexBuffer,
      indexBuffer: gpuData.indexBuffer,
      uniformBuffer,
      indexCount: gpuData.indexCount,
      bindGroup: uniformBuffer
        ? device.createBindGroup({
            layout,
            entries: [
              {
                binding: 0,
                resource: {
                  buffer: uniformBuffer,
                  size: mesh.MESH_UNIFORM_SIZE,
                },
              },
            ],
          })
        : null,
      alignedMeshSize: mesh.alignedMeshSize,
      shaderType,
      sliceShaderType,
      uploadStamp,
    }
  }

  protected _destroyMeshGpu(
    _device: GPUDevice | null,
    gpu: MeshGpuWithShader,
  ): void {
    mesh.destroyMesh(gpu)
  }

  protected override _canDepthPickTile(
    tile: SliceTile,
    hit: ViewHitTest,
  ): boolean {
    return hit.isRender || !!tile.screen
  }

  protected async _runDepthPick(
    device: GPUDevice,
    tile: SliceTile,
    hit: ViewHitTest,
    _x: number,
    _y: number,
    mvpMatrix: mat4,
    normalMatrix: mat4,
    rayDir: vec3,
    volumes: NVImage[],
    stack: boolean,
    includeVolume: boolean,
    meshes: NVMesh[],
  ): Promise<DepthPickResult | null> {
    const ltwh = tile.leftTopWidthHeight as number[]
    const md = this.model
    const pickMVP = depthPick.buildPickMVP(
      hit.normalizedX,
      hit.normalizedY,
      ltwh[2],
      ltwh[3],
      mvpMatrix as Float32Array,
    )
    const vr = this.volumeRenderer
    let volumeUniformData: Float32Array | null = null
    if (includeVolume) {
      const matRAS = volumes[0].matRAS
      const volScale = volumes[0].volScale
      const volumeTexture = vr.volumeTexture
      if (matRAS && volScale && volumeTexture) {
        const volumeTexDimsFull = [
          volumeTexture.width,
          volumeTexture.height,
          volumeTexture.depthOrArrayLayers,
        ]
        const renderParamPadding = [
          md.scene.clipPlaneOverlay ? 1.0 : 0.0,
          1.0,
          md.volume.renderMode,
          0,
          1.0,
          0,
          stack ? 0 : 1.0,
        ]
        const sliceFrac = vr.sliceFrac
        const identityChunkUniforms = [
          ...volumeTexDimsFull,
          1,
          0,
          0,
          0,
          sliceFrac[0],
          1,
          1,
          1,
          sliceFrac[1],
          0,
          0,
          0,
          sliceFrac[2],
          1,
          1,
          1,
          md.volume.isAlphaClipDark ? 1 : 0,
          ...volumeTexDimsFull,
          1,
        ]
        volumeUniformData = new Float32Array([
          ...pickMVP,
          ...(normalMatrix as Float32Array),
          ...(matRAS as Float32Array),
          ...volScale,
          1.0,
          ...(rayDir as Float32Array),
          1.0,
          md.volume.illumination,
          Math.min(volumes.length, 2),
          md.scene.isClipPlaneCutaway ? 1.0 : 0.0,
          0.0,
          ...md.scene.clipPlaneColor,
          ...md.clipPlanes,
          ...md.volume.paqdUniforms,
          0.95,
          ...renderParamPadding,
          ...identityChunkUniforms,
        ])
      }
    }
    const meshDrawParams: depthPick.DepthPickDrawParams['meshes'] = []
    for (const m of meshes) {
      const mGpu = this._getMeshGpu(m)
      if (!mGpu?.uniformBuffer || !mGpu.vertexBuffer || !mGpu.indexBuffer)
        continue
      meshDrawParams.push({
        bindGroup: mGpu.bindGroup,
        vertexBuffer: mGpu.vertexBuffer,
        indexBuffer: mGpu.indexBuffer,
        indexCount: mGpu.indexCount,
        uniformBuffer: mGpu.uniformBuffer,
        uniformData: new Float32Array([
          ...pickMVP,
          ...(normalMatrix as Float32Array),
          ...m.clipPlane,
          m.opacity ?? 1.0,
          0.0,
          0.0,
          0.0,
          0.0,
          0.0,
          0.0,
          0.0,
        ]),
        alignedSize: mGpu.alignedMeshSize ?? mesh.alignedMeshSize,
      })
    }
    return depthPick.pick({
      device,
      volumeBindGroup: vr.bindGroup,
      volumeVertexBuffer: vr.vertexBuffer,
      volumeIndexBuffer: vr.indexBuffer,
      volumeIndexCount: vr.cube.indices.length,
      volumeParamsBuffer: vr.paramsBuffer,
      volumeUniformData,
      meshes: meshDrawParams,
    })
  }

  private _copyBoundsToCanvas(
    commandEncoder: GPUCommandEncoder,
    canvasTexture: GPUTexture,
  ): void {
    const cw = canvasTexture.width
    const ch = canvasTexture.height
    const bt = this._boundsColorTexture as GPUTexture
    if (!this._isBoundsOffscreen) {
      copyBoundsRect(
        commandEncoder,
        bt,
        canvasTexture,
        cw,
        ch,
        this._boundsOffsetX,
        this._boundsOffsetY,
        this._boundsWidth,
        this._boundsHeight,
      )
    }
    const shared = sharedGPUContexts.get(this.canvas)
    if (shared) {
      for (const sibling of shared.views) {
        if (sibling === this || sibling._isBoundsOffscreen) continue
        const st = sibling._boundsColorTexture
        if (st && sibling._isSubCanvasBounds) {
          copyBoundsRect(
            commandEncoder,
            st,
            canvasTexture,
            cw,
            ch,
            sibling._boundsOffsetX,
            sibling._boundsOffsetY,
            sibling._boundsWidth,
            sibling._boundsHeight,
          )
        }
      }
    }
  }

  async _initWebGPU(): Promise<void> {
    if (!navigator.gpu) throw new Error('WebGPU not supported in this browser')
    const shared = sharedGPUContexts.get(this.canvas)
    if (shared) {
      this.device = shared.device
      this.context = shared.context
      this.preferredCanvasFormat = shared.format
      this.maxTextureDimension2D = shared.maxTextureDimension2D
      this.maxTextureDimension3D = shared.maxTextureDimension3D
      shared.refCount++
      shared.views.add(this)
      return
    }
    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) throw new Error('Failed to get WebGPU adapter')

    this.maxTextureDimension2D = adapter.limits.maxTextureDimension2D
    this.maxTextureDimension3D = adapter.limits.maxTextureDimension3D
    const adapterInfo = (
      adapter as unknown as { info?: { architecture?: string } }
    ).info
    const arch = adapterInfo?.architecture ?? 'unknown'
    const preferredBufferSize = 4294967292
    const maxBufferSize = Math.min(
      adapter.limits.maxBufferSize,
      preferredBufferSize,
    )
    const maxStorageBufferBindingSize = Math.min(
      adapter.limits.maxStorageBufferBindingSize,
      preferredBufferSize,
    )
    if (adapter.limits.maxBufferSize < preferredBufferSize) {
      log.warn(
        `GPU maxBufferSize is ${adapter.limits.maxBufferSize} (< 4 GB): large volumes may fail`,
      )
    }
    log.info(
      `WebGPU via ${arch} maxTexture 2D:${this.maxTextureDimension2D} 3D:${this.maxTextureDimension3D} maxBuffer:${maxBufferSize} antiAlias:${this.isAntiAlias} ${version}`,
    )
    this.device = await adapter.requestDevice({
      requiredFeatures: adapter.features.has('timestamp-query')
        ? ['timestamp-query']
        : [],
      requiredLimits: {
        maxBufferSize,
        maxStorageBufferBindingSize,
        maxTextureDimension2D: this.maxTextureDimension2D,
        maxTextureDimension3D: this.maxTextureDimension3D,
      },
    })
    void this.device.lost.then((info) => {
      this._deviceLost = true
      if (info.reason === 'destroyed' || this._destroyed) return
      log.error(
        `WebGPU device lost (${info.reason}): ${info.message}. Likely GPU ` +
          'out of memory — reduce maxChunkResidencyBytes or use a coarser level.',
      )
      this.onContextLost?.()
    })
    this.context = this.canvas.getContext('webgpu')
    if (!this.context) {
      throw new Error('Unable to initialize WebGPU context')
    }
    this.preferredCanvasFormat = navigator.gpu.getPreferredCanvasFormat()
    this.context.configure({
      device: this.device,
      format: this.preferredCanvasFormat,
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.COPY_SRC,
      alphaMode: 'premultiplied',
    })
    sharedGPUContexts.set(this.canvas, {
      device: this.device,
      context: this.context,
      format: this.preferredCanvasFormat,
      maxTextureDimension2D: this.maxTextureDimension2D,
      maxTextureDimension3D: this.maxTextureDimension3D,
      refCount: 1,
      views: new Set([this]),
    })
  }

  async _createResources(): Promise<void> {
    if (!this.device) return
    const msaaCount = this.sampleCount
    const dpr = effectiveDevicePixelRatio(this.forceDevicePixelRatio)
    await this.boxLineRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    await this.compassRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    await this.polygonRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    this.polygonRenderer.resize(
      this.device,
      this.canvas.width,
      this.canvas.height,
    )
    await this.polygon3DRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    await this.fontRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
      this.options.font,
    )
    this.fontRenderer.resize(
      this.device,
      this.canvas.width,
      this.canvas.height,
      dpr,
      this.model.ui.fontScale,
      this.model.ui.fontMinSize,
    )
    await this.colorbarRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    this.colorbarRenderer.resize(
      this.device,
      this.canvas.width,
      this.canvas.height,
      this.fontRenderer.fontPx,
    )
    await this.thumbnailRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    await this.sliceRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    this.slidePlaneRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
    )
    const deviceLimit = Math.min(
      this.maxTextureDimension3D,
      maxBlendSliceDim(this.device.limits),
    )
    const { chunkLimit, chunkResidencyBytes } =
      this._resolveChunkOptions(deviceLimit)
    await this.volumeRenderer.init(
      this.device,
      this.preferredCanvasFormat,
      msaaCount,
      chunkLimit,
      chunkResidencyBytes,
    )
    this._applyChunkFadeMs()
  }

  resize(): void {
    if (!this.device || !this.context) return
    if (!this.canvas.parentNode) return
    const dpr = effectiveDevicePixelRatio(this.forceDevicePixelRatio)
    const rect = this.canvas.getBoundingClientRect()
    const newW = Math.max(1, Math.floor(rect.width * dpr))
    const newH = Math.max(1, Math.floor(rect.height * dpr))
    const canvasChanged =
      this.canvas.width !== newW || this.canvas.height !== newH
    if (canvasChanged) {
      this.canvas.width = newW
      this.canvas.height = newH
      this.context.configure({
        device: this.device,
        format: this.preferredCanvasFormat,
        usage:
          GPUTextureUsage.RENDER_ATTACHMENT |
          GPUTextureUsage.COPY_DST |
          GPUTextureUsage.COPY_SRC,
        alphaMode: 'premultiplied',
      })
    }
    this._resizeSelf(dpr)
    if (canvasChanged) {
      const shared = sharedGPUContexts.get(this.canvas)
      if (shared) {
        for (const sibling of shared.views) {
          if (sibling === this) continue
          sibling._resizeSelf(dpr)
          sibling.render()
        }
      }
    }
    this.render()
  }

  private _resizeSelf(dpr: number): void {
    this._dpr = dpr
    this._computeBoundsPixels()
    const bw = this._boundsWidth
    const bh = this._boundsHeight
    this._updateMultisampleTarget()
    this.polygonRenderer.resize(this.device as GPUDevice, bw, bh)
    this.fontRenderer.resize(
      this.device as GPUDevice,
      bw,
      bh,
      dpr,
      this.model.ui.fontScale,
      this.model.ui.fontMinSize,
    )
    this.colorbarRenderer.resize(
      this.device as GPUDevice,
      bw,
      bh,
      this.fontRenderer.fontPx,
    )
    this.thumbnailRenderer.resize(this.device as GPUDevice, bw, bh)
  }

  _updateMultisampleTarget(): void {
    if (!this.device) return
    const tw = this._boundsWidth || this.canvas.width
    const th = this._boundsHeight || this.canvas.height
    if (this.isAntiAlias) {
      if (
        !this.msaaTexture ||
        this.msaaTexture.width !== tw ||
        this.msaaTexture.height !== th
      ) {
        if (this.msaaTexture) this.msaaTexture.destroy()
        this._msaaTextureView = null
        this.msaaTexture = this.device.createTexture({
          size: [tw, th],
          sampleCount: this.sampleCount,
          format: this.preferredCanvasFormat,
          usage: GPUTextureUsage.RENDER_ATTACHMENT,
        })
      }
    } else if (this.msaaTexture) {
      this.msaaTexture.destroy()
      this.msaaTexture = null
      this._msaaTextureView = null
    }
    if (this._isSubCanvasBounds && !this._isBoundsOffscreen) {
      if (
        !this._boundsColorTexture ||
        this._boundsColorTexture.width !== tw ||
        this._boundsColorTexture.height !== th
      ) {
        if (this._boundsColorTexture) this._boundsColorTexture.destroy()
        this._boundsColorTexture = this.device.createTexture({
          size: [tw, th],
          format: this.preferredCanvasFormat,
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
        })
      }
    } else if (this._boundsColorTexture) {
      this._boundsColorTexture.destroy()
      this._boundsColorTexture = null
    }
    this._updateDepthTexture()
  }

  _updateDepthTexture(): void {
    if (!this.device) return
    const tw = this._boundsWidth || this.canvas.width
    const th = this._boundsHeight || this.canvas.height
    const samples = this.sampleCount
    if (
      this.depthTexture &&
      this.depthTexture.width === tw &&
      this.depthTexture.height === th &&
      this.depthTexture.sampleCount === samples
    ) {
      return
    }
    if (this.depthTexture) this.depthTexture.destroy()
    this._depthTextureView = null
    this.depthTexture = this.device.createTexture({
      size: [tw, th],
      format: DEPTH_FORMAT,
      sampleCount: samples,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
  }

  destroy(): void {
    this._destroyed = true
    this._sceneCapture.destroy()
    this.onChunkStream = null
    for (const vol of this.model.getVolumes()) {
      if (vol.gpu) delete vol.gpu
    }
    this._destroyMeshResources()
    this.crosshairRenderer.destroy()
    if (this.orientCubeGpu) {
      mesh.destroyMesh(this.orientCubeGpu)
      this.orientCubeGpu = null
    }
    this._bench?.destroy()
    this._bench = null
    if (this.msaaTexture) {
      this.msaaTexture.destroy()
      this.msaaTexture = null
    }
    this._msaaTextureView = null
    if (this._boundsColorTexture) {
      this._boundsColorTexture.destroy()
      this._boundsColorTexture = null
    }
    if (this.depthTexture) {
      this.depthTexture.destroy()
      this.depthTexture = null
    }
    this._depthTextureView = null
    this.lineRenderer.destroy()
    this.boxLineRenderer.destroy()
    this.compassRenderer.destroy()
    this.polygonRenderer.destroy()
    this.polygon3DRenderer.destroy()
    this.fontRenderer.destroy()
    this.colorbarRenderer.destroy()
    this.thumbnailRenderer.destroy()
    this.cinematicRenderer.destroy()
    this.sliceRenderer.destroy()
    this.slidePlaneRenderer.destroy()
    this.volumeRenderer.destroy()
    const shared = sharedGPUContexts.get(this.canvas)
    // A view that failed before joining must not release a sibling's share.
    if (shared?.views.delete(this)) {
      shared.refCount--
      if (shared.refCount <= 0) {
        sharedGPUContexts.delete(this.canvas)
      }
    }
    // Device-wide caches serve every view on the canvas: the last one frees them.
    if (
      this.device &&
      sharedGPUContexts.get(this.canvas)?.device !== this.device
    ) {
      depthPick.destroy(this.device)
      wgpu.destroy(this.device)
    }
    this.device = null
    this.context = null
    this.meshBindGroupLayout = null
    this.meshPipelines = null
    this.meshXRayPipelines = null
  }
}
