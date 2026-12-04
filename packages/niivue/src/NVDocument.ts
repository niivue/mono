import { decode, encode } from 'cbor-x'
import * as NVCmaps from '@/cmap/NVCmaps'
import {
  assertCborFitsInput,
  assertDocumentFitsInput,
  copyDocumentBytes,
  isEmbeddedImageComplete,
} from '@/documentBounds'
import {
  type LegacyLabelLut,
  shownLabelColormap,
  upgradeColormaps,
} from '@/documentColormaps'
import {
  decodeDocumentJSON,
  encodeDocumentJSON,
  looksLikeJSON,
} from '@/documentJson'
import { upgradeLegendFlags } from '@/documentLegend'
import {
  isLinkableUrl,
  isTransientStreamedVolume,
  linkedUrl,
} from '@/documentLinkData'
import { matcapToName } from '@/documentMatcap'
import { selectUrlMeshLayers } from '@/documentMeshLayers'
import {
  fillGroup,
  fillModeFor,
  type SettingsFillPolicy,
  type SettingsSavePolicy,
  sparsifyGroup,
} from '@/documentSettings'
import { documentSource, type NVDocumentSource } from '@/documentSources'
import { urlVolumeOptions } from '@/documentVolumeOptions'
import { getDrawingBitmap } from '@/drawing/drawingManager'
import { encodeRLE } from '@/drawing/rle'
import { log } from '@/logger'
import * as NVMeshLayers from '@/mesh/layers'
import * as NVMesh from '@/mesh/NVMesh'
import * as NVConstants from '@/NVConstants'
import type NVModel from '@/NVModel'
import type {
  AnnotationConfig,
  ColorMap,
  DrawConfig,
  InteractionConfig,
  LayoutConfig,
  LUT,
  MeshKind,
  MeshRenderConfig,
  NIFTI1,
  NIFTI2,
  NVConnectomeData,
  NVConnectomeOptions,
  NVImage,
  NVMeshLayer,
  NVMesh as NVMeshModel,
  NVTractData,
  NVTractOptions,
  UIConfig,
  VectorAnnotation,
  VolumeRenderConfig,
  VolumeSourceDescriptor,
} from '@/NVTypes'
import {
  reconstructSignal,
  type SerializedSignal,
  serializeSignal,
} from '@/signal/persistence'
import type {
  NVChannel,
  NVSlideChannelBlend,
  NVSlideManifest,
} from '@/slide/NVSlide'
import type { SlideVectorShape } from '@/slide/slideVector'
import * as NVVolume from '@/volume/NVVolume'
import { uniqueVolumeId } from '@/volume/volumeIds'

// v8 added two independent optional, additive fields: the `signals` array
// (NVSignal persistence, incl. each signal's optional `annotations`) and the
// `slidePlane` object (registered NVSlide plane + its slide-space drawing).
// Both are optional and round-trip as absent on readers/writers that lack them
// (forward- and backward-compatible), so they share one version. Later additive
// optional volume fields (e.g. `modulationImage`, `id`) likewise did NOT bump
// the version. Bump only when adding a field that older code would misread.
//
// v9 made the settings groups (scene/layout/ui/volume/mesh/draw/interaction/
// annotation) SPARSE: a document omits any setting equal to its default. On load
// a specified setting always wins; an OMITTED setting is filled per the caller's
// fill policy (default: reset to its built-in default, so a document is a complete
// scene; 'current': keep the loading instance's value). A v8 loader would read an
// omitted scene field as `undefined`, so the version is bumped: an old reader
// rejects a v9 doc rather than corrupting state. v8 docs (all fields present) load
// unchanged. The numeric value lives in NVConstants (pure, importable by the
// legacy converter without pulling this Vite module graph).
//
// v10 dropped the per-volume compiled label LUT: a volume names its colormap
// (continuous or label) and `colormaps` embeds every runtime-registered
// colormap. `upgradeColormaps` converts older label LUTs and renames the
// `_`-prefixed drawing colormaps.
//
// v11: per-item `isLegendVisible` now works and defaults to true; signal
// `display.showLegend` is `isLegendVisible`. See `upgradeLegendFlags`.
const DOCUMENT_VERSION = NVConstants.NVD_DOCUMENT_VERSION

/**
 * Embedded volume data for self-contained documents.
 * Stores the complete NIFTI header and raw voxel data.
 */
type NVDocumentVolumeData = {
  hdr: NIFTI1 | NIFTI2
  img: Uint8Array
  datatypeCode: number
}

export type NVDocumentVolume = {
  url?: string
  name?: string
  /** The volume's id (unique within the scene). `modulationImage` and a
   * signal's `attachedToId` refer to it. Absent in older documents, where the
   * id is re-derived from `name`. */
  id?: string
  colormap?: string
  colormapNegative?: string
  isColormapInverted?: boolean
  isNearestInterpolation?: boolean
  atlasOutline?: number
  isColormapAlphaKept?: boolean
  /** Hidden label values; written only when non-empty. Additive, no version
   * bump: an older reader just shows every label. */
  hiddenLabels?: number[]
  /** Highlighted label IDs; written only when non-empty, like hiddenLabels. */
  selectedLabels?: number[]
  opacity?: number
  /** The explicit hide toggle (`setVolume(i, { visible: false })`); written
   * only when false, so documents without hidden volumes are unchanged. */
  visible?: boolean
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  colormapType?: number
  isTransparentBelowCalMin?: boolean
  modulateAlpha?: number
  modulationImage?: string
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
  frame4D?: number
  /**
   * Lazy or streamed source (no version bump: an older reader keeps the
   * embedded frame and skips a streamed entry, which has no url or data).
   */
  source?: NVDocumentSource
  /** Embedded volume data (when URL is not a valid remote URL) */
  data?: NVDocumentVolumeData
  /** v9 and earlier: compiled label LUT, converted on load by upgradeColormaps. */
  colormapLabel?: LegacyLabelLut
}

/**
 * Embedded mesh data for self-contained documents.
 * Stores positions, indices, and vertex colors.
 */
type NVDocumentMeshData = {
  positions: Uint8Array // Float32Array as bytes
  indices: Uint8Array // Uint32Array as bytes
  colors: Uint8Array // Uint32Array as bytes
  perVertexColors?: Uint8Array // Uint32Array as bytes (per-vertex colors from file, omitted for uniform-color meshes)
}

/**
 * Embedded tract source data for self-contained documents.
 * Stores streamline vertices, offsets, and scalar overlays.
 */
