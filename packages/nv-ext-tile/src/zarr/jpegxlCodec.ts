/**
 * JPEG-XL Zarr chunks as Python's imagecodecs writes them: grey or interleaved
 * RGB, one frame per slice. The browser decodes them, to 8 bits per sample, so
 * uint8 only.
 */
import { registry } from '@niivue/zarrita-rs/inline'

type Codec = Awaited<ReturnType<NonNullable<ReturnType<typeof registry.get>>>>

async function decodeFrames(
  bytes: Uint8Array,
  length: number,
  isRgbAllowed = false,
): Promise<Uint8Array> {
  const decoder = new ImageDecoder({
    type: 'image/jxl',
    data: bytes as Uint8Array<ArrayBuffer>,
    colorSpaceConversion: 'none',
  })
  try {
    // Until all data is parsed, frameCount can fall short.
    await Promise.all([decoder.tracks.ready, decoder.completed])
    const frames = decoder.tracks.selectedTrack?.frameCount ?? 0
    if (!frames) throw new Error('JPEG-XL chunk holds no image')
    const out = new Uint8Array(length)
    let rgba = new Uint8Array(0)
    for (let f = 0, o = 0; f < frames; f++) {
      const { image } = await decoder.decode({ frameIndex: f })
      const pixels = image.displayWidth * image.displayHeight
      const samples = length / (frames * pixels)
      try {
        if (samples !== 1 && (samples !== 3 || !isRgbAllowed))
          throw new Error('JPEG-XL chunk is not grey or RGB slices')
        if (rgba.length !== 4 * pixels) rgba = new Uint8Array(4 * pixels)
        await image.copyTo(rgba, { format: 'RGBA' })
      } finally {
        image.close()
      }
      if (samples === 1)
        for (let i = 0; i < rgba.length; i += 4) out[o++] = rgba[i]
      else
        for (let i = 0; i < rgba.length; i += 4) {
          out[o++] = rgba[i]
          out[o++] = rgba[i + 1]
          out[o++] = rgba[i + 2]
        }
    }
    return out
  } finally {
    decoder.close()
  }
}

// Two 5 x 1 slices. A browser may list the format yet decode only the first
// slice, or drop an odd last column (WebKit does both).
const PROBE = '/woAAAgImgBAUNwSCAABACgASxiLFUK59AHKHQgABQA4AEsYixXCSWLlTO9tGe0P'
const PROBE_PIXELS = '1,2,3,60,99,250,130,7,0,255'

let exact: Promise<boolean> | undefined
const isExact = (): Promise<boolean> =>
  (exact ??= decodeFrames(
    Uint8Array.from(atob(PROBE), (c) => c.charCodeAt(0)),
    10,
  ).then(
    (pixels) => pixels.join() === PROBE_PIXELS,
    () => false,
  ))

/** Read JPEG-XL chunks, unless the page has registered a codec of its own. */
export function registerJpegxl(): void {
  // imagecodecs' name in Zarr v3, in v2 as zarrita spells it, and a bare v3
  // name some stores give the same settings (DANDI 001762).
  for (const name of [
    'imagecodecs_jpegxl',
    'numcodecs.imagecodecs_jpegxl',
    'jpegxl',
  ]) {
    if (registry.has(name)) continue
    registry.set(name, async () => {
      // Here, not in decode: zarrita hides the message of an error thrown there.
      if (!(await isExact()))
        throw new Error(
          'OME-Zarr: this browser cannot decode JPEG-XL chunks; use a Chromium browser that can, over https or localhost',
        )
      return { fromConfig }
    })
  }
}

const fromConfig: Codec['fromConfig'] = (config, { dataType, shape }) => {
  if (dataType !== 'uint8')
    throw new Error(
      `OME-Zarr: JPEG-XL chunks of ${dataType} are not supported: browsers decode them to 8 bits`,
    )
  // Browsers stretch fewer bits to 0..255.
  const { bitspersample: bits, planar } = (config ?? {}) as {
    bitspersample?: number | null
    planar?: boolean | null
  }
  if (bits && bits !== 8)
    throw new Error(
      `OME-Zarr: JPEG-XL chunks of ${bits} bits per sample are not supported`,
    )
  const length = shape.reduce((a, b) => a * b, 1)
  return {
    kind: 'bytes_to_bytes',
    encode: () => {
      throw new Error('OME-Zarr: writing JPEG-XL is not supported')
    },
    // `shape` is the chunk's before any transpose, so RGB may be on any axis.
    // Planar slices past the first are extra channels, which browsers drop.
    decode: (bytes: Uint8Array) =>
      decodeFrames(bytes, length, shape.includes(3) && !planar),
  }
}
