import { buildLine, type LineData } from '@niivue/uikit'
import { mat4, type vec3 } from 'gl-matrix'
import type { VoxelBox } from '@/drawing/voxelBox'
import { log } from '@/logger'
import * as NVTransforms from '@/math/NVTransforms'
import { deg2rad } from '@/math/NVTransforms'
import { generateNormals } from '@/mesh/NVMesh'
import * as NVShapes from '@/mesh/NVShapes'
import { packVertices } from '@/mesh/vertexFormat'
import * as NVConstants from '@/NVConstants'
import type { ChunkStreamCounts, ChunkStreamDetail } from '@/NVEvents'
import { bareName } from '@/NVLoader'
import type NVModel from '@/NVModel'
import type { NVImage, NVMesh, NVViewOptions, ViewHitTest } from '@/NVTypes'
import {
  beginSlidePlaneFrame,
  resolveSlidePlaneTiles,
  type SlidePlaneState,
  type SlidePlaneTile,
} from '@/slide/slidePlane'
import type { ChunkStackFuse, StackBlends } from '@/view/chunkStackFuse'
import {
  isMeshUploadCurrent,
  type MeshRebuild,
  type MeshUploadStamp,
  meshUploadStamp,
  planMeshSync,
  stampAfterVertexWrite,
} from '@/view/meshGpuSync'
import * as NVAnnotation from '@/view/NVAnnotation'
import { type BoxTile, packBoxEdges } from '@/view/NVBoxEdges'
import {
  type CinematicDrawing,
  type CinematicFrameOptions,
  type CinematicPaqd,
  type CinematicTileInput,
  canUseCinematicOverlays,
  cinematicDrawing,
  cinematicOptionsForFrame,
  findLabelVolume,
  hasScalarIntensity,
} from '@/view/NVCinematic'
import { crosscutMM, crosscutPlanes } from '@/view/NVCrosscut'
import { crosshairMvp, hiddenArmAlpha } from '@/view/NVCrosshair'
import type { GlyphBatch } from '@/view/NVFont'
import type { NVFontRenderer } from '@/view/NVFontRenderer'
import {
  appendFrameLines,
  buildOverlayText,
  type ColorbarSource,
  type FrameLayout,
  layoutFrame,
} from '@/view/NVFrameOverlay'
import type * as NVGraph from '@/view/NVGraph'
import type * as NVLegend from '@/view/NVLegend'
import { isMeshDrawn } from '@/view/NVMeshVisibility'
import type { OverlayFrame } from '@/view/NVOverlayHook'
import { markCpuStart, markEnd, markSubmitStart } from '@/view/NVPerfMarks'
import { pickChunkedVolumeMM, tilePickMatrices } from '@/view/NVPickVolume'
import {
  buildPlaneOutline3DRenderData,
  mergeRenderData,
} from '@/view/NVPlaneOutline'
import { type SliceCompass, sliceCompasses } from '@/view/NVSliceCompass'
import type { SliceTile } from '@/view/NVSliceLayout'
import * as NVSliceLayout from '@/view/NVSliceLayout'
import * as NVUILayout from '@/view/NVUILayout'
import { computeBoundsPixels, hitTestTiles } from '@/view/NVViewBounds'
import {
  drawnOpacity,
  isChannelStackActive,
  isVolumeDrawn,
} from '@/view/NVVolumeVisibility'
import { orientationTextPlacements } from '@/view/orientationLabels'
import type { RgbaGrid } from '@/view/planeVisibility'
import {
  type SliceFrameState,
  syncVolumeFrameState,
  type VolumeFrameState,
} from '@/view/volumeFrameState'
import {
  type UpdateBindGroupsOptions,
  volumeUpdateScope,
} from '@/view/volumeUpdateScope'
import { CHUNK_RETRY_MS } from '@/volume/ChunkResidency'
import {
  type ChunkPlan,
  type ChunkSampleTransform,
  chunksCrossingSlice,
  identityChunkSampleTransform,
} from '@/volume/chunking'
import {
  type SliceInterpolation,
  sliceInterpolation,
} from '@/volume/interpolation'
import { volumeCacheKey } from '@/volume/orientChunked'
import { sceneUnit } from '@/volume/utils'

export interface VolumeRendererLike<TDev, TTex> extends VolumeFrameState {
  chunkFadeMs: number
  overlayAlphaBlend: number
  overlayColorBlend: number
  isNearestForced: boolean
  overlayKeepsColormapAlpha: boolean
  isOverlayLinear: boolean
  wantedStackBlends: StackBlends
  readonly hasWeightedStack: boolean
  hasStackBlends(want: StackBlends): boolean
  freeStackBlends(dev: TDev, want: StackBlends): boolean
  clipPlaneOverlay: boolean
  readonly overlayTexture: TTex | null
  readonly placeholderOverlay: TTex | null
  readonly paqdTexture: TTex | null
  readonly paqdLutTexture: TTex | null
  readonly paqdChunks: TTex[] | null
  readonly coarseFloorTexture: TTex | null
  readonly renderFloorVolume: NVImage | null
  readonly coarseFloorDims: [number, number, number] | null
  readonly hasChunkedVolume: boolean
  readonly paqdPickGrid: RgbaGrid | null
  readonly fadeActive: boolean
  beginChunkFrame(): void
  endChunkFrame(): void
  hasVolume(): boolean
  bindCachedVolume(key: string): boolean
  getActiveChunkedSlice(): ActiveChunkedSlice<TTex> | null
  activeChunkedSliceFade(chunkIndex: number): number
  requestVisibleChunksInView(
    crossing: readonly number[],
    mvpMatrix: Float32Array,
    matRAS: Float32Array,
  ): void
  requestChunksInFrustum(
    mvpMatrix: Float32Array,
    matRAS: Float32Array,
    clipPlanes: Float32Array | number[],
    isClipPlaneCutaway: boolean,
  ): void
  readonly overlayChunksPlan: ChunkPlan | null
  getOverlayChunkedVolume(): NVImage | null
  requestOverlayChunksInFrustum(
    mvpMatrix: Float32Array,
    matRAS: Float32Array,
    clipPlanes: Float32Array | number[],
    isClipPlaneCutaway: boolean,
  ): void
  chunkStreamCounts(): ChunkStreamCounts
  chunkStreamStats(): ChunkStreamDetail
  rebakeChunkedOverlays(): void
  pumpChunkUploads(): Promise<boolean>
  waitingUploads(): {
    held: number
    holds: Promise<unknown>[]
    retrying: number
  }
  setCoarseFloor(dev: TDev, coarseVol: NVImage | null): Promise<void>
  swapChunkedVolumePlan(
    dev: TDev,
    vol: NVImage,
    plan: ChunkPlan,
    keepUntilCovered?: boolean,
  ): Promise<void>
  updateVolume(
    dev: TDev,
    vol: NVImage,
    matcap?: string,
    allVolumes?: NVImage[],
    keepOthers?: boolean,
  ): Promise<void>
  pruneVolumeCache(activeKeys: Set<string>): void
  updateOverlays(
    dev: TDev,
    baseVol: NVImage,
    overlayVols: NVImage[],
    paqdUniforms?: readonly number[],
  ): Promise<void>
  updateAffineOverlays(
    dev: TDev,
    baseVol: NVImage,
    drawnOverlays: NVImage[],
    allOverlays: NVImage[],
  ): Promise<boolean>
  updateDrawingTexture(
    dev: TDev,
    rgba: Uint8Array,
    dims: number[],
    plan?: ChunkPlan,
    dirtyChunks?: readonly number[],
    dirtyBox?: VoxelBox,
  ): boolean
}

