/**
 * GLSL of VOLUME_RENDER_MODE.CINEMATIC (gl/cinematic.ts), ported statement for
 * statement from wgpu/cinematic*.wgsl. Compute passes become fragment passes:
 * the 3D prep passes draw one fullscreen triangle per output layer, the march
 * one per tile. Uniform blocks use the std140 layouts packed by
 * view/NVCinematic.ts (the same layouts as the WGSL structs).
 */

import { SHADER_CONSTANTS } from '@/view/shaderConstants'
import { FULLSCREEN_TRI_VERT } from './glUtil'
import { paqdEaseAlphaGlsl } from './volumeShaderLib'

const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
precision highp sampler3D;
precision highp usampler3D;
`

/** Fullscreen triangle; prep passes and the march cover their viewport. */
export const cinematicVertexShader = FULLSCREEN_TRI_VERT

// wgpu/cinematicCommon.wgsl. Prepended to the march and extinction passes so
// primary rays and shadows classify identically. tf = (huMin, huMax, gMax
// HU/mm, refStep mm).
const common = `${header}
uniform sampler2D matTable;

vec2 tfUV(float hu, float g, vec4 tf) {
  float x = clamp((hu - tf.x) / (tf.y - tf.x), 0.0, 1.0);
  float y = sqrt(clamp(g / tf.z, 0.0, 1.0));
  return vec2(x * (${SHADER_CONSTANTS.CINEMATIC_TF_WIDTH - 1}.0 / ${SHADER_CONSTANTS.CINEMATIC_TF_WIDTH}.0) + (0.5 / ${SHADER_CONSTANTS.CINEMATIC_TF_WIDTH}.0), y * (${SHADER_CONSTANTS.CINEMATIC_TF_HEIGHT - 1}.0 / ${SHADER_CONSTANTS.CINEMATIC_TF_HEIGHT}.0) + (0.5 / ${SHADER_CONSTANTS.CINEMATIC_TF_HEIGHT}.0));
}

const uint HIDDEN_LABEL = ${SHADER_CONSTANTS.CINEMATIC_HIDDEN_LABEL}u;

vec4 material(uint i) {
  return texelFetch(matTable, ivec2(int(i), 0), 0);
}

float labelAlpha(uint id, float hu) {
  if (id == HIDDEN_LABEL) { return 0.0; }
  vec4 ramp = material(2u * id + 1u);
  return material(2u * id).a * smoothstep(ramp.x, ramp.y, hu);
}

float classifyAlpha(uint id, float tfA, float hu, vec4 info) {
  if (info.x < 0.5) { return tfA; }
  if (id == 0u) { return tfA * info.y; }
  if (info.z > 0.0) { return tfA * material(2u * id).a; }
  return labelAlpha(id, hu);
}

float extinction(float a, float refStep) {
  return -log(1.0 - min(a, ${SHADER_CONSTANTS.CINEMATIC_EXTINCTION_CLAMP})) / refStep;
}
`

/** wgpu/cinematicGradient.wgsl: 3D Sobel of HU (.xyz) + packed HU (.w) into layer \`layer\`. */
export const cinematicGradientShader = `${header}
uniform sampler3D huTex;
uniform int layer;
out vec4 outColor;

float hu(ivec3 p, ivec3 dims) {
  return texelFetch(huTex, clamp(p, ivec3(0), dims - 1), 0).r;
}

void main() {
  ivec3 dims = textureSize(huTex, 0);
  ivec3 p = ivec3(ivec2(gl_FragCoord.xy), layer);
  vec3 g = vec3(0.0);
  for (int k = -1; k <= 1; k++) {
    for (int j = -1; j <= 1; j++) {
      float w = float((2 - abs(j)) * (2 - abs(k)));
      g.x += w * (hu(p + ivec3(1, j, k), dims) - hu(p + ivec3(-1, j, k), dims));
      g.y += w * (hu(p + ivec3(j, 1, k), dims) - hu(p + ivec3(j, -1, k), dims));
      g.z += w * (hu(p + ivec3(j, k, 1), dims) - hu(p + ivec3(j, k, -1), dims));
    }
  }
  outColor = vec4(g / 32.0, hu(p, dims));
}`

/** wgpu/cinematicExtinction.wgsl: half-resolution extinction (.r) and conservative occupancy (.g), level 0. */
export const cinematicExtinctionShader = `${common}
layout(std140) uniform ExtParams {
  mat4 gradToMM;
  vec4 tf;
  vec4 labelInfo;
} E;
uniform usampler2D tfPrefix;
uniform sampler3D gradTex;
uniform sampler2D tfColor;
uniform usampler3D matTex;
uniform int layer;
out vec4 outColor;

