/**
 * Stack TIFF planes into a NiiVue volume.
 *
 * Shared by the `.tif`/`.tiff`/`.lsm` volume reader (which builds one `{hdr, img}`)
 * and by `tiffLoader.ts` (which builds one volume per channel), so the two
 * cannot drift on plane ordering, datatype mapping or spacing.
 *
 * Spacing is in MICROMETRES, matching `allenAtlasSpacing` and OME's own
 * default `PhysicalSize` unit. See `notes/ome-tiff-format.md`.
 */

import { maybeDecompress } from '@/codecs/NVGz'
import { maybeUnzip } from '@/codecs/NVZip'
import { log } from '@/logger'
import { NiiDataType } from '@/NVConstants'
import type { TypedVoxelArray } from '@/NVTypes'
import { CHANNEL_GRAY_COLORMAP } from './channelColormaps'
import { centeredAffine } from './channelVolumeFile'
import {
  LSM_INFO_TAG,
  NEW_SUBFILE_TYPE,
  parseTiff,
  readTiffImage,
  SAMPLE_FORMAT,
  TIFF_TAG,
  type TiffFile,
  type TiffImage,
  tagValue,
  tiffImageDescription,
  tiffResolutionMm,
} from './tiff'
import {
  type ImageJStackInfo,
  type LsmInfo,
  type OmeTiffInfo,
  omeChannelName,
  omeEffectiveSizeC,
  omePlaneChannel,
  omePlaneCount,
  omePlaneIndex,
  parseImageJDescription,
  parseLsmChannelNames,
  parseLsmInfo,
  parseOmeXml,
} from './tiffMetadata'

/** A parsed TIFF plus whatever higher-level metadata rode in it. */
export interface TiffSource {
  tiff: TiffFile
  /** OME-XML metadata, or null for a plain TIFF. */
  ome: OmeTiffInfo | null
  /** ImageJ stack description, or null when absent. */
  imagej: ImageJStackInfo | null
  /** Zeiss LSM block, or null when absent. Channels are samples of each IFD. */
  lsm?: LsmInfo | null
  /** The LSM's channel names, undefined where it records none. */
  lsmChannelNames?: (string | undefined)[]
}

/** Which sub-volume of a multi-channel, multi-timepoint TIFF to build. */
export interface TiffVolumeSelection {
  /** Channel index, below the file's channel count. Defaults to 0. */
  channel?: number
  /** Timepoint index, below the file's timepoint count. Defaults to 0. */
  timepoint?: number
  /** Read only the first `slices`. Defaults to all the file holds. */
  slices?: number
  /** Stops a read between planes. */
  signal?: AbortSignal
}

/** One assembled volume, ready to become a NIfTI. */
export interface TiffVolume {
  name: string
  dims: [number, number, number]
  /** Voxel size in micrometres. */
  spacingUm: [number, number, number]
  /** False when the file gives no pixel size: `spacingUm` is then a stand-in. */
  isCalibrated: boolean
  datatypeCode: number
  bitsPerVoxel: number
  img: TypedVoxelArray
}

/** Read the container and any metadata block its first IFD carries. */
export function describeTiff(tiff: TiffFile): TiffSource {
  const description = tiffImageDescription(tiff)
  const lsmBlock = tiff.ifds[0]?.tags.get(LSM_INFO_TAG)?.values
  const lsm = parseLsmInfo(lsmBlock)
  return {
    tiff,
    ome: parseOmeXml(description),
    imagej: parseImageJDescription(description),
    lsm,
    lsmChannelNames: lsm
      ? parseLsmChannelNames(lsmBlock, tiff.bytes, lsm.channels)
      : undefined,
  }
}

/**
 * Parse a TIFF file's bytes, gzipped or zipped (ImageJ saves zipped stacks; the
 * archive's first TIFF is read), without decoding pixels.
 */
export async function openTiff(buffer: ArrayBuffer): Promise<TiffSource> {
  const raw = await maybeUnzip(await maybeDecompress(buffer), /\.(tiff?|lsm)$/i)
  return describeTiff(parseTiff(raw))
}