type NVDocumentTractData = {
  vertices: Uint8Array // Float32Array as bytes
  offsets: Uint8Array // Uint32Array as bytes
  dpv: Record<string, Uint8Array> // per-vertex Float32Arrays as bytes
  dps: Record<string, Uint8Array> // per-streamline Float32Arrays as bytes
  dpsInt32?: string[] // dps names stored as Int32Array bytes (absent = all Float32)
  groups: Record<string, Uint8Array> // group Uint32Arrays as bytes
  dpvMeta: Record<string, { globalMin: number; globalMax: number }>
  dpsMeta: Record<string, { globalMin: number; globalMax: number }>
}

/**
 * Serialized mesh layer (scalar overlay) for NVD documents.
 */
export type NVDocumentMeshLayer = {
  url?: string
  name?: string
  colormap?: string
  colormapNegative?: string
  calMin?: number
  calMax?: number
  calMinNeg?: number
  calMaxNeg?: number
  opacity?: number
  isColorbarVisible?: boolean
  isColormapInverted?: boolean
  colormapType?: number
  isTransparentBelowCalMin?: boolean
  isAdditiveBlend?: boolean
  nFrame4D?: number
  frame4D?: number
  outlineWidth?: number
  hiddenLabels?: number[]
  isHiddenLabelCulled?: boolean
  /** Embedded scalar data (Float32Array as bytes) */
  data?: Uint8Array
  /** Label colormap LUT for atlas/parcellation layers */
  colormapLabel?: {
    lut: Uint8Array
    min: number
    max: number
    labels?: string[]
  }
}

export type NVDocumentMesh = {
  url?: string
  name?: string
  opacity?: number
  /** The explicit hide toggle (`setMesh(i, { visible: false })`); written only
   * when false, so documents without hidden meshes are unchanged. */
  visible?: boolean
  shaderType?: string
  sliceShaderType?: string
  color?: [number, number, number, number]
  isColorbarVisible?: boolean
  isLegendVisible?: boolean
  /** Mesh species: 'mesh', 'tract', or 'connectome' (default: 'mesh') */
  kind?: MeshKind
  /** Tract source data (only for kind === 'tract') */
  tractData?: NVDocumentTractData
  /** Tract display/tessellation options (only for kind === 'tract') */
  tractOptions?: NVTractOptions
  /** Connectome source data (only for kind === 'connectome') */
  connectomeData?: NVConnectomeData
  /** Connectome display/extrusion options (only for kind === 'connectome') */
  connectomeOptions?: NVConnectomeOptions
  /** Embedded mesh data (when URL is not a valid remote URL) */
  data?: NVDocumentMeshData
  /** Scalar overlay layers */
  layers?: NVDocumentMeshLayer[]
}

/**
 * A registered NVSlide plane plus its slide-space drawing. The slide is stored
 * by manifest (data URLs + byte-range tile graph) so tiles refetch on load;
 * the annotation raster is RLE-compressed like the volume drawing. Tile bytes
 * are NOT embedded (a pyramid is far too large) — reconstruction refetches them,
 * so the manifest's data URLs must still be reachable. Custom tile sources
 * (DZI/TIFF/codec adapters) reconstruct geometry + drawing but need the app to
 * have re-registered their decoders for tiles to load.
 */
export type NVDocumentSlidePlane = {
  manifest: NVSlideManifest
  manifestUrl?: string
  /** The slide source, reopened through `loadDocument`'s `resolveSource` (`slide: true`). */
  source?: VolumeSourceDescriptor
  /** Column-major 4x4 slide base-pixel -> world mm. */
  pixelToWorld: number[]
  /** Pinned level (camera LOD off) or undefined for automatic LOD. */
  levelIndex?: number
  /** RLE-compressed slide-space drawing raster (label indices). */
  drawingRLE?: Uint8Array
  drawingWidth?: number
  drawingHeight?: number
  /** Vector annotations in slide base-pixel coordinates (v8+). */
  vectorShapes?: SlideVectorShape[]
  /** Channel state, when it differs from the manifest's defaults. */
  channels?: NVChannel[]
  /** Omitted when 'max'. */
  channelBlend?: NVSlideChannelBlend
  /** ICC colour management; omitted when on. */
  colorManagement?: false
}

export type NVDocumentData = {
  version: number
  created: string
  // Settings groups are SPARSE: a document omits any setting that equals its
  // default (v9+), so every field is optional. On load a specified setting wins;
  // an omitted setting is filled per the caller's fill policy (default: reset to
  // its built-in default; 'current': keep the instance's value). See
  // applyDocumentToModel. Older (v8-) documents embed every field, so they load
  // unchanged. The containers themselves are optional too: an absent settings
  // group reads as `{}` and an absent list (`clipPlanes`, `volumes`, `meshes`)
  // as `[]`. `serialize` always writes all of them.
  scene?: {
    azimuth?: number
    elevation?: number
    scaleMultiplier?: number
    gamma?: number
    crosshairPos?: [number, number, number]
    pan2Dxyzmm?: [number, number, number, number]
    backgroundColor?: [number, number, number, number]
    clipPlaneColor?: number[]
    isClipPlaneCutaway?: boolean
  }
  layout?: Partial<LayoutConfig>
  ui?: Partial<UIConfig>
  volume?: Partial<VolumeRenderConfig>
  mesh?: Partial<MeshRenderConfig>
  draw?: Partial<DrawConfig>
  interaction?: Partial<InteractionConfig>
  clipPlanes?: number[]
  /** RLE-compressed drawing bitmap (if a drawing was active) */
  drawingBitmapRLE?: Uint8Array
  /** Uncompressed length of drawing bitmap */
  drawingBitmapLength?: number
  volumes?: NVDocumentVolume[]
  meshes?: NVDocumentMesh[]
  signals?: SerializedSignal[]
  annotations?: VectorAnnotation[]
  annotationConfig?: Partial<AnnotationConfig>
  /** Registered slide plane + its slide-space drawing (v8+). */
  slidePlane?: NVDocumentSlidePlane
  /** v10: definitions of colormaps registered at runtime, by name. */
  colormaps?: Record<string, ColorMap>
  /** The app's own data (`nv.customData`): any JSON-serializable value. */
  customData?: unknown
}

/**
 * Convert a TypedArray to Uint8Array (as raw bytes).
 */
function typedArrayToBytes(arr: ArrayBufferView): Uint8Array {
  return new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)
}

/**
 * Extract only serializable properties from NIFTI header.
 * The nifti-reader-js header objects contain methods that CBOR can't serialize.
 */
