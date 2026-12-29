import { log } from '@/logger'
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
import {
  cinematicDisplayShader,
  cinematicDownsampleShader,
  cinematicExtinctionShader,
  cinematicGradientShader,
  cinematicMarchShaderForMode,
  cinematicVertexShader,
} from './cinematicShader'
import {
  type OffscreenGLState,
  restoreOffscreenState,
  saveOffscreenState,
  setOffscreenPassState,
  setTexParams,
} from './glUtil'
import { Shader } from './shader'

/** Per-tile accumulation, keyed by tile index. */
interface TileState extends CinematicTileStateBase {
  /** RGBA16F running mean. */
  accum: WebGLTexture
  /** R32F first-hit window depth, written on frame 0 only. */
  depth: WebGLTexture
  /** accum + depth, for frame 0 (blending off). */
  firstFbo: WebGLFramebuffer
  /** accum only, for blended frames (R32F cannot blend). */
  accumFbo: WebGLFramebuffer
}

// Uniform block binding points.
const MARCH_BLOCK = 0
const EXT_BLOCK = 1
const DISPLAY_BLOCK = 2

type TimerQueryExt = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }
// Frames whose timings may await readback; later frames go untimed.
const MAX_PENDING_TIMINGS = 4

export class CinematicRenderer extends NVCinematicRendererBase<
  WebGLTexture,
  TileState
