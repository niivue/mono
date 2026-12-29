/**
 * orientOverlay.js
 *
 * Transforms a scalar volume to an RGBA8 3D texture by applying calibration
 * and colormap lookup. Uses WebGL2 for GPU-accelerated processing.
 * Unlike WebGPU, we do this in one pass: read NEAREST, write LINEAR
 */

import * as NVCmaps from '@/cmap/NVCmaps'
import { log } from '@/logger'
import type { NVImage, TypedVoxelArray } from '@/NVTypes'
import {
  type RGBATextureCache as BaseRGBATextureCache,
  buildOrientUniforms,
  dimensionsMatch,
  filterSupportedModulation,
  labelLutTexels,
  orientColormapKey,
  prepareRGBAData,
  prepareRGBATextureCacheBase,
} from '@/view/NVOrient'
import { isRgbaDatatype, rgbaOverlayMatrix } from '@/view/NVRenderVolumeData'
import { type ChunkPlan, chunkTexBox } from '@/volume/chunking'
import { IDENTITY_MTX, type ModulationTextureParams } from '@/volume/modulation'
import {
  chunkModulationParams,
  chunkOverlayMatrix,
} from '@/volume/orientChunked'
import {
  createUnitQuad,
  FULLSCREEN_TRI_VERT,
  restoreOffscreenState,
  saveOffscreenState,
  setOffscreenPassState,
  setTexParams,
} from './glUtil'
import { linkProgram } from './shader'

type ShaderPrograms = {
  uint: WebGLProgram
  sint: WebGLProgram
  float: WebGLProgram
  /** Resamples RGBA8 voxels; linked on first use. */
  rgba?: WebGLProgram
}

const _programCache = new WeakMap<WebGL2RenderingContext, ShaderPrograms>()

function getOrCreatePrograms(gl: WebGL2RenderingContext): ShaderPrograms {
  let cache = _programCache.get(gl)
  if (cache) return cache
  cache = createShaderPrograms(gl)
  _programCache.set(gl, cache)
  return cache
}

/** Allocate an empty, immutable RGBA8 3D texture with linear filtering. */
function createRGBATexture(
  gl: WebGL2RenderingContext,
  texDims: readonly number[],
): WebGLTexture {
  const tex = gl.createTexture()
  if (!tex) {
    throw new Error('createRGBATexture: failed to create texture')
  }
  gl.bindTexture(gl.TEXTURE_3D, tex)
  setTexParams(gl, gl.TEXTURE_3D, gl.LINEAR)
  gl.texStorage3D(
    gl.TEXTURE_3D,
    1,
    gl.RGBA8,
    texDims[0],
    texDims[1],
    texDims[2],
  )
  gl.bindTexture(gl.TEXTURE_3D, null)
  return tex
}

/** Write RGBA8 voxels over the whole of an existing 3D texture. */
function writeRGBATexture(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  rgbaData: Uint8Array,
  texDims: readonly number[],
): void {
  gl.bindTexture(gl.TEXTURE_3D, tex)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texSubImage3D(
    gl.TEXTURE_3D,
    0,
    0,
    0,
    0,
    texDims[0],
    texDims[1],
    texDims[2],
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    rgbaData,
  )
  gl.bindTexture(gl.TEXTURE_3D, null)
}

function rgba2Texture(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
): WebGLTexture {
  const { rgbaData, texDims } = prepareRGBAData(nvimage)
  const tex = createRGBATexture(gl, texDims)
  writeRGBATexture(gl, tex, rgbaData, texDims)
  return tex
}

export type RGBATextureCache = BaseRGBATextureCache<WebGLTexture>

export function prepareRGBATextureCache(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
  existing: RGBATextureCache | null,
): RGBATextureCache {
  return prepareRGBATextureCacheBase(
    nvimage,
    existing,
    (dims) => createRGBATexture(gl, dims),
    (tex, data, dims) => writeRGBATexture(gl, tex, data, dims),
    (tex) => gl.deleteTexture(tex),
  )
}

export function destroyRGBATextureCache(
  gl: WebGL2RenderingContext,
  cache: RGBATextureCache | null,
): void {
  if (cache) gl.deleteTexture(cache.texture)
}

/** Per-chunk analogue of `rgba2Texture`: upload an already-RGBA8 chunk buffer. */
export function rgba2TextureChunk(
  gl: WebGL2RenderingContext,
  rgbaData: Uint8Array,
  texDims: readonly [number, number, number],
): WebGLTexture {
  const tex = createRGBATexture(gl, texDims)
  writeRGBATexture(gl, tex, rgbaData, texDims)
  return tex
}

// Vertex shader - renders a full-screen quad for each output slice
const vertShader = `#version 300 es
precision highp float;
layout(location = 0) in vec3 vPos;
out vec2 TexCoord;
void main() {
    TexCoord = vPos.xy;
    gl_Position = vec4((vPos.xy - vec2(0.5, 0.5)) * 2.0, 0.0, 1.0);
}`

// Fragment shader prefix for unsigned integer input (usampler3D)
const fragShaderPrefixU = `#version 300 es
uniform highp usampler3D intensityVol;
`

// Fragment shader prefix for signed integer input (isampler3D)
const fragShaderPrefixI = `#version 300 es
uniform highp isampler3D intensityVol;
`

// Fragment shader prefix for float input (sampler3D)
const fragShaderPrefixF = `#version 300 es
uniform highp sampler3D intensityVol;
`

const fragShaderPrefixRGBA = `${fragShaderPrefixF}#define IS_RGBA
`