function extractHeaderData(hdr: NIFTI1 | NIFTI2): NIFTI1 | NIFTI2 {
  return {
    littleEndian: hdr.littleEndian,
    dim_info: hdr.dim_info,
    dims: [...hdr.dims],
    pixDims: [...hdr.pixDims],
    intent_p1: hdr.intent_p1,
    intent_p2: hdr.intent_p2,
    intent_p3: hdr.intent_p3,
    intent_code: hdr.intent_code,
    datatypeCode: hdr.datatypeCode,
    numBitsPerVoxel: hdr.numBitsPerVoxel,
    slice_start: hdr.slice_start,
    vox_offset: hdr.vox_offset,
    scl_slope: hdr.scl_slope,
    scl_inter: hdr.scl_inter,
    slice_end: hdr.slice_end,
    slice_code: hdr.slice_code,
    xyzt_units: hdr.xyzt_units,
    cal_max: hdr.cal_max,
    cal_min: hdr.cal_min,
    slice_duration: hdr.slice_duration,
    toffset: hdr.toffset,
    description: hdr.description,
    aux_file: hdr.aux_file,
    qform_code: hdr.qform_code,
    sform_code: hdr.sform_code,
    quatern_b: hdr.quatern_b,
    quatern_c: hdr.quatern_c,
    quatern_d: hdr.quatern_d,
    qoffset_x: hdr.qoffset_x,
    qoffset_y: hdr.qoffset_y,
    qoffset_z: hdr.qoffset_z,
    affine: hdr.affine.map((row) => [...row]),
    intent_name: hdr.intent_name,
    magic: hdr.magic,
  }
}

/** Options for {@link serialize}. */
export interface SerializeOptions {
  /**
   * Which settings the document includes (sparse). Omitted -> omit any setting
   * equal to its default. See {@link SettingsSavePolicy}.
   */
  settings?: SettingsSavePolicy
  /**
   * Link (rather than embed) volume and mesh data. When true, a volume or mesh
   * that has a fetchable URL is serialized WITHOUT its bytes and the loader
   * refetches from the URL — a small, "linked" document. Entries with no
   * linkable URL (drag-dropped files, `blob:`/`data:` URLs) still embed their
   * data so the document always round-trips. Default false (self-contained).
   * A linked mesh keeps its layers' values embedded; tracts always embed.
   *
   * INVARIANT — a linked volume assumes the URL's content is immutable and still
   * matches the in-memory voxels. Linking keys off "has a fetchable URL," NOT off
   * "the bytes are unchanged," so if the volume was mutated in place after load
   * (`applyVolumeTransform`, `loadImgV1`, ...) OR the server content at the URL
   * changed, a linked save silently drops the edited/original bytes and reload
   * fetches whatever the URL now serves. Do not link a volume you have edited in
   * place — embed it (the default) instead. (Display state and the drawing bitmap
   * are serialized separately and survive; only the raw voxels can diverge.)
   * The same holds for a mesh whose geometry was edited in place
   * (`updateMeshPositions`).
   */
  linkData?: boolean
  /**
   * Under `linkData`, decides how each linked volume or mesh URL is written
   * (the save-side mirror of `loadDocument`'s `resolveUrl`): return the string
   * to write instead (e.g. a bundle id that `resolveUrl` maps back), or `null`
   * to embed that item's data. Called only for URLs that would be linked.
   */
  linkUrl?: (url: string, kind: 'volume' | 'mesh') => string | null
  /**
   * Encoding of the returned bytes: `'cbor'` (default) is the compact binary
   * `.nvd`; `'json'` is a human-readable/portable JSON document (typed arrays
   * base64-tagged). Both round-trip the same structure; `deserialize` accepts
   * either. `saveDocument` picks `'json'` automatically for a `.json` filename.
   */
  format?: 'cbor' | 'json'
}

// Defaults for the SERIALIZED subset of scene fields (a sparse document omits
// any that match). Derived from NVConstants.SCENE_DEFAULTS so they can't drift.
const SCENE_DOC_DEFAULTS = {
  azimuth: NVConstants.SCENE_DEFAULTS.azimuth,
  elevation: NVConstants.SCENE_DEFAULTS.elevation,
  scaleMultiplier: NVConstants.SCENE_DEFAULTS.scaleMultiplier,
  gamma: NVConstants.SCENE_DEFAULTS.gamma,
  crosshairPos: NVConstants.SCENE_DEFAULTS.crosshairPos,
  pan2Dxyzmm: NVConstants.SCENE_DEFAULTS.pan2Dxyzmm,
  backgroundColor: NVConstants.SCENE_DEFAULTS.backgroundColor,
  clipPlaneColor: NVConstants.SCENE_DEFAULTS.clipPlaneColor,
  isClipPlaneCutaway: NVConstants.SCENE_DEFAULTS.isClipPlaneCutaway,
}

