// Progressive cinematic ray march (VOLUME_RENDER_MODE.CINEMATIC) of one
// render tile; cinematicCommon.wgsl is prepended. One sample per pixel per
// frame: jittered ray start, sub-pixel offset, soft light cone and a random AO
// direction all change every frame, so the running sum in `accum` converges
// to an anti-aliased image with soft shadows. Frame 0 also stores the first
// hit's depth, which the display pass writes so meshes composite by depth.

struct Params {
  mm2frac: mat4x4f,
  gradToMM: mat4x4f, // upper 3x3: dHU/dvoxel (RAS texture axes) -> dHU/dmm
  invMVP: mat4x4f, // the render tile's MVP, inverted: NDC -> mm
  view: vec4f, // resX, resY, volumetric (normal-free) diffuse term, specular scale
  light: vec4f, // xyz toward light (world), w = tan(cone half angle)
  tf: vec4f, // huMin, huMax, gMax (HU/mm), refStep (mm)
  march: vec4f, // stepMM, frame, shadow strength, ambient
  ao: vec4f, // strength, radius (mm), light intensity, shininess
  ext: vec4f, // extinction voxel (mm), empty-skip lod, empty-skip distance (mm), tan(AO cone)
  // NiiVue clip planes in texture space, scaled so dot(xyz, p) - w is mm from
  // the plane; >= 0 is the side a solid clip keeps.
  clip: array<vec4f, 6>,
  clipN: array<vec4f, 6>, // unit plane normals in mm space
  clipInfo: vec4f, // active plane count, cutaway (0/1), -, -
  labelInfo: vec4f, // labels on (0/1), unlabeled tissue scale, label colour blend (0 = label materials), background visible (0/1)
  overlayInfo: vec4f, // standard overlays on, clip with anatomy, inverse gamma, correct step opacity
  lighting: vec4f, // mode (0 = exact, 1 = unbiased stochastic, 2 = 2-layer deferred), opacity correction, cut faces: 1 / peak alpha (0 = off), extinction per refStep
  clipColor: vec4f, // cut-face tint: rgb (sRGB), strength (0 = none)
  paqd: vec4f, // volumePaqdUniforms; zeros without a PAQD layer
}

const LUMA = vec3f(0.2126, 0.7152, 0.0722);
// Specialized per pipeline (0 = exact, 1 = unbiased stochastic, 2 = 2-layer deferred)
// so unused lighting accumulators are dead-code-eliminated and register occupancy stays high.
override LIGHT_MODE: u32 = 0u;

@group(0) @binding(1) var gradTex: texture_3d<f32>; // .xyz = dHU/dvox, .w = HU
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var tfColor: texture_2d<f32>;
@group(0) @binding(4) var tfMat: texture_2d<f32>;
@group(0) @binding(6) var<uniform> P: Params;
@group(0) @binding(7) var<storage, read_write> accum: array<vec4f>;
@group(0) @binding(8) var extTex: texture_3d<f32>; // .r = extinction per mm, .g = conservative occupancy, half res + mips
@group(0) @binding(9) var matTex: texture_3d<u32>;
@group(0) @binding(10) var matTable: texture_2d<f32>;
@group(0) @binding(11) var<storage, read_write> depthOut: array<f32>; // NDC depth of the first hit, frame 0
@group(0) @binding(12) var overlayTex: texture_3d<f32>;
@group(0) @binding(13) var paqdTex: texture_3d<f32>;
@group(0) @binding(14) var paqdLut: texture_2d<f32>;

var<private> rng: u32;

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

// 24 bits, exact in f32, so the result stays below 1: a 32-bit value can
// round up to 1.0, and a reservoir pick needs rand() * sum < share.
fn u01(v: u32) -> f32 {
  return f32(v >> 8u) * (1.0 / 16777216.0);
}

fn rand() -> f32 {
  rng = pcg(rng);
  return u01(rng);
}

