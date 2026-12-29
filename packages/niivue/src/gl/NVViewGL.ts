import { GlLineRenderer, type LineData } from '@niivue/uikit'
import { mat4, type vec3 } from 'gl-matrix'
import { effectiveDevicePixelRatio } from '@/devicePixelRatio'
import { defaultMatcap } from '@/documentMatcap'
import { log } from '@/logger'
import * as NVTransforms from '@/math/NVTransforms'
import type NVModel from '@/NVModel'
import type {
  NVImage,
  NVMesh,
  NVViewOptions,
  ViewHitTest,
  WebGLMeshGPU,
} from '@/NVTypes'
import type { SlidePlaneState, SlidePlaneTile } from '@/slide/slidePlane'
import type { MeshUploadStamp } from '@/view/meshGpuSync'
import type * as NVAnnotation from '@/view/NVAnnotation'
import type { BoxTile } from '@/view/NVBoxEdges'
import type {
  CinematicDrawing,
  CinematicFrameOptions,
  CinematicPaqd,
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
import type { UpdateBindGroupsOptions } from '@/view/volumeUpdateScope'
import {
  type ChunkSampleTransform,
  chunkSampleTransform,
} from '@/volume/chunking'
import type { SliceInterpolation } from '@/volume/interpolation'
import { version } from '../../package.json'
import { GLBench } from './bench'
import { BoxLineRenderer } from './boxLine'
import { CinematicRenderer } from './cinematic'
import { ColorbarRenderer } from './colorbar'
import { CompassRenderer } from './compass'
import { CrosshairRenderer } from './crosshair'
import { FontRenderer } from './font'
import { blendOver } from './glUtil'
import * as mesh from './mesh'
import { PolygonRenderer } from './polygon'
import { Polygon3DRenderer } from './polygon3d'
import { VolumeRenderer } from './render'
import { SliceRenderer } from './slice'
import { SlidePlaneRenderer } from './slidePlaneRender'
import { ThumbnailRenderer } from './thumbnail'

type MeshGpuWithShader = WebGLMeshGPU & MeshGpuBase

// Views sharing a context (controllers on one canvas) share its mesh shaders;
// the last view to go deletes them.
const contextViews = new WeakMap<WebGL2RenderingContext, Set<NVGlview>>()

export default class NVGlview extends NVViewBase<
  WebGL2RenderingContext,
  WebGLTexture,
  WebGL2RenderingContext,
  WebGL2RenderingContext,
  MeshGpuWithShader
> {
  protected readonly _backendName = 'WebGL2' as const
  protected readonly _isWebGPU = false
  protected readonly _cinematicUnavailableMsg =
    'cinematic unavailable (no EXT_color_buffer_float, or its shaders failed); drawing COMPOSITE'

  gl: WebGL2RenderingContext | null = null
  private _contextLost = false
  cinematicRenderer = new CinematicRenderer()
  max2D = 0
  max3D = 0
  fontTexture: WebGLTexture | null = null
  crosshairRenderer = new CrosshairRenderer()
  meshPipelines: Record<string, boolean>
  volumeRenderer: VolumeRenderer
  lineRenderer = new GlLineRenderer()
  boxLineRenderer = new BoxLineRenderer()
  compassRenderer = new CompassRenderer()
  polygonRenderer = new PolygonRenderer()
  polygon3DRenderer = new Polygon3DRenderer()
  fontRenderer = new FontRenderer()
  colorbarRenderer = new ColorbarRenderer()
  thumbnailRenderer = new ThumbnailRenderer()
  sliceRenderer = new SliceRenderer()
  slidePlaneRenderer = new SlidePlaneRenderer()
  orientCubeGpu: WebGLMeshGPU | null = null
  private _bench: GLBench | null = null

  constructor(
    canvas: HTMLCanvasElement,
    model: NVModel,
    options: NVViewOptions = {},
  ) {
    super(canvas, model, options, 'NVGlview')
    this.meshPipelines = {
      phong: true,
      flat: true,
      harmonics: true,
      silhouette: true,
      rim: true,
      crevice: true,
      crosscut: true,
      crosscut2: true,
      matte: true,
      studio: true,
      toon: true,
      outline: true,
      vertexColor: true,
    }
    this.volumeRenderer = new VolumeRenderer(defaultMatcap(options.matcaps))
    this.sliceRenderer.setDrawingStore(this.volumeRenderer.drawingStore)
  }

  async init(): Promise<void> {
    await this._initWebGL2()
    await this._createResources()
    await this._createPipelines()
    await this._updateBindings()
  }

  _initGL(
    canvas: HTMLCanvasElement,
    isAntiAlias: boolean,
  ): { gl: WebGL2RenderingContext; max2D: number; max3D: number } {
    const bounds = this.options.bounds
    const isSubCanvas =
      !!bounds &&
      !(
        bounds[0][0] === 0 &&
        bounds[0][1] === 0 &&
        bounds[1][0] === 1 &&
        bounds[1][1] === 1
      )
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: isAntiAlias,
      preserveDrawingBuffer: isSubCanvas,
    })

    if (!gl) {
      throw new Error(
        'Unable to initialize WebGL2. Your browser may not support it.',
      )
    }

    return {
      gl,
      max2D: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      max3D: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
    }
  }

  async _initWebGL2(): Promise<void> {
    const result = this._initGL(this.canvas, this.isAntiAlias)
    this.gl = result.gl
    const gl = this.gl
    this.max2D = result.max2D
    this.max3D = result.max3D
    this.canvas.addEventListener('webglcontextlost', this._handleContextLost)
    this.canvas.addEventListener(
      'webglcontextrestored',
      this._handleContextRestored,
    )
    let renderer = ''
    let vendor = ''
    const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info')
    if (rendererInfo) {
      vendor = gl.getParameter(rendererInfo.UNMASKED_VENDOR_WEBGL)
      renderer = gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL)
    }
    log.info(
      `WebGL2 ${renderer} :: ${vendor} - maxTexture 2D:${this.max2D} 3D:${this.max3D} antiAlias:${this.isAntiAlias} ${version}`,
    )
    this.boxLineRenderer.init(gl)
    this.compassRenderer.init(gl)
    this.polygonRenderer.init(gl)
    this.polygon3DRenderer.init(gl)
    this.colorbarRenderer.init(gl)
    this.thumbnailRenderer.init(gl)
    await this.fontRenderer.init(gl, this.options.font)
    mesh.init(gl)
    const views = contextViews.get(gl) ?? new Set()
    contextViews.set(gl, views.add(this))
    this.sliceRenderer.init(gl)
    this.slidePlaneRenderer.init(gl)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LESS)
    gl.clearDepth(1.0)
    gl.frontFace(gl.CCW)
    gl.enable(gl.BLEND)
    blendOver(gl)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
  }

  async _createResources(): Promise<void> {
    const gl = this.gl
    if (!gl) return
    const { chunkLimit, chunkResidencyBytes } = this._resolveChunkOptions(
      this.max3D,
    )
    await this.volumeRenderer.init(gl, chunkLimit, chunkResidencyBytes)
    this._applyChunkFadeMs()
    const attrs = mesh.getAttributeLocations(gl, 'phong')
    this.crosshairRenderer.init(
      gl,
      attrs.aPosition,
      attrs.aNormal,
      attrs.aColor,
    )
    this._createOrientCube(gl)
  }

  _createOrientCube(gl: WebGL2RenderingContext): void {
    const { vertexData, indices } = this._createOrientCubeGeometry()
    const vao = gl.createVertexArray()
    if (!vao) return
    gl.bindVertexArray(vao)
    const vertexBuffer = gl.createBuffer()
    if (!vertexBuffer) {
      gl.bindVertexArray(null)
      return
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.STATIC_DRAW)
    const shaderAttrs = mesh.getAttributeLocations(gl, 'vertexColor')
    mesh.setVertexAttribs(
      gl,
      shaderAttrs.aPosition,
      shaderAttrs.aNormal,
      shaderAttrs.aColor,
    )
    const indexBuffer = gl.createBuffer()
    if (!indexBuffer) {
      gl.bindVertexArray(null)
      return
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    this.orientCubeGpu = {
      vao,
      vertexBuffer,
      indexBuffer,
      indexCount: indices.length,
    }
  }

  async _createPipelines(): Promise<void> {}

  _updateBindings(opts: UpdateBindGroupsOptions = {}): Promise<void> {
    return this.updateBindGroups(opts)
  }

  get bench(): GLBench {
    if (!this._bench) this._bench = new GLBench(this)
    return this._bench
  }

  protected _getDevice(): WebGL2RenderingContext | null {
    return this.gl
  }

  protected _isDeviceLost(gl: WebGL2RenderingContext): boolean {
    return this._contextLost || gl.isContextLost()
  }

  protected _checkRenderReady(): ViewRenderReady {
    const gl = this.gl
    if (!gl || this._contextLost || gl.isContextLost()) return 'skip'
    if (this.isBusy) return 'retry'
    return 'ok'
  }

  private _glBoundsY(): number {
    return this.canvas.height - this._boundsOffsetY - this._boundsHeight
  }

  protected _prepareFrameTarget(): WebGL2RenderingContext | null {
    return this.gl
  }

  protected _renderThumbnail(gl: WebGL2RenderingContext, md: NVModel): void {
    const glY = this._glBoundsY()
    if (this._isSubCanvasBounds) {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(
        this._boundsOffsetX,
        glY,
        this._boundsWidth,
        this._boundsHeight,
      )
    }
    gl.viewport(this._boundsOffsetX, glY, this._boundsWidth, this._boundsHeight)
    const bg = md.scene.backgroundColor
    gl.clearColor(bg[0], bg[1], bg[2], bg[3])
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    this.thumbnailRenderer.draw(gl)
    if (this._isSubCanvasBounds) gl.disable(gl.SCISSOR_TEST)
  }

  protected _setColorbarContentRect(
    _gl: WebGL2RenderingContext,
    rect: [number, number, number, number] | null,
  ): void {
    this.colorbarRenderer.setContentRect(rect)
  }

  protected _beginMainPass(
    gl: WebGL2RenderingContext,
    md: NVModel,
  ): WebGL2RenderingContext {
    const glY = this._glBoundsY()
    if (this._isSubCanvasBounds) {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(
        this._boundsOffsetX,
        glY,
        this._boundsWidth,
        this._boundsHeight,
      )
    }
    gl.viewport(this._boundsOffsetX, glY, this._boundsWidth, this._boundsHeight)
    const bg = md.scene.backgroundColor
    gl.clearColor(bg[0], bg[1], bg[2], bg[3])
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    return gl
  }

  protected _ensureCinematic(gl: WebGL2RenderingContext): boolean {
    return this.cinematicRenderer.ensure(gl)
  }

  protected _prepareCinematic(
    _gl: WebGL2RenderingContext,
    base: NVImage,
    labels: NVImage | null,
    drawn: CinematicDrawing | null,
    opts: CinematicFrameOptions,
    overlay: WebGLTexture | null,
    paqd: CinematicPaqd<WebGLTexture> | null,
    overlayVersion: number,
  ): boolean {
    return this.cinematicRenderer.prepare(
      base,
      labels,
      drawn,
      opts,
      overlay,
      paqd,
      overlayVersion,
    )
  }

  protected _tileRect(ltwh: number[]): number[] {
    return [
      this._boundsOffsetX + ltwh[0],
      this.canvas.height - this._boundsOffsetY - ltwh[1] - ltwh[3],
      ltwh[2],
      ltwh[3],
    ]
  }

  protected _setTileViewport(gl: WebGL2RenderingContext, ltwh: number[]): void {
    const r = this._tileRect(ltwh)
    gl.viewport(r[0], r[1], r[2], r[3])
  }

  protected _afterBindTileVolume(_gl: WebGL2RenderingContext): void {}

  protected _drawChunkedSliceFloor(
    gl: WebGL2RenderingContext,
    _tileIndex: number,
    vol: NVImage,
    floorTex: WebGLTexture,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    floorTransform: ChunkSampleTransform,
  ): void {
    this.sliceRenderer.draw(
      gl,
      floorTex,
      this.volumeRenderer.sliceOverlayTexture,
      vol,
      sliceMd,
      mvpMatrix,
      axCorSag,
      sliceFrac,
      numVolumes,
      interpolation,
      1,
      this.volumeRenderer.paqdTexture,
      this.volumeRenderer.paqdLutTexture,
      0,
      this.model.volume.paqdUniforms,
      this.model.volume.isV1SliceShader,
      floorTransform,
      -1,
      true,
    )
  }

  protected _drawChunkedSliceTile(
    gl: WebGL2RenderingContext,
    _tileIndex: number,
    vol: NVImage,
    chunked: ActiveChunkedSlice<WebGLTexture>,
    ci: number,
    chunkTex: WebGLTexture,
    sliceMd: SliceRenderModel,
    mvpMatrix: Float32Array,
    axCorSag: number,
    sliceFrac: number,
    numVolumes: number,
    interpolation: SliceInterpolation,
    numPaqd: number,
  ): void {
    this.sliceRenderer.draw(
      gl,
      chunkTex,
      chunked.overlayChunks
        ? chunked.overlayChunks[ci]
        : this.volumeRenderer.sliceOverlayTexture,
      vol,
      sliceMd,
      mvpMatrix,
      axCorSag,
      sliceFrac,
      numVolumes,
      interpolation,
      1,
      chunked.paqdChunks
        ? chunked.paqdChunks[ci]
        : this.volumeRenderer.paqdTexture,
      this.volumeRenderer.paqdLutTexture,
      numPaqd,
      this.model.volume.paqdUniforms,
      this.model.volume.isV1SliceShader,
      chunkSampleTransform(chunked.plan, ci),
      ci,
      false,
      this.volumeRenderer.activeChunkedSliceFade(ci),
    )
  }

  protected _drawSingleSlice(
    gl: WebGL2RenderingContext,
    _tileIndex: number,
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
      gl,
      this.volumeRenderer.volumeTexture as WebGLTexture,
      this.volumeRenderer.sliceOverlayTexture,
      vol,
      sliceMd,
      mvpMatrix,
      axCorSag,
      sliceFrac,
      numVolumes,
      interpolation,
      1,
      this.volumeRenderer.paqdTexture,
      this.volumeRenderer.paqdLutTexture,
      numPaqd,
      this.model.volume.paqdUniforms,
      this.model.volume.isV1SliceShader,
    )
  }

  protected _drawCinematicTile(
    _gl: WebGL2RenderingContext,
    input: CinematicTileInput,
  ): void {
    this.cinematicRenderer.draw(input)
  }

  protected _drawVolume3D(
    gl: WebGL2RenderingContext,
    _tileIndex: number,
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
      gl,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale,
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
    gl: WebGL2RenderingContext,
    _tileIndex: number,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
    volScale: number[],
    rayDir: Float32Array,
    numVolumes: number,
  ): void {
    const md = this.model
    this.volumeRenderer.drawOverlayChunked(
      gl,
      mvpMatrix,
      normalMatrix,
      matRAS,
      volScale,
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
    gl: WebGL2RenderingContext,
    _tileIndex: number,
    _tileCount: number,
    axCorSag: number,
    chRadiusMM: number,
    chMvp: Float32Array,
    normalMatrix: Float32Array,
    hiddenAlpha: number,
  ): number {
    this.crosshairRenderer.update(this.model, chRadiusMM)
    this.crosshairRenderer.draw(gl, chMvp, normalMatrix, axCorSag)
    if (hiddenAlpha > 0) {
      this.crosshairRenderer.drawXRay(
        gl,
        chMvp,
        normalMatrix,
        axCorSag,
        hiddenAlpha,
      )
    }
    return 0
  }

  protected _drawTileMeshes(
    gl: WebGL2RenderingContext,
    _tileIndex: number,
    _tileCount: number,
    axCorSag: number,
    _ltwh: number[],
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
    if (hasSlab) gl.depthRange(0, NVTransforms.SLAB_DEPTH_MAX)
    for (const m of meshes) {
      const mGpu = this._getMeshGpu(m)
      if (!mGpu) continue
      const opacity = m.opacity ?? 1.0
      const shaderType =
        isSlice && mGpu.sliceShaderType ? mGpu.sliceShaderType : mGpu.shaderType
      mesh.drawWithGpu(
        gl,
        m,
        mGpu,
        shaderType === 'crosscut2' ? mvpMatrix : meshMvp,
        normalMatrix,
        opacity,
        shaderType,
        ccMM,
        ccPlanes,
      )
    }
    if (hasSlab) gl.depthRange(0, 1)
    if (xrayAlpha > 0) {
      if (chSlot >= 0) {
        this.crosshairRenderer.drawXRay(
          gl,
          chMvp,
          normalMatrix,
          axCorSag,
          xrayAlpha,
        )
      }
      if (meshes.length > 0) {
        if (hasSlab) gl.depthRange(0, NVTransforms.SLAB_DEPTH_MAX)
        for (const m of meshes) {
          const mGpu = this._getMeshGpu(m)
          if (!mGpu) continue
          const opacity = (m.opacity ?? 1.0) * xrayAlpha
          const shaderType =
            isSlice && mGpu.sliceShaderType
              ? mGpu.sliceShaderType
              : mGpu.shaderType
          mesh.drawWithGpu(
            gl,
            m,
            mGpu,
            meshMvp,
            normalMatrix,
            opacity,
            shaderType,
            ccMM,
            ccPlanes,
            true,
          )
        }
        if (hasSlab) gl.depthRange(0, 1)
      }
    }
  }

  protected _drawAnnotations3D(
    gl: WebGL2RenderingContext,
    ann3DData: NVAnnotation.Annotation3DRenderData,
    mvpMatrix: Float32Array,
  ): void {
    this.polygon3DRenderer.draw(gl, ann3DData, mvpMatrix)
    this.polygon3DRenderer.drawXRay(gl, ann3DData, mvpMatrix, 0.5)
    this.polygon3DRenderer.endPasses(gl)
  }

  protected _drawSlidePlane(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    drawn: SlidePlaneTile[],
    slidePlane: SlidePlaneState,
  ): void {
    this.slidePlaneRenderer.draw(
      gl,
      mvpMatrix,
      drawn,
      slidePlane.slide,
      slidePlane.pixelToWorld,
    )
    if (slidePlane.annotation) {
      this.slidePlaneRenderer.drawAnnotation(
        gl,
        mvpMatrix,
        slidePlane.annotation,
      )
    }
  }

  protected _canDrawOrientCube(): boolean {
    return this.orientCubeGpu !== null
  }

  protected _drawOrientCube(
    gl: WebGL2RenderingContext,
    _tileIndex: number,
    cubeMVP: Float32Array,
  ): void {
    const gpu = this.orientCubeGpu
    if (!gpu) return
    const identNorm = mat4.create()
    mesh.useShader(gl, 'vertexColor', cubeMVP, identNorm as Float32Array, 1.0)
    gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.CULL_FACE)
    gl.cullFace(gl.BACK)
    gl.bindVertexArray(gpu.vao)
    gl.drawElements(gl.TRIANGLES, gpu.indexCount, gl.UNSIGNED_INT, 0)
    gl.bindVertexArray(null)
    gl.enable(gl.DEPTH_TEST)
  }

  protected _drawCompasses(
    gl: WebGL2RenderingContext,
    compasses: SliceCompass[],
  ): void {
    this.compassRenderer.draw(gl, compasses, [
      this._boundsOffsetX,
      this.canvas.height - this._boundsOffsetY,
    ])
  }

  protected _setFullViewport(gl: WebGL2RenderingContext): void {
    gl.viewport(
      this._boundsOffsetX,
      this._glBoundsY(),
      this._boundsWidth,
      this._boundsHeight,
    )
  }

  protected _drawColorbars(gl: WebGL2RenderingContext): void {
    this.colorbarRenderer.draw(gl, null)
  }

  protected _drawPolygonsAndText(
    gl: WebGL2RenderingContext,
    annotation: NVAnnotation.AnnotationRenderData | null,
    labels: GlyphBatch[],
  ): void {
    if (annotation) this.polygonRenderer.draw(gl, annotation)
    this.fontRenderer.draw(gl, labels)
  }

  protected _drawLinesAndBoxes(
    gl: WebGL2RenderingContext,
    lines: LineData[],
    boxEdges: Float32Array<ArrayBuffer> | null,
    boxTiles: BoxTile[],
  ): void {
    const bx = this._boundsOffsetX
    const bw = this._boundsWidth
    const bh = this._boundsHeight
    const glY = this._glBoundsY()
    this.lineRenderer.draw(gl, lines, bw, bh)
    if (boxEdges) {
      this.boxLineRenderer.draw(gl, boxEdges, boxTiles, [bx, glY, bw, bh])
      gl.viewport(bx, glY, bw, bh)
      if (this._isSubCanvasBounds) gl.scissor(bx, glY, bw, bh)
      else gl.disable(gl.SCISSOR_TEST)
    }
  }

  protected _finishFrame(gl: WebGL2RenderingContext, settled: boolean): void {
    if (this.overlayDraw) {
      this.overlayDraw({
        handle: { backend: 'webgl2', gl },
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
    if (this._isSubCanvasBounds) gl.disable(gl.SCISSOR_TEST)
    markSubmitStart()
    markEnd()
  }

  protected _scheduleCinematicRefine(gl: WebGL2RenderingContext): void {
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    const poll = (): void => {
      const ctx = this.gl
      if (this._contextLost || ctx?.isContextLost()) {
        this._cinematicScheduled = false
        return
      }
      if (
        ctx &&
        fence &&
        ctx.getSyncParameter(fence, ctx.SYNC_STATUS) !== ctx.SIGNALED
      ) {
        requestAnimationFrame(poll)
        return
      }
      if (ctx && fence) ctx.deleteSync(fence)
      this._cinematicScheduled = false
      this.render()
    }
    requestAnimationFrame(poll)
  }

  protected _buildColorbars(gl: WebGL2RenderingContext): void {
    this.colorbarRenderer.buildColorbars(
      gl,
      this.model.collectColorbars(),
      this.model.scene.backgroundColor,
    )
  }

  protected _clearOverlay(gl: WebGL2RenderingContext): void {
    this.volumeRenderer.clearOverlay(gl)
  }

  protected _maskOverlayByBackground(
    gl: WebGL2RenderingContext,
    baseVol: NVImage,
  ): void {
    if (baseVol.dimsRAS) {
      this.volumeRenderer.maskOverlayByBackground(gl, [
        baseVol.dimsRAS[1],
        baseVol.dimsRAS[2],
        baseVol.dimsRAS[3],
      ])
    }
  }

  protected _destroyDrawing(gl: WebGL2RenderingContext | null): void {
    if (gl) this.volumeRenderer.destroyDrawing(gl)
  }

  protected _writeMeshVertices(
    gl: WebGL2RenderingContext,
    m: NVMesh,
    gpu: MeshGpuWithShader,
  ): boolean {
    return mesh.writeMeshVertices(gl, m, gpu)
  }

  protected _uploadMeshGpu(
    gl: WebGL2RenderingContext,
    m: NVMesh,
    shaderType: string,
    sliceShaderType: string,
    uploadStamp: MeshUploadStamp,
  ): MeshGpuWithShader {
    const gpu = mesh.uploadMeshGPU(gl, m, { shaderType, sliceShaderType })
    return { ...gpu, uploadStamp }
  }

  protected _destroyMeshGpu(
    gl: WebGL2RenderingContext | null,
    gpu: MeshGpuWithShader,
  ): void {
    if (gl) mesh.destroyMeshGpu(gl, gpu)
  }

  protected async _runDepthPick(
    gl: WebGL2RenderingContext,
    tile: SliceTile,
    _hit: ViewHitTest,
    x: number,
    y: number,
    mvpMatrix: mat4,
    _normalMatrix: mat4,
    rayDir: vec3,
    volumes: NVImage[],
    stack: boolean,
    includeVolume: boolean,
    meshes: NVMesh[],
  ): Promise<DepthPickResult | null> {
    const ltwh = tile.leftTopWidthHeight as number[]
    const md = this.model
    const canvasHeight = this.canvas.height
    const dpBx = this._boundsOffsetX
    const dpBy = this._boundsOffsetY
    gl.viewport(
      dpBx + ltwh[0],
      canvasHeight - dpBy - ltwh[3] - ltwh[1],
      ltwh[2],
      ltwh[3],
    )
    const scissorX = dpBx + Math.floor(x)
    const scissorY = canvasHeight - dpBy - Math.floor(y) - 1
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(scissorX, scissorY, 1, 1)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    if (includeVolume) {
      const vol = volumes[0]
      if (vol?.matRAS && vol.volScale) {
        this.volumeRenderer.drawDepthPick(
          gl,
          mvpMatrix as Float32Array,
          vol.matRAS as Float32Array,
          vol.volScale,
          rayDir as Float32Array,
          md.clipPlanes,
          md.scene.isClipPlaneCutaway,
          Math.min(volumes.length, 2),
          md.volume.paqdUniforms,
          stack ? 0 : 1,
        )
      }
    }
    for (const m of meshes) {
      const mGpu = this._getMeshGpu(m)
      if (!mGpu) continue
      mesh.drawDepthPick(gl, mGpu, mvpMatrix as Float32Array)
    }
    const pixel = new Uint8Array(4)
    gl.readPixels(scissorX, scissorY, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    gl.disable(gl.SCISSOR_TEST)
    const bgc = md.scene.backgroundColor
    gl.clearColor(bgc[0], bgc[1], bgc[2], bgc[3])
    if (pixel[3] === 0) return null
    const depth = pixel[0] / 255.0 + pixel[1] / 65025.0 + pixel[2] / 16581375.0
    const isMesh = pixel[3] < 200
    log.debug(
      `depthPick: pixel=[${pixel[0]},${pixel[1]},${pixel[2]},${pixel[3]}] depth=${depth} isMesh=${isMesh}`,
    )
    return { depth, isMesh }
  }

  resize(): void {
    if (!this.gl) return
    const dpr = effectiveDevicePixelRatio(this.forceDevicePixelRatio)
    this._dpr = dpr
    const rect = this.canvas.getBoundingClientRect()
    const targetW = Math.max(1, Math.floor(rect.width * dpr))
    const targetH = Math.max(1, Math.floor(rect.height * dpr))
    if (this.canvas.width !== targetW) this.canvas.width = targetW
    if (this.canvas.height !== targetH) this.canvas.height = targetH
    this._computeBoundsPixels()
    const bw = this._boundsWidth
    const bh = this._boundsHeight
    this.polygonRenderer.resize(this.gl, bw, bh)
    this.fontRenderer.resize(
      this.gl,
      bw,
      bh,
      dpr,
      this.model.ui.fontScale,
      this.model.ui.fontMinSize,
    )
    this.colorbarRenderer.resize(this.gl, bw, bh, this.fontRenderer.fontPx)
    this.thumbnailRenderer.resize(this.gl, bw, bh)
    this.render()
  }

  private _handleContextLost = (event: Event): void => {
    event.preventDefault()
    this._contextLost = true
    // Its programs die with the context: the restored views must compile anew.
    if (this.gl) {
      mesh.destroy(this.gl)
      contextViews.delete(this.gl)
    }
    log.error(
      'WebGL2 context lost — likely GPU out of memory. Reduce ' +
        'maxChunkResidencyBytes or use a coarser level.',
    )
  }

  private _handleContextRestored = (): void => {
    log.info('WebGL2 context restored — rebuilding the view.')
    this.onContextLost?.()
  }

  destroy(): void {
    this.canvas.removeEventListener('webglcontextlost', this._handleContextLost)
    this.canvas.removeEventListener(
      'webglcontextrestored',
      this._handleContextRestored,
    )
    this.onChunkStream = null
    this.onStackBlendMissing = null
    const gl = this.gl
    if (!gl) return
    this._destroyMeshResources()
    this.crosshairRenderer.destroy()
    if (this.orientCubeGpu) {
      mesh.destroyMeshGpu(gl, this.orientCubeGpu)
      this.orientCubeGpu = null
    }
    if (this.fontTexture) gl.deleteTexture(this.fontTexture)
    this.fontTexture = null
    this._bench?.destroy()
    this._bench = null
    this.volumeRenderer.destroy()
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
    const views = contextViews.get(gl)
    views?.delete(this)
    if (!views?.size) mesh.destroy(gl)
    this.gl = null
  }
}
