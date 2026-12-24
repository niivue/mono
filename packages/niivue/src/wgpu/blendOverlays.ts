// Multi-overlay GPU blend (WebGPU): blendOverlaysGPU, used by the whole-volume
// overlay pass and the streamed channel-stack fuse. Up to eight overlays take
// one fused pass (blendFused); more accumulate per overlay. Mirrored by
// gl/blendOverlays.ts; same math as the CPU blendOverlayData.
import { OVERLAY_ALPHA_BLEND, OVERLAY_COLOR_BLEND } from '@/NVConstants'
import { SHADER_CONSTANTS } from '@/view/shaderConstants'

// Six f32 per voxel of blend accumulator (see blendAccumShaderCode)
const BLEND_BYTES_PER_VOXEL = 24

function blendBufferBudget(limits: GPUSupportedLimits): number {
  return Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize)
}

/** Largest w = h whose blend accumulator slice (w * h voxels) fits the device. */
export function maxBlendSliceDim(limits: GPUSupportedLimits): number {
  return Math.floor(
    Math.sqrt(blendBufferBudget(limits) / BLEND_BYTES_PER_VOXEL),
  )
}

// Accumulator per voxel: premultiplied colour P.rgb (composited in order for
// colour OVER, a per-component max for colour MAX), alpha sum S, max alpha M and union alpha 1 - prod(1 - a). Same
// math as the CPU blendOverlayData; ALPHA_BLEND / COLOR_BLEND are
// OVERLAY_*_BLEND values. One pass per overlay keeps the order.
const blendAccumShaderCode = `
override COLOR_BLEND: u32 = 0u;
struct Slab { z0: u32, zCount: u32 }
@group(0) @binding(0) var<storage, read_write> accum: array<f32>;
@group(0) @binding(1) var<uniform> slab: Slab;
@group(1) @binding(0) var overlay: texture_3d<f32>;
@group(1) @binding(1) var<uniform> weight: vec2f; // alpha, colour (see colorWeights)

@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let dims = textureDimensions(overlay);
    if (gid.x >= dims.x || gid.y >= dims.y || gid.z >= slab.zCount) { return; }
    let rgba = textureLoad(overlay, vec3i(vec3u(gid.xy, gid.z + slab.z0)), 0);
    let a = rgba.a * weight.x;
    if (a <= 0.0) { return; }
    let c = rgba.rgb * max(a, weight.y);
    let k = (gid.x + gid.y * dims.x + gid.z * dims.x * dims.y) * 6u;
    if (COLOR_BLEND == ${SHADER_CONSTANTS.OVERLAY_COLOR_MAX}u) {
        accum[k] = max(accum[k], c.r);
        accum[k + 1u] = max(accum[k + 1u], c.g);
        accum[k + 2u] = max(accum[k + 2u], c.b);
    } else {
        let keep = select(1.0, 1.0 - a, COLOR_BLEND == ${SHADER_CONSTANTS.OVERLAY_COLOR_OVER}u);
        accum[k] = accum[k] * keep + c.r;
        accum[k + 1u] = accum[k + 1u] * keep + c.g;
        accum[k + 2u] = accum[k + 2u] * keep + c.b;
    }
    accum[k + 3u] += a;
    accum[k + 4u] = max(accum[k + 4u], a);
    let u = accum[k + 5u];
    accum[k + 5u] = u + a - u * a;
}
`

const blendResolveWgsl = `
fn resolveBlend(p: vec3f, sum: f32, m: f32, u: f32) -> vec4f {
    if (sum <= 0.0) { return vec4f(0.0); }
    let a = select(select(m, min(sum, 1.0), ALPHA_BLEND == ${SHADER_CONSTANTS.OVERLAY_ALPHA_ADDITIVE}u), u, ALPHA_BLEND == ${SHADER_CONSTANTS.OVERLAY_ALPHA_UNION}u);
    let norm = select(select(a, sum, COLOR_BLEND == ${SHADER_CONSTANTS.OVERLAY_COLOR_MEAN}u), u, COLOR_BLEND == ${SHADER_CONSTANTS.OVERLAY_COLOR_OVER}u);
    return vec4f(clamp(select(p / norm, p, IS_LINEAR), vec3f(0.0), vec3f(1.0)), a);
}
`