const fragShaderBody = `
precision highp int;
precision highp float;
in vec2 TexCoord;
out vec4 FragColor;
uniform float coordZ;
uniform float scl_slope;
uniform float scl_inter;
uniform float cal_max;
uniform float cal_min;
uniform float cal_minNeg;
uniform float cal_maxNeg;
uniform int isAlphaThreshold;
uniform int isColorbarFromZero;
uniform float overlayOpacity;
uniform int keepColormapAlpha;
uniform highp sampler2D colormap;
uniform highp sampler2D colormapNeg;
uniform mat4 mtx;
// Blend the 8 voxels around each output voxel instead of reading the nearest.
uniform bool isSmooth;
uniform int isLabel;
uniform float labelMin;
uniform float labelWidth;
// Alpha of generated label colours outside the table; 0 = not drawn.
uniform float offTableAlpha;
// Label-boundary probe distance in input voxels; 0 = filled regions.
uniform float atlasOutline;
// Modulation: scale RGB (mode 1) or alpha (mode 2) by a second volume's
// windowed intensity. modVol holds [0,1] weights in the modulator's native
// voxel order; modMtx maps output coords -> modulator native texture coords.
uniform highp sampler3D modVol;
uniform mat4 modMtx;
uniform int modulation;

// idColor of NVCmaps.ts, for the generated palette's IDs its table lacks.
// 4294967040 is the largest float below 2^32.
vec3 idColor(float id) {
    uint bits = id < 0.0 ? uint(int(max(id, -2147483648.0))) : uint(min(id, 4294967040.0));
    uint h = (bits ^ 0x9e3779b9u) * 0x85ebca6bu;
    h ^= h >> 13u;
    h *= 0xc2b2ae35u;
    h ^= h >> 16u;
    return vec3((uvec3(h, h >> 8u, h >> 16u) & 255u) % 192u + 64u) / 255.0;
}

bool isNonFinite(float v) {
    return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u;
}

// By hand, as integer textures cannot be filtered. A NaN or infinite neighbour
// gives the nearest voxel, so that masked regions do not grow. Sums differences
// from the nearest: a skipped weight then never shifts the value itself, which
// can be large before scl_inter.
float blendRaw(vec3 uvw, float nearest) {
    ivec3 dimsIn = textureSize(intensityVol, 0);
    vec3 pos = uvw * vec3(dimsIn) - 0.5;
    ivec3 lo = ivec3(floor(pos));
    vec3 t = pos - vec3(lo);
    float sum = nearest;
    for (int i = 0; i < 8; ++i) {
        ivec3 corner = ivec3(i & 1, (i >> 1) & 1, i >> 2);
        vec3 w = mix(1.0 - t, t, vec3(corner));
        float weight = w.x * w.y * w.z;
        // Rounding on an axis that lines up is not a neighbour.
        if (weight < 0.0001) continue;
        ivec3 tc = clamp(lo + corner, ivec3(0), dimsIn - 1);
        float v = float(texelFetch(intensityVol, tc, 0).r);
        if (isNonFinite(v)) return nearest;
        sum += (v - nearest) * weight;
    }
    return sum;
}

void main(void) {
    // Transform output coordinates to input coordinates using the matrix
    vec4 vx = vec4(TexCoord.xy, coordZ, 1.0) * mtx;
    // Check bounds - set transparent if outside input volume
    if ((vx.x < 0.0) || (vx.x > 1.0) ||
        (vx.y < 0.0) || (vx.y > 1.0) ||
        (vx.z < 0.0) || (vx.z > 1.0)) {
        FragColor = vec4(0.0, 0.0, 0.0, 0.0);
        return;
    }
#ifdef IS_RGBA
    FragColor = texture(intensityVol, vx.xyz);
    return;
#endif
    // Sample input volume and apply calibration: calibrated = raw * slope + intercept
    float raw = float(texture(intensityVol, vx.xyz).r);
    if (isSmooth) raw = blendRaw(vx.xyz, raw);
    float f = (scl_slope * raw) + scl_inter;
    // Label colormap: discrete integer index -> LUT color
    if (isLabel != 0) {
        // Float: an ID may be past the signed 32-bit range.
        float rawLabel = round(f);
        // NaN and infinity: all exponent bits set
        if (isNonFinite(f)) {
            FragColor = vec4(0.0);
            return;
        }
        float labelIdx = rawLabel - labelMin;
        int clampedIdx = int(clamp(labelIdx, 0.0, labelWidth - 1.0));
        // The LUT wraps into rows of 256 (LABEL_LUT_WIDTH in NVOrient.ts).
        FragColor = texelFetch(colormap, ivec2(clampedIdx % 256, clampedIdx / 256), 0);
        if (labelIdx != float(clampedIdx))
            FragColor = vec4(idColor(rawLabel), offTableAlpha);
        // Background (usually index 0) and hidden labels. Black too: a base
        // volume's slices ignore alpha.
        if (FragColor.a == 0.0) {
            FragColor = vec4(0.0);
            return;
        }
        // Outline mode: keep only voxels on a region boundary. Probe the six
        // neighbours atlasOutline input voxels away; if every one carries the
        // same label this voxel is interior, so drop it and let the anatomy
        // show through. Neighbours are clamped to the volume, so a region
        // touching the volume edge has no border there. Mirrors orient.wgsl.
        if (atlasOutline > 0.0) {
            ivec3 dimsIn = textureSize(intensityVol, 0);
            ivec3 hi = dimsIn - ivec3(1);
            ivec3 tc = ivec3(clamp(vx.xyz * vec3(dimsIn), vec3(0.0), vec3(hi)));
            int d = int(max(1.0, floor(atlasOutline + 0.5)));
            bool isBoundary = false;
            for (int axis = 0; axis < 3; ++axis) {
                for (int s = -1; s <= 1; s += 2) {
                    ivec3 probe = tc;
                    probe[axis] = clamp(probe[axis] + s * d, 0, hi[axis]);
                    float nRaw = float(texelFetch(intensityVol, probe, 0).r);
                    if (round((scl_slope * nRaw) + scl_inter) != rawLabel)
                        isBoundary = true;
                }
            }
            if (!isBoundary) {
                FragColor = vec4(0.0);
                return;
            }
        }
        if (overlayOpacity > 0.0)
            FragColor.a *= overlayOpacity;
        return;
    }
    // Positive colormap
    float mn = cal_min;
    float mx = cal_max;
    if ((isAlphaThreshold != 0) || (isColorbarFromZero != 0))
        mn = 0.0;
    float r = max(0.00001, abs(mx - mn));
    mn = min(mn, mx);
    float txl = (f - mn) / r;
    if (f > mn) {
        txl = max(txl, 2.0/256.0);
    }
    FragColor = texture(colormap, vec2(clamp(txl, 0.0, 1.0), 0.5)).rgba;
    // Negative colormap
    mn = cal_minNeg;
    mx = cal_maxNeg;
    if ((isAlphaThreshold != 0) || (isColorbarFromZero != 0))
        mx = 0.0;
    if ((cal_minNeg < cal_maxNeg) && (f < mx)) {
        r = max(0.00001, abs(mx - mn));
        mn = min(mn, mx);
        txl = 1.0 - (f - mn) / r;
        txl = max(txl, 2.0/256.0);
        FragColor = texture(colormapNeg, vec2(clamp(txl, 0.0, 1.0), 0.5));
    }
    // Overlay: make alpha binary (fully opaque or fully transparent), unless the
    // overlay is a stacked channel, which keeps its colormap's alpha ramp
    if (overlayOpacity > 0.0 && keepColormapAlpha == 0)
        FragColor.a = step(0.00001, FragColor.a);
    // Alpha threshold effects
    if (isAlphaThreshold != 0) {
        if ((cal_minNeg != cal_maxNeg) && (f < 0.0) && (f > cal_maxNeg))
            FragColor.a = pow(-f / -cal_maxNeg, 2.0);
        else if ((f > 0.0) && (cal_min > 0.0))
            FragColor.a *= pow(f / cal_min, 2.0);
    } else if (isColorbarFromZero != 0) {
        if ((cal_minNeg != cal_maxNeg) && (f < 0.0) && (f > cal_maxNeg))
            FragColor.a = 0.0;
        else if ((f > 0.0) && (cal_min > 0.0) && (f < cal_min))
            FragColor.a = 0.0;
    }
    // Modulation: scale RGB (mode 1) or alpha (mode 2) by another volume.
    if (modulation > 0) {
        vec4 mvx = vec4(TexCoord.xy, coordZ, 1.0) * modMtx;
        float w = 0.0;
        if ((mvx.x >= 0.0) && (mvx.x <= 1.0) &&
            (mvx.y >= 0.0) && (mvx.y <= 1.0) &&
            (mvx.z >= 0.0) && (mvx.z <= 1.0))
            w = texture(modVol, mvx.xyz).r;
        if (modulation == 1) FragColor.rgb *= w;
        else FragColor.a *= w;
    }
    // Bake overlay opacity into alpha for pre-integration
    if (overlayOpacity > 0.0)
        FragColor.a *= overlayOpacity;
}`