// Interleaved Gradient Noise (Jimenez 2014): blue-noise-like spatial hash.
fn ign(p: vec2f) -> f32 {
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

// Extra extinction per mm that makes a cut face solid. A colormap without an
// edge alpha `E` is translucent, so the face would show the noisy normals of
// the tissue behind it. The ramp leaves near-empty voxels (partial volume, air
// noise) alone: solid, they would draw a dark film and halo on the cut plane.
fn cutExtinction(a: f32) -> f32 {
  return smoothstep(0.1, 0.5, a * P.lighting.z) * P.lighting.w / P.tf.w;
}

// Solid clip keeps the intersection of the planes' kept sides; cutaway removes
// exactly that intersection (NiiVue's convention). Used by the overlay march.
fn isVisible(p: vec3f) -> bool {
  let count = i32(P.clipInfo.x);
  if (count == 0) { return true; }
  var inAll = true;
  for (var i = 0; i < count; i++) {
    inAll = inAll && (dot(P.clip[i].xyz, p) - P.clip[i].w >= 0.0);
  }
  return inAll != (P.clipInfo.y > 0.5);
}

// PAQD voxel (label 1, label 2, probability 1, probability 2) to colour and
// eased opacity, as rayMarchPaqd in render.wgsl.
fn samplePaqd(p: vec3f) -> vec4f {
  let dims = vec3f(textureDimensions(paqdTex));
  let raw = textureLoad(paqdTex, vec3i(clamp(p * dims, vec3f(0.0), dims - 1.0)), 0);
  let c1 = textureLoad(paqdLut, vec2i(i32(round(raw.r * 255.0)), 0), 0).rgb;
  let c2 = textureLoad(paqdLut, vec2i(i32(round(raw.g * 255.0)), 0), 0).rgb;
  return vec4f(mix(c1, c2, raw.a / max(raw.b + raw.a, 0.004)), paqdEaseAlpha(raw.b, P.paqd));
}

fn sampleLayer(isPaqd: bool, p: vec3f) -> vec4f {
  if (isPaqd) { return samplePaqd(p); }
  return textureSampleLevel(overlayTex, samp, p, 0.0);
}

struct LayerRay {
  ro: vec3f,
  df: vec3f,
  start: f32,
  far: f32,
  step: f32,
  depthPerMM: f32,
}

// Unlit march of the overlay or PAQD texture, mixed into `acc` by depth.
// `isPaqd` is a constant at each call, so each compiles to its own loop.
fn marchLayer(isPaqd: bool, r: LayerRay, acc: ptr<function, vec4f>, depth: ptr<function, f32>) {
  let dims = select(textureDimensions(overlayTex), textureDimensions(paqdTex), isPaqd);
  let voxels = r.step * length(r.df * vec3f(dims));
  var t = r.start;
  let fastStep = 1.9 * r.step;
  // Not for PAQD: its nearest sampling lets this stride miss a one-voxel region.
  for (var i = 0; !isPaqd && i < 8192 && t < r.far; i++) {
    let p = r.ro + r.df * t;
    if ((P.overlayInfo.y < 0.5 || isVisible(p)) && sampleLayer(isPaqd, p).a >= 0.01) { break; }
    t += fastStep;
  }
  t = r.start + max(0.0, floor((t - fastStep - r.start) / r.step)) * r.step;
  // As in the classic renderer, PAQD ignores gamma and the correction flag.
  let isCorrected = isPaqd || P.overlayInfo.w > 0.5;
  let gamma = vec3f(select(P.overlayInfo.z, 1.0, isPaqd));
  var layer = vec4f(0.0);
  var first = 1e30;
  var farthest = 0.0;
  for (var i = 0; i < 8192 && t < r.far; i++) {
    let p = r.ro + r.df * t;
    if (P.overlayInfo.y < 0.5 || isVisible(p)) {
      let c = sampleLayer(isPaqd, p);
      if (c.a >= 0.01) {
        first = min(first, t);
        farthest = t;
        let a = select(c.a, 1.0 - pow(1.0 - min(c.a, 0.9999), voxels), isCorrected);
        let rgb = srgbToLinear(pow(c.rgb, gamma));
        layer += (1.0 - layer.a) * vec4f(rgb * a, a);
        if (layer.a > 0.995) { break; }
      }
    }
    t += r.step;
  }
  // The classic renderer's depth-aware overlay mix at volumeLayerDepthFade 1, in texture units.
  if (layer.a > 0.001) {
    var amount = layer.a;
    let behind = max(0.0, farthest - *depth / r.depthPerMM) * length(r.df);
    if ((*acc).a <= 0.0) { amount = 1.0; }
    else { amount *= 1.0 - (*acc).a * pow(min(behind / 0.5, 1.0), 0.3); }
    *acc = vec4f(mix((*acc).rgb, layer.rgb, amount), max((*acc).a, layer.a));
    *depth = min(*depth, first * r.depthPerMM);
  }
}

// Cone-traced transmittance with precomputed frac-space direction `df`,
// ray-box exit, optional clip interval, and incremental mip LOD (no log2/step).
fn coneTransmittance(
  pf: vec3f,
  df: vec3f,
  tanHalf: f32,
  maxMM: f32,
  hasClip: bool,
  jitter: f32,
  k: f32,
  tauLimit: f32,
) -> f32 {
  let safeDf = select(df, vec3f(1e-9), abs(df) < vec3f(1e-9));
  let invDf = 1.0 / safeDf;
  let ta = (vec3f(0.0) - pf) * invDf;
  let tb = (vec3f(1.0) - pf) * invDf;
  let tEnter = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), min(ta.z, tb.z));
  let tEnd = min(maxMM, min(min(max(ta.x, tb.x), max(ta.y, tb.y)), max(ta.z, tb.z)));
  let base = P.ext.x;
  var t = base * (0.5 + 0.5 * jitter);
  // Negated range check also rejects NaN (e.g. zero-gradient drawn labels in air).
  if (!(t >= tEnter && t <= tEnd)) { return 1.0; }
  var cLo = -1e30;
  var cHi = 1e30;
  let isCutaway = P.clipInfo.y > 0.5;
  var tLimit = tEnd;
  if (hasClip) {
    let count = i32(P.clipInfo.x);
    for (var i = 0; i < count; i++) {
      let f0 = dot(P.clip[i].xyz, pf) - P.clip[i].w;
      let fd = dot(P.clip[i].xyz, df);
      if (abs(fd) < 1e-8) {
        if (f0 < 0.0) { cHi = -1e30; }
        continue;
      }
      let tc = -f0 / fd;
      if (fd > 0.0) { cLo = max(cLo, tc); } else { cHi = min(cHi, tc); }
    }
    if (!isCutaway) {
      t = max(t, cLo);
      tLimit = min(tEnd, cHi);
      if (t > tLimit) { return 1.0; }
    }
  }
  let twoTan = 2.0 * tanHalf;
  let nearEnd = min(tLimit, base / max(twoTan, 1e-6));
  let dtNear = k * base;
  var tau = 0.0;
  for (var i = 0; i < 128; i++) {
    if (t > nearEnd) { break; }
    if (!hasClip || !isCutaway || t < cLo || t >= cHi) {
      tau += textureSampleLevel(extTex, samp, pf + df * t, 0.0).r * dtNear;
      if (tau > tauLimit) { return exp(-tau); }
    }
    t += dtNear;
  }
  if (t <= tLimit) {
    let ratio = 1.0 + k * twoTan;
    let dLod = log2(ratio);
    var lod = max(0.0, log2(twoTan * t / base));
    for (var i = 0; i < 64; i++) {
      if (t > tLimit) { break; }
      let dt = k * twoTan * t;
      if (!hasClip || !isCutaway || t < cLo || t >= cHi) {
        tau += textureSampleLevel(extTex, samp, pf + df * t, lod).r * dt;
        if (tau > tauLimit) { return exp(-tau); }
      }
      t *= ratio;
      lod += dLod;
    }
  }
  return exp(-tau);
}

