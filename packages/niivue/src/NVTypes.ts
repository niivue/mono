import type { TextLabelLayout } from '@niivue/uikit'
import type { mat4, vec2, vec3, vec4 } from 'gl-matrix'
import type { ColorTable } from '@/cmap/colorTable'
import type { LogLevel } from '@/logger'
import type {
  OVERLAY_ALPHA_BLEND,
  OVERLAY_COLOR_BLEND,
  PEN_SHAPE,
} from '@/NVConstants'
import type { NVSlideSample } from '@/slide/NVSlide'
import type { FontMetrics } from '@/view/NVFont'
import type { ChunkPlan, VolumeChunkDesc } from '@/volume/chunking'

export type TypedVoxelArray =
  | Float32Array
  | Uint8Array
  | Int16Array
  | Float64Array
  | Uint16Array
  | Uint32Array
  | Int32Array
  | Int8Array

export type TypedNumberArray =
  | Float64Array
  | Float32Array
  | Uint32Array
  | Uint16Array
  | Uint8Array
  | Int32Array
  | Int16Array
  | Int8Array

export interface VolumeChunkSourceRequest {
  chunkIndex: number
  desc: VolumeChunkDesc
  plan: ChunkPlan
  datatypeCode: number
  bytesPerVoxel: number
  /**
   * Fires when the renderer no longer wants this chunk -- the view moved on,
   * or the volume was disposed. A source that reads over the network should
   * pass it down so the read is abandoned on the wire rather than discarded on
   * arrival. Optional: a source that ignores it stays correct, only wasteful.
   */
  signal?: AbortSignal
}

export type VolumeChunkSource = (
  request: VolumeChunkSourceRequest,
) =>
  | ArrayBuffer
  | Uint8Array
  | TypedVoxelArray
  | Promise<ArrayBuffer | Uint8Array | TypedVoxelArray>

export interface VolumeChunkExplode {
  /** Enable draw-time spacing between streamed chunk cubes. */
  enabled?: boolean
  /** Per-axis spacing multiplier. 1 is compact, 1.5 leaves half-cell gaps. */
  scale?: [number, number, number]
}

export type NIFTIHeader = {
  littleEndian: boolean
  dim_info: number
  dims: number[]
  pixDims: number[]
  intent_p1: number
  intent_p2: number
  intent_p3: number
  intent_code: number
  datatypeCode: number
  numBitsPerVoxel: number
  slice_start: number
  vox_offset: number
  scl_slope: number
  scl_inter: number
  slice_end: number
  slice_code: number
  xyzt_units: number
  cal_max: number
  cal_min: number
  slice_duration: number
  toffset: number
  description: string
  aux_file: string
  qform_code: number
  sform_code: number
  quatern_b: number
  quatern_c: number
  quatern_d: number
  qoffset_x: number
  qoffset_y: number
  qoffset_z: number
  affine: number[][]
  intent_name: string
  magic: string
}

export type TransformFields = Pick<
  NIFTIHeader,
  | 'qform_code'
  | 'sform_code'
  | 'quatern_b'
  | 'quatern_c'
  | 'quatern_d'
  | 'qoffset_x'
  | 'qoffset_y'
  | 'qoffset_z'
> & { qfac: number; pixDims: number[] }

export type NIFTI1 = NIFTIHeader
export type NIFTI2 = NIFTIHeader

export type AffineMatrix = [
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
  [number, number, number, number],
]

export type AffineTransform = {
  /** Translation in world millimeters. */
  translation: [number, number, number]
  /** Euler rotation angles in degrees, applied X then Y then Z. */
  rotation: [number, number, number]
  /** Scale factors. */
  scale: [number, number, number]
}

// ============================================================
// Per-Volume Data (NVImage)
// ============================================================
/** Spectral metadata retained alongside a complex MRSI volume's FID buffer. */
export type MrsVolumeMeta = {
  /** MHz; null means only a Hz spectral axis can be derived */
  spectrometerFreq: number | null
  /** resonant nucleus, e.g. '1H', '31P' */
  nucleus: string
  /** seconds (spectral dwell time, NIfTI pixDim[4]) */
  dwell: number
  /** spectral samples per voxel (dim4) */
  nPoints: number
  /** transients/averages per voxel (product of dims 5..7) */
  nTransients: number
}

export type NVImage = {
  name: string
  url?: string
  hdr: NIFTI1 | NIFTI2
  originalAffine?: number[][]
  /** The loaded codes, qform fields, qfac and pixDims[1..3], for moves and reset */
  originalForms?: TransformFields
  /**
   * NIfTI code (1 m, 2 mm, 3 um) of the unit this volume is saved in: the one
   * its file stated. Its geometry here, header included, is in mm. Absent when
   * no unit is known: the volume is uncalibrated, and 1 unit is taken as 1 mm.
   */
  spatialUnit?: number
  img: TypedVoxelArray | null
  dims: number[]
  nVox3D: number
  extentsMin: vec3
  extentsMax: vec3
  calMin: number
  calMax: number
  robustMin: number
  robustMax: number
  globalMin: number
  globalMax: number
  pixDimsRAS?: number[]
  dimsRAS?: number[]
  permRAS?: number[]
  matRAS?: mat4
  obliqueRAS?: mat4
  frac2mm?: mat4
  frac2mmOrtho?: mat4
  extentsMinOrtho?: number[]
  extentsMaxOrtho?: number[]
  mm2ortho?: mat4
  img2RASstep?: number[]
  img2RASstart?: number[]
  toRAS?: mat4
  toRASvox?: mat4
  mm000?: vec3
  mm100?: vec3
  mm010?: vec3
  mm001?: vec3
  oblique_angle?: number
  maxShearDeg?: number
  colormap?: string
  colormapNegative?: string
  /**
   * Reverse this volume's colormap (and its negative colormap, when set), so
   * the color at the top of the intensity range moves to the bottom. Applied
   * where the LUT is built, so it affects 2D slices, the 3D ray-march, and the
   * colorbar alike. Default: false.
   */
  isColormapInverted?: boolean
  calMinNeg?: number
  calMaxNeg?: number
  colormapType?: number
  /** Stored but not drawn: only mesh layers can clamp values below calMin. Default: true. */
  isTransparentBelowCalMin?: boolean
  opacity?: number
  /** Whether the volume is drawn (default: true). Hidden volumes are neither
   * drawn nor picked but keep their `opacity`, so a hide/show round trip
   * restores it. Symmetric with `NVMesh.visible`. */
  visible?: boolean
  modulateAlpha?: number
  /** Whether to show colorbar for this volume (default: true); a hidden or
   * opacity-0 volume shows none either way. */
  isColorbarVisible?: boolean
  /** Whether this volume's labels join the legend (default: true; `nv.isLegendVisible` hides the combined volume/mesh legend) */
  isLegendVisible?: boolean
  v1?: Float32Array
  gpu?: Record<string, unknown>
  volScale?: number[]
  /** Current 4D frame index (0-based) */
  frame4D?: number
  /** Number of 4D frames loaded (1 for single-frame volumes) */
  nFrame4D?: number
  /** Total number of 4D frames in the source file (may exceed nFrame4D when limitFrames4D was used) */
  nTotalFrame4D?: number
  /** Frames fetched on demand (see {@link VolumeFrameSource}); `img` holds only the shown one. */
  frameSource?: VolumeFrameSource
  /**
   * Unique identifier for this volume within its NiiVue instance. Defaults to
   * `name` (the URL); a repeat gets a `-2`, `-3`, ... suffix when the volume is
   * added, so the same file loaded twice has two ids. `name` is not changed.
   */
  id: string
  /**
   * Compiled label LUT, derived from {@link colormap} when it names a label
   * colormap (null for a continuous one). Read-only: set `colormap` instead.
   */
  colormapLabel?: LUT | null
  /**
   * 2D slice sampling: true = nearest-neighbour, false = linear. Unset (the
   * default) picks nearest for categorical data (NIFTI_INTENT_LABEL or a label
   * colormap) and linear otherwise. The same choice applies when an overlay is
   * resliced onto the background grid, except that RGB overlays and those with
   * a label colormap are always nearest there. The 3D render always samples
   * linearly. The scene-wide `volumeIsNearestInterpolation` forces nearest for
   * every volume.
   */
  isNearestInterpolation?: boolean
  /**
   * Draw this label/atlas volume as region outlines instead of filled regions.
   * 0 (default) fills. A positive value is the neighbour probe distance in the
   * volume's own voxels: a voxel survives only when one of its six neighbours
   * carries a different label, so interiors become transparent and the anatomy
   * underneath shows through. Applied in the orient prepass, so it reaches 2D
   * slices and the 3D ray-march on both backends. Ignored unless
   * {@link colormap} is a label colormap. See {@link NiiVue.setAtlasOutline}.
   */
  atlasOutline?: number
  /**
   * Overlay only: keep the colormap's per-entry alpha (an opacity ramp) instead
   * of drawing every in-window voxel opaque. Default false.
   */
  isColormapAlphaKept?: boolean
  /**
   * Label values (calibrated IDs, not LUT rows) drawn transparent in 2D and 3D
   * on both backends. They stay listed in the legend, drawn as an outlined box.
   * Ignored unless {@link colormap} is a label colormap.
   */
  hiddenLabels?: number[]
  /**
   * Highlighted label IDs (a segmentation selection): when non-empty, every
   * other label is drawn at a quarter of its alpha. Label colormaps only.
   */
  selectedLabels?: number[]
  /**
   * The source records no anatomical orientation (a picture, a TIFF, an Analyze
   * pair, a NIfTI or OME-Zarr that states none). While the background volume is
   * marked, the orientation letters, slice compasses and orientation cube are
   * not drawn, whatever their settings. Moving the volume (`setVolumeAffine`,
   * `applyVolumeTransform`) keeps the mark; `setVolume(i, {
   * isOrientationUnknown: false })` clears it once the affine is anatomical.
   * Unset: known.
   */
  isOrientationUnknown?: boolean
  /** Whether this volume has imaginary data (complex) */
  isImaginary?: boolean
  /**
   * Raw complex FID buffer for a spatial spectroscopic image (MRSI/CSI),
   * interleaved re/im in NIfTI native order. Retained on the CPU only (never
   * uploaded to the GPU — the GPU shows the derived scalar `img` instead) so
   * the graph/extension can extract any voxel's spectrum. See {@link mrsMeta}.
   */
  complexFID?: Float32Array
  /** Spectral/MRS metadata describing {@link complexFID}. */
  mrsMeta?: MrsVolumeMeta
  /** ID of the volume used to modulate this volume's brightness/opacity (empty = no modulation) */
  modulationImage?: string
  /** @internal Pre-computed modulation data in RAS order (Float32Array of [0,1] values) */
  _modulationData?: Float32Array | null
  /**
   * @internal Key {@link _modulationData} was computed for (modulator identity,
   * data version, grid, scaling, window, frame), so an unchanged modulator
   * keeps the same array and the RGBA upload cache keyed on it stays valid.
   */
  _modulationDataKey?: string
  /** Tiling plan for volumes whose dims exceed maxTextureDimension3D. Absent ⇒ legacy single-texture path. */
  chunkPlan?: ChunkPlan
  /** Optional source-backed chunk loader for volumes whose full voxel array is not resident in browser memory. */
  chunkSource?: VolumeChunkSource
  /** @internal Shared by a streamed volume, its copies and its automatic floor. */
  floorOwner?: object
  /** @internal Until the promise it returns settles, queued bricks are not read. */
  chunkHold?: () => Promise<unknown> | null
  /** @internal Told of a brick drawn again from bytes `loader` decoded, without a `chunkSource` read. */
  chunkReused?: (
    region: string,
    bytes: Uint8Array,
    loader: VolumeChunkSource,
  ) => void
  /** Optional draw-time spacing for chunked 3D rendering. Sampling remains in original voxel coordinates. */
  chunkExplode?: VolumeChunkExplode
  /**
   * Optional per-brick opacity for chunked 3D rendering, indexed like
   * `chunkPlan.chunks`; a missing entry means 1. Scales what that brick draws,
   * colour and coverage together (the same lane as the streaming cross-fade),
   * so one brick can be kept while the rest are dimmed and show what is behind
   * them (see `NiiVue.setVolumeBrickOpacity`). Read every frame.
   */
  chunkBrickOpacity?: ArrayLike<number>
  /**
   * Draw the 3D render from the coarse floor alone, never the bricks (2D slices
   * still draw them). Set by the `'slices'` placement. Read every frame.
   */
  chunkIsRenderFloorOnly?: boolean
  /**
   * Optional CPU value lookup in world mm, used by the 3D depth-pick to find the
   * first visible voxel along the view ray for a chunked/streamed volume (which
   * has no single GPU texture to sample). Return the window-visible value at the
   * point (0 / non-positive = transparent, skip). Supplied by the app from a
   * resident coarse representation; absent ⇒ depth-pick falls back to the
   * bounding-box surface.
   */
  pickSampler?: (x: number, y: number, z: number) => number
  /**
   * Voxel value at RAS voxel `[x, y, z]` for a volume with no `img`: a
   * streamed volume reads its finest decoded brick there (`exact`), else its
   * coarse floor (`exact` false), else NaN. `getVoxelValue` and the location
   * readout use it.
   */
  voxelValue?: (
    x: number,
    y: number,
    z: number,
  ) => { value: number; exact: boolean }
  /**
   * Marks this volume as an independently-streamed hi-res overlay layer that
   * composites over a chunked base volume. The value is the cache-key of the
   * base volume it sits on. When set, the renderer streams this volume in its
   * own ChunkResidencyManager working set and draws it as translucent chunk
   * cubes over the base, instead of reslicing it onto the base grid. Absent ⇒
   * legacy overlay path (resliced to the base grid).
   */
  chunkOverlayOf?: string
  /** Layer opacity for an independently-streamed chunked overlay ([0,1], default 1). */
  chunkOverlayOpacity?: number
  /**
   * @internal Pre-computed modulation weight in the MODULATOR's native voxel
   * order (Float32Array of [0,1] values, already windowed by the modulator's
   * calMin/calMax and raised to the modulateAlpha exponent). Used by the scalar
   * overlay colormap prepass, which samples it through the modulator's overlay
   * transform matrix (the same way the intensity texture is sampled), so it
   * works for any co-registered grid. Distinct from {@link _modulationData},
   * which is the RAS-order array consumed by the RGB/RGBA (V1) CPU path.
   */
  _modulationWeight?: Float32Array | null
  /** @internal Cache key for {@link _modulationWeight} (modulator id/buffer/window/exponent). */
  _modulationWeightKey?: string
  /**
   * Set to true after changing the values in `img`: in place (same array) or
   * by assigning a new array of the same shape. The next GPU update
   * (`updateGLVolume`, `setVolume`, `updateVolumeData`, `setFrame4D` when the
   * frame actually changes, ...) then re-uploads this volume's voxels and
   * resets the flag to false; volumes without the flag keep their uploaded
   * textures. Not needed for the volume passed to `updateVolumeData`, which
   * marks it itself. If that upload fails, the next update that rebuilds this
   * volume retries it. Values are raw (before `scl_slope`/`scl_inter`), and
   * calMin/calMax are not recomputed. A volume streamed from a `chunkSource`
   * reads its bricks from that source, not from `img`, so the flag is ignored
   * for it: the update clears it (with a one-time warning) and re-uploads
   * nothing.
   */
  isDirty?: boolean
  /**
   * @internal Bumped whenever voxel values in `img` change in place: by
   * `updateVolumeData`, and by the next GPU update for a volume flagged
   * {@link isDirty} (see `volume/dataVersion.ts`). Caches keyed on the `img`
   * buffer identity, which an in-place edit keeps, compare this counter to
   * know when to re-read it. Absent ⇒ 0.
   */
  _dataVersion?: number
  /**
   * @internal `File` this volume was read from (dropped, downloaded by
   * `fetchImpl` or resolved for a document), kept only while frames are deferred,
   * so `loadDeferred4DVolumes` can re-open it. Runtime-only: the serializer (NVDocument) uses an explicit field
   * allowlist, so this is never written to a saved document.
   */
  _sourceFile?: File
  /** @internal Absolute URL `url` was fetched from (reloads and copy links use it). Runtime-only. */
  _fetchedUrl?: string
  /** @internal `name` at load, which may have chosen the reader; a rename leaves it. Runtime-only. */
  _sourceName?: string
  /** @internal The label table the file carries, drawn unless a colormap is given. Runtime-only. */
  _labelTable?: ColorTable
  /** @internal The colormap in use when the caller gave none, so a reload may pick again. Runtime-only. */
  _autoColormap?: string
  /** @internal `spatialUnit` is a guess, which a volume loaded later can correct. Runtime-only. */
  _isUnitGuess?: boolean
  /** @internal Edited in place since load, so a copy embeds it. Runtime-only. */
  _edited?: boolean
  /**
   * @internal Original `urlImageData` paired payload for detached-header
   * formats (AFNI `.HEAD`+`.BRIK`, NRRD `.nhdr`+`.raw`, MRtrix detached `.mif`,
   * MetaImage detached `.mha`). Kept so a deferred 4D re-read can pass it back
   * into `NVVolume.loadVolume(url, pairedImgData)` — without it the readers
   * throw "pairedImgData not set" / "detached header requires paired image
   * data". Runtime-only: the NVDocument serializer's allowlist excludes it,
   * matching {@link _sourceFile}.
   */
  _urlImageData?: string | File
  /** @internal The URL alone would not reload this data (an explicit pair, one of several CIFTI label maps), so a document embeds it. Runtime-only. */
  _isUnlinkable?: boolean
  [key: string]: unknown
}

