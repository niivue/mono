import { colormapKey, drawingColorMap, makeLabelLut } from '@/cmap/NVCmaps'
import type { VoxelBox } from '@/drawing/voxelBox'
import type { ColorMap, LUT } from '@/NVTypes'
import type { ChunkPlan, Vec3i } from '@/volume/chunking'
import { extractChunkBytes } from '@/volume/orientChunked'

/**
 * Each label's RGBA as one native-endian u32, indexed by label. Label 0 and
 * labels outside the LUT are transparent.
 */
function labelColors(
  lut: Uint8ClampedArray,
  lutMin: number,
  opacity: number,
): Uint32Array {
  const bytes = new Uint8Array(256 * 4)
  const alphaScale = Math.min(Math.max(opacity, 0), 1)
  for (let label = 1; label < 256; label++) {
    const lutIdx = (label - lutMin) * 4
    if (lutIdx < 0 || lutIdx + 3 >= lut.length) continue
    const o = label * 4
    bytes[o] = lut[lutIdx]
    bytes[o + 1] = lut[lutIdx + 1]
    bytes[o + 2] = lut[lutIdx + 2]
    bytes[o + 3] = Math.round(lut[lutIdx + 3] * alphaScale)
  }
  return new Uint32Array(bytes.buffer)
}

/**
 * Convert a drawing bitmap (label indices) to RGBA in `rgba`, an array of
 * `4 * drawBitmap.length` bytes that the caller keeps. With `box` (inclusive,
 * inside the `dims` grid) only those voxels are written, erased ones included,
 * so `rgba` stays current after an edit that touched nothing else.
 */
export function drawingBitmapToRGBAInto(
  drawBitmap: Uint8Array,
  rgba: Uint8Array,
  lut: Uint8ClampedArray,
  lutMin: number,
  opacity: number,
  dims?: readonly [number, number, number],
  box?: VoxelBox | null,
): void {
  const colors = labelColors(lut, lutMin, opacity)
  const out = new Uint32Array(rgba.buffer, rgba.byteOffset, drawBitmap.length)
  if (!dims || !box) {
    for (let i = 0; i < drawBitmap.length; i++) out[i] = colors[drawBitmap[i]]
    return
  }
  const [dx, dy] = dims
  for (let z = box.min[2]; z <= box.max[2]; z++) {
    for (let y = box.min[1]; y <= box.max[1]; y++) {
      const row = (z * dy + y) * dx
      for (let i = row + box.min[0]; i <= row + box.max[0]; i++) {
        out[i] = colors[drawBitmap[i]]
      }
    }
  }
}

/**
 * Convert a drawing bitmap (label indices) to an RGBA Uint8Array using a label colormap LUT.
 * Index 0 is always transparent.
 */
export function drawingBitmapToRGBA(
  drawBitmap: Uint8Array,
  lut: Uint8ClampedArray,
  lutMin: number,
  opacity: number,
): Uint8Array {
  const rgba = new Uint8Array(drawBitmap.length * 4)
  drawingBitmapToRGBAInto(drawBitmap, rgba, lut, lutMin, opacity)
  return rgba
}

/**
 * Build a cached label LUT from a drawing colormap JSON definition.
 */
export function buildDrawingLut(cm: ColorMap): LUT {
  return makeLabelLut(cm)
}

/** An owner's cached drawing LUT and the {@link colormapKey} it was built for. */
export type DrawingLutCache = { _drawLut: LUT | null; _drawLutKey?: string }

/**
 * `owner`'s drawing LUT for colormap `name`, rebuilt when the name changes or
 * the name is re-registered.
 */
export function drawingLut(owner: DrawingLutCache, name: string): LUT {
  const key = colormapKey(name)
  if (!owner._drawLut || owner._drawLutKey !== key) {
    owner._drawLut = makeLabelLut(drawingColorMap(name))
    owner._drawLutKey = key
  }
  return owner._drawLut
}

/** A box of the drawing's RGBA, cut out for a sub-texture upload. */
export type DrawingBoxUpload = { origin: Vec3i; size: Vec3i; bytes: Uint8Array }

/**
 * The part of the whole-volume `rgba` inside `box` (inclusive, within `dims`):
 * what a pen stroke re-uploads into a single drawing texture.
 */
export function drawingBoxUpload(
  rgba: Uint8Array,
  dims: number[],
  box: VoxelBox,
): DrawingBoxUpload {
  const origin: Vec3i = [box.min[0], box.min[1], box.min[2]]
  const size: Vec3i = [
    box.max[0] - box.min[0] + 1,
    box.max[1] - box.min[1] + 1,
    box.max[2] - box.min[2] + 1,
  ]
  // The whole grid is already contiguous: no copy.
  if (size[0] === dims[0] && size[1] === dims[1] && size[2] === dims[2])
    return { origin, size, bytes: rgba }
  const bytes = extractChunkBytes(
    rgba,
    [dims[0], dims[1], dims[2]],
    4,
    origin,
    size,
  )
  return { origin, size, bytes }
}

/**
 * The drawing chunks to upload, each with its RGBA bytes cut out of the
 * whole-volume `rgba`: every chunk, or only `dirtyChunks` when the existing
 * chunk textures are reused (a pen stroke re-uploads just what it touched).
 */
export function* drawingChunkUploads(
  rgba: Uint8Array,
  dims: number[],
  plan: ChunkPlan,
  reuse: boolean,
  dirtyChunks: readonly number[] | undefined,
): Generator<[number, Uint8Array, Vec3i]> {
  const volumeDims: Vec3i = [dims[0], dims[1], dims[2]]
  const indices =
    reuse && dirtyChunks
      ? dirtyChunks
      : Array.from({ length: plan.chunks.length }, (_, i) => i)
  for (const i of indices) {
    const desc = plan.chunks[i]
    const bytes = extractChunkBytes(
      rgba,
      volumeDims,
      4,
      desc.texOrigin,
      desc.texDims,
    )
    yield [i, bytes, desc.texDims]
  }
}
