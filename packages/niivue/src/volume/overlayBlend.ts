import { OVERLAY_ALPHA_BLEND, OVERLAY_COLOR_BLEND } from '@/NVConstants'

/**
 * Blend multiple overlay RGBA8 textures into one. Per voxel, accumulates the
 * premultiplied colour P, alpha sum S, max alpha M and union alpha
 * U = 1 - prod(1 - a); `alphaBlend` picks the output alpha A (M, min(1, S) or
 * U) and `colorBlend` the output colour (P / A, the weighted mean P / S, or
 * P / U). For colour OVER, P is composited in order (P = P(1 - a) + c a), so
 * later overlays cover earlier ones; for colour MAX, P keeps the per-component
 * max (P = max(P, c a)), so a faint overlay never dims a bright one, as
 * vole-core fuses channels. Every mode but OVER is commutative. The
 * result is un-premultiplied so render/slice shaders work unchanged. Each
 * overlay's opacity is already baked into its alpha by the orient shader.
 * With `colorWeights` (stackColorWeights) each overlay's colour counts by the
 * larger of its alpha and its entry, and the output colour is P itself.
 * Mirrors blendOverlaysGPU in wgpu/blendOverlays.ts.
 */
export function blendOverlayData(
  overlays: Uint8Array[],
  dims: number[],
  alphaBlend: number = OVERLAY_ALPHA_BLEND.MAX,
  colorBlend: number = OVERLAY_COLOR_BLEND.ADDITIVE,
  colorWeights?: readonly number[],
): Uint8Array {
  const nVoxels = dims[0] * dims[1] * dims[2]
  const isOrdered = colorBlend === OVERLAY_COLOR_BLEND.OVER
  const isMax = colorBlend === OVERLAY_COLOR_BLEND.MAX
  const cw = colorWeights ?? overlays.map(() => 0)
  const result = new Uint8Array(nVoxels * 4)
  for (let j = 0; j < nVoxels * 4; j += 4) {
    let r = 0
    let g = 0
    let b = 0
    let sum = 0
    let max = 0
    let union = 0
    for (let k = 0; k < overlays.length; k++) {
      const data = overlays[k]
      const a = data[j + 3] / 255
      if (a <= 0) continue
      const c = Math.max(a, cw[k])
      if (isMax) {
        r = Math.max(r, (data[j] / 255) * c)
        g = Math.max(g, (data[j + 1] / 255) * c)
        b = Math.max(b, (data[j + 2] / 255) * c)
      } else {
        const keep = isOrdered ? 1 - a : 1
        r = r * keep + (data[j] / 255) * c
        g = g * keep + (data[j + 1] / 255) * c
        b = b * keep + (data[j + 2] / 255) * c
      }
      sum += a
      max = Math.max(max, a)
      union += a - union * a
    }
    if (sum <= 0) continue
    const alpha =
      alphaBlend === OVERLAY_ALPHA_BLEND.ADDITIVE
        ? Math.min(sum, 1)
        : alphaBlend === OVERLAY_ALPHA_BLEND.UNION
          ? union
          : max
    const norm = colorWeights
      ? 1
      : colorBlend === OVERLAY_COLOR_BLEND.MEAN
        ? sum
        : isOrdered
          ? union
          : alpha
    result[j] = Math.min(Math.round((r / norm) * 255), 255)
    result[j + 1] = Math.min(Math.round((g / norm) * 255), 255)
    result[j + 2] = Math.min(Math.round((b / norm) * 255), 255)
    result[j + 3] = Math.round(alpha * 255)
  }
  return result
}

/** Scale an RGBA8 buffer's alpha by `weight` in place (a no-op at 1). */
export function weightAlpha(data: Uint8Array, weight: number): Uint8Array {
  if (weight === 1) return data
  for (let j = 3; j < data.length; j += 4)
    data[j] = Math.round(data[j] * weight)
  return data
}