void main() {
  ivec3 q = ivec3(ivec2(gl_FragCoord.xy), layer);
  ivec3 dims = textureSize(gradTex, 0);
  mat3 toMM = mat3(E.gradToMM);
  bool isLabelOn = E.labelInfo.x > 0.5;
  float sigma = 0.0;
  float minHU = 1e30;
  float maxHU = -1e30;
  bool hasUnlabeled = false;
  bool hasLabel = false;
  float minRampLo = 1e30;
  for (int dz = -1; dz <= 2; dz++) {
    for (int dy = -1; dy <= 2; dy++) {
      for (int dx = -1; dx <= 2; dx++) {
        ivec3 p = clamp(2 * q + ivec3(dx, dy, dz), ivec3(0), dims - 1);
        vec4 gh = texelFetch(gradTex, p, 0);
        float hu = gh.w;
        minHU = min(minHU, hu);
        maxHU = max(maxHU, hu);
        uint id = 0u;
        if (isLabelOn) {
          id = texelFetch(matTex, p, 0).r;
          if (id == 0u) {
            hasUnlabeled = true;
          } else if (id != HIDDEN_LABEL && material(2u * id).a > 0.0) {
            hasLabel = true;
            if (E.labelInfo.z <= 0.0) {
              minRampLo = min(minRampLo, material(2u * id + 1u).x);
            }
          }
        }
        if (dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1 && dz >= 0 && dz <= 1) {
          float g = length(toMM * gh.xyz);
          float a = textureLod(tfColor, tfUV(hu, g, E.tf), 0.0).a;
          a = classifyAlpha(id, a, hu, E.labelInfo);
          sigma += extinction(a, E.tf.w);
        }
      }
    }
  }
  float span = E.tf.y - E.tf.x;
  float invSpan = abs(span) < 1e-12 ? 0.0 : 1.0 / span;
  float t0 = clamp((minHU - E.tf.x) * invSpan, 0.0, 1.0);
  float t1 = clamp((maxHU - E.tf.x) * invSpan, 0.0, 1.0);
  int lo = clamp(int(floor(min(t0, t1) * 255.0)), 0, 255);
  int hi = clamp(int(ceil(max(t0, t1) * 255.0)), 0, 255);
  uint pHi = texelFetch(tfPrefix, ivec2(hi, 0), 0).r;
  uint pLo = lo > 0 ? texelFetch(tfPrefix, ivec2(lo - 1, 0), 0).r : 0u;
  bool hasTF = pHi > pLo;
  bool occ = isLabelOn
    ? (sigma > 0.0 ||
        (E.labelInfo.y > 0.0 && hasUnlabeled && hasTF) ||
        (hasLabel && (E.labelInfo.z > 0.0 ? hasTF : maxHU >= minRampLo)))
    : (sigma > 0.0 || hasTF);
  outColor = vec4(sigma * 0.125, occ ? 1.0 : 0.0, 0.0, 0.0);
}`

/**
 * wgpu/cinematicDownsample.wgsl: one mip level (.r mean extinction, .g max
 * occupancy). The caller restricts \`src\` to the previous level (base = max
 * level), so level 0 here is that level and sampling it while rendering the
 * next is not a feedback loop.
 */
export const cinematicDownsampleShader = `${header}
uniform sampler3D src;
uniform int layer;
out vec4 outColor;

void main() {
  ivec3 q = ivec3(ivec2(gl_FragCoord.xy), layer);
  ivec3 srcDims = textureSize(src, 0);
  ivec3 last = srcDims - 1;
  ivec3 taps = ivec3(2) + (srcDims & ivec3(1));
  float sum = 0.0;
  float occ = 0.0;
  for (int z = 0; z < taps.z; z++) {
    for (int y = 0; y < taps.y; y++) {
      for (int x = 0; x < taps.x; x++) {
        vec2 s = texelFetch(src, min(2 * q + ivec3(x, y, z), last), 0).rg;
        sum += s.r;
        occ = max(occ, s.g);
      }
    }
  }
  outColor = vec4(sum / float(taps.x * taps.y * taps.z), occ, 0.0, 0.0);
}`

/**
 * wgpu/cinematic.wgsl: one progressive frame of one tile, specialized by
 * `lightMode` (0 = exact, 1 = unbiased stochastic, 2 = 2-layer deferred) so
 * unused lighting accumulators are dead-code-eliminated for register occupancy.
 */
export function cinematicMarchShaderForMode(lightMode: 0 | 1 | 2): string {
  return `${common}
