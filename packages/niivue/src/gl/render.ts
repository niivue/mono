import type { ByteLru } from '@/byteLru'
import {
  invGamma,
  lodGammaExponent,
  lodOpacityScale,
  VOLUME_RENDER_MODE,
} from '@/NVConstants'
import { loadImageElement } from '@/NVLoader'
import type { NVImage } from '@/NVTypes'
import type { DrawingTextureBackend } from '@/view/NVDrawingStore'
import type { RGBATextureCache } from '@/view/NVOrient'
import {
  GENERIC_RENDER_VARIANT,
  renderVariantDefines,
  renderVariantKey,
} from '@/view/NVRenderVariant'
import { chunkExplodedMatRAS } from '@/volume/ChunkExplode'
import type { RetiringChunk } from '@/volume/ChunkResidency'
import {
  DEFAULT_CHUNK_RESIDENCY_BYTES,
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
import { blendOverlayData, weightAlpha } from '@/volume/overlayBlend'
import {
  type SingleTexEntryBase,
  type Vec3f,
  VolumeRendererBase,
} from '@/volume/VolumeRendererBase'
import { blendOverlaysGL, destroyBlendOverlaysGL } from './blendOverlays'
import * as depthPickShader from './depthPickShader'
import { blendOver, setTexParams } from './glUtil'
import * as gradient from './gradient'
import {
  type ChunkUploaderGL,
  createChunkUploaderGL,
  destroyVolumeChunksGL,
  type VolumeChunkGL,
} from './orientChunked'
import * as orientOverlay from './orientOverlay'
import * as renderShader from './renderShader'
import { compileShaderAsync, Shader } from './shader'

const glDrawingBackend: DrawingTextureBackend<
  WebGL2RenderingContext,
  WebGLTexture
> = {
  create(gl, rgba, width, height, depth) {
    const tex = gl.createTexture()
    if (!tex) return null
    gl.bindTexture(gl.TEXTURE_3D, tex)
    setTexParams(gl, gl.TEXTURE_3D, gl.NEAREST)
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      width,
      height,
      depth,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    )
    gl.bindTexture(gl.TEXTURE_3D, null)
    return tex
  },
  write(gl, tex, rgba, width, height, depth) {
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.texSubImage3D(
      gl.TEXTURE_3D,
      0,
      0,
      0,
      0,
      width,
      height,
      depth,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    )
    gl.bindTexture(gl.TEXTURE_3D, null)
  },
  writeBox(gl, tex, box) {
    const [ox, oy, oz] = box.origin
    const [sx, sy, sz] = box.size
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.texSubImage3D(
      gl.TEXTURE_3D,
      0,
      ox,
      oy,
      oz,
      sx,
      sy,
      sz,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      box.bytes,
    )
    gl.bindTexture(gl.TEXTURE_3D, null)
  },
  destroy(gl, tex) {
    gl?.deleteTexture(tex)
  },
}

type SingleTexEntry = SingleTexEntryBase<WebGLTexture>
type ChunkedTexEntry = StreamEntry<VolumeChunkGL, ChunkUploaderGL>

const renderFragmentShader = (key: number): string =>
  renderShader.fragmentShader.replace(
    '#version 300 es\n',
    `#version 300 es\n${renderVariantDefines(key)}`,
  )

// The Shader class does not resolve uniform arrays.
function withClipPlanes(gl: WebGL2RenderingContext, shader: Shader): Shader {
  shader.uniforms.clipPlanes = gl.getUniformLocation(
    shader.program,
    'clipPlanes[0]',
  )
  return shader
}

export class VolumeRenderer extends VolumeRendererBase<
  WebGL2RenderingContext,
  WebGLTexture,
  VolumeChunkGL,
  ChunkUploaderGL,
  ChunkedTexEntry,
  SingleTexEntry,
  orientOverlay.OverlayTextureCache
