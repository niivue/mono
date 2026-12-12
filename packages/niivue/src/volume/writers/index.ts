/**
 * Volume Writer Registry
 *
 * Writer modules are listed in `_registry.ts`. Each writer module should export:
 *   - extensions: string[] (supported file extensions)
 *   - write: async function(hdr, img, options?) => ArrayBuffer
 *
 * Compression (.gz) is handled transparently based on filename.
 */

import * as NVGz from '@/codecs/NVGz'
import * as NVLoader from '@/NVLoader'
import type { NIFTI1, NIFTI2 } from '@/NVTypes'

export type VolumeWriteOptions = {
  [key: string]: unknown
}

type VolumeWriter = {
  extensions?: string[]
  write: (
    hdr: NIFTI1 | NIFTI2,
    img: ArrayBuffer,
    options?: VolumeWriteOptions,
  ) => Promise<ArrayBuffer>
}

import { volumeWriterModules } from './_registry'

const writers =
  NVLoader.createExtensionRegistry<VolumeWriter>(volumeWriterModules)

export const writeExtensions = writers.extensions

export async function writeVolume(
  filename: string,
  hdr: NIFTI1 | NIFTI2,
  img: ArrayBuffer,
  options?: VolumeWriteOptions,
): Promise<ArrayBuffer> {
  const ext = NVLoader.getFileExt(filename)
  const writer = writers.get(ext)
  if (!writer) {
    throw new Error(`No volume writer available for extension: ${ext}`)
  }
  const buffer = await writer.write(hdr, img, options)
  const isGz = filename.toLowerCase().endsWith('.gz')
  if (isGz) {
    const compressed = await NVGz.compress(new Uint8Array(buffer))
    return compressed.buffer as ArrayBuffer
  }
  return buffer
}
