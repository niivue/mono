import { NiiDataType, parseTiff, readTiffImage } from '@niivue/niivue'
import { type Plane, stackOf } from './stack'
import type { MicroscopyImage } from './volumes'

export interface Plate {
  name: string
  rows: number
  columns: number
  /** The wells that were imaged. */
  wells: PlateWell[]
}

export interface PlateWell {
  /** Such as `B07`. */
  name: string
  /** From 0. */
  row: number
  column: number
  fields: PlateField[]
}

export interface PlateField {
  name: string
  /**
   * Where the field sits in its well, y up, to draw a map: micrometers, or
   * cells of the site grid (ImageXpress). Null when the index does not say.
   */
  position: [number, number] | null
  /**
   * `unverified`: from a URL, and not all read yet. Changes as planes are
   * read; a file missing at first can be asked for again.
   */
  readonly status: 'available' | 'unverified' | 'unavailable'
  /** Why it is unavailable: each missing file, or what was not recorded. */
  readonly problems: string[]
  /**
   * One per pixel size and set of slices and time points: channels recorded
   * with different ones are not joined. Empty when the plate lacks some of its planes.
   */
  images: MicroscopyImage[]
}

export interface PlateChannel {
  name: string
  color: [number, number, number] | null
  isBrightfield: boolean
  size: [number, number]
  /** Null when the files state none. */
  pixelUm: [number, number] | null
}

/** One TIFF the index lists. */
export interface PlatePlane {
  /** From 0. */
  row: number
  column: number
  field: number
  channel: number
  z: number
  t: number
  /** Relative to the index. */
  file: string
  zUm: number
  position: [number, number] | null
  /** Set when the microscope recorded no usable image. */
  problem?: string
}

export interface PlateIndex {
  name: string
  rows: number
  columns: number
  channels: Map<number, PlateChannel>
  planes: PlatePlane[]
}

/** Where the plate's files come from; paths are relative to the index. */
export interface PlateFiles {
  /** The index's own name. */
  name: string
  /** False when only reading a file can tell. */
  isListed: boolean
  has(path: string): boolean
  /** Throws `MissingFile` when it is not there. */
  read(path: string, signal?: AbortSignal): Promise<Blob>
}

class MissingFile extends Error {}

/** Planes fetched at once: what a browser opens to one HTTP/1.1 server. */
const PARALLEL = 6

/** Calls `each` for every match, letting the page draw in between. */
export async function scan(
  text: string,
  pattern: RegExp,
  each: (match: RegExpExecArray) => void,
) {
  let since = performance.now()
  for (const match of text.matchAll(pattern)) {
    each(match)
    if (performance.now() - since > 12) {
      await new Promise((resolve) => setTimeout(resolve))
      since = performance.now()
    }
  }
}

/** Null when the index states no place, or not a whole one. */
export function placeOf(x: string, y: string): [number, number] | null {
  const isStated = x && y && Number.isFinite(Number(x) + Number(y))
  return isStated ? [Number(x), Number(y)] : null
}

/** The channel color an emission wavelength suggests, in nanometers. */
export function emissionColor(nm: number): [number, number, number] | null {
  if (!(nm > 0)) return null
  if (nm < 490) return [0, 0, 255]
  if (nm < 570) return [0, 255, 0]
  if (nm < 650) return [255, 0, 0]
  return [255, 0, 255]
}

function localFiles(index: File, files: readonly File[]): PlateFiles {
  // Lower case: ImageXpress names its files .TIF or .tif.
  const key = (path: string) => path.toLowerCase()
  const byPath = new Map(files.map((file) => [key(pathOf(file)), file]))
  const folder = pathOf(index).slice(0, -index.name.length)
  const find = (path: string) => byPath.get(key(folder + path))
  return {
    name: index.name,
    isListed: true,
    has: (path) => find(path) !== undefined,
    async read(path) {
      const file = find(path)
      if (!file) throw new MissingFile(`${path} is missing`)
      return file
    },
  }
}

function remoteFiles(index: string): PlateFiles {
  const base = new URL(index, globalThis.location?.href)
  const name = decodeURIComponent(base.pathname.split('/').pop() ?? '')
  return {
    name,
    isListed: false,
    has: () => true,
    async read(path, signal) {
      // The index as given; `./` keeps `//host` in the folder. Its query goes
      // to every file: it may carry a token the host needs for all of them.
      const url = new URL(base)
      if (path !== name)
        url.pathname = new URL(
          `./${path.split('/').map(encodeURIComponent).join('/')}`,
          base,
        ).pathname
      const response = await fetch(url, { signal })
      if (response.status === 404 || response.status === 410)
        throw new MissingFile(`${path} is missing`)
      if (!response.ok) throw new Error(`${url} returned ${response.status}`)
      return response.blob()
    },
  }
}

