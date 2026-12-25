import {
  getTypedArrayConstructor,
  NiiDataType,
  type TypedVoxelArray,
} from '@niivue/niivue'
import type { MicroscopyImage } from './volumes'

export const pathOf = (file: File) => file.webkitRelativePath || file.name

export async function readBytes(file: Blob, from: number, length: number) {
  // A damaged length would otherwise read all the rest first.
  const buffer =
    from + length <= file.size &&
    (await file.slice(from, from + length).arrayBuffer())
  if (!buffer || buffer.byteLength !== length)
    throw new Error('The microscopy file is cut short')
  return buffer
}

/**
 * The images `open` gives for `items`. One that cannot be read does not hide
 * the others: it is refused only when nothing else is left.
 */
export function openEach<T>(
  items: T[],
  open: (item: T) => MicroscopyImage[],
): MicroscopyImage[] {
  const images: MicroscopyImage[] = []
  const refusals: unknown[] = []
  for (const item of items)
    try {
      images.push(...open(item))
    } catch (error) {
      refusals.push(error)
    }
  if (!images.length)
    throw refusals[0] ?? new Error('The microscopy file holds no image')
  for (const refusal of refusals) console.warn(refusal)
  return images
}

/** One 2D plane; `c` counts the image's channels, `t` and `z` can start anywhere. */
export interface Plane {
  t: number
  c: number
  z: number
  read(signal?: AbortSignal): Promise<ArrayBuffer>
}

const range = (values: number[]) => {
  // Not spread: a long recording has more planes than a call takes arguments.
  const first = values.reduce((a, b) => Math.min(a, b))
  return { first, count: values.reduce((a, b) => Math.max(a, b)) - first + 1 }
}

/** An image whose planes are stored one by one, each of one channel. */
export function stackOf(
  planes: Plane[],
  image: Omit<MicroscopyImage, 'dims' | 'timepoints' | 'read'> & {
    size: [number, number]
    /** Planes read at once. Default: 1. */
    parallel?: number
  },
): MicroscopyImage {
  const { size, parallel = 1, ...rest } = image
  const t = range(planes.map((p) => p.t))
  const z = range(planes.map((p) => p.z))
  // Blank planes fill gaps; far apart indices would make a small file a huge stack.
  const places = new Set(planes.map((p) => `${p.t} ${p.z}`)).size
  if (places * 2 < t.count * z.count)
    throw new Error(
      `${image.name || 'The image'}: ${places} slices and time points recorded in a ${z.count} x ${t.count} range`,
    )
  const key = (time: number, channel: number, slice: number) =>
    (time * rest.channels.length + channel) * z.count + slice
  const held = new Map(
    planes.map((p) => [key(p.t - t.first, p.c, p.z - z.first), p]),
  )
  const planeVoxels = size[0] * size[1]
  return {
    ...rest,
    dims: [...size, z.count],
    timepoints: t.count,
    async read(time, wanted, signal) {
      const waiting: (() => Promise<void>)[] = []
      const out = wanted.map((channel): TypedVoxelArray => {
        const { datatypeCode } = rest.channels[channel]
        // RGB24 voxels are three bytes.
        const make = getTypedArrayConstructor(datatypeCode) ?? Uint8Array
        const samples = datatypeCode === NiiDataType.DT_RGB24 ? 3 : 1
        const voxels = new make(planeVoxels * z.count * samples)
        for (let slice = 0; slice < z.count; slice++) {
          const plane = held.get(key(time, channel, slice))
          // Blank where a channel skipped a slice or time point.
          if (plane)
            waiting.push(async () => {
              voxels.set(
                new make(await plane.read(signal)),
                slice * planeVoxels * samples,
              )
            })
        }
        return voxels
      })
      const work = async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
          signal?.throwIfAborted()
          await next()
        }
      }
      try {
        await Promise.all(Array.from({ length: parallel }, work))
      } finally {
        waiting.length = 0 // one failed: the others stop
      }
      return out
    },
  }
}
