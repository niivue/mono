// The interleaved vertex layout every 3D shape (meshes, the crosshair
// cylinders, the orientation cube) is drawn with on both backends: position
// float32x3, normal float32x3, color unorm8x4.

import { meshNormals } from '@/mesh/normals'
import type { NVMesh } from '@/NVTypes'

/** position(12) + normal(12) + color(4) */
export const BYTES_PER_VERTEX = 28

/** A RangeError, as when packing the vertices runs out of memory. */
export function meshTooLarge(m: NVMesh): RangeError {
  const bytes =
    (m.positions.length / 3) * BYTES_PER_VERTEX + m.indices.length * 4
  return new RangeError(
    `Mesh needs ${Math.round(bytes / 2 ** 20)} MB on the GPU`,
  )
}

/** Pack 0..255 RGBA bytes as little-endian unorm8x4 Uint32 (R in lowest byte). */
export function packRGBA8(r: number, g: number, b: number, a: number): number {
  return (a << 24) | (b << 16) | (g << 8) | r
}

/**
 * Encode an RGBA color in 0..1 as the vertex color field: unorm8x4, R in the
 * lowest byte (little-endian Uint32 read as bytes R, G, B, A).
 */
export function packColor(rgba: number[]): number {
  return packRGBA8(
    Math.round(rgba[0] * 255),
    Math.round(rgba[1] * 255),
    Math.round(rgba[2] * 255),
    Math.round(rgba[3] * 255),
  )
}

/** Byte offset of each field within a vertex. */
export const VERTEX_OFFSET = { position: 0, normal: 12, color: 24 } as const

/** The WebGPU vertex buffer layout of this format (shader locations 0, 1, 2). */
export const VERTEX_BUFFER_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: BYTES_PER_VERTEX,
  attributes: [
    { format: 'float32x3', offset: VERTEX_OFFSET.position, shaderLocation: 0 },
    { format: 'float32x3', offset: VERTEX_OFFSET.normal, shaderLocation: 1 },
    { format: 'unorm8x4', offset: VERTEX_OFFSET.color, shaderLocation: 2 },
  ],
}

/**
 * Interleave positions, normals and packed colors (one per vertex, or one for
 * all) into this layout. Writes into `target` when it is exactly the right
 * size (a reused staging buffer), else allocates.
 */
export function packVertices(
  positions: ArrayLike<number>,
  normals: ArrayLike<number>,
  colors: ArrayLike<number> | number,
  target?: ArrayBuffer,
): ArrayBuffer {
  const numVerts = Math.floor(positions.length / 3)
  const bytes = numVerts * BYTES_PER_VERTEX
  const vertexData =
    target && target.byteLength === bytes ? target : new ArrayBuffer(bytes)
  const f32 = new Float32Array(vertexData)
  const u32 = new Uint32Array(vertexData)
  for (let i = 0; i < numVerts; i++) {
    const offset = (i * BYTES_PER_VERTEX) / 4
    f32[offset] = positions[i * 3] ?? 0
    f32[offset + 1] = positions[i * 3 + 1] ?? 0
    f32[offset + 2] = positions[i * 3 + 2] ?? 0
    f32[offset + 3] = normals[i * 3] ?? 0
    f32[offset + 4] = normals[i * 3 + 1] ?? 0
    f32[offset + 5] = normals[i * 3 + 2] ?? 0
    u32[offset + 6] = typeof colors === 'number' ? colors : colors[i]
  }
  return vertexData
}

/**
 * Interleave a mesh's positions, normals (cached per geometry by `meshNormals`)
 * and packed colors into the vertex layout both backends draw. Writes into
 * `target` when it is exactly the right size (a reused staging buffer).
 */
export function packMeshVertices(
  meshData: NVMesh,
  target?: ArrayBuffer,
): ArrayBuffer {
  return packVertices(
    meshData.positions,
    meshNormals(meshData),
    meshData.colors,
    target,
  )
}

const _meshStaging = new WeakMap<object, ArrayBuffer>()

/**
 * Reused per-mesh interleaved staging buffer for live vertex updates, avoiding
 * an allocation on every animated frame. Callers copy out synchronously.
 */
export function stagingForMesh(gpu: object, meshData: NVMesh): ArrayBuffer {
  const packed = packMeshVertices(meshData, _meshStaging.get(gpu))
  _meshStaging.set(gpu, packed)
  return packed
}
