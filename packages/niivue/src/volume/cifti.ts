import { type ColorTable, MAX_LABEL_IDS } from '@/cmap/colorTable'
import { log } from '@/logger'
import { NiiDataType, NiiIntentCode } from '@/NVConstants'
import type { NIFTIHeader, TypedVoxelArray } from '@/NVTypes'
import {
  affineColumnSpacing,
  cloneNiftiHeader,
  createNiftiHeader,
  dimsForFrames,
  toTypedView,
} from './utils'
import { parseXml, type XmlNode } from './xml'

export function isCifti(hdr: NIFTIHeader): boolean {
  return hdr.intent_code >= 3000 && hdr.intent_code < 3100
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid or unsupported dense CIFTI-2 matrix')
}

function child(node: XmlNode, tag: string): XmlNode {
  const found = node.children.find((c) => c.tag === tag)
  check(found)
  return found
}

function numbers(node: XmlNode, count: number): number[] {
  const text = node.text.trim()
  check(text)
  const values = text.split(/\s+/).map(Number)
  check(values.length === count && values.every(Number.isFinite))
  return values
}

function labels(node: XmlNode): ColorTable {
  const alpha: number[] = []
  const table: ColorTable = {
    span: 0,
    I: [],
    R: [],
    G: [],
    B: [],
    T: [],
    A: alpha,
    labels: [],
  }
  let lo = Infinity
  for (const { attributes: attrs, text } of child(node, 'LabelTable')
    .children) {
    const id = Number(attrs.Key)
    check(Number.isSafeInteger(id))
    lo = Math.min(lo, id)
    table.span = Math.max(table.span, id + 1)
    table.I.push(id)
    table.labels.push(text.trim())
    table.R.push(Math.round(255 * Number(attrs.Red)))
    table.G.push(Math.round(255 * Number(attrs.Green)))
    table.B.push(Math.round(255 * Number(attrs.Blue)))
    alpha.push(Math.round(255 * Number(attrs.Alpha)))
  }
  check(table.I.length && table.span - lo <= MAX_LABEL_IDS)
  return table
}

function geometry(node: XmlNode) {
  const dims = node.attributes.VolumeDimensions.split(',').map(Number)
  check(dims.length === 3 && dims.every((n) => Number.isInteger(n) && n > 0))
  const transform = child(node, 'TransformationMatrixVoxelIndicesIJKtoXYZ')
  const mm = 10 ** (Number(transform.attributes.MeterExponent) + 3)
  const affine = numbers(transform, 16)
  for (let i = 0; i < 12; i++) affine[i] *= mm
  const spacing = affineColumnSpacing(affine)
  check(spacing.every((s) => s > 0 && Number.isFinite(s)))
  return createNiftiHeader(dims, spacing, affine, NiiDataType.DT_FLOAT32)
}

function structureKey(name: string) {
  return name
    .toUpperCase()
    .replace(/^CIFTI_STRUCTURE_/, '')
    .replaceAll('_', '')
}

/** Float32 values in just under 2 GiB, the most one expansion may hold. */
const MAX_VALUES = 2 ** 29 - 1

type Model = { offset: number; indices: number[]; size: number }