export type MeshGpuBase = {
  shaderType?: string
  sliceShaderType?: string
  uploadStamp?: MeshUploadStamp
}

export type SliceRenderModel = {
  overlayAlphaShader: number
  overlayOutlineWidth: number
  /** Checkerboard square in scene units: 0 = off, negative = squares swapped. */
  checkerSize: number
  isBackgroundMasking: boolean
  /** volumes[0]'s; 0 for a channel stack, which blends it into the overlay. */
  opacity: number
  isAlphaClipDark: boolean
  isColormapAlphaOn2D: boolean
  drawRimOpacity: number
  drawRimWidth: number
  isV1SliceShader: boolean
  isChannelStack: boolean
  isOverlayLinear: boolean
}

export type ActiveChunkedSlice<TTex> = {
  plan: ChunkPlan
  chunkTextures: (TTex | null)[]
  overlayChunks: TTex[] | null
  stackFuse: ChunkStackFuse<TTex> | null
  paqdChunks: TTex[] | null
}

export type DepthPickResult = {
  depth: number
  isMesh: boolean
}

export type ViewRenderReady = 'ok' | 'skip' | 'retry'

export abstract class NVViewBase<
  TDev,
  TTex,
  TTarget,
  TPass,
  TMeshGpu extends MeshGpuBase,
