// One image of a microscope file as an NVSlide source: 2D textures, so an
// image may be larger than a 3D texture allows (2048 pixels on many devices).
import {
  channelColormapsFor,
  NiiDataType,
  type NVSlideLevelManifest,
  type NVSlideManifest,
  type NVSlidePlaneAxes,
  type NVSlidePlaneIndex,
  type NVSlideTileManifest,
  type NVSlideTileSamples,
  type SlidePlaneCapable,
  type SlideTileSource,
} from '@niivue/niivue'
import type { MicroscopyImage } from '@niivue/nv-ext-microscopy'

const TILE = 1024
// The sample types NVSlide draws; any other is read as float32.
const TYPES = {
  [NiiDataType.DT_UINT8]: { type: Uint8Array, bits: 8 },
  [NiiDataType.DT_UINT16]: { type: Uint16Array, bits: 16 },
  [NiiDataType.DT_INT16]: { type: Int16Array, bits: 16, sampleType: 'i16' },
} as const
const FLOAT = { type: Float32Array, bits: 32, sampleType: 'f32' } as const

type Pixels = ArrayLike<number> & {
  subarray(from: number, to: number): Pixels
}

/** Each 2 x 2 block averaged; an odd last row or column repeats. */
function halve(from: Pixels, width: number, height: number, step: number) {
  const w = Math.ceil(width / 2)
  const h = Math.ceil(height / 2)
  const to = new Float32Array(w * h * step)
  for (let y = 0, o = 0; y < h; y++) {
    const row = 2 * y * width * step
    const below = 2 * y + 1 < height ? width * step : 0
    for (let x = 0; x < w; x++) {
      const right = 2 * x + 1 < width ? step : 0
      for (let s = 0; s < step; s++, o++) {
        const i = row + 2 * x * step + s
        to[o] =
          (from[i] +
            from[i + right] +
            from[i + below] +
            from[i + below + right]) /
          4
      }
    }
  }
  return to
}

/**
 * The 2nd and 99.8th percentiles of a sample of the plane; where they coincide
 * (a blank plane, a few bright spots), the range of the whole stack.
 */
function windowOf(plane: Pixels, stack: Pixels) {
  // Odd, or it could sample the same few columns of every row.
  const step = Math.ceil(plane.length / 65536) | 1
  const sorted = Float32Array.from(
    { length: Math.ceil(plane.length / step) },
    (_, i) => plane[i * step],
  )
    .filter(Number.isFinite)
    .sort()
  const at = (part: number) => sorted[Math.floor(part * (sorted.length - 1))]
  const [calMin, calMax] = [at(0.02), at(0.998)]
  if (calMax > calMin) return { calMin, calMax }
  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  for (let i = 0; i < stack.length; i++) {
    if (stack[i] < min) min = stack[i]
    if (stack[i] > max) max = stack[i]
  }
  return max > min ? { calMin: min, calMax: max } : undefined
}

function tileGrid(width: number, height: number) {
  const columns = Math.ceil(width / TILE)
  const rows = Math.ceil(height / TILE)
  const tiles = Array.from({ length: columns * rows }, (_, i) => {
    const [x, y] = [i % columns, Math.floor(i / columns)]
    return {
      x,
      y,
      width: Math.min(TILE, width - x * TILE),
      height: Math.min(TILE, height - y * TILE),
    }
  })
  return { columns, rows, tiles }
}

