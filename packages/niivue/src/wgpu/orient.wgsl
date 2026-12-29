// Unified orient compute shader: transforms a scalar volume to RGBA8 via matrix,
// calibration, and colormap lookup. Handles both base volumes and overlays.
// Matches the WebGL2 orientOverlay fragment shader for identical results.

struct Uniforms {
  mtxRow0   : vec4<f32>,  // transformation matrix row 0 (output → input texture coords)
  mtxRow1   : vec4<f32>,  // transformation matrix row 1
  mtxRow2   : vec4<f32>,  // transformation matrix row 2
  mtxRow3   : vec4<f32>,  // transformation matrix row 3
  params    : vec4<f32>,  // slope, intercept, cal_min, cal_max
  negParams : vec4<f32>,  // cal_minNeg, cal_maxNeg, isAlphaThreshold, isColorbarFromZero
  flags     : vec4<f32>,  // overlayOpacity, isLabel, labelMin, labelWidth
  modMtxRow0 : vec4<f32>, // modulation matrix row 0 (output → modulator texture coords)
  modMtxRow1 : vec4<f32>, // modulation matrix row 1
  modMtxRow2 : vec4<f32>, // modulation matrix row 2
  modMtxRow3 : vec4<f32>, // modulation matrix row 3
  modFlags  : vec4<f32>,  // x = modulation mode (0 none, 1 RGB, 2 alpha), y = atlasOutline, z = keep colormap alpha, w = alpha of generated label colours outside the table (0 = not drawn)
  isSmooth  : f32,        // blend the 8 voxels around each output voxel instead of reading the nearest
};

@group(0) @binding(0) var<uniform> u : Uniforms;

// Copy RGBA8 voxels as they are instead of colormapping a scalar.
override IS_RGBA : bool = false;

// The host replaces "texture_3d<u32>" with "texture_3d<f32>" or "texture_3d<i32>"
@group(0) @binding(1) var scalarTex : texture_3d<u32>;
@group(0) @binding(2) var colorMap  : texture_2d<f32>;
@group(0) @binding(3) var rgbaOut   : texture_storage_3d<rgba8unorm, write>;
@group(0) @binding(4) var samp      : sampler;
@group(0) @binding(5) var colorMapNeg : texture_2d<f32>;
// Modulation weight (always f32, [0,1], modulator native order); textureLoad (no sampler).
@group(0) @binding(6) var modTex : texture_3d<f32>;

// idColor of NVCmaps.ts, for the generated palette's IDs its table lacks.
// 4294967040 is the largest float below 2^32.
fn idColor(id : f32) -> vec3<f32> {
  let bits = select(u32(min(id, 4294967040.0)), bitcast<u32>(i32(id)), id < 0.0);
  var h = (bits ^ 0x9e3779b9u) * 0x85ebca6bu;
  h ^= h >> 13u;
  h *= 0xc2b2ae35u;
  h ^= h >> 16u;
  let rgb = (vec3<u32>(h, h >> 8u, h >> 16u) & vec3<u32>(255u)) % vec3<u32>(192u);
  return vec3<f32>(rgb + vec3<u32>(64u)) / 255.0;
}

fn isNonFinite(v : f32) -> bool {
  return (bitcast<u32>(v) & 0x7f800000u) == 0x7f800000u;
}

// By hand, as integer textures cannot be filtered. A NaN or infinite neighbour
// gives the nearest voxel, so that masked regions do not grow. Sums differences
// from the nearest: a skipped weight then never shifts the value itself, which
// can be large before scl_inter. Mirrors the WebGL2 orient shader.
fn blendRaw(uvw : vec3<f32>, nearest : f32) -> f32 {
  let dimsIn = vec3<i32>(textureDimensions(scalarTex));
  let pos = uvw * vec3<f32>(dimsIn) - 0.5;
  let lo = vec3<i32>(floor(pos));
  let t = pos - vec3<f32>(lo);
  var sum = nearest;
  for (var i = 0; i < 8; i = i + 1) {
    let corner = vec3<i32>(i & 1, (i >> 1u) & 1, i >> 2u);
    let w = mix(1.0 - t, t, vec3<f32>(corner));
    let weight = w.x * w.y * w.z;
    // Rounding on an axis that lines up is not a neighbour.
    if (weight < 0.0001) {
      continue;
    }
    let tc = clamp(lo + corner, vec3<i32>(0), dimsIn - 1);
    let v = f32(textureLoad(scalarTex, tc, 0).r);
    if (isNonFinite(v)) {
      return nearest;
    }
    sum += (v - nearest) * weight;
  }
  return sum;
}