const int LIGHT_MODE = ${lightMode};
layout(std140) uniform Params {
  mat4 mm2frac;
  mat4 gradToMM;
  mat4 invMVP;
  vec4 view;
  vec4 light;
  vec4 tf;
  vec4 march;
  vec4 ao;
  vec4 ext;
  vec4 clip[6];
  vec4 clipN[6];
  vec4 clipInfo;
  vec4 labelInfo;
  vec4 overlayInfo;
  vec4 lighting;
  vec4 clipColor;
  vec4 paqd;
} P;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
uniform sampler3D gradTex;
uniform sampler2D tfColor;
uniform sampler2D tfMat;
uniform sampler3D extTex;
uniform sampler3D overlayTex;
uniform sampler3D paqdTex;
uniform sampler2D paqdLut;
uniform usampler3D matTex;
layout(location = 0) out vec4 accumOut;
layout(location = 1) out float depthOut;

uint rng;

uint pcg(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

float u01(uint v) {
  // 24 bits, exact in float, so the result stays below 1 (see cinematic.wgsl).
  return float(v >> 8u) * (1.0 / 16777216.0);
}

float rand() {
  rng = pcg(rng);
  return u01(rng);
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Extra extinction per mm that makes a cut face solid. A colormap without an
// edge alpha E is translucent, so the face would show the noisy normals of
// the tissue behind it. The ramp leaves near-empty voxels (partial volume, air
// noise) alone: solid, they would draw a dark film and halo on the cut plane.
float cutExtinction(float a) {
  return smoothstep(0.1, 0.5, a * P.lighting.z) * P.lighting.w / P.tf.w;
}

bool isVisible(vec3 p) {
  int count = int(P.clipInfo.x);
  if (count == 0) { return true; }
  bool inAll = true;
  for (int i = 0; i < count; i++) {
    inAll = inAll && (dot(P.clip[i].xyz, p) - P.clip[i].w >= 0.0);
  }
  return inAll != (P.clipInfo.y > 0.5);
}

float coneTransmittance(
  vec3 pf,
  vec3 df,
  float tanHalf,
  float maxMM,
  bool hasClip,
  float jitter,
  float k,
  float tauLimit
) {
  vec3 safeDf = vec3(
    abs(df.x) < 1e-9 ? 1e-9 : df.x,
    abs(df.y) < 1e-9 ? 1e-9 : df.y,
    abs(df.z) < 1e-9 ? 1e-9 : df.z
  );
  vec3 invDf = 1.0 / safeDf;
  vec3 ta = (vec3(0.0) - pf) * invDf;
  vec3 tb = (vec3(1.0) - pf) * invDf;
  float tEnter = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), min(ta.z, tb.z));
  float tEnd = min(maxMM, min(min(max(ta.x, tb.x), max(ta.y, tb.y)), max(ta.z, tb.z)));
  float base = P.ext.x;
  float t = base * (0.5 + 0.5 * jitter);
  // Negated range check also rejects NaN (e.g. zero-gradient drawn labels in air).
  if (!(t >= tEnter && t <= tEnd)) { return 1.0; }
  float cLo = -1e30;
  float cHi = 1e30;
  bool isCutaway = P.clipInfo.y > 0.5;
  float tLimit = tEnd;
  if (hasClip) {
    int count = int(P.clipInfo.x);
    for (int i = 0; i < count; i++) {
      float f0 = dot(P.clip[i].xyz, pf) - P.clip[i].w;
      float fd = dot(P.clip[i].xyz, df);
      if (abs(fd) < 1e-8) {
        if (f0 < 0.0) { cHi = -1e30; }
        continue;
      }
      float tc = -f0 / fd;
      if (fd > 0.0) { cLo = max(cLo, tc); } else { cHi = min(cHi, tc); }
    }
    if (!isCutaway) {
      t = max(t, cLo);
      tLimit = min(tEnd, cHi);
      if (t > tLimit) { return 1.0; }
    }
  }
  float twoTan = 2.0 * tanHalf;
  float nearEnd = min(tLimit, base / max(twoTan, 1e-6));
  float dtNear = k * base;
  float tau = 0.0;
  for (int i = 0; i < 128; i++) {
    if (t > nearEnd) { break; }
    if (!hasClip || !isCutaway || t < cLo || t >= cHi) {
      tau += textureLod(extTex, pf + df * t, 0.0).r * dtNear;
      if (tau > tauLimit) { return exp(-tau); }
    }
    t += dtNear;
  }
  if (t <= tLimit) {
    float ratio = 1.0 + k * twoTan;
    float dLod = log2(ratio);
    float lod = max(0.0, log2(twoTan * t / base));
    for (int i = 0; i < 64; i++) {
      if (t > tLimit) { break; }
      float dt = k * twoTan * t;
      if (!hasClip || !isCutaway || t < cLo || t >= cHi) {
        tau += textureLod(extTex, pf + df * t, lod).r * dt;
        if (tau > tauLimit) { return exp(-tau); }
      }
      t *= ratio;
      lod += dLod;
    }
  }
  return exp(-tau);
}