function createShaderPrograms(gl: WebGL2RenderingContext): ShaderPrograms {
  return {
    uint: linkProgram(gl, vertShader, fragShaderPrefixU + fragShaderBody),
    sint: linkProgram(gl, vertShader, fragShaderPrefixI + fragShaderBody),
    float: linkProgram(gl, vertShader, fragShaderPrefixF + fragShaderBody),
  }
}

/**
 * Get uniform locations for a shader program
 * @param {WebGL2RenderingContext} gl - WebGL2 context
 * @param {WebGLProgram} program - Shader program
 * @returns {Object} Object containing uniform locations
 */
function getUniformLocations(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
) {
  return {
    coordZ: gl.getUniformLocation(program, 'coordZ'),
    scl_slope: gl.getUniformLocation(program, 'scl_slope'),
    scl_inter: gl.getUniformLocation(program, 'scl_inter'),
    cal_max: gl.getUniformLocation(program, 'cal_max'),
    cal_min: gl.getUniformLocation(program, 'cal_min'),
    cal_minNeg: gl.getUniformLocation(program, 'cal_minNeg'),
    cal_maxNeg: gl.getUniformLocation(program, 'cal_maxNeg'),
    isAlphaThreshold: gl.getUniformLocation(program, 'isAlphaThreshold'),
    isColorbarFromZero: gl.getUniformLocation(program, 'isColorbarFromZero'),
    overlayOpacity: gl.getUniformLocation(program, 'overlayOpacity'),
    keepColormapAlpha: gl.getUniformLocation(program, 'keepColormapAlpha'),
    colormap: gl.getUniformLocation(program, 'colormap'),
    colormapNeg: gl.getUniformLocation(program, 'colormapNeg'),
    intensityVol: gl.getUniformLocation(program, 'intensityVol'),
    mtx: gl.getUniformLocation(program, 'mtx'),
    isSmooth: gl.getUniformLocation(program, 'isSmooth'),
    isLabel: gl.getUniformLocation(program, 'isLabel'),
    labelMin: gl.getUniformLocation(program, 'labelMin'),
    labelWidth: gl.getUniformLocation(program, 'labelWidth'),
    offTableAlpha: gl.getUniformLocation(program, 'offTableAlpha'),
    atlasOutline: gl.getUniformLocation(program, 'atlasOutline'),
    modVol: gl.getUniformLocation(program, 'modVol'),
    modMtx: gl.getUniformLocation(program, 'modMtx'),
    modulation: gl.getUniformLocation(program, 'modulation'),
  }
}

const MODULATION_TEXTURE_UNIT = 4

function supportedModulation(
  gl: WebGL2RenderingContext,
  mod: ModulationTextureParams | null,
): ModulationTextureParams | null {
  return filterSupportedModulation(
    mod,
    gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number,
    'WebGL',
  )
}

const _dummyModTexture = new WeakMap<WebGL2RenderingContext, WebGLTexture>()

function createR32FTexture3D(
  gl: WebGL2RenderingContext,
  dims: readonly number[],
  data: Float32Array,
): WebGLTexture {
  const tex = gl.createTexture()
  if (!tex) throw new Error('orientOverlay: failed to create mod texture')
  gl.bindTexture(gl.TEXTURE_3D, tex)
  setTexParams(gl, gl.TEXTURE_3D, gl.NEAREST)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R32F, dims[0], dims[1], dims[2])
  gl.texSubImage3D(
    gl.TEXTURE_3D,
    0,
    0,
    0,
    0,
    dims[0],
    dims[1],
    dims[2],
    gl.RED,
    gl.FLOAT,
    data,
  )
  gl.bindTexture(gl.TEXTURE_3D, null)
  return tex
}

function getDummyModTexture(gl: WebGL2RenderingContext): WebGLTexture {
  let tex = _dummyModTexture.get(gl)
  if (tex) return tex
  tex = createR32FTexture3D(gl, [1, 1, 1], new Float32Array([1]))
  _dummyModTexture.set(gl, tex)
  return tex
}

/** Create an R32F 3D texture holding modulation weights in native voxel order. */
export function createModTexture(
  gl: WebGL2RenderingContext,
  mod: ModulationTextureParams,
): WebGLTexture {
  return createR32FTexture3D(gl, mod.dims, mod.weight)
}

/** Overwrite a mod texture of `mod.dims` with `mod.weight`, in place. */
function writeModTexture(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  mod: ModulationTextureParams,
): void {
  gl.bindTexture(gl.TEXTURE_3D, tex)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texSubImage3D(
    gl.TEXTURE_3D,
    0,
    0,
    0,
    0,
    mod.dims[0],
    mod.dims[1],
    mod.dims[2],
    gl.RED,
    gl.FLOAT,
    mod.weight,
  )
  gl.bindTexture(gl.TEXTURE_3D, null)
}

