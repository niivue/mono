/**
 * In-memory Zarr v2 stores: raw (uncompressed) little-endian chunks, which
 * is all zarrita needs to exercise the read path without a network or codec.
 */

import { json, zarray, zattrs } from '../zarr/n5Store'

export const ZYX_AXES = [
  { name: 'z', type: 'space', unit: 'micrometer' },
  { name: 'y', type: 'space', unit: 'micrometer' },
  { name: 'x', type: 'space', unit: 'micrometer' },
]

/** t=2 c=2 z=2 y=3 x=4 uint16, each voxel encoding its own coordinates. */
export function tczyxVoxels(): Uint16Array {
  const fine = new Uint16Array(2 * 2 * 2 * 3 * 4)
  let i = 0
  for (let t = 0; t < 2; t++) {
    for (let c = 0; c < 2; c++) {
      for (let z = 0; z < 2; z++) {
        for (let y = 0; y < 3; y++) {
          for (let x = 0; x < 4; x++) {
            fine[i] = t * 10000 + c * 1000 + z * 100 + y * 10 + x
            i += 1
          }
        }
      }
    }
  }
  return fine
}

/** A 3D store whose axes are declared x, y, z, the Human Organ Atlas way. */
export function makeXyzStore(): Map<string, Uint8Array> {
  const store = new Map<string, Uint8Array>()
  store.set('/.zgroup', json({ zarr_format: 2 }))
  store.set(
    '/.zattrs',
    zattrs(
      [
        { name: 'x', type: 'space', unit: 'micrometer' },
        { name: 'y', type: 'space', unit: 'micrometer' },
        { name: 'z', type: 'space', unit: 'micrometer' },
      ],
      [[1, 1, 1]],
    ),
  )
  // C order over declared (x, y, z): z varies fastest in storage.
  const data = new Uint16Array(2 * 3 * 4)
  let i = 0
  for (let x = 0; x < 2; x++) {
    for (let y = 0; y < 3; y++) {
      for (let z = 0; z < 4; z++) {
        data[i] = x * 100 + y * 10 + z
        i += 1
      }
    }
  }
  store.set('/0/.zarray', zarray([2, 3, 4], '<u2'))
  store.set('/0/0.0.0', new Uint8Array(data.buffer))
  return store
}