uint materialId(vec3 pf, ivec3 dims, uint matSeed, uint stepIdx) {
  uint h = pcg(matSeed ^ stepIdx);
  vec3 jitter = vec3(float(h & 1023u), float((h >> 10u) & 1023u), float((h >> 20u) & 1023u)) * (1.0 / 1024.0) - 0.5;
  ivec3 v = clamp(ivec3(floor(pf * vec3(dims) + jitter)), ivec3(0), dims - 1);
  return texelFetch(matTex, v, 0).r;
}

mat3 orthoBasis(vec3 n) {
  vec3 a = abs(n.x) > 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 t = normalize(cross(a, n));
  return mat3(t, cross(n, t), n);
}

vec3 sampleCosineHemisphere(vec3 n, vec2 u) {
  float r = sqrt(u.x);
  float phi = 6.2831853 * u.y;
  return orthoBasis(n) * vec3(r * cos(phi), r * sin(phi), sqrt(max(1.0 - r * r, 0.0)));
}

vec3 srgbToLinear(vec3 c) {
  return pow(c, vec3(2.2));
}

// Light lost to shadow and occlusion at one sample, where lit = A * AO +
// B * shadow. B is 0 on a cut face, which takes AO only.
vec3 secondaryLoss(vec3 lift, vec3 n, vec3 A, vec3 B, vec3 lightDF, bool hasClip) {
  float shadow = 1.0;
  if (P.march.z > 0.0 && any(greaterThan(B, vec3(0.0)))) {
    shadow = mix(1.0, coneTransmittance(lift, lightDF, P.light.w, 1e5, hasClip, rand(), 0.5, 6.0), P.march.z);
  }
  float occl = 1.0;
  if (P.ao.x > 0.0) {
    vec3 aoDir = sampleCosineHemisphere(n, vec2(rand(), rand()));
    vec3 aoDF = (P.mm2frac * vec4(aoDir, 0.0)).xyz;
    occl = mix(1.0, coneTransmittance(lift, aoDF, P.ext.w, P.ao.y, hasClip, rand(), 0.5, 6.0), P.ao.x);
  }
  return A * (1.0 - occl) + B * (1.0 - shadow);
}

${paqdEaseAlphaGlsl}
vec4 samplePaqd(vec3 p) {
  vec3 dims = vec3(textureSize(paqdTex, 0));
  vec4 raw = texelFetch(paqdTex, ivec3(clamp(p * dims, vec3(0.0), dims - 1.0)), 0);
  vec3 c1 = texelFetch(paqdLut, ivec2(int(round(raw.r * 255.0)), 0), 0).rgb;
  vec3 c2 = texelFetch(paqdLut, ivec2(int(round(raw.g * 255.0)), 0), 0).rgb;
  return vec4(mix(c1, c2, raw.a / max(raw.b + raw.a, 0.004)), paqdEaseAlpha(raw.b, P.paqd));
}

vec4 sampleLayer(bool isPaqd, vec3 p) {
  if (isPaqd) { return samplePaqd(p); }
  return textureLod(overlayTex, p, 0.0);
}

struct LayerRay {
  vec3 ro;
  vec3 df;
  float start;
  float far;
  float stepMM;
  float depthPerMM;
};

void marchLayer(bool isPaqd, LayerRay r, inout vec4 acc, inout float depth) {
  ivec3 dims = isPaqd ? textureSize(paqdTex, 0) : textureSize(overlayTex, 0);
  float voxels = r.stepMM * length(r.df * vec3(dims));
  float t = r.start;
  float fastStep = 1.9 * r.stepMM;
  // Not for PAQD: its nearest sampling lets this stride miss a one-voxel region.
  for (int i = 0; !isPaqd && i < 8192 && t < r.far; i++) {
    vec3 p = r.ro + r.df * t;
    if ((P.overlayInfo.y < 0.5 || isVisible(p)) && sampleLayer(isPaqd, p).a >= 0.01) { break; }
    t += fastStep;
  }
  t = r.start + max(0.0, floor((t - fastStep - r.start) / r.stepMM)) * r.stepMM;
  // As in the classic renderer, PAQD ignores gamma and the correction flag.
  bool isCorrected = isPaqd || P.overlayInfo.w > 0.5;
  vec3 gamma = vec3(isPaqd ? 1.0 : P.overlayInfo.z);
  vec4 layer = vec4(0.0);
  float first = 1e30;
  float farthest = 0.0;
  for (int i = 0; i < 8192 && t < r.far; i++) {
    vec3 p = r.ro + r.df * t;
    if (P.overlayInfo.y < 0.5 || isVisible(p)) {
      vec4 c = sampleLayer(isPaqd, p);
      if (c.a >= 0.01) {
        first = min(first, t);
        farthest = t;
        float a = isCorrected ? 1.0 - pow(1.0 - min(c.a, 0.9999), voxels) : c.a;
        vec3 rgb = srgbToLinear(pow(c.rgb, gamma));
        layer += (1.0 - layer.a) * vec4(rgb * a, a);
        if (layer.a > 0.995) { break; }
      }
    }
    t += r.stepMM;
  }
  if (layer.a > 0.001) {
    float amount = layer.a;
    float behind = max(0.0, farthest - depth / r.depthPerMM) * length(r.df);
    if (acc.a <= 0.0) { amount = 1.0; }
    else { amount *= 1.0 - acc.a * pow(min(behind / 0.5, 1.0), 0.3); }
    acc = vec4(mix(acc.rgb, layer.rgb, amount), max(acc.a, layer.a));
    depth = min(depth, first * r.depthPerMM);
  }
}