export function serialize(
  model: NVModel,
  slidePlane?: NVDocumentSlidePlane,
  options?: SerializeOptions,
  // The instance's named matcaps, so a known one is saved by name.
  matcaps?: Record<string, string>,
): Uint8Array {
  const policy = options?.settings
  const linkData = options?.linkData ?? false
  // Extract volumes with embedded data. Skip streamed/chunked volumes whose
  // voxels live only in a runtime chunkSource closure (img=null + chunkPlan/
  // chunkSource): they have no bytes to embed and their `streamed://<id>` url is
  // a placeholder, not a fetchable resource, so serializing them
  // would drive a broken fetch on reload. Dropping them keeps the remaining
  // (restorable) volumes' relative order intact; the modulationImage link is by
  // volume id and resolves by find-by-id at render time, so a reference to a
  // dropped volume degrades to a no-op rather than corrupting the document.
  // A streamed volume with a source descriptor is saved by that descriptor.
  const volumes: NVDocumentVolume[] = model.volumes
    .filter((v) => !isTransientStreamedVolume(v) || v.frameSource?.descriptor)
    .map((v, _, kept) => {
      const vol: NVDocumentVolume = {
        url: isTransientStreamedVolume(v) ? undefined : v.url,
        name: v.name,
        id: v.id,
        colormap: v.colormap,
        colormapNegative: v.colormapNegative,
        isColormapInverted: v.isColormapInverted,
        isNearestInterpolation: v.isNearestInterpolation,
        atlasOutline: v.atlasOutline,
        isColormapAlphaKept: v.isColormapAlphaKept,
        opacity: v.opacity,
        calMin: v.calMin,
        calMax: v.calMax,
        calMinNeg: v.calMinNeg,
        calMaxNeg: v.calMaxNeg,
        colormapType: v.colormapType,
        isTransparentBelowCalMin: v.isTransparentBelowCalMin,
        modulateAlpha: v.modulateAlpha,
        modulationImage: v.modulationImage,
        isColorbarVisible: v.isColorbarVisible,
        isLegendVisible: v.isLegendVisible,
        frame4D: v.frame4D,
      }
      if (v.visible === false) vol.visible = false
      const source = documentSource(v, kept)
      if (source) vol.source = source
      if (v.hiddenLabels?.length) vol.hiddenLabels = [...v.hiddenLabels]
      if (v.selectedLabels?.length) vol.selectedLabels = [...v.selectedLabels]

      // Embed volume data for a self-contained document, UNLESS linkData is set
      // and this volume has a fetchable URL (then the loader refetches it). A
      // linked volume with no usable URL still embeds so the document round-trips.
      if (v.hdr && v.img) {
        const url = linkedUrl(v.url, 'volume', linkData, options?.linkUrl)
        if (url !== null) {
          // linked: bytes omitted, loader fetches from url
          vol.url = url
        } else {
          if (linkData && !isLinkableUrl(v.url)) {
            log.warn(
              `serialize: volume "${v.name ?? v.url ?? '(unnamed)'}" has no linkable URL; embedding its data`,
            )
          }
          const imgData = typedArrayToBytes(v.img)
          const hdrData = extractHeaderData(v.hdr)
          // A partial 4D volume loaded from a local File cannot be deferred-reloaded
          // after restore: `_sourceFile` is runtime-only (not serialized) and `url` is
          // just the bare filename. Collapse the saved header's frame count to the
          // frames actually embedded, so the restored volume presents as complete and
          // the graph offers no dead deferred action. URL-sourced self-contained-NII
          // partials have no `_sourceFile`, keep their full dims, and still reload
          // correctly on restore. Detached-header formats (AFNI .HEAD+.BRIK, NRRD
          // .nhdr+.raw, MRtrix detached .mif, MetaImage detached .mha) also can't be
          // deferred-reloaded after restore: `_urlImageData` is runtime-only (same
          // allowlist contract as `_sourceFile`), so a saved partial would offer a
          // dead deferred action — collapse it too.
          const partial = (v.nFrame4D ?? 1) < (v.nTotalFrame4D ?? 1)
          if (partial && (v._sourceFile != null || v._urlImageData != null)) {
            // Represent the loaded prefix as a flat 4D sequence of `nFrame4D` frames.
            // For a rare partial 5D/6D File volume this intentionally flattens the
            // higher axes — only the first nFrame4D frames were loaded (not a clean
            // multiple of dims[5]/dims[6]), so a flat 4D count is the only faithful
            // representation of what the document actually contains.
            const n = v.nFrame4D ?? 1
            hdrData.dims[0] = n > 1 ? 4 : 3
            hdrData.dims[4] = n
            hdrData.dims[5] = 1
            hdrData.dims[6] = 1
          }
          vol.data = {
            hdr: hdrData,
            img: imgData,
            datatypeCode: v.hdr.datatypeCode,
          }
        }
      }

      return vol
    })

  // Extract meshes with embedded data
  const meshes: NVDocumentMesh[] = model.meshes.map((m) => {
    const mesh: NVDocumentMesh = {
      url: m.url,
      name: m.name,
      opacity: m.opacity,
      shaderType: m.shaderType,
      sliceShaderType: m.sliceShaderType,
      color: m.color,
      isColorbarVisible: m.isColorbarVisible,
      isLegendVisible: m.isLegendVisible,
      kind: m.kind,
    }
    if (m.visible === false) mesh.visible = false

    // Tracts always embed: scalars merged into `trx` at load from separate
    // TSF/TXT layer files are not recorded, so a URL reload would drop them.
    const url =
      m.kind === 'tract'
        ? null
        : linkedUrl(m.url, 'mesh', linkData, options?.linkUrl)
    const isLinked = url !== null
    if (url !== null) {
      // linked: geometry omitted, loader fetches from url; layer values stay
      // embedded, and an empty list tells the loader to drop file scalars.
      mesh.url = url
      mesh.layers = []
    } else if (m.positions && m.indices && m.colors) {
      mesh.data = {
        positions: typedArrayToBytes(m.positions),
        indices: typedArrayToBytes(m.indices),
        colors: typedArrayToBytes(m.colors),
        perVertexColors: m.perVertexColors
          ? typedArrayToBytes(m.perVertexColors)
          : undefined,
      }
    }

    // Serialize tract source data and options
    if (m.kind === 'tract' && m.trx) {
      mesh.tractData = {
        vertices: typedArrayToBytes(m.trx.vertices),
        offsets: typedArrayToBytes(m.trx.offsets),
        dpv: Object.fromEntries(
          Object.entries(m.trx.dpv).map(([k, v]) => [k, typedArrayToBytes(v)]),
        ),
        dps: Object.fromEntries(
          Object.entries(m.trx.dps).map(([k, v]) => [k, typedArrayToBytes(v)]),
        ),
        groups: Object.fromEntries(
          Object.entries(m.trx.groups).map(([k, v]) => [
            k,
            typedArrayToBytes(v),
          ]),
        ),
        dpvMeta: Object.fromEntries(
          Object.entries(m.trx.dpvMeta).map(([k, v]) => [
            k,
            { globalMin: v.globalMin, globalMax: v.globalMax },
          ]),
        ),
        dpsMeta: Object.fromEntries(
          Object.entries(m.trx.dpsMeta).map(([k, v]) => [
            k,
            { globalMin: v.globalMin, globalMax: v.globalMax },
          ]),
        ),
      }
      const dpsInt32 = Object.keys(m.trx.dps).filter(
        (k) => m.trx?.dps[k] instanceof Int32Array,
      )
      if (dpsInt32.length > 0) mesh.tractData.dpsInt32 = dpsInt32
      if (m.tractOptions) mesh.tractOptions = { ...m.tractOptions }
    }

    // Serialize connectome source data and options
    if (m.kind === 'connectome' && m.jcon) {
      if (url === null)
        mesh.connectomeData = {
          nodes: m.jcon.nodes.map((n) => ({ ...n })),
          edges: m.jcon.edges.map((e) => ({ ...e })),
        }
      if (m.connectomeOptions)
        mesh.connectomeOptions = { ...m.connectomeOptions }
    }

    // Serialize layers
    if (m.layers && m.layers.length > 0) {
      mesh.layers = m.layers.map((layer) => {
        const docLayer: NVDocumentMeshLayer = {
          // A linked mesh's layers omit url: older readers refetch every layer
          // url on the URL path, and an unreachable one would fail the mesh.
          url: isLinked ? undefined : layer.url,
          name: layer.name,
          colormap: layer.colormap,
          colormapNegative: layer.colormapNegative,
          calMin: layer.calMin,
          calMax: layer.calMax,
          calMinNeg: layer.calMinNeg,
          calMaxNeg: layer.calMaxNeg,
          opacity: layer.opacity,
          isColorbarVisible: layer.isColorbarVisible,
          isColormapInverted: layer.isColormapInverted,
          colormapType: layer.colormapType,
          isTransparentBelowCalMin: layer.isTransparentBelowCalMin,
          isAdditiveBlend: layer.isAdditiveBlend,
          nFrame4D: layer.nFrame4D,
          frame4D: layer.frame4D,
          outlineWidth: layer.outlineWidth,
          data: typedArrayToBytes(layer.values),
        }
        // Serialize layer label colormap if present
        if (layer.colormapLabel) {
          docLayer.colormapLabel = {
            lut: new Uint8Array(
              layer.colormapLabel.lut.buffer,
              layer.colormapLabel.lut.byteOffset,
              layer.colormapLabel.lut.byteLength,
            ),
            min: layer.colormapLabel.min ?? 0,
            max: layer.colormapLabel.max ?? 0,
            labels: layer.colormapLabel.labels,
          }
        }
        if (layer.hiddenLabels?.length)
          docLayer.hiddenLabels = [...layer.hiddenLabels]
        if (layer.isHiddenLabelCulled === false)
          docLayer.isHiddenLabelCulled = false
        return docLayer
      })
    }

    return mesh
  })

  const signals: SerializedSignal[] = model.signals.map(serializeSignal)

  const doc: NVDocumentData = {
    version: DOCUMENT_VERSION,
    created: new Date().toISOString(),
    // Settings groups are sparse: each `sparsifyGroup` drops any setting equal to
    // its default (honoring the caller's neverSave/alwaysSave policy). Omitted
    // settings are left at the loading instance's current value.
    scene: sparsifyGroup(
      'scene',
      {
        azimuth: model.scene.azimuth,
        elevation: model.scene.elevation,
        scaleMultiplier: model.scene.scaleMultiplier,
        gamma: model.scene.gamma,
        crosshairPos: [
          model.scene.crosshairPos[0],
          model.scene.crosshairPos[1],
          model.scene.crosshairPos[2],
        ] as [number, number, number],
        pan2Dxyzmm: [
          model.scene.pan2Dxyzmm[0],
          model.scene.pan2Dxyzmm[1],
          model.scene.pan2Dxyzmm[2],
          model.scene.pan2Dxyzmm[3],
        ] as [number, number, number, number],
        backgroundColor: [...model.scene.backgroundColor] as [
          number,
          number,
          number,
          number,
        ],
        clipPlaneColor: [...model.scene.clipPlaneColor],
        isClipPlaneCutaway: model.scene.isClipPlaneCutaway,
      },
      SCENE_DOC_DEFAULTS,
      policy,
    ),
    layout: sparsifyGroup(
      'layout',
      model.layout,
      NVConstants.LAYOUT_DEFAULTS,
      policy,
    ),
    ui: sparsifyGroup('ui', model.ui, NVConstants.UI_DEFAULTS, policy),
    volume: sparsifyGroup(
      'volume',
      { ...model.volume, matcap: matcapToName(model.volume.matcap, matcaps) },
      NVConstants.VOLUME_DEFAULTS,
      policy,
    ),
    mesh: sparsifyGroup('mesh', model.mesh, NVConstants.MESH_DEFAULTS, policy),
    draw: sparsifyGroup('draw', model.draw, NVConstants.DRAW_DEFAULTS, policy),
    interaction: sparsifyGroup(
      'interaction',
      model.interaction,
      NVConstants.INTERACTION_DEFAULTS,
      policy,
    ),
    clipPlanes: [...model.clipPlanes],
    drawingBitmapRLE: model.drawingVolume
      ? encodeRLE(getDrawingBitmap(model.drawingVolume))
      : undefined,
    drawingBitmapLength: model.drawingVolume
      ? getDrawingBitmap(model.drawingVolume).length
      : undefined,
    volumes,
    meshes,
    signals: signals.length > 0 ? signals : undefined,
    annotations: model.annotations.length > 0 ? model.annotations : undefined,
    annotationConfig: sparsifyGroup(
      'annotation',
      model.annotation,
      NVConstants.ANNOTATION_DEFAULTS,
      policy,
    ),
    slidePlane,
    customData: model.customData,
  }
  const colormaps = NVCmaps.customColormaps()
  // Each label volume saves the table it shows, which can differ from the
  // registry's once another viewer re-registers its colormap's name.
  model.volumes
    .filter((v) => !isTransientStreamedVolume(v))
    .forEach((v, i) => {
      const shown = v.colormapLabel
      if (!shown || !v.colormap || NVCmaps.isGeneratedLabelColormap(v.colormap))
        return
      const legacy = (lut: LUT): LegacyLabelLut => ({
        lut: new Uint8Array(lut.lut.buffer, lut.lut.byteOffset, lut.lut.length),
        min: lut.min ?? 0,
        max: lut.max ?? 0,
        labels: lut.labels,
      })
      const compiled = NVCmaps.labelLutFor(v.colormap)
      volumes[i].colormap = shownLabelColormap(
        v.colormap,
        legacy(shown),
        compiled && legacy(compiled),
        colormaps,
        (name) => NVCmaps.lookupColorMap(name) !== null,
      )
    })
  if (Object.keys(colormaps).length > 0) doc.colormaps = colormaps

  if (options?.format === 'json') {
    return new TextEncoder().encode(encodeDocumentJSON(doc))
  }
  return encode(doc)
}

