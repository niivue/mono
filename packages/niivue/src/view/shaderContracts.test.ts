import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import {
  cinematicGradientShader,
  cinematicMarchShader,
} from '../gl/cinematicShader'
import { depthPickFragmentShader } from '../gl/depthPickShader'
import {
  fragmentShaders as glMeshShaders,
  studioShadeGlsl,
} from '../gl/meshShader'
import { fragmentShader as glRenderShader } from '../gl/renderShader'
import { sliceFragShader as glSliceShader } from '../gl/sliceShader'
import { fragmentPreamble as glPreamble } from '../gl/volumeShaderLib'
import { volumeDepthPickFragment } from '../wgpu/depthPick'
import { studioShadeWgsl } from '../wgpu/mesh'
import { volumeShaderPreamble as wgslPreamble } from '../wgpu/volumeShaderLib'
import { SHADER_CONSTANTS, VOLUME_PARAMS_LAYOUT } from './shaderConstants'

/**
 * The volume shaders are written twice, in GLSL and WGSL, and several of the
 * defects this file pins were one backend drifting from the other or the pick
 * drifting from the render. Source-level checks catch that without a GPU.
 */

const wgslRender = readFileSync(
  new URL('../wgpu/render.wgsl', import.meta.url),
  'utf8',
)
const wgslSlice = readFileSync(
  new URL('../wgpu/slice.wgsl', import.meta.url),
  'utf8',
)
const count = (src: string, needle: string | RegExp): number =>
  (src.match(needle instanceof RegExp ? needle : new RegExp(needle, 'g')) ?? [])
    .length

describe('matcap orientation', () => {
  // The matcap is looked up with the view-space normal's x mirrored; the
  // unmirrored form lights the volume from the wrong side and, worse, lit the
  // two backends differently.
  test('both GLSL matcap taps mirror the normal x', () => {
    expect(count(glRenderShader, /vec2\(-n\.x, n\.y\) \* 0\.5 \+ 0\.5/g)).toBe(
      2,
    )
    expect(glRenderShader).not.toMatch(/vec2\(n\.x, n\.y\) \* 0\.5 \+ 0\.5/)
  })

  test('both WGSL matcap taps mirror the normal x', () => {
    expect(count(wgslRender, /vec2f\(-n\.x, n\.y\) \* 0\.5 \+ 0\.5/g)).toBe(2)
    expect(wgslRender).not.toMatch(/vec2f\(n\.x, n\.y\) \* 0\.5 \+ 0\.5/)
  })
})

