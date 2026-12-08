// The `info` file of a Neuroglancer Precomputed volume, and the URL forms that
// name one. Spec: https://github.com/google/neuroglancer/blob/master/src/datasource/precomputed/volume.md

/** Sharding spec (`neuroglancer_uint64_sharded_v1`) of a scale, mesh or skeleton set. */
export interface PrecomputedSharding {
  '@type': 'neuroglancer_uint64_sharded_v1'
  preshift_bits: number
  hash: 'identity' | 'murmurhash3_x86_128'
  minishard_bits: number
  shard_bits: number
  minishard_index_encoding: 'raw' | 'gzip'
  data_encoding: 'raw' | 'gzip'
}

export type PrecomputedEncoding =
  | 'raw'
  | 'jpeg'
  | 'png'
  | 'compressed_segmentation'
  | 'compresso'
  | 'jxl'

export type PrecomputedDataType =
  | 'uint8'
  | 'int8'
  | 'uint16'
  | 'int16'
  | 'uint32'
  | 'int32'
  | 'uint64'
  | 'float32'

/** One scale (pyramid level) as stated in `info`. */
export interface PrecomputedScale {
  key: string
  /** Voxels `[x, y, z]`. */
  size: [number, number, number]
  /** Nanometres per voxel `[x, y, z]`. */
  resolution: [number, number, number]
  /** First voxel `[x, y, z]` (default 0): chunk file names are in these coordinates. */
  voxelOffset: [number, number, number]
  /** The chunk size read (the first `chunk_sizes` entry). */
  chunkSize: [number, number, number]
  encoding: PrecomputedEncoding
  sharding?: PrecomputedSharding
  compressedSegmentationBlockSize?: [number, number, number]
}

export interface PrecomputedInfo {
  type: 'image' | 'segmentation'
  dataType: PrecomputedDataType
  numChannels: number
  /** Finest first, as stated. */
  scales: PrecomputedScale[]
  /** Relative path of the mesh set, for a segmentation. */
  mesh?: string
  /** Relative path of the skeleton set, for a segmentation. */
  skeletons?: string
}

const DATA_TYPES = new Set<string>([
  'uint8',
  'int8',
  'uint16',
  'int16',
  'uint32',
  'int32',
  'uint64',
  'float32',
])

const ENCODINGS = new Set<string>([
  'raw',
  'jpeg',
  'png',
  'compressed_segmentation',
  'compresso',
  'jxl',
])

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function vec3(
  v: unknown,
  what: string,
  integer: boolean,
): [number, number, number] {
  if (
    !Array.isArray(v) ||
    v.length !== 3 ||
    !v.every(
      (n) =>
        typeof n === 'number' &&
        Number.isFinite(n) &&
        (!integer || Number.isInteger(n)),
    )
  )
    throw new Error(
      `precomputed info: ${what} must be 3 ${integer ? 'integers' : 'numbers'}`,
    )
  return [v[0], v[1], v[2]]
}

function parseSharding(v: unknown, where: string): PrecomputedSharding {
  if (!isRecord(v) || v['@type'] !== 'neuroglancer_uint64_sharded_v1')
    throw new Error(
      `precomputed info: ${where} sharding is not neuroglancer_uint64_sharded_v1`,
    )
  const bits = (name: string, max: number): number => {
    const n = v[name] ?? 0
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > max)
      throw new Error(
        `precomputed info: ${where} sharding ${name} must be an integer in [0, ${max}]`,
      )
    return n
  }
  const hash = v.hash
  if (hash !== 'identity' && hash !== 'murmurhash3_x86_128')
    throw new Error(
      `precomputed info: ${where} sharding hash '${String(hash)}' is not supported`,
    )
  const encoding = (name: string): 'raw' | 'gzip' => {
    const e = v[name] ?? 'raw'
    if (e !== 'raw' && e !== 'gzip')
      throw new Error(
        `precomputed info: ${where} sharding ${name} '${String(e)}' is not supported`,
      )
    return e
  }
  const minishard = bits('minishard_bits', 32)
  const shard = bits('shard_bits', 32)
  if (minishard + shard > 64)
    throw new Error(
      `precomputed info: ${where} sharding uses more than 64 bits`,
    )
  return {
    '@type': 'neuroglancer_uint64_sharded_v1',
    preshift_bits: bits('preshift_bits', 64),
    hash,
    minishard_bits: minishard,
    shard_bits: shard,
    minishard_index_encoding: encoding('minishard_index_encoding'),
    data_encoding: encoding('data_encoding'),
  }
}

