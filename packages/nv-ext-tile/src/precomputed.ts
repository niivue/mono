// Neuroglancer Precomputed volumes for NiiVue: stream an image volume brick by
// brick into nv.loadChunkedVolume, from unsharded chunk files or sharded
// (neuroglancer_uint64_sharded_v1) stores, raw, JPEG or PNG encoded; or view
// one as a 2D slide (precomputedSlideSource), z slices as focal planes.
// biome-ignore lint/performance/noBarrelFile: package entry point
export { murmurHash3X86_128Low64 } from './precomputed/murmurHash3'
export {
  fetchPrecomputedChunkedSource,
  type OpenPrecomputedOptions,
  openPrecomputed,
  PRECOMPUTED_CHUNK_CACHE_BYTES,
  type PrecomputedChunkedSource,
  type PrecomputedChunkedSourceOptions,
  type PrecomputedVolume,
  precomputedChunkedSource,
} from './precomputed/precomputedChunkedSource'
export {
  BYTES_PER_VOXEL,
  browserImageDecoder,
  compressedMortonCode,
  type PrecomputedImageDecoder,
} from './precomputed/precomputedChunks'
export {
  type PrecomputedDataType,
  type PrecomputedEncoding,
  type PrecomputedInfo,
  type PrecomputedScale,
  type PrecomputedSharding,
  parsePrecomputedInfo,
  precomputedHttpUrl,
} from './precomputed/precomputedInfo'
export {
  httpPrecomputedIo,
  type PrecomputedIo,
} from './precomputed/precomputedIo'
export {
  fetchPrecomputedSlideSource,
  type PrecomputedSlideSource,
  type PrecomputedSlideSourceOptions,
  precomputedSlideSource,
} from './precomputed/precomputedSlideSource'
export {
  ShardedReader,
  shardedLocation,
} from './precomputed/shardedReader'
