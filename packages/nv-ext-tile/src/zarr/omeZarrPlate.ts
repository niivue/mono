/**
 * OME-Zarr (NGFF) multi-well plates as the `Plate` of nv-ext-microscopy: the
 * map from the plate's and wells' metadata, each field's image only when asked.
 */
import { omeLengthToMicrons } from '@niivue/niivue'
import type {
  MicroscopyImage,
  Plate,
  PlateField,
  PlateWell,
} from '@niivue/nv-ext-microscopy'
import * as zarr from '@niivue/zarrita-rs/inline'
import { filePath } from '../fileTiles'
import {
  defaultOmeZarrLevel,
  type OmeZarrSource,
  omeZarrChannelName,
  omeZarrFetchStore,
  omeZarrNiftiDatatype,
  omeZarrParallelChannels,
  openOmeZarr,
  readOmeZarrFrame,
} from './omeZarrLoader'
import { zipStore } from './zipStore'

export interface OmeZarrPlateField extends PlateField {
  /**
   * Reads the field's metadata and fills `images`, empty until then. A field
   * missing from the store becomes `unavailable`. Any other failure rejects;
   * call again to retry either.
   */
  open(): Promise<void>
}

export interface OmeZarrPlateWell extends PlateWell {
  fields: OmeZarrPlateField[]
}

export interface OmeZarrPlate extends Plate {
  wells: OmeZarrPlateWell[]
  /** The plate's own names: a store may hold only some rows and columns. */
  rowNames: string[]
  columnNames: string[]
  /** Where the metadata contradicts itself, or lists a well the store lacks. */
  problems: string[]
}

type Store = Required<Pick<zarr.AsyncReadable, 'get' | 'getRange'>>

interface PlateJson {
  name?: string
  rows: { name: string }[]
  columns: { name: string }[]
  wells: ({ path?: string; rowIndex?: number; columnIndex?: number } | null)[]
  acquisitions?: { id: number; name?: string }[]
  field_count?: number
}
interface WellImage {
  path?: string
  acquisition?: number
}
interface WellJson {
  images?: unknown
}

/** Metadata files read at once. */
const PARALLEL = 32

/** The store in a folder pick or drop. */
function folderStore(files: Iterable<File>): Store {
  const byPath = new Map([...files].map((file) => [filePath(file), file]))
  const groups = [...byPath.keys()].flatMap(
    (p) => /^(.*\/|)(zarr\.json|\.zattrs)$/.exec(p)?.[1] ?? [],
  )
  if (!groups.length) throw new Error('No OME-Zarr plate here')
  const root = groups.reduce((a, b) => (b.length < a.length ? b : a))
  if (!groups.every((group) => group.startsWith(root)))
    throw new Error('More than one OME-Zarr store here: open one of them')
  const bytesOf = async (blob?: Blob) =>
    blob && new Uint8Array(await blob.arrayBuffer())
  const find = (key: string) => byPath.get(root + key.slice(1))
  return {
    get: (key) => bytesOf(find(key)),
    getRange: (key, range) =>
      bytesOf(
        'suffixLength' in range
          ? find(key)?.slice(-range.suffixLength)
          : find(key)?.slice(range.offset, range.offset + range.length),
      ),
  }
}

/** The group at `path` as a store of its own. */
const within = (store: Store, path: string): Store => ({
  get: (key, options) => store.get(`/${path}${key}`, options),
  getRange: (key, range, options) =>
    store.getRange(`/${path}${key}`, range, options),
})

/** Whether a path of the metadata leaves its group, as a URL resolves it. */
const isOutside = (path: string) => /(^|[/\\])(\.|%2e){2}([/\\]|$)/i.test(path)

/** A group's OME metadata, or null when the store has no such group. */
async function omeAttrs<T>(
  store: Store,
  path: '' | `/${string}`,
  version: 2 | 3,
  signal?: AbortSignal,
): Promise<T | null> {
  signal?.throwIfAborted()
  const file = version === 3 ? 'zarr.json' : '.zattrs'
  const bytes = await store.get(path ? `${path}/${file}` : `/${file}`, {
    signal,
  })
  if (!bytes) return null
  const node = JSON.parse(new TextDecoder().decode(bytes))
  const attrs = version === 3 ? node.attributes : node
  return attrs?.ome ?? attrs ?? null
}

/**
 * The wells and fields of an OME-Zarr plate (NGFF 0.4 or 0.5), from a URL, a
 * zipped store or the files of its folder. Reads the plate's metadata and each
 * well's, no pixels. `await field.open()` before using `field.images`.
 * Aborting `signal` stops the reads of the metadata and rejects.
 */