/** Parse and check an `info` object (a volume's, not a mesh or skeleton set's). */
export function parsePrecomputedInfo(json: unknown): PrecomputedInfo {
  if (!isRecord(json)) throw new Error('precomputed info: not a JSON object')
  const atType = json['@type']
  if (atType !== undefined && atType !== 'neuroglancer_multiscale_volume')
    throw new Error(
      `precomputed info: @type '${String(atType)}' is not a volume`,
    )
  const type = json.type
  if (type !== 'image' && type !== 'segmentation')
    throw new Error(
      `precomputed info: type '${String(type)}' is not image or segmentation`,
    )
  const dataType = json.data_type
  if (typeof dataType !== 'string' || !DATA_TYPES.has(dataType))
    throw new Error(
      `precomputed info: data_type '${String(dataType)}' is not supported`,
    )
  const numChannels = json.num_channels
  if (
    typeof numChannels !== 'number' ||
    !Number.isInteger(numChannels) ||
    numChannels < 1
  )
    throw new Error('precomputed info: num_channels must be a positive integer')
  if (!Array.isArray(json.scales) || json.scales.length === 0)
    throw new Error('precomputed info: no scales')
  const scales = json.scales.map((s: unknown, i: number): PrecomputedScale => {
    const where = `scale ${i}`
    if (!isRecord(s))
      throw new Error(`precomputed info: ${where} is not an object`)
    if (typeof s.key !== 'string' || s.key === '')
      throw new Error(`precomputed info: ${where} has no key`)
    const encoding = s.encoding
    if (typeof encoding !== 'string' || !ENCODINGS.has(encoding))
      throw new Error(
        `precomputed info: ${where} encoding '${String(encoding)}' is not known`,
      )
    if (!Array.isArray(s.chunk_sizes) || s.chunk_sizes.length === 0)
      throw new Error(`precomputed info: ${where} has no chunk_sizes`)
    const size = vec3(s.size, `${where} size`, true)
    const chunkSize = vec3(s.chunk_sizes[0], `${where} chunk_sizes[0]`, true)
    if (size.some((n) => n < 1) || chunkSize.some((n) => n < 1))
      throw new Error(
        `precomputed info: ${where} size and chunk size must be positive`,
      )
    const scale: PrecomputedScale = {
      key: s.key,
      size,
      resolution: vec3(s.resolution, `${where} resolution`, false),
      voxelOffset:
        s.voxel_offset === undefined
          ? [0, 0, 0]
          : vec3(s.voxel_offset, `${where} voxel_offset`, true),
      chunkSize,
      encoding: encoding as PrecomputedEncoding,
    }
    if (s.sharding !== undefined && s.sharding !== null) {
      scale.sharding = parseSharding(s.sharding, where)
      if (s.chunk_sizes.length !== 1)
        throw new Error(
          `precomputed info: sharded ${where} must state one chunk size`,
        )
    }
    if (s.compressed_segmentation_block_size !== undefined)
      scale.compressedSegmentationBlockSize = vec3(
        s.compressed_segmentation_block_size,
        `${where} compressed_segmentation_block_size`,
        true,
      )
    return scale
  })
  const info: PrecomputedInfo = {
    type,
    dataType: dataType as PrecomputedDataType,
    numChannels,
    scales,
  }
  if (typeof json.mesh === 'string') info.mesh = json.mesh
  if (typeof json.skeletons === 'string') info.skeletons = json.skeletons
  return info
}

/**
 * An HTTP(S) URL for a Precomputed root as Neuroglancer names it:
 * `precomputed://` is dropped, `gs://bucket/path` reads through
 * storage.googleapis.com and `s3://bucket/path` through the bucket's
 * virtual-hosted S3 endpoint. The result has no trailing slash.
 */
export function precomputedHttpUrl(url: string): string {
  let u = url.trim().replace(/^precomputed:\/\//, '')
  // A Neuroglancer layer URL can carry a '|neuroglancer-precomputed:' pipeline
  // suffix (2024+ URL syntax); the root is what comes before it.
  u = u.split('|')[0]
  // A saved document's bareUrl turns precomputed://gs://b into precomputed://gs//b.
  u = u.replace(/^(gs|s3|https?)\/\/(?!\/)/, '$1://')
  const gs = /^gs:\/\/([^/]+)\/?(.*)$/.exec(u)
  if (gs) u = `https://storage.googleapis.com/${gs[1]}/${gs[2]}`
  const s3 = /^s3:\/\/([^/]+)\/?(.*)$/.exec(u)
  if (s3) u = `https://${s3[1]}.s3.amazonaws.com/${s3[2]}`
  if (!/^https?:\/\//.test(u) && !u.startsWith('/'))
    throw new Error(`precomputed: '${url}' is not an http(s), gs or s3 URL`)
  return u.replace(/\/+$/, '')
}
