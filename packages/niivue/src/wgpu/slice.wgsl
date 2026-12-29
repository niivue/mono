struct SliceUniforms {
    mvpMtx: mat4x4f,
    frac2mm: mat4x4f,
    opacity: f32,
    overlayAlphaShader: f32,
    slice: f32,
    overlayOpacity: f32,          // opacity of overlay volume (0-1)
    axCorSag: i32,
    isAlphaClipDark: i32,
    numVolumes: f32,              // number of loaded volumes (1 = no overlay, 2+ = has overlay)
    drawRimOpacity: f32,          // <0 = disabled, >=0 = edge voxels use this alpha
    numPaqd: f32,                 // >0 = PAQD overlay loaded
    isV1SliceShader: i32,         // >0 = render fiber lines from RGBA overlay direction
    overlayOutlineWidth: f32,     // >0 = draw black outline at overlay threshold boundary
    isColormapAlphaOn2D: i32,     // >0 = background's baked colormap alpha scales slice opacity
    paqdUniforms: vec4f,          // easing parameters: [t0, t1, y1, y2]
    // Chunked-volume sampling transform. Identity for non-chunked volumes
    // (chunkSubOrigin 0, chunkSubSize 1, chunkDataOrigin 0, chunkDataSize 1).
    chunkSubOrigin: vec3f,
    // Display-gamma exponent for intensity-derived colour, in chunkSubOrigin's
    // trailing pad lane (byte 204 / float 51) so no later vec3f offset moves.
    // The reciprocal of scene.gamma, times this chunk's per-level brightness
    // compensation. 1 = exact no-op.
    invGamma: f32,
    chunkSubSize: vec3f,
    // >0 = a channel stack: its fused channels draw on opaque black, 2 =
    // their colour as is; in chunkSubSize's trailing pad lane (float 55).
    isChannelStack: i32,
    chunkDataOrigin: vec3f,
    drawRimWidth: f32,            // rim probe distance in pixels, chunkDataOrigin's pad lane (float 59)
    chunkDataSize: vec3f,
    checkerSize: f32,             // checkerboard square in scene units, 0 = off, negative = squares swapped; chunkDataSize's pad lane (float 63)
    volumeTexDimsFull: vec3f,     // full volume voxel dims (texture-size-independent)
    fadeAlpha: f32,               // streaming cross-fade weight [0,1]; 1 = fully present
    isBackgroundMasking: i32,
};

@group(0) @binding(0) var<uniform> u: SliceUniforms;
@group(0) @binding(1) var volume: texture_3d<f32>;
@group(0) @binding(2) var overlay: texture_3d<f32>;
@group(0) @binding(3) var texSampler: sampler;
@group(0) @binding(4) var drawing: texture_3d<f32>;
@group(0) @binding(5) var paqdTex: texture_3d<f32>;
@group(0) @binding(6) var paqdLutTex: texture_2d<f32>;
@group(0) @binding(7) var paqdSampler: sampler;  // always linear, for smooth PAQD probabilities
@group(0) @binding(8) var overlaySampler: sampler;  // the overlay's 2D filter, independent of the background's

struct VertexOutput {
    @builtin(position) position: vec4f,
    @location(0) texPos: vec3f,
    @location(1) checkerMM: vec2f,
};

@vertex
fn vertex_main(@builtin(vertex_index) vIdx: u32) -> VertexOutput {
    // Define quad vertices: 0, 1, 2, 3 -> (0,0), (1,0), (0,1), (1,1) in triangle strip order
    var pos = vec2f(0.0);
    if (vIdx == 1u) { pos.x = 1.0; }
    else if (vIdx == 2u) { pos.y = 1.0; }
    else if (vIdx == 3u) { pos.x = 1.0; pos.y = 1.0; }

    // pos.xy in [0,1] map into this chunk's in-plane data sub-region of the
    // full-volume [0,1] cube; the depth axis stays at u.slice. Non-chunked
    // volumes pass chunkSubOrigin 0 / chunkSubSize 1 (identity mapping).
    var texPos: vec3f;
    if (u.axCorSag > 1) {
        // Sagittal: depth = X, in-plane = (Y, Z)
        texPos = vec3f(
            u.slice,
            u.chunkSubOrigin.y + pos.x * u.chunkSubSize.y,
            u.chunkSubOrigin.z + pos.y * u.chunkSubSize.z);
    } else if (u.axCorSag > 0) {
        // Coronal: depth = Y, in-plane = (X, Z)
        texPos = vec3f(
            u.chunkSubOrigin.x + pos.x * u.chunkSubSize.x,
            u.slice,
            u.chunkSubOrigin.z + pos.y * u.chunkSubSize.z);
    } else {
        // Axial: depth = Z, in-plane = (X, Y)
        texPos = vec3f(
            u.chunkSubOrigin.x + pos.x * u.chunkSubSize.x,
            u.chunkSubOrigin.y + pos.y * u.chunkSubSize.y,
            u.slice);
    }

    // Transform from fractional to mm space, then apply MVP
    let mm = u.frac2mm * vec4f(texPos, 1.0);

    var out: VertexOutput;
    out.position = u.mvpMtx * mm;
    out.texPos = texPos;
    // In-plane mm from the volume corner, along the voxel axes: squares stay
    // square and fixed to the anatomy whatever the voxel shape, zoom or tilt.
    let mmPos = texPos * vec3f(length(u.frac2mm[0].xyz), length(u.frac2mm[1].xyz), length(u.frac2mm[2].xyz));
    out.checkerMM = select(select(mmPos.xy, mmPos.xz, u.axCorSag > 0), mmPos.yz, u.axCorSag > 1);
    return out;
}