export type MZ3 = {
  anatomicalStructurePrimary?: string
  positions?: Float32Array | null
  indices?: Uint32Array | null
  colors?: Float32Array | null
  scalars?: Float32Array
  colormapLabel?: unknown
}

export type ColorMap = {
  R: number[]
  G: number[]
  B: number[]
  A: number[]
  I: number[]
  min?: number
  max?: number
  labels?: string[]
  /**
   * Label table: the coded concept of each entry, `<scheme>:<code>` with an
   * optional `/<scheme>:<modifier>` (e.g. SNOMED `SCT:64033007/SCT:7771000`,
   * left kidney), so a DICOM SEG segment can find its entry by code. Shares `I`.
   */
  codes?: string[]
  // Optional cinematic keys (VOLUME_RENDER_MODE.CINEMATIC); arrays share `I`.
  /** Alpha at high gradient (surfaces), 0-255; `A` is then the interior alpha. */
  E?: number[]
  /** Specular strength at surfaces, 0-255. A label table: per-label specular. */
  S?: number[]
  /** Gradient ramp (intensity units per mm) from interior to surface. */
  gradient?: { lo: number; hi: number }
  /** Gradient magnitude at the top transfer-function row. */
  gMax?: number
  /** Blinn-Phong exponent. */
  shininess?: number
  /** 0-1: labelled tissue keeps this table, tinted by the label colour by this fraction. */
  labelBlend?: number
  /** Label table: intensity where each structure's surface ramp starts. */
  lo?: number[]
  /** Label table: intensity where each structure's surface ramp ends. */
  hi?: number[]
  /** Label table: surfaceness floor per label, 0-255. */
  surface?: number[]
  /** Label table: `[[labelIds, target], ...]` maps each label set's median intensity to a target, piecewise linearly. */
  normalize?: [number[], number][]
}

export type LUT = {
  lut: Uint8ClampedArray
  min?: number
  max?: number
  labels?: string[]
}

export type ColorbarInfo = {
  colormapName: string
  min: number
  max: number
  thresholdMin?: number
  isNegative?: boolean
  /** Draw the colormap reversed, matching a volume's `isColormapInverted`. */
  isInverted?: boolean
  /**
   * One bar for a signed map: `colormapName` above zero, this below. Values
   * inside `hidden` are gray; each colormap starts at its `start` magnitude.
   */
  diverging?: {
    colormapNegative: string
    hidden: [number, number]
    start: [number, number]
  }
}

// ============================================================
// Per-Layer Data (NVMeshLayer)
// ============================================================
export type NVMeshLayer = {
  /** Scalar values per vertex (length = nVert * nFrame4D) */
  values: Float32Array
  /** Number of time-series frames (1 for single-frame) */
  nFrame4D: number
  /** Current frame index (0-based) */
  frame4D: number
  /** Global minimum across all frames */
  globalMin: number
  /** Global maximum across all frames */
  globalMax: number
  /** Minimum intensity for color mapping */
  calMin: number
  /** Maximum intensity for color mapping */
  calMax: number
  /**
   * Negative colormap threshold (less extreme end, closer to zero).
   * Values between 0 and calMinNeg are transparent.
   * Can be specified as negative (e.g. -1.5) or positive (1.5) — absolute value is used.
   * Default: mirrors calMin when colormapNegative is set.
   */
  calMinNeg: number
  /**
   * Negative colormap maximum (more extreme end, further from zero).
   * Values beyond calMaxNeg are clamped to the max colormap color,
   * unless isTransparentAboveCalMax.
   * Can be specified as negative (e.g. -5) or positive (5) — absolute value is used.
   * Default: mirrors calMax when colormapNegative is set.
   */
  calMaxNeg: number
  /** Layer opacity 0-1 */
  opacity: number
  /** Colormap name (default: 'warm') */
  colormap: string
  /**
   * Colormap for negative intensities.
   * When non-empty, negative scalar values use this colormap.
   * Default: '' (no negative colormap).
   */
  colormapNegative: string
  /** Whether colormap lookup should be inverted */
  isColormapInverted: boolean
  /**
   * Colormap type controlling intensity-to-color mapping range and below-threshold alpha.
   * 0 = MIN_TO_MAX: lookup [calMin, calMax], values below calMin transparent (unless isTransparentBelowCalMin is false).
   * 1 = ZERO_TO_MAX_TRANSPARENT_BELOW_MIN: lookup [0, calMax], below calMin fully transparent.
   * 2 = ZERO_TO_MAX_TRANSLUCENT_BELOW_MIN: lookup [0, calMax], below calMin alpha = pow(f/calMin, 2).
   * Default: 1.
   */
  colormapType: number
  /**
   * Whether values below calMin are transparent (true) or clamped to the min LUT color (false).
   * Only affects MIN_TO_MAX (colormapType 0); types 1 and 2 always control their own below-threshold behavior.
   * Default: true.
   */
  isTransparentBelowCalMin: boolean
  /** Whether values beyond calMax (or calMaxNeg) are transparent (true) or clamped to the last color (false). Ignored by label layers. Default: false. */
  isTransparentAboveCalMax: boolean
  /** Whether a value of exactly 0 (no data, in a masked map) is transparent, whatever the window. Ignored by label layers. Default: false. */
  isZeroTransparent?: boolean
  /** Whether to use additive blending instead of alpha blending */
  isAdditiveBlend: boolean
  /** Whether to show colorbar for this layer */
  isColorbarVisible: boolean
  /** Label colormap (for atlas/parcellation overlays) */
  colormapLabel: LUT | null
  /** Label values drawn transparent, as a volume's `hiddenLabels` */
  hiddenLabels?: number[]
  /**
   * Remove the triangles of `hiddenLabels`, as hidden voxels vanish; false
   * shows the mesh colour beneath instead. A triangle takes the label most of
   * its vertices share (its first vertex's when all differ). Default: true
   * (false for FreeSurfer `.label` label layers).
   */
  isHiddenLabelCulled?: boolean
  /** Outline width (0 = filled, >0 = outline only) */
  outlineWidth: number
  /** Source URL or filename; a list for FreeSurfer labels bound into one layer */
  url?: string | string[]
  /** Display name */
  name?: string
}

// ============================================================
// Mesh species discriminator
// ============================================================
export type MeshKind = 'mesh' | 'tract' | 'connectome'

// ============================================================
// Source data: Triangulated Meshes
// ============================================================
/** Minimal geometry source for triangulated meshes. Shares array refs with top-level positions/indices. */
export type NVMeshData = {
  positions: Float32Array
  indices: Uint32Array
}

// ============================================================
// Source data: Tracts (Streamlines)
// ============================================================
/** Range metadata for a tract scalar overlay. */
export type TractScalarMeta = {
  globalMin: number
  globalMax: number
}

/** Source data for tract/streamline meshes, in the canonical TRX representation. */
export type NVTractData = {
  /** Flat array of streamline vertices [x,y,z, x,y,z, ...] in mm space */
  vertices: Float32Array
  /** Fence-post offsets: streamline i spans vertices[offsets[i]*3 .. offsets[i+1]*3) */
  offsets: Uint32Array
  /** Per-vertex scalar arrays keyed by name */
  dpv: Record<string, Float32Array>
  /** Per-streamline scalar arrays keyed by name (Int32Array for integer IDs) */
  dps: Record<string, Float32Array | Int32Array>
  /** Group membership arrays: group name -> array of streamline indices */
  groups: Record<string, Uint32Array>
  /** Range metadata for per-vertex scalars */
  dpvMeta: Record<string, TractScalarMeta>
  /** Range metadata for per-streamline scalars */
  dpsMeta: Record<string, TractScalarMeta>
}

/** Display and tessellation options for tract meshes. */
export type NVTractOptions = {
  /** Cylinder radius in mm (default: 0.5, or 0.0005 for a file in um) */
  fiberRadius: number
  /** Number of polygon sides per cylinder ring (default: 7) */
  fiberSides: number
  /** Skip streamlines shorter than this length in mm (default: 0) */
  minLength: number
  /** Show every Nth streamline; 1 = all (default: 1) */
  decimation: number
  /** Colormap for scalar coloring (default: 'warm') */
  colormap: string
  /** Colormap for negative scalar values */
  colormapNegative: string
  /** Color mode: '' = local direction, 'global' = start-to-end direction,
   *  'fixed' = use fixedColor, 'dpv:name' = per-vertex scalar, 'dps:name' = per-streamline scalar */
  colorBy: string
  /** Minimum intensity for scalar color mapping */
  calMin: number
  /** Maximum intensity for scalar color mapping */
  calMax: number
  /** Negative colormap threshold (absolute value used) */
  calMinNeg: number
  /** Negative colormap maximum (absolute value used) */
  calMaxNeg: number
  /** Fixed RGBA color [0-255] used when colorBy='fixed' (default: [255,255,255,255]) */
  fixedColor: [number, number, number, number]
  /** Map of group name -> RGBA [0-255]. When non-null, only streamlines in listed
   *  groups are shown, each colored by their group's color. Overrides colorBy. */
  groupColors: Record<string, [number, number, number, number]> | null
  /** Group names to show; null or empty shows every streamline. Coloring still
   *  follows colorBy (or groupColors, whose groups must also be listed here). */
  visibleGroups: string[] | null
}

// ============================================================
// Source data: Connectomes (Nodes + Edges)
// ============================================================
export type NVConnectomeNode = {
  name: string
  x: number
  y: number
  z: number
  colorValue: number
  sizeValue: number
}

export type NVConnectomeEdge = {
  first: number
  second: number
  colorValue: number
}

/** Source data for connectome meshes, in the canonical JCON representation. */
export type NVConnectomeData = {
  nodes: NVConnectomeNode[]
  edges: NVConnectomeEdge[]
}

/** Display and extrusion options for connectome meshes. */
export type NVConnectomeOptions = {
  /** Colormap for node colorValues (default: 'warm') */
  nodeColormap: string
  /** Colormap for negative node colorValues */
  nodeColormapNegative: string
  /** Min colorValue for node color mapping */
  nodeMinColor: number
  /** Max colorValue for node color mapping */
  nodeMaxColor: number
  /** Sphere radius multiplier (default: 3) */
  nodeScale: number
  /** Colormap for edge colorValues (default: 'warm') */
  edgeColormap: string
  /** Colormap for negative edge colorValues */
  edgeColormapNegative: string
  /** Min |colorValue| to display an edge */
  edgeMin: number
  /** Max |colorValue| for edge color mapping */
  edgeMax: number
  /** Cylinder radius multiplier (default: 1) */
  edgeScale: number
}