/** Inflated size cap for a gzipped document: the ~2 GiB ArrayBuffer limit. */
export const MAX_DOCUMENT_BYTES = 2 ** 31

export function deserialize(data: Uint8Array): NVDocumentData {
  // Accept either encoding: JSON (first non-whitespace byte `{`) or CBOR.
  const isJSON = looksLikeJSON(data)
  if (!isJSON) assertCborFitsInput(data)
  const doc = isJSON
    ? (decodeDocumentJSON(new TextDecoder().decode(data)) as NVDocumentData)
    : // shortcut: cbor-x renames any `__proto__` key to `__proto_` (its pollution
      // guard), so a tract scalar or group of that name only round-trips via JSON;
      // upgrade if a real file ever needs it in CBOR.
      (decode(data) as NVDocumentData)
  assertDocumentFitsInput(doc, data.byteLength)

  // Version check
  if (typeof doc.version !== 'number') {
    throw new Error('Invalid NVD file: missing version')
  }
  if (doc.version > DOCUMENT_VERSION) {
    throw new Error(
      `NVD file version ${doc.version} is newer than supported version ${DOCUMENT_VERSION}`,
    )
  }

  // Migrate v5 → v6: rename drawing bitmap fields
  if (doc.version <= 5) {
    const legacy = doc as Record<string, unknown>
    if (legacy.drawBitmapRLE) {
      doc.drawingBitmapRLE = legacy.drawBitmapRLE as Uint8Array
      doc.drawingBitmapLength = legacy.drawBitmapLength as number
      delete legacy.drawBitmapRLE
      delete legacy.drawBitmapLength
    }
  }
  upgradeColormaps(doc, (name, cm) => {
    const known = NVCmaps.lookupColorMap(name)
    return !!known && JSON.stringify(known) !== JSON.stringify(cm)
  })
  upgradeLegendFlags(doc)

  return doc
}

