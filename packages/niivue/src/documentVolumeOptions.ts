import type { NVDocumentVolume } from '@/NVDocument'
import type { ImageFromUrlOptions } from '@/NVTypes'

/** Shared volume display fields serialized and restored across NVD documents. */
export const VOLUME_DISPLAY_KEYS = [
  'colormap',
  'colormapNegative',
  'isColormapInverted',
  'isNearestInterpolation',
  'atlasOutline',
  'isColormapAlphaKept',
  'opacity',
  'calMin',
  'calMax',
  'calMinNeg',
  'calMaxNeg',
  'colormapType',
  'isTransparentBelowCalMin',
  'modulateAlpha',
  'isColorbarVisible',
] as const

/** Shared mesh display fields serialized and restored across NVD documents. */
export const MESH_DISPLAY_KEYS = [
  'url',
  'name',
  'opacity',
  'shaderType',
  'sliceShaderType',
  'color',
  'isColorbarVisible',
  'anatomicalStructurePrimary',
] as const

/** Shared mesh-layer display fields serialized and restored across NVD documents. */
export const MESH_LAYER_DISPLAY_KEYS = [
  'name',
  'colormap',
  'colormapNegative',
  'calMin',
  'calMax',
  'calMinNeg',
  'calMaxNeg',
  'opacity',
  'isColorbarVisible',
  'isColormapInverted',
  'colormapType',
  'isTransparentBelowCalMin',
  'isTransparentAboveCalMax',
  'isZeroTransparent',
  'isAdditiveBlend',
  'nFrame4D',
  'frame4D',
  'outlineWidth',
] as const

/** Copy each key from `src` to `dst` when `src[key] !== undefined`. */
export function copyDefined<T extends object, S extends object>(
  dst: T,
  src: S,
  keys: readonly (keyof T & keyof S)[],
): T {
  const out = dst as Record<string, unknown>
  const input = src as Record<string, unknown>
  for (const key of keys) {
    const val = input[key as string]
    if (val !== undefined) out[key as string] = val
  }
  return dst
}

/** Pick all listed keys (preserving explicit `undefined` values for CBOR/JSON parity). */
export function pickKeys<S extends object, K extends keyof S>(
  src: S,
  keys: readonly K[],
): Pick<S, K> {
  const out: Record<string, unknown> = {}
  const input = src as Record<string, unknown>
  for (const key of keys) out[key as string] = input[key as string]
  return out as Pick<S, K>
}

const URL_VOLUME_OPTION_KEYS = [
  'name',
  ...VOLUME_DISPLAY_KEYS,
  'hiddenLabels',
  'selectedLabels',
  'visible',
] as const

/**
 * Build the `addVolume` options for a URL-referenced document volume, forwarding
 * only the fields the document actually specifies so omitted calMin/calMax do not
 * clobber the window nii2volume computes at load.
 */
export function urlVolumeOptions(v: NVDocumentVolume): ImageFromUrlOptions {
  if (v.url === undefined) {
    throw new Error('urlVolumeOptions requires a document volume with a url')
  }
  return copyDefined(
    { url: v.url } as ImageFromUrlOptions,
    v,
    URL_VOLUME_OPTION_KEYS,
  )
}