/**
 * Bring a cache's mod texture up to date with `mod` without touching the rest
 * of the cache: a modulator edited in place (new `mod.key`, same grid) is
 * rewritten into the existing texture; a modulator that appears, goes away or
 * changes grid gets a new texture (or none).
 */
function syncModTexture(
  gl: WebGL2RenderingContext,
  cache: OverlayTextureCache,
  mod: ModulationTextureParams | null,
): void {
  const modKey = mod ? mod.key : ''
  if (cache.modKey === modKey) return
  if (
    mod &&
    cache.modTexture &&
    cache.modDims &&
    dimensionsMatch(cache.modDims, mod.dims)
  ) {
    writeModTexture(gl, cache.modTexture, mod)
  } else {
    if (cache.modTexture) gl.deleteTexture(cache.modTexture)
    cache.modTexture = mod ? createModTexture(gl, mod) : null
    cache.modDims = mod ? [...mod.dims] : null
  }
  cache.modKey = modKey
}

/** Bind modulation uniforms + texture for a draw (or disable when absent). */
function bindModulation(
  gl: WebGL2RenderingContext,
  uniforms: ReturnType<typeof getUniformLocations>,
  modTexture: WebGLTexture | null,
  mod: ModulationTextureParams | null,
): void {
  gl.activeTexture(gl.TEXTURE0 + MODULATION_TEXTURE_UNIT)
  gl.bindTexture(gl.TEXTURE_3D, modTexture ?? getDummyModTexture(gl))
  if (uniforms.modVol) gl.uniform1i(uniforms.modVol, MODULATION_TEXTURE_UNIT)
  if (uniforms.modulation) gl.uniform1i(uniforms.modulation, mod ? mod.mode : 0)
  if (uniforms.modMtx)
    gl.uniformMatrix4fv(uniforms.modMtx, false, mod ? mod.mtx : IDENTITY_MTX)
}

/**
 * Determine WebGL texture format and shader type based on NIfTI datatype code
 * @param {number} datatypeCode - NIfTI datatype code
 * @returns {Object} Object with internalFormat, format, type, shaderType, and TypedArrayConstructor
 */
type TypedArrayCtor = {
  new (buffer: ArrayBufferLike): TypedVoxelArray
  from?: (arrayLike: ArrayLike<number>) => TypedVoxelArray
}

type TextureConfig = {
  internalFormat: string
  format: string
  type: string
  shaderType: keyof ShaderPrograms
  TypedArray: TypedArrayCtor
  convertTo?: typeof Float32Array
}

const RGBA_TEXTURE_CONFIG: TextureConfig = {
  internalFormat: 'RGBA8',
  format: 'RGBA',
  type: 'UNSIGNED_BYTE',
  shaderType: 'rgba',
  TypedArray: Uint8Array,
}

function getTextureConfig(datatypeCode: number): TextureConfig {
  // NIfTI datatype codes
  const DT_UINT8 = 2
  const DT_INT16 = 4
  const DT_INT32 = 8
  const DT_FLOAT32 = 16
  const DT_FLOAT64 = 64
  const DT_INT8 = 256
  const DT_UINT16 = 512
  const DT_UINT32 = 768
  switch (datatypeCode) {
    case DT_UINT8:
      return {
        internalFormat: 'R8UI',
        format: 'RED_INTEGER',
        type: 'UNSIGNED_BYTE',
        shaderType: 'uint',
        TypedArray: Uint8Array,
      }
    case DT_INT8:
      return {
        internalFormat: 'R8I',
        format: 'RED_INTEGER',
        type: 'BYTE',
        shaderType: 'sint',
        TypedArray: Int8Array,
      }
    case DT_UINT16:
      return {
        internalFormat: 'R16UI',
        format: 'RED_INTEGER',
        type: 'UNSIGNED_SHORT',
        shaderType: 'uint',
        TypedArray: Uint16Array,
      }
    case DT_INT16:
      return {
        internalFormat: 'R16I',
        format: 'RED_INTEGER',
        type: 'SHORT',
        shaderType: 'sint',
        TypedArray: Int16Array,
      }
    case DT_UINT32:
      return {
        internalFormat: 'R32UI',
        format: 'RED_INTEGER',
        type: 'UNSIGNED_INT',
        shaderType: 'uint',
        TypedArray: Uint32Array,
      }
    case DT_INT32:
      return {
        internalFormat: 'R32I',
        format: 'RED_INTEGER',
        type: 'INT',
        shaderType: 'sint',
        TypedArray: Int32Array,
      }
    case DT_FLOAT32:
      return {
        internalFormat: 'R32F',
        format: 'RED',
        type: 'FLOAT',
        shaderType: 'float',
        TypedArray: Float32Array,
      }
    case DT_FLOAT64:
      // WebGL doesn't support 64-bit floats, convert to 32-bit
      return {
        internalFormat: 'R32F',
        format: 'RED',
        type: 'FLOAT',
        shaderType: 'float',
        TypedArray: Float64Array,
        convertTo: Float32Array,
      }
    default:
      throw new Error(`Unsupported NIfTI datatype code: ${datatypeCode}`)
  }
}

export type OverlayTextureCache = {
  inputTexture: WebGLTexture
  colormapTexture: WebGLTexture
  negColormapTexture: WebGLTexture
  outputTexture: WebGLTexture
  framebuffer: WebGLFramebuffer
  vao: WebGLVertexArrayObject
  vbo: WebGLBuffer
  program: WebGLProgram
  uniforms: ReturnType<typeof getUniformLocations>
  dimsIn: number[]
  dimsOut: number[]
  datatypeCode: number
  frame4D: number
  colormapKey: string
  /** The source view, not its buffer: two volumes can share one buffer. */
  image: TypedVoxelArray
  /** `nvimage._dataVersion` the input texture was last uploaded from. */
  dataVersion: number
  shaderType: keyof ShaderPrograms
  modTexture: WebGLTexture | null
  /** Grid of `modTexture` (WebGL cannot query a texture's size). */
  modDims: number[] | null
  modKey: string
}

export function destroyOverlayTextureCache(
  gl: WebGL2RenderingContext,
  cache: OverlayTextureCache | null,
): void {
  if (!cache) return
  gl.deleteTexture(cache.inputTexture)
  gl.deleteTexture(cache.colormapTexture)
  gl.deleteTexture(cache.negColormapTexture)
  gl.deleteTexture(cache.outputTexture)
  if (cache.modTexture) gl.deleteTexture(cache.modTexture)
  gl.deleteFramebuffer(cache.framebuffer)
  gl.deleteBuffer(cache.vbo)
  gl.deleteVertexArray(cache.vao)
}