@compute @workgroup_size(8, 8, 4)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let outX = i32(gid.x);
  let outY = i32(gid.y);
  let outZ = i32(gid.z);

  let dimsOut = textureDimensions(rgbaOut);
  if (outX >= i32(dimsOut.x) || outY >= i32(dimsOut.y) || outZ >= i32(dimsOut.z)) {
    return;
  }

  // Convert output voxel to normalized texture coordinates (0-1), center of voxel
  let outUVW = (vec3<f32>(f32(outX), f32(outY), f32(outZ)) + 0.5) / vec3<f32>(dimsOut);

  // Transform from output texture space to input texture space via matrix
  let outPos = vec4<f32>(outUVW, 1.0);
  let inU = dot(u.mtxRow0, outPos);
  let inV = dot(u.mtxRow1, outPos);
  let inW = dot(u.mtxRow2, outPos);

  // Check bounds - set transparent if outside input volume
  if (inU < 0.0 || inU > 1.0 ||
      inV < 0.0 || inV > 1.0 ||
      inW < 0.0 || inW > 1.0) {
    textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), vec4<f32>(0.0, 0.0, 0.0, 0.0));
    return;
  }

  // Convert normalized coords to texel indices (nearest neighbor, matching WebGL2)
  let dimsIn = vec3<f32>(textureDimensions(scalarTex));
  let texelCoord = vec3<i32>(clamp(vec3<f32>(inU, inV, inW) * dimsIn, vec3<f32>(0.0), dimsIn - vec3<f32>(1.0)));

  // Fetch scalar and cast to f32
  let texel = textureLoad(scalarTex, texelCoord, 0);
  if (IS_RGBA) {
    textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), vec4<f32>(texel));
    return;
  }
  var val = f32(texel.r);
  if (u.isSmooth > 0.5) {
    val = blendRaw(vec3<f32>(inU, inV, inW), val);
  }

  // Calibration: calibrated = raw * slope + intercept
  let slope = u.params.x;
  let intercept = u.params.y;
  let calmin = u.params.z;
  let calmax = u.params.w;
  let calminNeg = u.negParams.x;
  let calmaxNeg = u.negParams.y;
  let isAlphaThreshold = u.negParams.z;
  let isColorbarFromZero = u.negParams.w;
  let f = val * slope + intercept;

  // Label colormap: discrete integer index → LUT color
  let isLabel = u.flags.y;
  if (isLabel > 0.5) {
    // Float: an ID may be past the signed 32-bit range.
    let rawLabel = round(f);
    // NaN and infinity: all exponent bits set
    if (isNonFinite(f)) {
      textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), vec4<f32>(0.0));
      return;
    }
    let labelMin = u.flags.z;
    let labelWidth = u.flags.w;
    let labelIdx = rawLabel - labelMin;
    let clampedIdx = i32(clamp(labelIdx, 0.0, labelWidth - 1.0));
    // The LUT wraps into rows of 256 (LABEL_LUT_WIDTH in NVOrient.ts).
    var labelColor = textureLoad(colorMap, vec2<i32>(clampedIdx % 256, clampedIdx / 256), 0);
    if (labelIdx != f32(clampedIdx)) {
      labelColor = vec4<f32>(idColor(rawLabel), u.modFlags.w);
    }
    // Background (usually index 0) and hidden labels. Black too: a base
    // volume's slices ignore alpha.
    if (labelColor.a == 0.0) {
      textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), vec4<f32>(0.0));
      return;
    }
    // Outline mode: keep only voxels on a region boundary. Probe the six
    // neighbours `outline` input voxels away; if every one carries the same
    // label this voxel is interior, so drop it and let the anatomy show
    // through. Neighbours are clamped to the volume, so a region touching the
    // volume edge has no border there. Mirrors the WebGL2 orient shader.
    let outline = u.modFlags.y;
    if (outline > 0.0) {
      let d = i32(max(1.0, round(outline)));
      let hi = vec3<i32>(dimsIn) - vec3<i32>(1);
      var isBoundary = false;
      for (var axis = 0; axis < 3; axis = axis + 1) {
        for (var s = -1; s <= 1; s = s + 2) {
          var probe = texelCoord;
          probe[axis] = clamp(probe[axis] + s * d, 0, hi[axis]);
          let nRaw = f32(textureLoad(scalarTex, probe, 0).r) * slope + intercept;
          if (round(nRaw) != rawLabel) {
            isBoundary = true;
          }
        }
      }
      if (!isBoundary) {
        textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), vec4<f32>(0.0));
        return;
      }
    }
    let overlayOpacityLabel = u.flags.x;
    if (overlayOpacityLabel > 0.0) {
      labelColor.a *= overlayOpacityLabel;
    }
    textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), labelColor);
    return;
  }

  // Positive colormap
  var mn = calmin;
  var mx = calmax;
  if (isAlphaThreshold > 0.5 || isColorbarFromZero > 0.5) {
    mn = 0.0;
  }
  var r = max(0.00001, abs(mx - mn));
  mn = min(mn, mx);
  var txl = (f - mn) / r;
  if (f > mn) {
    txl = max(txl, 2.0 / 256.0);
  }
  var color = textureSampleLevel(colorMap, samp, vec2<f32>(clamp(txl, 0.0, 1.0), 0.5), 0.0);

  // Negative colormap
  mn = calminNeg;
  mx = calmaxNeg;
  if (isAlphaThreshold > 0.5 || isColorbarFromZero > 0.5) {
    mx = 0.0;
  }
  if (calminNeg < calmaxNeg && f < mx) {
    r = max(0.00001, abs(mx - mn));
    mn = min(mn, mx);
    txl = 1.0 - (f - mn) / r;
    txl = max(txl, 2.0 / 256.0);
    color = textureSampleLevel(colorMapNeg, samp, vec2<f32>(clamp(txl, 0.0, 1.0), 0.5), 0.0);
  }

  // Overlay: make alpha binary (fully opaque or fully transparent), unless the
  // overlay is a stacked channel, which keeps its colormap's alpha ramp
  let overlayOpacity = u.flags.x;
  if (overlayOpacity > 0.0 && u.modFlags.z < 0.5) {
    color.a = step(0.00001, color.a);
  }

  // Alpha threshold effects
  if (isAlphaThreshold > 0.5) {
    if (calminNeg != calmaxNeg && f < 0.0 && f > calmaxNeg) {
      color.a = pow(-f / -calmaxNeg, 2.0);
    } else if (f > 0.0 && calmin > 0.0) {
      color.a *= pow(f / calmin, 2.0);
    }
  } else if (isColorbarFromZero > 0.5) {
    if (calminNeg != calmaxNeg && f < 0.0 && f > calmaxNeg) {
      color.a = 0.0;
    } else if (f > 0.0 && calmin > 0.0 && f < calmin) {
      color.a = 0.0;
    }
  }

  // Modulation: scale RGB (mode 1) or alpha (mode 2) by another volume.
  let modMode = i32(u.modFlags.x);
  if (modMode > 0) {
    let mPos = vec4<f32>(outUVW, 1.0);
    let mU = dot(u.modMtxRow0, mPos);
    let mV = dot(u.modMtxRow1, mPos);
    let mW = dot(u.modMtxRow2, mPos);
    var w = 0.0;
    if (mU >= 0.0 && mU <= 1.0 && mV >= 0.0 && mV <= 1.0 && mW >= 0.0 && mW <= 1.0) {
      let modDims = vec3<f32>(textureDimensions(modTex));
      let mc = vec3<i32>(clamp(vec3<f32>(mU, mV, mW) * modDims, vec3<f32>(0.0), modDims - vec3<f32>(1.0)));
      w = textureLoad(modTex, mc, 0).r;
    }
    if (modMode == 1) {
      color = vec4<f32>(color.rgb * w, color.a);
    } else {
      color.a = color.a * w;
    }
  }

  // Bake overlay opacity into alpha for pre-integration
  if (overlayOpacity > 0.0) {
    color.a *= overlayOpacity;
  }

  textureStore(rgbaOut, vec3<i32>(outX, outY, outZ), color);
}
