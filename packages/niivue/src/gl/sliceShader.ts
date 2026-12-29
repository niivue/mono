import { applyGammaGlsl, paqdEaseAlphaGlsl } from './volumeShaderLib'

export const sliceVertShader = `#version 300 es
layout(location=0) in vec3 pos;
uniform int axCorSag;
uniform mat4 mvpMtx;
uniform mat4 frac2mm;
uniform float slice;
uniform vec3 chunkSubOrigin;
uniform vec3 chunkSubSize;
out vec3 texPos;
out vec2 checkerMM;

void main(void) {
  // pos.xy are in 0-1 range; map them into this chunk's in-plane data
  // sub-region of the full-volume [0,1] cube. The depth axis stays at
  // 'slice'. Non-chunked volumes pass chunkSubOrigin 0 / chunkSubSize 1,
  // reducing this to the identity mapping.
  if (axCorSag > 1) {
    // Sagittal: depth = X, in-plane = (Y, Z)
    texPos = vec3(
      slice,
      chunkSubOrigin.y + pos.x * chunkSubSize.y,
      chunkSubOrigin.z + pos.y * chunkSubSize.z);
  } else if (axCorSag > 0) {
    // Coronal: depth = Y, in-plane = (X, Z)
    texPos = vec3(
      chunkSubOrigin.x + pos.x * chunkSubSize.x,
      slice,
      chunkSubOrigin.z + pos.y * chunkSubSize.z);
  } else {
    // Axial: depth = Z, in-plane = (X, Y)
    texPos = vec3(
      chunkSubOrigin.x + pos.x * chunkSubSize.x,
      chunkSubOrigin.y + pos.y * chunkSubSize.y,
      slice);
  }

  // Transform from fractional to mm space, then apply MVP
  vec4 mm = frac2mm * vec4(texPos, 1.0);
  gl_Position = mvpMtx * mm;
  // In-plane mm from the volume corner, along the voxel axes: squares stay
  // square and fixed to the anatomy whatever the voxel shape, zoom or tilt.
  vec3 mmPos = texPos * vec3(length(frac2mm[0].xyz), length(frac2mm[1].xyz), length(frac2mm[2].xyz));
  checkerMM = axCorSag > 1 ? mmPos.yz : axCorSag > 0 ? mmPos.xz : mmPos.xy;
}
`

