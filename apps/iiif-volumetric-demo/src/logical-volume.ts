// Shared factory for "logical" niivue volumes used by the streaming demos.
//
// The streaming demos all build the same axis-aligned volume from a level's
// `shape` + `spacing` (core createStreamingNVImage derives the geometry); each
// page only supplies what differs: an in-memory `img` (a regular volume) or a
// `chunkSource` (a streamed volume), plus display options.
//
// Side-effect free — safe to import from any entry module.

import {
  createStreamingNVImage,
  type NVImage,
  type VolumeChunkSource,
} from '@niivue/niivue'

export type Shape3 = [number, number, number]

/**
 * Brick grid niivue's default planner (chunkVolume, not exported) makes for
 * `shape` at texture limit `edge`: one brick on an axis that fits, with no
 * halo, else a halo-adjusted stride.
 */
export function streamingGridDims(
  shape: Shape3,
  edge: number,
  halo: Shape3,
): Shape3 {
  const axis = (a: number): number =>
    shape[a] <= edge ? 1 : Math.ceil(shape[a] / (edge - 2 * halo[a]))
  return [axis(0), axis(1), axis(2)]
}

export interface NiftiDtype {
  code: number
  bits: number
  displayMin: number
  displayMax: number
}

export function niftiDatatype(dtype: string): NiftiDtype {
  switch (dtype) {
    case 'uint8':
      return { code: 2, bits: 8, displayMin: 0, displayMax: 255 }
    case 'int8':
      return { code: 256, bits: 8, displayMin: -128, displayMax: 127 }
    case 'uint16':
      return { code: 512, bits: 16, displayMin: 0, displayMax: 65535 }
    case 'int16':
      return { code: 4, bits: 16, displayMin: -32768, displayMax: 32767 }
    case 'float32':
      return { code: 16, bits: 32, displayMin: 0, displayMax: 1 }
    default:
      return { code: 512, bits: 16, displayMin: 0, displayMax: 65535 }
  }
}

export interface LogicalVolumeOpts {
  id: string
  url: string
  shape: Shape3
  spacing: Shape3
  datatypeCode: number
  calMin: number
  calMax: number
  colormap: string
  opacity?: number
  isTransparentBelowCalMin?: boolean
  // Exactly one of these: an in-memory volume (`img`) or a streamed one
  // (`chunkSource`, with `img` null and niivue tiling it).
  img?: ArrayBufferView | null
  chunkSource?: VolumeChunkSource
  // Set on an overlay volume to make niivue stream it as an independent hi-res
  // chunked layer over the chunked base whose cache-key (url/name) this names,
  // instead of reslicing it onto the base grid.
  chunkOverlayOf?: string
  chunkOverlayOpacity?: number
}

// Build a depth-correct, axis-aligned NVImage from a level's shape + spacing.
// The affine is diag(spacing) with the voxel grid placed at the origin, so two
// volumes built this way that cover the same mm box (shape*spacing) register.
export function buildLogicalVolume(o: LogicalVolumeOpts): NVImage {
  return Object.assign(
    createStreamingNVImage({
      id: o.id,
      url: o.url,
      shape: o.shape,
      spacing: o.spacing,
      datatypeCode: o.datatypeCode,
      calMin: o.calMin,
      calMax: o.calMax,
      colormap: o.colormap,
      opacity: o.opacity,
      isTransparentBelowCalMin: o.isTransparentBelowCalMin,
    }),
    {
      img: o.img ?? null,
      modulateAlpha: 0,
      isLegendVisible: false,
      colormapLabel: null,
      chunkSource: o.chunkSource,
      chunkOverlayOf: o.chunkOverlayOf,
      chunkOverlayOpacity: o.chunkOverlayOpacity,
    },
  )
}