export class MicroscopySlideSource
  implements SlideTileSource, SlidePlaneCapable
{
  readonly manifest: NVSlideManifest
  readonly planes: NVSlidePlaneAxes
  private readonly image: MicroscopyImage
  /** The file's channel behind each of the slide's. */
  private readonly channels: number[]
  private readonly format: (typeof TYPES)[keyof typeof TYPES] | typeof FLOAT
  /** Samples per pixel: 3 for a color image. */
  private readonly step: 1 | 3
  // Two time points, as tiles of the one shown and of the next load together;
  // the one being read; and smaller copies of the last plane.
  private readonly held = new Map<number, Pixels[]>()
  private reading: {
    t: number
    signal?: AbortSignal
    voxels: Promise<Pixels[]>
  } | null = null
  private readonly smaller = { plane: '', levels: new Map<string, Pixels>() }

  /** Opens on `plane`, whose pixels set the first windows. */
  static async open(
    image: MicroscopyImage,
    name: string,
    hidden: number[],
    plane: NVSlidePlaneIndex,
    signal: AbortSignal,
  ) {
    const isColor = image.channels[0].datatypeCode === NiiDataType.DT_RGB24
    // A color image fills the view: it is shown alone.
    const channels = isColor
      ? [0]
      : image.channels.flatMap((c, i) =>
          c.datatypeCode === NiiDataType.DT_RGB24 ? [] : i,
        )
    const voxels = await image.read(plane.t, channels, signal)
    return new MicroscopySlideSource(
      image,
      name,
      hidden,
      plane,
      channels,
      voxels,
      isColor,
    )
  }

  private constructor(
    image: MicroscopyImage,
    name: string,
    hidden: number[],
    plane: NVSlidePlaneIndex,
    channels: number[],
    voxels: Pixels[],
    isColor: boolean,
  ) {
    this.image = image
    this.step = isColor ? 3 : 1
    this.channels = channels
    this.held.set(plane.t, voxels)
    const shown = channels.map((c) => image.channels[c])
    const code = shown[0].datatypeCode
    this.format = isColor
      ? TYPES[NiiDataType.DT_UINT8]
      : (shown.every((c) => c.datatypeCode === code) &&
          TYPES[code as keyof typeof TYPES]) ||
        FLOAT
    const { dims, spacingUm, timepoints } = image
    this.planes = {
      z: dims[2],
      t: timepoints,
      ...(spacingUm && {
        zPositionsUm: Array.from(
          { length: dims[2] },
          (_, z) => z * spacingUm[2],
        ),
      }),
    }
    const levels: NVSlideLevelManifest[] = []
    let [width, height] = dims
    for (;;) {
      levels.push({
        index: levels.length,
        width,
        height,
        downsample: 2 ** levels.length,
        tileWidth: TILE,
        tileHeight: TILE,
        plane,
        bitsStored: this.format.bits,
        ...('sampleType' in this.format && {
          sampleType: this.format.sampleType,
        }),
        ...tileGrid(width, height),
      })
      if (Math.max(width, height) <= TILE) break
      width = Math.ceil(width / 2)
      height = Math.ceil(height / 2)
    }
    const colormaps = channelColormapsFor(shown.map((c) => c.color))
    const size = dims[0] * dims[1]
    this.manifest = {
      id: name,
      name,
      width: dims[0],
      height: dims[1],
      dtype: isColor ? 'uint8' : 'scalar',
      channels: isColor ? 'rgb' : 'gray',
      levels,
      ...(spacingUm && {
        pixelSpacingMM: [spacingUm[0] / 1000, spacingUm[1] / 1000] as const,
      }),
      ...(!isColor && {
        channelInfo: shown.map((c, i) => ({
          name: c.name || `Channel ${channels[i] + 1}`,
          colormap: colormaps[i],
          window: windowOf(
            voxels[i].subarray(plane.z * size, (plane.z + 1) * size),
            voxels[i],
          ),
          active: !hidden.includes(channels[i]),
        })),
      }),
    }
  }

  bind() {}

  async preparePlane(
    plane: NVSlidePlaneIndex,
    signal?: AbortSignal,
  ): Promise<NVSlideManifest> {
    await this.read(plane.t, signal)
    return {
      ...this.manifest,
      levels: this.manifest.levels.map((level) => ({ ...level, plane })),
    }
  }

  private async read(t: number, signal?: AbortSignal): Promise<Pixels[]> {
    const held = this.held.get(t)
    if (held) return held
    if (this.reading?.t === t && !this.reading.signal?.aborted)
      return this.reading.voxels
    const mine = {
      t,
      signal,
      voxels: this.image.read(t, this.channels, signal),
    }
    this.reading = mine
    try {
      const voxels = await mine.voxels
      this.held.set(t, voxels)
      const [oldest] = this.held.keys()
      if (this.held.size > 2) this.held.delete(oldest)
      return voxels
    } finally {
      if (this.reading === mine) this.reading = null
    }
  }

  /** One channel of a level's plane. */
  private async pixels(level: NVSlideLevelManifest, channel: number) {
    const { z, t } = level.plane ?? { z: 0, t: 0 }
    const [width, height] = this.image.dims
    const step = this.step
    const size = width * height * step
    const voxels = (await this.read(t))[channel]
    let pixels = voxels.subarray(z * size, (z + 1) * size)
    if (this.smaller.plane !== `${z}/${t}`) {
      this.smaller.plane = `${z}/${t}`
      this.smaller.levels.clear()
    }
    for (let i = 1; i <= level.index; i++) {
      const key = `${channel}/${i}`
      const above = this.manifest.levels[i - 1]
      const made =
        this.smaller.levels.get(key) ??
        halve(pixels, above.width, above.height, step)
      this.smaller.levels.set(key, made)
      pixels = made
    }
    return pixels
  }

  async fetchTileSamples(
    level: NVSlideLevelManifest,
    { x, y, width, height }: NVSlideTileManifest,
    channels: readonly number[],
  ): Promise<NVSlideTileSamples> {
    const { type, bits } = this.format
    const step = this.step
    const samples = new type(width * height * channels.length)
    let o = 0
    for (const channel of channels) {
      // A color image holds red, green and blue in turn.
      const from = await this.pixels(level, step > 1 ? 0 : channel)
      const first = step > 1 ? channel : 0
      for (let row = 0; row < height; row++) {
        let i = ((y * TILE + row) * level.width + x * TILE) * step + first
        for (let column = 0; column < width; column++, i += step)
          samples[o++] = from[i]
      }
    }
    return { samples, width, height, bitsStored: bits, planes: channels.length }
  }

  /** Not used: NVSlide asks for samples. */
  async fetchTileBytes(): Promise<Uint8Array> {
    throw new Error('MicroscopySlideSource serves samples')
  }
}
