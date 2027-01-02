/**
 * Backend-agnostic public exports shared by index.ts, index.webgl2.ts, and
 * index.webgpu.ts. Must never import gl/ or wgpu/ at runtime.
 */

// biome-ignore-all lint/performance/noBarrelFile assist/source/organizeImports: package entry point
// Label colormap helpers for extensions producing label/atlas volumes
export {
  addColormap,
  type ColormapKind,
  lookupColorMap,
  lutrgba8,
  makeLabelLut,
} from './cmap/NVCmaps'
export { readCifti, type Cifti } from './cifti'
export { polygonBoolean } from './annotation/clipper'
// A measureLine or measureAngle from mm points, as the measuring tools build one.
export { measureAnnotation } from './annotation/index'
export { generateShape, isAnnotationErased } from './annotation/shapes'
export { mmToSlice2D, slice2DToMM } from './annotation/sliceProjection'
// Measure an annotation built outside the pointer tools (e.g. imported).
export {
  computeAnnotationStats,
  forEachAnnotationVoxel,
} from './annotation/stats'
// Viewport controller (OpenSeadragon-style smooth pan/zoom on the shared canvas).
// Opt-in: not in the static graph so apps that don't need the UX don't pay for it.
// Import directly: `import { NVCanvasViewportController } from '@niivue/niivue/viewport'`
export type { NVCanvasViewportControllerOptions } from './control/NVCanvasViewportController'
// Options accepted by reinitializeView (backend switch, anti-alias, DPR)
export type { ReinitializeOptions } from './control/viewLifecycle'
// loadDocument's resolveUrl: what a document URL refers to, and the hook
export type {
  DocumentLinkKind,
  DocumentUrlResolver,
} from './documentLinks'
export type {
  DocumentSourceResolver,
  NVDocumentSource,
} from './documentSources'
// Sparse-document settings policies: which settings saveDocument includes, and
// how loadDocument fills settings a sparse document omits
export type {
  SettingsFill,
  SettingsFillPolicy,
  SettingsSavePolicy,
} from './documentSettings'
// Extension API
export { NVExtensionContext } from './extension/context'
export type {
  BackgroundVolumeAccess,
  DrawingAccess,
  DrawingDims,
  MrsVolumeAccess,
  NVExtensionEventMap,
  SharedBufferHandle,
  SlicePointerEvent,
  VoxelBox,
} from './extension/types'
// Logger
export type { LogLevel } from './logger'
// Mesh writer types
export type { WriteOptions } from './mesh/writers'
// MRSI scene controller (FSLeyes MRS plugin workflow): anatomy + MRSI grid +
// crosshair spectrum + metabolite maps, built on the core spectroscopy APIs.
export {
  defaultSpectrumDisplay,
  type MakeMapOptions,
  type MetaboliteMapOptions,
  MrsScene,
  type MrsSceneOptions,
  makeMetaboliteMap,
  PROTON_PEAK_ANNOTATIONS,
  paddedPpmRange,
} from './mrs/MrsScene'
// Enums
export {
  COLORMAP_TYPE,
  DRAG_MODE,
  LAYER_GRADIENT_MODE,
  MULTIPLANAR_TYPE,
  NiiDataType,
  OVERLAY_ALPHA_BLEND,
  OVERLAY_COLOR_BLEND,
  PEN_SHAPE,
  SHOW_RENDER,
  SLICE_TYPE,
  VOLUME_RENDER_MODE,
} from './NVConstants'
// Slide drawing tool names (see the `slideTool` accessor)
export type { SlideDrawTool } from './NVControlBase'
// Document save options (settings policy + linkData)
export type { SerializeOptions } from './NVDocument'
// Event types
export type {
  AnnotationChangedDetail,
  AzimuthElevationChangeDetail,
  CanvasResizeDetail,
  ChunkStreamDetail,
  ClickToSegmentDetail,
  ClipPlaneChangeDetail,
  ColormapAddedDetail,
  DocumentLoadedDetail,
  DocumentLoadError,
  DocumentLoadErrorKind,
  DrawingChangedDetail,
  DrawingEnabledDetail,
  FrameChangeDetail,
  GraphRangeChangeDetail,
  MeshLoadedDetail,
  MeshRemovedDetail,
  MeshUpdatedDetail,
  NVEventListener,
  NVEventMap,
  NVEventTarget,
  PenValueChangedDetail,
  PerfFrameDetail,
  PointerUpDetail,
  PropertyChangeDetail,
  SignalLoadedDetail,
  SignalLocationDetail,
  SignalRemovedDetail,
  SliceTypeChangeDetail,
  ViewAttachedDetail,
  VolumeLoadedDetail,
  VolumeOrderChangedDetail,
  VolumeRemovedDetail,
  VolumeUpdatedChanges,
  VolumeUpdatedDetail,
} from './NVEvents'
// Gzip, as saveDocument writes documents (loadDocument reads either).
export { compress as gzip } from './codecs/NVGz'
export { ByteStream } from './codecs/NVByteStream'
export { decodeFloat16 } from './mesh/tracts/readers/trx'
// The decoded-chunk tier counters carried as `ChunkStreamDetail.decoded`
export { ByteLru, type ByteLruStats } from './byteLru'
// Core types used in the public API
export type {
  AffineMatrix,
  AffineTransform,
  AnimationEasing,
  AnimationEndReason,
  AnimationOptions,
  AnimationResult,
  AnimationTarget,
  AnnotationConfig,
  AnnotationPoint,
  AnnotationScreenShape,
  AnnotationStats,
  AnnotationStyle,
  AnnotationPressMode,
  AnnotationTool,
  BackendType,
  CanvasViewport,
  CinematicOptions,
  ColorMap,
  CustomLayoutTile,
  DragReleaseInfo,
  DrawTool,
  FocusBox,
  PlaneOutline,
  ImageFromUrlOptions,
  LodCompensationLevel,
  LodCompensationReport,
  LUT,
  MeshAnimationTarget,
  LengthUnit,
  MeshFromUrlOptions,
  MeshKind,
  MeshLayerFromUrlOptions,
  MeshUpdate,
  MrsVolumeMeta,
  NIFTI1,
  NIFTI2,
  NIFTIHeader,
  NiiVueLocation,
  NiiVueLocationSlide,
  NiiVueLocationValue,
  NiiVueMeshSample,
  NiiVueVolumeSample,
  NiiVueOptions,
  NVBounds,
  NVConnectomeData,
  NVConnectomeEdge,
  NVConnectomeNode,
  NVConnectomeOptions,
  NVFontData,
  NVGlobalCamera,
  NVImage,
  NVInstance,
  NVMesh,
  NVMeshData,
  NVMeshLayer,
  NVSignal,
  NVSignalDisplay,
  NVSignalPhysioRaw,
  NVSignalRaw,
  NVSignalSpectroscopyRaw,
  NVTractData,
  NVTractOptions,
  PolygonWithHoles,
  SaveVolumeOptions,
  SignalAnnotation,
  SignalAxis,
  SignalKind,
  SignalSeries,
  SignalSidecar,
  SignalSpectrumMode,
  SyncOpts,
  TractScalarMeta,
  TypedVoxelArray,
  VectorAnnotation,
  ViewHitTest,
  VolumeAnimationTarget,
  VolumeChunkExplode,
  VolumeChunkSource,
  VolumeChunkSourceRequest,
  VolumeFrameSource,
  VolumeHistogram,
  VolumeSourceDescriptor,
  VolumeUpdate,
  OrientationTextPosition,
  RulerLabelStyle,
  RulerUnits,
  Rotation2D,
  SliceAlignment,
  HeroPosition,
  WheelZoomAnchor,
  RenderDragMode,
} from './NVTypes'
// Signal load options
export type { SignalFromUrlOptions } from './signal/NVSignal'
// MRS / spectroscopy processing (used by the MrsScene controller above and by
// other spectroscopy extensions)
export {
  apodize,
  deriveSpectroscopySeries,
  GYRO_MAG_RATIO,
  halveFirstPoint,
  integratePpmBandMap,
  PPM_RANGE,
  PPM_SHIFT,
  type PpmBandOptions,
  phaseCorrection,
  ppmRefForNucleus,
  type SignalPlot,
} from './signal/processing'
export type {
  NVSlideCachedTile,
  NVSlideColor,
  NVSlideLevelChoice,
  NVSlideLevelManifest,
  NVSlideManifest,
  NVSlideOptions,
  NVSlideRangeEvent,
  NVSlideRangeStatus,
  NVSlideSample,
  NVSlideSampleArray,
  NVSlideScreen,
  NVSlideScreenRect,
  NVSlideStats,
  NVSlideTileCodec,
  NVSlideTileFragment,
  NVSlideTileManifest,
  NVSlideTileOrientation,
  NVSlideTileSamples,
  NVSlideViewport,
  NVSlideVisibleTile,
  NVSlideVisibleTiles,
  NVSlideColorLut,
  NVSlideIccProfile,
  NVSlideWindow,
  NVSlideYAxis,
  NVChannel,
  NVSlideChannelBlend,
  NVSlideChannelInfo,
  NVSlidePlaneIndex,
  NVSlidePlaneAxes,
  NVSlidePlacedPiece,
  NVSlideLevelPlacement,
  NVSlideRequestClass,
  NVSlideRequestOwner,
  NVSlideAttribution,
  NVSlideLevelChangeDetail,
  NVSlideTileErrorDetail,
  SlideTileDecoder,
  SlideIccTransform,
} from './slide/NVSlide'
export { NVSlide } from './slide/NVSlide'
export type { NVSlideCapacityLimit } from './slide/slideLod'
export { isRgbSlide, toStored, toValue } from './slide/slideChannels'
export { shownStoredRange } from './slide/slideFuse'
export type {
  ManifestRangeSourceOptions,
  SlideFetch,
  SlidePlaneCapable,
  SlideSourceHost,
  SlideTileSource,
} from './slide/slideSource'
export {
  MAX_SLIDE_GRID,
  ManifestRangeSource,
  readCapped,
  settleBy,
} from './slide/slideSource'
export { SlideDrawing } from './slide/slideDrawing'
export type {
  SlideRendererBudget,
  SlideRendererOptions,
} from './slide/slideFuse'
export type {
  AxialPlaneOptions,
  SlidePlaneTile,
  Vec3 as SlideVec3,
} from './slide/slidePlane'
export { axialPlaneTransform, slidePlaneTiles } from './slide/slidePlane'
export type {
  NVSlideAnnotationDraft,
  NVSlideControllerOptions,
  NVSlideMeasurement,
  NVSlidePoint,
} from './slide/slideController'
export { NVSlideController, windowDragStep } from './slide/slideController'
export type {
  SlideAnnotation,
  SlideAnnotationEvent,
  SlideAnnotationStats,
  SlideAnnotationTool,
} from './slide/slideAnnotations'
export {
  isClosedSlideTool,
  NVSlideAnnotations,
  slideAnnotationOutline,
  slideAnnotationStats,
} from './slide/slideAnnotations'
export type {
  SlideOverlayContent,
  SlideOverlaySource,
  SlideOverlayStyle,
} from './slide/slideOverlay'
export {
  slideAnnotationText,
  slideOverlayContent,
} from './slide/slideOverlay'
export type {
  SlideBackendKind,
  SlideRenderBackend,
  SlideView,
  SlideViewOptions,
} from './slide/slideView'
export {
  attachSlideLens,
  formatSlideSample,
  linkSlideViews,
  slideStatsSummary,
} from './slide/slideView'
export type { SlideVectorKind, SlideVectorShape } from './slide/slideVector'
export { SlideVectorLayer } from './slide/slideVector'
export type {
  VolumeSliceAxis,
  VolumeSliceSourceOptions,
} from './slide/volumeSliceSource'
export { VolumeSliceSource } from './slide/volumeSliceSource'
export { buildDrawingLut, drawingBitmapToRGBA } from './view/NVDrawingTexture'
// Allen "volume-viewer" JSON + PNG atlas datasets (multi-channel microscopy)
export {
  type AllenAtlasImage,
  type AllenAtlasInfo,
  allenAtlasSpacing,
  allenAtlasVolumeDims,
  deinterleaveAllenAtlasPlane,
  findAllenAtlasChannel,
  parseAllenAtlasInfo,
} from './volume/allenAtlas'
export {
  type AllenAtlasLoadOptions,
  allenAtlasChannelFile,
  fetchAllenAtlasInfo,
  loadAllenAtlasVolumes,
} from './volume/allenAtlasLoader'
// Overlay lifecycle hook (registerOverlayRenderer), the seam @niivue/uikit draws into
export type {
  OverlayBackendHandle,
  OverlayBounds,
  OverlayFrame,
  OverlayRenderer,
} from './view/NVOverlayHook'
// Font atlas metrics: the shape of NVFontData.metrics
export type { FontMetrics } from './view/NVFont'
// Per-frame render timing: the payload of PerfFrameDetail
export type { FrameReport } from './view/NVPerfMarks'
// Base class every render entity extends; SlideRenderer's public supertype
export { NVRenderer } from './view/NVRenderer'
// Screen-space projection, for placing external overlays over the 2D tiles
export type {
  AxisWindowMM,
  CanvasTilePoint,
  ScreenInfo,
  SliceTile,
  VisibleWindowMM,
} from './view/NVSliceLayout'
// The world-mm span each axis currently shows, for brick prefetchers and axis chrome
export {
  tileAtZoom,
  tileVisibleWindowMM,
  visibleWindowMM,
} from './view/NVSliceLayout'
// projectMMToCanvas assumes a 2D slice tile's orthographic MVP (no perspective
// divide, w ~= 1); it is not valid for a 3D render tile's matrix -- use it only
// with tiles whose axCorSag is a 2D slice type.
export { projectMMToCanvas } from './view/sliceUtils'
// Crosshair-focused multi-resolution (multi-LOD) streamed volumes
export type {
  ChunkedVolumeFetch,
  ChunkedVolumeLevel,
  ChunkedVolumeSource,
} from './volume/ChunkedVolumeSource'
// OME-TIFF and plain TIFF stacks (multi-channel microscopy)
export {
  addChannelColormap,
  CHANNEL_COLORMAPS,
  CHANNEL_GRAY_COLORMAP,
  channelColormapFor,
  channelColormapsFor,
} from './volume/channelColormaps'
export { channelVolumeFile } from './volume/channelVolumeFile'
export {
  buildCinematicDefaultPreset,
  buildCinematicExtractedT1Preset,
  CINEMATIC_CT_PRESETS,
  type CinematicPresetScan,
} from './volume/cinematicPresets'
export type {
  ChunkPlan,
  MultiLodBounds,
  MultiLodFocus,
  MultiLodOptions,
  SlicesPlan,
  SliceView,
  Vec3f,
  Vec3i,
  VolumeChunkDesc,
} from './volume/chunking'
export { chunkVolumeGrid, chunkVolumeMultiLOD } from './volume/chunking'
// Chunk-streaming phase timing (notes/caching.md stage B)
export {
  type ChunkPhase,
  type ChunkPhaseTiming,
  type ChunkTimingSnapshot,
  chunkTimingSnapshot,
  mergeOffThreadChunkTiming,
  type OffThreadChunkTiming,
  recordChunkPhase,
  resetChunkTiming,
  timeChunkNetAsync,
  timeChunkPhaseAsync,
} from './volume/chunkTiming'
// Exploded-block picking: resolve a click on an exploded brick, then copy that
// brick out as a standalone volume that keeps the parent's anatomical frame.
export type { ExplodedBlockPick } from './control/interactions'
export { pickExplodedBlock } from './control/interactions'
export { chunkExplodeEnabled } from './volume/ChunkExplode'
export type {
  ExtractedSubVolume,
  RawRegion,
  SubVolumeBox,
} from './volume/ChunkExtract'
export {
  extractChunkBlock,
  extractRawRegion,
  extractSubVolume,
  subVolumeAffine,
  subVolumeBox,
} from './volume/ChunkExtract'
// MRSI (spatial spectroscopic imaging) volume helpers
export { buildDerivedScalarVolume, isMrsiVolume } from './volume/mrsi'
// Budget plans: the policy that shapes a streamed volume's octree
export {
  type BudgetPlan,
  type BudgetPlanContext,
  type BudgetPlanName,
  type BudgetPlanOptions,
  type BudgetPlanSpec,
  type Placement,
  type SwapPolicy,
  BUDGET_PLANS,
  resolveBudgetPlan,
  slicesFloorLevel,
  type ResolvedOptions as ResolvedBudgetOptions,
} from './volume/budgetPlans'
// Decoded image, for a caller supplying its own `decodeImage`
export type { DecodedImage } from './volume/imageDecode'
export {
  type ChunkedVolumeOptions,
  NVChunkedVolume,
} from './volume/NVChunkedVolume'
// Mesh construction for extensions building derived meshes (isosurfaces)
export { createMesh } from './mesh/NVMesh'
// Volume construction/serialization for extensions building derived volumes
// (e.g. wrapping segmentation labels into an overlay NVImage)
export { nii2volume, writeVolume } from './volume/NVVolume'
export {
  type ImageJStackInfo,
  type OmeChannel,
  decodeXmlEntities,
  parseAttributes,
  type OmeTiffInfo,
  omeChannelName,
  omeLengthToMicrons,
  omePlaneCount,
  omePlaneIndex,
  parseImageJDescription,
  parseOmeColor,
  parseOmeXml,
} from './volume/tiffMetadata'
export { parseXml, type XmlNode } from './volume/xml'
export {
  fetchTiff,
  loadTiffVolumes,
  type TiffLoadOptions,
  tiffChannelFile,
  tiffVolumesFrom,
} from './volume/tiffLoader'
export {
  createStreamingNVImage,
  type StreamingVolumeSpec,
} from './volume/streamingVolume'
export {
  parseTiff,
  readTiffImage,
  type TiffFile,
  type TiffIfd,
  type TiffImage,
  tiffImageDescription,
  tiffResolutionMm,
  type TiffTagValue,
} from './volume/tiff'
export {
  describeTiff,
  openTiff,
  readTiffVolume,
  type TiffSource,
  type TiffVolume,
  type TiffVolumeSelection,
  tiffChannelCount,
  tiffChannelName,
  tiffIsTiled,
  tiffPlaneIndices,
  tiffTimepointCount,
  tiffVolumeAffine,
} from './volume/tiffVolume'
// Transform types
export type {
  OptionField,
  ResultDefaults,
  TransformInfo,
  TransformOptions,
  VolumeTransform,
} from './volume/transforms'
// Volume utilities for extensions
export {
  createNiftiHeader,
  extractVoxelFid,
  getBitsPerVoxel,
  getImageDataRAS,
  getTypedArrayConstructor,
  getVoxelValue,
  hdrToArrayBuffer,
  NIFTI_UNITS_MICRON,
  robustMinMax,
  spatialUnit,
  swapBytesInPlace,
  withSpatialUnits,
} from './volume/utils'
// Volume writer options: the third argument to writeVolume
export type { VolumeWriteOptions } from './volume/writers'
// Worker bridge for external transform packages
export { NVWorker } from './workers/NVWorker'