function prepareFrameData(
  nvimage: NVImage,
  texConfig: TextureConfig,
): ArrayBufferView {
  const imgData = nvimage.img
  if (!imgData) throw new Error('overlay2Texture: image data missing')
  const frame = nvimage.frame4D ?? 0
  const frameElementOffset = frame * nvimage.nVox3D
  const frameElementLength = nvimage.nVox3D
  if (texConfig.convertTo) {
    const sourceArray =
      imgData instanceof ArrayBuffer
        ? new texConfig.TypedArray(imgData)
        : imgData
    return texConfig.convertTo
      .from(sourceArray)
      .subarray(frameElementOffset, frameElementOffset + frameElementLength)
  }
  const typed =
    imgData instanceof ArrayBuffer
      ? (new texConfig.TypedArray(imgData) as TypedVoxelArray)
      : imgData instanceof
          (texConfig.TypedArray as unknown as {
            new (buffer: ArrayBufferLike): TypedVoxelArray
          })
        ? imgData
        : (new texConfig.TypedArray(imgData.buffer) as TypedVoxelArray)
  return typed.subarray(
    frameElementOffset,
    frameElementOffset + frameElementLength,
  ) as ArrayBufferView
}

/** Upload voxel data into the bound TEXTURE_3D (storage already allocated). */
function writeInputTexture(
  gl: WebGL2RenderingContext,
  texConfig: TextureConfig,
  dimsIn: readonly number[],
  data: ArrayBufferView,
): void {
  const glAny = gl as WebGL2RenderingContext & Record<string, number>
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texSubImage3D(
    gl.TEXTURE_3D,
    0,
    0,
    0,
    0,
    dimsIn[0],
    dimsIn[1],
    dimsIn[2],
    glAny[texConfig.format],
    glAny[texConfig.type],
    data,
  )
}

function initInputTexture(
  gl: WebGL2RenderingContext,
  tex: WebGLTexture,
  texConfig: TextureConfig,
  dimsIn: readonly number[],
  data: ArrayBufferView,
): void {
  const glAny = gl as WebGL2RenderingContext & Record<string, number>
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_3D, tex)
  setTexParams(gl, gl.TEXTURE_3D, gl.NEAREST)
  gl.texStorage3D(
    gl.TEXTURE_3D,
    1,
    glAny[texConfig.internalFormat],
    dimsIn[0],
    dimsIn[1],
    dimsIn[2],
  )
  writeInputTexture(gl, texConfig, dimsIn, data)
}

function uploadColormapTextures(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
  colormapTexture: WebGLTexture,
  negColormapTexture: WebGLTexture,
): void {
  const isLabelVol =
    nvimage.colormapLabel !== null && nvimage.colormapLabel !== undefined
  gl.activeTexture(gl.TEXTURE1)
  gl.bindTexture(gl.TEXTURE_2D, colormapTexture)
  if (isLabelVol) {
    setTexParams(gl, gl.TEXTURE_2D, gl.NEAREST)
    const labelLut = NVCmaps.shownLabelLut(nvimage)?.lut
    if (!labelLut) throw new Error('Label colormap LUT is undefined')
    const texels = labelLutTexels(labelLut)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      texels.width,
      texels.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      texels.data,
    )
  } else {
    setTexParams(gl, gl.TEXTURE_2D, gl.LINEAR)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      256,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      NVCmaps.lutrgba8(nvimage.colormap, nvimage.isColormapInverted),
    )
  }
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, negColormapTexture)
  setTexParams(gl, gl.TEXTURE_2D, gl.LINEAR)
  if (
    !isLabelVol &&
    nvimage.colormapNegative &&
    nvimage.colormapNegative.length > 0
  ) {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      256,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      NVCmaps.lutrgba8(nvimage.colormapNegative, nvimage.isColormapInverted),
    )
  } else {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]),
    )
  }
}

type OrientPassResources = {
  program: WebGLProgram
  uniforms: ReturnType<typeof getUniformLocations>
  vao: WebGLVertexArrayObject
  framebuffer: WebGLFramebuffer
  inputTexture: WebGLTexture
  colormapTexture: WebGLTexture
  negColormapTexture: WebGLTexture
  outputTexture: WebGLTexture
  dimsOut: readonly number[]
  modTexture: WebGLTexture | null
}

function runOrientPass(
  gl: WebGL2RenderingContext,
  res: OrientPassResources,
  nvimage: NVImage,
  mtx: Float32Array,
  overlayOpacity: number,
  mod: ModulationTextureParams | null,
  keepColormapAlpha: boolean,
  outline: boolean,
  isSmooth: boolean,
): void {
  const saved = saveOffscreenState(gl)
  try {
    gl.useProgram(res.program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_3D, res.inputTexture)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, res.colormapTexture)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, res.negColormapTexture)
    gl.bindFramebuffer(gl.FRAMEBUFFER, res.framebuffer)
    gl.viewport(0, 0, res.dimsOut[0], res.dimsOut[1])
    setOffscreenPassState(gl, res.vao)
    const uniforms = res.uniforms
    if (uniforms.intensityVol) gl.uniform1i(uniforms.intensityVol, 0)
    if (uniforms.colormap) gl.uniform1i(uniforms.colormap, 1)
    if (uniforms.colormapNeg) gl.uniform1i(uniforms.colormapNeg, 2)
    const u = buildOrientUniforms(nvimage, overlayOpacity)
    if (uniforms.scl_slope) gl.uniform1f(uniforms.scl_slope, u.slope)
    if (uniforms.scl_inter) gl.uniform1f(uniforms.scl_inter, u.intercept)
    if (uniforms.cal_min) gl.uniform1f(uniforms.cal_min, u.calMin)
    if (uniforms.cal_max) gl.uniform1f(uniforms.cal_max, u.calMax)
    if (uniforms.cal_minNeg) gl.uniform1f(uniforms.cal_minNeg, u.mnNeg)
    if (uniforms.cal_maxNeg) gl.uniform1f(uniforms.cal_maxNeg, u.mxNeg)
    if (uniforms.isAlphaThreshold)
      gl.uniform1i(uniforms.isAlphaThreshold, u.isAlphaThreshold)
    if (uniforms.isColorbarFromZero)
      gl.uniform1i(uniforms.isColorbarFromZero, u.isColorbarFromZero)
    if (uniforms.overlayOpacity)
      gl.uniform1f(uniforms.overlayOpacity, u.overlayOpacity)
    if (uniforms.keepColormapAlpha)
      gl.uniform1i(
        uniforms.keepColormapAlpha,
        keepColormapAlpha || nvimage.isColormapAlphaKept ? 1 : 0,
      )
    if (uniforms.mtx) gl.uniformMatrix4fv(uniforms.mtx, false, mtx)
    if (uniforms.isSmooth) gl.uniform1i(uniforms.isSmooth, isSmooth ? 1 : 0)
    if (uniforms.isLabel) gl.uniform1i(uniforms.isLabel, u.isLabel)
    if (uniforms.labelMin) gl.uniform1f(uniforms.labelMin, u.labelMin)
    if (uniforms.labelWidth) gl.uniform1f(uniforms.labelWidth, u.labelWidth)
    if (uniforms.offTableAlpha)
      gl.uniform1f(uniforms.offTableAlpha, u.offTableAlpha)
    if (uniforms.atlasOutline)
      gl.uniform1f(uniforms.atlasOutline, outline ? u.atlasOutline : 0)
    bindModulation(gl, uniforms, res.modTexture, mod)
    for (let z = 0; z < res.dimsOut[2]; z++) {
      if (uniforms.coordZ)
        gl.uniform1f(uniforms.coordZ, (z + 0.5) / res.dimsOut[2])
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        res.outputTexture,
        0,
        z,
      )
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  } finally {
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_3D, null)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0 + MODULATION_TEXTURE_UNIT)
    gl.bindTexture(gl.TEXTURE_3D, null)
    restoreOffscreenState(gl, saved)
  }
}