// ============================================================
// NVMesh — supports three species via `kind` discriminator
// ============================================================
export type NVMesh = {
  /** GIfTI AnatomicalStructurePrimary, for matching CIFTI layers. */
  anatomicalStructurePrimary?: string
  /** Species discriminator: 'mesh' (triangulated), 'tract' (streamlines), 'connectome' (nodes+edges) */
  kind: MeshKind
  // --- Derived GPU-ready data (always present for all species) ---
  positions: Float32Array
  indices: Uint32Array
  colors: Uint32Array
  extentsMin: vec3
  extentsMax: vec3
  clipPlane: Float32Array
  // --- Display properties (shared across all species) ---
  opacity: number
  shaderType: string
  /** Shader for 2D slice views; '' (default) inherits `shaderType` (yoked). */
  sliceShaderType: string
  /** Phong and flat shading: brightness of the unlit side (default 0.35). */
  ambient?: number
  /** Phong and flat shading: highlight strength (default 0.2). */
  specular?: number
  /** Phong and flat shading: highlight tightness, above 0 (default 10). */
  shininess?: number
  /** RGBA color 0-1 range (default: [1,1,1,1]) */
  color: [number, number, number, number]
  /** Whether to show colorbar (default: true) */
  isColorbarVisible: boolean
  /** Whether this mesh's labels join the legend (default: true; `nv.isLegendVisible` hides the combined volume/mesh legend) */
  isLegendVisible?: boolean
  /** Unit `saveMesh` writes (default 'mm'); the geometry here is in mm. */
  spatialUnit?: LengthUnit
  /** Source URL or filename */
  url?: string
  /** @internal See NVImage `_fetchedUrl`, `_sourceName` and `_edited`. Runtime-only. */
  _fetchedUrl?: string
  _sourceName?: string
  _sourceUnit?: LengthUnit
  _edited?: boolean
  /** Display name */
  name?: string
  // --- Source data (exactly one is non-null, determined by kind) ---
  /** Triangulated mesh source. Shares positions/indices refs with top-level fields. Null for tracts/connectomes. */
  mz3: NVMeshData | null
  /** Tract/streamline source data. Null for meshes/connectomes. */
  trx: NVTractData | null
  /** Connectome source data. Null for meshes/tracts. */
  jcon: NVConnectomeData | null
  // --- Species-specific options ---
  /** Tessellation options for tracts (null for other species) */
  tractOptions: NVTractOptions | null
  /** Extrusion options for connectomes (null for other species) */
  connectomeOptions: NVConnectomeOptions | null
  // --- Mesh-only properties (layers only meaningful for kind === 'mesh') ---
  /** Scalar overlay layers (default: []) */
  layers: NVMeshLayer[]
  /** Per-vertex colors from the mesh file (packed ABGR Uint32). Null when mesh uses uniform color. */
  perVertexColors: Uint32Array | null
  /** @internal Bumped by `updateMeshPositions`, which edits `positions` in place. */
  _positionsVersion?: number
  /**
   * @internal Bumped whenever `colors` or `indices` change in place
   * (recolouring, layer edits), so GPU rebuilds re-upload only meshes whose
   * vertex data changed. In-place `positions` edits use `_positionsVersion`
   * (via `updateMeshPositions`) instead. Replacing an array is detected
   * without either token.
   */
  _dataVersion?: number
  /** @internal Index signature allows createMesh to assign defaults */
  [key: string]: unknown
}

export type WebGLMeshGPU = {
  vao: WebGLVertexArrayObject | null
  vertexBuffer: WebGLBuffer | null
  indexBuffer: WebGLBuffer | null
  indexCount: number
  /** Byte size of vertexBuffer (WebGL cannot cheaply query it). */
  vertexBytes?: number
}

export type WebGPUMeshGPU = {
  vertexBuffer: GPUBuffer | null
  indexBuffer: GPUBuffer | null
  uniformBuffer: GPUBuffer | null
  indexCount: number
  bindGroup: GPUBindGroup | null
  alignedMeshSize?: number
}

// ============================================================
// Model Config Groups
// ============================================================

/** Scene config: camera, crosshair position, clip planes, background */
export type SceneConfig = {
  azimuth: number
  elevation: number
  crosshairPos: vec3
  pan2Dxyzmm: vec4
  scaleMultiplier: number
  // Clip-space translation applied after projection in 3D render mode
  // (sliceType === RENDER). Each component is in NDC units, so renderPan = [0.5, 0.5]
  // shifts the volume half the viewport right and up. Ignored in 2D / mosaic.
  renderPan: vec2
  /**
   * Display gamma for volumes, in slices and in 3D: each colormapped RGB is
   * raised to 1/gamma, so values above 1 brighten and below 1 darken (1 is a
   * strict no-op). Alpha is deliberately untouched -- gamma is a brightness
   * control, and raising alpha with it would change how much each sample
   * occludes what is behind it, flattening the image instead of brightening it.
   * It also narrows the gap between a coarse LOD brick and a fine one, since
   * mean-downsampled data classifies darker.
   */
  gamma: number
  backgroundColor: [number, number, number, number]
  clipPlaneColor: number[]
  isClipPlaneCutaway: boolean
  /** Clip the overlay/PAQD/drawing layers along with the base volume in the 3D
   * render. Default false: overlays ignore the clip plane (show through). */
  clipPlaneOverlay: boolean
}

/** Layout config: slice type, mosaic, multiplanar, hero, tiling */
/** A single tile in a custom layout: slice orientation + normalized position. */
export type CustomLayoutTile = {
  sliceType: number // SLICE_TYPE.AXIAL | CORONAL | SAGITTAL | RENDER
  position: [number, number, number, number] // [left, top, width, height] normalized 0–1
  sliceMM?: number // optional fixed mm position for the slice
  /** Let this 2D slice tile fill its pane instead of letterboxing to the
   * slice's mm aspect ratio, widening the stored mm window about its own
   * centre (same behaviour as `isSingleViewFillCanvas` for a single view).
   * Ignored for RENDER tiles. Default false. */
  fill?: boolean
}

/** Clockwise quarter turns of a 2D slice tile, in degrees. */
export type Rotation2D = 0 | 90 | 180 | 270

/**
 * What 2D slice tiles line up with. `'world'` looks along a world axis, so the
 * slices of an oblique volume look turned and foreshortened. `'image'` lines up
 * with the background volume's voxel grid.
 */
export type SliceAlignment = 'world' | 'image'

/** Where the hero tile sits. `'auto'`: left on a canvas wider than tall unless
 * `multiplanarType` is `ROW`, else top. */
export type HeroPosition = 'auto' | 'left' | 'top'

export type LayoutConfig = {
  sliceType: number
  mosaicString: string
  showRender: number
  multiplanarType: number
  heroFraction: number
  heroSliceType: number
  heroPosition: HeroPosition
  isEqualSize: boolean
  isMosaicCentered: boolean
  margin: number
  /**
   * Canvas kept clear of tiles, colorbar, legend and graph: [left, top, right,
   * bottom] in CSS px. Overlay renderers still get the whole canvas, so an
   * in-canvas control panel can sit in the reserved strip.
   */
  inset: [number, number, number, number]
  isRadiological: boolean
  /**
   * Which way the nose points on sagittal slices: `true` nose left, `false`
   * nose right. `null` (the default) follows `isRadiological` (radiological
   * draws the nose left, neurological the nose right), so sagittal tiles keep
   * their historic orientation until this is set.
   */
  isSagittalNoseLeft: boolean | null
  /** What 2D slice tiles line up with (see {@link SliceAlignment}). */
  sliceAlignment: SliceAlignment
  /**
   * Clockwise screen rotation of 2D slice tiles, applied after
   * `isRadiological` / `isSagittalNoseLeft`. Render tiles are unaffected.
   */
  rotation2D: Rotation2D
  /** Mirror 2D slice tiles left-right on screen (after `rotation2D`). */
  isFlipped2DHorizontal: boolean
  /** Mirror 2D slice tiles top-bottom on screen (after `rotation2D`). */
  isFlipped2DVertical: boolean
  /** Let a single 2D slice tile fill the canvas instead of letterboxing it. */
  isSingleViewFillCanvas: boolean
  customLayout: CustomLayoutTile[] | null
}

/**
 * Where a 2D tile's orientation text goes: `'edges'` puts the left letter at
 * the middle of the left edge and the top letter at the middle of the top edge;
 * `'corner'` puts one combined label (e.g. `RS`) at the top-left corner.
 */
export type OrientationTextPosition = 'edges' | 'corner'

/** Ruler text: upright on a backing box, or turned along the line and outlined. */
export type RulerLabelStyle = 'boxed' | 'along'

/**
 * The scale ruler's unit: `'auto'` picks km, m, cm, mm or um by the field of view;
 * any other value labels the ruler in that unit.
 */
export type RulerUnits = 'auto' | 'nm' | 'um' | 'mm' | 'cm'

/** UI config: visual chrome (colorbars, orient, fonts, crosshair appearance, measurements) */
export type UIConfig = {
  isColorbarVisible: boolean
  /** One bar per signed map, not two. */
  isColorbarDiverging: boolean
  isOrientCubeVisible: boolean
  isOrientationTextVisible: boolean
  /**
   * Where 2D tiles draw their orientation text: `'edges'` (default) a letter at
   * the middle of the left and top edges, `'corner'` one combined label (left
   * then top letter, e.g. `RS`) at the tile's top-left corner, which keeps the
   * letters off the brain on short, wide tiles.
   */
  orientationTextPosition: OrientationTextPosition
  is3DCrosshairVisible: boolean
  isGraphVisible: boolean
  isRulerVisible: boolean
  isCrossLinesVisible: boolean
  isLegendVisible: boolean
  isMeasureUnitsVisible: boolean
  /**
   * When false, NiiVue's built-in 2D vector-annotation shapes (ellipse/rect/
   * circle/line/arrow fill + stroke + stats labels) are NOT drawn, so an external
   * overlay can render them from `annotationScreenShapes` instead. The brush
   * cursor and selection handles are unaffected. Default true.
   */
  isAnnotationDrawn: boolean
  isThumbnailVisible: boolean
  thumbnailUrl: string
  placeholderText: string
  crosshairColor: number[]
  /**
   * Optional per-axis crosshair colors as `[xColor, yColor, zColor]`, each an
   * RGBA array. When this holds 3 valid colors, each crosshair segment is tinted
   * by the world axis it extends along (0 = X / left-right, 1 = Y /
   * anterior-posterior, 2 = Z / superior-inferior). When empty (the default),
   * every segment falls back to `crosshairColor`.
   */
  crosshairColorPerAxis: number[][]
  /** Gap at the crosshair's centre in mm, at most a tenth of the scene's longest side. */
  crosshairGap: number
  /**
   * Crosshair thickness in canvas pixels, on 2D slice tiles, on the 3D render
   * tile and on mosaic cross-lines alike. It is a screen weight, so it holds
   * steady as you zoom and does not depend on the volume's field of view. 0
   * hides the crosshair.
   */
  crosshairWidth: number
  sliceCompassSize: number
  fontColor: number[]
  fontScale: number
  fontMinSize: number
  selectionBoxColor: number[]
  /**
   * Slide measurement rulers: line and text colour, line width, and whether
   * their length shows its unit. Volume measurements are annotations and take
   * the annotation style.
   */
  measureLineColor: number[]
  measureTextColor: number[]
  rulerWidth: number
  /** Measurement ruler tick width in canvas pixels; 0 matches the ruler line. Default 0. */
  rulerTickWidth: number
  /** Measurement ruler minor tick half-length in canvas pixels (majors 2x, end caps 3x). Default 6. */
  rulerTickLength: number
  /** Least on-screen spacing between measurement ruler ticks, in canvas pixels; 0 ticks every unit, up to 200 ticks. Ticks stay at least 2 CSS pixels clear. Default 12. */
  rulerTickGap: number
  /** Ruler text: 'boxed' (upright, backed) or 'along' (turned along the line, outlined; shape labels outlined and unboxed, at rulerFontSize). Default 'boxed'. */
  rulerLabelStyle: RulerLabelStyle
  /** Ruler length-label size in CSS pixels, tick numbers half that; 0 follows the UI font. Default 0. */
  rulerFontSize: number
  /** The scale ruler's unit (`isRulerVisible`, the slide scale bar). Default 'auto'. */
  rulerUnits: RulerUnits
  graph: GraphConfig
}

