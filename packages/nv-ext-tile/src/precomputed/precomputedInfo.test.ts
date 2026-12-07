import { describe, expect, test } from 'bun:test'
import { parsePrecomputedInfo, precomputedHttpUrl } from './precomputedInfo'

const minimal = {
  '@type': 'neuroglancer_multiscale_volume',
  type: 'image',
  data_type: 'uint8',
  num_channels: 1,
  scales: [
    {
      key: '8_8_40',
      size: [10, 10, 10],
      resolution: [8, 8, 40],
      chunk_sizes: [[4, 4, 4]],
      encoding: 'jpeg',
    },
  ],
}

describe('precomputedHttpUrl', () => {
  test('Neuroglancer URL forms', () => {
    expect(
      precomputedHttpUrl(
        'precomputed://https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/minnie/minnie65/em',
      ),
    ).toBe(
      'https://bossdb-open-data.s3.amazonaws.com/iarpa_microns/minnie/minnie65/em',
    )
    expect(
      precomputedHttpUrl(
        'precomputed://gs://iarpa_microns/minnie/minnie65/seg_m1300/',
      ),
    ).toBe(
      'https://storage.googleapis.com/iarpa_microns/minnie/minnie65/seg_m1300',
    )
    expect(precomputedHttpUrl('s3://bucket/a/b')).toBe(
      'https://bucket.s3.amazonaws.com/a/b',
    )
    expect(precomputedHttpUrl('gs://b/x|neuroglancer-precomputed:')).toBe(
      'https://storage.googleapis.com/b/x',
    )
  })

  test('refuses other schemes', () => {
    expect(() => precomputedHttpUrl('ftp://x/y')).toThrow(
      'not an http(s), gs or s3 URL',
    )
  })
})

describe('parsePrecomputedInfo', () => {
  test('defaults voxel_offset and keeps the first chunk size', () => {
    const info = parsePrecomputedInfo(minimal)
    expect(info.scales[0].voxelOffset).toEqual([0, 0, 0])
    expect(info.scales[0].chunkSize).toEqual([4, 4, 4])
    expect(info.scales[0].sharding).toBeUndefined()
  })

  test('reads sharding and the segmentation fields', () => {
    const info = parsePrecomputedInfo({
      ...minimal,
      type: 'segmentation',
      data_type: 'uint64',
      mesh: 'mesh',
      scales: [
        {
          ...minimal.scales[0],
          encoding: 'compressed_segmentation',
          compressed_segmentation_block_size: [8, 8, 8],
          sharding: {
            '@type': 'neuroglancer_uint64_sharded_v1',
            hash: 'murmurhash3_x86_128',
            preshift_bits: 9,
            minishard_bits: 6,
            shard_bits: 17,
            data_encoding: 'gzip',
            minishard_index_encoding: 'gzip',
          },
        },
      ],
    })
    expect(info.mesh).toBe('mesh')
    expect(info.scales[0].sharding?.shard_bits).toBe(17)
    expect(info.scales[0].compressedSegmentationBlockSize).toEqual([8, 8, 8])
  })

  test('refuses what it cannot read', () => {
    expect(() =>
      parsePrecomputedInfo({ ...minimal, data_type: 'float64' }),
    ).toThrow('data_type')
    expect(() => parsePrecomputedInfo({ ...minimal, scales: [] })).toThrow(
      'no scales',
    )
    expect(() =>
      parsePrecomputedInfo({
        ...minimal,
        scales: [{ ...minimal.scales[0], sharding: { '@type': 'other' } }],
      }),
    ).toThrow('sharding')
    expect(() =>
      parsePrecomputedInfo({
        ...minimal,
        '@type': 'neuroglancer_multilod_draco',
      }),
    ).toThrow('is not a volume')
  })
})