void main() {
  vec2 res = P.view.xy;
  uvec2 gid = uvec2(gl_FragCoord.xy);
  uint frame = uint(P.march.y);
  bool isStochastic = LIGHT_MODE == 1;
  bool isDeferred = LIGHT_MODE == 2;
  rng = pcg(gid.x + pcg(gid.y + pcg(frame)));
  uint matSeed = pcg(rng ^ 0x9e3779b9u);

  float bn0 = ign(vec2(gid));
  float bn1 = ign(vec2(gid) + vec2(17.0, 31.0));
  vec2 r2f = vec2(u01(frame * 3242174889u), u01(frame * 2447445413u));
  float phi1f = u01(frame * 2654435769u);
  vec2 jitter = isDeferred ? fract(vec2(bn0, bn1) + r2f) : vec2(rand(), rand());
  // gl_FragCoord is bottom-up, so unlike WGSL there is no y flip.
  vec2 ndc = ((vec2(gid) + jitter) / res) * 2.0 - 1.0;
  // Unproject GL's NDC depth range (-1..1), whatever the projection's own
  // convention: t / |far - near| is then the window depth gl_FragDepth takes.
  vec4 nearW = P.invMVP * vec4(ndc, -1.0, 1.0);
  vec4 farW = P.invMVP * vec4(ndc, 1.0, 1.0);
  vec3 origin = nearW.xyz / nearW.w;
  vec3 farMM = farW.xyz / farW.w;
  vec3 dir = normalize(farMM - origin);
  float depthPerMM = 1.0 / max(length(farMM - origin), 1e-6);
  float depth = 1.0;

  vec3 ro = (P.mm2frac * vec4(origin, 1.0)).xyz;
  vec3 df = (P.mm2frac * vec4(dir, 0.0)).xyz;
  vec3 inv = 1.0 / df;
  vec3 ta = (vec3(0.0) - ro) * inv;
  vec3 tb = (vec3(1.0) - ro) * inv;
  float tNear = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), max(min(ta.z, tb.z), 0.0));
  float tFar = min(min(max(ta.x, tb.x), max(ta.y, tb.y)), max(ta.z, tb.z));
  float rayNear = tNear;
  float rayFar = tFar;

  float clipLo = -1e30;
  float clipHi = 1e30;
  vec3 loN = vec3(0.0);
  vec3 hiN = vec3(0.0);
  for (int i = 0; i < int(P.clipInfo.x); i++) {
    float f0 = dot(P.clip[i].xyz, ro) - P.clip[i].w;
    float fd = dot(P.clip[i].xyz, df);
    if (abs(fd) < 1e-8) {
      if (f0 < 0.0) { clipHi = -1e30; }
      continue;
    }
    float tc = -f0 / fd;
    if (fd > 0.0 && tc > clipLo) { clipLo = tc; loN = P.clipN[i].xyz; }
    if (fd < 0.0 && tc < clipHi) { clipHi = tc; hiN = P.clipN[i].xyz; }
  }
  bool hasClip = P.clipInfo.x > 0.5;
  bool isCutaway = P.clipInfo.y > 0.5 && hasClip;
  float faceT = -1e30;
  vec3 faceN = vec3(0.0);
  if (!isCutaway) {
    if (clipLo > tNear) { faceT = clipLo; faceN = loN; }
    tNear = max(tNear, clipLo);
    tFar = min(tFar, clipHi);
  } else if (clipLo < clipHi) {
    faceT = clipHi;
    faceN = hiN;
  }

  float stepMM = P.march.x;
  float ambient = P.march.w;
  float lightI = P.ao.z;
  float shininess = P.ao.w;
  float volTerm = P.view.z;
  bool isLabelOn = P.labelInfo.x > 0.5;
  ivec3 matDims = textureSize(matTex, 0);
  mat3 gradToMM3 = mat3(P.gradToMM);
  vec3 L = P.light.xyz;
  vec3 lightDF = (P.mm2frac * vec4(L, 0.0)).xyz;
  vec3 h = normalize(L - dir);
  vec3 clipColorLin = srgbToLinear(P.clipColor.rgb);
  float stepRatio = P.lighting.y * stepMM / P.tf.w;
  float liftScale = 1.5 * P.ext.x;
  float ert = isDeferred ? 0.985 : 0.995;
  vec3 occScale = vec3(textureSize(gradTex, 0)) / (2.0 * vec3(textureSize(extTex, 0)));

  // A hidden background marches no anatomy; overlays below still draw.
  if (P.labelInfo.w < 0.5) { tFar = tNear; }
  vec4 acc = vec4(0.0);
  float prevMag = 0.0;
  vec3 prevN = vec3(0.0);

  // Mode 1 (unbiased stochastic): separate A (ambient/AO) and B (direct/shadow)
  // reservoirs so unlit samples never steal the shadow cone from lit ones.
  float pickSumA = 0.0;
  float pickLumA = 0.0;
  vec3 pickPfA = vec3(0.0);
  vec3 pickNA = vec3(0.0);
  vec3 pickA = vec3(0.0);
  float pickSumB = 0.0;
  float pickLumB = 0.0;
  vec3 pickPfB = vec3(0.0);
  vec3 pickNB = vec3(0.0);
  vec3 pickB = vec3(0.0);

  // Mode 2 (2-layer deferred lockstep): splits the front surface slab (4 voxels)
  // from deeper structures, then traces 1-2 cone pairs after the loop.
  float clusterDist = 2.0 * P.ext.x;
  float t0Start = -1e30;
  vec3 sumA0 = vec3(0.0);
  vec3 sumB0 = vec3(0.0);
  float wSum0 = 0.0;
  vec3 pfSum0 = vec3(0.0);
  vec3 nSum0 = vec3(0.0);
  vec3 sumA1 = vec3(0.0);
  vec3 sumB1 = vec3(0.0);
  float wSum1 = 0.0;
  vec3 pfSum1 = vec3(0.0);
  vec3 nSum1 = vec3(0.0);

  float rayJitter = isDeferred ? fract(bn0 + 0.37 + phi1f) : rand();
  float t = tNear + stepMM * rayJitter;
  bool inEmpty = true;
  for (int i = 0; i < 8192; i++) {
    if (isCutaway && t >= clipLo && t < clipHi) {
      t += ceil((clipHi - t) / stepMM) * stepMM;
      inEmpty = true;
    }
    if (t >= tFar) { break; }
    float tSample = t;
    vec3 pf = ro + df * t;
    float stepScale = isDeferred ? (1.0 + 1.5 * acc.a) : 1.0;
    float curStep = stepMM * stepScale;
    t += curStep;
    bool onCut = tSample >= faceT && tSample - faceT < 1.5 * P.tf.w;
    if (inEmpty && !onCut) {
      vec3 opf = pf * occScale;
      if (textureLod(extTex, opf, P.ext.y + 1.0).g <= 0.0) {
        prevMag = 0.0;
        t = tSample + max(curStep, 2.0 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        continue;
      }
      if (textureLod(extTex, opf, P.ext.y - 1.0).g <= 0.0) {
        prevMag = 0.0;
        t = tSample + max(curStep, 0.5 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        continue;
      }
      if (textureLod(extTex, opf, 0.0).g <= 0.0) {
        prevMag = 0.0;
        t = tSample + max(curStep, 0.25 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        continue;
      }
      inEmpty = false;
    }
    uint id = 0u;
    if (isLabelOn) {
      uint stepIdx = uint(max(0.0, floor((tSample - tNear) / stepMM + 0.5)));
      id = materialId(pf, matDims, matSeed, stepIdx);
      if (id == HIDDEN_LABEL || (id == 0u && P.labelInfo.y <= 0.0)) {
        prevMag = 0.0;
        if (!onCut && textureLod(extTex, pf * occScale, 0.0).g <= 0.0) {
          inEmpty = true;
          t = tSample + max(curStep, 0.25 * P.ext.z);
          if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        }
        continue;
      }
    }
    vec4 gh = textureLod(gradTex, pf, 0.0);
    float hu = gh.w;
    vec3 g = gradToMM3 * gh.xyz;
    float mag = length(g);
    vec2 uv = tfUV(hu, onCut ? P.tf.z : mag, P.tf);
    vec4 c = textureLod(tfColor, uv, 0.0);
    c.a = classifyAlpha(id, c.a, hu, P.labelInfo);
    if (c.a < 0.001) {
      prevMag = 0.0;
      if (!onCut && textureLod(extTex, pf * occScale, 0.0).g <= 0.0) {
        inEmpty = true;
        t = tSample + max(curStep, 0.25 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
      }
      continue;
    }
    vec4 m = textureLod(tfMat, uv, 0.0);
    float specular = m.r;
    float surfBase = m.g;
    if (id != 0u && P.labelInfo.z > 0.0) {
      c = vec4(mix(c.rgb, material(2u * id).rgb, P.labelInfo.z), c.a);
    } else if (id != 0u) {
      c = vec4(material(2u * id).rgb, c.a);
      vec4 mat = material(2u * id + 1u);
      surfBase = max(m.g, mat.w);
      specular = mat.z * surfBase;
    }
    if (depth >= 1.0 && c.a >= 0.01 && P.lighting.y > 0.0) { depth = tSample * depthPerMM; }
    float a = 1.0 - pow(1.0 - min(c.a, 0.9999), stepRatio * stepScale);
    if (onCut && id == 0u) { a = 1.0 - (1.0 - a) * exp(-cutExtinction(c.a) * curStep); }
    if (a < 0.0005) {
      prevMag = 0.0;
      continue;
    }
    vec3 n = -g / max(mag, 1e-6);
    if (mag < prevMag) { n = prevN; }
    if (onCut) { n = faceN; }
    prevMag = mag;
    prevN = n;
    if (dot(n, dir) > 0.0) { n = -n; }

    float spec = specular * P.view.w;
    float surf = onCut ? 1.0 : surfBase;
    float weight = (1.0 - acc.a) * a;
    float tint = onCut ? P.clipColor.w : 0.0;
    vec3 albedo = mix(srgbToLinear(c.rgb), clipColorLin, tint);
    float ndl = max(dot(n, L), 0.0);
    float diffuse = mix(volTerm, ndl, surf);
    float sp = 0.0;
    if (spec > 0.0 && ndl > 0.0) {
      sp = spec * pow(max(dot(n, h), 0.0), shininess);
    }
    vec3 A = albedo * ambient;
    vec3 B = albedo * (lightI * diffuse) + vec3(lightI * sp);
    if (onCut) {
      A = albedo * 0.6;
      B = vec3(0.0);
    }
    if (isDeferred) {
      acc.a += weight;
      if (t0Start < -1e20 || tSample - t0Start <= clusterDist) {
        if (t0Start < -1e20 && weight > 0.002) { t0Start = tSample; }
        sumA0 += A * weight;
        sumB0 += B * weight;
        wSum0 += weight;
        pfSum0 += pf * weight;
        nSum0 += n * weight;
      } else {
        sumA1 += A * weight;
        sumB1 += B * weight;
        wSum1 += weight;
        pfSum1 += pf * weight;
        nSum1 += n * weight;
      }
    } else if (isStochastic) {
      acc += vec4((A + B) * weight, weight);
      if (weight > 0.002) {
        float lumA = dot(A, LUMA) + 1e-6;
        float wA = weight * lumA;
        pickSumA += wA;
        if (rand() * pickSumA < wA) {
          pickLumA = lumA;
          pickPfA = pf;
          pickNA = n;
          pickA = A;
        }
        if (any(greaterThan(B, vec3(0.0)))) {
          float lumB = dot(B, LUMA) + 1e-6;
          float wB = weight * lumB;
          pickSumB += wB;
          if (rand() * pickSumB < wB) {
            pickLumB = lumB;
            pickPfB = pf;
            pickNB = n;
            pickB = B;
          }
        }
      }
    } else {
      acc += vec4((A + B) * weight, weight);
      if (weight > 0.002) {
        vec3 lift = pf + (P.mm2frac * vec4(n * liftScale, 0.0)).xyz;
        acc = vec4(acc.rgb - weight * secondaryLoss(lift, n, A, B, lightDF, hasClip), acc.a);
      }
    }
    if (acc.a > ert) { break; }
  }

  if (isDeferred) {
    vec3 litRgb = vec3(0.0);
    float coneJitter0 = fract(bn1 + 0.53 + phi1f);
    if (wSum0 > 0.0) {
      float nLen0 = length(nSum0);
      vec3 n0 = nLen0 > 1e-4 ? nSum0 / nLen0 : -dir;
      vec3 lift0 = (pfSum0 / wSum0) + (P.mm2frac * vec4(n0 * liftScale, 0.0)).xyz;
      float shadow0 = 1.0;
      if (P.march.z > 0.0 && any(greaterThan(sumB0, vec3(0.0)))) {
        shadow0 = mix(1.0, coneTransmittance(lift0, lightDF, P.light.w, 1e5, hasClip, coneJitter0, 0.9, 5.0), P.march.z);
      }
      float occl0 = 1.0;
      if (P.ao.x > 0.0) {
        vec2 aoU0 = fract(vec2(bn0, bn1) + vec2(0.23, 0.71) + r2f);
        vec3 aoDir0 = sampleCosineHemisphere(n0, aoU0);
        vec3 aoDF0 = (P.mm2frac * vec4(aoDir0, 0.0)).xyz;
        occl0 = mix(1.0, coneTransmittance(lift0, aoDF0, P.ext.w, P.ao.y, hasClip, fract(coneJitter0 + 0.5), 0.9, 5.0), P.ao.x);
      }
      litRgb += sumA0 * occl0 + sumB0 * shadow0;
    }
    if (wSum1 > 0.002) {
      float nLen1 = length(nSum1);
      vec3 n1 = nLen1 > 1e-4 ? nSum1 / nLen1 : -dir;
      vec3 lift1 = (pfSum1 / wSum1) + (P.mm2frac * vec4(n1 * liftScale, 0.0)).xyz;
      float shadow1 = 1.0;
      if (P.march.z > 0.0 && any(greaterThan(sumB1, vec3(0.0)))) {
        shadow1 = mix(1.0, coneTransmittance(lift1, lightDF, P.light.w, 1e5, hasClip, fract(coneJitter0 + 0.37), 0.9, 5.0), P.march.z);
      }
      float occl1 = 1.0;
      if (P.ao.x > 0.0) {
        vec2 aoU1 = fract(vec2(bn1, bn0) + vec2(0.61, 0.19) + r2f);
        vec3 aoDir1 = sampleCosineHemisphere(n1, aoU1);
        vec3 aoDF1 = (P.mm2frac * vec4(aoDir1, 0.0)).xyz;
        occl1 = mix(1.0, coneTransmittance(lift1, aoDF1, P.ext.w, P.ao.y, hasClip, fract(coneJitter0 + 0.87), 0.9, 5.0), P.ao.x);
      }
      litRgb += sumA1 * occl1 + sumB1 * shadow1;
    } else {
      litRgb += sumA1 + sumB1;
    }
    acc = vec4(litRgb, acc.a);
  } else if (isStochastic) {
    vec3 loss = vec3(0.0);
    if (pickSumB > 0.0 && P.march.z > 0.0) {
      vec3 liftB = pickPfB + (P.mm2frac * vec4(pickNB * liftScale, 0.0)).xyz;
      float shadow = mix(1.0, coneTransmittance(liftB, lightDF, P.light.w, 1e5, hasClip, rand(), 0.5, 6.0), P.march.z);
      loss += (pickSumB / pickLumB) * pickB * (1.0 - shadow);
    }
    if (pickSumA > 0.0 && P.ao.x > 0.0) {
      vec3 liftA = pickPfA + (P.mm2frac * vec4(pickNA * liftScale, 0.0)).xyz;
      vec3 aoDir = sampleCosineHemisphere(pickNA, vec2(rand(), rand()));
      vec3 aoDF = (P.mm2frac * vec4(aoDir, 0.0)).xyz;
      float occl = mix(1.0, coneTransmittance(liftA, aoDF, P.ext.w, P.ao.y, hasClip, rand(), 0.5, 6.0), P.ao.x);
      loss += (pickSumA / pickLumA) * pickA * (1.0 - occl);
    }
    acc = vec4(acc.rgb - loss, acc.a);
  }

  // Overlay and PAQD layers; mirrors cinematic.wgsl.
  float layerStep = max(stepMM, P.tf.w);
  LayerRay layerRay = LayerRay(ro, df, rayNear + layerStep * rayJitter, rayFar, layerStep, depthPerMM);
  if (P.overlayInfo.x > 0.5) { marchLayer(false, layerRay, acc, depth); }
  if (P.paqd.z != 0.0 || P.paqd.w != 0.0) { marchLayer(true, layerRay, acc, depth); }
  accumOut = acc;
  depthOut = depth;
}`
}

/** Exact-mode march shader (default, also checked by shaderContracts.test.ts). */
export const cinematicMarchShader = cinematicMarchShaderForMode(0)

/**
 * wgpu/cinematicDisplay.wgsl: resolve a tile inside NiiVue's frame. The
 * accumulation already holds the mean (frames = 1). Writes the first hit's
 * depth so meshes and the crosshair drawn after it depth-test against it.
 */
export const cinematicDisplayShader = `${header}
layout(std140) uniform Display {
  vec2 res;
  float frames;
  float exposure;
  vec4 bg;
  vec4 origin; // xy: tile viewport origin, GL window px (bottom-left)
} D;
uniform sampler2D accum;
uniform sampler2D depthIn;
out vec4 outColor;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3(0.0), vec3(1.0));
}

void main() {
  ivec2 res = ivec2(D.res);
  ivec2 p = min(ivec2(max(gl_FragCoord.xy - D.origin.xy, vec2(0.0))), res - 1);
  vec4 c = texelFetch(accum, p, 0) / max(D.frames, 1.0);
  vec3 bgLin = pow(D.bg.rgb, vec3(2.2)) * D.bg.a;
  vec3 rgb = aces(c.rgb * D.exposure) + bgLin * (1.0 - c.a);
  outColor = vec4(pow(rgb, vec3(1.0 / 2.2)), c.a + D.bg.a * (1.0 - c.a));
  gl_FragDepth = texelFetch(depthIn, p, 0).r;
}`
