import {
  channelColormapsFor,
  channelVolumeFile,
  type ImageFromUrlOptions,
  NIFTI_UNITS_MICRON,
  NiiDataType,
  type TypedVoxelArray,
  withSpatialUnits,
} from '@niivue/niivue'

/** One image of a file: a stage position, scene or series. */
export interface MicroscopyImage {
  /** Empty when the file holds one unnamed image. */
  name: string
  dims: [number, number, number]
  /** Voxel size in micrometers, or null when the file states none. */
  spacingUm: [number, number, number] | null
  timepoints: number
  channels: {
    name: string
    /** 0-255 per component, or null when the file states none. */
    color: [number, number, number] | null
    /** `NiiDataType`; `DT_RGB24` for a color camera. */
    datatypeCode: number
  }[]
  /** The voxels of each of `channels` at one time point. */
  read(
    timepoint: number,
    channels: number[],
    signal?: AbortSignal,
  ): Promise<TypedVoxelArray[]>
}

export interface MicroscopyLoadOptions {
  /** Which image of the file, from 0. Default: the first. */
  image?: number
  /** Channel indices, in the order returned. Default: all. */
  channels?: number[]
  /** Time point to show first. Default: 0. `setFrame4D` reads the others. */
  timepoint?: number
  /** Stops the first read. */
  signal?: AbortSignal
}

function checkIndex(what: string, index: number, count: number) {
  if (!Number.isInteger(index) || index < 0 || index >= count)
    throw new RangeError(
      `${what} ${index} is out of range (the file has ${count})`,
    )
}

/** One entry for `loadVolumes` per channel of one image. */
export async function volumesFrom(
  images: MicroscopyImage[],
  options: MicroscopyLoadOptions,
): Promise<ImageFromUrlOptions[]> {
  const { image: index = 0, timepoint = 0 } = options
  checkIndex('Image', index, images.length)
  const image = images[index]
  // Copied: later time points must keep this order.
  const wanted = options.channels?.slice() ?? image.channels.map((_, i) => i)
  for (const c of wanted) checkIndex('Channel', c, image.channels.length)
  checkIndex('Time point', timepoint, image.timepoints)

  const { dims, timepoints } = image
  if (Math.max(...dims) > 32767)
    throw new Error(`${dims.join(' x ')} voxels: NIfTI allows 32767 per axis`)
  const [sx, sy, sz] = image.spacingUm ?? [1, 1, 1]
  // Centered and turned about x, as NiiVue places a TIFF: row 0 at the top.
  const affine = [
    ...[sx, 0, 0, -0.5 * sx * (dims[0] - 1)],
    ...[0, -sy, 0, 0.5 * sy * (dims[1] - 1)],
    ...[0, 0, -sz, 0.5 * sz * (dims[2] - 1)],
    ...[0, 0, 0, 1],
  ]
  const units = withSpatialUnits(10, image.spacingUm ? NIFTI_UNITS_MICRON : 0)

  // One read serves every channel: NiiVue asks for them together, with one signal.
  let reading: {
    t: number
    signal: AbortSignal
    voxels: Promise<TypedVoxelArray[]>
  } | null = null
  const load = async (order: number, t: number, signal: AbortSignal) => {
    if (reading?.t !== t || reading.signal !== signal)
      reading = { t, signal, voxels: image.read(t, wanted, signal) }
    const mine = reading
    try {
      return (await mine.voxels)[order]
    } finally {
      if (reading === mine) reading = null
    }
  }

  const voxels = await image.read(timepoint, wanted, options.signal)
  const channels = wanted.map((c) => image.channels[c])
  const colormaps = channelColormapsFor(channels.map((c) => c.color))
  const group = {}
  const volumes: ImageFromUrlOptions[] = []
  // Not `map`: `load` would then keep the first voxels in memory.
  for (const [order, { name, datatypeCode }] of channels.entries()) {
    volumes.push({
      url: channelVolumeFile(
        dims,
        [sx, sy, sz],
        datatypeCode,
        voxels[order],
        name,
        affine,
        units,
      ),
      name,
      isOrientationUnknown: true,
      // An opaque color image would hide the ones before it.
      ...(datatypeCode === NiiDataType.DT_RGB24
        ? { visible: order === 0 }
        : { colormap: colormaps[order] }),
      ...(timepoints > 1 && {
        frameSource: {
          count: timepoints,
          frame: timepoint,
          group,
          load: (t: number, signal: AbortSignal) => load(order, t, signal),
        },
      }),
    })
  }
  return volumes
}
