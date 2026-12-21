import { buildLine, GlLineRenderer } from '@niivue/uikit'
import { ubuntu } from '@/assets/fonts'
import { fusedMode } from '@/slide/colorLutShader'
import type {
  NVSlide,
  NVSlideScreen,
  NVSlideVisibleTile,
} from '@/slide/NVSlide'
import {
  RGB_WINDOW_IDENTITY,
  type SlideRendererOptions,
} from '@/slide/slideFuse'
import { buildSlideOverlay } from '@/slide/slideOverlay'
import { SlideRendererBase } from '@/slide/slideRendererBase'
import { writeRectNdc, writeTileUv } from '@/slide/slideTiles'
import { ColorLutTexturesGL } from './colorLut'
import { FontRenderer } from './font'
import { setTexParams } from './glUtil'
import { Shader } from './shader'
import { slideFragShader, slideVertShader } from './slideShader'
import { TileFuserGL } from './tileFuse'
import { TileGutterGL } from './tileGutter'

// Not an NVRenderer: `render(slides, screen)` draws with the context given to
// `init`, so it has no `draw(gl, ...)`.
export class SlideRenderer extends SlideRendererBase<
  WebGLTexture,
  TileGutterGL,
  TileFuserGL
> {
  private _isReady = false
  // By colour table (1) and RGB window (2); the windowed ones made on first use.
  private readonly _shaders: (Shader | null)[] = [null, null, null, null]
  private _vao: WebGLVertexArrayObject | null = null
  private _vertexBuffer: WebGLBuffer | null = null
  private _placeholderTexture: WebGLTexture | null = null
  private _gl: WebGL2RenderingContext | null = null
  private readonly _luts = new ColorLutTexturesGL()
  // Overrides the tiles' linear filtering while isNearestInterpolation is on.
  private _nearestSampler: WebGLSampler | null = null
  private readonly _lines = new GlLineRenderer()
  private readonly _font = new FontRenderer()
  private readonly _ndc = new Float32Array(4)
  private readonly _uv = new Float32Array(4)

  constructor(options: SlideRendererOptions = {}) {
    super(
      new TileGutterGL(),
      (poolBytes) => new TileFuserGL(poolBytes),
      (entry) => {
        this._gl?.deleteTexture(entry.texture)
        if (entry.labels) this._gl?.deleteTexture(entry.labels)
      },
      options,
    )
  }

  get isReady(): boolean {
    return this._isReady
  }

  init(gl: WebGL2RenderingContext): void {
    if (this._isReady) return

    this._gl = gl
    this._gutter.gl = gl
    this._fuser.gl = gl
    this._nearestSampler = gl.createSampler()
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.samplerParameteri(this._nearestSampler, p, gl.NEAREST)
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.samplerParameteri(this._nearestSampler, p, gl.CLAMP_TO_EDGE)
    // The atlas loads asynchronously; labels draw from the frame after.
    void this._font.init(gl, ubuntu)
    this._shader(gl, 0)
    this._shader(gl, 1)
    this._vao = gl.createVertexArray()
    if (!this._vao) throw new Error('Failed to create slide VAO')
    this._vertexBuffer = gl.createBuffer()
    if (!this._vertexBuffer) throw new Error('Failed to create slide buffer')

    gl.bindVertexArray(this._vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vertexBuffer)
    // The unit quad's corners in triangle-strip order TL, TR, BL, BR.
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    )
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindVertexArray(null)

    this._placeholderTexture = gl.createTexture()
    if (!this._placeholderTexture) {
      throw new Error('Failed to create slide placeholder texture')
    }
    gl.bindTexture(gl.TEXTURE_2D, this._placeholderTexture)
    setTexParams(gl, gl.TEXTURE_2D, gl.LINEAR)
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
    gl.bindTexture(gl.TEXTURE_2D, null)

    this._isReady = true
  }

  /**
   * Draw `slides` with the context given to `init` (no-op before it): per
   * slide its background, fallback tiles, then target tiles (SlideFramePlan),
   * every upload and fuse done before the first draw.
   */
  render(slides: readonly NVSlide[], screen: NVSlideScreen): void {
    this._budget.sync(slides)
    const gl = this._gl
    const placeholder = this._placeholderTexture
    if (!gl || !this._vao || !placeholder) return
    const [dpr, width, height] = this._prepareFrame(slides, screen, () =>
      gl.activeTexture(gl.TEXTURE0),
    )
    const nearest = this.isNearestInterpolation
    const plan = this._plan
    const textures = this._planTextures

    // Self-contained: own the full canvas viewport and clear it each frame so
    // the demo just calls render() once per frame.
    gl.viewport(0, 0, width, height)
    gl.clearColor(...this.clearColor, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.bindVertexArray(this._vao)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.BLEND)
    // Alpha as WebGPU's ALPHA_BLEND: the canvas stays opaque, so a translucent
    // quad never lets the page show through.
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    )
    const ndc = this._ndc
    const uv = this._uv
    // Unit 2's binding before the first label texture, restored after the slides.
    let unit2: WebGLTexture | null | undefined
    for (let s = 0; s < plan.slides.length; s++) {
      const slide = plan.slides[s] as NVSlide
      const shader = this.useShader(gl, slide)
      const u = shader.uniforms
      const rgbWindow = slide.rgbWindow
      gl.uniform1f(u.opacity, slide.opacity)
      const b = slide.screenRectForSlide(screen)
      if (writeRectNdc(b.x, b.y, b.width, b.height, width, height, ndc, 0)) {
        gl.uniform4fv(u.rect, ndc)
        gl.uniform4f(u.uvRect, 0, 0, 1, 1)
        gl.uniform4fv(u.placeholderColor, slide.backgroundColor)
        gl.uniform1i(u.isPlaceholder, 1)
        gl.uniform1i(u.showGrid, 0)
        gl.bindTexture(gl.TEXTURE_2D, placeholder)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      gl.uniform4fv(u.placeholderColor, slide.placeholderColor)
      gl.uniform4fv(u.gridColor, slide.gridColor)
      const additive = slide.channelBlend === 'additive'
      let quadNearest: boolean | null = null
      let quadFused = -1
      let quadWindow: Float32Array | null = null
      for (
        let q = plan.slideStart[s] as number;
        q < (plan.slideEnd[s] as number);
        q++
      ) {
        const upload = plan.quadUpload[q] as number
        const texture = upload < 0 ? null : textures[upload]
        const isFallback = plan.quadFallback[q] as boolean
        // A deferred (or failed) upload draws nothing, so its fallback shows.
        if (!texture && (isFallback || upload >= 0)) continue
        const tile = plan.quads[q] as NVSlideVisibleTile
        if (
          !writeRectNdc(
            tile.screenX,
            tile.screenY,
            tile.screenWidth,
            tile.screenHeight,
            width,
            height,
            ndc,
            0,
          )
        )
          continue
        writeTileUv(tile, uv, 0)
        if (rgbWindow) {
          const w =
            texture?.fused === undefined ? rgbWindow : RGB_WINDOW_IDENTITY
          if (w !== quadWindow) {
            quadWindow = w
            gl.uniform4fv(u.rgbScale ?? null, w, 0, 4)
            gl.uniform4fv(u.rgbOffset ?? null, w, 4, 4)
          }
        }
        const fused = fusedMode(texture, additive)
        if (fused !== quadFused) {
          quadFused = fused
          gl.uniform1i(u.fused, fused)
        }
        if (texture?.labels) {
          gl.activeTexture(gl.TEXTURE2)
          if (unit2 === undefined)
            unit2 = gl.getParameter(
              gl.TEXTURE_BINDING_2D,
            ) as WebGLTexture | null
          gl.bindTexture(gl.TEXTURE_2D, texture.labels)
          gl.activeTexture(gl.TEXTURE0)
        }
        // A fused tile of label channels samples nearest whatever the mode.
        const n = nearest || texture?.nearest === true
        if (n !== quadNearest) {
          quadNearest = n
          gl.uniform1i(u.isNearest, n ? 1 : 0)
          gl.bindSampler(0, n ? this._nearestSampler : null)
        }
        gl.uniform4fv(u.rect, ndc)
        gl.uniform4fv(u.uvRect, uv)
        gl.uniform1i(u.isPlaceholder, texture ? 0 : 1)
        gl.uniform1i(u.showGrid, !isFallback && slide.showTileGrid ? 1 : 0)
        gl.bindTexture(gl.TEXTURE_2D, texture ? texture.texture : placeholder)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
    }

    if (unit2 !== undefined) {
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, unit2)
      gl.activeTexture(gl.TEXTURE0)
    }
    // The overlay's font atlas keeps its own (linear) filtering.
    gl.bindSampler(0, null)
    this._drawOverlay(gl, width, height, dpr)

    // UIKit overlay hook: last screen-space draw of the frame, with blend on and
    // depth/cull off (the widget sets and restores its own state as needed).
    if (this.overlayDraw) {
      this.overlayDraw({
        handle: { backend: 'webgl2', gl },
        bounds: { x: 0, y: 0, width, height },
        dpr,
        settled: true,
      })
    }

    gl.bindVertexArray(null)
    gl.bindTexture(gl.TEXTURE_2D, null)
    this._luts.bind(gl, null)
    gl.enable(gl.CULL_FACE)
    gl.enable(gl.DEPTH_TEST)
  }

  protected _clearLuts(): void {
    this._luts.clear(this._gl)
  }

  // Variant `i` (see _shaders), compiled on first use.
  private _shader(gl: WebGL2RenderingContext, i: number): Shader {
    let shader = this._shaders[i]
    if (!shader) {
      shader = new Shader(
        gl,
        slideVertShader,
        slideFragShader((i & 1) !== 0, (i & 2) !== 0),
      )
      // Sampler units are program state: set once (the lookup table is on unit 1).
      shader.use(gl)
      gl.uniform1i(shader.uniforms.slideTexture, 0)
      gl.uniform1i(shader.uniforms.colorLut ?? null, 1)
      gl.uniform1i(shader.uniforms.labelTexture ?? null, 2)
      this._shaders[i] = shader
    }
    return shader
  }

  // The plain shader unless the slide has a colour table or RGB window to apply.
  private useShader(gl: WebGL2RenderingContext, slide: NVSlide): Shader {
    const lut = slide.displayColorLut
    const shader = this._shader(gl, (lut ? 1 : 0) | (slide.rgbWindow ? 2 : 0))
    shader.use(gl)
    if (lut) this._luts.bind(gl, lut)
    return shader
  }

  destroy(): void {
    this._budget.clear()
    this._textures.clear()
    this._fuser.destroy()
    this._luts.clear(this._gl)
    this._lines.destroy()
    this._font.destroy()
    this._gutter.destroy()
    const gl = this._gl
    if (gl) {
      if (this._placeholderTexture) gl.deleteTexture(this._placeholderTexture)
      if (this._vertexBuffer) gl.deleteBuffer(this._vertexBuffer)
      if (this._vao) gl.deleteVertexArray(this._vao)
      gl.deleteSampler(this._nearestSampler)
      for (const shader of this._shaders)
        if (shader) gl.deleteProgram(shader.program)
    }
    this._nearestSampler = null
    this._placeholderTexture = null
    this._vertexBuffer = null
    this._vao = null
    this._shaders.fill(null)
    this._gl = null
    this._isReady = false
  }

  private _drawOverlay(
    gl: WebGL2RenderingContext,
    width: number,
    height: number,
    dpr: number,
  ): void {
    if (!this.overlay || !this._font.isReady) return
    this._font.resize(gl, width, height, dpr)
    const { lines, labels } = buildSlideOverlay(
      this.overlay,
      this._font,
      buildLine,
      dpr,
      width,
      height,
    )
    this._lines.draw(gl, lines, width, height)
    this._font.draw(gl, labels)
    // The line and font passes re-enable depth (and may leave culling on); the
    // overlay hook expects both off.
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
  }
}
