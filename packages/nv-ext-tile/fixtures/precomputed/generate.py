"""Write the Neuroglancer Precomputed test fixtures with TensorStore, an
independent writer, so the reader is checked against the format as Google's
own implementation lays it out rather than against itself.

    pip install tensorstore numpy
    python generate.py <out-dir>

Voxel values are a formula of (scale, x, y, z) that the tests recompute.
"""
import sys
import numpy as np
import tensorstore as ts

out = sys.argv[1] if len(sys.argv) > 1 else '.'


def value(scale, x, y, z, dtype):
    v = (x * 7 + y * 13 + z * 29 + scale * 101) % 251 + 1
    return v.astype(dtype)


def write(name, dtype, scales, sharding, voxel_offset=(0, 0, 0)):
    path = f'{out}/{name}'
    for i, (size, res, chunk) in enumerate(scales):
        spec = {
            'driver': 'neuroglancer_precomputed',
            'kvstore': {'driver': 'file', 'path': path},
            'multiscale_metadata': {
                'type': 'image',
                'data_type': dtype,
                'num_channels': 1,
            },
            'scale_metadata': {
                'size': list(size),
                'resolution': list(res),
                'chunk_size': list(chunk),
                'encoding': 'raw',
                'voxel_offset': [o // (2 ** i) for o in voxel_offset],
            },
            'create': True,
        }
        if sharding:
            spec['scale_metadata']['sharding'] = sharding
        store = ts.open(spec).result()
        x, y, z = np.meshgrid(
            np.arange(size[0]), np.arange(size[1]), np.arange(size[2]), indexing='ij'
        )
        data = value(i, x, y, z, np.dtype(dtype))[..., np.newaxis]
        store[...] = data  # domain is offset; assign the whole array
        print(name, i, size, store.domain)


sharding = {
    '@type': 'neuroglancer_uint64_sharded_v1',
    'preshift_bits': 1,
    'hash': 'murmurhash3_x86_128',
    'minishard_bits': 2,
    'shard_bits': 2,
    'minishard_index_encoding': 'gzip',
    'data_encoding': 'gzip',
}
write(
    'sharded-u8',
    'uint8',
    [((70, 45, 21), (8, 8, 40), (16, 16, 8)), ((35, 23, 21), (16, 16, 40), (16, 16, 8))],
    sharding,
)
write(
    'unsharded-u16',
    'uint16',
    [((33, 20, 9), (4, 4, 40), (8, 8, 4)), ((17, 10, 9), (8, 8, 40), (8, 8, 4))],
    None,
    voxel_offset=(10, 6, 0),
)