/**
 * Write a document's settings into the model: the scene settings and the eight
 * config groups (layout, UI, volume, mesh, draw, interaction, annotation). A
 * setting the document omits is filled per `fill` (default: its built-in
 * default). Data (volumes, meshes, signals, annotations, clip planes) is left
 * alone, so `applySettingsToModel(model, {})` resets every setting.
 */
export function applySettingsToModel(
  model: NVModel,
  doc: Partial<NVDocumentData>,
  fill?: SettingsFillPolicy,
): void {
  // Apply scene state. Sparse (v9+) documents omit any field left at its default;
  // a field the document OMITS is filled per `fill` (default: reset to its
  // built-in default; 'current': leave the loading instance's value). A field the
  // document specifies always wins.
  const sd = NVConstants.SCENE_DEFAULTS
  // The containers are optional (a document may omit `scene` entirely and
  // mean "every scene setting per the fill policy"), so default them here.
  const s = doc.scene ?? {}
  // scalars
  const scalar = <V>(key: string, docVal: V | undefined, def: V, cur: V): V =>
    docVal !== undefined
      ? docVal
      : fillModeFor('scene', key, fill) === 'current'
        ? cur
        : def
  model.scene.azimuth = scalar(
    'azimuth',
    s.azimuth,
    sd.azimuth,
    model.scene.azimuth,
  )
  model.scene.elevation = scalar(
    'elevation',
    s.elevation,
    sd.elevation,
    model.scene.elevation,
  )
  model.scene.scaleMultiplier = scalar(
    'scaleMultiplier',
    s.scaleMultiplier,
    sd.scaleMultiplier,
    model.scene.scaleMultiplier,
  )
  model.scene.gamma = NVConstants.clampFinite(
    scalar('gamma', s.gamma, sd.gamma, model.scene.gamma),
    NVConstants.GAMMA_RANGE,
    sd.gamma,
  )
  model.scene.isClipPlaneCutaway = scalar(
    'isClipPlaneCutaway',
    s.isClipPlaneCutaway,
    sd.isClipPlaneCutaway,
    model.scene.isClipPlaneCutaway,
  )
  // vecs (mutate in place): omit + 'current' => leave; else write doc/default
  const fillVec = (
    key: string,
    docVal: readonly number[] | undefined,
    def: readonly number[],
    target: { length: number; [i: number]: number },
  ): void => {
    const src =
      docVal ?? (fillModeFor('scene', key, fill) === 'current' ? null : def)
    if (!src) return
    for (let i = 0; i < target.length; i++) target[i] = src[i]
  }
  fillVec(
    'crosshairPos',
    s.crosshairPos,
    sd.crosshairPos,
    model.scene.crosshairPos,
  )
  fillVec('pan2Dxyzmm', s.pan2Dxyzmm, sd.pan2Dxyzmm, model.scene.pan2Dxyzmm)
  // plain arrays (reassign a copy; never alias SCENE_DEFAULTS)
  const fillArr = (
    key: string,
    docVal: readonly number[] | undefined,
    def: readonly number[],
    cur: number[],
  ): number[] =>
    docVal
      ? [...docVal]
      : fillModeFor('scene', key, fill) === 'current'
        ? cur
        : [...def]
  model.scene.backgroundColor = fillArr(
    'backgroundColor',
    s.backgroundColor,
    sd.backgroundColor,
    model.scene.backgroundColor,
  ) as [number, number, number, number]
  model.scene.clipPlaneColor = fillArr(
    'clipPlaneColor',
    s.clipPlaneColor,
    sd.clipPlaneColor,
    model.scene.clipPlaneColor,
  )

  // Config groups: fillGroup resolves every key (doc wins; omitted -> default or
  // current per `fill`), so a document is a complete scene by default.
  const C = NVConstants
  Object.assign(
    model.layout,
    fillGroup('layout', model.layout, C.LAYOUT_DEFAULTS, doc.layout, fill),
  )
  Object.assign(
    model.ui,
    fillGroup('ui', model.ui, C.UI_DEFAULTS, doc.ui, fill),
  )
  Object.assign(
    model.volume,
    fillGroup('volume', model.volume, C.VOLUME_DEFAULTS, doc.volume, fill),
  )
  // A document bypasses the setters, so apply their clamps here.
  model.layout.inset = C.normalizeInset(model.layout.inset)
  model.layout.rotation2D = C.normalizeRotation2D(model.layout.rotation2D)
  model.layout.sliceAlignment = C.normalizeSliceAlignment(
    model.layout.sliceAlignment,
  )
  C.clampRulerSizes(model.ui)
  model.volume.sampleRate = C.clampSampleRate(model.volume.sampleRate)
  model.volume.renderMode = C.normalizeVolumeRenderMode(model.volume.renderMode)
  const v = model.volume
  v.lodBrightnessCompensation = C.clampFinite(
    v.lodBrightnessCompensation,
    C.LOD_BRIGHTNESS_RANGE,
    C.VOLUME_DEFAULTS.lodBrightnessCompensation,
  )
  v.lodOpacityCompensation = C.clampFinite(
    v.lodOpacityCompensation,
    C.LOD_OPACITY_RANGE,
    C.VOLUME_DEFAULTS.lodOpacityCompensation,
  )
  v.gradientOpacity = C.clampFinite(
    v.gradientOpacity,
    [0, 1],
    C.VOLUME_DEFAULTS.gradientOpacity,
  )
  v.silhouette = C.clampFinite(
    v.silhouette,
    [0, 1],
    C.VOLUME_DEFAULTS.silhouette,
  )
  // A document from another release may lack newer keys.
  v.cinematic = C.clampCinematicOptions(v.cinematic)
  Object.assign(
    model.mesh,
    fillGroup('mesh', model.mesh, C.MESH_DEFAULTS, doc.mesh, fill),
  )
  // A document bypasses the setters, so apply their clamp here.
  model.mesh.xRay = C.clampFinite(model.mesh.xRay, [0, 1], C.MESH_DEFAULTS.xRay)
  model.mesh.crosscutWidth = C.clampCrosscutWidth(model.mesh.crosscutWidth)
  Object.assign(
    model.draw,
    fillGroup('draw', model.draw, C.DRAW_DEFAULTS, doc.draw, fill),
  )
  Object.assign(
    model.interaction,
    fillGroup(
      'interaction',
      model.interaction,
      C.INTERACTION_DEFAULTS,
      doc.interaction,
      fill,
    ),
  )
  // annotation config resolves like the other groups (doc wins; omitted ->
  // default or current per `fill`). Documents from before 1.0 said "no
  // merging" with mergesOverlaps: false, which outranked any group list.
  const saved = doc.annotationConfig as
    | (Partial<AnnotationConfig> & { mergesOverlaps?: boolean })
    | undefined
  Object.assign(
    model.annotation,
    fillGroup(
      'annotation',
      model.annotation,
      NVConstants.ANNOTATION_DEFAULTS,
      saved?.mergesOverlaps === false ? { ...saved, mergedGroups: [] } : saved,
      fill,
    ),
  )
}

