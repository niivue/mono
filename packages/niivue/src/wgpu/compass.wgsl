// Slice compasses (mirrors gl/compassShader.ts).
struct Uniforms {
    mvp: mat4x4f,
    // xyz: slice normal toward the camera, w: opacity of the hidden part
    slice: vec4f,
    toCamera: vec4f,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VertexOutput {
    // The last pass tests for equal depth
    @builtin(position) @invariant position: vec4f,
    @location(0) color: vec3f,
    @location(1) normal: vec3f,
    @location(2) height: f32,
};

@vertex
fn vertex_main(
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec4f
) -> VertexOutput {
    var out: VertexOutput;
    out.color = color.rgb;
    out.normal = normal;
    out.height = dot(u.slice.xyz, position);
    out.position = u.mvp * vec4f(position, 1.0);
    return out;
}

// Clears the scene's depth behind the compass
@vertex
fn vertex_reset(@location(0) position: vec3f) -> @builtin(position) vec4f {
    let p = u.mvp * vec4f(position, 1.0);
    return vec4f(p.xy, 1.0, 1.0);
}

// The pass's pipelines all need its color target, even to write only depth
@fragment
fn fragment_reset() {}

fn shade(in: VertexOutput, alpha: f32) -> vec4f {
    let light = 0.6 + 0.4 * max(dot(normalize(in.normal), u.toCamera.xyz), 0.0);
    return vec4f(in.color * light, alpha);
}

@fragment
fn fragment_main(in: VertexOutput) -> @location(0) vec4f {
    if (in.height < 0.0) { discard; }
    return shade(in, 1.0);
}

@fragment
fn fragment_hidden(in: VertexOutput) -> @location(0) vec4f {
    if (in.height >= 0.0) { discard; }
    return shade(in, u.slice.w);
}