/** Volume rendering config: global settings for volume display */
export type VolumeRenderConfig = {
  illumination: number
  outlineWidth: number
  /** Square size in mm of the 2D checkerboard of base and overlay; 0 = off. */
  checkerboardSize: number
  /** Trade the checkerboard squares of base and overlay. */
  isCheckerboardSwapped: boolean
  alphaShader: number
  isBackgroundMasking: boolean
  isAlphaClipDark: boolean
  /**
   * Honour the background volume's per-voxel colormap alpha on 2D slices.
   * The 3D ray-march always uses it; 2D slices historically replaced it with
   * the flat volume opacity, so a colormap that carries structure in alpha
   * (constant RGB with a ramped A, as fluorescence palettes use) rendered as
   * a flat wash and COLORMAP_TYPE's below-threshold fade had no effect on the
   * background. Off by default: many built-in colormaps ramp alpha, so
   * enabling it unconditionally would change standard neuro rendering.
   * Overlays are unaffected either way (the orient prepass already bakes
   * their alpha, and the slice shader blends it).
   */
  isColormapAlphaOn2D: boolean
  /**
   * Treat every volume as an equal channel, as fluorescence viewers do:
   * volumes[0] joins the overlay blend instead of being drawn as an opaque
   * base, and slices draw the fused result on black. Pair it with
   * OVERLAY_COLOR_BLEND.MAX for Vol-E style fusion. volumes[0] still sets the
   * render grid. Over a chunked base it applies only when every volume is
   * streamed (a `chunkSource` on the base grid): each base chunk then fuses
   * the drawn channels' bricks, each weighted by its opacity. An
   * oversized in-memory base ignores it.
   * With MAX or ADDITIVE colour blending, 2D slices draw a channel whose
   * colormap ramps up from black (green, gray) linearly: windowed intensity
   * times opacity. Other colormaps are also weighted by their alpha. In 3D the
   * colormap's alpha ramp and the opacity set how dense a channel looks.
   * Such a whole-volume stack holds one RGBA8 volume (512 MB at 512^3) for
   * slices and another for 3D, each only while a tile draws it: switching
   * between them keeps the last frame until the other is blended.
   */
  isChannelStack: boolean
  isNearestInterpolation: boolean
  isV1SliceShader: boolean
  overlayAlphaBlend: OVERLAY_ALPHA_BLEND
  overlayColorBlend: OVERLAY_COLOR_BLEND
  matcap: string
  paqdUniforms: [number, number, number, number]
  transmittanceCutoff: number
  /** How the 3D render draws the volume. VOLUME_RENDER_MODE.COMPOSITE | MAXIMUM | SLICES | CINEMATIC */
  renderMode: number
  /**
   * Which stencil estimates the in-shader LAYER gradient in the overlay and
   * drawing ray-march passes. LAYER_GRADIENT_MODE.CENTRAL (default) | BLOB |
   * SOBEL8. Does NOT affect the background volume, whose gradient is
   * precomputed into a texture. See LAYER_GRADIENT_MODE for the accuracy
   * measurements and when each is worth choosing.
   */
  layerGradientMode: number
  /** How strongly depth hides overlays, PAQD atlases and the drawing in the 3D render, [0, 1]. See NiiVue.volumeLayerDepthFade. */
  layerDepthFade: number
  /**
   * Samples per voxel along the ray in the 3D render. Oversampling converges the
   * ray integral at a proportional fragment cost. Clamped to [1, 4]. NOTE: this
   * does NOT remove concentric banding on smooth structures -- measured ring
   * contrast is flat from 1 to 4 -- because that banding is in the integrand,
   * not the sampling of it. See isCubicInterpolation for the reconstruction-side
   * knob, which cures a different artifact (the trilinear texel staircase).
   */
  sampleRate: number
  /**
   * Reconstruct the volume with a tricubic B-spline instead of hardware
   * trilinear in the 3D ray-march (2D slices are unaffected). Trilinear is only
   * C0, so band edges show a blocky texel staircase; the cubic filter is C2 and
   * removes it. Approximating, not interpolating, so it also smooths genuine
   * fine detail slightly. Costs 8 texture fetches per sample instead of 1
   * (roughly 1.9x fragment cost at sampleRate 2, or about break-even against
   * trilinear if sampleRate is dropped to 1 alongside it).
   *
   * For a CHUNKED volume the filter reads 2 voxels either side of the sample, so
   * the brick halo must be at least 2 or brick faces will seam. NVChunkedVolume
   * defaults to a halo of 1; pass `halo: [2, 2, 2]` (or wider) when enabling this.
   */
  isCubicInterpolation: boolean
  /**
   * Apply the background's step-size opacity correction to the overlay pass
   * of the 3D render, so overlay density no longer depends on `sampleRate`.
   * Default true; false restores the uncorrected, sample-rate-dependent look.
   * An independent hi-res overlay (`chunkOverlayOf`) marches through the
   * background pass, so it is always corrected and ignores this flag.
   */
  isOverlayOpacityCorrected: boolean
  /**
   * Coefficient for the per-level brightness compensation applied to bricks
   * fetched from a coarse pyramid level of a multi-LOD chunked volume. 0
   * disables it; clamped to [0, 1] (useful magnitudes are small -- the default
   * is 0.08 per pyramid level and 0.2 is already strong).
   *
   * WHEN TO REACH FOR IT: coarse bricks look too DARK next to fine ones. If
   * they look too TRANSPARENT instead, use `lodOpacityCompensation`. Both are
   * exact no-ops on any volume that is not multi-LOD chunked -- call
   * `nv.lodCompensation()` to see whether either is doing anything.
   *
   * A coarse brick renders DARKER than the fine data it stands in for:
   * downsampling averages voxels, destroying the correlation between a sample's
   * colour and its opacity, and front-to-back compositing weights colour by
   * opacity. Measured on a real OME-Zarr pyramid the deficit reaches 16% by
   * level 3, which reads as a visible brightness step at a LOD boundary. Each
   * brick's classified RGB is therefore raised to
   * `1 - coefficient * log2(k)`, where k is its linear downsample factor (see
   * `lodGammaExponent`) -- one fixed step per pyramid level, since each level
   * averages the same 2x2x2 neighbourhood. This multiplies with the display
   * `scene.gamma` exponent and, like it, leaves alpha untouched, so it changes
   * brightness without changing occlusion.
   *
   * The default is an empirical fit and no single value is exact for all data:
   * sparse thin material loses more per level than dense structure does. It is
   * safe to raise, because the per-level form stays gentle at depth rather than
   * running away. Non-chunked and single-level volumes are unaffected (k is 1
   * for every draw), and so is the 3D render in `VOLUME_RENDER_MODE.SLICES`,
   * which takes one sample per plane whatever the brick's level.
   */
  lodBrightnessCompensation: number

  /**
   * Per-level OPACITY compensation for coarse multi-LOD bricks, applied in the
   * 3D ray-march. 0 disables it (the default); clamped to [0, 1], the same
   * range as `lodBrightnessCompensation`.
   *
   * WHEN TO REACH FOR IT: coarse bricks look too TRANSPARENT next to fine ones.
   * If they look too DARK instead, use `lodBrightnessCompensation` -- that is
   * the one to try first. Both are exact no-ops on any volume that is not
   * multi-LOD chunked -- call `nv.lodCompensation()` to see whether either is
   * doing anything.
   *
   * The march already raises a coarse sample's alpha to the number of reference
   * steps it stands for, which is exact only if the coarse voxel is
   * homogeneous. Where it is not, the brick is systematically too see-through.
   * This scales that exponent by `1 + coefficient * (k - 1)` (see
   * `lodOpacityScale`).
   *
   * Off by default because it measures WORSE than `lodBrightnessCompensation`
   * on dense structure: the alpha there is already right, and inflating it
   * front-loads the march onto nearer, dimmer samples. Turn it up only when
   * coarse bricks look too transparent rather than too dark. Ray-march only --
   * a 2D slice tile shows one sample with no accumulation.
   */
  lodOpacityCompensation: number
  /**
   * Scales the 3D render's step-size opacity correction for the background
   * volume and any streamed overlay, [0, 1]; 1 (the default) is the full correction. A sample's alpha
   * becomes `1 - (1 - alpha)^(step in voxels * opacityCorrection)`.
   *
   * Lower it when a high-resolution volume renders DARK. Opacity builds up per
   * voxel, so with small voxels a ray saturates inside the dim partial-volume
   * rim of a surface; a lower value lets it reach the brighter voxels behind.
   * At 0 COMPOSITE draws only fully opaque (alpha 1) colormap entries and
   * CINEMATIC draws none of the background volume (a separate overlay still
   * draws). COMPOSITE and CINEMATIC only: MAXIMUM
   * and SLICES accumulate no opacity along the ray, nor do 2D slices.
   */
  opacityCorrection: number
  /**
   * Gradient-magnitude opacity modulation for the BACKGROUND volume's 3D
   * ray-march. 0 (the default) is a no-op; raising it toward 1 progressively
   * suppresses homogeneous interior while leaving edges intact, because each
   * sample's alpha is scaled by `magnitude ^ (gradientOpacity * 8)` and the
   * gradient magnitude is near 0 wherever the data is flat.
   *
   * The exponent form is the analytic version of the old NiiVue's 192-entry
   * `gradientOpacity` LUT, which sampled exactly this function; there is no
   * table to upload and `0` yields 1.0 for every magnitude by construction.
   *
   * The magnitude comes from the precomputed gradient texture's alpha channel,
   * so this applies to the background volume only -- the overlay and drawing
   * passes estimate their gradient in-shader (see `layerGradientMode`) and are
   * unaffected. 2D slice tiles show one sample with no accumulation and are
   * unaffected too.
   */
  gradientOpacity: number
  /**
   * Silhouette (Fresnel rim) enhancement for the BACKGROUND volume's 3D
   * ray-march. 0 (the default) is a no-op; clamped to [0, 1].
   *
   * A sample's alpha is scaled by `(1 - |dot(normal, rayDir)|) ^ silhouette`,
   * which fades material whose surface faces the camera and keeps material seen
   * edge-on, so a surface reads as an outline rather than a solid. Samples more
   * aligned with the view than `1 - silhouette` are culled outright, which is
   * what opens the interior up at higher settings.
   *
   * Independent of `gradientOpacity`: either can be used alone, and both use
   * the same precomputed background gradient (so, like it, this needs a
   * background volume and does nothing to overlays or 2D slices).
   */
  silhouette: number
  /** Settings of `VOLUME_RENDER_MODE.CINEMATIC`. See {@link CinematicOptions}. */
  cinematic: CinematicOptions
}

/**
 * Settings of the cinematic render mode (`VOLUME_RENDER_MODE.CINEMATIC`).
 * Angles in degrees, distances in mm. The transfer function is the background
 * volume's colormap (with the optional cinematic keys `E`, `S`, `gradient`,
 * `gMax`, `shininess`, `labelBlend`) mapped across its calMin..calMax, or
 * `colormap`; a label volume (resampled when on another grid), or the drawing, supplies per-label materials (label-table keys `S`,
 * `surface`, `lo`, `hi`, `normalize`).
 */
export type CinematicOptions = {
  /** Light elevation above the view direction. */
  lightElevation: number
  /** Light azimuth about the view direction. */
  lightAzimuth: number
  /** Light cone (soft shadow penumbra) half angle. */
  lightConeDeg: number
  lightIntensity: number
  ambient: number
  /** Shadow strength, 0-1. */
  shadow: number
  /** Ambient occlusion strength, 0-1. */
  ao: number
  aoRadiusMM: number
  aoConeDeg: number
  /** Diffuse term of normal-free (volumetric) samples, 0-1. */
  volumetricDiffuse: number
  exposure: number
  /** Ray step in voxels. */
  stepVoxels: number
  /** Frames accumulated before the image is final. */
  maxFrames: number
  /** Specular scale. */
  specular: number
  /**
   * How a label volume, or the drawing when no overlay or label volume is
   * visible, colours the render: 'only' hides unlabeled tissue, 'unlabeled'
   * also draws it with the base transfer function, 'none' ignores the labels.
   */
  labelMode: 'only' | 'unlabeled' | 'none'
  /**
   * Transfer function of the cinematic render alone, across the colormap's own
   * `min`..`max` (else volume 0's window): volume 0's colormap and window stay
   * for 2D slices. '' (default) or an unknown name uses volume 0's.
   */
  colormap: string
  /**
   * Trace shadow and ambient occlusion from one sample per ray per frame,
   * picked by its contribution, instead of from every visible sample: about
   * 2.5x faster per frame, noisier per frame, same converged image.
   */
  isStochasticLighting: boolean
  /**
   * Approximate shadow and ambient occlusion from up to two depth-clustered
   * surface layers per ray after the march loop, with blue-noise sampling and
   * adaptive stepping: about 4-13x faster and clean from frame 1, with a slight
   * lighting approximation on multi-layer translucent scenes. Overrides
   * `isStochasticLighting` when true.
   */
  isDeferredLighting: boolean
}

/**
 * One pyramid level's share of a `LodCompensationReport`. `level` indexes the
 * multi-LOD pyramid (0 is finest); a level with `downsample` 1 is uncompensated
 * by definition.
 */
export type LodCompensationLevel = {
  /** Pyramid level index; 0 is the finest (full-resolution) level. */
  level: number
  /**
   * Linear downsample factor versus the finest grid: the geometric mean of the
   * three per-axis dimension ratios. 1 at the finest level, ~2 one level up.
   */
  downsample: number
  /** Voxel dims of this level's full-volume grid. */
  levelDims: [number, number, number]
  /** Bricks in the current plan drawn from this level. */
  brickCount: number
  /**
   * Exponent applied to this level's classified RGB. Below 1 brightens; exactly
   * 1 means the brightness setting is doing nothing here.
   */
  brightnessExponent: number
  /**
   * Multiplier on this level's step-size opacity exponent. Above 1 makes it
   * more opaque; exactly 1 means the opacity setting is doing nothing here.
   */
  opacityScale: number
}

/**
 * What `NiiVue.lodCompensation()` reports: whether the two LOD compensation
 * settings are affecting the current scene, and the exact numbers each pyramid
 * level is sending to the shader. Both settings are silent no-ops on a volume
 * that is not multi-LOD chunked, so `isActive` plus `inactiveReason` is the
 * cheap way to tell "correctly configured but the data is uniform" from
 * "configured against a volume that cannot use it".
 */
export type LodCompensationReport = {
  /**
   * True when at least one coarse level is present AND at least one of the two
   * coefficients is non-zero, i.e. some brick is actually being compensated.
   */
  isActive: boolean
  /**
   * Why nothing is being compensated, in plain words, or null when `isActive`.
   * e.g. 'no volume is loaded', 'volume 0 is not a chunked volume', 'the
   * chunked volume has a single resolution level', 'both coefficients are 0'.
   */
  inactiveReason: string | null
  /** Current `volumeLodBrightnessCompensation`. */
  brightnessCompensation: number
  /** Current `volumeLodOpacityCompensation`. */
  opacityCompensation: number
  /** One entry per pyramid level in the current plan, finest first. */
  levels: LodCompensationLevel[]
  /**
   * The whole-volume coarse floor texture drawn behind the bricks, when one is
   * installed. It is not a member of the chunk plan, so it is reported apart
   * from `levels` (its `level` is -1 and `brickCount` is 1).
   */
  floor: LodCompensationLevel | null
}