const RGB_CHANNELS = [
  { name: 'Red', color: [255, 0, 0] },
  { name: 'Green', color: [0, 255, 0] },
  { name: 'Blue', color: [0, 0, 255] },
]

/**
 * Channels stored as the samples of each plane: an LSM's, RGB too deep for an
 * 8-bit colour volume, or as many as ImageJ says. Empty when a plane holds one.
 */
function sampleChannels(
  source: TiffSource,
): { name?: string; color?: number[] }[] {
  const ifd = source.tiff.ifds[0]
  const samples = tagValue(ifd, TIFF_TAG.samplesPerPixel) ?? 1
  // A corrupt LSM block can claim more channels than the image holds.
  if (source.lsm)
    return Array.from(
      { length: Math.min(source.lsm.channels, samples) },
      (_unused, c) => ({ name: source.lsmChannelNames?.[c] }),
    )
  const isDeep = tagValue(ifd, TIFF_TAG.bitsPerSample) !== 8
  if (source.ome || samples < 2 || !isDeep) return []
  // PhotometricInterpretation 2 is RGB; a fourth sample is alpha.
  if (tagValue(ifd, TIFF_TAG.photometric) === 2) return RGB_CHANNELS
  return source.imagej?.channels === samples ? Array(samples).fill({}) : []
}

/** A channel's stated colour; white for a lone channel that states none. */
export function tiffChannelColor(
  source: TiffSource,
  channel: number,
): readonly number[] | null {
  const stated = (source.ome?.channels ?? sampleChannels(source))[channel]
  if (stated?.color) return stated.color
  return tiffChannelCount(source) === 1 ? CHANNEL_GRAY_COLORMAP.rgb : null
}

/** Number of channels the file describes. */
export function tiffChannelCount(source: TiffSource): number {
  if (source.ome) {
    return omeEffectiveSizeC(source.ome)
  }
  return sampleChannels(source).length || (source.imagej?.channels ?? 1)
}

/**
 * Number of timepoints the file holds whole for `channels` (default all), at
 * least 1. A recording stopped early, or one file of a multi-file OME-TIFF,
 * describes more.
 */
export function tiffTimepointCount(
  source: TiffSource,
  channels?: readonly number[],
): number {
  const { ome, imagej, lsm } = source
  if (!ome) {
    if (lsm) return lsm.frames
    if (!imagej || imagej.frames < 2) return 1
    const { step, slices } = imagejPlanes(source, imagej)
    const held = Math.floor(source.tiff.ifds.length / (step * slices))
    return Math.max(1, Math.min(imagej.frames, held))
  }
  // A file of a set split by channel holds every timepoint of its own.
  const wanted = channels?.length ? channels : [omeEffectiveSizeC(ome) - 1]
  const lastPlane = (t: number) =>
    Math.max(...wanted.map((c) => omePlaneIndex(ome, ome.sizeZ - 1, c, t)))
  const step = lastPlane(1) - lastPlane(0)
  const held = Math.ceil((source.tiff.ifds.length - lastPlane(0)) / step)
  return Math.max(1, Math.min(ome.sizeT, held))
}

/** An ImageJ hyperstack's IFDs from one slice to the next, and its slices. */
function imagejPlanes(source: TiffSource, imagej: ImageJStackInfo) {
  // Channels held as samples share one IFD per z and time.
  const isSampled = sampleChannels(source).length > 0
  // ImageJ omits `slices` when there is one z per channel and frame, but
  // `images` still counts every plane.
  const images =
    imagej.images > 0 && !isSampled ? imagej.images : source.tiff.ifds.length
  const step = isSampled ? 1 : imagej.channels
  const slices =
    imagej.slices > 0
      ? imagej.slices
      : Math.max(1, Math.floor(images / (step * imagej.frames)))
  return { step, slices, isSampled }
}

