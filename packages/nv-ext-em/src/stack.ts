import {
  describeTiff,
  NiiDataType,
  parseTiff,
  readTiffVolume,
  tiffVolumeAffine,
} from '@niivue/niivue'
import { readDm } from './dm'
import { type EmImage, niftiHeader, type Vec3 } from './emImage'

/** Browsers refuse one buffer of 2 GiB; the header and margin fit under it. */
const MAX_STACK_BYTES = 1.9e9

export interface StackOptions {
  /**
   * Voxel size in micrometres: column, row and section spacing. Required,
   * because slice files seldom state it and never state the last.
   */
  spacingUm: Vec3
  /** Name of the volume. */
  name?: string
  /** Called after each slice is decoded. */
  onSlice?: (done: number, total: number) => void
  signal?: AbortSignal
  /** Reads the URLs, e.g. to add credentials or retry. Default `fetch`. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>
}

const nameOf = (slice: File | string): string =>
  typeof slice === 'string'
    ? (slice.split(/[?#]/)[0].split('/').pop() ?? slice)
    : slice.name

/** Slices sorted by name, numbers by value: `z2` before `z10`. */
export function naturalOrder<T extends File | string>(
  slices: Iterable<T>,
): T[] {
  const { compare } = new Intl.Collator('en', { numeric: true })
  return [...slices].sort((a, b) => compare(nameOf(a), nameOf(b)))
}

/**
 * Throw if numbered slices are not evenly spaced in the order given: a missing
 * one would shift every slice after it. Names that do not differ in exactly
 * one number are taken as ordered.
 */
function checkNumbering(names: string[]): void {
  const parts = names.map((name) => name.split(/(\d+)/))
  const differing = parts[0]
    .map((_, i) => i)
    .filter((i) => parts.some((p) => p[i] !== parts[0][i]))
  const isNumbered =
    parts.every((p) => p.length === parts[0].length) &&
    differing.length === 1 &&
    differing[0] % 2 === 1
  if (names.length < 2) return
  if (!isNumbered) return
  const numbers = parts.map((p) => Number(p[differing[0]]))
  const step = numbers[1] - numbers[0]
  for (let i = 1; i < numbers.length; i++) {
    if (step === 0 || numbers[i] - numbers[i - 1] !== step)
      throw new Error(
        `Slices are not evenly numbered: ${names[i - 1]} is followed by ${names[i]}`,
      )
  }
}

/** Equal in plane, but for the rounding of other units. */
const samePixel = (a: readonly number[], b: readonly number[]): boolean =>
  [0, 1].every((i) => Math.abs(a[i] - b[i]) <= 1e-5 * b[i])

async function decodeSlice(buffer: ArrayBuffer, name: string) {
  const magic = new DataView(buffer).getUint32(0)
  if (magic === 3 || magic === 4) return readDm(buffer)
  const source = describeTiff(parseTiff(buffer))
  const tiff = await readTiffVolume(source)
  if (tiff.datatypeCode === NiiDataType.DT_RGBA32)
    throw new Error(`Slice ${name} is a colour image`)
  return {
    dims: tiff.dims,
    datatypeCode: tiff.datatypeCode,
    voxels: tiff.img as EmImage['voxels'],
    slope: 1,
    intercept: 0,
    // Only OME and LSM metadata count: TIFF resolution tags are seldom real.
    spacingUm: source.ome?.spacingUm ?? source.lsm?.spacingUm ?? [0, 0, 0],
  }
}

async function read(
  url: string,
  { fetch: fetchUrl = fetch, signal }: StackOptions,
): Promise<ArrayBuffer> {
  try {
    const response = await fetchUrl(url, { signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.arrayBuffer()
  } catch (e) {
    signal?.throwIfAborted()
    throw new Error(
      `Slice ${nameOf(url)}: ${e instanceof Error ? e.message : e}`,
    )
  }
}

/**
 * Stack single-slice TIFF, DM3 or DM4 files, given as files or URLs, into one
 * volume. Pass the result to `nv.loadVolumes([{ url: file }])`.
 *
 * The list's order is the order of the sections, each lying deeper than the
 * last; reverse the list if yours run the other way, or the structure is
 * mirrored. Slices must already be aligned and evenly spaced.
 */
export async function stackSlices(
  slices: readonly (File | string)[],
  options: StackOptions,
): Promise<File> {
  const { spacingUm, name = 'stack', onSlice, signal } = options
  if (slices.length === 0) throw new Error('No slices to stack')
  if (!spacingUm.every((v) => v > 0 && Number.isFinite(v)))
    throw new Error('Slice spacing must be three sizes above zero')
  const twice = slices.find((s, i) => slices.indexOf(s) !== i)
  if (twice) throw new Error(`Slice ${nameOf(twice)} is listed more than once`)
  const names = slices.map(nameOf)
  checkNumbering(names)

  let first: Awaited<ReturnType<typeof decodeSlice>> | undefined
  const sections: BlobPart[] = []
  for (let z = 0; z < slices.length; z++) {
    signal?.throwIfAborted()
    const slice = slices[z]
    const buffer =
      typeof slice === 'string'
        ? await read(slice, options)
        : await slice.arrayBuffer()
    const image = await decodeSlice(buffer, names[z])
    if (!first) {
      first = image
      if (image.dims[2] !== 1)
        throw new Error(`Slice ${names[z]} holds ${image.dims[2]} planes`)
      const bytes = image.voxels.byteLength
      if (bytes * slices.length > MAX_STACK_BYTES)
        throw new Error(
          `${slices.length} slices of this size need ${((bytes * slices.length) / 1e9).toFixed(1)} GB; ` +
            `at most ${Math.floor(MAX_STACK_BYTES / bytes)} fit. Convert a larger stack to OME-Zarr.`,
        )
      const dims: Vec3 = [image.dims[0], image.dims[1], slices.length]
      sections.push(
        niftiHeader({
          ...image,
          dims,
          spacingUm,
          isCalibrated: true,
          affine: tiffVolumeAffine({ dims, spacingUm }),
        }),
      )
    }
    if (
      image.dims.some((n, i) => n !== first?.dims[i]) ||
      image.datatypeCode !== first.datatypeCode ||
      image.slope !== first.slope ||
      image.intercept !== first.intercept ||
      !samePixel(image.spacingUm, first.spacingUm)
    )
      throw new Error(
        `Slice ${names[z]} differs from ${names[0]} in size, pixel size, data type or intensity scale`,
      )
    sections.push(image.voxels as BlobPart)
    onSlice?.(z + 1, slices.length)
  }
  return new File(sections, `${name}.nii`)
}
