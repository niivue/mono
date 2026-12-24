// The slide colour tables (NVSlide.displayColorLut) as WebGL2 3D textures.
import { ColorLutCache } from '@/slide/colorLutCache'
import type { NVSlideColorLut } from '@/slide/NVSlide'
import { setTexParams } from './glUtil'

/** One 3D texture per slide colour table, uploaded on first use; `clear` deletes them. */
export class ColorLutTexturesGL {
  private readonly _cache = new ColorLutCache<WebGLTexture>()

  /** Bind `lut` (or nothing) on texture unit 1, the shaders' `colorLut`, leaving unit 0 active. */
  bind(gl: WebGL2RenderingContext, lut: NVSlideColorLut | null): void {
    gl.activeTexture(gl.TEXTURE1)
    const tex = lut
      ? this._cache.getOrCreate(
          lut,
          (l) => {
            const texture = gl.createTexture()
            if (!texture) return null
            gl.bindTexture(gl.TEXTURE_3D, texture)
            setTexParams(gl, gl.TEXTURE_3D, gl.LINEAR)
            const n = l.size
            gl.texImage3D(
              gl.TEXTURE_3D,
              0,
              gl.RGBA8,
              n,
              n,
              n,
              0,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              l.data,
            )
            return texture
          },
          (evicted) => gl.deleteTexture(evicted),
        )
      : null
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.activeTexture(gl.TEXTURE0)
  }

  clear(gl: WebGL2RenderingContext | null): void {
    this._cache.clear((tex) => gl?.deleteTexture(tex))
  }
}