/** Mesh rendering config: global settings for mesh display */
export type MeshRenderConfig = {
  xRay: number
  /** 2D slices: draw only mesh within this many mm of the displayed plane. 0 or Infinity: no slab. */
  thicknessOn2D: number
  /** Line width in device pixels of the crosscut and crosscut2 mesh shaders. */
  crosscutWidth: number
}

/** Drawing/annotation config */
export type DrawConfig = {
  isEnabled: boolean
  penValue: number
  penSize: number
  penShape: PEN_SHAPE
  isFillOverwriting: boolean
  opacity: number
  rimOpacity: number
  /** Rim width in device pixels (drawn only while rimOpacity >= 0). Default 1. */
  rimWidth: number
  colormap: string
  tool: DrawTool
  // Magic-wand intensity tolerance as a fraction (0..1) of the active volume's
  // display window (calMax - calMin); converted to raw sample units at use.
  clickToSegmentTolerance: number
  // When true, a wand or bucket click on a 2D slice grows only within that
  // slice plane (2D-connected) instead of the whole connected 3D structure. The
  // 3D exploded-block right-click is always a full 3D grow (it has no slice plane).
  clickToSegmentIs2D: boolean
}

/**
 * What a draw click does: 'pen' paints a stroke, 'wand' (click-to-segment)
 * grows a region of intensity-similar voxels, 'bucket' fills the connected
 * region of voxels sharing the clicked voxel's label.
 */
export type DrawTool = 'pen' | 'wand' | 'bucket'

/**
 * Anchor for the 2D wheel zoom: 'crosshair' (default) holds the crosshair
 * still while zooming; 'pointer' holds the point under the mouse pointer
 * still, as in OpenSeadragon and other slide viewers. When the pointer picks
 * no slice, 'pointer' falls back to the crosshair anchor.
 */
export type WheelZoomAnchor = 'crosshair' | 'pointer'

/**
 * What gestures on a 3D render tile move. 'match' (default), 'rotate', 'pan' and
 * 'zoom' move the camera: the wheel and pinch zoom, and the primary (left) drag
 * follows `primaryDragMode` (pan pans the render, slicer3D zooms it, any other
 * mode rotates) or is fixed, so 2D slices can pan while the render still
 * rotates. 'clipPlane' moves the active clip plane: the drag turns it, the
 * wheel and pinch change its depth. A right drag always rotates the view.
 */
export type RenderDragMode = 'match' | 'rotate' | 'pan' | 'zoom' | 'clipPlane'

/** Interaction config: drag modes, mouse behavior */
export type InteractionConfig = {
  primaryDragMode: number
  secondaryDragMode: number
  /** Middle-button drag on a 2D slice, as on an NVSlide pane. Default: pan. */
  middleDragMode: number
  isSnapToVoxelCenters: boolean
  isYoked3DTo2DZoom: boolean
  wheelZoomAnchor: WheelZoomAnchor
  renderDragMode: RenderDragMode
  // V key cycles sliceType (NiiVue 0.6 had this always on; opt-in here).
  isViewModeHotKeyEnabled: boolean
  isFrameHotKeyEnabled: boolean
  // A, C, H/J/K/L and Ctrl+U/D (0.6 had them always on; opt-in here, #992).
  isKeyboardShortcutEnabled: boolean
  // See NiiVue.isLegendToggleEnabled.
  isLegendToggleEnabled: boolean
  // Opt-in: when the 2D views are zoomed in (pan2Dxyzmm[3] > 1) and the
  // crosshair moves on its own (keyboard, API, linked instance), pan just
  // enough to keep it inside every tile's visible window. Off by default: the
  // window stays put and the crosshair may leave it. Explicit pan/zoom
  // gestures are never fought.
  isPanFollowingCrosshair: boolean
  /**
   * Windowing drag gain, [width, center], as fractions of the base volume's
   * robust range per pixel. Default [0.005, 0.005]: right widens, up raises the
   * center. A negative center step makes dragging down raise it (cornerstone).
   */
  windowingStep: [number, number]
  /**
   * Windowing drag moves only calMax (vertical, at windowingStep[1]); calMin
   * stays and calMax never drops below it. Cornerstone's PET window. Default false.
   */
  isWindowingUpperBoundOnly: boolean
}

// ============================================================
// Sync, Navigation, Hit Test
// ============================================================

export type SyncOpts = {
  '3d'?: boolean
  '2d'?: boolean
  crosshair?: boolean
  clipPlane?: boolean
  sliceType?: boolean
  calMin?: boolean
  calMax?: boolean
  viewport?: boolean
}

export type BackendType = 'webgpu' | 'webgl2'

export type ViewHitTest = {
  isRender: boolean
  sliceType: number
  normalizedX: number
  normalizedY: number
  tileIndex: number
}

/** Normalized bounds [[x1,y1],[x2,y2]] where y=0 is bottom, y=1 is top */
export type NVBounds = [[number, number], [number, number]]

/**
 * Canvas-level virtual camera applied to all instances sharing a canvas.
 * Each instance's `bounds` define its position in *world space*; the viewport
 * pans (in normalized canvas units, GL convention y-up) and zooms (scalar
 * around the canvas centre) the world before bounds are projected to pixels.
 * Identity `{pan: [0, 0], zoom: 1}` reproduces the pre-viewport behavior.
 */
export type CanvasViewport = {
  pan: [number, number]
  zoom: number
}

export type NVGlobalCamera = {
  position: [number, number, number]
  yaw?: number
  pitch?: number
  fov?: number
  near?: number
  far?: number
}

export type NVInstance = {
  id: string
  /** Screen-space canvas bounds for classic OSD-style tiled instances. */
  bounds?: NVBounds
  /** Set to `global3d` to draw this volume in one shared 3D scene. */
  space?: 'canvas' | 'global3d'
  /** Global scene position used when `space` is `global3d`. */
  position?: [number, number, number]
  /** Global scene scale in world units, or xyz scale. */
  scale?: number | [number, number, number]
  /** Global scene Euler rotation in radians: [x, y, z]. */
  orientation?: [number, number, number]
  volumeId?: string
}

export type NVViewOptions = {
  isAntiAlias?: boolean
  forceDevicePixelRatio?: number
  font?: NVFontData
  matcaps?: Record<string, string>
  bounds?: NVBounds
  showBoundsBorder?: boolean
  boundsBorderColor?: [number, number, number, number]
  boundsBorderThickness?: number
  maxTextureDimension3D?: number
  [key: string]: unknown
}

export type GraphConfig = {
  position?: 'right' | 'multiplanar'
  /** Whether to normalize values to 0..1 across all plotted frames */
  normalizeValues: boolean
  /** Whether vertical axis range is calMin..calMax (true) or data-driven (false) */
  isRangeCalMinMax: boolean
  /**
   * Volume+physio association view only: include the crosshair BOLD/volume
   * time-course as a series. Default true. Set false to plot only the attached
   * physio traces (e.g. a "show fMRI trace" toggle).
   */
  showVolumeTimecourse?: boolean
  /**
   * Data-line thickness multiplier (relative to the default), default 1. The
   * base is DPI-scaled, so this stays consistent across displays. <1 thins the
   * lines (e.g. to stop dense traces overlapping); grid/axis lines are unaffected.
   */
  lineWidth?: number
  /**
   * Opacity (0..1) applied to the multi-series data lines, default 1. Values
   * below 1 make overlapping traces translucent so intersections are visible.
   */
  lineAlpha?: number
  /**
   * When an explicit-range display change (ppm window, ppm<->Hz, ppm reference)
   * moves the x-domain, reset the transient pan/zoom view window so the new range
   * is shown in full. Default true. Set false for a host that drives the range
   * reactively (listening to `graphRangeChange` and setting it via
   * `setGraphRange`) and so wants to keep the window across range changes.
   */
  autoResetView?: boolean
}

// ============================================================
// Constructor and Model Options
// ============================================================

/**
 * Options for constructing a NiiVue instance.
 * Uses flat property names matching the controller getter/setter API.
 * All properties are optional with sensible defaults.
 */
export type NiiVueOptions = {
  // Infrastructure (set once at construction)
  instances?: NVInstance[]
  globalCamera?: NVGlobalCamera
  /** Rendering backend. Defaults to 'webgl2' ('webgpu' in the WebGPU-only build). */
  backend?: BackendType
  /** 4x MSAA, on by default. WebKit WebGPU shades every sample (~4x slower volume rendering, #381); pass false there. */
  isAntiAlias?: boolean
  devicePixelRatio?: number
  bounds?: NVBounds
  showBoundsBorder?: boolean
  boundsBorderColor?: [number, number, number, number]
  boundsBorderThickness?: number
  font?: NVFontData
  matcaps?: Record<string, string>
  isDragDropEnabled?: boolean
  isInteractionEnabled?: boolean
  logLevel?: LogLevel
  thumbnail?: string
  /**
   * Debug/testing override: caps the effective `maxTextureDimension3D` used to
   * decide when a volume must be tiled into chunks. GPUs rarely report a limit
   * low enough to exercise the tiled-volume path on ordinary data; setting a
   * small value here (e.g. 256) forces normally-sized volumes to chunk. Does
   * not raise the limit beyond what the device actually supports.
   */
  maxTextureDimension3D?: number
  /**
   * GPU memory budget, in bytes, for a chunked (tiled) volume's resident chunk
   * set (scalar + RGBA + gradient across resident chunks). When a chunked
   * volume's chunks exceed this budget, the least-recently-visible chunks are
   * evicted and stream back in on demand as the view changes. Unset leaves a
   * conservative default that fits comfortably below typical discrete-GPU
   * memory; a volume WebGL2 splits only for its size then keeps every chunk.
   */
  maxChunkResidencyBytes?: number
  /**
   * Duration, in milliseconds, of the cross-fade a freshly-streamed chunk of a
   * chunked (tiled) volume dissolves in over its coarse floor, so a level-of-
   * detail change softens rather than cuts. 0 disables the fade (chunks pop in
   * at full strength). Only applies where a coarse floor is present; unset
   * leaves the renderer default.
   */
  chunkFadeMs?: number

  // Scene
  azimuth?: number
  elevation?: number
  /**
   * Initial crosshair position as a scene fraction in [0,1] per axis across the
   * scene bounding box (default `[0.5, 0.5, 0.5]`, the centre), not millimetres.
   * Same units as the `crosshairPos` property; to place the crosshair at a
   * world-mm point after loading, call `setCrosshairPos(mm)`.
   * @example new NiiVue({ crosshairPos: [0.5, 0.5, 0.5] })
   */
  crosshairPos?: [number, number, number]
  pan2Dxyzmm?: [number, number, number, number]
  scaleMultiplier?: number
  renderPan?: [number, number]
  /** Display gamma for the 3D volume render, >1 brightens. See SceneConfig.gamma. */
  gamma?: number
  backgroundColor?: [number, number, number, number]
  clipPlaneColor?: number[]
  isClipPlaneCutaway?: boolean
  clipPlaneOverlay?: boolean

  // Layout
  sliceType?: number
  mosaicString?: string
  showRender?: number
  multiplanarType?: number
  heroFraction?: number
  heroSliceType?: number
  heroPosition?: HeroPosition
  isEqualSize?: boolean
  isMosaicCentered?: boolean
  tileMargin?: number
  layoutInset?: [number, number, number, number]
  isRadiological?: boolean
  isSagittalNoseLeft?: boolean | null
  /** What 2D slice tiles line up with. Default 'world'. */
  sliceAlignment?: SliceAlignment
  /** Degrees, rounded to the nearest quarter turn (0, 90, 180 or 270). */
  rotation2D?: number
  isFlipped2DHorizontal?: boolean
  isFlipped2DVertical?: boolean
  isSingleViewFillCanvas?: boolean
  customLayout?: CustomLayoutTile[] | null

  // UI
  isColorbarVisible?: boolean
  /** One bar per signed map, not two (default: false) */
  isColorbarDiverging?: boolean
  isOrientCubeVisible?: boolean
  isOrientationTextVisible?: boolean
  orientationTextPosition?: OrientationTextPosition
  is3DCrosshairVisible?: boolean
  isGraphVisible?: boolean
  isRulerVisible?: boolean
  isCrossLinesVisible?: boolean
  isLegendVisible?: boolean
  isMeasureUnitsVisible?: boolean
  isThumbnailVisible?: boolean
  thumbnailUrl?: string
  placeholderText?: string
  crosshairColor?: number[]
  crosshairColorPerAxis?: number[][]
  crosshairGap?: number
  /**
   * Crosshair thickness in canvas pixels, on 2D slice tiles, on the 3D render
   * tile and on mosaic cross-lines alike. It is a screen weight, so it holds
   * steady as you zoom and does not depend on the volume's field of view. 0
   * hides the crosshair.
   */
  crosshairWidth?: number
  sliceCompassSize?: number
  fontColor?: number[]
  fontScale?: number
  fontMinSize?: number
  selectionBoxColor?: number[]
  measureLineColor?: number[]
  measureTextColor?: number[]
  rulerWidth?: number
  rulerTickWidth?: number
  rulerTickLength?: number
  rulerTickGap?: number
  rulerLabelStyle?: RulerLabelStyle
  rulerFontSize?: number
  rulerUnits?: RulerUnits
  /** Place the 4D or signal graph on the right (default) or in the multiplanar render tile. */
  graphPosition?: 'right' | 'multiplanar'
  graphNormalizeValues?: boolean
  graphIsRangeCalMinMax?: boolean
  graphShowVolumeTimecourse?: boolean
  graphLineWidth?: number
  graphLineAlpha?: number
  graphAutoResetView?: boolean

  // Volume (prefixed)
  volumeIllumination?: number
  volumeOutlineWidth?: number
  /** 2D checkerboard of base and overlay, square size in mm (default 0, off) */
  volumeCheckerboardSize?: number
  /** Trade the checkerboard squares of base and overlay (default false) */
  volumeIsCheckerboardSwapped?: boolean
  volumeAlphaShader?: number
  volumeIsBackgroundMasking?: boolean
  volumeIsAlphaClipDark?: boolean
  /** Honour the background volume's colormap alpha on 2D slices (default false) */
  volumeIsColormapAlphaOn2D?: boolean
  /** Blend volumes[0] with the overlays as an equal channel (default false). See VolumeRenderConfig.isChannelStack. */
  volumeIsChannelStack?: boolean
  volumeIsNearestInterpolation?: boolean
  volumeIsV1SliceShader?: boolean
  volumeOverlayAlphaBlend?: OVERLAY_ALPHA_BLEND
  volumeOverlayColorBlend?: OVERLAY_COLOR_BLEND
  /** Matcap image for the 3D render: a URL, or a name from `matcaps` (case-insensitive). An unknown name falls back to the first matcap with a warning. */
  volumeMatcap?: string
  volumePaqdUniforms?: [number, number, number, number]
  volumeTransmittanceCutoff?: number
  /** VOLUME_RENDER_MODE.COMPOSITE (default) | MAXIMUM | SLICES | CINEMATIC */
  volumeRenderMode?: number
  /** Layer-gradient stencil for the overlay/drawing passes. LAYER_GRADIENT_MODE.CENTRAL (default) | BLOB | SOBEL8. See VolumeRenderConfig.layerGradientMode. */
  volumeLayerGradientMode?: number
  /** How strongly depth hides overlays, atlases and the drawing in the 3D render, [0, 1]. Default 1. See VolumeRenderConfig.layerDepthFade. */
  volumeLayerDepthFade?: number
  /** Samples per voxel along the ray in the 3D render, [1, 4]. See VolumeRenderConfig.sampleRate. */
  volumeSampleRate?: number
  /** Tricubic B-spline reconstruction in the 3D ray-march. See VolumeRenderConfig.isCubicInterpolation. */
  volumeIsCubicInterpolation?: boolean
  /** Step-size opacity correction for the 3D overlay pass. See VolumeRenderConfig.isOverlayOpacityCorrected. */
  volumeIsOverlayOpacityCorrected?: boolean
  /** Per-level brightness compensation for coarse multi-LOD bricks, [0, 0.2]; 0 disables. See VolumeRenderConfig.lodBrightnessCompensation. */
  volumeLodBrightnessCompensation?: number
  /** Per-level opacity compensation for coarse multi-LOD bricks in the 3D ray-march, [0, 1]; 0 disables (default). See VolumeRenderConfig.lodOpacityCompensation. */
  volumeLodOpacityCompensation?: number
  /** Scale of the background's step-size opacity correction in the 3D render, [0, 1]; below 1 brightens dark high-resolution surfaces. See VolumeRenderConfig.opacityCorrection. */
  volumeOpacityCorrection?: number
  /** Gradient-magnitude opacity modulation for the background 3D ray-march, [0, 1]; 0 disables (default). See VolumeRenderConfig.gradientOpacity. */
  volumeGradientOpacity?: number
  /** Silhouette (Fresnel rim) enhancement for the background 3D ray-march, [0, 1]; 0 disables (default). See VolumeRenderConfig.silhouette. */
  volumeSilhouette?: number
  /** Cinematic render settings, merged over the defaults. See CinematicOptions. */
  volumeCinematic?: Partial<CinematicOptions>

  // Mesh (prefixed)
  meshXRay?: number
  meshThicknessOn2D?: number
  meshCrosscutWidth?: number

  // Draw (prefixed)
  drawIsEnabled?: boolean
  drawPenValue?: number
  drawPenSize?: number
  drawIsFillOverwriting?: boolean
  drawOpacity?: number
  drawRimOpacity?: number
  drawRimWidth?: number
  drawColormap?: string

  // Interaction
  primaryDragMode?: number
  secondaryDragMode?: number
  middleDragMode?: number
  isSnapToVoxelCenters?: boolean
  isYoked3DTo2DZoom?: boolean
  /** Anchor for the 2D wheel zoom. Default 'crosshair'. See InteractionConfig.wheelZoomAnchor. */
  wheelZoomAnchor?: WheelZoomAnchor
  /** What gestures on a 3D render tile move. Default 'match'. See RenderDragMode. */
  renderDragMode?: RenderDragMode
  isViewModeHotKeyEnabled?: boolean
  /** Step through 4D frames with the left and right arrows. Default false. */
  isFrameHotKeyEnabled?: boolean
  /** Clip-plane (A, C) and crosshair or rotation (H/J/K/L, Ctrl+U/D) keys. Default false. */
  isKeyboardShortcutEnabled?: boolean
  isPanFollowingCrosshair?: boolean
  /** Windowing drag gain. See InteractionConfig.windowingStep. */
  windowingStep?: [number, number]
  /** See InteractionConfig.isWindowingUpperBoundOnly. */
  isWindowingUpperBoundOnly?: boolean
  isLegendToggleEnabled?: boolean

  // Annotation (prefixed)
  annotationIsEnabled?: boolean
  annotationActiveLabel?: number
  annotationActiveGroup?: string
  annotationBrushRadius?: number
  /** See AnnotationConfig.isClickToPlace. Default false. */
  annotationIsClickToPlace?: boolean
  /** See AnnotationConfig.isDrawnFromCenter. Default false. */
  annotationIsDrawnFromCenter?: boolean
  /** See AnnotationConfig.isHandleGrab. Default false. */
  annotationIsHandleGrab?: boolean
  /** See AnnotationConfig.pressMode. Default 'auto'. */
  annotationPressMode?: AnnotationPressMode
  /** See AnnotationConfig.mergedGroups. Default null (every group). */
  annotationMergedGroups?: string[] | null
  /** See AnnotationConfig.isAreaGeometric. Default false. */
  annotationAreaIsGeometric?: boolean
  annotationIsErasing?: boolean
  annotationIsVisibleIn3D?: boolean
  annotationStyle?: AnnotationStyle
  annotationTool?: AnnotationTool
}

