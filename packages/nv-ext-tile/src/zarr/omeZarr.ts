/**
 * Parse OME-Zarr (OME-NGFF) group metadata.
 *
 * An OME-Zarr image is a Zarr GROUP whose attributes describe a multiscale
 * pyramid (named axes plus one dataset per resolution level) and, when the
 * writer cares about display, an `omero` block naming each channel's label,
 * colour and intensity window. This module turns that already-fetched JSON
 * into typed structures and answers the axis questions every consumer has
 * (which dimension is channel? which spatial axis is display x?). It never
 * touches the network, so the Bun unit tests exercise it directly; store
 * access and chunk decoding live in `omeZarrLoader.ts`.
 * See `notes/ome-zarr-format.md`.
 */

import type { TypedVoxelArray } from '@niivue/niivue'
import { omeLengthToMicrons } from '@niivue/niivue'

/**
 * A zero-filled typed array of `source`'s concrete type. Shared by the
 * whole-level loader's block transpose and the chunk source's brick repack,
 * which both rebuild a read block without knowing its dtype statically.
 */
export function allocTypedArrayLike<T extends TypedVoxelArray>(
  source: T,
  length: number,
): T {
  const ctor = source.constructor as new (length: number) => T
  return new ctor(length)
}

/** One entry of a multiscale's `axes` list. */
export interface OmeZarrAxis {
  /** Axis name: conventionally `t`, `c`, `z`, `y`, `x`. */
  name: string
  /** `time`, `channel` or `space`; inferred from the name when not stated. */
  type: string
  /** Unit string as written (`micrometer`, `nanometer`, ...), or null. */
  unit: string | null
  /**
   * RFC-4 anatomical direction of a space axis, lowest to highest index
   * (`left-to-right`, ...), when stated.
   */
  orientation?: string
}

/** One resolution level of the pyramid, finest first. */
export interface OmeZarrDataset {
  /** Store-relative path of the level's Zarr array. */
  path: string
  /** Per-axis scale factors, or null when the dataset states none. */
  scale: number[] | null
  /** Per-axis translation, or null when the dataset states none. */
  translation: number[] | null
}

/** An omero channel's intensity window. */
export interface OmeZarrWindow {
  /** Display window lower bound (maps to the colormap's dark end). */
  start: number
  /** Display window upper bound. */
  end: number
  /** Stated data minimum, or null. */
  min: number | null
  /** Stated data maximum, or null. */
  max: number | null
}

/** Display metadata for one channel, from the `omero.channels` list. */
export interface OmeZarrChannel {
  label: string | null
  /** Channel colour as 0-255 RGB, or null when absent or malformed. */
  color: readonly [number, number, number] | null
  window: OmeZarrWindow | null
  /** False only when the file explicitly deactivates the channel. */
  active: boolean
}

/** Everything this package reads from an OME-Zarr group's attributes. */
export interface OmeZarrInfo {
  /** The `multiscales` (or 0.5 `ome`) version string, or null. */
  version: string | null
  /** The multiscale's stated name, or null. */
  name: string | null
  /** Declared axes, or null: 0.1-0.3 stores may omit them. */
  axes: OmeZarrAxis[] | null
  /** Resolution levels, finest first (the order the file lists them). */
  datasets: OmeZarrDataset[]
  /** Channel display metadata; empty when the group has no `omero` block. */
  channels: OmeZarrChannel[]
  /**
   * The writer's chosen plane and timepoint (`omero.rdefs.defaultZ` and
   * `defaultT`), each null when the file states none.
   */
  defaults: { z: number | null; t: number | null }
  /** Whether the group declares `image-label` metadata (a segmentation). */
  isLabel: boolean
  /** `image-label.colors` by label value, 0-255 RGBA; empty when absent. */
  labelColors: { id: number; rgba: [number, number, number, number] }[]
  /**
   * The group's `attribution` (a NiiVue convention, not NGFF): string fields
   * only, `url` only when http(s). Null when absent.
   */
  attribution: OmeZarrAttribution | null
  /**
   * 0.6 multiscale `affine` from the intrinsic coordinate system to one whose
   * spatial axes are named x, y, z, turned to RAS+ by the RFC-4 directions all
   * three state, else read as RAS+ (NIfTI scanner space, a NiiVue convention).
   * Rows world [x, y, z], columns intrinsic [x, y, z, 1], both in micrometres.
   * Null when the store states none.
   */
  affine: number[][] | null
  /** Whether the axes `affine` maps to state a known length unit. */
  isAffineCalibrated: boolean
}

