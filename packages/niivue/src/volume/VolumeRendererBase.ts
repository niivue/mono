import { ByteLru } from '@/byteLru'
import type { VoxelBox } from '@/drawing/voxelBox'
import { log } from '@/logger'
import * as NVTransforms from '@/math/NVTransforms'
import * as NVShapes from '@/mesh/NVShapes'
import {
  isPaqd,
  OVERLAY_ALPHA_BLEND,
  OVERLAY_COLOR_BLEND,
  SCENE_DEFAULTS,
  VOLUME_DEFAULTS,
} from '@/NVConstants'
import type { NVImage } from '@/NVTypes'
import {
  ChunkStackFuse,
  chunkRegions,
  type StackBlends,
  stackColorWeights,
  stackGeneration,
  stackInputs,
  stackModes,
  stackWeights,
} from '@/view/chunkStackFuse'
import { loadMatcapOrDefault } from '@/view/matcapFallback'
import {
  type DrawingTextureBackend,
  DrawingTextureStore,
} from '@/view/NVDrawingStore'
import {
  filterSupportedModulation,
  type RGBATextureCache,
} from '@/view/NVOrient'
import {
  isRgbaDatatype,
  preparePaqdOverlayData,
  rgbaOverlayMatrix,
} from '@/view/NVRenderVolumeData'
import { isVolumeDrawn } from '@/view/NVVolumeVisibility'
import type { RgbaGrid } from '@/view/planeVisibility'
import { ChunkResidencyManager, type RetiringChunk } from './ChunkResidency'
import {
  ChunkStreamRenderer,
  MAX_CHUNK_UPLOADS_PER_FRAME,
  MAX_CHUNKS_PER_TILE,
  type StreamChunk,
  type StreamChunkUploader,
  type StreamEntry,
} from './ChunkStreamRenderer'
import { type ChunkDrawItem, chunkDrawOrder } from './ChunkVisibility'
import {
  bytesPerSourceVoxel,
  estimateChunkedBytes,
  residentBytesForChunkDesc,
} from './chunkBudget'
import {
  type ChunkPlan,
  type ChunkSampleTransform,
  chunkLimitForBytes,
  chunkSampleTransform,
  chunkTexBox,
  chunkVolume,
  dimsDownsample,
  identityChunkSampleTransform,
  needsChunking,
  planSupportsCubic,
  type Vec3i,
  warnIfCubicUnsafe,
} from './chunking'
import { chunkPlanMessage } from './chunkPlanMessage'
import { ChunkTravelPredictor } from './chunkPrediction'
import { chunkOffsetFor } from './chunkRender'
import { decodedTierBudgetBytes } from './decodedChunkCache'
import { isSmoothReslice } from './interpolation'
import {
  buildModulationParams,
  type ModulationTextureParams,
} from './modulation'
import {
  chunkedDisplayKey,
  chunkModulationParams,
  chunkOverlayMatrix,
  coarseFloorKey,
  extractChunkBytes,
  volumeCacheKey,
  volumeSourceKey,
  wholeVolumeTextureKey,
} from './orientChunked'

export type Vec3f = [number, number, number]

export interface SingleTexEntryBase<TTex> {
  kind: 'single'
  volumeTexture: TTex
  volumeGradientTexture: TTex | null
  gradDims: Vec3f
  dims: Vec3f
  isLabel: boolean
  textureKey: string
}

export interface OrientCacheLike<TTex> {
  outputTexture: TTex
}

export interface ChunkDrawSetup<
  TTex,
  TChunk extends StreamChunk<TTex>,
  TEntry extends StreamEntry<TChunk, StreamChunkUploader<TChunk>>,
> {
  floorOnly: boolean
  floorActive: boolean
  explode: NVImage['chunkExplode']
  brickOpacity: NVImage['chunkBrickOpacity']
  order: ChunkDrawItem<RetiringChunk<TChunk>>[]
  drawingChunks: TTex[] | null
  overlayChunks: TTex[] | null
  paqdChunks: TTex[] | null
  stackFuse: ChunkStackFuse<TTex> | null
  stackRegions: string[]
  stackGen: string
  combinedOverlay: TEntry | null
}

// Chunk plans already explained in the log (see chunkPlanMessage).
const loggedChunkPlans = new WeakSet<ChunkPlan>()

// Plans made only because one texture would hold too many bytes.
const sizeOnlyPlans = new WeakSet<ChunkPlan>()

/**
 * Shared volume/overlay/PAQD/floor/matcap cache and chunked-draw planning for
 * both VolumeRenderer backends (gl/render.ts and wgpu/render.ts).
 */
export abstract class VolumeRendererBase<
  TCtx,
  TTex,
  TChunk extends StreamChunk<TTex>,
  TUploader extends StreamChunkUploader<TChunk>,
  TEntry extends StreamEntry<TChunk, TUploader>,
  TSingle extends SingleTexEntryBase<TTex>,
  TOrientCache extends OrientCacheLike<TTex>,
