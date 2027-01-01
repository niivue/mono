import * as NVCmaps from '@/cmap/NVCmaps'
import { log } from '@/logger'
import { meshReaderModules } from '@/mesh/readers/_registry'
import { packColor, packRGBA8 } from '@/mesh/vertexFormat'
import { COLORMAP_TYPE, NiiDataType } from '@/NVConstants'
import * as NVLoader from '@/NVLoader'
import type {
  LUT,
  MeshLayerFromUrlOptions,
  MZ3,
  NIFTIHeader,
  NVMeshLayer,
  TypedVoxelArray,
} from '@/NVTypes'
import { isComplexDatatype } from '@/signal/mrs'
import { resolveNegativeRange } from '@/view/NVUILayout'
import { isCifti, parseCifti } from '@/volume/cifti'
import { volumeReaderModules } from '@/volume/readers/_registry'
import { sampleVolumeAtPoints } from '@/volume/sampleAtPoints'
import {
  complexRealPart,
  scaleAffine,
  spatialUnit,
  toTypedViewOrU8,
} from '@/volume/utils'
import { layerReaderModules } from './readers/_registry'
import { readLabels } from './readers/label'
import type { LayerReadResult } from './types'

// --- Layer readers ---

type LayerReader = {
  extensions?: string[]
  read: (
    buffer: ArrayBuffer,
    nVert: number,
    name: string,
  ) => LayerReadResult | Promise<LayerReadResult>
  isCurv?: (buffer: ArrayBuffer) => boolean
}

const layerModules: Record<string, LayerReader> = layerReaderModules
const layerReaderByExt = NVLoader.buildExtensionMap(layerModules)
let curvReader: LayerReader | null = null
for (const mod of Object.values(layerModules)) {
  if (typeof mod.isCurv === 'function') {
    curvReader = mod
    break
  }
}

// Mesh readers that support scalar-only mode (n_vert > 0)
// Read from the readers' registry to avoid a circular dependency with NVMesh.ts
type MeshReader = {
  extensions?: string[]
  read: (buffer: ArrayBuffer, n_vert?: number) => Promise<MZ3>
}
const meshModules: Record<string, MeshReader> = meshReaderModules
const meshReaderByExt = NVLoader.buildExtensionMap(meshModules)

// Volume readers for NII/MGH as vertex scalars
type VolumeReader = {
  extensions?: string[]
  read: (
    buffer: ArrayBuffer,
    name?: string,
  ) => VolumeReadResult | Promise<VolumeReadResult>
}
type VolumeReadResult = {
  hdr: NIFTIHeader
  img: ArrayBuffer | TypedVoxelArray
}
const volumeModules: Record<string, VolumeReader> = volumeReaderModules
const volumeReaderByExt = NVLoader.buildExtensionMap(volumeModules)

// --- Default layer values ---

const LAYER_DEFAULTS: Omit<NVMeshLayer, 'values' | 'globalMin' | 'globalMax'> =
  {
    nFrame4D: 1,
    frame4D: 0,
    calMin: 0,
    calMax: 0,
    calMinNeg: NaN,
    calMaxNeg: NaN,
    opacity: 0.5,
    colormap: 'warm',
    colormapNegative: '',
    isColormapInverted: false,
    colormapType: COLORMAP_TYPE.ZERO_TO_MAX_TRANSPARENT_BELOW_MIN,
    isTransparentBelowCalMin: true,
    isTransparentAboveCalMax: false,
    isAdditiveBlend: false,
    isColorbarVisible: true,
    colormapLabel: null,
    outlineWidth: 0,
  }

// --- Public API ---

/**
 * Derive a mesh layer's `colormapLabel` from its `colormap`, as volumes do: a
 * label colormap compiles to a label LUT spanning the layer's values (every
 * frame), and a continuous one clears it. Call it only when the caller chose
 * the colormap, so a layer loaded without one keeps the label table its file
 * carried.
 */
export function applyLayerColormap(layer: NVMeshLayer): NVMeshLayer {
  // finiteLabelRange skips non-finite vertices; a NaN bound would shrink a
  // generated palette to 0..255.
  layer.colormapLabel = NVCmaps.labelLutFor(
    layer.colormap,
    NVCmaps.finiteLabelRange(layer.values, 1, 0) ?? [0, 0],
  )
  return layer
}

/**
 * Create an NVMeshLayer from scalar values with computed min/max and merged options.
 */