export function applyDocumentToModel(
  model: NVModel,
  doc: NVDocumentData,
  fill?: SettingsFillPolicy,
): void {
  applySettingsToModel(model, doc, fill)

  // Apply clip planes (an omitted list leaves the instance's planes alone).
  const clipPlanes = doc.clipPlanes ?? []
  for (let i = 0; i < clipPlanes.length && i < model.clipPlanes.length; i++) {
    model.clipPlanes[i] = clipPlanes[i]
  }

  // Restore annotations (v7+); clear if not present to avoid stale state
  model.annotations = doc.annotations ?? []
  model.customData = doc.customData

  // Restore signals (data is embedded, so no async fetch is needed). Route each
  // through addSignal so unique-id handling and graph-cache invalidation run (a
  // direct `model.signals = ...` would skip both, leaving a stale _assocCache for
  // the new signal set). Reset the cursor AND the zoom/pan window so a window
  // from the previous scene isn't clamped onto the restored graph.
  model.signals = []
  for (const sig of doc.signals ?? []) model.addSignal(reconstructSignal(sig))
  model.signalCursorX = null
  model.signalViewWindow = null

  // Drawing bitmap restoration is handled by the controller's loadDocument()
  // after volumes are reconstructed, since we need a background volume to
  // create the drawingVolume.
}

/**
 * Reconstruct a volume from a document entry and add it to the model; returns
 * the added volume, or undefined when nothing was added.
 */
export async function reconstructVolume(
  model: NVModel,
  v: NVDocumentVolume,
): Promise<NVImage | undefined> {
  let vol: NVImage | undefined
  try {
    if (v.data) {
      if (!isEmbeddedImageComplete(v.data.hdr.dims, v.data.img)) {
        throw new Error('its header claims more voxels than its image holds')
      }
      // Reconstruct volume from embedded data
      // Convert to proper ArrayBuffer (Uint8Array.buffer could be SharedArrayBuffer)
      const imgBuffer = v.data.img.buffer.slice(
        v.data.img.byteOffset,
        v.data.img.byteOffset + v.data.img.byteLength,
      ) as ArrayBuffer
      const base = NVVolume.nii2volume(
        v.data.hdr,
        imgBuffer,
        v.name ?? 'volume',
      )
      // Only override properties that are defined in the document
      if (v.url !== undefined) base.url = v.url
      if (v.colormap !== undefined) base.colormap = v.colormap
      if (v.colormapNegative !== undefined)
        base.colormapNegative = v.colormapNegative
      if (v.isColormapInverted !== undefined)
        base.isColormapInverted = v.isColormapInverted
      if (v.isNearestInterpolation !== undefined)
        base.isNearestInterpolation = v.isNearestInterpolation
      if (v.atlasOutline !== undefined) base.atlasOutline = v.atlasOutline
      if (v.isColormapAlphaKept !== undefined)
        base.isColormapAlphaKept = v.isColormapAlphaKept
      if (v.hiddenLabels !== undefined) base.hiddenLabels = v.hiddenLabels
      if (v.selectedLabels !== undefined) base.selectedLabels = v.selectedLabels
      if (v.opacity !== undefined) base.opacity = v.opacity
      if (v.visible !== undefined) base.visible = v.visible
      if (v.calMin !== undefined) base.calMin = v.calMin
      if (v.calMax !== undefined) base.calMax = v.calMax
      if (v.calMinNeg !== undefined) base.calMinNeg = v.calMinNeg
      if (v.calMaxNeg !== undefined) base.calMaxNeg = v.calMaxNeg
      if (v.colormapType !== undefined) base.colormapType = v.colormapType
      if (v.isTransparentBelowCalMin !== undefined)
        base.isTransparentBelowCalMin = v.isTransparentBelowCalMin
      if (v.modulateAlpha !== undefined) base.modulateAlpha = v.modulateAlpha
      if (v.isColorbarVisible !== undefined)
        base.isColorbarVisible = v.isColorbarVisible
      if (v.isLegendVisible !== undefined)
        base.isLegendVisible = v.isLegendVisible
      if (v.frame4D !== undefined) base.frame4D = v.frame4D
      vol = await model.addVolume(base)
    } else if (v.url) {
      // Load from URL. Forward only the fields the document actually specifies
      // (urlVolumeOptions drops undefined) so an omitted calMin/calMax doesn't
      // clobber the window nii2volume computes at load, mirroring the guarded
      // embedded branch above.
      vol = await model.addVolume(urlVolumeOptions(v))
    }
    // Apply post-load properties to the just-added volume. An entry with
    // neither data nor a URL adds nothing; its id and links must not land on
    // the previous volume.
    if (vol) {
      // Restore the saved id so `modulationImage` / `attachedToId` links keep
      // pointing at the same volume. addVolume derived one from the name, which
      // differs when the saved scene held the same URL twice and its volumes
      // were removed or reordered. Kept unique: a document saved with unique
      // ids (every serialize) restores them exactly, since the scene is
      // cleared first and each volume is renamed right after it is added.
      if (v.id !== undefined && v.id !== vol.id)
        vol.id = uniqueVolumeId(v.id, model.volumes, vol)
      if (v.isLegendVisible !== undefined)
        vol.isLegendVisible = v.isLegendVisible
      if (v.frame4D !== undefined) vol.frame4D = v.frame4D
      // The modulator link is just a volume-id string; resolution is deferred
      // to render time (find-by-id), so it is safe even if the modulator volume
      // is restored later in this loop.
      if (v.modulationImage !== undefined)
        vol.modulationImage = v.modulationImage
    }
  } catch (err) {
    log.warn(`Failed to load volume ${v.name ?? v.url}:`, err)
  }
  return vol
}

