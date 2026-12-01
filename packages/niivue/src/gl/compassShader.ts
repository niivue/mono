// Slice compasses (mirrors wgpu/compass.wgsl).
export const compassVertShader = `#version 300 es
precision highp float;
uniform mat4 mvp;
uniform vec4 slice;
uniform int stage;
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec4 color;
out vec3 vColor;
out vec3 vNormal;
out float vHeight;

void main() {
  vColor = color.rgb;
  vNormal = normal;
  vHeight = dot(slice.xyz, position);
  gl_Position = mvp * vec4(position, 1.0);
  // Reset: clear the scene's depth behind the compass
  if (stage == 0) gl_Position.z = 1.0;
}
`

export const compassFragShader = `#version 300 es
precision highp float;
uniform highp vec4 slice;
uniform highp vec4 toCamera;
uniform highp int stage;
in vec3 vColor;
in vec3 vNormal;
in float vHeight;
out vec4 fragColor;

void main() {
  if (stage == 1 && vHeight < 0.0) discard;
  if (stage == 2 && vHeight >= 0.0) discard;
  float light = 0.6 + 0.4 * max(dot(normalize(vNormal), toCamera.xyz), 0.0);
  fragColor = vec4(vColor * light, stage == 2 ? slice.w : 1.0);
}
`