export function createLayer(
  values: Float32Array,
  nVert: number,
  options: Partial<NVMeshLayer> = {},
): NVMeshLayer {
  const [mn, mx] = NVCmaps.finiteLabelRange(values, 1, 0) ?? [
    Number.NaN,
    Number.NaN,
  ]
  const nFrame4D =
    options.nFrame4D ?? Math.max(1, Math.floor(values.length / nVert))
  // NaN is what older documents saved for a layer that starts with NaN
  const givenMin = options.calMin ?? Number.NaN
  const givenMax = options.calMax ?? Number.NaN
  const calMin = Number.isNaN(givenMin) ? mn : givenMin
  const calMax = Number.isNaN(givenMax) ? mx : givenMax
  // Strip undefined values so they don't override LAYER_DEFAULTS
  const defined = Object.fromEntries(
    Object.entries(options).filter(([, v]) => v !== undefined),
  )
  return {
    ...LAYER_DEFAULTS,
    ...defined,
    values,
    globalMin: mn,
    globalMax: mx,
    calMin,
    calMax,
    nFrame4D,
  }
}

/**
 * Read a volume file's voxels as float32 with slope/intercept applied, or
 * null when no volume reader handles `ext`. Throws for an RGB volume.
 */
export async function readVolumeScalars(
  buffer: ArrayBuffer,
  ext: string,
  name: string,
): Promise<{ hdr: VolumeReadResult['hdr']; values: Float32Array } | null> {
  const volReader = volumeReaderByExt.get(ext.toUpperCase())
  if (!volReader) return null
  return volumeScalars(await volReader.read(buffer, name), name)
}

function volumeScalars({ hdr, img }: VolumeReadResult, name: string) {
  if (
    hdr.datatypeCode === NiiDataType.DT_RGB24 ||
    hdr.datatypeCode === NiiDataType.DT_RGBA32
  ) {
    throw new Error(`${name}: an RGB volume has no scalar per voxel`)
  }
  // A raw ArrayBuffer holds hdr.datatypeCode voxels, not float32 bits.
  const rawImg = isComplexDatatype(hdr.datatypeCode)
    ? complexRealPart(img, hdr.datatypeCode)
    : toTypedViewOrU8(img, hdr.datatypeCode)
  let values =
    rawImg instanceof Float32Array ? rawImg : new Float32Array(rawImg)
  const slope = hdr.scl_slope || 1
  const inter = hdr.scl_inter || 0
  if (slope !== 1 || inter !== 0) {
    const scaled = new Float32Array(values.length)
    for (let i = 0; i < values.length; i++) {
      scaled[i] = values[i] * slope + inter
    }
    values = scaled
  }
  return { hdr, values }
}

/**
 * Sample a volume from readVolumeScalars at world-mm points (first `nFrame`
 * frames, frame-major), or null when its voxels do not form a 3D grid (a
 * per-vertex file for another mesh, say). Like 0.6, warns when under a tenth
 * of the points fall inside the volume: it is probably in another space.
 */
export function sampleVolumeScalars(
  vol: { hdr: VolumeReadResult['hdr']; values: Float32Array },
  points: ArrayLike<number>,
  nFrame: number,
  name: string,
): Float32Array | null {
  const d = vol.hdr.dims
  if (!(d[1] > 1 && d[2] > 1 && d[3] > 1)) return null
  const { values, nInside } = sampleVolumeAtPoints(
    d,
    scaleAffine(vol.hdr.affine, spatialUnit(vol.hdr.xyzt_units).mm),
    vol.values,
    points,
    nFrame,
  )
  const nPoints = points.length / 3
  if (nInside < 0.1 * nPoints) {
    log.warn(`${name}: ${nInside} of ${nPoints} points lie inside the volume`)
  }
  return values
}

/**
 * Read scalar data from a buffer, dispatching to the appropriate reader.
 * Tries layer-only readers, then mesh readers (MZ3/GII in scalar mode),
 * then volume readers (NII/MGH). A volume whose voxels are not one value per
 * vertex is sampled at `positions` (world mm), every frame, when it is a 3D
 * grid.
 */