> extends ChunkStreamRenderer<TCtx, TTex, TChunk, TUploader, TEntry, TSingle> {
  matcapTexture: TTex | null = null
  protected _matcapUrl: string | null = null
  protected readonly _defaultMatcap: string
  volumeTexture: TTex | null = null
  volumeGradientTexture: TTex | null = null
  overlayTexture: TTex | null = null
  /** A whole-volume stack's linear blend for slices; 3D draws overlayTexture. */
  protected _linearOverlayTexture: TTex | null = null
  /** The stack blends the view draws; it sets this before an overlay update. */
  wantedStackBlends: StackBlends = { render: true, slice: true }
  /** Those a colour-weighted stack holds; null: one texture serves every view. */
  protected _builtStackBlends: StackBlends | null = null
  overlayChunks: TTex[] | null = null
  /** The plan `overlayChunks` was resliced for; no other may draw it. */
  overlayChunksPlan: ChunkPlan | null = null
  paqdTexture: TTex | null = null
  paqdChunks: TTex[] | null = null
  paqdLutTexture: TTex | null = null
  paqdPickGrid: RgbaGrid | null = null
  readonly drawingStore: DrawingTextureStore<TCtx, TTex>
  placeholderOverlay: TTex | null = null
  cube = NVShapes.getCubeMesh()
  max3D = 0
  maxTextureDimension3D = 0
  protected readonly _limitName:
    | 'MAX_3D_TEXTURE_SIZE'
    | 'maxTextureDimension3D' = 'maxTextureDimension3D'
  protected readonly _backendLabel: string = 'GPU'
  /** Most bytes one 3D texture may hold, where the backend has such a limit. */
  protected readonly _maxTextureBytes: number = Infinity
  protected _hasUserBudget = false

  clipPlaneOverlay = false
  renderMode = 0
  sliceFrac: number[] = [1, 1, 1]
  isAlphaClipDark = false
  overlayAlphaBlend = OVERLAY_ALPHA_BLEND.MAX
  overlayColorBlend = OVERLAY_COLOR_BLEND.ADDITIVE
  overlayKeepsColormapAlpha = false
  /** The scene-wide `volumeIsNearestInterpolation`: reslice nothing smoothly. */
  isNearestForced = false
  /** The stack was blended with colour weights: slices draw its colour as is. */
  isOverlayLinear = false
  gamma = SCENE_DEFAULTS.gamma
  lodBrightnessCompensation = VOLUME_DEFAULTS.lodBrightnessCompensation
  lodOpacityCompensation = VOLUME_DEFAULTS.lodOpacityCompensation
  opacityCorrection = VOLUME_DEFAULTS.opacityCorrection
  sampleRate = VOLUME_DEFAULTS.sampleRate
  layerGradientMode = VOLUME_DEFAULTS.layerGradientMode
  layerDepthFade = VOLUME_DEFAULTS.layerDepthFade
  isOverlayOpacityCorrected = VOLUME_DEFAULTS.isOverlayOpacityCorrected
  gradientOpacity = VOLUME_DEFAULTS.gradientOpacity
  silhouette = VOLUME_DEFAULTS.silhouette
  gradientAmount = 0

  private _floorTexture: TTex | null = null
  private _isFloorHidden = false
  coarseFloorDims: [number, number, number] | null = null
  coarseFloorGradientTexture: TTex | null = null
  protected _coarseFloorKey: string | null = null
  private _coarseFloorVolume: NVImage | null = null

  get coarseFloorTexture(): TTex | null {
    return this._isFloorHidden ? null : this._floorTexture
  }

  /** Each frame: an automatic floor shows only under its own volume. */
  syncFloorOwner(base: NVImage | undefined): void {
    const owner = this._coarseFloorVolume?.floorOwner
    this._isFloorHidden = !!owner && base?.floorOwner !== owner
  }

  protected _floorGen = 0

  protected _singleGradDims: Vec3f | null = null
  protected _cubicVolumeSafe = true
  protected _activeDims: Vec3f = [0, 0, 0]
  protected overlayOrientCaches: (TOrientCache | null)[] = []
  protected keepOverlayOrientCaches = false
  protected volumeOrientCache: TOrientCache | null = null
  protected overlayRgbaCache: RGBATextureCache<TTex> | null = null
  protected volumeRgbaCache: RGBATextureCache<TTex> | null = null

  constructor(
    drawingBackend: DrawingTextureBackend<TCtx, TTex>,
    defaultMatcap = '',
  ) {
    super()
    this._defaultMatcap = defaultMatcap
    this.drawingStore = new DrawingTextureStore(drawingBackend)
  }

  get drawingTexture(): TTex | null {
    return this.drawingStore.texture
  }

  get drawingChunks(): TTex[] | null {
    return this.drawingStore.chunks
  }

  // --- Abstract backend hooks ---
  protected abstract _ctx(): TCtx | null
  /** Raw device 3D texture limit; one-shot modulator textures are not chunked. */
  protected abstract _deviceMax3D(ctx: TCtx): number
  protected abstract _deleteTexture(ctx: TCtx, tex: TTex | null): void
  protected abstract _orientOneShot(
    ctx: TCtx,
    vol: NVImage,
    target: NVImage,
    mtx: Float32Array,
    overlayOpacity: number,
    outDims?: readonly number[],
    mod?: ModulationTextureParams | null,
    sharedModTex?: TTex | null,
    keepColormapAlpha?: boolean,
    isSmooth?: boolean,
  ): Promise<TTex> | TTex
  protected abstract _orientOverlayChunked(
    ctx: TCtx,
    vol: NVImage,
    baseVol: NVImage,
    mtx: Float32Array,
    plan: ChunkPlan,
    opacity: number,
    mod: ModulationTextureParams | null,
    isSmooth: boolean,
  ): Promise<TTex[]> | TTex[]
  protected abstract _prepareOrientCache(
    ctx: TCtx,
    vol: NVImage,
    target: NVImage,
    mtx: Float32Array,
    overlayOpacity: number,
    existing: TOrientCache | null,
    mod: ModulationTextureParams | null,
    keepColormapAlpha?: boolean,
    isSmooth?: boolean,
  ): Promise<TOrientCache> | TOrientCache
  protected abstract _destroyOrientCache(
    ctx: TCtx,
    cache: TOrientCache | null,
  ): void
  protected abstract _prepareRgbaCache(
    ctx: TCtx,
    vol: NVImage,
    existing: RGBATextureCache<TTex> | null,
  ): RGBATextureCache<TTex>
  protected abstract _destroyRgbaCache(
    ctx: TCtx,
    cache: RGBATextureCache<TTex> | null,
  ): void
  protected abstract _buildGradient(
    ctx: TCtx,
    tex: TTex,
    dims: Vec3f,
  ): Promise<TTex> | TTex
  protected abstract _buildGradientSync(ctx: TCtx, tex: TTex, dims: Vec3f): TTex
  protected abstract _loadMatcapTex(ctx: TCtx, url: string): Promise<TTex>
  protected abstract _blendOverlays(
    ctx: TCtx,
    textures: TTex[],
    dims: number[],
    alpha: number,
    color: number,
    weights?: number[],
    colorWeights?: number[],
  ): Promise<TTex> | TTex
  protected abstract _createModTex(
    ctx: TCtx,
    mod: ModulationTextureParams,
  ): TTex
  protected abstract _uploadPaqdVolume(
    ctx: TCtx,
    paqdData: Uint8Array,
    dims: number[],
  ): TTex | null
  protected abstract _uploadPaqdChunk(
    ctx: TCtx,
    bytes: Uint8Array,
    dims: readonly [number, number, number],
  ): TTex | null
  protected abstract _uploadPaqdLut(ctx: TCtx, lut256: Uint8Array): TTex | null
  protected abstract _createChunkedEntry(
    base: StreamEntry<TChunk, TUploader>,
    plan: ChunkPlan,
  ): TEntry
  protected abstract _destroyChunk(ctx: TCtx, chunk: TChunk): void

  // --- Optional backend hooks ---
  protected _afterVolumeOrient(_ctx: TCtx): void {}
  protected _onMatcapUpdated(_ctx: TCtx): Promise<void> | void {}
  protected _onBindCachedEntry(_key: string, _entry: TEntry | TSingle): void {}
  protected _onActiveChunkedBound(_key: string): void {}
  protected _onActiveSingleBound(_key: string | null): void {}
  protected _isCurrentVolumeCacheOwned(): boolean {
    for (const e of this._texCache.values()) {
      if (e.kind === 'single' && e.volumeTexture === this.volumeTexture)
        return true
    }
    return false
  }
  protected _onSingleGradientBuilt(_key: string): void {}
  protected _onEvictCacheKey(_key: string): void {}
  protected _onChunkEvicted(
    _entry: TEntry,
    _ci: number,
    onResidencyChange?: (chunkIndex: number) => void,
  ): void {
    onResidencyChange?.(_ci)
  }
  protected _onStackFuseInvalidated(_chunkIndex: number): void {}
  protected _onFloorCleared(): void {}

  async updateVolume(
    ctx: TCtx,
    vol: NVImage,
    matcap = '',
    allVolumes: NVImage[] = [vol],
    perVolumeCache = false,
  ): Promise<void> {
    if (!this.isReady) return

    const srcDims: Vec3i = [vol.hdr.dims[1], vol.hdr.dims[2], vol.hdr.dims[3]]
    const rasDims: Vec3i = vol.dimsRAS
      ? [vol.dimsRAS[1], vol.dimsRAS[2], vol.dimsRAS[3]]
      : srcDims
    const limit = chunkLimitForBytes(
      rasDims,
      this.maxTextureDimension3D || this.max3D,
      this._maxTextureBytes,
    )
    const oversized =
      needsChunking(srcDims, limit) || needsChunking(rasDims, limit)
    // Made by a backend with a texture size limit; this one needs no bricks,
    // unless they are exploded or faded one by one.
    if (
      !oversized &&
      vol.chunkPlan &&
      sizeOnlyPlans.has(vol.chunkPlan) &&
      !vol.chunkExplode &&
      !vol.chunkBrickOpacity
    )
      vol.chunkPlan = undefined
    const forcedPlan = vol.chunkPlan

    const cacheKey = volumeCacheKey(vol)

    if (forcedPlan || oversized) {
      this._releaseSingleGradient(ctx)
      const chunkedEntry = await this._ensureChunkedVolumeEntry(
        ctx,
        vol,
        this._chunkResidencyBytes,
        buildModulationParams(vol, vol, allVolumes),
      )
      // An overlapping single-volume update (or a matcap rebuild) may have
      // built one during the upload.
      this._releaseSingleGradient(ctx)
      this._activeChunked = chunkedEntry
      this._cubicVolumeSafe = !vol.colormapLabel
      this._activeDims = [rasDims[0], rasDims[1], rasDims[2]]
      this._syncChunkedAliases(chunkedEntry)
      this._onActiveChunkedBound(cacheKey)
      await this._ensureMatcap(ctx, matcap)
      return
    }

    const mtx = NVTransforms.calculateOverlayTransformMatrix(vol, vol)
    const modParams = buildModulationParams(vol, vol, allVolumes)
    if (this._activeChunked || this._isCurrentVolumeCacheOwned()) {
      this.volumeTexture = null
      this.volumeGradientTexture = null
    }
    this._activeChunked = null
    this._cubicVolumeSafe = !vol.colormapLabel

    const priorEntry = cacheKey ? this._texCache.get(cacheKey) : undefined
    if (priorEntry?.kind === 'chunked') {
      this._evictTexEntry(ctx, cacheKey, priorEntry)
    }

    if (perVolumeCache) {
      const prior = cacheKey ? this._texCache.get(cacheKey) : undefined
      let entry = prior?.kind === 'single' ? prior : undefined
      const textureKey = wholeVolumeTextureKey(vol, mtx, modParams)
      if (entry && entry.textureKey !== textureKey) {
        this._evictTexEntry(ctx, cacheKey, entry)
        entry = undefined
      }
      if (!entry) {
        const volumeTexture = await this._orientOneShot(
          ctx,
          vol,
          vol,
          mtx as Float32Array,
          0,
          undefined,
          modParams,
        )
        this._afterVolumeOrient(ctx)
        const gradDims: Vec3f = [
          vol.hdr.dims[1],
          vol.hdr.dims[2],
          vol.hdr.dims[3],
        ]
        const volumeGradientTexture = this._needsGradient()
          ? await this._buildGradient(ctx, volumeTexture, gradDims)
          : null
        entry = {
          kind: 'single',
          volumeTexture,
          volumeGradientTexture,
          gradDims,
          dims: [rasDims[0], rasDims[1], rasDims[2]],
          isLabel: !!vol.colormapLabel,
          textureKey,
        } as TSingle
        if (cacheKey) this._texCache.set(cacheKey, entry)
      }
      this.volumeTexture = entry.volumeTexture
      this.volumeGradientTexture = entry.volumeGradientTexture
      this._singleGradDims = entry.gradDims
      this._activeDims = entry.dims
      this._onActiveSingleBound(cacheKey || null)
    } else {
      if (this.volumeGradientTexture) {
        this._deleteTexture(ctx, this.volumeGradientTexture)
        this.volumeGradientTexture = null
      }
      this._deleteNonCachedVolumeTexture(ctx)
      if (isRgbaDatatype(vol.hdr.datatypeCode)) {
        this._destroyOrientCache(ctx, this.volumeOrientCache)
        this.volumeOrientCache = null
        this.volumeRgbaCache = this._prepareRgbaCache(
          ctx,
          vol,
          this.volumeRgbaCache,
        )
        this.volumeTexture = this.volumeRgbaCache.texture
      } else {
        this._destroyRgbaCache(ctx, this.volumeRgbaCache)
        this.volumeRgbaCache = null
        try {
          this.volumeOrientCache = await this._prepareOrientCache(
            ctx,
            vol,
            vol,
            mtx as Float32Array,
            0,
            this.volumeOrientCache,
            modParams,
          )
        } catch (err) {
          // A failed replacement has already freed its old cache: never reuse it.
          this._destroyOrientCache(ctx, this.volumeOrientCache)
          this.volumeOrientCache = null
          throw err
        }
        this.volumeTexture = this.volumeOrientCache.outputTexture
      }
      this._afterVolumeOrient(ctx)
      const gradDims: Vec3f = [
        vol.hdr.dims[1],
        vol.hdr.dims[2],
        vol.hdr.dims[3],
      ]
      this._singleGradDims = gradDims
      this.volumeGradientTexture = this._needsGradient()
        ? await this._buildGradient(ctx, this.volumeTexture, gradDims)
        : null
      this._activeDims = [rasDims[0], rasDims[1], rasDims[2]]
      this._onActiveSingleBound(null)
    }

    await this._ensureMatcap(ctx, matcap)
  }

  /** A non-cached single volume owns its gradient; the chunked aliases replace it. */
  private _releaseSingleGradient(ctx: TCtx): void {
    if (
      !this._activeChunked &&
      this.volumeGradientTexture &&
      !this._isCurrentVolumeCacheOwned()
    ) {
      this._deleteTexture(ctx, this.volumeGradientTexture)
      this.volumeGradientTexture = null
    }
  }

  protected async _ensureChunkedVolumeEntry(
    ctx: TCtx,
    vol: NVImage,
    budgetBytes: number,
    modulation: ModulationTextureParams | null,
    onResidencyChange?: (chunkIndex: number) => void,
    basePlan?: ChunkPlan,
  ): Promise<TEntry> {
    const srcDims: Vec3i = [vol.hdr.dims[1], vol.hdr.dims[2], vol.hdr.dims[3]]
    const rasDims: Vec3i = vol.dimsRAS
      ? [vol.dimsRAS[1], vol.dimsRAS[2], vol.dimsRAS[3]]
      : srcDims
    const deviceLimit = this.maxTextureDimension3D || this.max3D
    const limit = chunkLimitForBytes(
      rasDims,
      deviceLimit,
      this._maxTextureBytes,
    )
    let plan = basePlan ?? vol.chunkPlan
    if (!plan) {
      plan = chunkVolume(rasDims, limit, [3, 3, 3])
      if (!needsChunking(rasDims, deviceLimit)) sizeOnlyPlans.add(plan)
    }
    const isTooLarge = sizeOnlyPlans.has(plan)
    if (!basePlan) vol.chunkPlan = plan
    const bpv = bytesPerSourceVoxel(vol.hdr.datatypeCode) || 4
    if (!loggedChunkPlans.has(plan)) {
      loggedChunkPlans.add(plan)
      const message = chunkPlanMessage({
        name: vol.name,
        datatypeCode: vol.hdr.datatypeCode,
        rasDims,
        limit: deviceLimit,
        isTooLarge,
        limitName: this._limitName ?? 'maxTextureDimension3D',
        plan,
      })
      log[message.level](message.text)
    }
    if (plan.chunks.length > MAX_CHUNKS_PER_TILE) {
      throw new Error(
        `Volume ${vol.name} tiles into ${plan.chunks.length} chunks, ` +
          `exceeding the per-tile limit of ${MAX_CHUNKS_PER_TILE}. ` +
          `Use a coarser pyramid level or crop the volume.`,
      )
    }
    const cacheKey = volumeCacheKey(vol)
    const displayKey = chunkedDisplayKey(vol, modulation)
    const sourceKey = volumeSourceKey(vol)
    let existing = cacheKey ? this._texCache.get(cacheKey) : undefined
    let waited = false
    while (
      existing?.kind === 'chunked' &&
      existing.plan !== plan &&
      existing.pendingSwap &&
      (waited || existing.pendingSwap.plan === plan)
    ) {
      plan = existing.pendingSwap.plan
      await existing.pendingSwap.done.catch(() => undefined)
      waited = true
      existing = cacheKey ? this._texCache.get(cacheKey) : undefined
    }
    if (
      existing &&
      existing.kind === 'chunked' &&
      existing.plan === plan &&
      existing.sourceKey === sourceKey
    ) {
      existing.volume = vol
      if (existing.displayKey !== displayKey) {
        existing.displayKey = displayKey
        existing.modulation = modulation
        const newUploader = await this._newChunkUploader(
          ctx,
          vol,
          existing.plan,
          existing.decoded,
          modulation,
        )
        existing.uploader.dispose()
        existing.uploader = newUploader
        existing.speculative.clear()
        const drawn = this._drawnChunk(existing)
        existing.manager.remap(new Map(), existing.plan.chunks.length)
        this._resetChunkBindings(existing)
        if (drawn >= 0) await this._uploadNow(existing, drawn)
      }
      return existing
    }
    // A new streamed volume must not hold up the scene for its first read: the
    // pump brings it. One already drawn does wait, or it would blink.
    let first = vol.chunkSource ? -1 : 0
    if (existing?.kind === 'chunked') {
      const drawn = this._drawnChunk(existing)
      first = existing.plan === plan ? drawn : Math.min(drawn, 0)
    }
    if (existing) this._evictTexEntry(ctx, cacheKey, existing)
    // Split only to allocate it: hold every brick, as one texture would,
    // unless the caller set a budget.
    let minBudgetBytes = 0
    if (isTooLarge && !this._hasUserBudget) {
      const { rgbaBytes, gradientBytes } = estimateChunkedBytes(plan, bpv)
      minBudgetBytes = rgbaBytes + gradientBytes
    }
    const decoded = new ByteLru<string, Uint8Array>(
      decodedTierBudgetBytes(budgetBytes, bpv),
    )
    const uploader = await this._newChunkUploader(
      ctx,
      vol,
      plan,
      decoded,
      modulation,
    )
    const entry = this._createChunkedEntry(
      {
        kind: 'chunked',
        volume: vol,
        manager: undefined as unknown as ChunkResidencyManager<TChunk>,
        uploader,
        plan,
        displayKey,
        sourceKey,
        modulation,
        cubicSafe: planSupportsCubic(plan),
        predictor: new ChunkTravelPredictor(),
        requestedThisFrame: [],
        speculative: new Set(),
        predictedCount: 0,
        decoded,
        sourceBytesPerVoxel: bpv,
        minBudgetBytes,
      },
      plan,
    )
    warnIfCubicUnsafe(vol.name, entry.cubicSafe, this.isCubicInterpolation)
    entry.manager = new ChunkResidencyManager<TChunk>(
      plan.chunks.length,
      Math.max(budgetBytes, minBudgetBytes),
      {
        bytesOf: (c) => residentBytesForChunkDesc(c.desc, c.hasGradient),
        destroy: (c) => this._destroyChunk(ctx, c),
        onEvict: (ci) => this._onChunkEvicted(entry, ci, onResidencyChange),
        prefetch: (ci) => entry.uploader.prefetchChunk(ci),
        cancel: (ci) => entry.uploader.cancelChunk(ci),
        onAdmit: onResidencyChange,
      },
    )
    if (first >= 0) await this._uploadNow(entry, first)
    if (cacheKey) this._texCache.set(cacheKey, entry)
    // A refocus during the first upload could not swap the uncached entry.
    if (!basePlan && vol.chunkPlan && vol.chunkPlan !== plan)
      await this.swapChunkedVolumePlan(ctx, vol, vol.chunkPlan)
    return entry
  }

  protected _syncChunkedAliases(entry: TEntry): void {
    const chunk0 = entry.manager.getChunk(0)
    this.volumeTexture = chunk0?.volumeTexture ?? null
    this.volumeGradientTexture = chunk0?.volumeGradientTexture ?? null
  }

  protected _onPlanSwapped(entry: TEntry): void {
    if (this._activeChunked === entry) this._syncChunkedAliases(entry)
  }

  protected async _ensureMatcap(ctx: TCtx, matcap: string): Promise<void> {
    if (this.matcapTexture === null || this._matcapUrl !== matcap) {
      const newTex = await loadMatcapOrDefault(
        matcap,
        this._defaultMatcap,
        (url) => this._loadMatcapTex(ctx, url),
      )
      if (this.matcapTexture) this._deleteTexture(ctx, this.matcapTexture)
      this.matcapTexture = newTex
      this._matcapUrl = matcap
      this._invalidateBindGroupCache()
    }
  }

  async loadMatcap(ctx: TCtx, matcapUrl: string): Promise<void> {
    if (!this.isReady) return
    try {
      const newTex = await this._loadMatcapTex(ctx, matcapUrl)
      if (this.matcapTexture) this._deleteTexture(ctx, this.matcapTexture)
      this.matcapTexture = newTex
      this._matcapUrl = matcapUrl
      this._invalidateBindGroupCache()
      await this._onMatcapUpdated(ctx)
    } catch (e) {
      log.warn('Matcap load failed', e)
    }
  }

  bindCachedVolume(cacheKey: string | undefined): boolean {
    if (!cacheKey) return false
    const entry = this._texCache.get(cacheKey)
    if (!entry) return false
    if (entry.kind === 'chunked') {
      this._activeChunked = entry
      this._cubicVolumeSafe = !entry.volume.colormapLabel
      if (entry.plan) this._activeDims = entry.plan.volumeDims
      this._syncChunkedAliases(entry)
    } else {
      this._activeChunked = null
      this._cubicVolumeSafe = !entry.isLabel
      this.volumeTexture = entry.volumeTexture
      this.volumeGradientTexture = entry.volumeGradientTexture
      this._singleGradDims = entry.gradDims
      this._activeDims = entry.dims
    }
    this._onBindCachedEntry(cacheKey, entry)
    return true
  }

  protected _ensureSingleGradients(): void {
    const ctx = this._ctx()
    if (!ctx || !this._needsGradient()) return
    for (const [key, entry] of this._texCache) {
      if (entry.kind !== 'single' || entry.volumeGradientTexture) continue
      entry.volumeGradientTexture = this._buildGradientSync(
        ctx,
        entry.volumeTexture,
        entry.gradDims,
      )
      this._onSingleGradientBuilt(key)
      if (entry.volumeTexture === this.volumeTexture) {
        this.volumeGradientTexture = entry.volumeGradientTexture
      }
    }
    if (
      !this._activeChunked &&
      this.volumeTexture &&
      !this.volumeGradientTexture &&
      this._singleGradDims
    ) {
      this.volumeGradientTexture = this._buildGradientSync(
        ctx,
        this.volumeTexture,
        this._singleGradDims,
      )
    }
  }

  protected async _fuseStackChunks(deadline: number): Promise<boolean> {
    const fuse = this._stackFuse
    const ctx = this._ctx()
    const base = this._activeChunked
    if (!fuse || !ctx || !base || this._stackRebuilding) return false
    const entries = this._stackEntries()
    const chunks = base.plan.chunks
    const alpha = this.overlayAlphaBlend
    const color = this.overlayColorBlend
    const weights = stackWeights(entries)
    const colorWeights = stackColorWeights(
      entries.map((e) => e.volume),
      color,
    )
    return fuse.pump(
      chunkRegions(base.plan),
      stackGeneration(entries),
      stackModes(entries, alpha, color),
      (i) => stackInputs(entries, i),
      (inputs, i) => {
        const dims = chunks[i].texDims
        return this._blendOverlays(
          ctx,
          inputs,
          [dims[0], dims[1], dims[2]],
          alpha,
          color,
          weights,
          colorWeights,
        )
      },
      deadline,
      MAX_CHUNK_UPLOADS_PER_FRAME,
      () => this._stackFuse === fuse && !this._stackRebuilding,
      !!colorWeights,
    )
  }

  protected _destroyTexEntry(ctx: TCtx, entry: TEntry | TSingle): void {
    if (entry.kind === 'chunked') {
      entry.manager.destroy()
      entry.uploader.dispose()
      entry.decoded.clear()
      if (this._activeChunked === entry) this._activeChunked = null
      if (this._activeOverlayChunked === entry)
        this._activeOverlayChunked = null
      const ci = this._combinedOverlayEntries.indexOf(entry)
      if (ci >= 0) this._combinedOverlayEntries.splice(ci, 1)
    } else {
      this._deleteTexture(ctx, entry.volumeTexture)
      if (entry.volumeGradientTexture) {
        this._deleteTexture(ctx, entry.volumeGradientTexture)
      }
    }
  }

  protected _evictTexEntry(
    ctx: TCtx,
    key: string | undefined,
    entry: TEntry | TSingle,
  ): void {
    this._destroyTexEntry(ctx, entry)
    if (!key) return
    this._texCache.delete(key)
    this._onEvictCacheKey(key)
  }

  /** Release any cached volume textures whose key is not in `keepKeys`. */
  pruneVolumeCache(keepKeys: Set<string>): void {
    const ctx = this._ctx()
    if (!ctx) return
    for (const [key, entry] of this._texCache) {
      if (keepKeys.has(key)) continue
      this._evictTexEntry(ctx, key, entry)
    }
  }

  async updateOverlays(
    ctx: TCtx,
    baseVol: NVImage,
    overlayVols: NVImage[],
    _paqdUniforms: readonly number[] = [0, 0, 0, 0],
  ): Promise<void> {
    if (!this.isReady) return
    this._builtStackBlends = null
    this.clearPaqd(ctx)

    if (!baseVol.dimsRAS) {
      this.clearOverlay(ctx)
      return
    }
    const dimsOut = [baseVol.dimsRAS[1], baseVol.dimsRAS[2], baseVol.dimsRAS[3]]
    const visible = overlayVols.filter(isVolumeDrawn)
    if (visible.length === 0) {
      this.clearOverlay(ctx)
      return
    }

    const paqdVols = visible.filter((v) => isPaqd(v.hdr) && v.colormapLabel)
    const standardVols = visible.filter((v) => !isPaqd(v.hdr))

    if (paqdVols.length > 0) {
      const prepared = preparePaqdOverlayData(baseVol, paqdVols, dimsOut)
      if (prepared) {
        const { paqdData, lut256 } = prepared
        this.paqdPickGrid = { data: paqdData, dims: dimsOut }
        if (baseVol.chunkPlan) {
          this._updatePaqdChunks(ctx, paqdData, dimsOut, baseVol.chunkPlan)
        } else {
          this.paqdTexture = this._uploadPaqdVolume(ctx, paqdData, dimsOut)
        }
        this.paqdLutTexture = this._uploadPaqdLut(ctx, lut256)
      }
    }

    const independentVols = standardVols.filter((v) => v.chunkOverlayOf)
    const reslicedVols = standardVols.filter((v) => !v.chunkOverlayOf)
    if (independentVols.length > 0) {
      await this._updateOverlayChunkedIndependent(ctx, independentVols[0], [
        baseVol,
        ...overlayVols,
      ])
      if (independentVols.length > 1) {
        log.warn(
          'only one independently-chunked overlay is supported; ' +
            'extra ones are ignored',
        )
      }
    } else {
      this.clearOverlayChunked()
    }

    if (baseVol.chunkPlan) {
      // A streamed stack reads each chunk's own flag (ChunkStackFuse.isLinear);
      // one left by an earlier whole-volume stack would reach the floor draw.
      this.isOverlayLinear = false
      const stack = overlayVols[0] === baseVol
      const streamable = (v: NVImage): boolean =>
        !!v.chunkSource && this._dimsMatchBase(v, baseVol)
      const others = reslicedVols.filter((v) => v !== baseVol)
      const streamedCombined = others.filter(streamable)
      const wholeReslice = others.filter((v) => !streamable(v))
      await this._updateCombinedOverlayChunked(ctx, streamedCombined, [
        baseVol,
        ...overlayVols,
      ])
      if (stack)
        this._stackFuse ??= new ChunkStackFuse(
          (t) => this._deleteTexture(ctx, t),
          (i) => this._onStackFuseInvalidated(i),
        )
      else this._clearStackFuse()
      await this._updateOverlayChunks(
        ctx,
        baseVol,
        baseVol.chunkPlan,
        wholeReslice,
        overlayVols,
      )
      return
    }
    this._clearCombinedOverlayChunked()
    this._destroyOverlayChunks(ctx)

    const inMem = reslicedVols.filter((v) => v.img)
    if (inMem.length < reslicedVols.length) {
      log.warn(
        'updateOverlays: skipping streamed overlay(s) with no in-memory image ' +
          'until the base volume is chunked',
      )
    }

    if (inMem.length === 0) {
      this.clearOverlay(ctx)
    } else {
      const vol = inMem[0]
      this._deleteNonCachedOverlayTexture(ctx)
      if (
        inMem.length === 1 &&
        isRgbaDatatype(vol.hdr.datatypeCode) &&
        !rgbaOverlayMatrix(baseVol, vol)
      ) {
        this._destroyOverlayOrientCaches(ctx)
        this.overlayRgbaCache = this._prepareRgbaCache(
          ctx,
          vol,
          this.overlayRgbaCache,
        )
        this.overlayTexture = this.overlayRgbaCache.texture
        this.isOverlayLinear = false
        return
      }
      this._destroyRgbaCache(ctx, this.overlayRgbaCache)
      this.overlayRgbaCache = null
      await this._orientOverlays(ctx, baseVol, inMem, overlayVols)
    }
  }

  protected async _orientOverlays(
    ctx: TCtx,
    baseVol: NVImage,
    vols: NVImage[],
    overlayVols: NVImage[],
  ): Promise<void> {
    const caches = this.overlayOrientCaches
    for (const c of caches.splice(vols.length)) this._destroyOrientCache(ctx, c)
    const temps: TTex[] = []
    try {
      const textures: TTex[] = []
      for (const [i, vol] of vols.entries()) {
        const mtx = NVTransforms.calculateOverlayTransformMatrix(
          baseVol,
          vol,
        ) as Float32Array
        const mod = buildModulationParams(vol, baseVol, [
          baseVol,
          ...overlayVols,
        ])
        const isSmooth = isSmoothReslice(
          vol,
          baseVol,
          mtx,
          this.isNearestForced,
        )
        if (
          isRgbaDatatype(vol.hdr.datatypeCode) ||
          (vols.length > 1 &&
            (this.overlayKeepsColormapAlpha || !this.keepOverlayOrientCaches))
        ) {
          this._destroyOrientCache(ctx, caches[i] ?? null)
          caches[i] = null
          const t = await this._orientOneShot(
            ctx,
            vol,
            baseVol,
            mtx,
            vol.opacity ?? 1,
            undefined,
            mod,
            null,
            this.overlayKeepsColormapAlpha,
            isSmooth,
          )
          temps.push(t)
          textures.push(t)
          continue
        }
        const cache = await this._prepareOrientCache(
          ctx,
          vol,
          baseVol,
          mtx,
          vol.opacity ?? 1,
          caches[i] ?? null,
          mod,
          this.overlayKeepsColormapAlpha,
          isSmooth,
        )
        caches[i] = cache
        textures.push(cache.outputTexture)
      }
      this._afterVolumeOrient(ctx)
      const colorWeights = this.overlayKeepsColormapAlpha
        ? stackColorWeights(vols, this.overlayColorBlend)
        : undefined
      const want = this.wantedStackBlends
      this.isOverlayLinear = !!colorWeights && want.slice
      const [, w, h, d] = baseVol.dimsRAS as number[]
      const blend = (cw?: number[]) =>
        this._blendOverlays(
          ctx,
          textures,
          [w, h, d],
          this.overlayAlphaBlend,
          this.overlayColorBlend,
          undefined,
          cw,
        )
      // Each is a whole RGBA8 volume, so only those the view draws.
      if (colorWeights && want.slice)
        this._linearOverlayTexture = await blend(colorWeights)
      if (vols.length === 1) this.overlayTexture = textures[0]
      else if (!colorWeights || want.render) this.overlayTexture = await blend()
      if (colorWeights)
        this._builtStackBlends = {
          render: this.overlayTexture !== null,
          slice: want.slice,
        }
    } catch (err) {
      // A failed replacement has already freed its old cache: never reuse it.
      this._destroyOverlayOrientCaches(ctx)
      throw err
    } finally {
      // A single colour overlay is drawn from its temporary.
      for (const t of temps)
        if (t !== this.overlayTexture) this._deleteTexture(ctx, t)
    }
  }

  protected _destroyOverlayOrientCaches(ctx: TCtx): void {
    for (const c of this.overlayOrientCaches) this._destroyOrientCache(ctx, c)
    this.overlayOrientCaches = []
  }

  async updateAffineOverlays(
    ctx: TCtx,
    baseVol: NVImage,
    vols: NVImage[],
    overlayVols: NVImage[],
  ): Promise<boolean> {
    const caches = this.overlayOrientCaches
    if (!this.isReady || !baseVol.dimsRAS) return false
    if (caches.length !== vols.length) return false
    if (vols.some((v) => isPaqd(v.hdr))) return false
    if (caches.includes(null)) {
      if (
        this.keepOverlayOrientCaches ||
        this.overlayKeepsColormapAlpha ||
        vols.some((v) => isRgbaDatatype(v.hdr.datatypeCode))
      )
        return false
      this.keepOverlayOrientCaches = true
    }
    this._deleteNonCachedOverlayTexture(ctx)
    await this._orientOverlays(ctx, baseVol, vols, overlayVols)
    return true
  }

  protected _deleteNonCachedVolumeTexture(ctx: TCtx): void {
    if (
      this.volumeTexture &&
      this.volumeTexture !== this.volumeOrientCache?.outputTexture &&
      this.volumeTexture !== this.volumeRgbaCache?.texture
    ) {
      this._deleteTexture(ctx, this.volumeTexture)
    }
    this.volumeTexture = null
  }

  clearVolume(ctx?: TCtx): void {
    const c = ctx ?? this._ctx()
    if (!c) return
    this._deleteNonCachedVolumeTexture(c)
    this._destroyOrientCache(c, this.volumeOrientCache)
    this.volumeOrientCache = null
    this._destroyRgbaCache(c, this.volumeRgbaCache)
    this.volumeRgbaCache = null
  }

  protected _deleteNonCachedOverlayTexture(ctx: TCtx): void {
    this._deleteRenderBlend(ctx)
    this._deleteSliceBlend(ctx)
  }

  private _deleteRenderBlend(ctx: TCtx): void {
    if (
      this.overlayTexture &&
      !this.overlayOrientCaches.some(
        (c) => c?.outputTexture === this.overlayTexture,
      ) &&
      this.overlayTexture !== this.overlayRgbaCache?.texture
    ) {
      this._deleteTexture(ctx, this.overlayTexture)
    }
    this.overlayTexture = null
  }

  private _deleteSliceBlend(ctx: TCtx): void {
    if (this._linearOverlayTexture)
      this._deleteTexture(ctx, this._linearOverlayTexture)
    this._linearOverlayTexture = null
  }

  get hasWeightedStack(): boolean {
    return this._builtStackBlends !== null
  }

  hasStackBlends(want: StackBlends): boolean {
    const built = this._builtStackBlends
    return (
      !built || ((built.render || !want.render) && (built.slice || !want.slice))
    )
  }

  /** Free the stack blend `want` leaves out; whether there was one. */
  freeStackBlends(ctx: TCtx, want: StackBlends): boolean {
    const built = this._builtStackBlends
    if (!built) return false
    const isRenderFreed = built.render && !want.render
    const isSliceFreed = built.slice && !want.slice
    if (isRenderFreed) this._deleteRenderBlend(ctx)
    if (isSliceFreed) {
      this._deleteSliceBlend(ctx)
      this.isOverlayLinear = false
    }
    if (!isRenderFreed && !isSliceFreed) return false
    this._builtStackBlends = { ...want }
    this._invalidateBindGroupCache()
    return true
  }

  clearOverlay(ctx?: TCtx): void {
    const c = ctx ?? this._ctx()
    if (!c) return
    this._builtStackBlends = null
    this._deleteNonCachedOverlayTexture(c)
    this._destroyOverlayOrientCaches(c)
    this.keepOverlayOrientCaches = false
    this._destroyRgbaCache(c, this.overlayRgbaCache)
    this.overlayRgbaCache = null
    this._destroyOverlayChunks(c)
    this.clearOverlayChunked()
    this._clearCombinedOverlayChunked()
    this._invalidateBindGroupCache()
  }

  /** The whole-volume image the 3D render draws instead of bricks, if it does. */
  get renderFloorVolume(): NVImage | null {
    const entry = this._activeChunked
    return entry && this._usesRenderFloor(entry)
      ? this._coarseFloorVolume
      : null
  }

  async setCoarseFloor(ctx: TCtx, coarseVol: NVImage | null): Promise<void> {
    if (!this.isReady) return
    const gen = ++this._floorGen
    this._onFloorCleared()
    if (!coarseVol) {
      if (this._floorTexture) this._deleteTexture(ctx, this._floorTexture)
      if (this.coarseFloorGradientTexture)
        this._deleteTexture(ctx, this.coarseFloorGradientTexture)
      this._floorTexture = null
      this.coarseFloorGradientTexture = null
      this.coarseFloorDims = null
      this._coarseFloorKey = null
      this._coarseFloorVolume = null
      return
    }
    const mtx = NVTransforms.calculateOverlayTransformMatrix(
      coarseVol,
      coarseVol,
    )
    const key = coarseFloorKey(coarseVol, mtx)
    if (key === this._coarseFloorKey && this._floorTexture) {
      this._coarseFloorVolume = coarseVol
      return
    }
    const tex = await this._orientOneShot(
      ctx,
      coarseVol,
      coarseVol,
      mtx as Float32Array,
      0,
    )
    const dims: [number, number, number] = coarseVol.dimsRAS
      ? [coarseVol.dimsRAS[1], coarseVol.dimsRAS[2], coarseVol.dimsRAS[3]]
      : [coarseVol.dims[1] ?? 1, coarseVol.dims[2] ?? 1, coarseVol.dims[3] ?? 1]
    const grad = await this._buildGradient(ctx, tex, dims)
    if (gen !== this._floorGen) {
      this._deleteTexture(ctx, tex)
      this._deleteTexture(ctx, grad)
      return
    }
    if (this._floorTexture) this._deleteTexture(ctx, this._floorTexture)
    if (this.coarseFloorGradientTexture)
      this._deleteTexture(ctx, this.coarseFloorGradientTexture)
    this._floorTexture = tex
    this.coarseFloorGradientTexture = grad
    this.coarseFloorDims = dims
    this._coarseFloorKey = key
    this._coarseFloorVolume = coarseVol
    this._onFloorCleared()
    if (coarseFloorKey(coarseVol, mtx) !== key)
      await this.setCoarseFloor(ctx, coarseVol)
  }

  protected async _updateOverlayChunks(
    ctx: TCtx,
    baseVol: NVImage,
    plan: ChunkPlan,
    standardVols: NVImage[],
    overlayVols: NVImage[],
  ): Promise<void> {
    this._deleteNonCachedOverlayTexture(ctx)
    this._destroyOverlayOrientCaches(ctx)
    this._destroyRgbaCache(ctx, this.overlayRgbaCache)
    this.overlayRgbaCache = null
    this._destroyOverlayChunks(ctx)

    const supported = standardVols.filter(
      (v) => !isRgbaDatatype(v.hdr.datatypeCode) && v.img,
    )
    if (supported.length < standardVols.length) {
      log.warn(
        'chunked overlay: RGB/RGBA-datatype overlays are not yet supported ' +
          'on oversized volumes, and streamed overlays without an in-memory ' +
          'image cannot be resliced whole; skipped',
      )
    }
    if (supported.length === 0) {
      this._invalidateBindGroupCache()
      return
    }

    const mtxs = supported.map(
      (v) =>
        NVTransforms.calculateOverlayTransformMatrix(
          baseVol,
          v,
        ) as Float32Array,
    )
    const mods = supported.map((v) =>
      buildModulationParams(v, baseVol, [baseVol, ...overlayVols]),
    )

    const smooth = supported.map((v, i) =>
      isSmoothReslice(v, baseVol, mtxs[i], this.isNearestForced),
    )

    if (supported.length === 1) {
      this.overlayChunks = await this._orientOverlayChunked(
        ctx,
        supported[0],
        baseVol,
        mtxs[0],
        plan,
        supported[0].opacity ?? 1,
        mods[0],
        smooth[0],
      )
      this.overlayChunksPlan = plan
      this._invalidateBindGroupCache()
      return
    }

    const limit = this._deviceMax3D(ctx)
    const safeMods = mods.map((mod) =>
      filterSupportedModulation(mod, limit, this._backendLabel),
    )
    const sharedModTextures: (TTex | null)[] = []
    const finals: TTex[] = []
    const layers: TTex[] = []
    try {
      for (const mod of safeMods)
        sharedModTextures.push(mod ? this._createModTex(ctx, mod) : null)
      for (const desc of plan.chunks) {
        const dims = desc.texDims
        const { scale, offset } = chunkTexBox(plan, desc)
        for (let i = 0; i < supported.length; i++) {
          const chunkMtx = chunkOverlayMatrix(mtxs[i], scale, offset)
          layers.push(
            await this._orientOneShot(
              ctx,
              supported[i],
              baseVol,
              chunkMtx,
              supported[i].opacity ?? 1,
              dims,
              chunkModulationParams(safeMods[i], scale, offset),
              sharedModTextures[i],
              false,
              smooth[i],
            ),
          )
        }
        finals.push(
          await this._blendOverlays(
            ctx,
            layers,
            [dims[0], dims[1], dims[2]],
            this.overlayAlphaBlend,
            this.overlayColorBlend,
          ),
        )
        for (const tex of layers) this._deleteTexture(ctx, tex)
        layers.length = 0
      }
    } catch (err) {
      for (const tex of layers) this._deleteTexture(ctx, tex)
      for (const tex of finals) this._deleteTexture(ctx, tex)
      throw err
    } finally {
      for (const texture of sharedModTextures) {
        if (texture) this._deleteTexture(ctx, texture)
      }
    }
    this.overlayChunks = finals
    this.overlayChunksPlan = plan
    this._invalidateBindGroupCache()
  }

  protected _destroyOverlayChunks(ctx: TCtx): void {
    if (!this.overlayChunks) return
    for (const tex of this.overlayChunks) this._deleteTexture(ctx, tex)
    this.overlayChunks = null
    this.overlayChunksPlan = null
  }

  clearPaqd(ctx?: TCtx): void {
    const c = ctx ?? this._ctx()
    this.paqdPickGrid = null
    if (c) {
      if (this.paqdTexture) {
        this._deleteTexture(c, this.paqdTexture)
        this.paqdTexture = null
      }
      this._destroyPaqdChunks(c)
      if (this.paqdLutTexture) {
        this._deleteTexture(c, this.paqdLutTexture)
        this.paqdLutTexture = null
      }
    }
    this._invalidateBindGroupCache()
  }

  protected _updatePaqdChunks(
    ctx: TCtx,
    paqdData: Uint8Array,
    dims: number[],
    plan: ChunkPlan,
  ): void {
    this._destroyPaqdChunks(ctx)
    const volumeDims: Vec3i = [dims[0], dims[1], dims[2]]
    const chunks: TTex[] = []
    for (const desc of plan.chunks) {
      const bytes = extractChunkBytes(
        paqdData,
        volumeDims,
        4,
        desc.texOrigin,
        desc.texDims,
      )
      const tex = this._uploadPaqdChunk(ctx, bytes, desc.texDims)
      if (tex) chunks.push(tex)
    }
    this.paqdChunks = chunks
    this._invalidateBindGroupCache()
  }

  protected _destroyPaqdChunks(ctx: TCtx): void {
    if (!this.paqdChunks) return
    for (const tex of this.paqdChunks) this._deleteTexture(ctx, tex)
    this.paqdChunks = null
  }

  hasVolume(): boolean {
    return this._activeChunked !== null || this.volumeTexture !== null
  }

  get hasChunkedVolume(): boolean {
    return this._activeChunked !== null
  }

  /** The whole-volume overlay the slices draw. */
  get sliceOverlayTexture(): TTex | null {
    return this._linearOverlayTexture ?? this.overlayTexture
  }

  hasOverlay(): boolean {
    return this.overlayTexture !== null
  }

  updateDrawingTexture(
    ctx: TCtx,
    rgba: Uint8Array,
    dims: number[],
    plan?: ChunkPlan,
    dirtyChunks?: readonly number[],
    dirtyBox?: VoxelBox,
  ): boolean {
    if (!this.isReady) return false
    const changed = this.drawingStore.update(
      ctx,
      rgba,
      dims,
      plan,
      dirtyChunks,
      dirtyBox,
    )
    if (changed) this._invalidateBindGroupCache()
    return changed
  }

  destroyDrawing(ctx?: TCtx): void {
    const c = ctx ?? this._ctx()
    this.drawingStore.destroy(c)
    this._invalidateBindGroupCache()
  }

  /** Build per-pass chunk draw plan and layer bindings shared by GL and WebGPU. */
  protected _prepareChunkDraw(
    entry: TEntry,
    overlayMode: boolean,
    rayDir: Float32Array | number[],
    volScale: Float32Array | number[],
    capToMaxChunks = false,
  ): ChunkDrawSetup<TTex, TChunk, TEntry> {
    const chunkCount = entry.manager.chunkCount
    const explode = entry.volume.chunkExplode
    const brickOpacity = entry.volume.chunkBrickOpacity
    const offsets = chunkOffsetFor(entry.plan, explode)
    const floorOnly = !overlayMode && this._usesRenderFloor(entry)
    const covered = (i: number): boolean => entry.manager.isCoveredByRetiring(i)
    let order = floorOnly
      ? []
      : chunkDrawOrder(
          entry.plan,
          entry.manager.retiringChunks as RetiringChunk<TChunk>[],
          covered,
          rayDir,
          offsets,
          volScale,
        )
    if (capToMaxChunks && order.length > MAX_CHUNKS_PER_TILE) {
      order = chunkDrawOrder(entry.plan, [], covered, rayDir, offsets, volScale)
    }
    const drawingChunks =
      !overlayMode &&
      this.drawingChunks &&
      this.drawingChunks.length === chunkCount
        ? this.drawingChunks
        : null
    const overlayChunks =
      !overlayMode && this.overlayChunksPlan === entry.plan
        ? this.overlayChunks
        : null
    const paqdChunks =
      !overlayMode && this.paqdChunks && this.paqdChunks.length === chunkCount
        ? this.paqdChunks
        : null
    const stackFuse =
      !overlayMode && entry === this._activeChunked ? this._stackFuse : null
    const stackRegions = stackFuse ? chunkRegions(entry.plan) : []
    const stackGen = stackFuse ? this._stackGen() : ''
    const combinedOverlay =
      !overlayMode &&
      entry === this._activeChunked &&
      this._combinedOverlayEntries.length === 1
        ? this._combinedOverlayEntries[0]
        : null
    const floorActive =
      !overlayMode &&
      entry === this._activeChunked &&
      this.coarseFloorTexture !== null &&
      this.coarseFloorGradientTexture !== null
    return {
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
    }
  }

  /** Compute floor-cube chunk uniforms (whole-volume when `chunkIndex < 0`). */
  protected _floorCubeUniforms(
    entry: TEntry,
    chunkIndex: number,
  ): ChunkSampleTransform & { cubicSafe: boolean } {
    const whole = chunkIndex < 0
    const cu = whole
      ? identityChunkSampleTransform(entry.plan.volumeDims)
      : chunkSampleTransform(entry.plan, chunkIndex)
    return {
      volumeDims: cu.volumeDims,
      subOrigin: cu.subOrigin,
      subSize: cu.subSize,
      dataOrigin: cu.subOrigin,
      dataSize: cu.subSize,
      rayStepTexVox: this.coarseFloorDims ?? cu.volumeDims,
      lodDownsample:
        this.coarseFloorDims && !whole
          ? dimsDownsample(entry.plan.volumeDims, this.coarseFloorDims)
          : 1,
      cubicSafe: entry.cubicSafe,
    }
  }

  protected _destroyBaseResources(ctx: TCtx): void {
    if (this.matcapTexture) {
      this._deleteTexture(ctx, this.matcapTexture)
      this.matcapTexture = null
      this._matcapUrl = null
    }
    // A cache entry owns the gradient it aliases and frees it below.
    if (this._activeChunked || this._isCurrentVolumeCacheOwned())
      this.volumeGradientTexture = null
    for (const entry of this._texCache.values()) {
      this._destroyTexEntry(ctx, entry)
    }
    this._texCache.clear()
    this._activeChunked = null
    this._activeOverlayChunked = null
    this._combinedOverlayEntries = []
    this.volumeTexture = null
    if (this.volumeGradientTexture) {
      this._deleteTexture(ctx, this.volumeGradientTexture)
      this.volumeGradientTexture = null
    }
    this.clearVolume(ctx)
    if (this._floorTexture) this._deleteTexture(ctx, this._floorTexture)
    if (this.coarseFloorGradientTexture)
      this._deleteTexture(ctx, this.coarseFloorGradientTexture)
    this._floorTexture = null
    this.coarseFloorGradientTexture = null
    this.coarseFloorDims = null
    this._coarseFloorVolume = null
    this._coarseFloorKey = null
    this._onFloorCleared()
    this.clearOverlay(ctx)
    this.clearPaqd(ctx)
    this.drawingStore.destroy(ctx)
    if (this.placeholderOverlay) {
      this._deleteTexture(ctx, this.placeholderOverlay)
      this.placeholderOverlay = null
    }
  }
}