/** A document mesh's layers that carry embedded values, rebuilt in order. */
function embeddedMeshLayers(
  docLayers: NVDocumentMeshLayer[] | undefined,
  nVert: number,
): NVMeshLayer[] {
  const layers: NVMeshLayer[] = []
  for (const docLayer of docLayers ?? []) {
    if (!docLayer.data) continue
    const values = new Float32Array(copyDocumentBytes(docLayer.data))
    const layer = NVMeshLayers.createLayer(values, nVert, {
      url: docLayer.url,
      name: docLayer.name,
      colormap: docLayer.colormap,
      colormapNegative: docLayer.colormapNegative,
      calMin: docLayer.calMin,
      calMax: docLayer.calMax,
      calMinNeg: docLayer.calMinNeg,
      calMaxNeg: docLayer.calMaxNeg,
      opacity: docLayer.opacity,
      isColorbarVisible: docLayer.isColorbarVisible,
      isColormapInverted: docLayer.isColormapInverted,
      colormapType: docLayer.colormapType,
      isTransparentBelowCalMin: docLayer.isTransparentBelowCalMin,
      isAdditiveBlend: docLayer.isAdditiveBlend,
      nFrame4D: docLayer.nFrame4D,
      frame4D: docLayer.frame4D,
      outlineWidth: docLayer.outlineWidth,
    })
    if (docLayer.colormapLabel) {
      layer.colormapLabel = {
        lut: new Uint8ClampedArray(
          copyDocumentBytes(docLayer.colormapLabel.lut),
        ),
        min: docLayer.colormapLabel.min,
        max: docLayer.colormapLabel.max,
        labels: docLayer.colormapLabel.labels,
      }
    }
    if (docLayer.hiddenLabels?.length)
      layer.hiddenLabels = [...docLayer.hiddenLabels]
    if (docLayer.isHiddenLabelCulled === false)
      layer.isHiddenLabelCulled = false
    layers.push(layer)
  }
  return layers
}

/**
 * Reconstruct a mesh from a document entry and add it to the model.
 */
export async function reconstructMesh(
  model: NVModel,
  m: NVDocumentMesh,
): Promise<NVMeshModel | null> {
  try {
    if (m.data) {
      // Reconstruct mesh from embedded data
      // Create copies to ensure proper alignment (CBOR may give unaligned views)
      const posBuffer = copyDocumentBytes(m.data.positions)
      const idxBuffer = copyDocumentBytes(m.data.indices)
      const colBuffer = copyDocumentBytes(m.data.colors)
      const positions = new Float32Array(posBuffer)
      const indices = new Uint32Array(idxBuffer)
      const colors = new Uint32Array(colBuffer)
      // Restore perVertexColors if present (only for meshes with file colors)
      let perVertexColors: Uint32Array | null = null
      if (m.data.perVertexColors) {
        const pvcBuffer = copyDocumentBytes(m.data.perVertexColors)
        perVertexColors = new Uint32Array(pvcBuffer)
      }
      const layers = embeddedMeshLayers(m.layers, positions.length / 3)

      // Build species-specific source data
      const kind = m.kind ?? 'mesh'
      const meshOpts: Record<string, unknown> = {
        kind,
        url: m.url,
        name: m.name,
        opacity: m.opacity,
        visible: m.visible,
        shaderType: m.shaderType,
        sliceShaderType: m.sliceShaderType,
        color: m.color,
        isColorbarVisible: m.isColorbarVisible,
        // Unset after upgradeLegendFlags; keep createMesh's default.
        isLegendVisible: m.isLegendVisible ?? true,
        perVertexColors,
        layers,
      }

      // Restore tract source data so retessellateTract() works
      if (kind === 'tract' && m.tractData) {
        const td = m.tractData
        const trx: NVTractData = {
          vertices: new Float32Array(copyDocumentBytes(td.vertices)),
          offsets: new Uint32Array(copyDocumentBytes(td.offsets)),
          dpv: Object.fromEntries(
            Object.entries(td.dpv).map(([k, v]) => [
              k,
              new Float32Array(copyDocumentBytes(v)),
            ]),
          ),
          dps: Object.fromEntries(
            Object.entries(td.dps).map(([k, v]) => [
              k,
              td.dpsInt32?.includes(k)
                ? new Int32Array(copyDocumentBytes(v))
                : new Float32Array(copyDocumentBytes(v)),
            ]),
          ),
          groups: Object.fromEntries(
            Object.entries(td.groups).map(([k, v]) => [
              k,
              new Uint32Array(copyDocumentBytes(v)),
            ]),
          ),
          dpvMeta: Object.fromEntries(
            Object.entries(td.dpvMeta).map(([k, v]) => [
              k,
              { globalMin: v.globalMin, globalMax: v.globalMax },
            ]),
          ),
          dpsMeta: Object.fromEntries(
            Object.entries(td.dpsMeta).map(([k, v]) => [
              k,
              { globalMin: v.globalMin, globalMax: v.globalMax },
            ]),
          ),
        }
        meshOpts.trx = trx
        meshOpts.tractOptions = m.tractOptions ?? null
      }

      // Restore connectome source data so reextrudeConnectome() works
      if (kind === 'connectome' && m.connectomeData) {
        meshOpts.jcon = m.connectomeData
        meshOpts.connectomeOptions = m.connectomeOptions ?? null
      }

      const mesh = NVMesh.createMesh(positions, indices, colors, meshOpts)
      return await model.addMesh(mesh)
    } else if (m.url) {
      // Load from URL. A linked mesh (every layer carries its values, as
      // serialize writes them) gets exactly its saved layers, replacing any
      // scalars the file brings. Otherwise (a hand-written document) fetch the
      // URL-referenced layers; see selectUrlMeshLayers.
      const isSavedLayers = m.layers?.every((l) => l.data) ?? false
      const mesh = await model.addMesh({
        url: m.url,
        name: m.name,
        opacity: m.opacity,
        visible: m.visible,
        shaderType: m.shaderType,
        sliceShaderType: m.sliceShaderType,
        color: m.color,
        isColorbarVisible: m.isColorbarVisible,
        isLegendVisible: m.isLegendVisible ?? true,
        layers: isSavedLayers ? undefined : selectUrlMeshLayers(m.layers),
        tractOptions: m.tractOptions,
        connectomeOptions: m.connectomeOptions,
      })
      if (!mesh) return null
      // The tract and connectome loaders ignore these load options.
      if (m.visible !== undefined) mesh.visible = m.visible
      mesh.isLegendVisible = m.isLegendVisible ?? true
      if (isSavedLayers && mesh.kind === 'mesh') {
        mesh.layers = embeddedMeshLayers(m.layers, mesh.positions.length / 3)
        NVMeshLayers.compositeLayers(
          mesh.perVertexColors,
          mesh.color,
          mesh.layers,
          mesh.colors,
        )
      }
      return mesh
    }
  } catch (err) {
    log.warn(`Failed to load mesh ${m.name ?? m.url}:`, err)
  }
  return null
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

export function triggerDownload(
  data: Uint8Array,
  filename: string,
  type: 'gzip' | 'json',
): void {
  const buffer = data.buffer.slice(
    data.byteOffset,
    data.byteOffset + data.byteLength,
  ) as ArrayBuffer
  const name = filename.endsWith('.nvd') ? filename : `${filename}.nvd`
  downloadBlob(new Blob([buffer], { type: `application/${type}` }), name)
}