/** Credit for a store; the shape of `NVSlideAttribution`. */
export interface OmeZarrAttribution {
  title?: string
  url?: string
  license?: string
  credit?: string
  citation?: string
  modified?: string
}

const ATTRIBUTION_KEYS = [
  'title',
  'url',
  'license',
  'credit',
  'citation',
  'modified',
] as const

function parseAttribution(value: unknown): OmeZarrAttribution | null {
  const obj = asObject(value)
  if (!obj) return null
  const out: OmeZarrAttribution = {}
  for (const key of ATTRIBUTION_KEYS) {
    const v = obj[key]
    if (typeof v === 'string' && v !== '') out[key] = v
  }
  if (out.url && !/^https?:\/\//i.test(out.url)) delete out.url
  return Object.keys(out).length > 0 ? out : null
}

function parseLabelColors(imageLabel: JsonObject | null) {
  const colors = Array.isArray(imageLabel?.colors) ? imageLabel.colors : []
  const out: OmeZarrInfo['labelColors'] = []
  for (const entry of colors) {
    const obj = asObject(entry)
    const id = obj?.['label-value']
    const rgba = asNumberArray(obj?.rgba)
    if (
      typeof id === 'number' &&
      Number.isInteger(id) &&
      rgba?.length === 4 &&
      rgba.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
    )
      out.push({ id, rgba: [rgba[0], rgba[1], rgba[2], rgba[3]] })
  }
  return out
}

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as JsonObject
  }
  return null
}

function asNumberArray(value: unknown): number[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const nums = value.filter((v): v is number => typeof v === 'number')
  return nums.length === value.length ? nums : null
}

/** Axis type from a conventional single-letter name, else empty. */
function inferAxisType(name: string): string {
  const n = name.toLowerCase()
  if (n === 't') {
    return 'time'
  }
  if (n === 'c') {
    return 'channel'
  }
  if (n === 'x' || n === 'y' || n === 'z') {
    return 'space'
  }
  return ''
}

/** 0.3 wrote axes as bare name strings; 0.4+ as objects. Both are accepted. */
function parseAxis(entry: unknown): OmeZarrAxis | null {
  if (typeof entry === 'string') {
    return { name: entry, type: inferAxisType(entry), unit: null }
  }
  const obj = asObject(entry)
  if (!obj || typeof obj.name !== 'string') {
    return null
  }
  const type = typeof obj.type === 'string' ? obj.type : inferAxisType(obj.name)
  const axis: OmeZarrAxis = {
    name: obj.name,
    type,
    unit: typeof obj.unit === 'string' ? obj.unit : null,
  }
  const orientation = asObject(obj.orientation)
  if (
    orientation?.type === 'anatomical' &&
    typeof orientation.value === 'string'
  )
    axis.orientation = orientation.value
  return axis
}

/** A transform list with 0.6 `sequence` entries expanded in place. */
function flatTransforms(list: unknown): JsonObject[] {
  const out: JsonObject[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const t = asObject(raw)
    if (t?.type === 'sequence') out.push(...flatTransforms(t.transformations))
    else if (t) out.push(t)
  }
  return out
}