// ============================================================
// Drag / Measurement Types
// ============================================================

export type DragReleaseInfo = {
  /** `PointerEvent.button` of the press: 0 left, 1 middle, 2 right. */
  button: number
  tileIdx: number
  axCorSag: number
  mmLength: number
  voxStart: [number, number, number]
  voxEnd: [number, number, number]
  mmStart: [number, number, number]
  mmEnd: [number, number, number]
}

export type DragOverlay = {
  rect?: { ltwh: [number, number, number, number]; color: number[] }
}

/**
 * A flat convex polygon outlined in world space, e.g. the field of view of an
 * NVSlide pane on the volume it was cut from. Drawn as a frame in the 3D
 * render. On a 2D slice it lies in (within half the largest voxel size) it
 * draws whole, on a slice that cuts it as the crossing segment, and on a
 * slice it misses not at all; clipped to the tile.
 */
export type PlaneOutline = {
  /** Three or more corners in world mm, in order around the polygon. */
  cornersMM: [number, number, number][]
  /** RGBA 0..1. Default: the crosshair colour. */
  color?: number[]
  /** Line width in canvas pixels on 2D slices. Default 2. */
  width?: number
  /** False draws it on the 3D render only, not on 2D slices. Default true. */
  isSliceVisible?: boolean
}

/**
 * Transient world-space axis-aligned bounding box drawn as 12 edges on the 3D
 * render tile(s) — e.g. to outline a focused subvolume. `min`/`max` are in the
 * same world-mm space as the scene extents, and both are corner positions the
 * edges pass through (`max` is inclusive, unlike the half-open common-grid
 * `MultiLodBounds`, which is voxel-indexed). Controller-owned, not serialized.
 */
export type FocusBox = {
  min: [number, number, number]
  max: [number, number, number]
  color: number[]
  thickness: number
}

// ============================================================
// Load / Update Option Types
// ============================================================

/** An intensity histogram ({@link NiiVue.volumeHistogram}). */
export interface VolumeHistogram {
  /** Voxels per bin; bin i spans `min + i * (max - min) / bins`, the last includes max. */
  counts: Uint32Array
  /** Finite calibrated range counted. */
  min: number
  max: number
  /** Finite voxels counted (zeros included). */
  voxels: number
  /**
   * What was counted: 'volume' the whole frame in memory; 'level' a streamed
   * volume's coarsest pyramid level; 'sample' a centred crop of that level.
   */
  coverage: 'volume' | 'level' | 'sample'
  /** Pyramid level counted ('level' and 'sample'). */
  level?: number
  /** Time point counted. */
  frame: number
  /** Changes whenever the counted data does; equal generations, equal counts. */
  generation: string
}

/**
 * Where a lazy or streamed volume's data lives, as JSON a document can keep
 * (see {@link VolumeFrameSource.descriptor}). Never functions, tokens or signed
 * URLs: documents save `url` without its query, fragment or user info, and drop
 * params whose names look like credentials. The host reopens it, with its own
 * credentials, through `loadDocument`'s `resolveSource`.
 */
export interface VolumeSourceDescriptor {
  /** Which opener the host resolves it with, e.g. 'ome-zarr'. */
  kind: string
  /** Where the data lives. */
  url: string
  /** Opener arguments (level, channel, ...). */
  params?: Record<string, string | number | boolean | null>
  /** Source structure generation when saved; a restore warns when it moved. */
  revision?: string
}

/**
 * A time axis fetched one frame at a time (e.g. a lazily loaded OME-Zarr
 * store). The volume stays a single-frame image (`nFrame4D` 1, `frame4D` 0)
 * whose `img` holds frame `frame`; `setFrame4D` / `getFrame4D` address frames
 * through the source. Runtime only: documents save the shown frame's voxels.
 */
export interface VolumeFrameSource {
  /** Frames available. */
  readonly count: number
  /** The frame `img` holds. Set by NiiVue when a switch commits. */
  frame: number
  /** Volumes whose sources share a group switch frames together. */
  readonly group: object
  /** Fetch frame `frame`: `nVox3D` values in the volume's datatype. */
  load(frame: number, signal: AbortSignal): Promise<ArrayLike<number>>
  /**
   * Streamed volumes (no `img`): show the frame `load` prepared, in place of
   * `img.set`. Synchronous and must not throw: NiiVue calls it for every
   * group member in one step once all have loaded, between GPU update
   * passes, then runs one GPU update for the group.
   */
  commit?(frame: number, volume: NVImage): void
  /**
   * Stop background work started for this volume, such as frame prefetch.
   * NiiVue calls it when the volume leaves the viewer. Cancel only: the source
   * may still back a volume in another viewer and must stay loadable.
   */
  cancel?(): void
  /** Saved in documents so `loadDocument` can reattach the source. */
  readonly descriptor?: VolumeSourceDescriptor
  /** Structure generation (a metadata hash), as `ChunkedVolumeSource.revision`. */
  readonly revision?: string
}

/**
 * Options for loading a volume from a URL or File.
 * Supports any NVImage display properties as optional overrides.
 */
export type ImageFromUrlOptions = {
  /** URL or File pointing to the volume */
  url: string | File
  /**
   * URL or File for detached image data (e.g., AFNI .HEAD/.BRIK). Optional for
   * an AFNI `.HEAD` or NIfTI `.hdr` URL: when omitted, the `.BRIK` or `.img`
   * (or its `.gz`) beside it is used, whichever exists first.
   */
  urlImageData?: string | File
  /** Display name. Its extension selects the reader when the URL has no known volume suffix. */
  name?: string
  /**
   * Colormap name. A continuous colormap maps calMin..calMax onto a ramp; a
   * label colormap (one with a `labels` array) colours each integer ID and
   * ignores the display window. Default 'Gray', or for a NIFTI_INTENT_LABEL
   * volume 'freesurfer' (a FreeSurfer segmentation) or the generated 'Random'
   * label palette.
   */
  colormap?: string
  /** Colormap for negative intensities */
  colormapNegative?: string
  /** Reverse the colormap (and the negative colormap, when set). Default: false */
  isColormapInverted?: boolean
  /** Outline width for a label/atlas volume, in its own voxels (default 0 = filled) */
  atlasOutline?: number
  /** Overlay: keep the colormap's per-entry alpha (default: false = opaque) */
  isColormapAlphaKept?: boolean
  /** Label values of a label/atlas volume to hide (default: none) */
  hiddenLabels?: number[]
  /** Label IDs to highlight; the others draw at a quarter alpha (default: none) */
  selectedLabels?: number[]
  /** Minimum intensity for negative color mapping (default: NaN = symmetric) */
  calMinNeg?: number
  /** Maximum intensity for negative color mapping (default: NaN = symmetric) */
  calMaxNeg?: number
  /** Colormap type (`COLORMAP_TYPE`): 0=min-to-max, 1=zero-to-max (transparent below), 2=zero-to-max (translucent below). Default: 0. */
  colormapType?: number
  /** Stored but not drawn: only mesh layers can clamp values below calMin. Default: true. */
  isTransparentBelowCalMin?: boolean
  /**
   * Maximum number of 4D frames to load (default: Infinity = load all). NIfTI,
   * MGH/MGZ and AFNI, compressed or not, from a URL or local `File`, read only
   * the header + first N frames (other formats, CIFTI, and an AFNI BRIK
   * that is neither gzipped nor raw of known size, load whole, then truncate).
   * Without it, a 4D volume the browser cannot allocate whole is cut to the
   * frames that fit in 1.9 GB. Remaining frames can be loaded later
   * via `loadDeferred4DVolumes()`, memory permitting.
   */
  limitFrames4D?: number
  /**
   * Show the first frame of a 4D NIfTI file and fetch the others when
   * `setFrame4D` asks for them, so a series can be larger than memory. It has a
   * `frameSource`, so there is no graph over time, and a document saves only
   * the frame shown. From a URL this uses HTTP Range requests. A gzip file is
   * read up to the furthest frame shown so far, unless `urlIndex` is given.
   * Other images load whole, as do 64-bit integers. Takes precedence over
   * `limitFrames4D`. Default: false.
   */
  isLazy4D?: boolean
  /**
   * With `isLazy4D`: the `.gzidx` index of a gzip file, from `pingz --index` or
   * the Python package indexed_gzip, to go straight to any frame.
   */
  urlIndex?: string | File
  /**
   * Fetches `url` and `urlImageData` in place of the load worker, for a host
   * that must add credentials or whose workers cannot reach the network. It
   * runs on the main thread (pass the page's `fetch` for just that). Decoding
   * stays in the worker, and the whole file is downloaded, even with
   * `limitFrames4D`; with `isLazy4D` neither applies, and it must pass on the
   * headers it is given. Not saved in a document. `loadImage` and `addImage`
   * take it for volumes only.
   */
  fetchImpl?: typeof fetch
  /** Volume opacity 0-1 (default: 1) */
  opacity?: number
  /** Whether the volume is drawn (default: true). Hidden volumes keep their
   * opacity; `setVolume(i, { visible: false })` is the hide toggle. */
  visible?: boolean
  /**
   * Minimum intensity for color mapping. Unset: a CT colormap's window, else
   * the image's default. NaN (or null) asks for the image's default.
   */
  calMin?: number
  /**
   * Maximum intensity for color mapping. Unset: a CT colormap's window, else
   * the image's default. NaN (or null) asks for the image's default.
   */
  calMax?: number
  /** Alpha modulation amount */
  modulateAlpha?: number
  /** Whether to show colorbar for this volume (default: true); a hidden or
   * opacity-0 volume shows none either way. */
  isColorbarVisible?: boolean
  /** Whether this volume's labels join the legend (default: true) */
  isLegendVisible?: boolean
  /**
   * 2D slice sampling: true = nearest-neighbour, false = linear. Unset (the
   * default) picks nearest for categorical data (NIFTI_INTENT_LABEL or a label
   * colormap) and linear otherwise. The same choice applies when an overlay is
   * resliced onto the background grid, except that RGB overlays and those with
   * a label colormap are always nearest there. The 3D render always samples
   * linearly. The scene-wide `volumeIsNearestInterpolation` forces nearest for
   * every volume.
   */
  isNearestInterpolation?: boolean
  /**
   * The image has no anatomical orientation: as the background it shows no
   * orientation letters, compass or cube. Unset: as the file's reader says.
   */
  isOrientationUnknown?: boolean
  /** Fetch frames on demand through this source (see {@link VolumeFrameSource}). */
  frameSource?: VolumeFrameSource
}

