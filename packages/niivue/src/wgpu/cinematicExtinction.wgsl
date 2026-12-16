// Classify the volume once per transfer function (cinematicCommon.wgsl is
// prepended): .r is mean extinction (per mm) over each 2x2x2 block for cone
// tracing; .g is conservative occupancy (0/1) over the 4x4x4 neighborhood
// 2*q + [-1..2]^3 using the 1D TF prefix sum so band-pass TFs are never skipped
// across any trilinear cell a skip can cross.

struct ExtParams {
  gradToMM: mat4x4f,
  tf: vec4f, // huMin, huMax, gMax, refStep
  labelInfo: vec4f, // as Params.labelInfo in cinematic.wgsl
}

@group(0) @binding(0) var tfPrefix: texture_2d<u32>;
@group(0) @binding(1) var gradTex: texture_3d<f32>; // .xyz = dHU/dvox, .w = HU
@group(0) @binding(2) var tfColor: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var<uniform> E: ExtParams;
@group(0) @binding(5) var outTex: texture_storage_3d<rgba16float, write>;
@group(0) @binding(6) var matTex: texture_3d<u32>;
@group(0) @binding(7) var matTable: texture_2d<f32>;

@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let q = vec3i(gid);
  if (any(q >= vec3i(textureDimensions(outTex)))) { return; }
  let dims = vec3i(textureDimensions(gradTex));
  let toMM = mat3x3f(E.gradToMM[0].xyz, E.gradToMM[1].xyz, E.gradToMM[2].xyz);
  let isLabelOn = E.labelInfo.x > 0.5;
  var sigma = 0.0;
  var minHU = 1e30;
  var maxHU = -1e30;
  var hasUnlabeled = false;
  var hasLabel = false;
  var minRampLo = 1e30;
  for (var dz = -1; dz <= 2; dz++) {
    for (var dy = -1; dy <= 2; dy++) {
      for (var dx = -1; dx <= 2; dx++) {
        let p = clamp(2 * q + vec3i(dx, dy, dz), vec3i(0), dims - 1);
        let gh = textureLoad(gradTex, p, 0);
        let hu = gh.w;
        minHU = min(minHU, hu);
        maxHU = max(maxHU, hu);
        var id = 0u;
        if (isLabelOn) {
          id = textureLoad(matTex, p, 0).r;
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
          let g = length(toMM * gh.xyz);
          var a = textureSampleLevel(tfColor, samp, tfUV(hu, g, E.tf), 0.0).a;
          a = classifyAlpha(id, a, hu, E.labelInfo);
          sigma += extinction(a, E.tf.w);
        }
      }
    }
  }
  let span = E.tf.y - E.tf.x;
  let invSpan = select(1.0 / span, 0.0, abs(span) < 1e-12);
  let t0 = clamp((minHU - E.tf.x) * invSpan, 0.0, 1.0);
  let t1 = clamp((maxHU - E.tf.x) * invSpan, 0.0, 1.0);
  let lo = clamp(i32(floor(min(t0, t1) * 255.0)), 0, 255);
  let hi = clamp(i32(ceil(max(t0, t1) * 255.0)), 0, 255);
  let pHi = textureLoad(tfPrefix, vec2i(hi, 0), 0).r;
  let pLo = select(0u, textureLoad(tfPrefix, vec2i(lo - 1, 0), 0).r, lo > 0);
  let hasTF = pHi > pLo;
  let occ = select(
    sigma > 0.0 || hasTF,
    sigma > 0.0 ||
      (E.labelInfo.y > 0.0 && hasUnlabeled && hasTF) ||
      (hasLabel && select(maxHU >= minRampLo, hasTF, E.labelInfo.z > 0.0)),
    isLabelOn,
  );
  textureStore(outTex, q, vec4f(sigma * 0.125, select(0.0, 1.0, occ), 0.0, 0.0));
}