const blendNormShaderCode = `
override ALPHA_BLEND: u32 = 0u;
override IS_LINEAR: bool = false;
override COLOR_BLEND: u32 = 0u;
struct Slab { z0: u32, zCount: u32 }
@group(0) @binding(0) var<storage, read_write> accum: array<f32>;
@group(0) @binding(1) var<uniform> slab: Slab;
@group(1) @binding(0) var output: texture_storage_3d<rgba8unorm, write>;
${blendResolveWgsl}
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let dims = textureDimensions(output);
    if (gid.x >= dims.x || gid.y >= dims.y || gid.z >= slab.zCount) { return; }
    let pos = vec3i(vec3u(gid.xy, gid.z + slab.z0));
    let k = (gid.x + gid.y * dims.x + gid.z * dims.x * dims.y) * 6u;
    textureStore(
      output,
      pos,
      resolveBlend(vec3f(accum[k], accum[k + 1u], accum[k + 2u]), accum[k + 3u], accum[k + 4u], accum[k + 5u]),
    );
}
`

// Per device: shared layouts and shader modules, plus the accum pipelines
// keyed by colorBlend (the only override the accum shader reads) and the norm
// and fused pipelines by alphaBlend * 4 + colorBlend, plus 16 when linear.
// The norm pass reuses the accum layout.
type BlendDeviceCache = {
  layoutAccum: GPUBindGroupLayout
  layoutOverlay: GPUBindGroupLayout
  layoutOutput: GPUBindGroupLayout
  layoutFused: GPUBindGroupLayout
  accumModule: GPUShaderModule
  normModule: GPUShaderModule
  fusedModule: GPUShaderModule
  accumPipelines: Map<number, GPUComputePipeline>
  normPipelines: Map<number, GPUComputePipeline>
  fusedPipelines: Map<number, GPUComputePipeline>
}
const _blendCache = new WeakMap<GPUDevice, BlendDeviceCache>()

/**
 * Unknown values fall back to MAX / ADDITIVE as in the CPU path; this also
 * keeps override constants valid u32s and the pipeline caches bounded (four
 * accum, 24 norm and 24 fused pipelines).
 */
function blendModes(alphaBlend: number, colorBlend: number): [number, number] {
  if (
    alphaBlend !== OVERLAY_ALPHA_BLEND.ADDITIVE &&
    alphaBlend !== OVERLAY_ALPHA_BLEND.UNION
  )
    alphaBlend = OVERLAY_ALPHA_BLEND.MAX
  if (
    colorBlend !== OVERLAY_COLOR_BLEND.MEAN &&
    colorBlend !== OVERLAY_COLOR_BLEND.OVER &&
    colorBlend !== OVERLAY_COLOR_BLEND.MAX
  )
    colorBlend = OVERLAY_COLOR_BLEND.ADDITIVE
  return [alphaBlend, colorBlend]
}

function deviceCache(device: GPUDevice): BlendDeviceCache {
  let dev = _blendCache.get(device)
  if (!dev) {
    const visibility = GPUShaderStage.COMPUTE
    dev = {
      layoutAccum: device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility, buffer: { type: 'storage' } },
          { binding: 1, visibility, buffer: { type: 'uniform' } },
        ],
      }),
      layoutOverlay: device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility,
            texture: { sampleType: 'float', viewDimension: '3d' },
          },
          { binding: 1, visibility, buffer: { type: 'uniform' } },
        ],
      }),
      layoutOutput: device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility,
            storageTexture: { format: 'rgba8unorm', viewDimension: '3d' },
          },
        ],
      }),
      layoutFused: device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility,
            storageTexture: { format: 'rgba8unorm', viewDimension: '3d' },
          },
          { binding: 1, visibility, buffer: { type: 'uniform' } },
          ...Array.from({ length: FUSED_MAX }, (_, k) => ({
            binding: k + 2,
            visibility,
            texture: {
              sampleType: 'float' as const,
              viewDimension: '3d' as const,
            },
          })),
        ],
      }),
      accumModule: device.createShaderModule({ code: blendAccumShaderCode }),
      normModule: device.createShaderModule({ code: blendNormShaderCode }),
      fusedModule: device.createShaderModule({ code: blendFusedShaderCode }),
      accumPipelines: new Map(),
      normPipelines: new Map(),
      fusedPipelines: new Map(),
    }
    _blendCache.set(device, dev)
  }
  return dev
}