> {
  // WebGL2 clip space has z in [-w, w]; chunksInFrustum culls against that
  // near plane.
  protected readonly clipSpaceZeroToOne = false
  protected override readonly _limitName = 'MAX_3D_TEXTURE_SIZE'
  // WebGL2 cannot report its allocation limit. Chrome refused a 3D texture
  // above 1280 MiB on Metal and 1024 MiB on SwiftShader, and drew black.
  protected override readonly _maxTextureBytes = 2 ** 30
  protected override readonly _backendLabel = 'WebGL'
  private _gl: WebGL2RenderingContext | null = null
  // Generic volume program; chunked draws always use it.
  shader: Shader | null = null
  // Specialized single-volume programs by variant key (view/NVRenderVariant).
  private _variantShaders = new Map<
    number,
    Shader | ReturnType<typeof compileShaderAsync>
  >()
  depthPickShaderProgram: Shader | null = null
  drawingLinearSampler: WebGLSampler | null = null
  cubeVAO: WebGLVertexArrayObject | null = null
  vertexBuffer: WebGLBuffer | null = null
  indexBuffer: WebGLBuffer | null = null

  constructor(defaultMatcap = '') {
    super(glDrawingBackend, defaultMatcap)
  }

  async init(
    gl: WebGL2RenderingContext,
    max3D: number,
    chunkResidencyBytes?: number,
  ): Promise<void> {
    if (this.isReady) return
    this._gl = gl

    this.max3D = max3D
    this._hasUserBudget = chunkResidencyBytes !== undefined
    this._chunkResidencyBytes =
      chunkResidencyBytes ?? DEFAULT_CHUNK_RESIDENCY_BYTES

    // Create cube VAO
    this.cubeVAO = gl.createVertexArray()
    gl.bindVertexArray(this.cubeVAO)

    // Vertex buffer
    this.vertexBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array(this.cube.vertices),
      gl.STATIC_DRAW,
    )

    // Position attrib at location 0
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)

    // Index buffer
    this.indexBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array(this.cube.indices),
      gl.STATIC_DRAW,
    )

    gl.bindVertexArray(null)

    // Create placeholder 2x2x2 RGBA overlay texture (all zeros - transparent black)
    this.placeholderOverlay = gl.createTexture()
    if (this.placeholderOverlay) {
      gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)
      const emptyData = new Uint8Array(2 * 2 * 2 * 4) // 32 bytes, all zeros
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGBA,
        2,
        2,
        2,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        emptyData,
      )
      gl.bindTexture(gl.TEXTURE_3D, null)
    }

    // Compile volume rendering shader
    this._variantShaders = new Map()
    this.shader = withClipPlanes(
      gl,
      new Shader(
        gl,
        renderShader.vertexShader,
        renderFragmentShader(GENERIC_RENDER_VARIANT),
      ),
    )
    this._variantShaders.set(GENERIC_RENDER_VARIANT, this.shader)

    // Compile depth-pick shader for depth picking
    this.depthPickShaderProgram = new Shader(
      gl,
      depthPickShader.depthPickVertexShader,
      depthPickShader.depthPickFragmentShader,
    )
    this.depthPickShaderProgram.uniforms.clipPlanes = gl.getUniformLocation(
      this.depthPickShaderProgram.program,
      'clipPlanes[0]',
    )

    this.isReady = true
  }

  private _createFallbackTexture2D(gl: WebGL2RenderingContext): WebGLTexture {
    const texture = gl.createTexture() as WebGLTexture
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]),
    )
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.bindTexture(gl.TEXTURE_2D, null)
    return texture
  }

  private async _loadTexture2D(
    gl: WebGL2RenderingContext,
    imageSrc: string,
  ): Promise<WebGLTexture> {
    const image = await loadImageElement(imageSrc)
    const texture = gl.createTexture()
    if (!texture) throw new Error('Failed to create texture')
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindTexture(gl.TEXTURE_2D, null)
    return texture
  }

  private async _loadTexture2DOrFallback(
    gl: WebGL2RenderingContext,
    imageSrc: string,
  ): Promise<WebGLTexture> {
    if (!imageSrc) return this._createFallbackTexture2D(gl)
    return this._loadTexture2D(gl, imageSrc)
  }

  protected _ctx(): WebGL2RenderingContext | null {
    return this._gl
  }

  protected _deviceMax3D(gl: WebGL2RenderingContext): number {
    return gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number
  }

  protected _deleteTexture(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture | null,
  ): void {
    gl.deleteTexture(tex)
  }

  protected _orientOneShot(
    gl: WebGL2RenderingContext,
    vol: NVImage,
    target: NVImage,
    mtx: Float32Array,
    overlayOpacity: number,
    outDims?: readonly number[],
    mod: ModulationTextureParams | null = null,
    sharedModTex: WebGLTexture | null = null,
    keepColormapAlpha = false,
  ): WebGLTexture {
    return orientOverlay.overlay2Texture(
      gl,
      vol,
      target,
      mtx,
      overlayOpacity,
      outDims,
      mod,
      sharedModTex,
      keepColormapAlpha,
    )
  }

  protected _orientOverlayChunked(
    gl: WebGL2RenderingContext,
    vol: NVImage,
    baseVol: NVImage,
    mtx: Float32Array,
    plan: ChunkPlan,
    opacity: number,
    mod: ModulationTextureParams | null,
  ): WebGLTexture[] {
    return orientOverlay.overlay2TextureChunked(
      gl,
      vol,
      baseVol,
      mtx,
      plan,
      opacity,
      mod,
    )
  }

  protected _prepareOrientCache(
    gl: WebGL2RenderingContext,
    vol: NVImage,
    target: NVImage,
    mtx: Float32Array,
    overlayOpacity: number,
    existing: orientOverlay.OverlayTextureCache | null,
    mod: ModulationTextureParams | null,
    keepColormapAlpha = false,
  ): orientOverlay.OverlayTextureCache {
    return orientOverlay.prepareOverlayTextureCache(
      gl,
      vol,
      target,
      mtx,
      overlayOpacity,
      existing,
      mod,
      keepColormapAlpha,
    )
  }

  protected _destroyOrientCache(
    gl: WebGL2RenderingContext,
    cache: orientOverlay.OverlayTextureCache | null,
  ): void {
    orientOverlay.destroyOverlayTextureCache(gl, cache)
  }

  protected _prepareRgbaCache(
    gl: WebGL2RenderingContext,
    vol: NVImage,
    existing: RGBATextureCache<WebGLTexture> | null,
  ): RGBATextureCache<WebGLTexture> {
    return orientOverlay.prepareRGBATextureCache(gl, vol, existing)
  }

  protected _destroyRgbaCache(
    gl: WebGL2RenderingContext,
    cache: RGBATextureCache<WebGLTexture> | null,
  ): void {
    orientOverlay.destroyRGBATextureCache(gl, cache)
  }

  protected _afterVolumeOrient(gl: WebGL2RenderingContext): void {
    gl.bindTexture(gl.TEXTURE_3D, null)
  }

  protected _buildGradient(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture,
    dims: Vec3f,
  ): WebGLTexture {
    return gradient.volume2TextureGradientRGBA(gl, tex, dims)
  }

  protected _buildGradientSync(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture,
    dims: Vec3f,
  ): WebGLTexture {
    return gradient.volume2TextureGradientRGBA(gl, tex, dims)
  }

  protected _loadMatcapTex(
    gl: WebGL2RenderingContext,
    url: string,
  ): Promise<WebGLTexture> {
    return this._loadTexture2DOrFallback(gl, url)
  }

  protected _blendOverlays(
    gl: WebGL2RenderingContext,
    textures: WebGLTexture[],
    dims: number[],
    alpha: number,
    color: number,
    weights?: number[],
    colorWeights?: number[],
  ): WebGLTexture {
    return (
      blendOverlaysGL(
        gl,
        textures,
        dims,
        alpha,
        color,
        weights,
        colorWeights,
      ) ??
      this._createOverlayChunkTexture(
        gl,
        blendOverlayData(
          textures.map((t, k) => {
            const raw = orientOverlay.readTexture3D(gl, t, dims)
            return weights ? weightAlpha(raw, weights[k]) : raw
          }),
          dims,
          alpha,
          color,
          colorWeights,
        ),
        dims,
      )
    )
  }

  protected _createModTex(
    gl: WebGL2RenderingContext,
    mod: ModulationTextureParams,
  ): WebGLTexture {
    return orientOverlay.createModTexture(gl, mod)
  }

  protected _uploadPaqdVolume(
    gl: WebGL2RenderingContext,
    paqdData: Uint8Array,
    dims: number[],
  ): WebGLTexture | null {
    const tex = gl.createTexture()
    if (!tex) return null
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    setTexParams(gl, gl.TEXTURE_3D, gl.NEAREST)
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      dims[0],
      dims[1],
      dims[2],
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      paqdData,
    )
    gl.bindTexture(gl.TEXTURE_3D, null)
    return tex
  }

  protected _uploadPaqdChunk(
    gl: WebGL2RenderingContext,
    bytes: Uint8Array,
    dims: readonly [number, number, number],
  ): WebGLTexture | null {
    return glDrawingBackend.create(gl, bytes, dims[0], dims[1], dims[2])
  }

  protected _uploadPaqdLut(
    gl: WebGL2RenderingContext,
    lut256: Uint8Array,
  ): WebGLTexture | null {
    const tex = gl.createTexture()
    if (!tex) return null
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    setTexParams(gl, gl.TEXTURE_2D, gl.NEAREST)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      256,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      lut256,
    )
    gl.bindTexture(gl.TEXTURE_2D, null)
    return tex
  }

  protected _createChunkedEntry(
    base: StreamEntry<VolumeChunkGL, ChunkUploaderGL>,
  ): ChunkedTexEntry {
    return base
  }

  protected _destroyChunk(
    gl: WebGL2RenderingContext,
    chunk: VolumeChunkGL,
  ): void {
    destroyVolumeChunksGL(gl, [chunk])
  }

  protected _newChunkUploader(
    gl: WebGL2RenderingContext,
    vol: NVImage,
    plan: ChunkPlan,
    decoded: ByteLru<number, Uint8Array>,
    modulation: ModulationTextureParams | null,
  ): ChunkUploaderGL {
    return createChunkUploaderGL(
      gl,
      vol,
      plan,
      () => this._needsGradient(vol),
      decoded,
      modulation,
    )
  }

  protected _resetChunkBindings(_entry: ChunkedTexEntry): void {}
  protected _invalidateBindGroupCache(): void {}
  protected _invalidateBaseChunkBinding(_chunkIndex: number): void {}

  /** Clip the overlay to the background's non-transparent voxels, in place. */
  maskOverlayByBackground(
    gl: WebGL2RenderingContext,
    dims: readonly number[],
  ): void {
    if (!this.overlayTexture || !this.volumeTexture) return
    for (const overlay of [this.overlayTexture, this._linearOverlayTexture])
      if (overlay)
        orientOverlay.maskOverlayByBackground(
          gl,
          this.volumeTexture,
          overlay,
          [dims[0], dims[1], dims[2]],
          overlay === this._linearOverlayTexture,
        )
    if (this.overlayTexture === this.overlayRgbaCache?.texture) {
      this.overlayRgbaCache.key = ''
    }
  }

  /** Upload one blended RGBA8 chunk as a LINEAR-filtered 3D texture. */
  private _createOverlayChunkTexture(
    gl: WebGL2RenderingContext,
    rgba: Uint8Array,
    dims: number[],
  ): WebGLTexture {
    const tex = gl.createTexture()
    if (!tex)
      throw new Error('_createOverlayChunkTexture: createTexture failed')
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    setTexParams(gl, gl.TEXTURE_3D, gl.LINEAR)
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      dims[0],
      dims[1],
      dims[2],
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      rgba,
    )
    gl.bindTexture(gl.TEXTURE_3D, null)
    return tex
  }

  draw(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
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
    if (!this.isReady || !this.shader || !this.cubeVAO || !this.indexBuffer)
      return
    if (!this.matcapTexture) return
    // A chunked volume binds its volume + gradient textures PER CHUNK below
    // (and its coarse-floor cubes bind the floor textures), so it must not be
    // gated on the whole-volume pointers: those are best-effort aliases of
    // chunk 0 and go null as soon as a refocus evicts that chunk (e.g. moving
    // the crosshair to the far face of a clipped volume), which silently
    // blanked the entire volume. WebGPU already branches on the chunked entry
    // before its equivalent guard.
    // Only the volume texture is required. volumeGradientTexture is legitimately
    // null on an unlit volume (the gradient pass is skipped at upload), and the
    // shader's needsGradient branch is false in exactly that case, so a
    // placeholder is bound below and never sampled.
    if (!this._activeChunked && !this.volumeTexture) return

    const shader = this._activeChunked
      ? this.shader
      : (this._variantShader(
          gl,
          renderVariantKey({
            clipPlanes,
            isClipCutaway,
            renderMode: this.renderMode,
            cubic: this.isCubicInterpolation && this._cubicVolumeSafe,
            gradientAmount,
            gradientOpacity: this.gradientOpacity,
            silhouette: this.silhouette,
            hasOverlay: !!this.overlayTexture,
            hasPaqd: !!this.paqdTexture,
            hasDrawing: !!this.drawingTexture,
          }),
        ) ?? this.shader)
    const indexCount = this.cube.indices.length

    // 1. Use the program
    shader.use(gl)

    // 2. Bind the Textures
    // Volume (unit 0) + gradient (unit 2) are bound per-chunk in step 5;
    // here only their sampler unit assignments are set.
    if (shader.uniforms.volume) {
      gl.uniform1i(shader.uniforms.volume, 0)
    }

    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.matcapTexture)
    if (shader.uniforms.matcap) {
      gl.uniform1i(shader.uniforms.matcap, 1)
    }

    if (shader.uniforms.volumeGradient) {
      gl.uniform1i(shader.uniforms.volumeGradient, 2)
    }

    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(
      gl.TEXTURE_3D,
      this.overlayTexture || this.placeholderOverlay,
    )
    if (shader.uniforms.overlay) {
      gl.uniform1i(shader.uniforms.overlay, 3)
    }

    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_3D, this.paqdTexture || this.placeholderOverlay)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    if (shader.uniforms.paqd) {
      gl.uniform1i(shader.uniforms.paqd, 4)
    }

    // Bind drawing texture to unit 5 (nearest-neighbor)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(
      gl.TEXTURE_3D,
      this.drawingTexture || this.placeholderOverlay,
    )
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    if (shader.uniforms.drawing) {
      gl.uniform1i(shader.uniforms.drawing, 5)
    }

    // Bind drawing texture a second time at unit 7, via a LINEAR sampler
    // object so we can take trilinearly-filtered samples of the same
    // texture for smooth gradient computation at first-hit (unit 5 keeps
    // NEAREST filtering for the categorical ray-march).
    if (!this.drawingLinearSampler) {
      const s = gl.createSampler()
      if (s) {
        gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        gl.samplerParameteri(s, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)
        this.drawingLinearSampler = s
      }
    }
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(
      gl.TEXTURE_3D,
      this.drawingTexture || this.placeholderOverlay,
    )
    gl.bindSampler(7, this.drawingLinearSampler)
    if (shader.uniforms.drawingLinear) {
      gl.uniform1i(shader.uniforms.drawingLinear, 7)
    }

    // Bind PAQD LUT to unit 6 (nearest-neighbor 2D texture)
    gl.activeTexture(gl.TEXTURE6)
    if (this.paqdLutTexture) {
      gl.bindTexture(gl.TEXTURE_2D, this.paqdLutTexture)
    } else {
      gl.bindTexture(gl.TEXTURE_2D, null)
    }
    if (shader.uniforms.paqdLut) {
      gl.uniform1i(shader.uniforms.paqdLut, 6)
    }

    // 3. Upload Uniforms
    if (shader.uniforms.mvpMtx)
      gl.uniformMatrix4fv(shader.uniforms.mvpMtx, false, mvpMatrix)
    if (shader.uniforms.normMtx)
      gl.uniformMatrix4fv(shader.uniforms.normMtx, false, normalMatrix)
    if (shader.uniforms.matRAS)
      gl.uniformMatrix4fv(shader.uniforms.matRAS, false, matRAS)
    if (shader.uniforms.volScale)
      gl.uniform3fv(shader.uniforms.volScale, volScale as Float32Array)
    const rayDirVec = rayDir ?? [0, 0, 1]
    if (shader.uniforms.rayDir)
      gl.uniform3fv(shader.uniforms.rayDir, (rayDirVec as number[]).slice(0, 3))
    if (shader.uniforms.gradientAmount)
      gl.uniform1f(shader.uniforms.gradientAmount, gradientAmount)
    if (shader.uniforms.numVolumes)
      gl.uniform1f(shader.uniforms.numVolumes, volumeCount)
    if (shader.uniforms.clipPlanes)
      gl.uniform4fv(shader.uniforms.clipPlanes, clipPlanes)
    if (shader.uniforms.clipPlaneColor)
      gl.uniform4fv(shader.uniforms.clipPlaneColor, clipPlaneColor)
    if (shader.uniforms.isClipCutaway)
      gl.uniform1f(shader.uniforms.isClipCutaway, isClipCutaway ? 1.0 : 0.0)
    if (shader.uniforms.clipPlaneOverlay)
      gl.uniform1f(
        shader.uniforms.clipPlaneOverlay,
        this.clipPlaneOverlay ? 1.0 : 0.0,
      )
    if (shader.uniforms.overlayLayerMode)
      gl.uniform1f(shader.uniforms.overlayLayerMode, 0.0)
    if (shader.uniforms.renderMode)
      gl.uniform1f(shader.uniforms.renderMode, this.renderMode)
    if (shader.uniforms.sliceFrac)
      gl.uniform3fv(shader.uniforms.sliceFrac, this.sliceFrac)
    if (shader.uniforms.isAlphaClipDark)
      gl.uniform1f(
        shader.uniforms.isAlphaClipDark,
        this.isAlphaClipDark ? 1 : 0,
      )
    // Default fully present; the chunk loop overrides per fading chunk.
    if (shader.uniforms.fadeAlpha) gl.uniform1f(shader.uniforms.fadeAlpha, 1.0)
    if (shader.uniforms.paqdUniforms)
      gl.uniform4fv(shader.uniforms.paqdUniforms, paqdUniforms as number[])
    if (shader.uniforms.earlyTermination)
      gl.uniform1f(shader.uniforms.earlyTermination, earlyTermination)
    // The background volume's own opacity. Overlays bake theirs into the
    // overlay texture during the orient pass, so this is the only volume it
    // applies to -- and the only one it was missing from, since the 2D slice
    // shader has always taken it as a uniform.
    if (shader.uniforms.backOpacity)
      gl.uniform1f(shader.uniforms.backOpacity, backOpacity)

    // 4. Bind Geometry
    gl.bindVertexArray(this.cubeVAO)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)

    // 5. Draw with premultiplied alpha blending (shader outputs premultiplied colors)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    if (this._activeChunked) {
      this._drawChunkedVolume(
        gl,
        shader,
        indexCount,
        rayDirVec as number[],
        matRAS,
        volScale,
        this._activeChunked,
        false,
        backOpacity,
      )
    } else {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_3D, this.volumeTexture)
      gl.activeTexture(gl.TEXTURE2)
      // Placeholder when the volume is unlit: the sampler must have a complete
      // texture bound even though the shader never reads it.
      gl.bindTexture(
        gl.TEXTURE_3D,
        this.volumeGradientTexture || this.placeholderOverlay,
      )
      // Non-chunked: pass-through (identity) tiled-volume uniforms so the
      // cube renders as its own [0,1] tex space exactly as before.
      this._setChunkUniforms(
        gl,
        shader,
        identityChunkSampleTransform(this._activeDims),
      )
      gl.drawElements(gl.TRIANGLE_STRIP, indexCount, gl.UNSIGNED_SHORT, 0)
    }
    blendOver(gl)

    // Do not override filtering for later passes (cinematic uses unit 7).
    gl.bindSampler(7, null)
    // Cleanup
    gl.bindVertexArray(null)
  }

  /** The volume program specialized for `key`, or null while it compiles. */
  private _variantShader(
    gl: WebGL2RenderingContext,
    key: number,
  ): Shader | null {
    let entry = this._variantShaders.get(key)
    if (entry instanceof Shader) return entry
    if (!entry) {
      entry = compileShaderAsync(
        gl,
        renderShader.vertexShader,
        renderFragmentShader(key),
      )
      this._variantShaders.set(key, entry)
    }
    const polled = entry.poll()
    if (polled === undefined) return null
    const shader = polled ? withClipPlanes(gl, polled) : this.shader
    if (shader) this._variantShaders.set(key, shader)
    return shader
  }

  /** Set the five per-chunk tiled-volume uniforms on the active shader. */
  private _setChunkUniforms(
    gl: WebGL2RenderingContext,
    shader: Shader,
    u: ChunkSampleTransform,
  ): void {
    if (shader.uniforms.volumeTexDimsFull)
      gl.uniform3fv(shader.uniforms.volumeTexDimsFull, u.volumeDims)
    if (shader.uniforms.chunkSubOrigin)
      gl.uniform3fv(shader.uniforms.chunkSubOrigin, u.subOrigin)
    if (shader.uniforms.chunkSubSize)
      gl.uniform3fv(shader.uniforms.chunkSubSize, u.subSize)
    if (shader.uniforms.dataOriginTexFrac)
      gl.uniform3fv(shader.uniforms.dataOriginTexFrac, u.dataOrigin)
    if (shader.uniforms.dataSizeTexFrac)
      gl.uniform3fv(shader.uniforms.dataSizeTexFrac, u.dataSize)
    if (shader.uniforms.rayStepTexVox)
      gl.uniform3fv(shader.uniforms.rayStepTexVox, u.rayStepTexVox)
    if (shader.uniforms.rayVoxSampleRate)
      gl.uniform1f(shader.uniforms.rayVoxSampleRate, this.sampleRate)
    if (shader.uniforms.layerGradMode)
      gl.uniform1f(shader.uniforms.layerGradMode, this.layerGradientMode)
    // Background-only alpha modulation from the precomputed gradient: 0 is a
    // no-op for both. Mirrors the offset-500/504 lanes in wgpu/render.ts.
    if (shader.uniforms.gradientOpacity)
      gl.uniform1f(shader.uniforms.gradientOpacity, this.gradientOpacity)
    if (shader.uniforms.silhouettePower)
      gl.uniform1f(shader.uniforms.silhouettePower, this.silhouette)
    if (shader.uniforms.overlayOpacityCorrection)
      gl.uniform1f(
        shader.uniforms.overlayOpacityCorrection,
        this.isOverlayOpacityCorrected ? 1 : 0,
      )
    const cubic =
      this.isCubicInterpolation &&
      this._cubicVolumeSafe &&
      u.cubicSafe !== false
    if (shader.uniforms.cubicFilter)
      gl.uniform1f(shader.uniforms.cubicFilter, cubic ? 1 : 0)
    // The shader raises the classified RGB to this power. Two exponents
    // compose here (pow is associative in the exponent): the reciprocal of the
    // user-facing display gamma, and this brick's per-level compensation for
    // the brightness a coarse pyramid level loses in the march. The latter is
    // 1 for every single-level and non-chunked draw -- and for SLICES, which
    // takes one sample per plane and so loses nothing to compensate for.
    // Without that gate a coarse floor brick's planes read brighter than the
    // resident fine ones beside them.
    if (shader.uniforms.invGamma)
      gl.uniform1f(
        shader.uniforms.invGamma,
        invGamma(this.gamma) *
          lodGammaExponent(
            u.lodDownsample ?? 1,
            // SLICES takes one sample per plane whatever the level, so there is
            // nothing to compensate; 0 makes lodGammaExponent an exact no-op.
            this.renderMode === VOLUME_RENDER_MODE.SLICES
              ? 0
              : this.lodBrightnessCompensation,
          ),
      )
    // Scales the step-size opacity exponent: for a coarse brick (1 for every
    // single-level and non-chunked draw, and for the default coefficient of 0),
    // and by volumeOpacityCorrection.
    if (shader.uniforms.lodOpacityScale)
      gl.uniform1f(
        shader.uniforms.lodOpacityScale,
        lodOpacityScale(u.lodDownsample ?? 1, this.lodOpacityCompensation) *
          Math.max(this.opacityCorrection, 1e-6), // pow(0, 0) is undefined
      )
  }

  /**
   * Draw one chunked volume: one cube draw per chunk, composited back-to-
   * front. Each chunk binds its own volume + gradient textures and its own
   * chunk uniforms. Back-to-front order is required for the premultiplied-
   * alpha framebuffer blend to composite overlapping chunks correctly.
   */
  private _drawChunkedVolume(
    gl: WebGL2RenderingContext,
    shader: Shader,
    indexCount: number,
    rayDir: number[],
    matRAS: Float32Array,
    volScale: Float32Array | number[],
    entry: ChunkedTexEntry | null,
    overlayMode: boolean,
    backOpacity = 1,
  ): void {
    if (!entry || entry.manager.chunkCount === 0) return
    gl.depthFunc(gl.ALWAYS)
    const mip = this.renderMode === VOLUME_RENDER_MODE.MAXIMUM
    if (mip) gl.blendEquation(gl.MAX)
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
    } = this._prepareChunkDraw(entry, overlayMode, rayDir, volScale, false)
    // Draw the coarse-floor cube for one chunk region: bind the coarse texture +
    // its gradient (transparent placeholders for overlay/paqd/drawing, guarded
    // off in the shader), sample at the chunk's full-volume fraction
    // (data{Origin,Size} = chunkSub{Origin,Size} => identity into the halo-less
    // coarse texture), full strength (fadeAlpha = 1). Restores the shared
    // overlay/paqd/drawing bindings afterward so a following fine chunk that has
    // no per-chunk layer texture still reads the caller's shared layers.
    // Floor and retiring cubes are not plan chunks, so per-chunk layer textures
    // do not line up with them: they draw the volume alone, then the caller's
    // shared layer bindings go back for the chunks that follow.
    const bindLayerPlaceholders = (): void => {
      for (const unit of [gl.TEXTURE3, gl.TEXTURE4, gl.TEXTURE5, gl.TEXTURE7]) {
        gl.activeTexture(unit)
        gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
      }
    }
    const restoreSharedLayers = (): void => {
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(
        gl.TEXTURE_3D,
        this.overlayTexture || this.placeholderOverlay,
      )
      gl.activeTexture(gl.TEXTURE4)
      gl.bindTexture(gl.TEXTURE_3D, this.paqdTexture || this.placeholderOverlay)
      const drawTex = this.drawingTexture || this.placeholderOverlay
      gl.activeTexture(gl.TEXTURE5)
      gl.bindTexture(gl.TEXTURE_3D, drawTex)
      gl.activeTexture(gl.TEXTURE7)
      gl.bindTexture(gl.TEXTURE_3D, drawTex)
    }
    // chunkIndex -1 draws the floor over the whole volume (floor-only render).
    const drawFloorCube = (chunkIndex: number): void => {
      const floorTex = this.coarseFloorTexture
      if (!floorTex) return
      const whole = chunkIndex < 0
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_3D, floorTex)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_3D, this.coarseFloorGradientTexture ?? floorTex)
      if (!whole) bindLayerPlaceholders()
      else {
        const omit = [
          overlayChunks || stackFuse || combinedOverlay,
          paqdChunks,
          drawingChunks,
          drawingChunks,
        ]
        const units = [gl.TEXTURE3, gl.TEXTURE4, gl.TEXTURE5, gl.TEXTURE7]
        units.forEach((unit, i) => {
          if (!omit[i]) return
          gl.activeTexture(unit)
          gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
        })
      }
      this._setChunkUniforms(
        gl,
        shader,
        this._floorCubeUniforms(entry, chunkIndex),
      )
      // The fine cube in front of this one carries the cross-fade weight; the
      // floor only takes the brick's own opacity (chunkBrickOpacity), so a
      // dimmed brick's backdrop dims with it.
      if (shader.uniforms.fadeAlpha)
        gl.uniform1f(shader.uniforms.fadeAlpha, brickOpacity?.[chunkIndex] ?? 1)
      if (shader.uniforms.matRAS) {
        gl.uniformMatrix4fv(
          shader.uniforms.matRAS,
          false,
          whole
            ? matRAS
            : chunkExplodedMatRAS(entry.plan, chunkIndex, matRAS, explode),
        )
      }
      gl.drawElements(gl.TRIANGLE_STRIP, indexCount, gl.UNSIGNED_SHORT, 0)
      restoreSharedLayers()
    }
    // A retiring brick from a make-before-break swap: its own texture, placed
    // by its own (older) plan, at full strength, without layers (as the floor
    // it stands in for).
    const drawRetiringCube = (ref: RetiringChunk<VolumeChunkGL>): void => {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_3D, ref.chunk.volumeTexture)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_3D, ref.chunk.volumeGradientTexture)
      bindLayerPlaceholders()
      this._setChunkUniforms(gl, shader, {
        ...chunkSampleTransform(ref.plan, ref.index),
        // Its own plan's halo decides whether cubic sampling is safe.
        cubicSafe: entry.cubicSafe && planSupportsCubic(ref.plan),
      })
      if (shader.uniforms.fadeAlpha) gl.uniform1f(shader.uniforms.fadeAlpha, 1)
      if (shader.uniforms.backOpacity)
        gl.uniform1f(shader.uniforms.backOpacity, backOpacity)
      if (shader.uniforms.matRAS) {
        gl.uniformMatrix4fv(
          shader.uniforms.matRAS,
          false,
          chunkExplodedMatRAS(ref.plan, ref.index, matRAS, null),
        )
      }
      gl.drawElements(gl.TRIANGLE_STRIP, indexCount, gl.UNSIGNED_SHORT, 0)
      restoreSharedLayers()
    }
    if (floorOnly) {
      if (shader.uniforms.backOpacity)
        gl.uniform1f(shader.uniforms.backOpacity, backOpacity)
      drawFloorCube(-1)
    }
    for (const item of order) {
      if (item.retiring) {
        drawRetiringCube(item.retiring)
        continue
      }
      const chunkIndex = item.index
      const chunk = entry.manager.getChunk(chunkIndex)
      if (!chunk) {
        if (floorActive) drawFloorCube(chunkIndex)
        continue
      }
      // Cross-fade a freshly-resident fine chunk in over its coarse floor: draw
      // the floor cube first (full strength), then the fine cube over it with
      // premultiplied weight `fade`. Settled (fade === 1) => fine only.
      const fade = floorActive
        ? entry.manager.fadeFraction(
            chunkIndex,
            this._frameNow,
            this.chunkFadeMs,
          )
        : 1
      if (fade < 1) {
        drawFloorCube(chunkIndex)
        this._fadeActive = true
      }
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_3D, chunk.volumeTexture)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_3D, chunk.volumeGradientTexture)
      if (stackFuse) {
        gl.activeTexture(gl.TEXTURE3)
        gl.bindTexture(
          gl.TEXTURE_3D,
          stackFuse.get(chunkIndex, stackRegions[chunkIndex], stackGen) ??
            this.placeholderOverlay,
        )
      } else if (combinedOverlay) {
        gl.activeTexture(gl.TEXTURE3)
        gl.bindTexture(
          gl.TEXTURE_3D,
          combinedOverlay.manager.getChunk(chunkIndex)?.volumeTexture ??
            this.placeholderOverlay,
        )
      } else if (overlayChunks) {
        gl.activeTexture(gl.TEXTURE3)
        gl.bindTexture(gl.TEXTURE_3D, overlayChunks[chunkIndex])
      }
      if (paqdChunks) {
        gl.activeTexture(gl.TEXTURE4)
        gl.bindTexture(gl.TEXTURE_3D, paqdChunks[chunkIndex])
      }
      if (drawingChunks) {
        gl.activeTexture(gl.TEXTURE5)
        gl.bindTexture(gl.TEXTURE_3D, drawingChunks[chunkIndex])
        gl.activeTexture(gl.TEXTURE7)
        gl.bindTexture(gl.TEXTURE_3D, drawingChunks[chunkIndex])
      }
      this._setChunkUniforms(gl, shader, {
        ...chunkSampleTransform(entry.plan, chunkIndex),
        cubicSafe: entry.cubicSafe,
      })
      // The brick's own opacity (chunkBrickOpacity) rides the fade lane, not
      // backOpacity: a chunked draw applies backOpacity per sample, where a
      // ray through solid tissue saturates whatever the value, so dimming
      // that way barely shows. Scaling the brick's premultiplied result fades
      // its presence and coverage together, and deeper bricks show through.
      if (shader.uniforms.fadeAlpha)
        gl.uniform1f(
          shader.uniforms.fadeAlpha,
          fade * (brickOpacity?.[chunkIndex] ?? 1),
        )
      if (shader.uniforms.backOpacity)
        gl.uniform1f(shader.uniforms.backOpacity, backOpacity)
      if (shader.uniforms.matRAS) {
        gl.uniformMatrix4fv(
          shader.uniforms.matRAS,
          false,
          chunkExplodedMatRAS(entry.plan, chunkIndex, matRAS, explode),
        )
      }
      gl.drawElements(gl.TRIANGLE_STRIP, indexCount, gl.UNSIGNED_SHORT, 0)
    }
    if (mip) gl.blendEquation(gl.FUNC_ADD)
    gl.depthFunc(gl.LESS)
  }

  /**
   * Draw the independently-streamed hi-res overlay as its own translucent
   * chunk cubes over the base, in the same pass. matRAS is the OVERLAY volume's
   * matRAS (its own grid); the camera (mvp/volScale/rayDir) is shared with the
   * base tile. No-op when no chunked overlay is active. Must be called after
   * draw() for the same tile so it composites over the base.
   *
   * Compositing-order limitation: the base and overlay cube sets are each
   * sorted back-to-front internally, but the overlay set is drawn entirely
   * after the base, so per-pixel the overlay always composites over the base
   * regardless of true depth (mirrors the per-chunk back-to-front approximation
   * between neighbouring base chunks). A globally-merged order is future work.
   */
  drawOverlayChunked(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    normalMatrix: Float32Array,
    matRAS: Float32Array,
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
    const entry = this._activeOverlayChunked
    if (!entry) return
    if (!this.isReady || !this.shader || !this.cubeVAO || !this.indexBuffer)
      return
    if (!this.matcapTexture || !this.placeholderOverlay) return

    const shader = this.shader
    const indexCount = this.cube.indices.length
    shader.use(gl)

    // Sampler unit assignments (volume + gradient bound per chunk in the loop).
    if (shader.uniforms.volume) gl.uniform1i(shader.uniforms.volume, 0)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.matcapTexture)
    if (shader.uniforms.matcap) gl.uniform1i(shader.uniforms.matcap, 1)
    if (shader.uniforms.volumeGradient)
      gl.uniform1i(shader.uniforms.volumeGradient, 2)
    // The overlay layer draws only its own chunk volume — bind the transparent
    // placeholder to the optional overlay/paqd/drawing units so those shader
    // passes stay inert.
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
    if (shader.uniforms.overlay) gl.uniform1i(shader.uniforms.overlay, 3)
    gl.activeTexture(gl.TEXTURE4)
    gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
    if (shader.uniforms.paqd) gl.uniform1i(shader.uniforms.paqd, 4)
    gl.activeTexture(gl.TEXTURE5)
    gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
    if (shader.uniforms.drawing) gl.uniform1i(shader.uniforms.drawing, 5)
    gl.activeTexture(gl.TEXTURE7)
    gl.bindTexture(gl.TEXTURE_3D, this.placeholderOverlay)
    if (shader.uniforms.drawingLinear)
      gl.uniform1i(shader.uniforms.drawingLinear, 7)
    gl.activeTexture(gl.TEXTURE6)
    gl.bindTexture(gl.TEXTURE_2D, null)
    if (shader.uniforms.paqdLut) gl.uniform1i(shader.uniforms.paqdLut, 6)

    // Scalar uniforms. overlayLayerMode=1 makes the shader skip the base
    // clip-surface/AO path and force flat (unlit) translucent compositing, so
    // gradientAmount is passed through but has no effect in overlay mode.
    if (shader.uniforms.mvpMtx)
      gl.uniformMatrix4fv(shader.uniforms.mvpMtx, false, mvpMatrix)
    if (shader.uniforms.normMtx)
      gl.uniformMatrix4fv(shader.uniforms.normMtx, false, normalMatrix)
    if (shader.uniforms.volScale)
      gl.uniform3fv(shader.uniforms.volScale, volScale as Float32Array)
    const rayDirVec = (rayDir ?? [0, 0, 1]) as number[]
    if (shader.uniforms.rayDir)
      gl.uniform3fv(shader.uniforms.rayDir, rayDirVec.slice(0, 3))
    if (shader.uniforms.gradientAmount)
      gl.uniform1f(shader.uniforms.gradientAmount, gradientAmount)
    if (shader.uniforms.numVolumes)
      gl.uniform1f(shader.uniforms.numVolumes, volumeCount)
    if (shader.uniforms.clipPlanes)
      gl.uniform4fv(shader.uniforms.clipPlanes, clipPlanes)
    if (shader.uniforms.clipPlaneColor)
      gl.uniform4fv(shader.uniforms.clipPlaneColor, clipPlaneColor)
    if (shader.uniforms.isClipCutaway)
      gl.uniform1f(shader.uniforms.isClipCutaway, isClipCutaway ? 1.0 : 0.0)
    if (shader.uniforms.clipPlaneOverlay)
      gl.uniform1f(
        shader.uniforms.clipPlaneOverlay,
        this.clipPlaneOverlay ? 1.0 : 0.0,
      )
    if (shader.uniforms.overlayLayerMode)
      gl.uniform1f(shader.uniforms.overlayLayerMode, 1.0)
    if (shader.uniforms.renderMode)
      gl.uniform1f(shader.uniforms.renderMode, this.renderMode)
    if (shader.uniforms.sliceFrac)
      gl.uniform3fv(shader.uniforms.sliceFrac, this.sliceFrac)
    if (shader.uniforms.isAlphaClipDark)
      gl.uniform1f(
        shader.uniforms.isAlphaClipDark,
        this.isAlphaClipDark ? 1 : 0,
      )
    if (shader.uniforms.paqdUniforms)
      gl.uniform4fv(shader.uniforms.paqdUniforms, paqdUniforms as number[])
    if (shader.uniforms.earlyTermination)
      gl.uniform1f(shader.uniforms.earlyTermination, earlyTermination)
    // Explicitly neutral, not merely omitted: these cubes share the program
    // with draw(), so an unset uniform would keep the base volume's opacity
    // from the previous draw. This layer's own opacity is already baked into
    // its chunk textures by rebakeChunkedOverlays.
    if (shader.uniforms.backOpacity)
      gl.uniform1f(shader.uniforms.backOpacity, 1.0)

    gl.bindVertexArray(this.cubeVAO)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    this._drawChunkedVolume(
      gl,
      shader,
      indexCount,
      rayDirVec,
      matRAS,
      volScale,
      entry,
      true,
    )
    blendOver(gl)
    gl.bindVertexArray(null)
  }

  drawDepthPick(
    gl: WebGL2RenderingContext,
    mvpMatrix: Float32Array,
    matRAS: Float32Array,
    volScale: Float32Array | number[],
    rayDir: Float32Array | number[],
    clipPlanes: number[],
    isClipCutaway = false,
    volumeCount = 1,
    paqdUniforms: readonly number[] = [0, 0, 0, 0],
    backOpacity = 1,
  ): void {
    if (
      !this.isReady ||
      !this.depthPickShaderProgram ||
      !this.cubeVAO ||
      !this.indexBuffer
    )
      return
    if (!this.volumeTexture) return

    const shader = this.depthPickShaderProgram
    const indexCount = this.cube.indices.length

    shader.use(gl)

    // Bind volume texture
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_3D, this.volumeTexture)
    if (shader.uniforms.volume) gl.uniform1i(shader.uniforms.volume, 0)

    // Bind overlay texture
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(
      gl.TEXTURE_3D,
      this.overlayTexture || this.placeholderOverlay,
    )
    if (shader.uniforms.overlay) gl.uniform1i(shader.uniforms.overlay, 1)

    // The SLICES plane test also reads the PAQD and drawing layers (see
    // planeLayerVisible in the shader), nearest-filtered as the render binds
    // them. An unbound layer is the 2-voxel placeholder the shader skips.
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_3D, this.paqdTexture || this.placeholderOverlay)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    if (shader.uniforms.paqd) gl.uniform1i(shader.uniforms.paqd, 2)
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(
      gl.TEXTURE_3D,
      this.drawingTexture || this.placeholderOverlay,
    )
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    if (shader.uniforms.drawing) gl.uniform1i(shader.uniforms.drawing, 3)
    if (shader.uniforms.paqdUniforms)
      gl.uniform4fv(shader.uniforms.paqdUniforms, paqdUniforms as number[])
    // 0 skips the background march (a channel stack picks from the overlay).
    if (shader.uniforms.backOpacity)
      gl.uniform1f(shader.uniforms.backOpacity, backOpacity)

    // Upload uniforms
    if (shader.uniforms.mvpMtx)
      gl.uniformMatrix4fv(shader.uniforms.mvpMtx, false, mvpMatrix)
    if (shader.uniforms.matRAS)
      gl.uniformMatrix4fv(shader.uniforms.matRAS, false, matRAS)
    if (shader.uniforms.volScale)
      gl.uniform3fv(shader.uniforms.volScale, volScale as Float32Array)
    const rayDirVec = rayDir ?? [0, 0, 1]
    if (shader.uniforms.rayDir)
      gl.uniform3fv(shader.uniforms.rayDir, (rayDirVec as number[]).slice(0, 3))
    if (shader.uniforms.clipPlanes)
      gl.uniform4fv(shader.uniforms.clipPlanes, clipPlanes)
    if (shader.uniforms.isClipCutaway)
      gl.uniform1f(shader.uniforms.isClipCutaway, isClipCutaway ? 1.0 : 0.0)
    if (shader.uniforms.clipPlaneOverlay)
      gl.uniform1f(
        shader.uniforms.clipPlaneOverlay,
        this.clipPlaneOverlay ? 1.0 : 0.0,
      )
    if (shader.uniforms.numVolumes)
      gl.uniform1f(shader.uniforms.numVolumes, volumeCount)
    // SLICES mode: the pick lands on a plane, not on the first opaque voxel.
    if (shader.uniforms.renderMode)
      gl.uniform1f(shader.uniforms.renderMode, this.renderMode)
    if (shader.uniforms.sliceFrac)
      gl.uniform3fv(shader.uniforms.sliceFrac, this.sliceFrac)
    if (shader.uniforms.isAlphaClipDark)
      gl.uniform1f(
        shader.uniforms.isAlphaClipDark,
        this.isAlphaClipDark ? 1 : 0,
      )
    // Depth pick uses a single volume texture; pass identity chunk uniforms
    // so the shared vertex shader / preamble run in non-chunked mode.
    this._setChunkUniforms(
      gl,
      shader,
      identityChunkSampleTransform(this._activeDims),
    )

    // Draw
    gl.bindVertexArray(this.cubeVAO)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer)
    gl.drawElements(gl.TRIANGLE_STRIP, indexCount, gl.UNSIGNED_SHORT, 0)
    gl.bindVertexArray(null)
  }

  destroy(): void {
    const gl = this._gl
    if (!gl) return
    destroyBlendOverlaysGL(gl)
    if (this.cubeVAO) gl.deleteVertexArray(this.cubeVAO)
    this.cubeVAO = null
    if (this.vertexBuffer) gl.deleteBuffer(this.vertexBuffer)
    if (this.indexBuffer) gl.deleteBuffer(this.indexBuffer)
    this.vertexBuffer = null
    this.indexBuffer = null
    this._destroyBaseResources(gl)
    if (this.drawingLinearSampler) gl.deleteSampler(this.drawingLinearSampler)
    this.drawingLinearSampler = null
    for (const program of new Set(
      [...this._variantShaders.values()].map((v) => v.program),
    )) {
      gl.deleteProgram(program)
    }
    this._variantShaders.clear()
    this.shader = null
    orientOverlay.destroy(gl)
    gradient.destroy(gl)
    this.isReady = false
    this._gl = null
  }
}