describe('PAQD easing', () => {
  // One definition per backend, in the preamble, so the render and the depth
  // pick cannot disagree about which label is drawn.
  test('each preamble defines paqdEaseAlpha exactly once', () => {
    expect(count(glPreamble, /float paqdEaseAlpha\(/g)).toBe(1)
    expect(count(wgslPreamble, /fn paqdEaseAlpha\(/g)).toBe(1)
  })

  test('the render shaders use it rather than redefining it', () => {
    // The GLSL render shader string starts with the preamble.
    expect(glRenderShader.startsWith(glPreamble)).toBe(true)
    expect(glRenderShader.slice(glPreamble.length)).not.toMatch(
      /float paqdEaseAlpha\(/,
    )
    expect(glRenderShader).toMatch(/paqdEaseAlpha\(raw\.b, paqdUniforms\)/)
    expect(wgslRender).not.toMatch(/fn paqdEaseAlpha\(/)
    expect(wgslRender).toMatch(/paqdEaseAlpha\(raw\.b, params\.paqdUniforms\)/)
    expect(wgslSlice).not.toMatch(/fn paqdEaseAlpha\(/)
    expect(wgslSlice).not.toMatch(/fn applyGamma\(/)
    expect(count(glSliceShader, /float paqdEaseAlpha\(/g)).toBe(1)
    expect(count(glSliceShader, /vec3 applyGamma\(/g)).toBe(1)
  })

  test('the ramp is the same in both languages', () => {
    const body = (src: string, head: RegExp): string => {
      const m = src.match(head)
      if (!m || m.index === undefined) throw new Error('paqdEaseAlpha missing')
      return src.slice(m.index + m[0].length).split('}\n')[0]
    }
    const glsl = body(
      glPreamble,
      /float paqdEaseAlpha\(float alpha, vec4 u\) \{/,
    )
    const wgsl = body(
      wgslPreamble,
      /fn paqdEaseAlpha\(alpha: f32, u: vec4f\) -> f32 \{/,
    )
    // Strip the declaration keywords the two languages differ in.
    const norm = (s: string): string =>
      s
        .replace(/\b(float|let)\s/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    expect(norm(wgsl)).toBe(norm(glsl))
  })
})

describe('SLICES depth pick', () => {
  // sampleSlice paints a PAQD label or a drawing voxel on a plane even where
  // the base and overlay are transparent (clip dark). A pick that tested only
  // those two discarded the plane there, so a click on a visible label did not
  // move the crosshair. Both pick shaders now take the same plane test.
  const glSlices = depthPickFragmentShader.split(
    'isRenderMode(RENDER_MODE_SLICES)',
  )[1]
  const wgslSlices = volumeDepthPickFragment.split(
    'isRenderMode(RENDER_MODE_SLICES)',
  )[1]

  test('both pick shaders have a SLICES branch', () => {
    expect(glSlices).toBeDefined()
    expect(wgslSlices).toBeDefined()
  })

  test('the GLSL plane test reads the base, overlay, PAQD and drawing', () => {
    expect(glSlices).toMatch(/isAlphaClipDark <= 0\.5/)
    expect(glSlices).toMatch(
      /texture\(volume, chunkTexCoord\(pos\)\)\.a > 0\.0/,
    )
    expect(glSlices).toMatch(
      /texture\(overlay, chunkTexCoord\(pos\)\)\.a > 0\.0/,
    )
    expect(glSlices).toMatch(/planeLayerVisible\(chunkTexCoord\(pos\)\)/)
    expect(depthPickFragmentShader).toMatch(/uniform sampler3D paqd;/)
    expect(depthPickFragmentShader).toMatch(/uniform sampler3D drawing;/)
    expect(depthPickFragmentShader).toMatch(/uniform vec4 paqdUniforms;/)
  })

  test('the WGSL plane test reads the base, overlay, PAQD and drawing', () => {
    expect(wgslSlices).toMatch(/!alphaClipDark\(\)/)
    expect(wgslSlices).toMatch(
      /textureSampleLevel\(volume, tex_sampler, chunkTexCoord\(pos\), 0\.0\)\.a > 0\.0/,
    )
    expect(wgslSlices).toMatch(
      /textureSampleLevel\(overlay, tex_sampler, chunkTexCoord\(pos\), 0\.0\)\.a > 0\.0/,
    )
    expect(wgslSlices).toMatch(/planeLayerVisible\(chunkTexCoord\(pos\)\)/)
  })

  test('the layer test takes the thresholds sampleSlice draws with', () => {
    for (const src of [depthPickFragmentShader, volumeDepthPickFragment]) {
      const layer = src.split('planeLayerVisible(')[1]
      expect(layer).toMatch(/raw\.b \+ raw\.a > 0\.004/)
      expect(layer).toMatch(
        /paqdEaseAlpha\(raw\.b, (params\.)?paqdUniforms\) > 0\.0/,
      )
      expect(layer).toMatch(/dc\.a > 0\.0/)
    }
    // And those are the render's thresholds, not a second opinion.
    expect(glRenderShader).toMatch(/total > 0\.004/)
    expect(wgslRender).toMatch(/total > 0\.004/)
    expect(glRenderShader).toMatch(/if \(dc\.a > 0\.0\)/)
    expect(wgslRender).toMatch(/if \(dc\.a > 0\.0\)/)
  })
})

describe('stacked channel alpha', () => {
  // Overlays are made fully opaque above their threshold by the orient bake;
  // channels of a channel stack keep their colormap's alpha ramp instead. Both
  // backends must gate that step on the same flag, or a fused stack would look
  // different on WebGL2 and WebGPU.
  const wgslOrient = readFileSync(
    new URL('../wgpu/orient.wgsl', import.meta.url),
    'utf8',
  )
  const glOrient = readFileSync(
    new URL('../gl/orientOverlay.ts', import.meta.url),
    'utf8',
  )

  test('the WGSL orient pass skips the alpha step when modFlags.z is set', () => {
    expect(wgslOrient).toMatch(
      /if \(overlayOpacity > 0\.0 && u\.modFlags\.z < 0\.5\) \{\s*color\.a = step\(0\.00001, color\.a\);/,
    )
    expect(count(wgslOrient, /step\(0\.00001, color\.a\)/g)).toBe(1)
  })

  test('the GLSL orient pass skips the alpha step when keepColormapAlpha is set', () => {
    expect(glOrient).toMatch(/uniform int keepColormapAlpha;/)
    expect(glOrient).toMatch(
      /if \(overlayOpacity > 0\.0 && keepColormapAlpha == 0\)\s*FragColor\.a = step\(0\.00001, FragColor\.a\);/,
    )
    expect(count(glOrient, /step\(0\.00001, FragColor\.a\)/g)).toBe(1)
  })
})

describe('slice shaders', () => {
  test('both backends share PAQD visibility and gamma hooks', () => {
    expect(glSliceShader).toMatch(/paqdEaseAlpha\(/)
    expect(wgslSlice).toMatch(/paqdEaseAlpha\(/)
    expect(glSliceShader).toMatch(/applyGamma\(/)
    expect(wgslSlice).toMatch(/applyGamma\(/)
    expect(glSliceShader).toMatch(/isAlphaClipDark/)
    expect(wgslSlice).toMatch(/isAlphaClipDark/)
  })
})

describe('cinematic shaders', () => {
  const wgslCinematicCommon = readFileSync(
    new URL('../wgpu/cinematicCommon.wgsl', import.meta.url),
    'utf8',
  )
  const wgslCinematicGrad = readFileSync(
    new URL('../wgpu/cinematicGradient.wgsl', import.meta.url),
    'utf8',
  )

  test('transfer function UV, hidden label, and extinction match across GLSL and WGSL', () => {
    const hidden = `${SHADER_CONSTANTS.CINEMATIC_HIDDEN_LABEL}u`
    const clamp = `${SHADER_CONSTANTS.CINEMATIC_EXTINCTION_CLAMP}`
    expect(cinematicMarchShader).toContain(`HIDDEN_LABEL = ${hidden}`)
    expect(wgslCinematicCommon).toContain(`HIDDEN_LABEL: u32 = ${hidden}`)
    expect(cinematicMarchShader).toContain(`min(a, ${clamp})`)
    expect(wgslCinematicCommon).toContain(`min(a, ${clamp})`)
    expect(cinematicMarchShader).toContain('255.0 / 256.0')
    expect(wgslCinematicCommon).toContain('255.0 / 256.0')
    expect(cinematicMarchShader).toContain('63.0 / 64.0')
    expect(wgslCinematicCommon).toContain('63.0 / 64.0')
  })

  test('3D Sobel gradient uses the same 1/32 normalization in both backends', () => {
    expect(cinematicGradientShader).toContain('g / 32.0')
    expect(wgslCinematicGrad).toContain('g / 32.0')
  })
})

describe('mesh shaders', () => {
  const wgslMesh = readFileSync(
    new URL('../wgpu/mesh.wgsl', import.meta.url),
    'utf8',
  )

  test('every GLSL mesh shader has a matching WGSL fragment entry point', () => {
    for (const name of Object.keys(glMeshShaders)) {
      if (name === 'crosscut2') {
        expect(wgslMesh).toContain('fn fragment_crosscut2(')
      } else {
        expect(wgslMesh).toContain(`fn fragment_${name}(`)
      }
    }
  })

  test('studio shading matches across backends', () => {
    for (const s of ['0.6', '0.4', '0.5 + 0.5 * dot(normalize(n), l)']) {
      expect(studioShadeGlsl).toContain(s)
      expect(studioShadeWgsl).toContain(s)
    }
  })

  test('phong light direction and silhouette thresholds match across backends', () => {
    expect(glMeshShaders.phong).toContain('vec3(0.0, 10.0, 5.0)')
    expect(wgslMesh).toContain('vec3f(0.0, 10.0, 5.0)')
    expect(glMeshShaders.silhouette).toContain('edge0 = 0.1')
    expect(glMeshShaders.silhouette).toContain('edge1 = 0.25')
    expect(wgslMesh).toContain('edge0 = 0.1')
    expect(wgslMesh).toContain('edge1 = 0.25')
  })
})

describe('blendOverlays shaders', () => {
  const glBlend = readFileSync(
    new URL('../gl/blendOverlays.ts', import.meta.url),
    'utf8',
  )
  const wgslBlend = readFileSync(
    new URL('../wgpu/blendOverlays.ts', import.meta.url),
    'utf8',
  )

  test('both backends derive overlay blend mode checks from SHADER_CONSTANTS', () => {
    for (const src of [glBlend, wgslBlend]) {
      expect(src).toContain('SHADER_CONSTANTS.OVERLAY_COLOR_MAX')
      expect(src).toContain('SHADER_CONSTANTS.OVERLAY_COLOR_OVER')
      expect(src).toContain('SHADER_CONSTANTS.OVERLAY_COLOR_MEAN')
      expect(src).toContain('SHADER_CONSTANTS.OVERLAY_ALPHA_ADDITIVE')
      expect(src).toContain('SHADER_CONSTANTS.OVERLAY_ALPHA_UNION')
    }
  })
})

describe('gradient shaders', () => {
  const glGrad = readFileSync(
    new URL('../gl/gradient.ts', import.meta.url),
    'utf8',
  )
  const wgslSobel = readFileSync(
    new URL('../wgpu/sobel.wgsl', import.meta.url),
    'utf8',
  )

  test('8-corner blur and Sobel gains and normal epsilon match across backends', () => {
    expect(glGrad).toContain('sum * 0.125')
    expect(wgslSobel).toContain('sum * 0.125')
    expect(glGrad).toContain('grad *= 0.25')
    expect(wgslSobel).toContain('grad *= 0.25')
    expect(glGrad).toContain('SHADER_CONSTANTS.GRADIENT_NORMAL_EPS')
    expect(wgslSobel).toContain(`len > ${SHADER_CONSTANTS.GRADIENT_NORMAL_EPS}`)
  })
})

describe('volume params UBO layout', () => {
  test('WGSL Params struct matches the 512-byte layout table', () => {
    expect(VOLUME_PARAMS_LAYOUT.FLOAT_COUNT * 4).toBe(
      VOLUME_PARAMS_LAYOUT.BYTE_SIZE,
    )
    expect(VOLUME_PARAMS_LAYOUT.FLOAT_COUNT - 1).toBe(
      VOLUME_PARAMS_LAYOUT.OVERLAY_OPACITY_CORRECTION,
    )
    expect(wgslPreamble).toContain(
      `const MAX_CLIP_PLANES: i32 = ${SHADER_CONSTANTS.MAX_CLIP_PLANES};`,
    )
    expect(glPreamble).toContain(
      `const int MAX_CLIP_PLANES = ${SHADER_CONSTANTS.MAX_CLIP_PLANES};`,
    )
  })
})