function createPassResources(
  gl: WebGL2RenderingContext,
  texConfig: TextureConfig,
  dimsIn: readonly number[],
  dimsOut: readonly number[],
  inputData: ArrayBufferView,
  nvimage: NVImage,
) {
  const programs = getOrCreatePrograms(gl)
  if (texConfig.shaderType === 'rgba')
    programs.rgba ??= linkProgram(
      gl,
      vertShader,
      fragShaderPrefixRGBA + fragShaderBody,
    )
  const program = programs[texConfig.shaderType] as WebGLProgram
  const uniforms = getUniformLocations(gl, program)
  const { vao, vbo } = createUnitQuad(gl)
  const inputTexture = gl.createTexture()
  const colormapTexture = gl.createTexture()
  const negColormapTexture = gl.createTexture()
  const framebuffer = gl.createFramebuffer()
  let outputTexture: WebGLTexture | undefined
  try {
    if (
      !inputTexture ||
      !colormapTexture ||
      !negColormapTexture ||
      !framebuffer
    )
      throw new Error('orientOverlay: failed to create GL resources')
    outputTexture = createRGBATexture(gl, dimsOut)
    initInputTexture(gl, inputTexture, texConfig, dimsIn, inputData)
    uploadColormapTextures(gl, nvimage, colormapTexture, negColormapTexture)
    return {
      program,
      uniforms,
      vao,
      vbo,
      inputTexture,
      colormapTexture,
      negColormapTexture,
      outputTexture,
      framebuffer,
    }
  } catch (err) {
    if (outputTexture) gl.deleteTexture(outputTexture)
    gl.deleteTexture(inputTexture)
    gl.deleteTexture(colormapTexture)
    gl.deleteTexture(negColormapTexture)
    gl.deleteFramebuffer(framebuffer)
    gl.deleteBuffer(vbo)
    gl.deleteVertexArray(vao)
    throw err
  }
}

export function prepareOverlayTextureCache(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
  nvimageTarget: NVImage,
  mtx: Float32Array,
  overlayOpacity = 1,
  existingCache: OverlayTextureCache | null = null,
  mod: ModulationTextureParams | null = null,
  keepColormapAlpha = false,
  isSmooth = false,
): OverlayTextureCache {
  mod = supportedModulation(gl, mod)
  if (!nvimageTarget.dimsRAS) {
    throw new Error('overlay2Texture: nvimageTarget.dimsRAS missing')
  }
  if (!nvimage.img) throw new Error('overlay2Texture: image data missing')
  const dimsIn = [
    nvimage.hdr.dims[1] ?? 0,
    nvimage.hdr.dims[2] ?? 0,
    nvimage.hdr.dims[3] ?? 0,
  ]
  const dimsOut = [
    nvimageTarget.dimsRAS[1] ?? 0,
    nvimageTarget.dimsRAS[2] ?? 0,
    nvimageTarget.dimsRAS[3] ?? 0,
  ]
  const texConfig = getTextureConfig(nvimage.hdr.datatypeCode)
  const frame4D = nvimage.frame4D ?? 0
  const colormapKey = orientColormapKey(nvimage)
  const modKey = mod ? mod.key : ''
  const canReuse =
    existingCache &&
    existingCache.datatypeCode === nvimage.hdr.datatypeCode &&
    existingCache.shaderType === texConfig.shaderType &&
    existingCache.frame4D === frame4D &&
    existingCache.image === nvimage.img &&
    dimensionsMatch(existingCache.dimsIn, dimsIn) &&
    dimensionsMatch(existingCache.dimsOut, dimsOut)
  if (canReuse) {
    if (existingCache.colormapKey !== colormapKey) {
      uploadColormapTextures(
        gl,
        nvimage,
        existingCache.colormapTexture,
        existingCache.negColormapTexture,
      )
      existingCache.colormapKey = colormapKey
    }
    const dataVersion = nvimage._dataVersion ?? 0
    if (existingCache.dataVersion !== dataVersion) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_3D, existingCache.inputTexture)
      writeInputTexture(
        gl,
        texConfig,
        dimsIn,
        prepareFrameData(nvimage, texConfig),
      )
      existingCache.dataVersion = dataVersion
    }
    syncModTexture(gl, existingCache, mod)
    runOrientPass(
      gl,
      existingCache,
      nvimage,
      mtx,
      overlayOpacity,
      mod,
      keepColormapAlpha,
      true,
      isSmooth,
    )
    return existingCache
  }
  destroyOverlayTextureCache(gl, existingCache)
  const res = createPassResources(
    gl,
    texConfig,
    dimsIn,
    dimsOut,
    prepareFrameData(nvimage, texConfig),
    nvimage,
  )
  const cache: OverlayTextureCache = {
    ...res,
    dimsIn,
    dimsOut,
    datatypeCode: nvimage.hdr.datatypeCode,
    frame4D,
    colormapKey,
    image: nvimage.img,
    dataVersion: nvimage._dataVersion ?? 0,
    shaderType: texConfig.shaderType,
    modTexture: mod ? createModTexture(gl, mod) : null,
    modDims: mod ? [...mod.dims] : null,
    modKey,
  }
  runOrientPass(
    gl,
    cache,
    nvimage,
    mtx,
    overlayOpacity,
    mod,
    keepColormapAlpha,
    true,
    isSmooth,
  )
  return cache
}