async function readLayerFile(
  buffer: ArrayBuffer,
  ext: string,
  nVert: number,
  name: string,
  positions?: ArrayLike<number>,
  structure?: string,
): Promise<LayerReadResult> {
  ext = ext.toUpperCase()

  // 1. Layer-only readers (ANNOT, CURV, LABEL, SMP, STC)
  const layerReader = layerReaderByExt.get(ext)
  if (layerReader) {
    return await layerReader.read(buffer, nVert, name)
  }

  // 2. Mesh readers in scalar-only mode (MZ3, GII)
  const meshReader = meshReaderByExt.get(ext)
  if (meshReader) {
    const result = await meshReader.read(buffer, nVert)
    if (result.scalars && result.scalars.length > 0) {
      const nFrame = Math.max(1, Math.floor(result.scalars.length / nVert))
      return {
        values: result.scalars,
        nFrame4D: nFrame,
        colormapLabel: result.colormapLabel as LUT | undefined,
      }
    }
    throw new Error(`Mesh reader for ${ext} returned no scalar data`)
  }

  // 3. Volume readers (NII, MGH): per-vertex scalars, or a voxel grid to sample
  const reader = volumeReaderByExt.get(ext)
  if (reader) {
    const result = await reader.read(buffer, name)
    if (isCifti(result.hdr)) {
      const dense = parseCifti(result.hdr, result.img)
      const { values, nFrame4D, labelTable } = dense.surface(
        structure ?? '',
        nVert,
      )
      return {
        values,
        nFrame4D,
        colormapLabel: labelTable && NVCmaps.fileLabelLut(labelTable),
      }
    }
    const vol = volumeScalars(result, name)
    const { hdr, values } = vol
    const nVox = hdr.dims[1] * hdr.dims[2] * hdr.dims[3]
    // Dims 4-6 are frames, as for volumes (a 5D statistic map, say).
    const nFrame = Math.max(1, Math.floor(values.length / nVox))
    if (nVox === nVert) return { values, nFrame4D: nFrame }
    const sampled =
      positions && sampleVolumeScalars(vol, positions, nFrame, name)
    if (sampled) return { values: sampled, nFrame4D: nFrame }
    log.warn(`Volume has ${nVox} voxels but mesh has ${nVert} vertices`)
    return { values, nFrame4D: nFrame }
  }

  // 4. Hail-Mary: try FreeSurfer curv detection
  if (curvReader?.isCurv?.(buffer)) {
    return await curvReader.read(buffer, nVert, name)
  }

  throw new Error(`No layer reader available for extension "${ext}"`)
}

/** A URL's name without its query, fragment or credentials. */
function displayName(url: string | File): string {
  return typeof url === 'string' ? NVLoader.bareUrl(url) : url.name
}

export function isVolumeExtension(ext: string): boolean {
  return volumeReaderByExt.has(ext)
}

function isLayerExtension(ext: string): boolean {
  return (
    layerReaderByExt.has(ext) ||
    meshReaderByExt.has(ext) ||
    isVolumeExtension(ext)
  )
}

/**
 * Fetch a layer file from URL and read its scalar data. A list is FreeSurfer
 * labels, bound into one label layer.
 */
export async function loadLayerFromUrl(
  url: MeshLayerFromUrlOptions['url'],
  nVert: number,
  positions?: ArrayLike<number>,
  name?: string,
  structure?: string,
): Promise<LayerReadResult> {
  if (Array.isArray(url)) {
    if (url.length === 0)
      throw new Error('A label layer needs at least one url')
    const files = await Promise.all(
      url.map(async (u) => ({
        buffer: await NVLoader.fetchFile(u),
        name: displayName(u),
      })),
    )
    return readLabels(files, nVert)
  }
  const buffer = await NVLoader.fetchFile(url)
  const { ext, source } = NVLoader.resolveFormat(url, name, isLayerExtension)
  return readLayerFile(
    buffer,
    ext,
    nVert,
    displayName(source),
    positions,
    structure,
  )
}

/** RGBA offset into a 256-entry LUT for `frac` (clamped to 0..1). */
function scalarLutOffset(frac: number, isInverted: boolean): number {
  const idx = Math.max(
    0,
    Math.min(255, Math.round(Math.max(0, Math.min(1, frac)) * 255)),
  )
  return (isInverted ? 255 - idx : idx) * 4
}

/**
 * Composite layers over base colors.
 * Writes the result into the target Uint32Array (typically mesh.colors).
 *
 * @param perVertexColors - Per-vertex colors from file (packed ABGR), or null for uniform color
 * @param color - Uniform color [r,g,b,a] in 0-1 range (used when perVertexColors is null)
 * @param layers - Array of NVMeshLayer to composite in order
 * @param target - Output Uint32Array to write composited colors into
 */
