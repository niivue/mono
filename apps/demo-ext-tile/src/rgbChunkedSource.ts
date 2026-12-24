import { NiiDataType } from '@niivue/niivue'
import {
  type OmeZarrChunkedSource,
  type OmeZarrSource,
  omeZarrChunkedSource,
} from '@niivue/nv-ext-tile/zarr'
import * as zarr from '@niivue/zarrita-rs/inline'

export function rgbChunkedSource(store: OmeZarrSource): OmeZarrChunkedSource {
  if (
    store.channelCount !== 3 ||
    store.levels[0].dtype !== 'uint8' ||
    store.axes.map((a) => a.name).join() !== 'c,z,y,x'
  ) {
    throw new Error('RGB requires three uint8 channels in c,z,y,x order')
  }
  const source = omeZarrChunkedSource(store)
  const axes = [source.order.x, source.order.y, source.order.z].map(
    (i) => i + 1,
  )
  return {
    ...source,
    datatypeCode: NiiDataType.DT_RGB24,
    async fetchChunk({ levelIndex, texOrigin, texDims, signal }) {
      const shape = source.levels[levelIndex].shape
      const [width, height, depth] = texDims
      const rgb = new Uint8Array(width * height * depth * 3)
      const size = texDims.map((n, i) => Math.min(n, shape[i] - texOrigin[i]))
      if (Math.min(...size) <= 0) return rgb
      const selection: (ReturnType<typeof zarr.slice> | null)[] = [null]
      for (let i = 0; i < 3; i++) {
        const start = source.flip[i]
          ? shape[i] - texOrigin[i] - size[i]
          : texOrigin[i]
        selection[axes[i]] = zarr.slice(start, start + size[i])
      }
      const block = await zarr.get(
        store.arrays[levelIndex] as zarr.Array<'uint8', zarr.Readable>,
        selection,
        { signal },
      )
      const [sx, sy, sz] = axes.map((axis, i) =>
        source.flip[i] ? -block.stride[axis] : block.stride[axis],
      )
      const start = axes.reduce(
        (offset, axis, i) =>
          offset + (source.flip[i] ? (size[i] - 1) * block.stride[axis] : 0),
        0,
      )
      const { data } = block
      const channel = block.stride[0]
      const channel2 = 2 * channel
      const [nx, ny, nz] = size
      for (let z = 0; z < nz; z++) {
        for (let y = 0; y < ny; y++) {
          let dest = (z * height + y) * width * 3
          let src = start + z * sz + y * sy
          for (let x = 0; x < nx; x++, src += sx) {
            rgb[dest++] = data[src]
            rgb[dest++] = data[src + channel]
            rgb[dest++] = data[src + channel2]
          }
        }
      }
      return rgb
    },
  }
}

/** Apply the lossless foreground mask after JPEG decoding to discard color bleed. */
export function maskedRgbChunkedSource(
  rgb: OmeZarrChunkedSource,
  opacity: OmeZarrChunkedSource,
): OmeZarrChunkedSource {
  return {
    ...rgb,
    datatypeCode: NiiDataType.DT_RGBA32,
    async fetchChunk(req) {
      const [colors, alpha] = await Promise.all([
        rgb.fetchChunk(req),
        opacity.fetchChunk({ ...req, bytesPerVoxel: 1 }),
      ])
      const rgba = new Uint8Array(alpha.length * 4)
      for (let i = 0, c = 0, dst = 0; i < alpha.length; i++, c += 3, dst += 4) {
        if (alpha[i]) {
          rgba[dst] = colors[c]
          rgba[dst + 1] = colors[c + 1]
          rgba[dst + 2] = colors[c + 2]
          rgba[dst + 3] = alpha[i]
        }
      }
      return rgba
    },
  }
}