function runOneShotOrient(
  gl: WebGL2RenderingContext,
  texConfig: TextureConfig,
  dimsIn: readonly number[],
  dimsOut: readonly number[],
  inputData: ArrayBufferView,
  nvimage: NVImage,
  mtx: Float32Array,
  overlayOpacity: number,
  mod: ModulationTextureParams | null,
  modTexture: WebGLTexture | null,
  keepColormapAlpha: boolean,
  outline: boolean,
  isSmooth: boolean,
): WebGLTexture {
  const res = createPassResources(
    gl,
    texConfig,
    dimsIn,
    dimsOut,
    inputData,
    nvimage,
  )
  try {
    runOrientPass(
      gl,
      { ...res, dimsOut, modTexture },
      nvimage,
      mtx,
      overlayOpacity,
      mod,
      keepColormapAlpha,
      outline,
      isSmooth,
    )
    return res.outputTexture
  } catch (err) {
    gl.deleteTexture(res.outputTexture)
    throw err
  } finally {
    gl.deleteTexture(res.inputTexture)
    gl.deleteTexture(res.colormapTexture)
    gl.deleteTexture(res.negColormapTexture)
    gl.deleteBuffer(res.vbo)
    gl.deleteVertexArray(res.vao)
    gl.deleteFramebuffer(res.framebuffer)
  }
}

/**
 * Transform a scalar volume to an RGBA8 3D texture by applying calibration
 * and colormap lookup.
 */
export function overlay2Texture(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
  nvimageTarget: NVImage,
  mtx: Float32Array,
  overlayOpacity = 1,
  outDimsOverride?: readonly number[],
  mod: ModulationTextureParams | null = null,
  sharedModTexture: WebGLTexture | null = null,
  keepColormapAlpha = false,
  isSmooth = false,
): WebGLTexture {
  mod = supportedModulation(gl, mod)
  if (!nvimageTarget.dimsRAS) {
    throw new Error('overlay2Texture: nvimageTarget.dimsRAS missing')
  }
  if (isRgbaDatatype(nvimage.hdr.datatypeCode)) {
    const rgbaMtx = rgbaOverlayMatrix(nvimageTarget, nvimage)
    if (!rgbaMtx) return rgba2Texture(gl, nvimage)
    const { rgbaData, texDims } = prepareRGBAData(nvimage)
    return runOneShotOrient(
      gl,
      RGBA_TEXTURE_CONFIG,
      texDims,
      nvimageTarget.dimsRAS.slice(1, 4),
      rgbaData,
      nvimage,
      rgbaMtx,
      1,
      null,
      null,
      false,
      false,
      false,
    )
  }
  const dimsIn = [
    nvimage.hdr.dims[1] ?? 0,
    nvimage.hdr.dims[2] ?? 0,
    nvimage.hdr.dims[3] ?? 0,
  ]
  const dimsOut = outDimsOverride
    ? [outDimsOverride[0], outDimsOverride[1], outDimsOverride[2]]
    : [
        nvimageTarget.dimsRAS[1] ?? 0,
        nvimageTarget.dimsRAS[2] ?? 0,
        nvimageTarget.dimsRAS[3] ?? 0,
      ]
  const texConfig = getTextureConfig(nvimage.hdr.datatypeCode)
  const inputData = prepareFrameData(nvimage, texConfig)
  const modTexture =
    sharedModTexture ?? (mod ? createModTexture(gl, mod) : null)
  try {
    return runOneShotOrient(
      gl,
      texConfig,
      dimsIn,
      dimsOut,
      inputData,
      nvimage,
      mtx,
      overlayOpacity,
      mod,
      modTexture,
      keepColormapAlpha,
      true,
      isSmooth,
    )
  } finally {
    if (!sharedModTexture && modTexture) gl.deleteTexture(modTexture)
  }
}

/**
 * Build one RGBA8 overlay texture per chunk for a chunked oversized volume.
 * Scalar data only: the renderer skips RGB/RGBA overlays before this.
 */
export function overlay2TextureChunked(
  gl: WebGL2RenderingContext,
  nvimage: NVImage,
  nvimageTarget: NVImage,
  mtx: Float32Array,
  plan: ChunkPlan,
  overlayOpacity = 1,
  mod: ModulationTextureParams | null = null,
  isSmooth = false,
): WebGLTexture[] {
  mod = supportedModulation(gl, mod)
  const out: WebGLTexture[] = []
  if (plan.chunks.length === 0) return out
  if (!nvimageTarget.dimsRAS) {
    throw new Error('overlay2Texture: nvimageTarget.dimsRAS missing')
  }
  const dimsIn = [
    nvimage.hdr.dims[1] ?? 0,
    nvimage.hdr.dims[2] ?? 0,
    nvimage.hdr.dims[3] ?? 0,
  ]
  const texConfig = getTextureConfig(nvimage.hdr.datatypeCode)
  const inputData = prepareFrameData(nvimage, texConfig)
  const sharedModTexture = mod ? createModTexture(gl, mod) : null
  let res: ReturnType<typeof createPassResources> | undefined
  try {
    res = createPassResources(
      gl,
      texConfig,
      dimsIn,
      plan.chunks[0].texDims,
      inputData,
      nvimage,
    )
    for (let i = 0; i < plan.chunks.length; i++) {
      const desc = plan.chunks[i]
      const { scale, offset } = chunkTexBox(plan, desc)
      const outputTexture =
        i === 0 ? res.outputTexture : createRGBATexture(gl, desc.texDims)
      out.push(outputTexture)
      runOrientPass(
        gl,
        {
          ...res,
          outputTexture,
          dimsOut: desc.texDims,
          modTexture: sharedModTexture,
        },
        nvimage,
        chunkOverlayMatrix(mtx, scale, offset),
        overlayOpacity,
        chunkModulationParams(mod, scale, offset),
        false,
        true,
        isSmooth,
      )
    }
  } catch (err) {
    for (const tex of out) gl.deleteTexture(tex)
    throw err
  } finally {
    if (res) {
      gl.deleteTexture(res.inputTexture)
      gl.deleteTexture(res.colormapTexture)
      gl.deleteTexture(res.negColormapTexture)
      gl.deleteBuffer(res.vbo)
      gl.deleteVertexArray(res.vao)
      gl.deleteFramebuffer(res.framebuffer)
    }
    if (sharedModTexture) gl.deleteTexture(sharedModTexture)
  }
  return out
}