function parseDataset(entry: unknown): OmeZarrDataset | null {
  const obj = asObject(entry)
  if (!obj || typeof obj.path !== 'string') {
    return null
  }
  let scale: number[] | null = null
  let translation: number[] | null = null
  for (const transform of flatTransforms(obj.coordinateTransformations)) {
    if (transform.type === 'scale') {
      scale = scale ?? asNumberArray(transform.scale)
    } else if (transform.type === 'translation') {
      translation = translation ?? asNumberArray(transform.translation)
    }
  }
  return { path: obj.path, scale, translation }
}

/**
 * An omero colour is hex RGB, `"FF0000"`, though writers also produce a
 * leading `#` and an appended alpha byte, both tolerated (alpha is dropped).
 */
export function parseOmeroColor(
  value: unknown,
): readonly [number, number, number] | null {
  if (typeof value !== 'string') {
    return null
  }
  const hex = value.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) {
    return null
  }
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
  ]
}

function parseChannel(entry: unknown): OmeZarrChannel {
  const obj = asObject(entry) ?? {}
  const windowObj = asObject(obj.window)
  let window: OmeZarrWindow | null = null
  if (
    windowObj &&
    typeof windowObj.start === 'number' &&
    typeof windowObj.end === 'number'
  ) {
    window = {
      start: windowObj.start,
      end: windowObj.end,
      min: typeof windowObj.min === 'number' ? windowObj.min : null,
      max: typeof windowObj.max === 'number' ? windowObj.max : null,
    }
  }
  return {
    label: typeof obj.label === 'string' ? obj.label : null,
    color: parseOmeroColor(obj.color),
    window,
    active: obj.active !== false,
  }
}

/**
 * The channels shown by default: those not marked `active: false` (a channel
 * without a flag, or without omero, counts as active). When every channel is
 * marked inactive, channel 0: that is usually a metadata slip, and a blank view
 * gives no hint why.
 */
export function omeroActiveChannels(
  channels: readonly OmeZarrChannel[],
  count: number,
): number[] {
  const active = Array.from({ length: count }, (_, c) => c).filter(
    (c) => channels[c]?.active ?? true,
  )
  return active.length > 0 ? active : [0]
}

/**
 * Parse an OME-Zarr group's attributes.
 *
 * Accepts every layout the format has shipped: a v2 `.zattrs` object with
 * `multiscales`/`omero` at its top level (0.1-0.4), or a v3 attributes object
 * with the same keys wrapped in `ome` (0.5). Throws when there is no
 * multiscale image to read.
 */
export function parseOmeZarrAttrs(attrs: unknown): OmeZarrInfo {
  const rootAttrs = asObject(attrs)
  const ome = asObject(rootAttrs?.ome) ?? rootAttrs
  const multiscales = Array.isArray(ome?.multiscales) ? ome.multiscales : null
  const multiscale = asObject(multiscales?.[0])
  if (!multiscale) {
    throw new Error('OME-Zarr: group metadata has no multiscales')
  }

  // 0.6 moves the axes into `coordinateSystems`; the intrinsic one is what
  // every dataset transform outputs to.
  const systems = (
    Array.isArray(multiscale.coordinateSystems)
      ? multiscale.coordinateSystems
      : []
  )
    .map(parseCoordinateSystem)
    .filter((cs) => cs !== null)
  const firstDataset = asObject(
    Array.isArray(multiscale.datasets) ? multiscale.datasets[0] : null,
  )
  const firstTransform = asObject(
    Array.isArray(firstDataset?.coordinateTransformations)
      ? firstDataset.coordinateTransformations[0]
      : null,
  )
  const intrinsicName = systemName(firstTransform?.output)
  const intrinsic =
    systems.find((cs) => cs.name === intrinsicName) ?? systems[0] ?? null

  let axes: OmeZarrAxis[] | null = intrinsic?.axes ?? null
  if (Array.isArray(multiscale.axes)) {
    const parsed = multiscale.axes.map(parseAxis)
    if (parsed.every((axis): axis is OmeZarrAxis => axis !== null)) {
      axes = parsed
    }
  }

  const datasets = Array.isArray(multiscale.datasets)
    ? multiscale.datasets
        .map(parseDataset)
        .filter((ds): ds is OmeZarrDataset => ds !== null)
    : []
  if (datasets.length === 0) {
    throw new Error('OME-Zarr: multiscale lists no datasets')
  }

  const omero = asObject(ome?.omero) ?? asObject(rootAttrs?.omero)
  const channels = Array.isArray(omero?.channels)
    ? omero.channels.map(parseChannel)
    : []
  const rdefs = asObject(omero?.rdefs)
  const defaults = {
    z: asIndex(rdefs?.defaultZ),
    t: asIndex(rdefs?.defaultT),
  }

  return {
    version:
      typeof multiscale.version === 'string'
        ? multiscale.version
        : typeof ome?.version === 'string'
          ? ome.version
          : null,
    name: typeof multiscale.name === 'string' ? multiscale.name : null,
    axes,
    datasets,
    channels,
    defaults,
    isLabel: asObject(ome?.['image-label']) !== null,
    labelColors: parseLabelColors(asObject(ome?.['image-label'])),
    attribution: parseAttribution(rootAttrs?.attribution),
    ...((intrinsic &&
      parseWorldAffine(
        multiscale.coordinateTransformations,
        intrinsic,
        systems,
      )) ?? { affine: null, isAffineCalibrated: false }),
  }
}