> {
  private gl: WebGL2RenderingContext | null = null
  private marchShaders: (Shader | null)[] = [null, null, null]
  private extinctionShader: Shader | null = null
  private downsampleShader: Shader | null = null
  private gradientShader: Shader | null = null
  private displayShader: Shader | null = null
  private vao: WebGLVertexArrayObject | null = null
  private prepFbo: WebGLFramebuffer | null = null
  private marchParams: WebGLBuffer | null = null
  private extParams: WebGLBuffer | null = null
  private displayParams: WebGLBuffer | null = null
  // EXT_disjoint_timer_query_webgl2 (often absent): one TIME_ELAPSED query per
  // marched tile, read back a few frames later.
  private timerExt: TimerQueryExt | null = null
  private frameQueries: WebGLQuery[] = []
  private pendingTimings: { queries: WebGLQuery[]; generation: number }[] = []

  /** Builds the renderer on first use, once (as on WebGPU). */
  ensure(gl: WebGL2RenderingContext): boolean {
    if (!this.initTried) {
      this.initTried = true
      this.init(gl)
    }
    return this.isReady
  }

  init(gl: WebGL2RenderingContext): void {
    if (!gl.getExtension('EXT_color_buffer_float')) return
    this.gl = gl
    this.timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    const shader = (fs: string, blocks: [string, number][]): Shader => {
      const s = new Shader(gl, cinematicVertexShader, fs)
      for (const [name, binding] of blocks) {
        gl.uniformBlockBinding(
          s.program,
          gl.getUniformBlockIndex(s.program, name),
          binding,
        )
      }
      return s
    }
    // A driver that rejects these shaders leaves cinematic unavailable (the
    // view draws COMPOSITE), not the whole view.
    try {
      this.marchShaders = [
        shader(cinematicMarchShaderForMode(0), [['Params', MARCH_BLOCK]]),
        null,
        null,
      ]
      this.extinctionShader = shader(cinematicExtinctionShader, [
        ['ExtParams', EXT_BLOCK],
      ])
      this.downsampleShader = shader(cinematicDownsampleShader, [])
      this.gradientShader = shader(cinematicGradientShader, [])
      this.displayShader = shader(cinematicDisplayShader, [
        ['Display', DISPLAY_BLOCK],
      ])
    } catch (err) {
      log.warn(`cinematic shaders failed: ${err}`)
      return
    }
    this.vao = gl.createVertexArray()
    this.prepFbo = gl.createFramebuffer()
    const ubo = (floats: number): WebGLBuffer | null => {
      const b = gl.createBuffer()
      gl.bindBuffer(gl.UNIFORM_BUFFER, b)
      gl.bufferData(gl.UNIFORM_BUFFER, floats * 4, gl.DYNAMIC_DRAW)
      gl.bindBuffer(gl.UNIFORM_BUFFER, null)
      return b
    }
    this.marchParams = ubo(MARCH_PARAM_FLOATS)
    this.extParams = ubo(EXT_PARAM_FLOATS)
    this.displayParams = ubo(DISPLAY_PARAM_FLOATS)
    this._clearMaterialIds()
    this.matTable = this._texture2D(
      gl.RGBA32F,
      MATERIAL_TEXELS,
      1,
      gl.RGBA,
      gl.FLOAT,
      new Float32Array(MATERIAL_TEXELS * 4),
      gl.NEAREST,
    )
    this.isReady = true
  }

  private _params(tex: WebGLTexture, target: number, filter: number): void {
    const gl = this.gl
    if (!gl) return
    gl.bindTexture(target, tex)
    setTexParams(
      gl,
      target,
      filter,
      filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR,
    )
  }

  private _texture2D(
    internalFormat: number,
    w: number,
    h: number,
    format: number,
    type: number,
    data: ArrayBufferView | null,
    filter: number,
  ): WebGLTexture {
    const gl = this.gl
    if (!gl) throw new Error('cinematic: not initialized')
    const tex = gl.createTexture()
    this._params(tex, gl.TEXTURE_2D, filter)
    gl.texStorage2D(gl.TEXTURE_2D, 1, internalFormat, w, h)
    if (data) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    }
    gl.bindTexture(gl.TEXTURE_2D, null)
    return tex
  }

  private _texture3D(
    dims: readonly number[],
    internalFormat: number,
    filter: number,
    mipLevelCount = 1,
  ): WebGLTexture {
    const gl = this.gl
    if (!gl) throw new Error('cinematic: not initialized')
    const tex = gl.createTexture()
    this._params(tex, gl.TEXTURE_3D, filter)
    gl.texStorage3D(
      gl.TEXTURE_3D,
      mipLevelCount,
      internalFormat,
      dims[0],
      dims[1],
      dims[2],
    )
    return tex
  }

  private _upload3D(
    tex: WebGLTexture,
    dims: readonly number[],
    format: number,
    type: number,
    data: ArrayBufferView,
    z = 0,
  ): void {
    const gl = this.gl
    if (!gl) return
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage3D(
      gl.TEXTURE_3D,
      0,
      0,
      0,
      z,
      dims[0],
      dims[1],
      dims[2],
      format,
      type,
      data,
    )
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.bindTexture(gl.TEXTURE_3D, null)
  }

  protected _deleteTexture(tex: WebGLTexture | null): void {
    this.gl?.deleteTexture(tex)
  }

  protected _uploadIntensity(
    values: Uint16Array,
    dims: readonly number[],
  ): void {
    const gl = this.gl as WebGL2RenderingContext
    this.huTex = this._texture3D(dims, gl.R16F, gl.LINEAR)
    this._upload3D(this.huTex, dims, gl.RED, gl.HALF_FLOAT, values)
    this.gradTex = this._texture3D(dims, gl.RGBA16F, gl.LINEAR)
  }

  protected _createMaterialIds(dims: readonly number[]): WebGLTexture {
    const gl = this.gl as WebGL2RenderingContext
    return this._texture3D(dims, gl.R8UI, gl.NEAREST)
  }

  protected _writeMaterialIds(
    ids: Uint8Array,
    dims: readonly number[],
    zMin: number,
    zMax: number,
  ): void {
    const gl = this.gl
    if (!gl || !this.matIdTex) return
    this._upload3D(
      this.matIdTex,
      [dims[0], dims[1], zMax - zMin + 1],
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      ids.subarray(zMin * dims[0] * dims[1]),
      zMin,
    )
  }

  protected _uploadMaterialTable(materials: Float32Array): void {
    const gl = this.gl as WebGL2RenderingContext
    gl.bindTexture(gl.TEXTURE_2D, this.matTable)
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      MATERIAL_TEXELS,
      1,
      gl.RGBA,
      gl.FLOAT,
      materials,
    )
    gl.bindTexture(gl.TEXTURE_2D, null)
  }

  protected _uploadTF(tf: BakedTransferFunction): void {
    const gl = this.gl
    if (!gl) return
    for (const t of [this.tfColor, this.tfMat, this.tfMaxA]) gl.deleteTexture(t)
    const make = (
      data: Uint8Array,
      internal: number,
      format: number,
      h = TF_H,
    ) =>
      this._texture2D(
        internal,
        TF_W,
        h,
        format,
        gl.UNSIGNED_BYTE,
        data,
        gl.LINEAR,
      )
    this.tfColor = make(tf.color, gl.RGBA8, gl.RGBA)
    this.tfMat = make(tf.material, gl.RG8, gl.RG)
    this.tfMaxA = this._texture2D(
      gl.R16UI,
      TF_W,
      1,
      gl.RED_INTEGER,
      gl.UNSIGNED_SHORT,
      tf.maxAlphaPrefix,
      gl.NEAREST,
    )
    this.tf = tf
  }

  private _saveState(): OffscreenGLState {
    return saveOffscreenState(this.gl as WebGL2RenderingContext, true)
  }

  private _restoreState(s: OffscreenGLState): void {
    restoreOffscreenState(this.gl as WebGL2RenderingContext, s, true)
  }

  /** Offscreen pass state: no blend, depth, scissor or culling. */
  private _offscreen(): void {
    setOffscreenPassState(this.gl as WebGL2RenderingContext, this.vao)
  }

  /** Bind `textures` to units 0.. as the program's samplers of those names. */
  private _bind(
    shader: Shader,
    textures: [string, number, WebGLTexture | null][],
  ): void {
    const gl = this.gl as WebGL2RenderingContext
    gl.useProgram(shader.program)
    textures.forEach(([name, target, tex], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(target, tex)
      // A sampler object left on this unit by another pass overrides the texture's filtering.
      gl.bindSampler(unit, null)
      gl.uniform1i(shader.uniforms[name] ?? null, unit)
    })
  }

  // One fullscreen triangle per layer of `level` of the 3D texture `out`.
  private _renderLayers(
    shader: Shader,
    out: WebGLTexture,
    size: readonly number[],
    level = 0,
  ): void {
    const gl = this.gl as WebGL2RenderingContext
    const layer = shader.uniforms.layer ?? null
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.prepFbo)
    gl.viewport(0, 0, size[0], size[1])
    for (let z = 0; z < size[2]; z++) {
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        out,
        level,
        z,
      )
      gl.uniform1i(layer, z)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
  }

  /**
   * Bring GPU resources up to date with the scene: intensity (R16F),
   * gradient, transfer function, labels, extinction; runs the prep passes.
   * False when there is nothing to draw.
   */
  prepare(
    vol: NVImage,
    labelVol: NVImage | null,
    drawing: CinematicDrawing | null,
    options: CinematicFrameOptions,
    overlayTex: WebGLTexture | null,
    paqd: CinematicPaqd<WebGLTexture> | null,
    overlayVersion: number,
  ): boolean {
    const gl = this.gl
    if (!gl) {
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
    if (this.needsGradient || this.needsExtinction) {
      const state = this._saveState()
      this._offscreen()
      if (this.needsGradient) this._encodeGradient()
      if (this.needsExtinction) this._encodeExtinction()
      // A framebuffer that is not bound keeps a deleted attachment alive, which
      // would pin the last extinction texture after _freeVolume.
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.prepFbo)
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        null,
        0,
        0,
      )
      this._restoreState(state)
    }
    return true
  }

  // 3D Sobel of the intensities, once per intensity upload.
  private _encodeGradient(): void {
    const gl = this.gl
    if (!gl || !this.gradientShader || !this.huTex || !this.gradTex) return
    if (!this.geometry) return
    this._bind(this.gradientShader, [['huTex', gl.TEXTURE_3D, this.huTex]])
    this._renderLayers(this.gradientShader, this.gradTex, this.geometry.dims)
    // HU is now packed in gradTex.w; free the duplicate intensity volume.
    gl.deleteTexture(this.huTex)
    this.huTex = null
    this.needsGradient = false
  }

  // Half-resolution extinction (per mm) with a full mip chain; rebuilt when
  // the intensities, transfer function or labels change, not the camera.
  private _encodeExtinction(): void {
    const gl = this.gl
    const geo = this.geometry
    const tf = this.tf
    if (!gl || !geo || !tf || !this.extinctionShader) return
    if (!this.downsampleShader || !this.extParams) return
    if (!this.gradTex || !this.tfColor || !this.tfMaxA) return
    if (!this.matIdTex || !this.matTable) return
    const size = geo.dims.map((n) => Math.ceil(n / 2))
    const mips = Math.floor(Math.log2(Math.max(...size))) + 1
    gl.deleteTexture(this.extTex)
    // WebGPU's sampler picks the nearest mip (default mipmapFilter).
    // RG16F stores mean extinction (.r) and conservative occupancy (.g).
    const extTex = this._texture3D(
      size,
      gl.RG16F,
      gl.LINEAR_MIPMAP_NEAREST,
      mips,
    )
    this.extTex = extTex
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.extParams)
    gl.bufferSubData(
      gl.UNIFORM_BUFFER,
      0,
      packExtinctionParams(
        geo,
        tf,
        this.labelInfo,
        this.options?.opacityCorrection,
      ),
    )
    gl.bindBufferBase(gl.UNIFORM_BUFFER, EXT_BLOCK, this.extParams)
    this._bind(this.extinctionShader, [
      ['tfPrefix', gl.TEXTURE_2D, this.tfMaxA],
      ['gradTex', gl.TEXTURE_3D, this.gradTex],
      ['tfColor', gl.TEXTURE_2D, this.tfColor],
      ['matTex', gl.TEXTURE_3D, this.matIdTex],
      ['matTable', gl.TEXTURE_2D, this.matTable],
    ])
    this._renderLayers(this.extinctionShader, extTex, size)
    this._bind(this.downsampleShader, [['src', gl.TEXTURE_3D, extTex]])
    for (let l = 1; l < mips; l++) {
      // Sample only level l - 1 while rendering level l (no feedback loop).
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_BASE_LEVEL, l - 1)
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAX_LEVEL, l - 1)
      this._renderLayers(
        this.downsampleShader,
        extTex,
        size.map((n) => Math.max(1, n >> l)),
        l,
      )
    }
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_BASE_LEVEL, 0)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAX_LEVEL, mips - 1)
    gl.bindTexture(gl.TEXTURE_3D, null)
    this.needsExtinction = false
  }

  protected _createTile(width: number, height: number): TileState {
    const gl = this.gl
    if (!gl) throw new Error('cinematic: not ready')
    const accum = this._texture2D(
      gl.RGBA16F,
      width,
      height,
      gl.RGBA,
      gl.HALF_FLOAT,
      null,
      gl.NEAREST,
    )
    const depth = this._texture2D(
      gl.R32F,
      width,
      height,
      gl.RED,
      gl.FLOAT,
      null,
      gl.NEAREST,
    )
    const fbo = (attachments: WebGLTexture[]): WebGLFramebuffer => {
      const f = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      attachments.forEach((tex, i) => {
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0 + i,
          gl.TEXTURE_2D,
          tex,
          0,
        )
      })
      gl.drawBuffers(attachments.map((_, i) => gl.COLOR_ATTACHMENT0 + i))
      return f
    }
    const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING)
    const tile: TileState = {
      width,
      height,
      accum,
      depth,
      firstFbo: fbo([accum, depth]),
      accumFbo: fbo([accum]),
      frame: 0,
      key: '',
      maxFrames: 1,
      usedThisFrame: false,
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo)
    return tile
  }

  protected _freeTile(tile: TileState): void {
    const gl = this.gl
    if (!gl) return
    gl.deleteTexture(tile.accum)
    gl.deleteTexture(tile.depth)
    gl.deleteFramebuffer(tile.firstFbo)
    gl.deleteFramebuffer(tile.accumFbo)
  }

  private _marchShader(mode: 0 | 1 | 2): Shader | null {
    const existing = this.marchShaders[mode]
    if (existing) return existing
    const gl = this.gl
    if (!gl) return null
    try {
      const s = new Shader(
        gl,
        cinematicVertexShader,
        cinematicMarchShaderForMode(mode),
      )
      gl.uniformBlockBinding(
        s.program,
        gl.getUniformBlockIndex(s.program, 'Params'),
        MARCH_BLOCK,
      )
      this.marchShaders[mode] = s
      return s
    } catch (err) {
      log.warn(`cinematic mode ${mode} shader failed: ${err}`)
      return null
    }
  }

  /**
   * One render tile: march one more frame into its accumulation (unless
   * converged), then resolve it into the current framebuffer at the tile's
   * viewport, writing depth.
   */
  draw(t: CinematicTileInput): void {
    const gl = this.gl
    const options = this.options
    if (!gl || !options || !this.geometry || !this.tf) return
    if (!this.displayShader || !this.extTex) return
    const mode: 0 | 1 | 2 = options.isDeferredLighting
      ? 2
      : options.isStochasticLighting
        ? 1
        : 0
    const marchShader = this._marchShader(mode)
    if (!marchShader) return
    const { tile, width, height } = this._acquireTile(t, options)
    const state = this._saveState()
    if (tile.frame < tile.maxFrames) {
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
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.marchParams)
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, params)
      gl.bindBufferBase(gl.UNIFORM_BUFFER, MARCH_BLOCK, this.marchParams)
      this._offscreen()
      this._bind(marchShader, [
        ['gradTex', gl.TEXTURE_3D, this.gradTex],
        ['tfColor', gl.TEXTURE_2D, this.tfColor],
        ['tfMat', gl.TEXTURE_2D, this.tfMat],
        ['extTex', gl.TEXTURE_3D, this.extTex],
        ['matTex', gl.TEXTURE_3D, this.matIdTex],
        ['matTable', gl.TEXTURE_2D, this.matTable],
        ['overlayTex', gl.TEXTURE_3D, this.overlayTex ?? this.gradTex],
        ['paqdTex', gl.TEXTURE_3D, this.paqd?.tex ?? this.gradTex],
        ['paqdLut', gl.TEXTURE_2D, this.paqd?.lut ?? this.tfColor],
      ])
      if (tile.frame === 0) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tile.firstFbo)
      } else {
        // Running mean: new * 1/(n+1) + mean * n/(n+1).
        gl.bindFramebuffer(gl.FRAMEBUFFER, tile.accumFbo)
        gl.enable(gl.BLEND)
        gl.blendColor(0, 0, 0, 1 / (tile.frame + 1))
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA)
      }
      gl.viewport(0, 0, width, height)
      if (tile.frame === 0) this.timer.restart()
      const ext =
        this.pendingTimings.length < MAX_PENDING_TIMINGS ? this.timerExt : null
      const query = ext ? gl.createQuery() : null
      if (ext && query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (ext && query) {
        gl.endQuery(ext.TIME_ELAPSED_EXT)
        this.frameQueries.push(query)
      }
      tile.frame++
    }
    if (tile.frame > 0) {
      this._restoreState(state)
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.displayParams)
      gl.bufferSubData(
        gl.UNIFORM_BUFFER,
        0,
        packDisplayParams(
          [t.rect[0], t.rect[1], width, height],
          1,
          options.exposure,
          t.background,
        ),
      )
      gl.bindBufferBase(gl.UNIFORM_BUFFER, DISPLAY_BLOCK, this.displayParams)
      // Replaces colour (the background is composited in the shader) and
      // writes depth, so later layers depth-test against the volume.
      gl.bindVertexArray(this.vao)
      gl.disable(gl.BLEND)
      gl.disable(gl.CULL_FACE)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.ALWAYS)
      gl.depthMask(true)
      this._bind(this.displayShader, [
        ['accum', gl.TEXTURE_2D, tile.accum],
        ['depthIn', gl.TEXTURE_2D, tile.depth],
      ])
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    this._restoreState(state)
  }

  protected _onBeginFrame(): void {
    this._readTimings()
  }

  protected _onEndFrame(): void {
    if (this.frameQueries.length > 0) {
      this.pendingTimings.push({
        queries: this.frameQueries,
        generation: this.timer.generation,
      })
      this.frameQueries = []
    }
  }

  // Oldest first; a disjoint (timer reset) frame is dropped.
  private _readTimings(): void {
    const gl = this.gl
    const ext = this.timerExt
    if (!gl || !ext) return
    while (this.pendingTimings.length > 0) {
      const { queries, generation } = this.pendingTimings[0]
      const last = queries[queries.length - 1]
      if (!gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE)) return
      this.pendingTimings.shift()
      const isDisjoint = gl.getParameter(ext.GPU_DISJOINT_EXT)
      let ns = 0
      for (const q of queries) {
        ns += gl.getQueryParameter(q, gl.QUERY_RESULT)
        gl.deleteQuery(q)
      }
      if (!isDisjoint) this.timer.add(ns / 1e6, generation)
    }
  }

  destroy(): void {
    const gl = this.gl
    if (!gl) return
    for (const tile of this.tiles.values()) this._freeTile(tile)
    this.tiles.clear()
    this._freeVolume()
    for (const q of [
      ...this.frameQueries,
      ...this.pendingTimings.flatMap((p) => p.queries),
    ])
      gl.deleteQuery(q)
    this.frameQueries = []
    this.pendingTimings = []
    gl.deleteTexture(this.matIdTex)
    gl.deleteTexture(this.matTable)
    for (const b of [this.marchParams, this.extParams, this.displayParams])
      gl.deleteBuffer(b)
    for (const s of [
      ...this.marchShaders,
      this.extinctionShader,
      this.downsampleShader,
      this.gradientShader,
      this.displayShader,
    ])
      if (s) gl.deleteProgram(s.program)
    gl.deleteVertexArray(this.vao)
    gl.deleteFramebuffer(this.prepFbo)
    this.matIdTex = this.matTable = null
    this.marchParams = this.extParams = this.displayParams = null
    this.marchShaders = [null, null, null]
    this.extinctionShader = this.downsampleShader = null
    this.gradientShader = this.displayShader = null
    this.vao = null
    this.prepFbo = null
    this.gl = null
    this.isReady = false
  }
}