> {
  canvas: HTMLCanvasElement
  model: NVModel
  options: NVViewOptions
  isAntiAlias: boolean
  forceDevicePixelRatio: number
  screenSlices: SliceTile[]
  legendLayout: NVLegend.LegendLayout | null
  graphLayout: NVGraph.GraphLayout | null
  isBusy: boolean
  private _overlayWrites: Promise<void> = Promise.resolve()
  protected _renderScheduled = false
  private _retryTimer: ReturnType<typeof setTimeout> | null = null
  protected _cinematicWarned = new Set<string>()
  protected _cinematicScheduled = false
  protected _cinematicOverlayVersion = 0
  protected _drawingPickGrid: RgbaGrid | null = null
  protected _slidePlane: SlidePlaneState | null = null
  meshResources: Map<NVMesh, TMeshGpu>
  /** Meshes the GPU could not take, and the vertex data that failed. */
  readonly meshUploadErrors = new WeakMap<
    NVMesh,
    { error: RangeError; uploadStamp: MeshUploadStamp }
  >()
  protected _boundsWidth = 0
  protected _boundsHeight = 0
  protected _boundsOffsetX = 0
  protected _boundsOffsetY = 0
  protected _isSubCanvasBounds = false
  _isBoundsOffscreen = false
  protected _dpr = 1
  overlayDraw: ((frame: OverlayFrame) => void) | null = null
  onContextLost: (() => void) | null = null
  /** The layout needs a stack blend that is not built; its update redraws. */
  onStackBlendMissing: (() => void) | null = null
  onChunkStream:
    | ((
        counts: ChunkStreamCounts,
        settled: boolean,
        snapshot: () => ChunkStreamDetail,
      ) => void)
    | null = null

  abstract volumeRenderer: VolumeRendererLike<TDev, TTex>
  abstract sliceRenderer: SliceFrameState
  abstract fontRenderer: NVFontRenderer
  abstract colorbarRenderer: ColorbarSource
  abstract crosshairRenderer: { isReady: boolean }
  abstract polygon3DRenderer: { isReady: boolean }
  abstract slidePlaneRenderer: {
    isReady: boolean
    isNearestInterpolation: boolean
    clearBudget(): void
  }
  abstract thumbnailRenderer: {
    hasTexture(): boolean
    loadThumbnail(dev: TDev, url: string): Promise<void>
    resize(dev: TDev, w: number, h: number): void
  }
  abstract cinematicRenderer: {
    beginFrame(): void
    endFrame(): boolean
    readonly hasLabels: boolean
    readonly labelProblem: string
  }
  abstract meshPipelines: Record<string, unknown> | null

  protected abstract readonly _backendName: 'WebGL2' | 'WebGPU'
  protected abstract readonly _isWebGPU: boolean
  protected abstract readonly _cinematicUnavailableMsg: string

  abstract get bench(): {
    renderAndFlush(): Promise<void>
    renderAndFlushOffscreen(): Promise<void>
  }

  get slidePlane(): SlidePlaneState | null {
    return this._slidePlane
  }
  set slidePlane(state: SlidePlaneState | null) {
    if (state?.slide !== this._slidePlane?.slide)
      this.slidePlaneRenderer.clearBudget()
    this._slidePlane = state
  }

  get boundsWidth(): number {
    return this._boundsWidth
  }
  get boundsHeight(): number {
    return this._boundsHeight
  }
  get boundsOffsetX(): number {
    return this._boundsOffsetX
  }
  get boundsOffsetY(): number {
    return this._boundsOffsetY
  }

  constructor(
    canvas: HTMLCanvasElement,
    model: NVModel,
    options: NVViewOptions,
    viewName: string,
  ) {
    if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
      throw new Error(`${viewName} requires a valid HTMLCanvasElement`)
    }
    this.canvas = canvas
    this.model = model
    this.options = options
    this.isAntiAlias = options.isAntiAlias ?? true
    this.forceDevicePixelRatio = options.forceDevicePixelRatio ?? -1
    this.screenSlices = []
    this.legendLayout = null
    this.graphLayout = null
    this.isBusy = false
    this.meshResources = new Map()
  }

  protected abstract _getDevice(): TDev | null
  protected abstract _isDeviceLost(dev: TDev): boolean
  protected abstract _checkRenderReady(): ViewRenderReady
  protected abstract _prepareFrameTarget(): TTarget | null
  protected abstract _renderThumbnail(target: TTarget, md: NVModel): void
  protected abstract _setColorbarContentRect(
    dev: TDev,
    rect: [number, number, number, number] | null,
  ): void
  protected abstract _beginMainPass(target: TTarget, md: NVModel): TPass
  protected abstract _ensureCinematic(dev: TDev): boolean
  protected abstract _prepareCinematic(
    pass: TPass,
    base: NVImage,
    labels: NVImage | null,
    drawn: CinematicDrawing | null,
    opts: CinematicFrameOptions,
    overlay: TTex | null,
    paqd: CinematicPaqd<TTex> | null,
    overlayVersion: number,
  ): boolean
  protected abstract _tileRect(ltwh: number[]): number[]
  protected abstract _setTileViewport(pass: TPass, ltwh: number[]): void
  protected abstract _afterBindTileVolume(pass: TPass): void
  protected abstract _drawChunkedSliceFloor(
    pass: TPass,
    tileIndex: number,
    vol: NVImage,
    floorTex: TTex,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    floorTransform: ChunkSampleTransform,
  ): void
  protected abstract _drawChunkedSliceTile(
    pass: TPass,
    tileIndex: number,
    vol: NVImage,
    chunked: ActiveChunkedSlice<TTex>,
    ci: number,
    chunkTex: TTex,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    numPaqd: number,
  ): void
  protected abstract _drawSingleSlice(
    pass: TPass,
    tileIndex: number,
    vol: NVImage,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    numPaqd: number,
  ): void
  protected abstract _drawCinematicTile(
    pass: TPass,
    input: CinematicTileInput,
  ): void
  protected abstract _drawVolume3D(
    pass: TPass,
    tileIndex: number,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
    volScale: number[],
    rayDir: Float32Array,
    numVolumes: number,
    backOpacity: number,
  ): void
  protected abstract _drawOverlayChunked3D(
    pass: TPass,
    tileIndex: number,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
    volScale: number[],
    rayDir: Float32Array,
    numVolumes: number,
  ): void
  protected abstract _drawTileCrosshair(
    pass: TPass,
    tileIndex: number,
    axCorSag: number,
    chRadiusMM: number,
    chMvp: Float32Array,
    normalMatrix: Float32Array,
  ): number
  protected abstract _drawTileMeshes(
    pass: TPass,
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
    hiddenAlpha: number,
  ): void
  protected abstract _drawAnnotations3D(
    pass: TPass,
    ann3DData: NVAnnotation.Annotation3DRenderData,
    mvpMatrix: Float32Array,
  ): void
  protected abstract _drawSlidePlane(
    pass: TPass,
    mvpMatrix: Float32Array,
    drawn: SlidePlaneTile[],
    slidePlane: SlidePlaneState,
  ): void
  protected abstract _canDrawOrientCube(): boolean
  protected abstract _drawOrientCube(
    pass: TPass,
    tileIndex: number,
    cubeMVP: Float32Array,
  ): void
  protected abstract _drawCompasses(
    pass: TPass,
    compasses: SliceCompass[],
  ): void
  protected abstract _setFullViewport(pass: TPass): void
  protected abstract _drawColorbars(pass: TPass): void
  protected abstract _drawPolygonsAndText(
    pass: TPass,
    annotation: NVAnnotation.AnnotationRenderData | null,
    labels: GlyphBatch[],
  ): void
  protected abstract _drawLinesAndBoxes(
    pass: TPass,
    lines: LineData[],
    boxEdges: Float32Array<ArrayBuffer> | null,
    boxTiles: BoxTile[],
  ): void
  protected abstract _finishFrame(pass: TPass, settled: boolean): void
  protected abstract _scheduleCinematicRefine(pass: TPass): void

  protected abstract _buildColorbars(dev: TDev): Promise<void> | void
  protected abstract _clearOverlay(dev: TDev): void
  protected abstract _maskOverlayByBackground(
    dev: TDev,
    baseVol: NVImage,
  ): Promise<void> | void
  protected _afterVolumeBindings(_dev: TDev): void {}
  protected _afterDrawingChange(_dev: TDev, _needsRebind: boolean): void {}
  protected abstract _destroyDrawing(dev: TDev | null): void

  protected _canRebuildMeshes(dev: TDev | null): dev is TDev {
    return dev !== null
  }
  protected abstract _writeMeshVertices(
    dev: TDev,
    m: NVMesh,
    gpu: TMeshGpu,
  ): boolean
  protected abstract _uploadMeshGpu(
    dev: TDev,
    m: NVMesh,
    shaderType: string,
    sliceShaderType: string,
    uploadStamp: MeshUploadStamp,
  ): TMeshGpu
  protected abstract _destroyMeshGpu(dev: TDev | null, gpu: TMeshGpu): void

  protected _canDepthPickTile(_tile: SliceTile, _hit: ViewHitTest): boolean {
    return true
  }
  protected abstract _runDepthPick(
    dev: TDev,
    tile: SliceTile,
    hit: ViewHitTest,
    x: number,
    y: number,
    mvpMatrix: mat4,
    normalMatrix: mat4,
    rayDir: vec3,
    volumes: NVImage[],
    stack: boolean,
    includeVolume: boolean,
    meshes: NVMesh[],
  ): Promise<DepthPickResult | null>

  protected _warnCinematic(message: string): void {
    if (this._cinematicWarned.has(message)) return
    this._cinematicWarned.add(message)
    log.warn(`cinematic: ${message}`)
  }

  protected _isChannelStack(vols: readonly NVImage[]): boolean {
    return (
      !this.options.instances &&
      isChannelStackActive(this.model.volume.isChannelStack, vols)
    )
  }

  protected _resolveChunkOptions(deviceLimit: number): {
    chunkLimit: number
    chunkResidencyBytes: number | undefined
  } {
    const override = this.options.maxTextureDimension3D
    const chunkLimit =
      typeof override === 'number' && override > 0
        ? Math.min(deviceLimit, override)
        : deviceLimit
    const residencyOverride = this.options.maxChunkResidencyBytes
    const chunkResidencyBytes =
      typeof residencyOverride === 'number' && residencyOverride > 0
        ? residencyOverride
        : undefined
    return { chunkLimit, chunkResidencyBytes }
  }

  protected _applyChunkFadeMs(): void {
    const fadeMs = this.options.chunkFadeMs
    if (typeof fadeMs === 'number' && fadeMs >= 0) {
      this.volumeRenderer.chunkFadeMs = fadeMs
    }
  }

  protected _createOrientCubeGeometry(): {
    vertexData: ArrayBuffer
    indices: Uint32Array
  } {
    const cubeData = NVShapes.createOrientCube()
    const positions = new Float32Array(cubeData.positions)
    const indices = new Uint32Array(cubeData.indices)
    const normals = generateNormals(positions, indices)
    const vertexData = packVertices(positions, normals, cubeData.colors)
    return { vertexData, indices }
  }

  protected _orientCubeMvp(ltwh: number[]): mat4 | null {
    const cubePos = NVUILayout.orientCubePosition(ltwh)
    if (!cubePos) return null
    const { x, y, sz } = cubePos
    const proj = mat4.create()
    if (this._isWebGPU) {
      mat4.orthoZO(proj, 0, ltwh[2], 0, ltwh[3], -10 * sz, 10 * sz)
    } else {
      mat4.ortho(proj, 0, ltwh[2], 0, ltwh[3], -10 * sz, 10 * sz)
    }
    const model = mat4.create()
    mat4.translate(model, model, [x, y, 0])
    mat4.scale(model, model, [sz, sz, sz])
    mat4.rotateX(model, model, deg2rad(270 - this.model.scene.elevation))
    mat4.rotateZ(model, model, deg2rad(-this.model.scene.azimuth))
    const cubeMVP = mat4.create()
    mat4.multiply(cubeMVP, proj, model)
    return cubeMVP
  }

  protected _computeBoundsPixels(): void {
    const b = computeBoundsPixels(this.canvas, this.options.bounds)
    this._boundsOffsetX = b.x
    this._boundsOffsetY = b.y
    this._boundsWidth = b.width
    this._boundsHeight = b.height
    this._isSubCanvasBounds = b.isSub
    this._isBoundsOffscreen = b.isOffscreen
  }

  protected _scheduleRender(): void {
    if (this._renderScheduled) return
    this._renderScheduled = true
    requestAnimationFrame(() => {
      this._renderScheduled = false
      this.render()
    })
  }

  protected _pumpChunkStream(): void {
    const fading = this.volumeRenderer.fadeActive
    this.volumeRenderer
      .pumpChunkUploads()
      .then((changed) => {
        const counts = this.volumeRenderer.chunkStreamCounts()
        const { held, holds, retrying } = this.volumeRenderer.waitingUploads()
        const wake = () => this._scheduleRender()
        for (const hold of holds) hold.then(wake, wake)
        const busy = counts.pending > held + retrying || counts.inFlight > 0
        if (changed || fading || busy) {
          this._scheduleRender()
        } else if (retrying > 0) {
          // Nothing else draws the frame that retries a failed brick.
          this._retryTimer ??= setTimeout(() => {
            this._retryTimer = null
            this._scheduleRender()
          }, CHUNK_RETRY_MS)
        }
      })
      .catch((err) => {
        log.error('chunk upload pump failed', err)
        const counts = this.volumeRenderer.chunkStreamCounts()
        if (counts.pending > 0 || counts.inFlight > 0) {
          this._scheduleRender()
        }
      })
  }

  async setCoarseFloor(coarseVol: NVImage | null): Promise<void> {
    const dev = this._getDevice()
    if (!dev) return
    await this.volumeRenderer.setCoarseFloor(dev, coarseVol)
  }

  async swapChunkedVolumePlan(
    vol: NVImage,
    plan: ChunkPlan,
    keepUntilCovered = false,
  ): Promise<void> {
    const dev = this._getDevice()
    if (!dev) return
    await this.volumeRenderer.swapChunkedVolumePlan(
      dev,
      vol,
      plan,
      keepUntilCovered,
    )
    // A resliced overlay has one texture per brick of the plan just replaced.
    await this._queueOverlayWrite(async () => {
      const vols = this.model.getVolumes()
      const resliced = this.volumeRenderer.overlayChunksPlan
      if (vol !== vols[0] || !resliced || resliced === vol.chunkPlan) return
      await this._updateOverlayStack(dev, vols)
      this._afterVolumeBindings(dev)
    })
  }

  /** One overlay write at a time: a plan swap can land inside a volume update. */
  private _queueOverlayWrite(write: () => Promise<void> | void): Promise<void> {
    const done = this._overlayWrites.then(write)
    this._overlayWrites = done.catch(() => undefined)
    return done
  }

  protected async _updateOverlayStack(
    dev: TDev,
    vols: NVImage[],
  ): Promise<void> {
    this.volumeRenderer.overlayAlphaBlend = this.model.volume.overlayAlphaBlend
    this.volumeRenderer.overlayColorBlend = this.model.volume.overlayColorBlend
    this.volumeRenderer.isNearestForced =
      this.model.volume.isNearestInterpolation
    const channelStack = this._isChannelStack(vols)
    this.volumeRenderer.overlayKeepsColormapAlpha = channelStack
    if (channelStack)
      this.volumeRenderer.wantedStackBlends = this._tileStackBlends(
        this._layoutFrame(dev),
      ) ?? { render: true, slice: true }
    await this.volumeRenderer
      .updateOverlays(
        dev,
        vols[0],
        channelStack ? vols : vols.slice(1),
        this.model.volume.paqdUniforms,
      )
      .catch((err) => {
        // The slices may still be bound to an overlay texture that was freed.
        this._afterVolumeBindings(dev)
        throw err
      })
    if (this.model.volume.isBackgroundMasking) {
      await this._maskOverlayByBackground(dev, vols[0])
    }
    this._cinematicOverlayVersion++
  }

  async updateAffineOverlays(): Promise<boolean> {
    const dev = this._getDevice()
    if (!dev) return false
    const vols = this.model.getVolumes()
    if (vols.length < 2 || this._isChannelStack(vols)) return false
    if (this.model.volume.isBackgroundMasking) return false
    if (vols[0].modulationImage) return false
    const overlayVols = vols.slice(1)
    const drawn = overlayVols.filter(isVolumeDrawn)
    if (drawn.length === 0) return false
    const handled = await this.volumeRenderer
      .updateAffineOverlays(dev, vols[0], drawn, overlayVols)
      .catch((err) => {
        this._afterVolumeBindings(dev)
        throw err
      })
    if (!handled) return false
    this._cinematicOverlayVersion++
    this._afterVolumeBindings(dev)
    return true
  }

  async updateBindGroups(opts: UpdateBindGroupsOptions = {}): Promise<void> {
    // try/finally so an early return or thrown await never leaves isBusy stuck.
    this.isBusy = true
    try {
      const dev = this._getDevice()
      if (!dev) return
      if (opts.coarseFloor !== undefined)
        await this.setCoarseFloor(opts.coarseFloor)
      const vols = this.model.getVolumes()
      const scope = volumeUpdateScope(
        vols,
        opts.volumes,
        this.model.volume.isBackgroundMasking || this._isChannelStack(vols),
      )
      if (opts.colorbars ?? !opts.volumes) {
        await this._buildColorbars(dev)
      }
      if (vols.length > 0) {
        if (this.options.instances) {
          for (const vol of vols) {
            try {
              await this.volumeRenderer.updateVolume(
                dev,
                vol,
                this.model.volume.matcap,
                vols,
                true,
              )
            } catch (e) {
              log.warn(
                `updateVolume failed for ${vol.name}: ${(e as Error).message}`,
              )
            }
          }
        } else if (scope.background) {
          try {
            await this.volumeRenderer.updateVolume(
              dev,
              vols[0],
              this.model.volume.matcap,
              vols,
            )
          } catch (e) {
            log.warn(
              `updateVolume failed for ${vols[0].name}: ${(e as Error).message}`,
            )
          }
        }
      }
      this.volumeRenderer.pruneVolumeCache(new Set(vols.map(volumeCacheKey)))
      if (vols.length > 1 && !this.options.instances) {
        if (scope.overlays)
          await this._queueOverlayWrite(() =>
            this._updateOverlayStack(dev, vols),
          )
      } else {
        await this._queueOverlayWrite(() => this._clearOverlay(dev))
      }
      this._afterVolumeBindings(dev)
      this._rebuildMeshResources(opts.meshes ?? 'all')
    } finally {
      this.isBusy = false
    }
  }

  /** Colorbars, legend, graph and tiles fitted into the inset canvas rect. */
  private _layoutFrame(dev: TDev): FrameLayout {
    const [w, h] = [this._boundsWidth, this._boundsHeight]
    const { inset } = this.model.layout
    const [ix, iy, iw, ih] = NVSliceLayout.insetRect(w, h, inset, this._dpr)
    this._setColorbarContentRect(
      dev,
      iw === w && ih === h ? null : [ix, iy, iw, ih],
    )
    return layoutFrame(
      this.model,
      this.fontRenderer,
      this.colorbarRenderer,
      ix,
      iy,
      iw,
      ih,
      this.options.instances ? this.screenSlices : null,
    )
  }

  /** Which channel-stack blends the tiles draw; null when none has an area. */
  private _tileStackBlends({ screenSlices }: FrameLayout): StackBlends | null {
    const types = screenSlices
      .filter(({ leftTopWidthHeight: r }) => r && r[2] > 0 && r[3] > 0)
      .map((tile) => tile.axCorSag)
      .filter((t) => t !== undefined)
    const { RENDER } = NVConstants.SLICE_TYPE
    if (types.length === 0) return null
    return {
      render: types.includes(RENDER),
      slice: types.some((t) => t !== RENDER),
    }
  }

  /**
   * Whether the stack blends `frame` draws are on the GPU, freeing one it does
   * not. A missing one is asked of the controller, whose update redraws.
   */
  private _fitStackBlends(dev: TDev, frame: FrameLayout): boolean {
    if (!this.volumeRenderer.hasWeightedStack) return true
    const want = this._tileStackBlends(frame)
    if (!want) return true
    if (!this.volumeRenderer.hasStackBlends(want)) {
      this.onStackBlendMissing?.()
      return false
    }
    if (this.volumeRenderer.freeStackBlends(dev, want))
      this._afterVolumeBindings(dev)
    return true
  }

  /** {@link _fitStackBlends} for the current layout, ahead of its frame. */
  ensureStackBlends(): boolean {
    const dev = this._getDevice()
    if (!dev) return true
    if (this.isBusy) {
      if (!this._isChannelStack(this.model.getVolumes())) return true
      // The running pass may predate the layout: queue one that does not.
      this.onStackBlendMissing?.()
      return false
    }
    if (!this.volumeRenderer.hasWeightedStack) return true
    return this._fitStackBlends(dev, this._layoutFrame(dev))
  }

  render(): boolean {
    const ready = this._checkRenderReady()
    if (ready === 'skip') return false
    if (ready === 'retry') {
      this._scheduleRender()
      return false
    }
    const dev = this._getDevice()
    if (!dev) return false
    const md = this.model
    if (this._isSubCanvasBounds && this._isBoundsOffscreen) return false
    const isThumbnail =
      md.ui.isThumbnailVisible && this.thumbnailRenderer.hasTexture()
    const frame = isThumbnail ? null : this._layoutFrame(dev)
    // Before the target: the canvas keeps its last frame until the blend lands.
    if (frame && !this._fitStackBlends(dev, frame)) return false
    const isCinematicMode = syncVolumeFrameState(
      this.volumeRenderer,
      this.sliceRenderer,
      md,
    )
    markCpuStart()
    this.volumeRenderer.beginChunkFrame()
    const target = this._prepareFrameTarget()
    if (!target) return false
    if (!frame) {
      this._renderThumbnail(target, md)
      markSubmitStart()
      markEnd()
      return true
    }
    const labels: GlyphBatch[] = []
    const labelColor = md.ui.fontColor
    const canvasWidth = this._boundsWidth
    const canvasHeight = this._boundsHeight
    const pass = this._beginMainPass(target, md)
    const volumes = md.getVolumes()
    let cinematicLabels: NVImage | null = null
    let drawnLabels: CinematicDrawing | null = null
    let isCinematic = false
    let hasCinematicOverlay = false
    let isCinematicBackgroundVisible = false
    this.cinematicRenderer.beginFrame()
    const base = volumes[0]
    if (isCinematicMode && base) {
      // A streamed volume is traced only where one whole-volume floor stands
      // in for its bricks (the slices plan), without labels or overlays.
      const isStreamed = !!(base.chunkPlan || base.chunkSource)
      const traced = isStreamed ? this.volumeRenderer.renderFloorVolume : base
      if (!traced) {
        this._warnCinematic(
          "a streamed volume is traced only once the whole-volume floor of a 'slices' budget plan is loaded; drawing COMPOSITE until then",
        )
      } else if (!hasScalarIntensity(base)) {
        this._warnCinematic(
          'RGB/RGBA volumes have no scalar intensity; drawing COMPOSITE',
        )
      } else if (!this._ensureCinematic(dev)) {
        this._warnCinematic(this._cinematicUnavailableMsg)
      } else {
        if (!isStreamed) {
          cinematicLabels = findLabelVolume(volumes)
          drawnLabels = cinematicDrawing(md, volumes)
        }
        const canLayer = !isStreamed && !this._isChannelStack(volumes)
        const useOverlays = canLayer && canUseCinematicOverlays(volumes)
        const { paqdTexture, paqdLutTexture } = this.volumeRenderer
        const paqd =
          canLayer && paqdTexture && paqdLutTexture
            ? { tex: paqdTexture, lut: paqdLutTexture }
            : null
        const overlay = useOverlays ? this.volumeRenderer.overlayTexture : null
        hasCinematicOverlay =
          !!paqd ||
          (!!overlay && volumes.slice(1).some((v) => drawnOpacity(v) > 0))
        isCinematic = this._prepareCinematic(
          pass,
          traced,
          cinematicLabels,
          drawnLabels,
          {
            ...cinematicOptionsForFrame(
              base,
              cinematicLabels ?? drawnLabels?.vol ?? null,
              md.volume.cinematic,
            ),
            opacityCorrection: md.volume.opacityCorrection,
            frac2mm: base.frac2mm,
          },
          overlay,
          paqd,
          this._cinematicOverlayVersion,
        )
        isCinematicBackgroundVisible =
          drawnOpacity(base) > 0 || this.cinematicRenderer.hasLabels
        if (this.cinematicRenderer.labelProblem) {
          this._warnCinematic(this.cinematicRenderer.labelProblem)
        }
        if (
          !useOverlays &&
          volumes
            .slice(1)
            .filter(
              (v) => isVolumeDrawn(v) && !(paqd && NVConstants.isPaqd(v.hdr)),
            ).length > (cinematicLabels ? 1 : 0)
        ) {
          this._warnCinematic(
            'overlays not drawn: cinematic draws standard overlays or one label volume (not both), plus PAQD atlases, but no channel stack and nothing on a streamed volume',
          )
        }
      }
    }
    const channelStack = this._isChannelStack(volumes)
    const interpolation = sliceInterpolation(
      volumes,
      md.volume.isNearestInterpolation,
    )
    const isOriented = !volumes[0]?.isOrientationUnknown
    const screenSlices = frame.screenSlices
    this.screenSlices = screenSlices
    const ann3DData = mergeRenderData(
      md.annotation.isVisibleIn3D
        ? NVAnnotation.buildAnnotation3DRenderData(md)
        : null,
      buildPlaneOutline3DRenderData(md.planeOutlines, md.ui.crosshairColor),
    )
    const crossLinesList: ReturnType<typeof buildLine>[] = []
    const boxEdges = packBoxEdges(md)
    const boxTiles: BoxTile[] = []
    if (this.slidePlane) beginSlidePlaneFrame(this.slidePlane)
    for (let i = 0; i < screenSlices.length; i++) {
      const tile = screenSlices[i]
      if (!tile) continue
      const ltwh = tile.leftTopWidthHeight as number[]
      const tileVol =
        volumes.find(
          (v) => v.name === tile.volumeId || v.url === tile.volumeId,
        ) ?? volumes[0]
      let [mvpMatrix, modelMatrix, normalMatrix, rayDir] =
        NVTransforms.calculateMvpMatrix(
          ltwh,
          md.scene.azimuth,
          md.scene.elevation,
          md._renderPivotMM ?? md.pivot3D,
          md.furthestFromPivot,
          md.scene.scaleMultiplier,
          md.volumes[0]?.obliqueRAS,
          md.scene.renderPan,
        )
      if (tile.space === 'global3d' && tileVol) {
        ;[mvpMatrix, , normalMatrix, rayDir] =
          NVTransforms.calculateGlobalVolumeMvp(
            ltwh,
            tile.globalCamera,
            tile.position ?? [0, 0, 0],
            tile.scale ?? 1,
            tile.orientation,
            tileVol.extentsMin,
            tileVol.extentsMax,
            tileVol.obliqueRAS,
            this._isWebGPU,
          )
        tile.mvpMatrix = mat4.clone(mvpMatrix as mat4)
      }
      if (tile.axCorSag === undefined) continue
      if (
        tile.space !== 'global3d' &&
        tile.axCorSag !== NVConstants.SLICE_TYPE.RENDER
      ) {
        ;[mvpMatrix, , normalMatrix, rayDir] = NVSliceLayout.sliceTileMatrices(
          md,
          tile,
          this._isWebGPU,
        )
        tile.mvpMatrix = mat4.clone(mvpMatrix as mat4)
        if (md.tex2mm) {
          const sliceDim = NVConstants.sliceTypeDim(tile.axCorSag)
          const sf =
            tile.sliceMM !== undefined
              ? md.getSliceTexFracAtMM(sliceDim, tile.sliceMM)
              : md.getSliceTexFrac(sliceDim)
          const plane = NVTransforms.slicePlaneEquation(
            md.tex2mm,
            tile.axCorSag,
            sf,
          )
          if (plane) {
            tile.planeNormal = plane.normal
            tile.planePoint = plane.point
          }
        }
      } else if (tile.screen) {
        const screen = tile.screen as { mnMM: number[]; mxMM: number[] }
        ;[mvpMatrix, modelMatrix, normalMatrix, rayDir] =
          NVTransforms.calculateMvpMatrix2D(
            ltwh,
            screen.mnMM,
            screen.mxMM,
            tile.azimuth as number,
            tile.elevation as number,
            NVSliceLayout.isSliceMirrored(tile.axCorSag, md.layout),
            md.volumes[0]?.obliqueRAS,
            md.pivot3D,
            undefined,
            this._isWebGPU,
          )
        if (tile.crossLines) {
          crossLinesList.push(
            ...NVSliceLayout.buildCrossLines(
              tile,
              mvpMatrix,
              md.extentsMin,
              md.extentsMax,
              Math.max(1, md.ui.crosshairWidth),
              md.ui.crosshairColor,
              buildLine,
              md.ui.crosshairColorPerAxis,
            ),
          )
        }
      }
      if (
        tile.axCorSag === NVConstants.SLICE_TYPE.RENDER &&
        tile.space !== 'global3d'
      ) {
        tile.mvpMatrix = mat4.clone(mvpMatrix as mat4)
      }
      const tileRect = this._tileRect(ltwh)
      if (boxEdges && tile.axCorSag === NVConstants.SLICE_TYPE.RENDER) {
        boxTiles.push({ mvp: mvpMatrix as mat4, rect: tileRect })
      }
      this._setTileViewport(pass, ltwh)
      // Layer 1: Volume rendering
      if (this.volumeRenderer.hasVolume() && volumes.length > 0) {
        const vol = tile.space === 'global3d' && tileVol ? tileVol : volumes[0]
        if (!vol) continue
        if (tile.space === 'global3d') {
          this.volumeRenderer.bindCachedVolume(volumeCacheKey(vol))
        } else if (volumes[0]) {
          this.volumeRenderer.bindCachedVolume(volumeCacheKey(volumes[0]))
        }
        this._afterBindTileVolume(pass)
        const matRAS = vol.matRAS
        if (!matRAS || !vol.volScale) continue
        if (tile.axCorSag !== NVConstants.SLICE_TYPE.RENDER) {
          const sliceDim = NVConstants.sliceTypeDim(tile.axCorSag)
          const sliceFrac =
            tile.sliceMM !== undefined
              ? md.getSliceTexFracAtMM(sliceDim, tile.sliceMM)
              : md.getSliceTexFrac(sliceDim)
          const sliceMd: SliceRenderModel = {
            overlayAlphaShader: md.volume.alphaShader,
            overlayOutlineWidth: md.overlayOutlineWidth(),
            checkerSize: 0,
            isBackgroundMasking: md.volume.isBackgroundMasking,
            opacity: channelStack ? 0 : drawnOpacity(vol),
            isAlphaClipDark: md.volume.isAlphaClipDark,
            isColormapAlphaOn2D: md.volume.isColormapAlphaOn2D,
            drawRimOpacity: md.draw.rimOpacity,
            drawRimWidth: md.draw.rimWidth,
            isV1SliceShader: md.volume.isV1SliceShader,
            isChannelStack: channelStack,
            isOverlayLinear: this.volumeRenderer.isOverlayLinear,
          }
          const numSliceVolumes = Math.min(volumes.length, 2)
          const numSlicePaqd =
            this.volumeRenderer.paqdTexture || this.volumeRenderer.paqdChunks
              ? 1
              : 0
          const chunked = this.volumeRenderer.getActiveChunkedSlice()
          // Without a drawn overlay the overlay squares would be black holes.
          const hasSliceOverlay = chunked
            ? chunked.overlayChunks
            : this.volumeRenderer.overlayTexture
          if (
            hasSliceOverlay &&
            !channelStack &&
            !md.volume.isV1SliceShader && // its lines exist only in the blend
            md.volume.checkerboardSize > 0
          ) {
            const size = md.volume.checkerboardSize / sceneUnit(md).mm
            sliceMd.checkerSize = md.volume.isCheckerboardSwapped ? -size : size
            sliceMd.opacity = Math.ceil(sliceMd.opacity) // full, unless hidden
          }
          if (chunked) {
            const chunkedNumVolumes = this._isWebGPU
              ? numSliceVolumes
              : chunked.overlayChunks
                ? numSliceVolumes
                : 1
            const floorTex = this.volumeRenderer.coarseFloorTexture
            if (floorTex) {
              const baseDims: [number, number, number] = vol.dimsRAS
                ? [vol.dimsRAS[1], vol.dimsRAS[2], vol.dimsRAS[3]]
                : [1, 1, 1]
              const floorTransform = identityChunkSampleTransform(baseDims)
              this._drawChunkedSliceFloor(
                pass,
                i,
                vol,
                floorTex,
                // The floor has no overlay to put in the squares.
                { ...sliceMd, checkerSize: 0 },
                mvpMatrix as Float32Array,
                tile.axCorSag,
                sliceFrac,
                chunkedNumVolumes,
                interpolation,
                floorTransform,
              )
            }
            const crossing = chunksCrossingSlice(
              chunked.plan,
              sliceDim,
              sliceFrac,
            )
            this.volumeRenderer.requestVisibleChunksInView(
              crossing,
              mvpMatrix as Float32Array,
              matRAS as Float32Array,
            )
            const checkerSize = sliceMd.checkerSize
            for (const ci of crossing) {
              const chunkTex = chunked.chunkTextures[ci]
              if (!chunkTex) continue
              // Keep the base where the overlay brick has not streamed in.
              const isOverlayPending =
                chunked.overlayChunks?.[ci] ===
                this.volumeRenderer.placeholderOverlay
              sliceMd.checkerSize = isOverlayPending ? 0 : checkerSize
              // Per texture: while a blend change re-fuses, old and new coexist.
              if (chunked.stackFuse)
                sliceMd.isOverlayLinear = chunked.stackFuse.isLinear(ci)
              this._drawChunkedSliceTile(
                pass,
                i,
                vol,
                chunked,
                ci,
                chunkTex,
                sliceMd,
                mvpMatrix as Float32Array,
                tile.axCorSag,
                sliceFrac,
                chunkedNumVolumes,
                interpolation,
                numSlicePaqd,
              )
            }
          } else {
            this._drawSingleSlice(
              pass,
              i,
              vol,
              sliceMd,
              mvpMatrix as Float32Array,
              tile.axCorSag,
              sliceFrac,
              numSliceVolumes,
              interpolation,
              numSlicePaqd,
            )
          }
        } else if (isCinematic && tile.space !== 'global3d') {
          if (md.drawingVolume && md.draw.opacity > 0 && !drawnLabels) {
            this._warnCinematic(
              'the drawing layer is not drawn in cinematic render tiles with a visible overlay or label volume, or on another grid (2D tiles still show it)',
            )
          }
          if (isCinematicBackgroundVisible || hasCinematicOverlay) {
            this._drawCinematicTile(pass, {
              index: i,
              rect: tileRect,
              mvp: mvpMatrix as Float32Array,
              model: modelMatrix as Float32Array,
              clipPlanes: md.clipPlanes,
              clipPlaneColor: md.scene.clipPlaneColor,
              isClipCutaway: md.scene.isClipPlaneCutaway,
              clipPlaneOverlay: md.scene.clipPlaneOverlay,
              isBackgroundVisible: isCinematicBackgroundVisible,
              gamma: md.scene.gamma,
              isOverlayOpacityCorrected: md.volume.isOverlayOpacityCorrected,
              paqdUniforms: md.volume.paqdUniforms,
              background: md.scene.backgroundColor,
            })
          }
        } else {
          this.volumeRenderer.requestChunksInFrustum(
            mvpMatrix as Float32Array,
            matRAS as Float32Array,
            md.clipPlanes,
            md.scene.isClipPlaneCutaway,
          )
          this.volumeRenderer.clipPlaneOverlay = md.scene.clipPlaneOverlay
          this._drawVolume3D(
            pass,
            i,
            mvpMatrix as Float32Array,
            normalMatrix as Float32Array,
            matRAS as Float32Array,
            vol.volScale,
            rayDir as Float32Array,
            Math.min(volumes.length, 2),
            channelStack ? 0 : drawnOpacity(vol),
          )
          const ovVol = this.volumeRenderer.getOverlayChunkedVolume()
          if (ovVol?.matRAS && ovVol.volScale) {
            this.volumeRenderer.requestOverlayChunksInFrustum(
              mvpMatrix as Float32Array,
              ovVol.matRAS as Float32Array,
              md.clipPlanes,
              md.scene.isClipPlaneCutaway,
            )
            this._drawOverlayChunked3D(
              pass,
              i,
              mvpMatrix as Float32Array,
              normalMatrix as Float32Array,
              ovVol.matRAS as Float32Array,
              ovVol.volScale,
              rayDir as Float32Array,
              Math.min(volumes.length, 2),
            )
          }
        }
      }
      // Layer 2a: Crosshairs
      const isMosaicTile =
        tile.renderOrientation !== undefined || tile.sliceMM !== undefined
      const chRadiusMM =
        tile.space !== 'global3d' &&
        md.ui.is3DCrosshairVisible &&
        !isMosaicTile &&
        this.crosshairRenderer.isReady
          ? NVSliceLayout.crosshairRadiusMM(md, tile)
          : 0
      const chMvp = crosshairMvp(mvpMatrix as mat4, tile.axCorSag, chRadiusMM)
      const chSlot =
        chRadiusMM > 0
          ? this._drawTileCrosshair(
              pass,
              i,
              tile.axCorSag,
              chRadiusMM,
              chMvp as Float32Array,
              normalMatrix as Float32Array,
            )
          : -1
      // Redraw occluded arms once, after both volumes and meshes have written depth.
      const hiddenAlpha =
        chSlot >= 0
          ? hiddenArmAlpha(
              md.mesh.xRay,
              tile.axCorSag,
              md.volumes[0]?.oblique_angle ?? 0,
            )
          : 0
      // Layer 2b + 2b-xray: Meshes
      const meshes =
        tile.space === 'global3d'
          ? []
          : (md.getMeshes() as NVMesh[]).filter(isMeshDrawn)
      const ccMM = crosscutMM(md, tile.axCorSag)
      const ccPlanes = crosscutPlanes(md, tile, md.mesh.crosscutWidth)
      const slabMvp = NVSliceLayout.meshSlabMvp(
        md,
        tile,
        mvpMatrix,
        this._isWebGPU,
      )
      const meshMvp = slabMvp ?? mvpMatrix
      this._drawTileMeshes(
        pass,
        i,
        screenSlices.length,
        tile.axCorSag,
        ltwh,
        meshes,
        mvpMatrix as Float32Array,
        meshMvp as Float32Array,
        normalMatrix as Float32Array,
        slabMvp !== null,
        tile.axCorSag !== NVConstants.SLICE_TYPE.RENDER,
        ccMM,
        ccPlanes,
        md.mesh.xRay,
        chMvp as Float32Array,
        chSlot,
        hiddenAlpha,
      )
      // Layer 2b-ann: 3D annotations
      if (
        tile.space !== 'global3d' &&
        tile.axCorSag === NVConstants.SLICE_TYPE.RENDER &&
        ann3DData &&
        this.polygon3DRenderer.isReady
      ) {
        this._drawAnnotations3D(pass, ann3DData, mvpMatrix as Float32Array)
      }
      // Layer 2b-slide: WSI slide plane
      if (
        tile.space !== 'global3d' &&
        tile.axCorSag === NVConstants.SLICE_TYPE.RENDER &&
        this.slidePlane &&
        this.slidePlaneRenderer.isReady
      ) {
        const { drawn } = resolveSlidePlaneTiles(
          this.slidePlane,
          mvpMatrix as Float32Array,
          ltwh[2],
          ltwh[3],
        )
        this.slidePlaneRenderer.isNearestInterpolation =
          this.slidePlane.isNearestInterpolation ?? false
        this._drawSlidePlane(
          pass,
          mvpMatrix as Float32Array,
          drawn,
          this.slidePlane,
        )
        this.slidePlane.pickFrames?.push({
          mvp: new Float32Array(mvpMatrix as Float32Array),
          ltwh: [ltwh[0], ltwh[1], ltwh[2], ltwh[3]],
          bx: this._boundsOffsetX,
          by: this._boundsOffsetY,
        })
      }
      // Layer 2c: Orientation cube
      if (
        tile.space !== 'global3d' &&
        tile.axCorSag === NVConstants.SLICE_TYPE.RENDER &&
        tile.renderOrientation === undefined &&
        isOriented &&
        md.ui.isOrientCubeVisible &&
        this._canDrawOrientCube()
      ) {
        const cubeMVP = this._orientCubeMvp(ltwh)
        if (cubeMVP) {
          this._drawOrientCube(pass, i, cubeMVP as Float32Array)
        }
      }
      // Orientation labels
      if (
        isOriented &&
        tile.axCorSag !== NVConstants.SLICE_TYPE.RENDER &&
        (tile.showLabels ?? md.ui.isOrientationTextVisible)
      ) {
        for (const t of orientationTextPlacements(
          tile.axCorSag,
          md.layout,
          md.ui.orientationTextPosition,
          ltwh,
          undefined,
          tile.frame,
        )) {
          labels.push(
            this.fontRenderer.buildText(
              t.text,
              t.x,
              t.y,
              1.0,
              labelColor,
              t.anchorX,
              t.anchorY,
            ),
          )
        }
      }
    }
    this._drawCompasses(
      pass,
      isOriented
        ? sliceCompasses(md, screenSlices, this._dpr, this._isWebGPU)
        : [],
    )
    this._setFullViewport(pass)
    if (md.ui.isColorbarVisible) {
      this._drawColorbars(pass)
    }
    const lines: LineData[] = []
    NVAnnotation.projectAnnotationScreenShapes(
      md,
      screenSlices,
      this.fontRenderer,
      this._dpr,
    )
    if (this.fontRenderer.isReady) {
      const annotation = buildOverlayText(
        this,
        md,
        this.fontRenderer,
        this.colorbarRenderer,
        frame,
        labels,
        lines,
        this._backendName,
        this._dpr,
        this.forceDevicePixelRatio,
        !!this.slidePlane,
      )
      this._drawPolygonsAndText(pass, annotation, labels)
    }
    appendFrameLines(
      lines,
      crossLinesList,
      md,
      screenSlices,
      this.options,
      this._isSubCanvasBounds,
      canvasWidth,
      canvasHeight,
    )
    this._drawLinesAndBoxes(pass, lines, boxEdges, boxTiles)
    const stream = this.volumeRenderer.chunkStreamCounts()
    const settled =
      !this.isBusy &&
      !md._isDragging &&
      !this.volumeRenderer.fadeActive &&
      stream.pending === 0 &&
      stream.inFlight === 0
    this._finishFrame(pass, settled)
    if (
      this.cinematicRenderer.endFrame() &&
      !md._isDragging &&
      !this._cinematicScheduled
    ) {
      this._cinematicScheduled = true
      this._scheduleCinematicRefine(pass)
    }
    this.onChunkStream?.(stream, settled, () =>
      this.volumeRenderer.chunkStreamStats(),
    )
    this.volumeRenderer.endChunkFrame()
    if (!md._isDragging) this._pumpChunkStream()
    return true
  }

  renderAndFlush(): Promise<void> {
    return this.bench.renderAndFlush()
  }

  renderAndFlushOffscreen(): Promise<void> {
    return this.bench.renderAndFlushOffscreen()
  }

  getAvailableShaders(): string[] {
    if (!this.meshPipelines) return []
    return Object.keys(this.meshPipelines).filter(
      (s) => !s.startsWith('vertexColor'),
    )
  }

  chunkStreamStats(): ChunkStreamDetail {
    return this.volumeRenderer.chunkStreamStats()
  }

  rebakeChunkedOverlays(): void {
    this.volumeRenderer.rebakeChunkedOverlays()
  }

  coarseFloorDims(): [number, number, number] | null {
    const vr = this.volumeRenderer
    return vr.coarseFloorTexture ? vr.coarseFloorDims : null
  }

  _getMeshGpu(m: NVMesh): TMeshGpu | null {
    return this.meshResources.get(m) ?? null
  }

  updateMeshVertices(m: NVMesh): boolean {
    const dev = this._getDevice()
    if (!dev) return false
    if (this._isDeviceLost(dev)) return true
    const gpu = this.meshResources.get(m)
    if (!gpu || !this._writeMeshVertices(dev, m, gpu)) return false
    gpu.uploadStamp = stampAfterVertexWrite(gpu.uploadStamp, m)
    return true
  }

  _destroyMeshResources(): void {
    const dev = this._getDevice()
    for (const gpu of this.meshResources.values()) {
      this._destroyMeshGpu(dev, gpu)
    }
    this.meshResources.clear()
  }

  _rebuildMeshResources(mode: MeshRebuild = 'all'): void {
    const dev = this._getDevice()
    if (!this._canRebuildMeshes(dev) || mode === 'none') return
    const meshes = this.model.getMeshes() as NVMesh[]
    const plan = planMeshSync(this.meshResources, meshes, mode)
    for (const m of plan.free) {
      const gpu = this.meshResources.get(m)
      if (gpu) this._destroyMeshGpu(dev, gpu)
      this.meshResources.delete(m)
    }
    const upload = new Set(plan.upload)
    const availableShaders = this.getAvailableShaders()
    for (const m of meshes) {
      let shaderType = m.shaderType || 'phong'
      if (!availableShaders.includes(shaderType)) {
        log.warn(
          `Shader '${shaderType}' not available in ${this._backendName}, falling back to 'phong'`,
        )
        shaderType = 'phong'
      }
      let sliceShaderType = m.sliceShaderType || ''
      if (sliceShaderType && !availableShaders.includes(sliceShaderType)) {
        log.warn(
          `Slice shader '${sliceShaderType}' not available in ${this._backendName}, falling back to '${shaderType}'`,
        )
        sliceShaderType = ''
      }
      const kept = this.meshResources.get(m)
      if (kept && !upload.has(m)) {
        kept.shaderType = shaderType
        kept.sliceShaderType = sliceShaderType
        continue
      }
      upload.delete(m)
      const failed = this.meshUploadErrors.get(m)
      if (mode === 'changed' && isMeshUploadCurrent(failed?.uploadStamp, m))
        continue // unchanged, it would fail again
      const uploadStamp = meshUploadStamp(m)
      // One mesh that does not fit must not cost the others their upload.
      try {
        this.meshResources.set(
          m,
          this._uploadMeshGpu(dev, m, shaderType, sliceShaderType, uploadStamp),
        )
        this.meshUploadErrors.delete(m)
      } catch (error) {
        // Anything else (a lost context, say) is not the mesh's fault.
        if (!(error instanceof RangeError)) throw error
        log.error(`Failed to upload mesh ${bareName(m)}:`, error)
        this.meshUploadErrors.set(m, { error, uploadStamp })
      }
    }
  }

  hitTest(x: number, y: number): ViewHitTest | null {
    return hitTestTiles(this.screenSlices, x, y)
  }

  refreshDrawing(
    rgba: Uint8Array,
    dims: number[],
    plan?: ChunkPlan,
    dirtyChunks?: readonly number[],
    dirtyBox?: VoxelBox,
  ): void {
    const dev = this._getDevice()
    if (!dev) return
    this._drawingPickGrid = { data: rgba, dims }
    const needsRebind = this.volumeRenderer.updateDrawingTexture(
      dev,
      rgba,
      dims,
      plan,
      dirtyChunks,
      dirtyBox,
    )
    this._afterDrawingChange(dev, needsRebind)
  }

  clearDrawing(): void {
    this._drawingPickGrid = null
    const dev = this._getDevice()
    this._destroyDrawing(dev)
    if (dev) this._afterDrawingChange(dev, true)
  }

  async loadThumbnail(url: string): Promise<void> {
    const dev = this._getDevice()
    if (!dev) return
    await this.thumbnailRenderer.loadThumbnail(dev, url)
    this.thumbnailRenderer.resize(
      dev,
      this._boundsWidth || this.canvas.width,
      this._boundsHeight || this.canvas.height,
    )
  }

  async depthPick(
    x: number,
    y: number,
  ): Promise<[number, number, number] | null> {
    const hit = this.hitTest(x, y)
    if (!hit) return null
    const tile = this.screenSlices[hit.tileIndex]
    if (!tile) return null
    const dev = this._getDevice()
    if (!dev) return null
    if (!this._canDepthPickTile(tile, hit)) return null
    const md = this.model
    const [mvpMatrix, , normalMatrix, rayDir] = tilePickMatrices(
      tile,
      hit.isRender,
      md,
      this._isWebGPU,
    )
    if (hit.isRender && this.volumeRenderer.hasChunkedVolume) {
      const mm = pickChunkedVolumeMM(
        md,
        hit.normalizedX,
        hit.normalizedY,
        mvpMatrix,
        this._isChannelStack(md.volumes),
        this._drawingPickGrid,
        this.volumeRenderer.paqdPickGrid,
      )
      if (mm !== undefined) return mm
    }
    const volumes = md.getVolumes()
    const stack = this._isChannelStack(volumes)
    const includeVolume =
      this.volumeRenderer.hasVolume() &&
      volumes.length > 0 &&
      (stack ? volumes.some(isVolumeDrawn) : isVolumeDrawn(volumes[0]))
    const meshes = (md.getMeshes() as NVMesh[]).filter(isMeshDrawn)
    const result = await this._runDepthPick(
      dev,
      tile,
      hit,
      x,
      y,
      mvpMatrix,
      normalMatrix,
      rayDir,
      volumes,
      stack,
      includeVolume,
      meshes,
    )
    if (result !== null) {
      const mmPos = NVTransforms.unprojectScreen(
        hit.normalizedX,
        hit.normalizedY,
        result.depth,
        mvpMatrix,
      )
      if (!hit.isRender && !result.isMesh && md.tex2mm) {
        const planeHit = NVTransforms.intersectSlicePlane(
          hit.normalizedX,
          hit.normalizedY,
          mvpMatrix,
          md.tex2mm,
          hit.sliceType,
          md.getSliceTexFrac(NVConstants.sliceTypeDim(hit.sliceType)),
        )
        if (planeHit) return planeHit
      }
      return [mmPos[0], mmPos[1], mmPos[2]]
    }
    if (!hit.isRender && volumes.length > 0 && md.tex2mm) {
      return NVTransforms.intersectSlicePlane(
        hit.normalizedX,
        hit.normalizedY,
        mvpMatrix,
        md.tex2mm,
        hit.sliceType,
        md.getSliceTexFrac(NVConstants.sliceTypeDim(hit.sliceType)),
      )
    }
    return null
  }
}
