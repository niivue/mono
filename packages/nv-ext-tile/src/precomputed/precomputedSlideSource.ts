/**
 * A Neuroglancer Precomputed image as an NVSlide: each scale is a pyramid
 * level and each z slice a focal plane, so a petavoxel EM stack (H01) or a
 * flat gigapixel image (one slice deep) gets the slide viewer, its minimap and
 * its plane control.
 *
 * ```ts
 * const slide = NVSlide.fromSource(
 *   await fetchPrecomputedSlideSource('precomputed://gs://h01-release/data/20210601/4nm_raw'),
 * )
 * ```
 *
 * Tiles are chunk-aligned regions of one slice, read through
 * {@link precomputedChunkedSource} (its chunk cache keeps neighbouring slices
 * of a decoded chunk). A level's slice is the level-0 slice scaled to its depth.
 */

import type {
  NVSlideLevelManifest,
  NVSlideManifest,
  NVSlidePlaneAxes,
  NVSlidePlaneIndex,
  NVSlideTileManifest,
  SlidePlaneCapable,
  SlideTileSource,
} from '@niivue/niivue'
import {
  type OpenPrecomputedOptions,
  openPrecomputed,
  type PrecomputedChunkedSource,
  type PrecomputedVolume,
  precomputedChunkedSource,
} from './precomputedChunkedSource'

export interface PrecomputedSlideSourceOptions {
  /** Channel shown when the volume is not 3-channel colour (default 0). */
  channel?: number
  /** Level-0 slice shown first (default the middle one). */
  z?: number
  /** Decoded chunk budget in bytes. */
  cacheBytes?: number
}

export type PrecomputedSlideSource = SlideTileSource &
  SlidePlaneCapable & { readonly chunked: PrecomputedChunkedSource }

// Tiles at least this wide, and few enough per level that the dense tile grid
// NVSlide holds stays small (H01 level 0 is 10^6 x 7 x 10^5 pixels).
const MIN_TILE = 512
const MAX_LEVEL_TILES = 1 << 20

/** A 2D slide over an opened Precomputed volume (uint8, uint16 or 3-channel uint8 colour). */
export function precomputedSlideSource(
  volume: PrecomputedVolume,
  options: PrecomputedSlideSourceOptions = {},
): PrecomputedSlideSource {
  const { dataType, numChannels } = volume.info
  const rgb = dataType === 'uint8' && numChannels === 3
  if (!rgb && dataType !== 'uint8' && dataType !== 'uint16')
    throw new Error(`precomputed slide: ${dataType} is not supported yet`)
  const chunked = precomputedChunkedSource(volume, {
    rgb,
    channel: options.channel,
    cacheBytes: options.cacheBytes,
    floorLevels: false,
  })
  const { scales } = chunked
  const bpv = rgb ? 3 : dataType === 'uint8' ? 1 : 2
  const [width0, height0, depth0] = scales[0].size
  const tiles = scales.map((s) => {
    const [w, h] = s.size
    let tw = s.chunkSize[0] * Math.ceil(MIN_TILE / s.chunkSize[0])
    let th = s.chunkSize[1] * Math.ceil(MIN_TILE / s.chunkSize[1])
    while (Math.ceil(w / tw) * Math.ceil(h / th) > MAX_LEVEL_TILES) {
      tw *= 2
      th *= 2
    }
    const columns = Math.ceil(w / tw)
    const rows = Math.ceil(h / th)
    const list: NVSlideTileManifest[] = []
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < columns; x++)
        list.push({
          x,
          y,
          width: Math.min(tw, w - x * tw),
          height: Math.min(th, h - y * th),
        })
    return { tw, th, columns, rows, list }
  })
  const levelsAt = (z: number): NVSlideLevelManifest[] =>
    scales.map((s, index) => {
      const t = tiles[index]
      return {
        index,
        width: s.size[0],
        height: s.size[1],
        downsample: width0 / s.size[0],
        tileWidth: t.tw,
        tileHeight: t.th,
        columns: t.columns,
        rows: t.rows,
        tiles: t.list,
        plane: { z, t: 0 },
        ...(rgb
          ? { codec: 'raw-rgba' as const }
          : {
              codec: 'raw-gray' as const,
              photometric: 'MONOCHROME2',
              bitsStored: bpv * 8,
            }),
      }
    })
  const r0 = scales[0].resolution
  const planes: NVSlidePlaneAxes = {
    z: depth0,
    t: 1,
    zPositionsUm: Array.from({ length: depth0 }, (_, i) => (i * r0[2]) / 1000),
  }
  const z0 = Math.min(
    depth0 - 1,
    Math.max(0, options.z ?? Math.floor(depth0 / 2)),
  )
  const name = volume.url.split('/').slice(-2).join('/')
  const manifest: NVSlideManifest = {
    id: volume.url,
    name: `${name} (Precomputed)`,
    format: 'precomputed',
    width: width0,
    height: height0,
    displayYAxis: 'down',
    tileSize: tiles[0].tw,
    dtype: dataType,
    channels: rgb ? 'rgba' : 'gray',
    levels: levelsAt(z0),
    pixelSpacingMM: [r0[0] / 1e6, r0[1] / 1e6],
  }
  return {
    chunked,
    manifest,
    planes,
    bind() {},
    async preparePlane(p: NVSlidePlaneIndex, signal?: AbortSignal) {
      signal?.throwIfAborted()
      if (!(p.z >= 0 && p.z < depth0 && p.t === 0))
        throw new RangeError(`precomputed slide: no plane z ${p.z}, t ${p.t}`)
      return { ...manifest, levels: levelsAt(p.z) }
    },
    async fetchTileBytes(level, tile, _label, signal) {
      const s = scales[level.index]
      const t = tiles[level.index]
      // The level's slice nearest the level-0 one (coarse scales are thinner).
      const z = Math.min(
        s.size[2] - 1,
        Math.floor(((level.plane?.z ?? z0) + 0.5) * (s.size[2] / depth0)),
      )
      const bytes = await chunked.readRegion({
        levelIndex: level.index,
        texOrigin: [tile.x * t.tw, tile.y * t.th, z],
        texDims: [tile.width, tile.height, 1],
        bytesPerVoxel: bpv,
        signal,
      })
      return rgb ? rgbToRgba(bytes) : bytes
    },
    dispose() {
      chunked.dispose?.()
    },
  }
}

/** {@link openPrecomputed} then {@link precomputedSlideSource}. */
export async function fetchPrecomputedSlideSource(
  url: string,
  options: PrecomputedSlideSourceOptions & OpenPrecomputedOptions = {},
): Promise<PrecomputedSlideSource> {
  return precomputedSlideSource(await openPrecomputed(url, options), options)
}

function rgbToRgba(rgb: Uint8Array): Uint8Array {
  const n = rgb.length / 3
  const out = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    out[i * 4] = rgb[i * 3]
    out[i * 4 + 1] = rgb[i * 3 + 1]
    out[i * 4 + 2] = rgb[i * 3 + 2]
    out[i * 4 + 3] = 255
  }
  return out
}