export function parseCifti(
  hdr: NIFTIHeader,
  img: ArrayBuffer | TypedVoxelArray,
) {
  const extensions = (
    hdr as { extensions?: { ecode: number; edata: ArrayBuffer }[] }
  ).extensions
  const xml = extensions?.find((e) => e.ecode === 32)
  check(
    isCifti(hdr) &&
      xml &&
      hdr.magic.startsWith('n+2') &&
      hdr.dims[0] === 6 &&
      hdr.dims.slice(1, 5).every((d) => d === 1),
  )
  const root = child(parseXml(new TextDecoder().decode(xml.edata)), 'CIFTI')
  const version = Number(root.attributes.Version)
  check(version === 2 || version === 1)
  const axes = child(root, 'Matrix').children.filter(
    (c) => c.tag === 'MatrixIndicesMap',
  )
  const axis = (dim: number) =>
    axes.find((a) => a.attributes.AppliesToMatrixDimension === String(dim))
  const dense = axis(version === 1 ? 0 : 1)
  const maps = axis(version === 1 ? 1 : 0)
  check(
    axes.length === 2 &&
      dense &&
      maps &&
      dense.attributes.IndicesMapToDataType === 'CIFTI_INDEX_TYPE_BRAIN_MODELS',
  )
  const frames = hdr.dims[version === 1 ? 6 : 5]
  const rows = hdr.dims[version === 1 ? 5 : 6]
  const a = maps.attributes
  const type = a.IndicesMapToDataType
  const isLabel = type === 'CIFTI_INDEX_TYPE_LABELS'
  const scale = 10 ** Number(a.SeriesExponent)
  const series =
    type === 'CIFTI_INDEX_TYPE_SERIES'
      ? {
          start: Number(a.SeriesStart) * scale,
          step: Number(a.SeriesStep) * scale,
          unit: a.SeriesUnit,
        }
      : null
  const named = maps.children.filter((c) => c.tag === 'NamedMap')
  check(
    series
      ? Number(a.NumberOfSeriesPoints) === frames &&
          Number.isFinite(series.start) &&
          Number.isFinite(series.step) &&
          series.unit
      : (isLabel || type === 'CIFTI_INDEX_TYPE_SCALARS') &&
          named.length === frames,
  )
  const tables = isLabel ? named.map(labels) : []
  const mapNames = named.map((n) => child(n, 'MapName').text.trim())
  const volume = dense.children.find((c) => c.tag === 'Volume')
  const grid = volume && geometry(volume)
  const surfaces = new Map<string, Model>()
  const voxels: Model[] = []
  let next = 0
  const models = dense.children
    .filter((c) => c.tag === 'BrainModel')
    .sort(
      (l, r) =>
        Number(l.attributes.IndexOffset) - Number(r.attributes.IndexOffset),
    )
  for (const model of models) {
    const b = model.attributes
    const offset = Number(b.IndexOffset)
    const count = Number(b.IndexCount)
    check(
      offset === next &&
        Number.isInteger(count) &&
        count > 0 &&
        offset + count <= rows,
    )
    next += count
    if (b.ModelType === 'CIFTI_MODEL_TYPE_SURFACE') {
      const structure = structureKey(b.BrainStructure)
      const size = Number(
        version === 1 ? b.SurfaceNumberOfNodes : b.SurfaceNumberOfVertices,
      )
      check(Number.isInteger(size) && size >= count && !surfaces.has(structure))
      // Accept the CIFTI-1 implicit order on complete surfaces in either version.
      const indices =
        !model.children.length && size === count
          ? Array.from({ length: count }, (_, i) => i)
          : numbers(
              child(model, version === 1 ? 'NodeIndices' : 'VertexIndices'),
              count,
            )
      check(indices.every((i) => Number.isInteger(i) && i >= 0 && i < size))
      surfaces.set(structure, { offset, indices, size })
    } else {
      check(version === 2 && grid && b.ModelType === 'CIFTI_MODEL_TYPE_VOXELS')
      const [, x, y, z] = grid.dims
      const ijk = numbers(child(model, 'VoxelIndicesIJK'), count * 3)
      check(ijk.every(Number.isInteger))
      const indices = new Array<number>(count)
      for (let n = 0; n < count; n++) {
        const i = ijk[3 * n],
          j = ijk[3 * n + 1],
          k = ijk[3 * n + 2]
        check(i >= 0 && i < x && j >= 0 && j < y && k >= 0 && k < z)
        indices[n] = i + x * (j + y * k)
      }
      voxels.push({ offset, indices, size: x * y * z })
    }
  }
  check(next === rows && frames > 0 && rows > 0)
  const data =
    img instanceof ArrayBuffer && hdr.datatypeCode === NiiDataType.DT_INT64
      ? Float64Array.from(new BigInt64Array(img), Number)
      : img instanceof ArrayBuffer && hdr.datatypeCode === NiiDataType.DT_UINT64
        ? Float64Array.from(new BigUint64Array(img), Number)
        : toTypedView(img, hdr.datatypeCode)
  check(data && data.length === frames * rows)
  const slope = hdr.scl_slope || 1
  const intercept = hdr.scl_slope ? hdr.scl_inter || 0 : 0
  // Each disk row holds all maps for one grayordinate. Scatter into frame-major arrays.
  const scatter = (
    parts: Model[],
    first: number,
    count: number,
    fill: number,
  ) => {
    check(Number.isInteger(first) && first >= 0 && first + count <= frames)
    if (isLabel && count > 1)
      throw new Error('Use readCifti to select one label map at a time')
    const size = parts[0].size
    if (size * count > MAX_VALUES)
      throw new Error(
        'CIFTI expansion exceeds 2 GiB. Use readCifti for one map at a time.',
      )
    const values = new Float32Array(size * count)
    if (fill !== 0) values.fill(fill)
    for (const { offset, indices } of parts) {
      for (let t = 0; t < count; t++) {
        let row = offset * frames + first + t
        const base = t * size
        for (let i = 0; i < indices.length; i++, row += frames)
          values[base + indices[i]] = data[row] * slope + intercept
      }
    }
    return values
  }
  return {
    frames,
    mapNames,
    series,
    surface(structure: string, nVert: number, first = 0, count = frames) {
      const model = surfaces.get(structureKey(structure))
      if (!model || model.size !== nVert)
        throw new Error(
          'CIFTI-2 needs a matching surface structure and vertex count',
        )
      return {
        values: scatter([model], first, count, NaN),
        nFrame4D: count,
        labelTable: tables[first],
      }
    },
    volume(first = 0, count = frames, total = count) {
      if (!grid || !voxels.length) return null
      // Each label map has its own table, so the volume holds just the one.
      if (isLabel) total = count
      const fits = Math.floor(MAX_VALUES / voxels[0].size)
      if (count > fits && fits > 0) {
        log.warn(
          `CIFTI: loaded the first ${fits} of ${total} maps (2 GiB limit)`,
        )
        count = fits
      }
      const hdr = cloneNiftiHeader(grid, {
        dims: dimsForFrames(grid.dims, total),
      })
      if (series?.unit === 'SECOND') {
        hdr.pixDims[4] = series.step
        hdr.toffset = series.start + first * series.step
      }
      if (isLabel) hdr.intent_code = NiiIntentCode.NIFTI_INTENT_LABEL
      const labelTable = tables[first]
      // A visible label zero must not claim the unmapped voxels.
      const isZeroShown = labelTable?.A?.[labelTable.I.indexOf(0)]
      return {
        hdr,
        img: scatter(voxels, first, count, isZeroShown ? NaN : 0),
        labelTable,
      }
    },
  }
}