export function compositeLayers(
  perVertexColors: Uint32Array | null,
  color: [number, number, number, number],
  layers: NVMeshLayer[],
  target: Uint32Array,
): void {
  const nVert = target.length

  // Start with base colors
  if (perVertexColors) {
    target.set(perVertexColors)
  } else {
    target.fill(packColor(color))
  }

  for (const layer of layers) {
    if (layer.opacity <= 0) continue

    const calMin = layer.calMin
    const calMax = layer.calMax
    const ct =
      layer.colormapType ?? COLORMAP_TYPE.ZERO_TO_MAX_TRANSPARENT_BELOW_MIN
    const isZeroBased = ct !== COLORMAP_TYPE.MIN_TO_MAX

    // Build LUT for this layer
    let lut: Uint8ClampedArray
    let lutNeg: Uint8ClampedArray | null = null
    const isLabel = layer.colormapLabel !== null
    const offTableAlpha = NVCmaps.offTableAlpha(layer)

    if (isLabel) {
      // Use label colormap directly
      lut = NVCmaps.shownLabelLut(layer)?.lut ?? new Uint8ClampedArray(0)
    } else {
      lut = NVCmaps.lutrgba8(layer.colormap)
      if (layer.colormapNegative) {
        lutNeg = NVCmaps.lutrgba8(layer.colormapNegative)
      }
    }

    // Positive lookup range: [0, cal_max] for zero-based, [cal_min, cal_max] for min-to-max
    const posMn = isZeroBased ? 0 : calMin
    const posRange = calMax - posMn

    // Negative calibration range (work with absolute magnitudes)
    const [negThresh, negMaxColor] = resolveNegativeRange(
      calMin,
      calMax,
      layer.calMinNeg,
      layer.calMaxNeg,
    )
    // Negative lookup range: [0, negMaxColor] for zero-based, [negThresh, negMaxColor] for min-to-max
    const negMn = isZeroBased ? 0 : negThresh
    const negRange = negMaxColor - negMn

    // Frame offset for 4D
    const frameOffset = layer.frame4D * nVert

    const opacity = layer.opacity
    // Below-threshold values: translucent fades alpha, MIN_TO_MAX without
    // isTransparentBelowCalMin clamps to the min LUT color; others are transparent.
    const isDrawnBelowMin =
      ct === COLORMAP_TYPE.ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN ||
      (ct === COLORMAP_TYPE.MIN_TO_MAX && !layer.isTransparentBelowCalMin)
    // Lowest value drawn with the positive colormap. Negative values reach it
    // when there is no negative colormap; a translucent layer hides them.
    const drawnBelowMin = isZeroBased ? Math.min(calMin, 0) : -Infinity
    // Rounded as the float32 values are, so a value at a limit is drawn
    const drawnMin = Math.fround(isDrawnBelowMin ? drawnBelowMin : calMin)
    const drawnMinNeg = isDrawnBelowMin ? -Infinity : Math.fround(negThresh)
    const isMaxHidden = layer.isTransparentAboveCalMax
    const drawnMax = isMaxHidden ? Math.fround(calMax) : Infinity
    const drawnMaxNeg = isMaxHidden ? Math.fround(negMaxColor) : Infinity
    // NaN equals nothing, so it hides nothing
    const hiddenValue = layer.isZeroTransparent ? 0 : Number.NaN

    for (let i = 0; i < nVert; i++) {
      const scalar = layer.values[frameOffset + i]
      if (scalar === undefined) continue

      let lr: number, lg: number, lb: number, la: number

      if (isLabel) {
        // Label colormap: scalar is an index
        const labelMin = layer.colormapLabel?.min ?? 0
        const labelMax = layer.colormapLabel?.max ?? 0
        const labelIdx = Math.round(scalar)
        if (labelIdx >= labelMin && labelIdx <= labelMax) {
          const lutOffset = (labelIdx - labelMin) * 4
          lr = lut[lutOffset]
          lg = lut[lutOffset + 1]
          lb = lut[lutOffset + 2]
          la = lut[lutOffset + 3]
        } else if (offTableAlpha && Number.isFinite(labelIdx)) {
          ;[lr, lg, lb] = NVCmaps.idColor(labelIdx)
          la = offTableAlpha
        } else continue
        if (la === 0) continue // transparent label
        la = (la * opacity) / 255
      } else if (lutNeg && scalar < 0) {
        // Negative colormap: use absolute magnitudes
        const absScalar = Math.abs(scalar)
        if (negRange <= 0) continue
        if (absScalar < drawnMinNeg) continue
        if (absScalar > drawnMaxNeg) continue
        const k = scalarLutOffset(
          (absScalar - negMn) / negRange,
          layer.isColormapInverted,
        )
        lr = lutNeg[k]
        lg = lutNeg[k + 1]
        lb = lutNeg[k + 2]
        la = opacity
        // Alpha modulation for translucent mode
        if (
          ct === COLORMAP_TYPE.ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN &&
          absScalar < negThresh &&
          negThresh > 0
        ) {
          la *= (absScalar / negThresh) ** 2.0
        }
      } else {
        // Positive colormap
        if (posRange <= 0) continue
        // Negated so that NaN is skipped too
        if (!(scalar >= drawnMin && scalar <= drawnMax)) continue
        if (scalar === hiddenValue) continue
        const k = scalarLutOffset(
          (scalar - posMn) / posRange,
          layer.isColormapInverted,
        )
        lr = lut[k]
        lg = lut[k + 1]
        lb = lut[k + 2]
        la = opacity
        // Alpha modulation for translucent mode. Must include scalar === 0:
        // la is the layer opacity (the LUT's own alpha is not used here), so a
        // zero scalar would otherwise paint the first colormap entry at full
        // opacity instead of being transparent.
        if (
          ct === COLORMAP_TYPE.ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN &&
          scalar >= 0 &&
          scalar < calMin &&
          calMin > 0
        ) {
          la *= (scalar / calMin) ** 2.0
        }
      }

      // Unpack current target color (ABGR little-endian)
      const packed = target[i]
      let dr = packed & 0xff
      let dg = (packed >> 8) & 0xff
      let db = (packed >> 16) & 0xff
      let da = (packed >> 24) & 0xff

      // Blend
      if (layer.isAdditiveBlend) {
        dr = Math.min(255, dr + Math.round(lr * la))
        dg = Math.min(255, dg + Math.round(lg * la))
        db = Math.min(255, db + Math.round(lb * la))
      } else {
        dr = Math.round(lr * la + dr * (1 - la))
        dg = Math.round(lg * la + dg * (1 - la))
        db = Math.round(lb * la + db * (1 - la))
      }
      da = Math.max(da, Math.round(la * 255))

      target[i] = packRGBA8(dr, dg, db, da)
    }
  }
}