export async function openOmeZarrPlate(
  source: string | Blob | Iterable<File>,
  { signal }: { signal?: AbortSignal } = {},
): Promise<OmeZarrPlate> {
  const store: Store =
    typeof source === 'string'
      ? omeZarrFetchStore(source)
      : source instanceof Blob
        ? zipStore(source)
        : folderStore(source)
  let version: 2 | 3 = 3
  let attrs = await omeAttrs<{ plate?: PlateJson }>(store, '', version, signal)
  if (!attrs) {
    version = 2
    attrs = await omeAttrs(store, '', version, signal)
  }
  const plate = attrs?.plate
  if (!plate?.rows || !plate.columns || !plate.wells)
    throw new Error('Not an OME-Zarr plate')
  const rowNames = plate.rows.map((r) => r.name)
  const columnNames = plate.columns.map((c) => c.name)
  const problems: string[] = []

  const listed = new Map<string, OmeZarrPlateWell>()
  for (const entry of plate.wells) {
    const { path, rowIndex, columnIndex } = entry ?? {}
    if (typeof path !== 'string') {
      problems.push('The plate lists a well without a usable path')
      continue
    }
    const names = path.split('/')
    const row = rowNames.indexOf(names[0])
    const column = columnNames.indexOf(names[1])
    if (names.length !== 2 || row < 0 || column < 0 || isOutside(path))
      problems.push(`Well ${path} is not in the plate's rows and columns`)
    else if (listed.has(path)) problems.push(`Well ${path} is listed twice`)
    else {
      // The path says which well the pixels are of (0.1 states nothing else).
      if ((rowIndex ?? row) !== row || (columnIndex ?? column) !== column)
        problems.push(`Well ${path} states another row or column`)
      listed.set(path, {
        name: names[0] + names[1].padStart(2, '0'),
        row,
        column,
        fields: [],
      })
    }
  }

  const acquisitions = new Map(
    plate.acquisitions?.map((a) => [a.id, a.name ?? `acquisition ${a.id}`]),
  )
  const waiting = [...listed]
  const work = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [path, well] = next
      const attrs = await omeAttrs<{ well?: WellJson }>(
        store,
        `/${path}`,
        version,
        signal,
      )
      if (!attrs?.well) {
        problems.push(`Well ${path} is missing`)
        continue
      }
      if (!Array.isArray(attrs.well.images)) {
        problems.push(`Well ${path} lists no images`)
        continue
      }
      const seen = new Set<string>()
      for (const entry of attrs.well.images as (WellImage | null)[]) {
        const { path: image, acquisition } = entry ?? {}
        if (typeof image !== 'string' || isOutside(image)) {
          problems.push(`Well ${path} lists an image without a usable path`)
          continue
        }
        if (seen.has(image)) {
          problems.push(`Field ${path}/${image} is listed twice`)
          continue
        }
        seen.add(image)
        // The same path can be another acquisition in the next well.
        const run =
          acquisitions.size > 1 &&
          acquisition !== undefined &&
          acquisitions.get(acquisition)
        well.fields.push(
          fieldOf(
            store,
            `${path}/${image}`,
            run ? `${image} (${run})` : image,
            version,
          ),
        )
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: PARALLEL }, work))
  } finally {
    waiting.length = 0 // one failed: the others stop
  }
  signal?.throwIfAborted() // a zip or folder read runs on past an abort

  const wells = [...listed.values()]
    .filter((w) => w.fields.length)
    .sort((a, b) => a.row - b.row || a.column - b.column)
  if (!wells.length) throw new Error('The OME-Zarr plate lists no images')
  const most = wells.reduce((n, w) => Math.max(n, w.fields.length), 0)
  if ((plate.field_count ?? most) !== most)
    problems.push(
      `The plate states ${plate.field_count} fields a well; its wells list ${most} at most`,
    )
  return {
    name: plate.name ?? 'OME-Zarr plate',
    rows: rowNames.length,
    columns: columnNames.length,
    rowNames,
    columnNames,
    wells,
    problems,
  }
}

function fieldOf(
  store: Store,
  path: string,
  name: string,
  version: 2 | 3,
): OmeZarrPlateField {
  return {
    name,
    position: null,
    problems: [],
    images: [],
    get status() {
      if (this.problems.length) return 'unavailable'
      return this.images.length ? 'available' : 'unverified'
    },
    async open() {
      if (this.images.length) return
      try {
        const source = await openOmeZarr(within(store, path), {
          zarrVersion: version,
        })
        this.images = [imageOf(source)]
        this.problems.length = 0
      } catch (error) {
        if (!zarr.isZarritaError(error, 'NotFoundError')) throw error
        this.problems.splice(
          0,
          Infinity,
          `${path}${error.path ?? ''} is missing`,
        )
      }
    },
  }
}

function imageOf(source: OmeZarrSource): MicroscopyImage {
  const { axes, indices, info, order } = source
  const index = defaultOmeZarrLevel(source)
  const { dims, spacingUm, dtype, datasetIndex, channelBytes } =
    source.levels[index]
  const [x, y, z] = spacingUm
  const isFlat = dims[2] === 1
  const { scale } = info.datasets[datasetIndex]
  const isCalibrated = [order.x, order.y, ...(isFlat ? [] : [order.z])].every(
    (i) => {
      const axis = indices.spatial[i]
      const { unit } = axes[axis]
      // An unusable scale is 0 here; the loader's spacing takes it as 1.
      return unit !== null && omeLengthToMicrons(scale?.[axis] ?? 0, unit) > 0
    },
  )
  const datatypeCode = omeZarrNiftiDatatype(dtype)
  return {
    name: index ? `Reduced resolution, level ${index}` : 'Full resolution',
    dims,
    spacingUm: isCalibrated ? [x, y, isFlat ? x : z] : null,
    timepoints: source.timepointCount,
    channels: Array.from({ length: source.channelCount }, (_, c) => {
      const color = info.channels[c]?.color
      return {
        name: omeZarrChannelName(source, c),
        color: color ? [...color] : null,
        datatypeCode,
      }
    }),
    async read(t, channels, signal) {
      const frames = new Array(channels.length)
      let next = 0
      const work = async () => {
        while (next < channels.length) {
          const i = next++
          frames[i] = await readOmeZarrFrame(
            source,
            index,
            channels[i],
            t,
            signal,
          )
        }
      }
      const parallel = omeZarrParallelChannels(channels.length, channelBytes)
      try {
        await Promise.all(Array.from({ length: parallel }, work))
      } finally {
        next = channels.length // one failed: the others stop
      }
      return frames
    },
  }
}
