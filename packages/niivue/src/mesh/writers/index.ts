/**
 * Mesh Writer Registry
 *
 * Writer modules are listed in `_registry.ts`. Each writer module should export:
 *   - extensions: string[] (supported file extensions)
 *   - write: async function(positions, indices, options?) => ArrayBuffer
 */

export type WriteOptions = {
  [key: string]: unknown
}

type MeshWriter = {
  extensions?: string[]
  write: (
    positions: Float32Array,
    indices: Uint32Array,
    options?: WriteOptions,
  ) => Promise<ArrayBuffer>
}

import { createExtensionRegistry } from '@/NVLoader'
import { meshWriterModules } from './_registry'

const registry = createExtensionRegistry<MeshWriter>(meshWriterModules)

export function writeExtensions(): string[] {
  return registry.extensions()
}

export async function writeMesh(
  ext: string,
  positions: Float32Array,
  indices: Uint32Array,
  options?: WriteOptions,
): Promise<ArrayBuffer> {
  const writer = registry.get(ext)
  if (!writer) {
    throw new Error(`No mesh writer available for extension: ${ext}`)
  }
  return writer.write(positions, indices, options)
}