/**
 * Load layer options from URLs, create NVMeshLayer objects, and return them.
 */
export async function loadLayersFromOptions(
  layerOptions: MeshLayerFromUrlOptions[],
  positions: Float32Array,
  structure?: string,
): Promise<NVMeshLayer[]> {
  const nVert = positions.length / 3
  const layers: NVMeshLayer[] = []
  for (const opts of layerOptions) {
    const layerName =
      opts.name ?? (Array.isArray(opts.url) ? 'labels' : displayName(opts.url))
    let result: LayerReadResult
    try {
      result = await loadLayerFromUrl(
        opts.url,
        nVert,
        positions,
        opts.name,
        structure,
      )
    } catch (err) {
      let reason = 'Unknown error'
      if (err instanceof Error) reason = err.message
      else {
        try {
          reason = String(err)
        } catch {}
      }
      const name = NVLoader.bareName({ name: layerName })
      throw new Error(`layer "${name}": ${reason}`, { cause: err })
    }
    const urlString = Array.isArray(opts.url)
      ? opts.url.map(NVLoader.getName)
      : NVLoader.getName(opts.url)
    const layer = createLayer(result.values, nVert, {
      nFrame4D: result.nFrame4D,
      colormapLabel: result.colormapLabel ?? null,
      colormapType: opts.colormapType ?? result.colormapType,
      isTransparentBelowCalMin:
        opts.isTransparentBelowCalMin ?? result.isTransparentBelowCalMin,
      isTransparentAboveCalMax: opts.isTransparentAboveCalMax,
      isZeroTransparent: opts.isZeroTransparent,
      colormap: opts.colormap,
      colormapNegative: opts.colormapNegative ?? result.colormapNegative,
      calMin: opts.calMin ?? result.calMin,
      calMax: opts.calMax ?? result.calMax,
      calMinNeg: opts.calMinNeg,
      calMaxNeg: opts.calMaxNeg,
      opacity: opts.opacity,
      isColorbarVisible: opts.isColorbarVisible,
      isColormapInverted: opts.isColormapInverted,
      isAdditiveBlend: opts.isAdditiveBlend,
      outlineWidth: opts.outlineWidth,
      isHiddenLabelCulled:
        opts.isHiddenLabelCulled ?? result.isHiddenLabelCulled,
      url: urlString,
      // A linked document drops url but keeps name: no signed URL's token.
      name: layerName,
    })
    // A label colormap replaces a file's label table. A continuous one does
    // not: documents name the default 'warm' for a layer read with its own
    // table, so it would otherwise clear the table on reload.
    if (NVCmaps.isLabelColormap(opts.colormap)) applyLayerColormap(layer)
    layers.push(layer)
  }
  return layers
}