const pathOf = (file: File) => file.webkitRelativePath || file.name

const FORMATS: [
  name: RegExp,
  open: (files: PlateFiles) => Promise<PlateIndex>,
][] = [
  [
    /^index(\.idx)?\.xml$/i,
    async (files) => (await import('./phenix')).indexPhenix(files),
  ],
  [
    /^measurementdata\.mlf$/i,
    async (files) => (await import('./yokogawa')).indexYokogawa(files),
  ],
  [
    /\.htd$/i,
    async (files) => (await import('./imagexpress')).indexImageXpress(files),
  ],
]

/** Harmony 6 and 7 name their index so, but so may any other program. */
export const isGenericName = (name: string) => /^index\.xml$/i.test(name)
export const isHarmony = (head: string) =>
  /<EvaluationInputData\b[^>]*\sxmlns="[^"]*\/HarmonyV\d+"/.test(head)

const formatOf = (name: string) => FORMATS.find(([is]) => is.test(name))

export async function readPlate(
  source: string | Iterable<File>,
): Promise<Plate> {
  if (typeof source === 'string') {
    const files = remoteFiles(source)
    const format = formatOf(files.name)
    if (!format)
      throw new Error(`${files.name || source} is not the index of a plate`)
    return plateOf(await format[1](files), files)
  }
  const all = [...source]
  // ImageXpress repeats its index in every subfolder: the outermost counts.
  // The shortest name first also passes over the `._` files macOS leaves.
  // `Index.xml` comes last: Harmony 5's is another format, beside the real one.
  const folderOf = (file: File) => pathOf(file).slice(0, -file.name.length)
  const outermost: File[] = []
  for (const file of all
    .filter((f) => formatOf(f.name))
    .sort(
      (a, b) =>
        folderOf(a).length - folderOf(b).length ||
        Number(isGenericName(a.name)) - Number(isGenericName(b.name)) ||
        a.name.length - b.name.length,
    ))
    if (
      !outermost.some((o) => folderOf(file).startsWith(folderOf(o))) &&
      (!isGenericName(file.name) || isHarmony(await file.slice(0, 1024).text()))
    )
      outermost.push(file)
  const [index, other] = outermost
  if (!index)
    throw new Error(
      'No plate here: an Opera Phenix Index.idx.xml or Index.xml, a Yokogawa MeasurementData.mlf or an ImageXpress .HTD file is needed',
    )
  if (other)
    throw new Error(
      `More than one plate here (${pathOf(index)}, ${pathOf(other)}): open one`,
    )
  const files = localFiles(index, all)
  return plateOf(await (formatOf(index.name) ?? FORMATS[0])[1](files), files)
}

/** `B07`; rows after Z are AA, AB. */
export const wellName = (row: number, column: number) =>
  (row > 25 ? 'A' : '') +
  String.fromCharCode(65 + (row % 26)) +
  String(column + 1).padStart(2, '0')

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

function plateOf(index: PlateIndex, files: PlateFiles): Plate {
  const { name, rows, columns, planes } = index
  if (!(rows > 0 && rows <= 52 && columns > 0 && columns <= 99))
    throw new Error(`A plate of ${rows} x ${columns} wells is not supported`)
  if (!planes.length) throw new Error('The plate index lists no images')
  const wells: PlateWell[] = []
  // Not row * columns + column: a column past the plate would land in the next row.
  for (const ofWell of groupBy(
    planes,
    (p) => `${p.row} ${p.column}`,
  ).values()) {
    const { row, column } = ofWell[0]
    if (!(row >= 0 && row < rows && column >= 0 && column < columns))
      throw new Error('The plate index lists a well outside the plate')
    wells.push({
      name: wellName(row, column),
      row,
      column,
      fields: [...groupBy(ofWell, (p) => p.field)]
        .sort(([a], [b]) => a - b)
        .map(([field, own]) => fieldOf(field, own, index.channels, files)),
    })
  }
  return { name, rows, columns, wells }
}

const distinct = (values: number[]) =>
  [...new Set(values)].sort((a, b) => a - b)