interface CoordinateSystem {
  name: string
  axes: OmeZarrAxis[]
}

function parseCoordinateSystem(entry: unknown): CoordinateSystem | null {
  const obj = asObject(entry)
  if (!obj || typeof obj.name !== 'string' || !Array.isArray(obj.axes)) {
    return null
  }
  const axes = obj.axes.map(parseAxis)
  return axes.every((axis): axis is OmeZarrAxis => axis !== null)
    ? { name: obj.name, axes }
    : null
}

/** Whether `axis` states a length unit that {@link omeAxisMicrons} knows. */
export function hasLengthUnit(axis: OmeZarrAxis): boolean {
  return !!axis.unit && omeLengthToMicrons(1, axis.unit) > 0
}

/** Micrometres per unit of `axis` (1 when unstated or unknown). */
export function omeAxisMicrons(axis: OmeZarrAxis): number {
  return omeLengthToMicrons(1, axis.unit ?? undefined) || 1
}

/** A 0.6 `input`/`output` reference: `{ name }`, or a bare name. */
function systemName(ref: unknown): unknown {
  return typeof ref === 'string' ? ref : asObject(ref)?.name
}

// RFC-4 anatomical directions (lowest to highest index) as RAS world axis and
// sign. Quadruped and tissue terms (rostral, dorsal, apical, ...) have no one
// RAS reading, so those axes take the default turn.
export const RAS_TERMS: Record<string, readonly [number, number]> = {
  'left-to-right': [0, 1],
  'right-to-left': [0, -1],
  'posterior-to-anterior': [1, 1],
  'anterior-to-posterior': [1, -1],
  'inferior-to-superior': [2, 1],
  'superior-to-inferior': [2, -1],
}

/**
 * The first multiscale `affine` from `intrinsic` to a system with x, y, z
 * axes, as rows world [x, y, z] by columns intrinsic [x, y, z, 1], in
 * micrometres; see {@link OmeZarrInfo.affine}. Intrinsic spatial axes map to
 * x, y, z as the loader maps them (by name, else by position). An affine whose
 * time or channel coefficient moves the world position is skipped with a
 * warning (one 3D affine cannot hold it; the store still opens for slides and
 * stored-order reads). Other transform types are not read.
 */
