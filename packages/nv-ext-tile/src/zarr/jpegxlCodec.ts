/**
 * JPEG-XL Zarr chunks as Python's imagecodecs writes them: grey, one frame per
 * slice. The browser decodes them, to 8 bits per sample, so uint8 only.
 */
import { registry } from '@niivue/zarrita-rs/inline'

type Codec = Awaited<ReturnType<NonNullable<ReturnType<typeof registry.get>>>>

async function decodeGrey(
  bytes: Uint8Array,
  length: number,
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
    const plane = length / frames
    const out = new Uint8Array(length)
    const rgba = new Uint8Array(4 * plane)
    for (let f = 0; f < frames; f++) {
      const { image } = await decoder.decode({ frameIndex: f })
      try {
        if (image.displayWidth * image.displayHeight !== plane)
          throw new Error('JPEG-XL chunk is not grey slices of the chunk shape')
        await image.copyTo(rgba, { format: 'RGBA' })
      } finally {
        image.close()
      }
      for (let i = 0, o = f * plane; i < plane; i++) out[o + i] = rgba[4 * i]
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
  (exact ??= decodeGrey(
    Uint8Array.from(atob(PROBE), (c) => c.charCodeAt(0)),
    10,
  ).then(
    (pixels) => pixels.join() === PROBE_PIXELS,
    () => false,
  ))

/** Read JPEG-XL chunks, unless the page has registered a codec of its own. */
export function registerJpegxl(): void {
  // imagecodecs' name in Zarr v3, and in v2 as zarrita spells it.
  for (const name of ['imagecodecs_jpegxl', 'numcodecs.imagecodecs_jpegxl']) {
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
  const bits = (config as { bitspersample?: number | null } | undefined)
    ?.bitspersample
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
    decode: (bytes: Uint8Array) => decodeGrey(bytes, length),
  }
}