function fieldOf(
  field: number,
  planes: PlatePlane[],
  channels: PlateIndex['channels'],
  files: PlateFiles,
): PlateField {
  // What the index expects comes first: a missing file must not shorten a stack.
  const problems = planes.flatMap(({ file, problem }) =>
    problem
      ? [`${file}: ${problem}`]
      : files.has(file)
        ? []
        : [`${file} is missing`],
  )
  const byLayout = groupBy(
    groupBy(planes, (p) => p.channel),
    ([id, own]) => {
      const zs = distinct(own.map((p) => p.z))
      const ts = distinct(own.map((p) => p.t))
      // Two channels can have as many slices, further apart.
      const step = own.length > 1 ? stepOf(own).toFixed(2) : ''
      const isWhole = (n: number[]) => n[n.length - 1] - n[0] + 1 === n.length
      if (
        !problems.length &&
        (!isWhole(zs) ||
          !isWhole(ts) ||
          own.length !== zs.length * ts.length ||
          new Set(own.map((p) => `${p.z} ${p.t}`)).size !== own.length)
      )
        problems.push(`${channels.get(id)?.name}: some slices are not recorded`)
      const { size, pixelUm } = channels.get(id) ?? {}
      const pixel = pixelUm?.map((um) => um.toPrecision(6))
      return `${size} ${pixel} ${zs} ${ts} ${step}`
    },
  )
  const missing = new Map<string, string>()
  const unread = new Set(files.isListed ? [] : planes.map((p) => p.file))
  const read = async (file: string, size: number[], signal?: AbortSignal) => {
    try {
      const plane = await readPlane(files, file, size, signal)
      missing.delete(file)
      unread.delete(file)
      return plane
    } catch (error) {
      if (error instanceof MissingFile) missing.set(file, error.message)
      throw error
    }
  }
  return {
    name: String(field),
    position: planes[0].position,
    get problems() {
      return [...problems, ...missing.values()]
    },
    get status() {
      if (this.problems.length) return 'unavailable'
      return unread.size ? 'unverified' : 'available'
    },
    images: problems.length
      ? []
      : [...byLayout.values()].map((group) =>
          imageOf(
            group.map(([id, own]) => [channels.get(id) as PlateChannel, own]),
            read,
          ),
        ),
  }
}

/** Micrometers between slices. */
function stepOf(planes: PlatePlane[]) {
  const bottom = planes.reduce((a, b) => (b.z < a.z ? b : a))
  const top = planes.reduce((a, b) => (b.z > a.z ? b : a))
  return Math.abs(top.zUm - bottom.zUm) / (top.z - bottom.z)
}

function imageOf(
  group: [PlateChannel, PlatePlane[]][],
  read: (
    file: string,
    size: number[],
    signal?: AbortSignal,
  ) => Promise<ArrayBuffer>,
): MicroscopyImage {
  const [{ size, pixelUm }, first] = group[0]
  const isFlat = first.every((p) => p.z === first[0].z)
  const stepUm = isFlat ? pixelUm?.[0] : stepOf(first)
  const brightfield = group.filter(([c]) => c.isBrightfield).length
  return stackOf(
    group.flatMap(([, own], c) =>
      own.map(
        ({ t, z, file }): Plane => ({
          t,
          c,
          z,
          read: (signal) => read(file, size, signal),
        }),
      ),
    ),
    {
      name:
        brightfield === group.length
          ? 'Brightfield'
          : brightfield
            ? 'Fluorescence and brightfield'
            : 'Fluorescence',
      size,
      // Without a step, uncalibrated: a guess would distort the depth.
      spacingUm: pixelUm && stepUm ? [...pixelUm, stepUm] : null,
      channels: group.map(([{ name, color }]) => ({
        name,
        color,
        datatypeCode: NiiDataType.DT_UINT16,
      })),
      parallel: PARALLEL,
    },
  )
}

async function readPlane(
  files: PlateFiles,
  file: string,
  [width, height]: number[],
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const blob = await files.read(file, signal)
  const { data, ...plane } = await readTiffImage(
    parseTiff(await blob.arrayBuffer()),
    0,
  )
  if (
    !(data instanceof Uint16Array) ||
    plane.samplesPerPixel !== 1 ||
    plane.width !== width ||
    plane.height !== height
  )
    throw new Error(`${file} is not a ${width} x ${height} 16-bit image`)
  return data.byteLength === data.buffer.byteLength
    ? (data.buffer as ArrayBuffer)
    : data.slice().buffer
}