function parseWorldAffine(
  list: unknown,
  intrinsic: CoordinateSystem,
  systems: CoordinateSystem[],
): Pick<OmeZarrInfo, 'affine' | 'isAffineCalibrated'> | null {
  const { spatial } = omeZarrAxisIndices(intrinsic.axes)
  if (spatial.length !== 3) return null
  const order = omeZarrSpatialOrder(intrinsic.axes, spatial)
  const cols = [order.x, order.y, order.z].map((p) => spatial[p])
  for (const raw of Array.isArray(list) ? list : []) {
    const t = asObject(raw)
    if (t?.type !== 'affine' || systemName(t.input) !== intrinsic.name) {
      continue
    }
    const output = systems.find((cs) => cs.name === systemName(t.output))
    const rows = Array.isArray(t.affine) ? t.affine.map(asNumberArray) : []
    const n = intrinsic.axes.length
    // A homogeneous (M+1)x(N+1) form carries a last [0, ..., 0, 1] row.
    if (
      !output ||
      (rows.length !== output.axes.length &&
        rows.length !== output.axes.length + 1) ||
      rows.some((row) => row?.length !== n + 1)
    ) {
      continue
    }
    const worldRows = ['x', 'y', 'z'].map((name) =>
      output.axes.findIndex((axis) => axis.name.toLowerCase() === name),
    )
    if (worldRows.includes(-1)) continue
    const moves = (row: number[]) =>
      row.some((v, c) => c < n && v !== 0 && !cols.includes(c))
    if (worldRows.some((r) => moves(rows[r] as number[]))) {
      console.warn(
        'OME-Zarr: skipping an affine that moves world position with a time or channel axis',
      )
      continue
    }
    const world = worldRows.map((r) => {
      const row = rows[r] as number[]
      const out = omeAxisMicrons(output.axes[r])
      return [
        ...cols.map((c) => (row[c] * out) / omeAxisMicrons(intrinsic.axes[c])),
        row[n] * out,
      ]
    })
    // Directions on the output axes say what its x, y, z mean, such as LPS.
    const terms = worldRows.flatMap((r) => {
      const term = RAS_TERMS[output.axes[r].orientation ?? '']
      return term ? [term] : []
    })
    const affine: number[][] = []
    if (new Set(terms.map(([w]) => w)).size < 3) affine.push(...world)
    else
      terms.forEach(([w, sign], i) => {
        affine[w] = world[i].map((v) => v * sign)
      })
    return {
      affine,
      isAffineCalibrated: worldRows.some((r) => hasLengthUnit(output.axes[r])),
    }
  }
  return null
}

/** A non-negative integer, else null. */
function asIndex(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : null
}

/**
 * Whether an omero window can describe data of this dtype.
 *
 * Some writers emit a placeholder block (`start` 0, `end` 1, `min` 0, `max`
 * 1) whatever the data holds. On integer data such a window paints every
 * voxel at full colour, so it is ignored and the caller falls back to the
 * data's own range. Float data may legitimately live in 0 to 1, so only an
 * empty or inverted window is rejected there.
 */
export function omeroWindowUsable(
  window: OmeZarrWindow,
  dtype: string,
): boolean {
  if (!(window.end > window.start)) {
    return false
  }
  if (dtype.startsWith('float')) {
    return true
  }
  return (
    window.end - window.start > 1 && !(window.max !== null && window.max <= 1)
  )
}

/** The 0.1-0.3 fixed dimension order, which files without axes rely on. */
const DEFAULT_AXES: readonly OmeZarrAxis[] = [
  { name: 't', type: 'time', unit: null },
  { name: 'c', type: 'channel', unit: null },
  { name: 'z', type: 'space', unit: null },
  { name: 'y', type: 'space', unit: null },
  { name: 'x', type: 'space', unit: null },
]

/**
 * The concrete axes of an array with `rank` dimensions: the declared ones
 * when present (their count must match), else the trailing slice of the
 * pre-0.4 fixed order `t c z y x`.
 */