// Nearest label at a point jittered by up to half a voxel: across frames the
// pick follows trilinear weights, so label boundaries average out smoothly.
// Stateless hash of (matSeed, stepIdx) so empty-space skip counts never perturb
// either label jitter or lighting RNG across GPUs.
fn materialId(pf: vec3f, dims: vec3i, matSeed: u32, stepIdx: u32) -> u32 {
  let h = pcg(matSeed ^ stepIdx);
  let jitter = vec3f(f32(h & 1023u), f32((h >> 10u) & 1023u), f32((h >> 20u) & 1023u)) * (1.0 / 1024.0) - 0.5;
  let v = clamp(vec3i(floor(pf * vec3f(dims) + jitter)), vec3i(0), dims - 1);
  return textureLoad(matTex, v, 0).r;
}

fn orthoBasis(n: vec3f) -> mat3x3f {
  let a = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(n.x) > 0.9);
  let t = normalize(cross(a, n));
  return mat3x3f(t, cross(n, t), n);
}

fn sampleCosineHemisphere(n: vec3f, u: vec2f) -> vec3f {
  let r = sqrt(u.x);
  let phi = 6.2831853 * u.y;
  return orthoBasis(n) * vec3f(r * cos(phi), r * sin(phi), sqrt(max(1.0 - r * r, 0.0)));
}

