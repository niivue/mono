/**
 * Load a multi-channel TIFF (OME, ImageJ or Zeiss LSM) as one NiiVue volume PER
 * CHANNEL.
 *
 * The `.tif`/`.tiff` volume reader returns a single volume, which is the right
 * answer for a plain stack but throws away every channel but the first of a
 * multi-channel acquisition. This returns a list of load options instead, so
 * callers hand the whole list to `loadVolumes`:
 *
 * ```ts
 * const channels = await loadTiffVolumes(url, { channels: [0, 2] })
 * await nv.loadVolumes(channels)
 * ```
 *
 * The container parse lives in `tiff.ts`, the metadata parse in `tiffMetadata.ts`
 * and the plane stacking in `tiffVolume.ts`. See `notes/ome-tiff-format.md`.
 */

import { maybeDecompress } from '@/codecs/NVGz'
import type { ImageFromUrlOptions } from '@/NVTypes'
import { channelColormapsFor } from './channelColormaps'
import { channelVolumeFile } from './channelVolumeFile'
import { parseTiff } from './tiff'
import {
  describeTiff,
  readTiffVolume,
  type TiffSource,
  type TiffVolume,
  tiffChannelCount,
  tiffChannelName,
  tiffPlaneIndices,
} from './tiffVolume'

/** Options for {@link loadTiffVolumes}. */
export interface TiffLoadOptions {
  /**
   * Channel indices to load, in the order the volumes should be returned.
   * Defaults to (and `'all'` means) every channel: TIFF has no inactive flag.
   */
  channels?: number[] | 'all'
  /** Timepoint to load. Defaults to the first. */
  timepoint?: number
  /** Override the fetcher, e.g. to add credentials or a cache. */
  fetchImpl?: typeof fetch
}

/**
 * Wrap an assembled channel as a NIfTI `File` ready for `loadVolumes`,
 * origin-centred like every microscopy channel loader (`tiffVolumeAffine` is
 * the same centred affine `channelVolumeFile` builds).
 */
export function tiffChannelFile(volume: TiffVolume, name: string): File {
  return channelVolumeFile(
    volume.dims,
    volume.spacingUm,
    volume.datatypeCode,
    volume.img,
    name,
  )
}

/**
 * Fetch and parse an OME-TIFF's directories and metadata without decoding any
 * pixels.
 *
 * Useful on its own for building a channel picker before committing to the
 * (much larger) decode.
 */
export async function fetchTiff(
  url: string,
  options: Pick<TiffLoadOptions, 'fetchImpl'> = {},
): Promise<TiffSource> {
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(url)
  if (!response.ok) {
    throw new Error(
      `TIFF: ${url} returned ${response.status} ${response.statusText}`,
    )
  }
  const raw = await maybeDecompress(await response.arrayBuffer())
  return describeTiff(parseTiff(raw))
}

/**
 * Load the requested channels of an OME-TIFF.
 *
 * The file is fetched and its directories parsed ONCE; each channel then
 * decodes only its own planes.
 */
export async function loadTiffVolumes(
  url: string,
  options: TiffLoadOptions = {},
): Promise<ImageFromUrlOptions[]> {
  const source = await fetchTiff(url, options)
  return tiffVolumesFrom(source, options)
}

/**
 * Build the per-channel load options from an already-parsed OME-TIFF.
 *
 * Split out from {@link loadTiffVolumes} so a caller that fetched the file
 * itself (to show a channel picker) does not have to download it twice.
 */
export async function tiffVolumesFrom(
  source: TiffSource,
  options: TiffLoadOptions = {},
): Promise<ImageFromUrlOptions[]> {
  const total = tiffChannelCount(source)
  const wanted =
    options.channels === 'all' || !options.channels
      ? Array.from({ length: total }, (_unused, i) => i)
      : options.channels
  const timepoint = options.timepoint ?? 0
  // Plane lookup validates without decoding; channel 0 checks the timepoint
  // even when `wanted` is empty.
  for (const channel of [0, ...wanted]) {
    tiffPlaneIndices(source, { channel, timepoint })
  }

  const colormaps = channelColormapsFor(
    wanted.map((channel) => source.ome?.channels[channel]?.color),
  )
  const volumes: ImageFromUrlOptions[] = []
  for (const [order, channel] of wanted.entries()) {
    const volume = await readTiffVolume(source, { channel, timepoint })
    const name = tiffChannelName(source, channel)
    volumes.push({
      url: tiffChannelFile(volume, name),
      name,
      colormap: colormaps[order],
    })
  }
  return volumes
}