export function omeZarrResolveAxes(
  info: OmeZarrInfo,
  rank: number,
): OmeZarrAxis[] {
  if (info.axes) {
    if (info.axes.length !== rank) {
      throw new Error(
        `OME-Zarr: ${info.axes.length} axes declared for a ${rank}-dimensional array`,
      )
    }
    return info.axes
  }
  if (rank < 2 || rank > 5) {
    throw new Error(
      `OME-Zarr: cannot infer axes for a ${rank}-dimensional array`,
    )
  }
  return DEFAULT_AXES.slice(5 - rank)
}

/** Where time, channel and space live in an axis list. */
export interface OmeZarrAxisIndices {
  /** Dimension index of the time axis, or -1. */
  time: number
  /** Dimension index of the (first) channel axis, or -1. */
  channel: number
  /** Dimension indices of the spatial axes, in declared order. */
  spatial: number[]
}

/**
 * Classify each axis. Two or three spatial axes are required: this package
 * loads volumes, and a 2D image is a volume with one slice.
 */
export function omeZarrAxisIndices(axes: OmeZarrAxis[]): OmeZarrAxisIndices {
  let time = -1
  let channel = -1
  const spatial: number[] = []
  for (const [index, axis] of axes.entries()) {
    if (axis.type === 'time' && time < 0) {
      time = index
    } else if (axis.type === 'channel' && channel < 0) {
      channel = index
    } else if (axis.type === 'space') {
      spatial.push(index)
    }
  }
  if (spatial.length < 2 || spatial.length > 3) {
    throw new Error(
      `OME-Zarr: expected 2 or 3 spatial axes, found ${spatial.length}`,
    )
  }
  return { time, channel, spatial }
}

/** Positions WITHIN the spatial list that map to display x, y and z. */
export interface OmeZarrSpatialOrder {
  x: number
  y: number
  /** -1 for a 2D image (no z axis; the volume gets a single slice). */
  z: number
}

/**
 * Map the spatial axes to display x/y/z.
 *
 * When the axes carry the conventional names they are matched by name, so an
 * `x y z`-ordered file (e.g. the Human Organ Atlas) presents the same way as
 * the usual `z y x`. Unconventional names fall back to position: the
 * fastest-varying (last) axis is display x, the slowest display z.
 */
export function omeZarrSpatialOrder(
  axes: OmeZarrAxis[],
  spatial: number[],
): OmeZarrSpatialOrder {
  const names = spatial.map((idx) => axes[idx].name.toLowerCase())
  const x = names.indexOf('x')
  const y = names.indexOf('y')
  if (x >= 0 && y >= 0) {
    const z = names.indexOf('z')
    if (spatial.length === 2 || z >= 0) {
      return { x, y, z: spatial.length === 2 ? -1 : z }
    }
  }
  if (spatial.length === 2) {
    return { x: 1, y: 0, z: -1 }
  }
  return { x: 2, y: 1, z: 0 }
}

/**
 * A dataset's voxel spacing in display order, in MICROMETRES, the working
 * unit for every microscopy volume in this package (see `omeLengthToMicrons`).
 * No stated scale (identity) is one axis unit; an unrecognised unit gets 1.
 */
export function omeZarrSpatialScaleUm(
  dataset: OmeZarrDataset,
  axes: OmeZarrAxis[],
): [number, number, number] {
  const { spatial } = omeZarrAxisIndices(axes)
  const order = omeZarrSpatialOrder(axes, spatial)
  const at = (position: number): number => {
    if (position < 0) {
      return 1
    }
    const axisIndex = spatial[position]
    const value = dataset.scale?.[axisIndex] ?? 1
    const um = omeLengthToMicrons(value, axes[axisIndex].unit ?? undefined)
    return um > 0 ? um : 1
  }
  return [at(order.x), at(order.y), at(order.z)]
}

/** Throw unless `index` is an integer in [0, count) of the store's `what`. */
export function checkOmeZarrIndex(
  what: string,
  index: number,
  count: number,
): void {
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new Error(
      `OME-Zarr: ${what} ${index} is out of range (store has ${count})`,
    )
  }
}