/** Human-readable name for a channel. */
export function tiffChannelName(source: TiffSource, channel: number): string {
  if (source.ome) {
    return omeChannelName(source.ome, channel)
  }
  return (
    sampleChannels(source)[channel]?.name ??
    (tiffChannelCount(source) > 1 ? `Channel ${channel}` : 'TIFF')
  )
}

/**
 * Throws when the file states other channels than the plane order gives them:
 * one of a set split by channel would show under another channel's name.
 */
export function checkTiffChannels({ ome, tiff }: TiffSource): void {
  // With several samples per channel, writers differ in what FirstC counts.
  if (!ome?.tiffData || omeEffectiveSizeC(ome) !== ome.sizeC) return
  for (const { ifd, z, c, t, count } of ome.tiffData) {
    const first = omePlaneIndex(ome, z, c, t)
    const end = Math.min(count, tiff.ifds.length - ifd)
    for (let i = 0; i < end; i++) {
      const held = omePlaneChannel(ome, first + i)
      const expected = omePlaneChannel(ome, ifd + i)
      if (held !== expected)
        throw new Error(
          `OME-TIFF: plane ${ifd + i} holds ${omeChannelName(ome, held)} where ${omeChannelName(ome, expected)} is expected; files of a set split by channel are not joined`,
        )
    }
  }
}

/**
 * IFD indices, in z order, for one (channel, timepoint) of the file.
 *
 * OME states its own `DimensionOrder`. An ImageJ hyperstack is always written
 * XYCZT. A plain TIFF is just every IFD in file order.
 */
export function tiffPlaneIndices(
  source: TiffSource,
  selection: TiffVolumeSelection = {},
): number[] {
  const nIfds = source.tiff.ifds.length
  const channel = selection.channel ?? 0
  const timepoint = selection.timepoint ?? 0
  // Every branch below picks planes by these; a plain TIFF has one of each.
  for (const [name, value, count] of [
    ['channel', channel, tiffChannelCount(source)],
    ['timepoint', timepoint, tiffTimepointCount(source, [channel])],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value >= count) {
      throw new Error(
        `TIFF: ${name} ${value} is out of range (file has ${count})`,
      )
    }
  }
  if (source.ome) {
    const info = source.ome
    if (omePlaneCount(info) > nIfds) {
      // A pyramidal or multi-file OME-TIFF splits its planes across companion
      // files; the plane map here only covers this file's IFDs.
      log.warn(
        `OME-TIFF: metadata describes ${omePlaneCount(info)} planes but the file has ${nIfds} IFDs`,
      )
    }
    const indices: number[] = []
    for (let z = 0; z < info.sizeZ; z++) {
      const index = omePlaneIndex(info, z, channel, timepoint)
      if (index < nIfds) {
        indices.push(index)
      }
    }
    if (indices.length === 0) {
      throw new Error(
        'OME-TIFF: the requested channel has no planes in this file',
      )
    }
    return indices
  }
  const lsm = source.lsm
  if (lsm) {
    // Each image is followed by a thumbnail (NewSubfileType 1).
    const images = source.tiff.ifds.flatMap((ifd, i) =>
      (tagValue(ifd, NEW_SUBFILE_TYPE) ?? 0) & 1 ? [] : [i],
    )
    // Line, XZ and point scans map rows to z or t; mosaics add tiles.
    if (
      ![0, 3, 6].includes(lsm.scanType) ||
      images.length !== lsm.sizeZ * lsm.frames
    ) {
      throw new Error(
        `LSM: scan type ${lsm.scanType} with ${images.length} images for ${lsm.sizeZ} z x ${lsm.frames} t is not supported`,
      )
    }
    return images.slice(timepoint * lsm.sizeZ, (timepoint + 1) * lsm.sizeZ)
  }
  const imagej = source.imagej
  // A contiguous ImageJ file (over 4 GB) writes only its first IFD.
  if (
    imagej &&
    nIfds === 1 &&
    imagej.images > (sampleChannels(source).length || 1)
  ) {
    throw new Error(
      `TIFF: ImageJ stack has ${imagej.images} images in one directory; contiguous stacks are not supported`,
    )
  }
  if (imagej && (imagej.channels > 1 || imagej.frames > 1)) {
    const { step, slices, isSampled } = imagejPlanes(source, imagej)
    // ImageJ hyperstacks are XYCZT: channel varies fastest. A truncated file
    // yields the planes it has.
    const first = (isSampled ? 0 : channel) + timepoint * step * slices
    const indices = Array.from(
      { length: slices },
      (_unused, z) => first + z * step,
    ).filter((i) => i < nIfds)
    if (indices.length === 0) {
      throw new Error(
        `TIFF: ImageJ plane ${first} is past the file's ${nIfds} directories`,
      )
    }
    return indices
  }
  return Array.from({ length: nIfds }, (_unused, i) => i)
}

