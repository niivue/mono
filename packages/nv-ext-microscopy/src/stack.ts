import {
  getTypedArrayConstructor,
  NiiDataType,
  type TypedVoxelArray,
} from '@niivue/niivue'
import type { MicroscopyImage } from './volumes'

/** The different `values`, lowest first. */
export const distinct = (values: Iterable<number>) =>
  [...new Set(values)].sort((a, b) => a - b)

export const groupBy = <T, K>(items: Iterable<T>, keyOf: (item: T) => K) => {
  const groups = new Map<K, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

/** By bytes per sample. */
export const DATATYPES: Record<number, number> = {
  1: NiiDataType.DT_UINT8,
  2: NiiDataType.DT_UINT16,
  4: NiiDataType.DT_FLOAT32,
}

export const arrayOf = (datatypeCode: number) =>
  getTypedArrayConstructor(datatypeCode) ?? Uint8Array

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

/** What `run` gives for each of `items`, at most `parallel` at once. */
export async function mapPool<T, R>(
  items: T[],
  parallel: number,
  run: (item: T, index: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const work = async () => {
    while (next < items.length) {
      const i = next++
      signal?.throwIfAborted()
      out[i] = await run(items[i], i)
    }
  }
  try {
    await Promise.all(Array.from({ length: parallel }, work))
  } finally {
    next = items.length // one failed: the others stop
  }
  signal?.throwIfAborted()
  return out
}

/** `readBytes` in pieces, so that an abort stops a long read part way. */
export async function readInPieces(
  file: Blob,
  from: number,
  length: number,
  signal?: AbortSignal,
) {
  const PIECE = 32 * 2 ** 20
  if (length <= PIECE || from + length > file.size)
    return readBytes(file, from, length)
  const out = new Uint8Array(length)
  const starts = Array.from(
    { length: Math.ceil(length / PIECE) },
    (_, i) => i * PIECE,
  )
  await mapPool(
    starts,
    2,
    async (at) => {
      const size = Math.min(PIECE, length - at)
      out.set(new Uint8Array(await readBytes(file, from + at, size)), at)
    },
    signal,
  )
  return out.buffer
}

/**
 * Copies pixels `step` samples apart, from `first` on, to pixels side by side
 * from `at` on; `row` and `toRow` are from one row to the next. `red`, for color:
 * 0 when stored as RGB, 2 as BGR. An array parameter, or an offset that varies in
 * the color loop, makes it slower by a quarter or more.
 */
export function copyPixels(
  from: TypedVoxelArray,
  first: number,
  step: number,
  row: number,
  to: TypedVoxelArray,
  at: number,
  toRow: number,
  width: number,
  height: number,
  red?: 0 | 2,
) {
  if (red === undefined && step !== 1 && toRow === width)
    return copyOne(from, first, step, row, to, at, width, height)
  for (let y = 0; y < height; y++) {
    const start = first + y * row
    let o = at + y * toRow
    if (red === 2)
      for (let x = 0, i = start; x < width; x++, i += step, o += 3) {
        to[o] = from[i + 2]
        to[o + 1] = from[i + 1]
        to[o + 2] = from[i]
      }
    else if (red === 0)
      for (let x = 0, i = start; x < width; x++, i += step, o += 3) {
        to[o] = from[i]
        to[o + 1] = from[i + 1]
        to[o + 2] = from[i + 2]
      }
    else if (step === 1) to.set(from.subarray(start, start + width), o)
    else copyOne(from, start, step, 0, to, o, width, 1)
  }
}

/**
 * Chromium is a tenth slower with this loop inside `copyPixels`, a ninth
 * parameter, or `first + y * row`.
 */
function copyOne(
  from: TypedVoxelArray,
  first: number,
  step: number,
  row: number,
  to: TypedVoxelArray,
  at: number,
  width: number,
  height: number,
) {
  for (let y = 0, o = at; y < height; y++)
    for (let x = 0, i = y * row + first; x < width; x++, i += step)
      to[o++] = from[i]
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

export const rangeOf = (values: number[]) => {
  const all = distinct(values)
  return { first: all[0], count: all[all.length - 1] - all[0] + 1 }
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
  const t = rangeOf(planes.map((p) => p.t))
  const z = rangeOf(planes.map((p) => p.z))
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
        const samples = datatypeCode === NiiDataType.DT_RGB24 ? 3 : 1
        const make = arrayOf(datatypeCode)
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
      await mapPool(waiting, parallel, (read) => read(), signal)
      return out
    },
  }
}