/** Accumulate and normalise pipelines for modes already passed through blendModes. */
function ensureBlendPipelines(
  device: GPUDevice,
  alphaBlend: number,
  colorBlend: number,
  isLinear: boolean,
): BlendDeviceCache & {
  accumPipeline: GPUComputePipeline
  normPipeline: GPUComputePipeline
} {
  const dev = deviceCache(device)
  let accumPipeline = dev.accumPipelines.get(colorBlend)
  if (!accumPipeline) {
    accumPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({
        bindGroupLayouts: [dev.layoutAccum, dev.layoutOverlay],
      }),
      compute: {
        module: dev.accumModule,
        entryPoint: 'main',
        constants: { COLOR_BLEND: colorBlend },
      },
    })
    dev.accumPipelines.set(colorBlend, accumPipeline)
  }
  const normKey = alphaBlend * 4 + colorBlend + (isLinear ? 16 : 0)
  let normPipeline = dev.normPipelines.get(normKey)
  if (!normPipeline) {
    normPipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({
        bindGroupLayouts: [dev.layoutAccum, dev.layoutOutput],
      }),
      compute: {
        module: dev.normModule,
        entryPoint: 'main',
        constants: {
          ALPHA_BLEND: alphaBlend,
          COLOR_BLEND: colorBlend,
          IS_LINEAR: isLinear ? 1 : 0,
        },
      },
    })
    dev.normPipelines.set(normKey, normPipeline)
  }
  return { ...dev, accumPipeline, normPipeline }
}

/** Overlays a single fused pass reads (half the 16-texture default limit). */
const FUSED_MAX = 8

// Up to FUSED_MAX overlays in one pass: the accumulator lives in registers,
// so there is no per-voxel storage buffer to allocate, clear and stream
// through once per overlay. Same math as the accum + norm passes. WGSL cannot
// index a texture list at runtime, hence the unrolled loads.
const blendFusedShaderCode = `
override ALPHA_BLEND: u32 = 0u;
override IS_LINEAR: bool = false;
override COLOR_BLEND: u32 = 0u;
struct Params { w: array<vec4f, 2>, cw: array<vec4f, 2>, count: u32 }
@group(0) @binding(0) var output: texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(1) var<uniform> p: Params;
${Array.from({ length: FUSED_MAX }, (_, k) => `@group(0) @binding(${k + 2}) var o${k}: texture_3d<f32>;`).join('\n')}
var<private> P: vec3f;
var<private> S: vec3f; // alpha sum, max, union
${blendResolveWgsl}
fn add(c: vec4f, w: f32, cw: f32) {
    let a = c.a * w;
    if (a <= 0.0) { return; }
    let rgb = c.rgb * max(a, cw);
    if (COLOR_BLEND == ${SHADER_CONSTANTS.OVERLAY_COLOR_MAX}u) {
        P = max(P, rgb);
    } else {
        P = P * select(1.0, 1.0 - a, COLOR_BLEND == ${SHADER_CONSTANTS.OVERLAY_COLOR_OVER}u) + rgb;
    }
    S = vec3f(S.x + a, max(S.y, a), S.z + a - S.z * a);
}
@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
    let dims = textureDimensions(output);
    if (any(gid >= dims)) { return; }
    let v = vec3i(gid);
    P = vec3f(0.0);
    S = vec3f(0.0);
${Array.from({ length: FUSED_MAX }, (_, k) => `    if (p.count > ${k}u) { add(textureLoad(o${k}, v, 0), p.w[${k >> 2}][${k & 3}], p.cw[${k >> 2}][${k & 3}]); }`).join('\n')}
    textureStore(output, v, resolveBlend(P, S.x, S.y, S.z));
}
`