export const sliceFragShader = `#version 300 es
precision highp int;
precision highp float;

uniform highp sampler3D volume;
uniform highp sampler3D overlay;
uniform float opacity;
uniform float overlayAlphaShader;
uniform float overlayOpacity;  // opacity of overlay volume (0-1)
uniform int isAlphaClipDark;
uniform int isChannelStack;  // >0 = fused channels draw on opaque black, 2 = their colour as is
uniform int isColormapAlphaOn2D;  // >0 = background's baked colormap alpha scales slice opacity
uniform float numVolumes;  // number of loaded volumes (1 = no overlay, 2+ = has overlay)
uniform highp sampler3D drawing;
uniform float drawRimOpacity;
uniform float drawRimWidth;
uniform float numPaqd;
uniform vec4 paqdUniforms;
uniform highp sampler3D paqd;
uniform highp sampler2D paqdLut;
uniform int axCorSag;
uniform int isV1SliceShader;
uniform float overlayOutlineWidth;
uniform float checkerSize;  // checkerboard square in scene units, 0 = off, negative = squares swapped
uniform int isBackgroundMasking;
// Chunked-volume sampling transform. Identity for non-chunked volumes
// (chunkSubOrigin 0, chunkSubSize 1, chunkDataOrigin 0, chunkDataSize 1).
uniform vec3 chunkSubOrigin;
uniform vec3 chunkSubSize;
uniform vec3 chunkDataOrigin;
uniform vec3 chunkDataSize;
// Full volume voxel dims — texture-size-independent (the bound volume
// texture may be a single chunk smaller than the whole volume).
uniform vec3 volumeTexDimsFull;
// Streaming cross-fade weight [0,1]; 1 = fully present (floor / settled chunk).
uniform float fadeAlpha;
// Display-gamma exponent for intensity-derived colour: the reciprocal of
// scene.gamma, times this chunk's per-level brightness compensation.
// 1 = exact no-op.
uniform float invGamma;

in vec3 texPos;
in vec2 checkerMM;
out vec4 color;
${applyGammaGlsl}
// Overlay alpha of the voxel holding pos. The outline classifies whole voxels:
// interpolated alpha reaches 1.0 only between supra-threshold voxel centres,
// which is a zero-width line for a cluster one voxel wide.
float overlayVoxelAlpha(vec3 pos) {
  ivec3 dims = textureSize(overlay, 0);
  return texelFetch(overlay, clamp(ivec3(pos * vec3(dims)), ivec3(0), dims - 1), 0).a;
}
${paqdEaseAlphaGlsl}
void main() {
  // Past the volume edge (mosaic tile): draw nothing, not the clamped edge slice.
  vec3 vox = texPos * volumeTexDimsFull;
  if (any(lessThan(vox, vec3(-0.01))) || any(greaterThan(vox, volumeTexDimsFull + 0.01)))
    discard;
  // Map the full-volume texPos into this chunk's local texture (skips the
  // halo). Identity for non-chunked volumes.
  vec3 volPos =
    (texPos - chunkSubOrigin) / chunkSubSize * chunkDataSize + chunkDataOrigin;
  // Sample background volume
  vec4 background = texture(volume, volPos);
  color = vec4(applyGamma(background.rgb, invGamma), opacity);

  // Opt-in: scale by the colormap alpha the orient prepass baked, so a
  // palette that carries its structure in alpha reads the same in 2D as it
  // does in the 3D ray-march (which always samples this alpha). Off by
  // default, since most colormaps ramp alpha and would gain a 2D fade.
  if (isColormapAlphaOn2D != 0) {
    color.a *= background.a;
  }

  // Handle alpha clipping for dark values (FSLeyes style)
  if ((isAlphaClipDark != 0) && (background.a == 0.0)) {
    color.a = 0.0;
  }

  // Apply overlay alpha modulation
  color.a *= overlayAlphaShader;

  // A channel stack draws opaque, on black, as fluorescence viewers do: its
  // volumes[0] is one of the channels fused into the overlay texture, so the
  // canvas background must not show through.
  if (isChannelStack != 0) {
    color = vec4(0.0, 0.0, 0.0, 1.0);
  }

  // Overlay blending (only when overlay volumes are loaded)
  if (numVolumes > 1.0) {
    {
      vec4 ocolor = texture(overlay, volPos);
      ocolor.a *= overlayOpacity;
      // V1 fiber line visualization: render colored line along fiber direction within each voxel
      if ((isV1SliceShader != 0) && (ocolor.a > 0.0)) {
        uint alpha = uint(ocolor.a * 255.0);
        vec3 xyzFlip = vec3(float((uint(1) & alpha) > uint(0)), float((uint(2) & alpha) > uint(0)), float((uint(4) & alpha) > uint(0)));
        xyzFlip = (xyzFlip * 2.0) - 1.0;
        vec3 v1 = ocolor.rgb;
        v1 = normalize(v1 * xyzFlip);
        vec3 vxl = fract(vox) - 0.5;
        vxl.x = -vxl.x;
        float t = dot(vxl, v1);
        vec3 P = t * v1;
        float dx = length(P - vxl);
        ocolor.a = 1.0 - smoothstep(0.2, 0.25, dx);
        ocolor.a *= length(ocolor.rgb);
        ocolor.rgb = normalize(ocolor.rgb);
        float pan = 0.5;
        if (axCorSag == 0) vxl.z -= pan;
        if (axCorSag == 1) vxl.y -= pan;
        if (axCorSag == 2) vxl.x += pan;
        t = dot(vxl, v1);
        P = t * v1;
        float dx2 = length(P - vxl);
        ocolor.rgb += (dx2 - dx - 0.5 * pan);
      } else {
        // Gamma the colormapped overlay like the background. Skipped in the V1
        // branch above, where rgb is a normalized fiber DIRECTION, not a
        // colour — a pow() there would bend the encoded vector.
        ocolor.rgb = applyGamma(ocolor.rgb, invGamma);
      }
      // Overlay outline: a black border just outside the supra-threshold
      // voxels, so the outline never covers them
      if (overlayOutlineWidth > 0.0) {
        vec3 vx = overlayOutlineWidth / vec3(textureSize(overlay, 0));
        vec3 vxR = vec3(volPos.x+vx.x, volPos.y, volPos.z);
        vec3 vxL = vec3(volPos.x-vx.x, volPos.y, volPos.z);
        vec3 vxA = vec3(volPos.x, volPos.y+vx.y, volPos.z);
        vec3 vxP = vec3(volPos.x, volPos.y-vx.y, volPos.z);
        vec3 vxS = vec3(volPos.x, volPos.y, volPos.z+vx.z);
        vec3 vxI = vec3(volPos.x, volPos.y, volPos.z-vx.z);
        if (overlayVoxelAlpha(volPos) < 1.0) {
          // Sub-threshold voxel: check if any in-plane neighbor is supra-threshold
          float na = 0.0;
          if (axCorSag != 2) { na = max(na, overlayVoxelAlpha(vxR)); na = max(na, overlayVoxelAlpha(vxL)); }
          if (axCorSag != 1) { na = max(na, overlayVoxelAlpha(vxA)); na = max(na, overlayVoxelAlpha(vxP)); }
          if (axCorSag != 0) { na = max(na, overlayVoxelAlpha(vxS)); na = max(na, overlayVoxelAlpha(vxI)); }
          // In-plane diagonal corners
          if (axCorSag == 0) { na = max(na, overlayVoxelAlpha(vec3(volPos.x+vx.x, volPos.y+vx.y, volPos.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x-vx.x, volPos.y+vx.y, volPos.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x+vx.x, volPos.y-vx.y, volPos.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x-vx.x, volPos.y-vx.y, volPos.z))); }
          if (axCorSag == 1) { na = max(na, overlayVoxelAlpha(vec3(volPos.x+vx.x, volPos.y, volPos.z+vx.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x-vx.x, volPos.y, volPos.z+vx.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x+vx.x, volPos.y, volPos.z-vx.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x-vx.x, volPos.y, volPos.z-vx.z))); }
          if (axCorSag == 2) { na = max(na, overlayVoxelAlpha(vec3(volPos.x, volPos.y+vx.y, volPos.z+vx.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x, volPos.y-vx.y, volPos.z+vx.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x, volPos.y+vx.y, volPos.z-vx.z))); na = max(na, overlayVoxelAlpha(vec3(volPos.x, volPos.y-vx.y, volPos.z-vx.z))); }
          if (na >= 1.0) { ocolor = vec4(0.0, 0.0, 0.0, 1.0); }
        }
      }
      if (isChannelStack == 2) ocolor.a = overlayOpacity;
      if (checkerSize != 0.0) {
        // Squares alternate base and overlay, unblended. Background masking
        // clears only the overlay's alpha, and skips bricks: keep the base there.
        vec2 square = floor(checkerMM / abs(checkerSize));
        bool isOdd = fract((square.x + square.y) * 0.5) > 0.25;
        bool isMasked = (isBackgroundMasking != 0) && background.a == 0.0;
        if (isOdd == (checkerSize > 0.0) && !isMasked) {
          bool isClipped = (isAlphaClipDark != 0) && (ocolor.a == 0.0);
          color = vec4(ocolor.rgb, isClipped ? 0.0 : 1.0);
        }
      } else {
        float a = color.a + ocolor.a * (1.0 - color.a);
        if (a > 0.0) {
          color.rgb = mix(color.rgb, ocolor.rgb, ocolor.a / a);
          color.a = a;
        }
      }
    }
  }

  // PAQD blending (raw data with GPU-side LUT lookup + easing)
  // Label indices use nearest-neighbor (texelFetch); probabilities use linear
  // interpolation (texture()) for smooth distance-field boundaries.
  if (numPaqd > 0.0) {
    ivec3 pDims = textureSize(paqd, 0);
    if (pDims.x > 2) {
      // Nearest: label indices (R,G) — interpolating discrete indices is meaningless.
      // Sampled through volPos so a chunked PAQD layer reads its per-chunk
      // texture (volPos is the identity transform for non-chunked volumes).
      ivec3 pCoord = clamp(ivec3(volPos * vec3(pDims)), ivec3(0), pDims - 1);
      vec4 raw = texelFetch(paqd, pCoord, 0);
      // Linear: probabilities (B,A) — smooth distance-field-like alpha
      vec4 smoothProb = texture(paqd, volPos);
      float prob1 = smoothProb.b;
      float prob2 = smoothProb.a;
      float total = prob1 + prob2;
      if (total > 0.004) {
        int idx1 = int(round(raw.r * 255.0));
        int idx2 = int(round(raw.g * 255.0));
        vec4 c1 = texelFetch(paqdLut, ivec2(clamp(idx1, 0, 255), 0), 0);
        vec4 c2 = texelFetch(paqdLut, ivec2(clamp(idx2, 0, 255), 0), 0);
        float w = prob2 / total;
        vec3 prgb = mix(c1.rgb, c2.rgb, w);
        float palpha = paqdEaseAlpha(prob1, paqdUniforms);
        if (palpha > 0.0) {
          // Always blend PAQD in front for 2D slices (background is typically opaque)
          float a = palpha + color.a * (1.0 - palpha);
          color = vec4(mix(color.rgb, prgb, palpha / max(a, 0.001)), a);
        }
      }
    }
  }

  // Discard fully transparent pixels so they don't write to the depth buffer
  // (allows meshes behind transparent slice areas to show through)
  if (color.a <= 0.0) {
    discard;
  }

  // Drawing overlay (nearest-neighbor via texelFetch) — always runs.
  // Sampled through volPos so a chunked drawing layer reads its per-chunk
  // texture (volPos is the identity transform for non-chunked volumes).
  ivec3 drawDims = textureSize(drawing, 0);
  ivec3 drawCoord = clamp(ivec3(volPos * vec3(drawDims)), ivec3(0), drawDims - 1);
  vec4 drawColor = texelFetch(drawing, drawCoord, 0);
  if (drawColor.a > 0.0) {
    float da = drawColor.a;
    if (drawRimOpacity >= 0.0) {
      // One probe drawRimWidth pixels out: a region thinner than that may get no rim.
      vec3 offsetX = dFdx(volPos) * drawRimWidth;
      vec3 offsetY = dFdy(volPos) * drawRimWidth;
      vec3 L = texture(drawing, volPos - offsetX).rgb;
      vec3 R = texture(drawing, volPos + offsetX).rgb;
      vec3 T = texture(drawing, volPos - offsetY).rgb;
      vec3 B = texture(drawing, volPos + offsetY).rgb;
      vec3 drawV = drawColor.rgb;
      if (any(notEqual(L, drawV)) || any(notEqual(R, drawV)) ||
          any(notEqual(T, drawV)) || any(notEqual(B, drawV)))
        da = drawRimOpacity;
    }
    color.rgb = mix(color.rgb, drawColor.rgb, da);
    color.a = max(color.a, drawColor.a);
  }
  // Cross-fade a streaming fine chunk in over the coarse floor: scale only the
  // alpha (straight-alpha blend), so the floor behind shows through until the
  // chunk has fully faded in. 1.0 = no-op (floor draws + settled chunks).
  color.a *= fadeAlpha;
}
`