/**
 * Options for loading a scalar overlay layer onto a mesh.
 */
export type MeshLayerFromUrlOptions = {
  /**
   * URL or File pointing to the layer data. A list is FreeSurfer `.label`
   * files bound into one label layer, like `mris_label2annot`.
   */
  url: string | File | (string | File)[]
  /** Display name. Its extension selects the reader when the URL has no known one. */
  name?: string
  /** Colormap name (default: 'warm') */
  colormap?: string
  /** Colormap for negative intensities (set to enable negative colormap) */
  colormapNegative?: string
  /** Minimum intensity for color mapping */
  calMin?: number
  /** Maximum intensity for color mapping */
  calMax?: number
  /** Negative colormap threshold (absolute value used; defaults to calMin) */
  calMinNeg?: number
  /** Negative colormap maximum (absolute value used; defaults to calMax) */
  calMaxNeg?: number
  /** Layer opacity 0-1 (default: 0.5) */
  opacity?: number
  /** Whether to show colorbar for this layer (default: true) */
  isColorbarVisible?: boolean
  /** Whether colormap lookup should be inverted */
  isColormapInverted?: boolean
  /** Colormap type: 0=min-to-max, 1=zero-to-max (transparent below), 2=zero-to-max (translucent below). Default: 1. */
  colormapType?: number
  /** Whether values below calMin are transparent (true) or clamped to min color (false). Only affects MIN_TO_MAX. Default: true. */
  isTransparentBelowCalMin?: boolean
  /** Whether values beyond calMax (or calMaxNeg) are transparent (true) or clamped to the last color (false). Ignored by label layers. Default: false. */
  isTransparentAboveCalMax?: boolean
  /** Whether a value of exactly 0 is transparent, whatever the window. Ignored by label layers. Default: false. */
  isZeroTransparent?: boolean
  /** Whether to use additive blending */
  isAdditiveBlend?: boolean
  /** Outline width */
  outlineWidth?: number
  /** Remove hidden labels' triangles (see {@link NVMeshLayer.isHiddenLabelCulled}). Default: true (false for `.label`). */
  isHiddenLabelCulled?: boolean
}

/** A unit of length a file's coordinates can be in. */
export type LengthUnit = 'um' | 'mm' | 'm'

/**
 * Options for loading a mesh from a URL or File.
 */
export type MeshFromUrlOptions = {
  /** URL or File pointing to the mesh */
  url: string | File
  /** Display name. Its extension selects the reader when the URL has no known one. */
  name?: string
  /** Mesh opacity 0-1 (default: 1) */
  opacity?: number
  /** RGBA color in 0-1 range (default: [1,1,1,1]) */
  color?: [number, number, number, number]
  /** @deprecated Use `color` instead. RGBA color in 0-255 range (converted internally). */
  rgba255?: [number, number, number, number]
  /** Whether to show colorbar (default: true) */
  isColorbarVisible?: boolean
  /** Whether this mesh's labels join the legend (default: true) */
  isLegendVisible?: boolean
  /** Shader type (default: 'phong'). Used for the 3D render view and, unless
   * `sliceShaderType` is set, for 2D slice views too. */
  shaderType?: string
  /** Shader type for 2D slice views. Default '' yokes slices to `shaderType`;
   * set it to use a different shader on slices (e.g. 'crosscut') than in the
   * 3D render view. */
  sliceShaderType?: string
  /** Brightness of the unlit side for the phong and flat shaders, 0 or more
   * (default 0.35). Unset keeps the default. */
  ambient?: number
  /** Highlight (reflectance) strength for the phong and flat shaders, 0 or
   * more (default 0.2); 0 is a matte surface. */
  specular?: number
  /** Highlight tightness for the phong and flat shaders, above 0 (default 10);
   * larger values give a smaller, sharper highlight. */
  shininess?: number
  /** Whether mesh is visible (default: true) */
  visible?: boolean
  /**
   * Unit of the file's coordinates, which mesh formats do not state (default
   * 'mm'). They are converted to mm; `saveMesh` writes this unit again.
   */
  spatialUnit?: LengthUnit
  /** Structure for matching CIFTI layers (e.g. CortexLeft) when the file states none */
  anatomicalStructurePrimary?: string
  /** Scalar overlay layers to load onto this mesh */
  layers?: MeshLayerFromUrlOptions[]
  /** Tract tessellation options (only used for tract file formats) */
  tractOptions?: Partial<NVTractOptions>
  /** Connectome extrusion options (only used for connectome file formats) */
  connectomeOptions?: Partial<NVConnectomeOptions>
}

/**
 * Display properties for updating a loaded volume.
 * Same shape as ImageFromUrlOptions minus load-only fields, plus frame4D.
 */
export type VolumeUpdate = Omit<
  ImageFromUrlOptions,
  | 'url'
  | 'urlImageData'
  | 'limitFrames4D'
  | 'isLazy4D'
  | 'urlIndex'
  | 'fetchImpl'
  | 'frameSource'
> & {
  /** Set the current 4D frame index (0-based, clamped to valid range) */
  frame4D?: number
}

/**
 * Display properties for updating a loaded mesh.
 * Same shape as MeshFromUrlOptions minus load-only fields.
 */
export type MeshUpdate = Omit<MeshFromUrlOptions, 'url'>

// ============================================================
// Animation Types
// ============================================================

/** A loaded volume's properties that {@link AnimationTarget} can move. */
export interface VolumeAnimationTarget {
  calMin?: number
  calMax?: number
  /** Layer opacity, 0 to 1. */
  opacity?: number
  /** 4D frame index; moves through the frames in between, in order. */
  frame4D?: number
}

/** A loaded mesh's properties that {@link AnimationTarget} can move. */
export interface MeshAnimationTarget {
  /** Mesh opacity, 0 to 1. */
  opacity?: number
}

/**
 * The state `animateTo` moves the scene to. Every field is optional and
 * anything left out stays where it is. Volumes, meshes and clip planes are
 * keyed by index, so the target is plain JSON.
 */
export interface AnimationTarget {
  /** 3D camera azimuth in degrees. */
  azimuth?: number
  /** 3D camera elevation in degrees. */
  elevation?: number
  /** 3D zoom. */
  scaleMultiplier?: number
  /** 3D render pan. */
  renderPan?: [number, number]
  /** 2D pan and zoom: x, y, z in mm and the zoom factor. */
  pan2Dxyzmm?: [number, number, number, number]
  /** Crosshair position in world millimetres. */
  crosshairMM?: [number, number, number]
  /** Clip planes by index, each as [depth, azimuth, elevation]. */
  clipPlanes?: Record<number, [number, number, number]>
  /** Volumes by index. */
  volumes?: Record<number, VolumeAnimationTarget>
  /** Meshes by index. */
  meshes?: Record<number, MeshAnimationTarget>
}

/** The pace of a transition: cubic ease in, out, both, or none. */
export type AnimationEasing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'

/** How `animateTo` runs a transition. */
export interface AnimationOptions {
  /** Length in milliseconds. Default 500; 0 jumps straight to the target. */
  duration?: number
  /** Default `'easeInOut'`. A function maps elapsed 0..1 to progress 0..1. */
  easing?: AnimationEasing | ((t: number) => number)
  /**
   * `'shortest'` (default) turns an angle the short way round, so 350 to 10
   * moves 20 degrees. `'literal'` interpolates the numbers as given, so 0 to
   * 360 is a full turn.
   */
  angles?: 'shortest' | 'literal'
  /** Stop when the user presses on or scrolls the canvas. Default true. */
  interruptOnInput?: boolean
}

/**
 * Why a transition ended. `'stalled'` means the page stopped drawing frames
 * (a hidden tab, say), so the scene jumped to the target instead. `'failed'`
 * means a setter threw or rejected while writing the target, so the scene
 * may not be on it; `AnimationResult.failed` names what did not land.
 */
export type AnimationEndReason =
  | 'finished'
  | 'stalled'
  | 'failed'
  | 'superseded'
  | 'input'
  | 'stopped'
  | 'destroyed'

/** What `animateTo` resolves with. */
export interface AnimationResult {
  /** True when the scene reached the target. */
  completed: boolean
  reason: AnimationEndReason
  /** Milliseconds from the start to the end. */
  elapsedMs: number
  /** With `'failed'`: the parts whose target write failed, as `'azimuth'`, `'volumes[1]'`. */
  failed?: string[]
}

// ============================================================
// Location / Callback Types
// ============================================================

export type NiiVueLocationValue = {
  name: string
  value: number
  id: string
  mm: number[]
  vox: number[]
  /** Label name for atlas/parcellation volumes (when colormapLabel is set) */
  label?: string
  /**
   * True when `value` is approximate: a streamed volume with no decoded brick
   * there reads its coarse floor (the string marks it with a leading ~).
   */
  approximate?: boolean
}

/** A volume at a point, from `sampleVolumes`. */
export type NiiVueVolumeSample = {
  /** Index in `nv.volumes`: 0 is the base. */
  index: number
  id: string
  name: string
  /** The 4D frame shown, from 0. */
  frame: number
  /** The nearest voxel of this volume's own grid, in RAS order; can lie outside it. */
  vox: [number, number, number]
  /**
   * Calibrated intensity (luminance for colour, so not meaningful for a PAQD
   * atlas: read `label`); null outside the grid, not in memory or not finite.
   */
  value: number | null
  /** The region's name, for an atlas with a label table. */
  label?: string
  /** Set when the point is outside this volume's grid. */
  outside?: true
  /** Set when `value` comes from a coarser level of a streamed volume. */
  approximate?: true
}

/** The vertex of a triangulated mesh nearest a point, from `sampleMeshes`. */
export type NiiVueMeshSample = {
  /** Index in `nv.meshes`. */
  index: number
  name?: string
  vertex: number
  /** Where the vertex is, in world mm. */
  position: [number, number, number]
  /** Straight-line distance from the point to the vertex, however far. */
  distanceMM: number
  /** Each layer's stored value there, before thresholds and colours. */
  layers: {
    index: number
    name?: string
    /** The layer's frame shown, from 0. */
    frame: number
    value: number | null
    /** The region's name, for a layer with a label table. */
    label?: string
  }[]
}

export type NiiVueLocation = {
  /** World position in mm; `string` shows it in the background's own unit. */
  mm: number[]
  /** The unit of `mm`: always 'mm'. */
  unit: string
  axCorSag: number
  vox: number[]
  frac: number[]
  xy: [number, number]
  values: NiiVueLocationValue[]
  /** The slide plane under the crosshair (projected onto it); absent off the plane. */
  slide?: NiiVueLocationSlide
  string: string
}

/** Slide-plane samples at a base (level-0) pixel, from the tile cache. */
export type NiiVueLocationSlide = {
  id: string
  name: string
  x: number
  y: number
  /** One per channel; `value` null when missing (see `NVSlideSample.missing`). */
  samples: NVSlideSample[]
}

export type NVFontData = {
  metrics: FontMetrics
  atlasUrl: string
}

export type SaveVolumeOptions = {
  /** Name of the output file (e.g. 'myimage.nii.gz'). If empty, returns data only. */
  filename?: string
  /** Whether to save the drawing layer instead of the volume */
  isSaveDrawing?: boolean
  /** Which volume layer to save (0 = background) */
  volumeByIndex?: number
}

// ============================================================
// Vector Annotations
// ============================================================

export type AnnotationPressMode = 'auto' | 'add' | 'edit'