function blendFused(
  device: GPUDevice,
  overlayTextures: GPUTexture[],
  dimsOut: number[],
  alphaBlend: number,
  colorBlend: number,
  weights: readonly number[],
  colorWeights?: readonly number[],
): GPUTexture {
  const dev = deviceCache(device)
  const isLinear = !!colorWeights
  const key = alphaBlend * 4 + colorBlend + (isLinear ? 16 : 0)
  let pipeline = dev.fusedPipelines.get(key)
  if (!pipeline) {
    pipeline = device.createComputePipeline({
      layout: device.createPipelineLayout({
        bindGroupLayouts: [dev.layoutFused],
      }),
      compute: {
        module: dev.fusedModule,
        entryPoint: 'main',
        constants: {
          ALPHA_BLEND: alphaBlend,
          COLOR_BLEND: colorBlend,
          IS_LINEAR: isLinear ? 1 : 0,
        },
      },
    })
    dev.fusedPipelines.set(key, pipeline)
  }
  const outputTex = device.createTexture({
    size: dimsOut,
    format: 'rgba8unorm',
    dimension: '3d',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.COPY_SRC,
  })
  const params = new ArrayBuffer(80)
  new Float32Array(params, 0, FUSED_MAX)
    .fill(1)
    .set(weights.slice(0, FUSED_MAX))
  new Float32Array(params, 32, FUSED_MAX).set(
    (colorWeights ?? []).slice(0, FUSED_MAX),
  )
  new Uint32Array(params, 64, 1)[0] = overlayTextures.length
  const paramBuffer = device.createBuffer({
    size: params.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(paramBuffer, 0, params)
  const bindGroup = device.createBindGroup({
    layout: dev.layoutFused,
    entries: [
      { binding: 0, resource: outputTex.createView() },
      { binding: 1, resource: { buffer: paramBuffer } },
      // Unused slots repeat the first overlay; `count` skips them.
      ...Array.from({ length: FUSED_MAX }, (_, k) => ({
        binding: k + 2,
        resource: (overlayTextures[k] ?? overlayTextures[0]).createView(),
      })),
    ],
  })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, bindGroup)
  pass.dispatchWorkgroups(
    Math.ceil(dimsOut[0] / 8),
    Math.ceil(dimsOut[1] / 8),
    Math.ceil(dimsOut[2] / 4),
  )
  pass.end()
  device.queue.submit([encoder.finish()])
  paramBuffer.destroy()
  return outputTex
}

/**
 * Blend multiple pre-colormapped RGBA8 overlay textures into one on the GPU.
 * Same formulas as CPU blendOverlayData (see there); only colour OVER depends
 * on overlay order. Each overlay's alpha is scaled by its `weights` entry
 * (default 1); `colorWeights` as there.
 * Eliminates the GPU→CPU readback stall of the legacy path.
 */
export async function blendOverlaysGPU(
  device: GPUDevice,
  overlayTextures: GPUTexture[],
  dimsOut: number[],
  alphaBlend: number,
  colorBlend: number,
  weights: readonly number[] = [],
  colorWeights?: readonly number[],
): Promise<GPUTexture> {
  ;[alphaBlend, colorBlend] = blendModes(alphaBlend, colorBlend)
  if (overlayTextures.length <= FUSED_MAX)
    return blendFused(
      device,
      overlayTextures,
      dimsOut,
      alphaBlend,
      colorBlend,
      weights,
      colorWeights,
    )
  const [w, h, d] = dimsOut
  const cache = ensureBlendPipelines(
    device,
    alphaBlend,
    colorBlend,
    !!colorWeights,
  )
  const outputTex = device.createTexture({
    size: dimsOut,
    format: 'rgba8unorm',
    dimension: '3d',
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.COPY_SRC,
  })
  const outputBG = device.createBindGroup({
    layout: cache.layoutOutput,
    entries: [{ binding: 0, resource: outputTex.createView() }],
  })
  // One weight per overlay, each at its own uniform-offset-aligned slot.
  const stride = device.limits.minUniformBufferOffsetAlignment
  const weightBuffer = device.createBuffer({
    size: stride * Math.max(1, overlayTextures.length),
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const weightData = new Float32Array((stride / 4) * overlayTextures.length)
  overlayTextures.forEach((_t, k) => {
    weightData[(k * stride) / 4] = weights[k] ?? 1
    weightData[(k * stride) / 4 + 1] = colorWeights?.[k] ?? 0
  })
  device.queue.writeBuffer(weightBuffer, 0, weightData)
  const overlayBGs = overlayTextures.map((tex, k) =>
    device.createBindGroup({
      layout: cache.layoutOverlay,
      entries: [
        { binding: 0, resource: tex.createView() },
        {
          binding: 1,
          resource: { buffer: weightBuffer, offset: k * stride, size: 16 },
        },
      ],
    }),
  )
  // Blend in z-slabs sized to the device buffer limits; typical volumes and
  // chunks are one slab. NVViewGPU caps the chunk threshold at
  // maxBlendSliceDim so one slice fits for plans it builds; caller-supplied
  // chunk plans are not capped, hence the floor of one slice.
  const sliceBytes = w * h * BLEND_BYTES_PER_VOXEL
  const budget = blendBufferBudget(device.limits)
  const slabDepth = Math.max(1, Math.min(d, Math.floor(budget / sliceBytes)))
  // Zero-initialized by the WebGPU spec; cleared again before later slabs
  const accumBuffer = device.createBuffer({
    size: sliceBytes * slabDepth,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const slabBuffer = device.createBuffer({
    size: 8,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const accumBG = device.createBindGroup({
    layout: cache.layoutAccum,
    entries: [
      { binding: 0, resource: { buffer: accumBuffer } },
      { binding: 1, resource: { buffer: slabBuffer } },
    ],
  })
  const nx = Math.ceil(w / 8)
  const ny = Math.ceil(h / 8)
  for (let z0 = 0; z0 < d; z0 += slabDepth) {
    const zCount = Math.min(slabDepth, d - z0)
    const nz = Math.ceil(zCount / 4)
    // One submit per slab: queue order lands this write before its passes
    device.queue.writeBuffer(slabBuffer, 0, new Uint32Array([z0, zCount]))
    const encoder = device.createCommandEncoder()
    if (z0 > 0) encoder.clearBuffer(accumBuffer)
    // One compute pass per overlay so inter-pass barriers guarantee read-after-write ordering
    for (const overlayBG of overlayBGs) {
      const pass = encoder.beginComputePass()
      pass.setPipeline(cache.accumPipeline)
      pass.setBindGroup(0, accumBG)
      pass.setBindGroup(1, overlayBG)
      pass.dispatchWorkgroups(nx, ny, nz)
      pass.end()
    }
    const normPass = encoder.beginComputePass()
    normPass.setPipeline(cache.normPipeline)
    normPass.setBindGroup(0, accumBG)
    normPass.setBindGroup(1, outputBG)
    normPass.dispatchWorkgroups(nx, ny, nz)
    normPass.end()
    device.queue.submit([encoder.finish()])
  }
  // Only read by GPU commands already submitted above; destroy is safe after
  // submit since the GPU retains internal references
  accumBuffer.destroy()
  slabBuffer.destroy()
  weightBuffer.destroy()
  return outputTex
}

/** Forget this device's blend pipelines (orient.ts destroy calls it). */
export function destroyBlend(device: GPUDevice): void {
  _blendCache.delete(device)
}