fn srgbToLinear(c: vec3f) -> vec3f {
  return pow(c, vec3f(2.2));
}

// Light lost to shadow and occlusion at one sample, where lit = A * AO +
// B * shadow. B is 0 on a cut face, which takes AO only.
fn secondaryLoss(lift: vec3f, n: vec3f, A: vec3f, B: vec3f, lightDF: vec3f, hasClip: bool) -> vec3f {
  var shadow = 1.0;
  if (P.march.z > 0.0 && any(B > vec3f(0.0))) {
    shadow = mix(1.0, coneTransmittance(lift, lightDF, P.light.w, 1e5, hasClip, rand(), 0.5, 6.0), P.march.z);
  }
  var occl = 1.0;
  if (P.ao.x > 0.0) {
    let aoDir = sampleCosineHemisphere(n, vec2f(rand(), rand()));
    let aoDF = (P.mm2frac * vec4f(aoDir, 0.0)).xyz;
    occl = mix(1.0, coneTransmittance(lift, aoDF, P.ext.w, P.ao.y, hasClip, rand(), 0.5, 6.0), P.ao.x);
  }
  return A * (1.0 - occl) + B * (1.0 - shadow);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let res = vec2u(P.view.xy);
  if (gid.x >= res.x || gid.y >= res.y) { return; }
  let frame = u32(P.march.y);
  let isStochastic = LIGHT_MODE == 1u;
  let isDeferred = LIGHT_MODE == 2u;
  rng = pcg(gid.x + pcg(gid.y + pcg(frame)));
  let matSeed = pcg(rng ^ 0x9e3779b9u);

  // Exact/stochastic modes keep PCG sampling (matches reference snapshots);
  // deferred mode uses spatial IGN + full-period u32 R2/golden-ratio Weyl
  // sequences (odd multipliers -> period 2^32 frames, no float precision loss).
  let bn0 = ign(vec2f(gid.xy));
  let bn1 = ign(vec2f(gid.xy) + vec2f(17.0, 31.0));
  let r2f = vec2f(u01(frame * 3242174889u), u01(frame * 2447445413u));
  let phi1f = u01(frame * 2654435769u);
  var jitter: vec2f;
  if (isDeferred) {
    jitter = fract(vec2f(bn0, bn1) + r2f);
  } else {
    jitter = vec2f(rand(), rand());
  }
  var ndc = ((vec2f(gid.xy) + jitter) / vec2f(res)) * 2.0 - 1.0;
  ndc.y = -ndc.y;
  // Orthographic: unproject the near and far planes (WebGPU NDC depth 0..1).
  let nearW = P.invMVP * vec4f(ndc, 0.0, 1.0);
  let farW = P.invMVP * vec4f(ndc, 1.0, 1.0);
  let origin = nearW.xyz / nearW.w;
  let farMM = farW.xyz / farW.w;
  let dir = normalize(farMM - origin);
  // Orthographic depth is linear in distance from the near plane.
  let depthPerMM = 1.0 / max(length(farMM - origin), 1e-6);
  var depth = 1.0;

  let ro = (P.mm2frac * vec4f(origin, 1.0)).xyz;
  let df = (P.mm2frac * vec4f(dir, 0.0)).xyz;
  let inv = 1.0 / df;
  let ta = (vec3f(0.0) - ro) * inv;
  let tb = (vec3f(1.0) - ro) * inv;
  var tNear = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), max(min(ta.z, tb.z), 0.0));
  var tFar = min(min(max(ta.x, tb.x), max(ta.y, tb.y)), max(ta.z, tb.z));
  let rayNear = tNear;
  let rayFar = tFar;

  // Clip planes as a ray interval [clipLo, clipHi] (t in mm): a solid clip
  // marches only inside it, a cutaway jumps over it. Either way the ray gets
  // shorter. The plane bounding what is visible gives the cut face's normal.
  var clipLo = -1e30;
  var clipHi = 1e30;
  var loN = vec3f(0.0);
  var hiN = vec3f(0.0);
  for (var i = 0; i < i32(P.clipInfo.x); i++) {
    let f0 = dot(P.clip[i].xyz, ro) - P.clip[i].w;
    let fd = dot(P.clip[i].xyz, df);
    if (abs(fd) < 1e-8) {
      if (f0 < 0.0) { clipHi = -1e30; }
      continue;
    }
    let tc = -f0 / fd;
    if (fd > 0.0 && tc > clipLo) { clipLo = tc; loN = P.clipN[i].xyz; }
    if (fd < 0.0 && tc < clipHi) { clipHi = tc; hiN = P.clipN[i].xyz; }
  }
  // With no active plane there is nothing to cut away.
  let hasClip = P.clipInfo.x > 0.5;
  let isCutaway = P.clipInfo.y > 0.5 && hasClip;
  var faceT = -1e30; // samples within a voxel past faceT lie on the cut face
  var faceN = vec3f(0.0);
  if (!isCutaway) {
    if (clipLo > tNear) { faceT = clipLo; faceN = loN; }
    tNear = max(tNear, clipLo);
    tFar = min(tFar, clipHi);
  } else if (clipLo < clipHi) {
    faceT = clipHi;
    faceN = hiN;
  }

  let stepMM = P.march.x;
  let ambient = P.march.w;
  let lightI = P.ao.z;
  let shininess = P.ao.w;
  let volTerm = P.view.z;
  let isLabelOn = P.labelInfo.x > 0.5;
  let matDims = vec3i(textureDimensions(matTex));
  let gradToMM3 = mat3x3f(P.gradToMM[0].xyz, P.gradToMM[1].xyz, P.gradToMM[2].xyz);
  let L = P.light.xyz;
  let lightDF = (P.mm2frac * vec4f(L, 0.0)).xyz;
  let h = normalize(L - dir);
  let clipColorLin = srgbToLinear(P.clipColor.rgb);
  let stepRatio = P.lighting.y * stepMM / P.tf.w;
  let liftScale = 1.5 * P.ext.x;
  let ert = select(0.995, 0.985, isDeferred);
  // Half-res extinction groups voxels in pairs (ceil(dims/2)), so odd axes
  // need dims / (2 * extDims) to keep occupancy lookups aligned near the far edge.
  let occScale = vec3f(textureDimensions(gradTex)) / (2.0 * vec3f(textureDimensions(extTex, 0)));

  // A hidden background marches no anatomy; overlays below still draw.
  if (P.labelInfo.w < 0.5) { tFar = tNear; }
  var acc = vec4f(0.0);
  var prevMag = 0.0;
  var prevN = vec3f(0.0);

  // Mode 1 (unbiased stochastic): separate A (ambient/AO) and B (direct/shadow)
  // reservoirs so unlit samples never steal the shadow cone from lit ones.
  var pickSumA = 0.0;
  var pickLumA = 0.0;
  var pickPfA = vec3f(0.0);
  var pickNA = vec3f(0.0);
  var pickA = vec3f(0.0);
  var pickSumB = 0.0;
  var pickLumB = 0.0;
  var pickPfB = vec3f(0.0);
  var pickNB = vec3f(0.0);
  var pickB = vec3f(0.0);

  // Mode 2 (2-layer deferred lockstep): splits the front surface slab (4 voxels)
  // from deeper structures, then traces 1-2 cone pairs after the loop.
  let clusterDist = 2.0 * P.ext.x;
  var t0Start = -1e30;
  var sumA0 = vec3f(0.0);
  var sumB0 = vec3f(0.0);
  var wSum0 = 0.0;
  var pfSum0 = vec3f(0.0);
  var nSum0 = vec3f(0.0);
  var sumA1 = vec3f(0.0);
  var sumB1 = vec3f(0.0);
  var wSum1 = 0.0;
  var pfSum1 = vec3f(0.0);
  var nSum1 = vec3f(0.0);

  let rayJitter = select(rand(), fract(bn0 + 0.37 + phi1f), isDeferred);
  var t = tNear + stepMM * rayJitter;
  var inEmpty = true;
  for (var i = 0; i < 8192; i++) {
    if (isCutaway && t >= clipLo && t < clipHi) {
      // Keep the jittered lattice so the cut face is sampled like any surface.
      t += ceil((clipHi - t) / stepMM) * stepMM;
      inEmpty = true;
    }
    if (t >= tFar) { break; }
    let tSample = t;
    let pf = ro + df * t;
    let stepScale = select(1.0, 1.0 + 1.5 * acc.a, isDeferred);
    let curStep = stepMM * stepScale;
    t += curStep;
    let onCut = tSample >= faceT && tSample - faceT < 1.5 * P.tf.w;
    // Hierarchical conservative empty-space skip using extTex.g (max occupancy
    // over the 4x4x4 neighborhood + 1D TF range prefix sum).
    if (inEmpty && !onCut) {
      let opf = pf * occScale;
      if (textureSampleLevel(extTex, samp, opf, P.ext.y + 1.0).g <= 0.0) {
        prevMag = 0.0;
        t = tSample + max(curStep, 2.0 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        continue;
      }
      if (textureSampleLevel(extTex, samp, opf, P.ext.y - 1.0).g <= 0.0) {
        prevMag = 0.0;
        t = tSample + max(curStep, 0.5 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        continue;
      }
      if (textureSampleLevel(extTex, samp, opf, 0.0).g <= 0.0) {
        prevMag = 0.0;
        t = tSample + max(curStep, 0.25 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        continue;
      }
      inEmpty = false;
    }
    var id = 0u;
    if (isLabelOn) {
      let stepIdx = u32(max(0.0, floor((tSample - tNear) / stepMM + 0.5)));
      id = materialId(pf, matDims, matSeed, stepIdx);
      if (id == HIDDEN_LABEL || (id == 0u && P.labelInfo.y <= 0.0)) {
        prevMag = 0.0;
        if (!onCut && textureSampleLevel(extTex, samp, pf * occScale, 0.0).g <= 0.0) {
          inEmpty = true;
          t = tSample + max(curStep, 0.25 * P.ext.z);
          if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
        }
        continue;
      }
    }
    let gh = textureSampleLevel(gradTex, samp, pf, 0.0);
    let hu = gh.w;
    let g = gradToMM3 * gh.xyz;
    let mag = length(g);
    let uv = tfUV(hu, select(mag, P.tf.z, onCut), P.tf);
    var c = textureSampleLevel(tfColor, samp, uv, 0.0);
    c.a = classifyAlpha(id, c.a, hu, P.labelInfo);
    if (c.a < 0.001) {
      prevMag = 0.0;
      if (!onCut && textureSampleLevel(extTex, samp, pf * occScale, 0.0).g <= 0.0) {
        inEmpty = true;
        t = tSample + max(curStep, 0.25 * P.ext.z);
        if (isCutaway && tSample < clipLo && t > clipLo) { t = clipLo; }
      }
      continue;
    }
    // m.g is surfaceness from the gradient ramp; labelled tissue uses it too.
    let m = textureSampleLevel(tfMat, samp, uv, 0.0);
    var specular = m.r;
    var surfBase = m.g;
    if (id != 0u && P.labelInfo.z > 0.0) {
      c = vec4f(mix(c.rgb, material(2u * id).rgb, P.labelInfo.z), c.a);
    } else if (id != 0u) {
      c = vec4f(material(2u * id).rgb, c.a);
      let mat = material(2u * id + 1u);
      surfBase = max(m.g, mat.w);
      specular = mat.z * surfBase;
    }
    // First hit, as the classic renderer's (table alpha >= 0.01).
    if (depth >= 1.0 && c.a >= 0.01 && P.lighting.y > 0.0) { depth = tSample * depthPerMM; }
    var a = 1.0 - pow(1.0 - min(c.a, 0.9999), stepRatio * stepScale);
    if (onCut && id == 0u) { a = 1.0 - (1.0 - a) * exp(-cutExtinction(c.a) * curStep); }
    if (a < 0.0005) {
      prevMag = 0.0;
      continue;
    }
    // Normal reuse (Bannerman): while the magnitude falls off past a boundary,
    // keep the normal from the boundary rather than the noisy interior one.
    var n = -g / max(mag, 1e-6);
    if (mag < prevMag) { n = prevN; }
    if (onCut) { n = faceN; }
    prevMag = mag;
    prevN = n;
    if (dot(n, dir) > 0.0) { n = -n; }

    let spec = specular * P.view.w;
    let surf = select(surfBase, 1.0, onCut);
    let weight = (1.0 - acc.a) * a;
    let tint = select(0.0, P.clipColor.w, onCut);
    let albedo = mix(srgbToLinear(c.rgb), clipColorLin, tint);
    let ndl = max(dot(n, L), 0.0);
    let diffuse = mix(volTerm, ndl, surf);
    var sp = 0.0;
    if (spec > 0.0 && ndl > 0.0) {
      sp = spec * pow(max(dot(n, h), 0.0), shininess);
    }
    var A = albedo * ambient;
    var B = albedo * (lightI * diffuse) + vec3f(lightI * sp);
    if (onCut) {
      A = albedo * 0.6;
      B = vec3f(0.0);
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
      acc += vec4f((A + B) * weight, weight);
      // Match the exact path's secondary-ray threshold so hazy volumes converge identically.
      if (weight > 0.002) {
        let lumA = dot(A, LUMA) + 1e-6;
        let wA = weight * lumA;
        pickSumA += wA;
        if (rand() * pickSumA < wA) {
          pickLumA = lumA;
          pickPfA = pf;
          pickNA = n;
          pickA = A;
        }
        if (any(B > vec3f(0.0))) {
          let lumB = dot(B, LUMA) + 1e-6;
          let wB = weight * lumB;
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
      acc += vec4f((A + B) * weight, weight);
      if (weight > 0.002) {
        let lift = pf + (P.mm2frac * vec4f(n * liftScale, 0.0)).xyz;
        acc = vec4f(acc.rgb - weight * secondaryLoss(lift, n, A, B, lightDF, hasClip), acc.a);
      }
    }
    if (acc.a > ert) { break; }
  }

  if (isDeferred) {
    var litRgb = vec3f(0.0);
    let coneJitter0 = fract(bn1 + 0.53 + phi1f);
    if (wSum0 > 0.0) {
      let nLen0 = length(nSum0);
      let n0 = select(-dir, nSum0 / nLen0, nLen0 > 1e-4);
      let lift0 = (pfSum0 / wSum0) + (P.mm2frac * vec4f(n0 * liftScale, 0.0)).xyz;
      var shadow0 = 1.0;
      if (P.march.z > 0.0 && any(sumB0 > vec3f(0.0))) {
        shadow0 = mix(1.0, coneTransmittance(lift0, lightDF, P.light.w, 1e5, hasClip, coneJitter0, 0.9, 5.0), P.march.z);
      }
      var occl0 = 1.0;
      if (P.ao.x > 0.0) {
        let aoU0 = fract(vec2f(bn0, bn1) + vec2f(0.23, 0.71) + r2f);
        let aoDir0 = sampleCosineHemisphere(n0, aoU0);
        let aoDF0 = (P.mm2frac * vec4f(aoDir0, 0.0)).xyz;
        occl0 = mix(1.0, coneTransmittance(lift0, aoDF0, P.ext.w, P.ao.y, hasClip, fract(coneJitter0 + 0.5), 0.9, 5.0), P.ao.x);
      }
      litRgb += sumA0 * occl0 + sumB0 * shadow0;
    }
    if (wSum1 > 0.002) {
      let nLen1 = length(nSum1);
      let n1 = select(-dir, nSum1 / nLen1, nLen1 > 1e-4);
      let lift1 = (pfSum1 / wSum1) + (P.mm2frac * vec4f(n1 * liftScale, 0.0)).xyz;
      var shadow1 = 1.0;
      if (P.march.z > 0.0 && any(sumB1 > vec3f(0.0))) {
        shadow1 = mix(1.0, coneTransmittance(lift1, lightDF, P.light.w, 1e5, hasClip, fract(coneJitter0 + 0.37), 0.9, 5.0), P.march.z);
      }
      var occl1 = 1.0;
      if (P.ao.x > 0.0) {
        let aoU1 = fract(vec2f(bn1, bn0) + vec2f(0.61, 0.19) + r2f);
        let aoDir1 = sampleCosineHemisphere(n1, aoU1);
        let aoDF1 = (P.mm2frac * vec4f(aoDir1, 0.0)).xyz;
        occl1 = mix(1.0, coneTransmittance(lift1, aoDF1, P.ext.w, P.ao.y, hasClip, fract(coneJitter0 + 0.87), 0.9, 5.0), P.ao.x);
      }
      litRgb += sumA1 * occl1 + sumB1 * shadow1;
    } else {
      litRgb += sumA1 + sumB1;
    }
    acc = vec4f(litRgb, acc.a);
  } else if (isStochastic) {
    var loss = vec3f(0.0);
    if (pickSumB > 0.0 && P.march.z > 0.0) {
      let liftB = pickPfB + (P.mm2frac * vec4f(pickNB * liftScale, 0.0)).xyz;
      let shadow = mix(1.0, coneTransmittance(liftB, lightDF, P.light.w, 1e5, hasClip, rand(), 0.5, 6.0), P.march.z);
      loss += (pickSumB / pickLumB) * pickB * (1.0 - shadow);
    }
    if (pickSumA > 0.0 && P.ao.x > 0.0) {
      let liftA = pickPfA + (P.mm2frac * vec4f(pickNA * liftScale, 0.0)).xyz;
      let aoDir = sampleCosineHemisphere(pickNA, vec2f(rand(), rand()));
      let aoDF = (P.mm2frac * vec4f(aoDir, 0.0)).xyz;
      let occl = mix(1.0, coneTransmittance(liftA, aoDF, P.ext.w, P.ao.y, hasClip, rand(), 0.5, 6.0), P.ao.x);
      loss += (pickSumA / pickLumA) * pickA * (1.0 - occl);
    }
    acc = vec4f(acc.rgb - loss, acc.a);
  }

  // Overlays the standard renderer has already registered to the background.
  // A separate march preserves activations in transparent/removed anatomy;
  // clipPlaneOverlay opts into clipping them with the background.
  let layerStep = max(stepMM, P.tf.w);
  let layerRay = LayerRay(ro, df, rayNear + layerStep * rayJitter, rayFar, layerStep, depthPerMM);
  if (P.overlayInfo.x > 0.5) { marchLayer(false, layerRay, &acc, &depth); }
  if (P.paqd.z != 0.0 || P.paqd.w != 0.0) { marchLayer(true, layerRay, &acc, &depth); }

  let idx = gid.y * res.x + gid.x;
  let prev = select(accum[idx], vec4f(0.0), frame == 0u);
  accum[idx] = prev + acc;
  // Not min-accumulated across jittered frames: frame 0 fixes the depth.
  if (frame == 0u) { depthOut[idx] = depth; }
}