export type AnnotationTool =
  | 'freehand'
  | 'ellipse'
  | 'rectangle'
  | 'line'
  | 'arrow'
  | 'measureEllipse'
  | 'measureRect'
  | 'measureLine'
  | 'circle'
  | 'measureCircle'
  // Multi-click closed contours (Catmull-Rom spline through control points).
  | 'spline'
  | 'measureSpline'
  // Click to place anchors, drag to pull their handles: a closed cubic Bézier.
  | 'bezier'
  // Multi-click edge-snapping contours (intelligent scissors / live wire).
  | 'livewire'
  | 'measureLivewire'
  // Two perpendicular measured axes (RECIST-style long + short diameters).
  | 'bidirectional'
  | 'measureBidirectional'
  // A single click: the base volume's value at that voxel (OHIF's Probe).
  | 'measurePoint'
  // Three clicks (p0, vertex, p1): the angle at the vertex (OHIF's Angle).
  | 'measureAngle'
  // Four clicks, two lines: the acute angle between them (OHIF's CobbAngle).
  | 'measureCobbAngle'
  // A single click: a text box (VectorAnnotation.text) anchored at its left middle.
  | 'text'

export type AnnotationStats = {
  area: number
  min: number
  mean: number
  max: number
  stdDev: number
  length?: number
  /** Short-axis length for a bidirectional measurement (long axis in length). */
  shortLength?: number
  /** measurePoint: the voxel's value (also min/mean/max). */
  value?: number
  /** measureAngle / measureCobbAngle: degrees. */
  angle?: number
}

export type AnnotationPoint = { x: number; y: number }

export type AnnotationStyle = {
  fillColor: [number, number, number, number]
  strokeColor: [number, number, number, number]
  /** CSS pixels on screen; in line outlines and SVG mm, less for voxels of 0.1 mm or under. */
  strokeWidth: number
}

export type PolygonWithHoles = {
  outer: AnnotationPoint[]
  holes: AnnotationPoint[][]
}

export type VectorAnnotation = {
  id: string
  label: number
  group: string
  sliceType: number
  slicePosition: number
  anchorMM?: [number, number, number]
  polygons: PolygonWithHoles[]
  style: AnnotationStyle
  /**
   * Measured when drawn, resized or erased, on the 4D frame displayed then:
   * not refreshed by setFrame4D.
   */
  stats?: AnnotationStats
  /** Optional user-entered free-text label shown with the annotation. */
  text?: string
  /** Label size, times the default (rulerFontSize); a 'text' annotation's text size. */
  textScale?: number
  shape?: {
    type: AnnotationTool
    start: AnnotationPoint
    end: AnnotationPoint
    width?: number
    /** Second line: a bidirectional's short axis; an angle's second arm
     * (measureAngle: start2 = end = vertex). */
    start2?: AnnotationPoint
    end2?: AnnotationPoint
    /** A bezier's anchors and handles, in drawing order (closed). */
    nodes?: BezierNode[]
  }
}

/** One anchor of a closed cubic Bézier path, with its two handles (slice-2D). */
export type BezierNode = {
  anchor: AnnotationPoint
  in: AnnotationPoint
  out: AnnotationPoint
}

/**
 * A host's calibration of annotation labels (NVControlBase.annotationCalibration):
 * label lengths (mm) times `scale` in `lengthUnit`, areas times scale² in `areaUnit`.
 */
export type AnnotationCalibration = {
  scale: number
  lengthUnit: string
  areaUnit: string
}

/**
 * A vector annotation projected to the current frame's canvas pixels, exposed so
 * an external overlay (a @niivue/uikit shape renderer drawn through the overlay
 * hook) can draw the shape + its stats label in screen space with its own
 * renderer. Recomputed every frame. See NVControlBase.annotationScreenShapes.
 */
export type AnnotationScreenShape = {
  id: string
  /**
   * The tile this copy is drawn in: an index into `nv.getScreenTiles()`. An
   * annotation shown in several tiles (mosaic, hero) has one shape per tile,
   * each with the annotation's `id`.
   */
  tileIndex?: number
  tool: AnnotationTool
  /** Outer boundary of the first polygon, projected to canvas px. */
  outer: AnnotationPoint[]
  /** Hole boundaries of the first polygon, projected to canvas px. */
  holes: AnnotationPoint[][]
  /**
   * Every polygon projected to canvas px; more than one after the eraser
   * splits an ROI. `polygons[0]` holds the same rings as `outer`/`holes`.
   */
  polygons: PolygonWithHoles[]
  /** Shape endpoints projected to canvas px (line/arrow path, ellipse bbox). */
  start?: AnnotationPoint
  end?: AnnotationPoint
  /** Second-axis endpoints projected to canvas px (bidirectional short axis). */
  start2?: AnnotationPoint
  end2?: AnnotationPoint
  /** True for area shapes (ellipse/rect/circle/freehand); false for line/arrow. */
  isClosed: boolean
  /**
   * Measured length in the label's unit (`unit`) for a single measured line
   * (`measureLine`), so an external overlay can render it as a graduated ruler
   * rather than a plain line. Absent for non-measure and multi-segment shapes.
   */
  length?: number
  /** Unit label of `length` (e.g. 'mm', 'um', 'm'); absent means mm. */
  unit?: string
  style: AnnotationStyle
  /**
   * Label text lines + canvas-px anchor + alignment. A closed shape's hangs
   * below its outline (anchor [0.5, 0]), fitted into its tile when drawn.
   */
  label?: {
    lines: string[]
    x: number
    y: number
    /** Horizontal placement of the text at (x, y); ignored when `anchor` is set. */
    align: 'left' | 'center'
    /** Text anchor [x, y], 0-1 of its box; overrides `align` when set. */
    anchor?: [number, number]
  }
  /** A text annotation's laid-out label: what draws it and, as its box, picks it. */
  textLabel?: TextLabelLayout
}

export type AnnotationConfig = {
  isEnabled: boolean
  activeLabel: number
  activeGroup: string
  brushRadius: number
  /**
   * Two-point shapes (line, measure, arrow, rect, ellipse, circle, bidirectional
   * axes) may also be placed click-move-click, as cornerstone's tools are: a
   * click (press and release in place) parks the start; the next press on the
   * same slice ends the shape where it is released; a drag still works. A
   * multi-click contour (spline, live wire) also closes on a click near its
   * first point.
   */
  isClickToPlace: boolean
  /**
   * Ellipse and circle tools draw from their centre, as OHIF/cornerstone:
   * an ellipse's second point is a corner of its box, a circle's a point on
   * its rim. Default false: both points are opposite box corners.
   */
  isDrawnFromCenter: boolean
  /**
   * A left press on a control point of any shown shape on a 2D slice drags it,
   * whatever the tool and even with annotation mode off, as cornerstone's
   * handles: no selecting click first (a bezier's tangent handles only once
   * selected, its anchors always). Default false: a shape is selected
   * first, and only in annotation mode.
   */
  isHandleGrab: boolean
  /**
   * What a left press on a 2D slice does with a shape tool. 'auto': a press on
   * a shape (or the selected shape's handle) selects or reshapes it, elsewhere
   * it draws. 'add': every press draws, so a new shape can start inside or
   * beside another. 'edit': a press selects or reshapes any shape, whatever the
   * tool, and never draws. Erasing (isErasing) is unaffected.
   */
  pressMode: AnnotationPressMode
  /**
   * The groups whose overlapping shapes merge (same label) and cut (other
   * labels): null, every group; [], none, so every annotation keeps its own
   * identity (a measurement host). Merging and cutting stay within the new
   * shape's group either way, so a host can merge its segment groups and leave
   * its measurements alone.
   */
  mergedGroups: string[] | null
  /**
   * Measured ROI `area` is the outline's own area (exact for rectangles,
   * ellipses and circles), as cornerstone reports it. Default false: the count
   * of voxels whose centres are inside times the voxel area, which steps in
   * whole voxels. Mean/min/max/SD always use those voxels.
   */
  isAreaGeometric: boolean
  isErasing: boolean
  isVisibleIn3D: boolean
  tool: AnnotationTool
  style: AnnotationStyle
}

// ============================================================
// Signal data (NVSignal) — non-spatial datasets shown as 2D plots
// ============================================================

/** Two species of signal: physiological time-series and MR spectroscopy. */
export type SignalKind = 'physio' | 'spectroscopy'

/**
 * BIDS-style sidecar metadata, parsed and normalized from a `.json` companion
 * (or, for MRS, a NIfTI header extension). All fields optional: a signal can
 * load without a sidecar and degrade to a sample-index x-axis.
 */
export type SignalSidecar = {
  // physio
  columns?: string[]
  /** Hz */
  samplingFrequency?: number
  /** seconds (BIDS StartTime, often negative for a pre-scan lead-in) */
  startTime?: number
  // spectroscopy (MRS)
  /** MHz; authoritative MRS field */
  spectrometerFrequency?: number
  /**
   * MHz; ppm fallback only. Present in most MR sidecars (incl. plain fMRI), so
   * it is NOT an MRS marker and never drives signal-vs-volume routing — used to
   * derive the ppm axis only after a file is already known to be spectroscopy.
   */
  imagingFrequency?: number
  resonantNucleus?: string
  /** seconds */
  dwellTime?: number
}

/** Real-valued, multi-column physiological time-series (e.g. cardiac, respiratory). */
export type NVSignalPhysioRaw = {
  kind: 'physio'
  /** one entry per column; non-numeric cells are stored as NaN (gaps) */
  columns: Float32Array[]
  columnLabels: string[]
  /** Hz; null means the x-axis is a plain sample index */
  samplingFrequency: number | null
  /** seconds */
  startTime: number
}

/** Complex MR spectroscopy free-induction-decay (FID). */
export type NVSignalSpectroscopyRaw = {
  kind: 'spectroscopy'
  /**
   * Complex FID with real/imag interleaved: [re0, im0, re1, im1, ...].
   * Length is `nPoints * nTransients * 2`. Points are contiguous within a
   * transient (NIfTI column-major: dim4 spectral varies faster than dim5+),
   * so the complex sample for transient `t`, point `p` is at index
   * `2 * (t * nPoints + p)`.
   */
  fid: Float32Array
  nPoints: number
  nTransients: number
  /** seconds (NIfTI pixDim[4], the spectral dwell time) */
  dwell: number
  /** MHz; null means only a Hz axis can be derived */
  spectrometerFreq: number | null
  /** resonant nucleus, e.g. '1H', '31P' */
  nucleus: string
}

/** Reader output: raw signal data before any display transform. */
export type NVSignalRaw = NVSignalPhysioRaw | NVSignalSpectroscopyRaw

/** A single plotted trace produced by a display transform. */
export type SignalSeries = {
  label: string
  /** dependent values */
  y: Float32Array
  /** independent-axis values, same length as `y`; null means index 0..n-1 */
  x: Float32Array | null
  /** optional RGBA [0..1] override; otherwise the graph assigns a palette color */
  color?: [number, number, number, number]
  /**
   * x-axis positions of this measure's BIDS event triggers — the numeric,
   * non-zero cells of its "<label>_trigger" column (e.g. `cardiac_trigger` for a
   * `cardiac` series). Drawn as a tick rug along the TOP of the plot. The plain
   * scanner volume "trigger" column is intentionally NOT used. Carried per
   * plotted series; absent when the signal has no matching "<label>_trigger".
   */
  triggers?: number[]
}

/** Independent-axis description shared by all series of a signal. */
export type SignalAxis = {
  label: string
  /** draw high-to-low (MR ppm convention) */
  reversed: boolean
  /** optional fixed window; null autoscales to the data */
  min: number | null
  max: number | null
}

/** How a transformed component of a complex spectrum is projected to a real trace. */
export type SignalSpectrumMode = 'real' | 'imag' | 'magnitude' | 'phase'

/**
 * A text label anchored to a position in a signal graph's data space (e.g. a
 * peak assignment on a spectrum). The label is mapped through the same axis
 * window as the data, so it pans/zooms with the graph and is hidden when its x
 * falls outside the visible window.
 */
export type SignalAnnotation = {
  /** label text (e.g. 'NAA') */
  text: string
  /** x position in axis data units (e.g. ppm for spectroscopy, seconds for physio) */
  x: number
  /**
   * y position in data units. The sentinels `-Infinity` and `+Infinity` are
   * shorthand for "bottom of plot" and "top of plot" respectively, so a label
   * can be pinned to an axis edge regardless of the autoscaled y-range.
   */
  y: number
  /** optional RGBA [0..1] color override; otherwise the graph font color is used */
  color?: [number, number, number, number]
}

/** A loaded signal instance held by the model. */
export type NVSignal = {
  id: string
  name: string
  url?: string
  kind: SignalKind
  /** raw, undisplayed data (FID or physio columns) */
  raw: NVSignalRaw
  /** current display state (drives the on-demand transform) */
  display: NVSignalDisplay
  /** id of an associated volume/mesh this signal is bound to (optional) */
  attachedToId?: string
  /**
   * When true (spectroscopy only), the spectrum is extracted live from the
   * crosshair voxel of the complex MRSI volume named by {@link attachedToId},
   * re-derived on every crosshair move. The signal's own `raw.fid` is then a
   * placeholder used only as a fallback / metadata template.
   */
  followsCrosshair?: boolean
  /** text labels anchored to positions in the graph's data space (optional) */
  annotations?: SignalAnnotation[]
}

/** User-controllable display state for a signal (drives the on-demand transform). */
export type NVSignalDisplay = {
  // spectroscopy
  average: boolean
  mode: SignalSpectrumMode
  /** [low, high] ppm window; null autoscales */
  ppmRange: [number, number] | null
  /** ppm reference offset; null uses the nucleus default */
  ppmRef: number | null
  useHz: boolean
  // FSL-MRS spectral processing (optional; absent/false/0 leaves the spectrum
  // unprocessed, preserving the svs.html baseline)
  /** halve the first FID point before the FFT (FSL-MRS calcSpectrum) */
  halveFirstPoint?: boolean
  /** exponential apodization / line-broadening in Hz (0 = none) */
  apodizeHz?: number
  /** 0th-order phase correction, degrees */
  phase0?: number
  /** 1st-order phase correction, milliseconds */
  phase1Ms?: number
  // physio
  /** indices of columns to show; null shows all */
  selectedColumns: number[] | null
  // shared
  /** Whether the graph draws its series legend */
  isLegendVisible: boolean
}
