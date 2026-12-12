import {
  describeTiff,
  parseTiff,
  readTiffVolume,
  tiffVolumeAffine,
} from '@niivue/niivue'
import { readDm } from './dm'
import { asBytes, type EmImage, emptyNifti, type Vec3 } from './emImage'

/** Browsers refuse one buffer of 2 GiB; the header and margin fit under it. */
const MAX_STACK_BYTES = 1.9e9
const RGBA32 = 2304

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

async function decodeSlice(buffer: ArrayBuffer, name: string) {
  const magic = new DataView(buffer).getUint32(0)
  if (magic === 3 || magic === 4) return readDm(buffer)
  const tiff = await readTiffVolume(describeTiff(parseTiff(buffer)))
  if (tiff.datatypeCode === RGBA32)
    throw new Error(`Slice ${name} is a colour image`)
  return {
    dims: tiff.dims,
    datatypeCode: tiff.datatypeCode,
    voxels: tiff.img as EmImage['voxels'],
    slope: 1,
    intercept: 0,
    spacingUm: [0, 0, 0], // unread: TIFF resolution tags are seldom real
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
  let out: ReturnType<typeof emptyNifti> | undefined
  for (let z = 0; z < slices.length; z++) {
    signal?.throwIfAborted()
    const slice = slices[z]
    const buffer =
      typeof slice === 'string'
        ? await read(slice, options)
        : await slice.arrayBuffer()
    const image = await decodeSlice(buffer, names[z])
    const bytes = asBytes(image.voxels)
    if (!first || !out) {
      if (image.dims[2] !== 1)
        throw new Error(`Slice ${names[z]} holds ${image.dims[2]} planes`)
      if (bytes.length * slices.length > MAX_STACK_BYTES)
        throw new Error(
          `${slices.length} slices of this size need ${((bytes.length * slices.length) / 1e9).toFixed(1)} GB; ` +
            `at most ${Math.floor(MAX_STACK_BYTES / bytes.length)} fit. Convert a larger stack to OME-Zarr.`,
        )
      first = image
      const dims: Vec3 = [image.dims[0], image.dims[1], slices.length]
      out = emptyNifti(
        {
          dims,
          spacingUm,
          isCalibrated: true,
          affine: tiffVolumeAffine({ dims, spacingUm }),
          datatypeCode: image.datatypeCode,
          slope: image.slope,
          intercept: image.intercept,
        },
        image.voxels.BYTES_PER_ELEMENT,
      )
    }
    if (
      image.dims.some((n, i) => n !== first?.dims[i]) ||
      image.datatypeCode !== first.datatypeCode ||
      image.slope !== first.slope ||
      image.intercept !== first.intercept ||
      image.spacingUm.some((v, i) => v !== first?.spacingUm[i])
    )
      throw new Error(
        `Slice ${names[z]} differs from ${names[0]} in size, pixel size, data type or intensity scale`,
      )
    out.voxelBytes.set(bytes, z * bytes.length)
    onSlice?.(z + 1, slices.length)
  }
  return new File([out?.file ?? ''], `${name}.nii`)
}