/** Map a decoded sample description onto a NIfTI datatype. */
function scalarDatatype(image: TiffImage): { code: number; bits: number } {
  const { bitsPerSample, sampleFormat } = image
  if (sampleFormat === SAMPLE_FORMAT.float) {
    return {
      code:
        bitsPerSample === 64 ? NiiDataType.DT_FLOAT64 : NiiDataType.DT_FLOAT32,
      bits: bitsPerSample,
    }
  }
  if (sampleFormat === SAMPLE_FORMAT.int) {
    if (bitsPerSample === 8) return { code: NiiDataType.DT_INT8, bits: 8 }
    if (bitsPerSample === 16) return { code: NiiDataType.DT_INT16, bits: 16 }
    return { code: NiiDataType.DT_INT32, bits: 32 }
  }
  if (bitsPerSample === 8) return { code: NiiDataType.DT_UINT8, bits: 8 }
  if (bitsPerSample === 16) return { code: NiiDataType.DT_UINT16, bits: 16 }
  return { code: NiiDataType.DT_UINT32, bits: 32 }
}

/**
 * Voxel size in micrometres.
 *
 * OME physical sizes win. Otherwise the in-plane size comes from the
 * `XResolution`/`YResolution` tags (in `ResolutionUnit`, or in ImageJ's own
 * `unit` when that tag states none) and the z step from an ImageJ `spacing`
 * field. Any axis still unknown falls back to the in-plane size rather than to
 * 1, so a stack of sub-micron pixels does not render as a stack of 1 um slabs.
 */
function resolveSpacing(
  source: TiffSource,
  planeCount: number,
): Pick<TiffVolume, 'spacingUm' | 'isCalibrated'> {
  const stated = source.ome?.spacingUm ?? source.lsm?.spacingUm
  let x = stated?.[0] ?? 0
  let y = stated?.[1] ?? 0
  let z = stated?.[2] ?? 0
  if (x === 0 || y === 0) {
    const imagejMm = (source.imagej?.unitUm ?? 0) / 1000
    const resolution = tiffResolutionMm(source.tiff.ifds[0], imagejMm)
    if (resolution) {
      // `tiffResolutionMm` reports mm; this module works in micrometres.
      if (x === 0) x = resolution.x * 1000
      if (y === 0) y = resolution.y * 1000
    }
  }
  if (z === 0 && source.imagej) {
    z = source.imagej.spacingUm
  }
  const isCalibrated = x > 0 || y > 0
  if (!isCalibrated) {
    x = 1
    y = 1
  }
  if (x === 0) x = y
  if (y === 0) y = x
  if (z === 0) z = planeCount > 1 ? Math.max(x, y) : x
  return { spacingUm: [x, y, z], isCalibrated }
}

/**
 * Assemble the selected planes into a single volume.
 *
 * A plane with 3 or more 8-bit samples becomes an RGB24 or RGBA volume;
 * otherwise one sample is read: the selected channel's when the samples are
 * channels, else the first.
 */