// Overlay alpha of the voxel holding pos. The outline classifies whole voxels:
// interpolated alpha reaches 1.0 only between supra-threshold voxel centres,
// which is a zero-width line for a cluster one voxel wide.
fn overlayVoxelAlpha(pos: vec3f) -> f32 {
    let dims = vec3i(textureDimensions(overlay, 0));
    return textureLoad(overlay, clamp(vec3i(pos * vec3f(dims)), vec3i(0), dims - 1), 0).a;
}

@fragment
fn fragment_main(in: VertexOutput) -> @location(0) vec4f {
    // Past the volume edge (mosaic tile): draw nothing, not the clamped edge slice.
    let vox = in.texPos * u.volumeTexDimsFull;
    if (any(vox < vec3f(-0.01)) || any(vox > u.volumeTexDimsFull + 0.01)) {
        discard;
    }
    // Map the full-volume texPos into this chunk's local texture (skips the
    // halo). Identity for non-chunked volumes.
    let volPos = (in.texPos - u.chunkSubOrigin) / u.chunkSubSize
        * u.chunkDataSize + u.chunkDataOrigin;
    // Sample background volume (use textureSampleLevel to avoid uniform control flow issues)
    let background = textureSampleLevel(volume, texSampler, volPos, 0.0);
    var color = vec4f(applyGamma(background.rgb, u.invGamma), u.opacity);

    // Opt-in: scale by the colormap alpha the orient prepass baked, so a
    // palette that carries its structure in alpha reads the same in 2D as it
    // does in the 3D ray-march (which always samples this alpha). Off by
    // default, since most colormaps ramp alpha and would gain a 2D fade.
    if (u.isColormapAlphaOn2D != 0) {
        color.a *= background.a;
    }

    // Handle alpha clipping for dark values (FSLeyes style)
    if (u.isAlphaClipDark != 0 && background.a == 0.0) {
        color.a = 0.0;
    }

    // Apply overlay alpha modulation
    color.a *= u.overlayAlphaShader;

    // A channel stack draws opaque, on black, as fluorescence viewers do: its
    // volumes[0] is one of the channels fused into the overlay texture, so
    // the canvas background must not show through.
    if (u.isChannelStack != 0) {
        color = vec4f(0.0, 0.0, 0.0, 1.0);
    }

    // Overlay blending (only when overlay volumes are loaded)
    if (u.numVolumes > 1.0) {
        {
            var ocolor = textureSampleLevel(overlay, overlaySampler, volPos, 0.0);
            ocolor.a *= u.overlayOpacity;
            // V1 fiber line visualization: render colored line along fiber direction within each voxel
            if (u.isV1SliceShader != 0 && ocolor.a > 0.0) {
                // Decode sign polarity from alpha's 3 least-significant bits
                let alpha = u32(ocolor.a * 255.0);
                var xyzFlip = vec3f(f32((alpha & 1u) > 0u), f32((alpha & 2u) > 0u), f32((alpha & 4u) > 0u));
                xyzFlip = xyzFlip * 2.0 - 1.0;
                let v1dir = normalize(ocolor.rgb * xyzFlip);
                var vxl = fract(vox) - 0.5;
                vxl.x = -vxl.x;
                var t = dot(vxl, v1dir);
                var P = t * v1dir;
                let dx = length(P - vxl);
                ocolor.a = (1.0 - smoothstep(0.2, 0.25, dx)) * length(ocolor.rgb);
                ocolor = vec4f(normalize(ocolor.rgb), ocolor.a);
                // Depth shading: compare distance half a voxel closer to viewer
                let pan = 0.5;
                if (u.axCorSag == 0) { vxl.z -= pan; }
                if (u.axCorSag == 1) { vxl.y -= pan; }
                if (u.axCorSag == 2) { vxl.x += pan; }
                t = dot(vxl, v1dir);
                P = t * v1dir;
                let dx2 = length(P - vxl);
                ocolor = vec4f(ocolor.rgb + vec3f(dx2 - dx - 0.5 * pan), ocolor.a);
            } else {
                // Gamma the colormapped overlay like the background. Skipped in
                // the V1 branch above, where rgb is a normalized fiber
                // DIRECTION, not a colour — a pow() there would bend the
                // encoded vector.
                ocolor = vec4f(applyGamma(ocolor.rgb, u.invGamma), ocolor.a);
            }
            // Overlay outline: a black border just outside the supra-threshold
            // voxels, so the outline never covers them
            if (u.overlayOutlineWidth > 0.0) {
                let vx = u.overlayOutlineWidth / vec3f(textureDimensions(overlay, 0));
                let vxR = vec3f(volPos.x + vx.x, volPos.y, volPos.z);
                let vxL = vec3f(volPos.x - vx.x, volPos.y, volPos.z);
                let vxA = vec3f(volPos.x, volPos.y + vx.y, volPos.z);
                let vxP = vec3f(volPos.x, volPos.y - vx.y, volPos.z);
                let vxS = vec3f(volPos.x, volPos.y, volPos.z + vx.z);
                let vxI = vec3f(volPos.x, volPos.y, volPos.z - vx.z);
                if (overlayVoxelAlpha(volPos) < 1.0) {
                    // Sub-threshold voxel: check if any in-plane neighbor is supra-threshold
                    var na = 0.0;
                    if (u.axCorSag != 2) { na = max(na, overlayVoxelAlpha(vxR)); na = max(na, overlayVoxelAlpha(vxL)); }
                    if (u.axCorSag != 1) { na = max(na, overlayVoxelAlpha(vxA)); na = max(na, overlayVoxelAlpha(vxP)); }
                    if (u.axCorSag != 0) { na = max(na, overlayVoxelAlpha(vxS)); na = max(na, overlayVoxelAlpha(vxI)); }
                    // In-plane diagonal corners
                    if (u.axCorSag == 0) { na = max(na, overlayVoxelAlpha(vec3f(volPos.x + vx.x, volPos.y + vx.y, volPos.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x - vx.x, volPos.y + vx.y, volPos.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x + vx.x, volPos.y - vx.y, volPos.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x - vx.x, volPos.y - vx.y, volPos.z))); }
                    if (u.axCorSag == 1) { na = max(na, overlayVoxelAlpha(vec3f(volPos.x + vx.x, volPos.y, volPos.z + vx.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x - vx.x, volPos.y, volPos.z + vx.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x + vx.x, volPos.y, volPos.z - vx.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x - vx.x, volPos.y, volPos.z - vx.z))); }
                    if (u.axCorSag == 2) { na = max(na, overlayVoxelAlpha(vec3f(volPos.x, volPos.y + vx.y, volPos.z + vx.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x, volPos.y - vx.y, volPos.z + vx.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x, volPos.y + vx.y, volPos.z - vx.z))); na = max(na, overlayVoxelAlpha(vec3f(volPos.x, volPos.y - vx.y, volPos.z - vx.z))); }
                    if (na >= 1.0) { ocolor = vec4f(0.0, 0.0, 0.0, 1.0); }
                }
            }
            // 2: the fused colour is already linear, its alpha is for 3D
            if (u.isChannelStack == 2) { ocolor.a = u.overlayOpacity; }
            if (u.checkerSize != 0.0) {
                // Squares alternate base and overlay, unblended. Background masking
                // clears only the overlay's alpha, and skips bricks: keep the base there.
                let square = floor(in.checkerMM / abs(u.checkerSize));
                let isOdd = fract((square.x + square.y) * 0.5) > 0.25;
                let isMasked = u.isBackgroundMasking != 0 && background.a == 0.0;
                if (isOdd == (u.checkerSize > 0.0) && !isMasked) {
                    let isClipped = u.isAlphaClipDark != 0 && ocolor.a == 0.0;
                    color = vec4f(ocolor.rgb, select(1.0, 0.0, isClipped));
                }
            } else {
                let a = color.a + ocolor.a * (1.0 - color.a);
                if (a > 0.0) {
                    color = vec4f(mix(color.rgb, ocolor.rgb, ocolor.a / a), a);
                }
            }
        }
    }

    // PAQD blending (raw data with GPU-side LUT lookup + easing)
    // Label indices use nearest-neighbor (textureLoad); probabilities use linear
    // interpolation (textureSampleLevel) for smooth distance-field boundaries.
    if (u.numPaqd > 0.0) {
        let pDims = vec3i(textureDimensions(paqdTex, 0));
        if (pDims.x > 2) {
            // Nearest: label indices (R,G) — interpolating discrete indices is meaningless.
            // Sampled through volPos so a chunked PAQD layer reads its per-chunk
            // texture (volPos is the identity transform for non-chunked volumes).
            let pCoord = clamp(vec3i(volPos * vec3f(pDims)), vec3i(0), pDims - 1);
            let raw = textureLoad(paqdTex, pCoord, 0);
            // Linear: probabilities (B,A) — smooth distance-field-like alpha
            let smoothProb = textureSampleLevel(paqdTex, paqdSampler, volPos, 0.0);
            let prob1 = smoothProb.b;
            let prob2 = smoothProb.a;
            let total = prob1 + prob2;
            if (total > 0.004) {
                let idx1 = i32(round(raw.r * 255.0));
                let idx2 = i32(round(raw.g * 255.0));
                let c1 = textureLoad(paqdLutTex, vec2i(clamp(idx1, 0, 255), 0), 0);
                let c2 = textureLoad(paqdLutTex, vec2i(clamp(idx2, 0, 255), 0), 0);
                let w = prob2 / total;
                let prgb = mix(c1.rgb, c2.rgb, w);
                let palpha = paqdEaseAlpha(prob1, u.paqdUniforms);
                if (palpha > 0.0) {
                    // Always blend PAQD in front for 2D slices (background is typically opaque)
                    let a = palpha + color.a * (1.0 - palpha);
                    color = vec4f(mix(color.rgb, prgb, palpha / max(a, 0.001)), a);
                }
            }
        }
    }

    // Discard fully transparent pixels so they don't write to the depth buffer
    // (allows meshes behind transparent slice areas to show through)
    if (color.a <= 0.0) {
        discard;
    }

    // Drawing overlay (nearest-neighbor via textureLoad) — always runs.
    // Sampled through volPos so a chunked drawing layer reads its per-chunk
    // texture (volPos is the identity transform for non-chunked volumes).
    // dpdx/dpdy must be in uniform control flow, so compute before branching
    // Probing one point drawRimWidth pixels out keeps the rim at 4 taps; a
    // region thinner than the width can be stepped over (no rim there).
    let drawOffsetX = dpdx(volPos) * u.drawRimWidth;
    let drawOffsetY = dpdy(volPos) * u.drawRimWidth;
    let drawDims = vec3i(textureDimensions(drawing, 0));
    let drawCoord = vec3i(volPos * vec3f(drawDims));
    let drawColor = textureLoad(drawing, clamp(drawCoord, vec3i(0), drawDims - 1), 0);
    if (drawColor.a > 0.0) {
        var da = drawColor.a;
        if (u.drawRimOpacity >= 0.0) {
            let L = textureLoad(drawing, clamp(vec3i((volPos - drawOffsetX) * vec3f(drawDims)), vec3i(0), drawDims - 1), 0);
            let R = textureLoad(drawing, clamp(vec3i((volPos + drawOffsetX) * vec3f(drawDims)), vec3i(0), drawDims - 1), 0);
            let T = textureLoad(drawing, clamp(vec3i((volPos - drawOffsetY) * vec3f(drawDims)), vec3i(0), drawDims - 1), 0);
            let B = textureLoad(drawing, clamp(vec3i((volPos + drawOffsetY) * vec3f(drawDims)), vec3i(0), drawDims - 1), 0);
            if (any(L.rgb != drawColor.rgb) || any(R.rgb != drawColor.rgb) ||
                any(T.rgb != drawColor.rgb) || any(B.rgb != drawColor.rgb)) {
                da = u.drawRimOpacity;
            }
        }
        color = vec4f(mix(color.rgb, drawColor.rgb, da), max(color.a, drawColor.a));
    }
    // Cross-fade a streaming fine chunk in over the coarse floor: scale only the
    // alpha (straight-alpha blend), so the floor behind shows through until the
    // chunk has fully faded in. 1.0 = no-op (floor draws + settled chunks).
    color.a = color.a * u.fadeAlpha;
    return color;
}