/**
 * Orient one pre-extracted chunk of scalar voxels to an RGBA8 3D texture.
 * Outlining is off for chunks so border probes do not draw spurious seams.
 */
export function orientChunkToTexture(
  gl: WebGL2RenderingContext,
  chunkBytes: Uint8Array,
  datatypeCode: number,
  texDims: readonly [number, number, number],
  nvimage: NVImage,
  mod: ModulationTextureParams | null = null,
  modTexture: WebGLTexture | null = null,
): WebGLTexture {
  const texConfig = getTextureConfig(datatypeCode)
  if (texConfig.convertTo) {
    throw new Error(
      `orientChunkToTexture: datatype ${datatypeCode} needs CPU conversion ` +
        'and is not supported for chunked volumes',
    )
  }
  const typedChunk = new texConfig.TypedArray(
    chunkBytes.buffer,
  ) as unknown as ArrayBufferView
  return runOneShotOrient(
    gl,
    texConfig,
    texDims,
    texDims,
    typedChunk,
    nvimage,
    IDENTITY_MTX,
    0,
    mod,
    modTexture,
    false,
    false,
    false,
  )
}

/**
 * Read a 3D RGBA8 texture back to CPU as a Uint8Array.
 * Used for multi-overlay blending where intermediate textures must be combined on CPU.
 */
export function readTexture3D(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  dims: number[],
): Uint8Array {
  const [w, h, d] = dims
  const fbo = gl.createFramebuffer()
  if (!fbo) throw new Error('readTexture3D: failed to create framebuffer')
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  const result = new Uint8Array(w * h * d * 4)
  for (let z = 0; z < d; z++) {
    gl.framebufferTextureLayer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      texture,
      0,
      z,
    )
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, result, z * w * h * 4)
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.deleteFramebuffer(fbo)
  return result
}

const _maskProgramCache = new WeakMap<
  WebGL2RenderingContext,
  {
    program: WebGLProgram
    uBg: WebGLUniformLocation | null
    uSlice: WebGLUniformLocation | null
  }
>()

const MASK_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D uBg;
uniform int uSlice;
out vec4 fragColor;
void main() {
  float a = texelFetch(uBg, ivec3(gl_FragCoord.xy, uSlice), 0).a > 0.0 ? 1.0 : 0.0;
  fragColor = vec4(0.0, 0.0, 0.0, a);
}`

function getOrCreateMaskProgram(gl: WebGL2RenderingContext) {
  let cached = _maskProgramCache.get(gl)
  if (cached) return cached
  const program = linkProgram(gl, FULLSCREEN_TRI_VERT, MASK_FRAG)
  cached = {
    program,
    uBg: gl.getUniformLocation(program, 'uBg'),
    uSlice: gl.getUniformLocation(program, 'uSlice'),
  }
  _maskProgramCache.set(gl, cached)
  return cached
}

/**
 * Mask overlay texture by background volume: zero out overlay alpha wherever
 * the background volume alpha is zero. Modifies the overlay texture in-place
 * on the GPU via multiplicative blending (no CPU readback). `clearsColor` also
 * zeroes its RGB, for a texture drawn without its alpha.
 */
export function maskOverlayByBackground(
  gl: WebGL2RenderingContext,
  volumeTexture: WebGLTexture,
  overlayTexture: WebGLTexture,
  dims: number[],
  clearsColor = false,
): void {
  const [w, h, d] = dims
  const maskProg = getOrCreateMaskProgram(gl)
  const saved = saveOffscreenState(gl)
  gl.activeTexture(gl.TEXTURE0)
  const prevTex3D = gl.getParameter(gl.TEXTURE_BINDING_3D)
  const fbo = gl.createFramebuffer()
  if (!fbo) {
    throw new Error('maskOverlayByBackground: failed to create framebuffer')
  }
  try {
    gl.useProgram(maskProg.program)
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.viewport(0, 0, w, h)
    setOffscreenPassState(gl, null)
    gl.bindTexture(gl.TEXTURE_3D, volumeTexture)
    gl.uniform1i(maskProg.uBg, 0)
    // Multiply the destination by 0 or 1: its alpha, and its RGB if cleared.
    gl.colorMask(clearsColor, clearsColor, clearsColor, true)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.blendFunc(gl.ZERO, gl.SRC_ALPHA)
    for (let z = 0; z < d; z++) {
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        overlayTexture,
        0,
        z,
      )
      gl.uniform1i(maskProg.uSlice, z)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
  } finally {
    gl.colorMask(true, true, true, true)
    gl.bindTexture(gl.TEXTURE_3D, prevTex3D)
    gl.deleteFramebuffer(fbo)
    restoreOffscreenState(gl, saved, true)
  }
}

export function destroy(gl: WebGL2RenderingContext): void {
  // Delete the per-context 1x1x1 placeholder modulation texture (independent of
  // the program cache, so do it before the early return).
  const dummy = _dummyModTexture.get(gl)
  if (dummy) {
    gl.deleteTexture(dummy)
    _dummyModTexture.delete(gl)
  }
  const maskProg = _maskProgramCache.get(gl)
  if (maskProg) {
    gl.deleteProgram(maskProg.program)
    _maskProgramCache.delete(gl)
  }
  // If there is no cache for this context, nothing to do
  const cache = _programCache.get(gl)
  if (!cache) return
  // Delete each cached program (uint, sint, float)
  for (const key of Object.keys(cache) as Array<keyof ShaderPrograms>) {
    const program = cache[key]
    if (program) {
      try {
        gl.deleteProgram(program)
      } catch (err) {
        // swallow errors — deleting already-deleted programs is harmless,
        // but different browsers may throw in edge cases
        log.warn('orientOverlay.destroy: failed to delete program', key, err)
      }
    }
  }
  // Remove reference from WeakMap so GC can collect
  _programCache.delete(gl)
}