export async function readTiffVolume(
  source: TiffSource,
  selection: TiffVolumeSelection = {},
): Promise<TiffVolume> {
  const planes = tiffPlaneIndices(source, selection).slice(0, selection.slices)
  const first = await readTiffImage(source.tiff, planes[0])
  const { width, height, samplesPerPixel } = first
  const sample = sampleChannels(source).length ? (selection.channel ?? 0) : 0
  // Channels are counted in the file's first image; a later one can hold fewer.
  if (sample >= samplesPerPixel)
    throw new Error(`TIFF: plane ${planes[0]} has no channel ${sample}`)
  const isRgb = !source.lsm && samplesPerPixel >= 3 && first.bitsPerSample === 8
  const voxels = width * height
  const nz = planes.length

  // RGB24, not opaque RGBA, so calMin..calMax can set its transparency in 3D.
  const componentsOut = isRgb ? Math.min(samplesPerPixel, 4) : 1
  const datatype = !isRgb
    ? scalarDatatype(first)
    : componentsOut === 3
      ? { code: NiiDataType.DT_RGB24, bits: 24 }
      : { code: NiiDataType.DT_RGBA32, bits: 32 }
  const img = isRgb
    ? new Uint8Array(voxels * nz * componentsOut)
    : new (first.data.constructor as new (n: number) => TypedVoxelArray)(
        voxels * nz,
      )

  for (let z = 0; z < nz; z++) {
    selection.signal?.throwIfAborted()
    const image = z === 0 ? first : await readTiffImage(source.tiff, planes[z])
    if (image.width !== width || image.height !== height) {
      throw new Error(
        `TIFF: plane ${planes[z]} is ${image.width}x${image.height}, expected ${width}x${height}`,
      )
    }
    if (
      image.bitsPerSample !== first.bitsPerSample ||
      image.sampleFormat !== first.sampleFormat ||
      image.samplesPerPixel !== samplesPerPixel
    ) {
      throw new Error(`TIFF: plane ${planes[z]} has a different sample layout`)
    }
    const base = z * voxels * componentsOut
    if (isRgb) {
      const out = img as Uint8Array
      const src = image.data
      if (samplesPerPixel === componentsOut) {
        out.set(src as Uint8Array, base)
      } else {
        for (
          let i = 0, from = 0, to = base;
          i < voxels;
          i++, from += samplesPerPixel, to += 4
        ) {
          out[to] = src[from]
          out[to + 1] = src[from + 1]
          out[to + 2] = src[from + 2]
          out[to + 3] = src[from + 3]
        }
      }
    } else if (samplesPerPixel === 1) {
      img.set(image.data as never, base)
    } else {
      for (let i = 0; i < voxels; i++) {
        img[base + i] = image.data[i * samplesPerPixel + sample]
      }
    }
  }

  return {
    name: source.ome?.imageName ?? 'TIFF',
    dims: [width, height, nz],
    ...resolveSpacing(source, nz),
    datatypeCode: datatype.code,
    bitsPerVoxel: datatype.bits,
    img,
  }
}

/**
 * A centred affine for a TIFF volume: the origin-centred grid turned 180
 * degrees about x, so row 0 is at the top as in an image viewer.
 *
 * The slice axis turns with the rows; turning rows alone would mirror the
 * structure. OME-Zarr stores without an orientation are placed the same way.
 * Centring means every channel of one dataset shares a world position
 * regardless of which subset was loaded.
 */
export function tiffVolumeAffine(
  volume: Pick<TiffVolume, 'dims' | 'spacingUm'>,
): number[][] {
  const [sx, sy, sz] = volume.spacingUm
  const a = centeredAffine(volume.dims, [sx, -sy, -sz])
  return [a.slice(0, 4), a.slice(4, 8), a.slice(8, 12), a.slice(12, 16)]
}

/** True when the container advertises tiles, which pyramidal slides use. */
export function tiffIsTiled(tiff: TiffFile): boolean {
  return tagValue(tiff.ifds[0], TIFF_TAG.tileWidth) !== undefined
}
