import { describe, expect, test } from 'bun:test'
import { ByteLru } from '@niivue/niivue'
import * as zarr from '@niivue/zarrita-rs/inline'
import { omeZarrChunkedSource } from './omeZarrChunkedSource'
import { openOmeZarr } from './omeZarrLoader'

function jsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value))
}

function zarray(shape: number[], chunks: number[], dtype: string): Uint8Array {
  return jsonBytes({
    zarr_format: 2,
    shape,
    chunks,
    dtype,
    compressor: null,
    fill_value: 0,
    order: 'C',
    filters: null,
  })
}

function zattrs(axes: unknown[], scales: number[][]): Uint8Array {
  return jsonBytes({
    multiscales: [
      {
        version: '0.4',
        axes,
        datasets: scales.map((scale, index) => ({
          path: String(index),
          coordinateTransformations: [{ type: 'scale', scale }],
        })),
      },
    ],
  })
}

const ZYX_AXES = [
  { name: 'z', type: 'space', unit: 'micrometer' },
  { name: 'y', type: 'space', unit: 'micrometer' },
  { name: 'x', type: 'space', unit: 'micrometer' },
]

/**
 * A 3D zyx store, z=4 y=3 x=4 uint16 in 2x2x2 chunks (edge chunks padded, as
 * zarr v2 stores them), each voxel encoding its own coordinates. A brick read
 * that crosses chunk boundaries proves zarrita's assembly and the adapter's
 * region logic together.
 */
function makeChunkedZyxStore(): Map<string, Uint8Array> {
  const store = new Map<string, Uint8Array>()
  store.set('/.zgroup', jsonBytes({ zarr_format: 2 }))
  store.set('/.zattrs', zattrs(ZYX_AXES, [[2, 0.5, 0.5]]))
  store.set('/0/.zarray', zarray([4, 3, 4], [2, 2, 2], '<u2'))
  for (let cz = 0; cz < 2; cz++) {
    for (let cy = 0; cy < 2; cy++) {
      for (let cx = 0; cx < 2; cx++) {
        const chunk = new Uint16Array(2 * 2 * 2)
        let i = 0
        for (let z = cz * 2; z < cz * 2 + 2; z++) {
          for (let y = cy * 2; y < cy * 2 + 2; y++) {
            for (let x = cx * 2; x < cx * 2 + 2; x++) {
              chunk[i] = z < 4 && y < 3 && x < 4 ? z * 100 + y * 10 + x : 0
              i += 1
            }
          }
        }
        store.set(`/0/${cz}.${cy}.${cx}`, new Uint8Array(chunk.buffer))
      }
    }
  }
  return store
}

/** A 5D tczyx store, single chunk, with a coarse second level. */
function makeTczyxStore(): Map<string, Uint8Array> {
  const store = new Map<string, Uint8Array>()
  store.set('/.zgroup', jsonBytes({ zarr_format: 2 }))
  store.set(
    '/.zattrs',
    zattrs(
      [
        { name: 't', type: 'time' },
        { name: 'c', type: 'channel' },
        ...ZYX_AXES,
      ],
      [
        [1, 1, 1, 1, 1],
        [1, 1, 1, 2, 2],
      ],
    ),
  )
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
  store.set('/0/.zarray', zarray([2, 2, 2, 3, 4], [2, 2, 2, 3, 4], '<u2'))
  store.set('/0/0.0.0.0.0', new Uint8Array(fine.buffer))
  store.set('/1/.zarray', zarray([2, 2, 2, 2, 2], [2, 2, 2, 2, 2], '<u2'))
  store.set(
    '/1/0.0.0.0.0',
    new Uint8Array(new Uint16Array(2 * 2 * 2 * 2 * 2).buffer),
  )
  return store
}

/** A 3D store whose axes are declared x, y, z, the Human Organ Atlas way. */
function makeXyzStore(): Map<string, Uint8Array> {
  const store = new Map<string, Uint8Array>()
  store.set('/.zgroup', jsonBytes({ zarr_format: 2 }))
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
  store.set('/0/.zarray', zarray([2, 3, 4], [2, 3, 4], '<u2'))
  store.set('/0/0.0.0', new Uint8Array(data.buffer))
  return store
}

function voxels(bytes: Uint8Array): Uint16Array {
  return new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)
}

// Read-logic tests address stored indices; placement has its own tests.
const STORED = { storedOrder: true }

describe('omeZarrChunkedSource', () => {
  test('describes levels in display terms with dataset indices', async () => {
    const source = omeZarrChunkedSource(await openOmeZarr(makeTczyxStore()))
    expect(source.datatypeCode).toBe(512) // DT_UINT16
    expect(source.levels).toEqual([
      { level: 0, shape: [4, 3, 2], spacing: [1, 1, 1] },
      { level: 1, shape: [2, 2, 2], spacing: [2, 2, 1] },
    ])
    expect(source.zarr.channelCount).toBe(2)
    expect(source.xyztUnits).toBe(3 | 8) // um + sec
  })

  test('reads an interior brick across chunk boundaries', async () => {
    const source = omeZarrChunkedSource(
      await openOmeZarr(makeChunkedZyxStore()),
      STORED,
    )
    const bytes = await source.fetchChunk({
      levelIndex: 0,
      texOrigin: [1, 1, 1],
      texDims: [2, 2, 2],
      bytesPerVoxel: 2,
    })
    expect(bytes.byteLength).toBe(2 * 2 * 2 * 2)
    const out = voxels(bytes)
    for (let z = 0; z < 2; z++) {
      for (let y = 0; y < 2; y++) {
        for (let x = 0; x < 2; x++) {
          expect(out[x + y * 2 + z * 4]).toBe(
            (z + 1) * 100 + (y + 1) * 10 + (x + 1),
          )
        }
      }
    }
  })

  test('zero-pads a brick that runs past the level bounds', async () => {
    const source = omeZarrChunkedSource(
      await openOmeZarr(makeChunkedZyxStore()),
      STORED,
    )
    const bytes = await source.fetchChunk({
      levelIndex: 0,
      texOrigin: [3, 2, 3],
      texDims: [2, 2, 2],
      bytesPerVoxel: 2,
    })
    const out = voxels(bytes)
    // Only [x=3, y=2, z=3] is in bounds; every other voxel is fill.
    expect(out[0]).toBe(3 * 100 + 2 * 10 + 3)
    expect([...out].filter((v) => v !== 0)).toHaveLength(1)
  })

  test('a brick fully outside the level is all fill', async () => {
    const source = omeZarrChunkedSource(
      await openOmeZarr(makeChunkedZyxStore()),
      STORED,
    )
    const bytes = await source.fetchChunk({
      levelIndex: 0,
      texOrigin: [10, 0, 0],
      texDims: [2, 2, 2],
      bytesPerVoxel: 2,
    })
    expect([...voxels(bytes)].every((v) => v === 0)).toBe(true)
  })

  test('pins the requested channel and timepoint', async () => {
    const opened = await openOmeZarr(makeTczyxStore())
    const source = omeZarrChunkedSource(opened, {
      ...STORED,
      channel: 1,
      timepoint: 1,
    })
    const bytes = await source.fetchChunk({
      levelIndex: 0,
      texOrigin: [0, 0, 0],
      texDims: [4, 3, 2],
      bytesPerVoxel: 2,
    })
    const out = voxels(bytes)
    expect(out[0]).toBe(11000)
    expect(out[out.length - 1]).toBe(11000 + 100 + 20 + 3)
  })

  test('streams the first active channel by default', async () => {
    const opened = await openOmeZarr(makeTczyxStore())
    opened.info.channels = [{ ...opened.info.channels[0], active: false }]
    const source = omeZarrChunkedSource(opened, STORED)
    expect(source.channel).toBe(1)
    const bytes = await source.fetchChunk({
      levelIndex: 0,
      texOrigin: [0, 0, 0],
      texDims: [4, 3, 2],
      bytesPerVoxel: 2,
    })
    expect(voxels(bytes)[0]).toBe(1000)
  })

  test('transposes an x y z-ordered store to x-fastest bricks', async () => {
    const source = omeZarrChunkedSource(
      await openOmeZarr(makeXyzStore()),
      STORED,
    )
    expect(source.levels[0].shape).toEqual([2, 3, 4])
    const bytes = await source.fetchChunk({
      levelIndex: 0,
      texOrigin: [0, 1, 1],
      texDims: [2, 2, 2],
      bytesPerVoxel: 2,
    })
    const out = voxels(bytes)
    for (let z = 0; z < 2; z++) {
      for (let y = 0; y < 2; y++) {
        for (let x = 0; x < 2; x++) {
          expect(out[x + y * 2 + z * 4]).toBe(x * 100 + (y + 1) * 10 + (z + 1))
        }
      }
    }
  })

  test('turns a store without an affine to row 0 at the top, turning its translation', async () => {
    const store = makeChunkedZyxStore()
    // diag(1, -1, -1): y and z run reversed, so the residual affine stays
    // positive and stored voxel 0 sits at the top (max y) and front (max z).
    // biome-ignore format: 4x4 matrix
    expect(omeZarrChunkedSource(await openOmeZarr(store)).affine).toEqual([
      0.5, 0, 0, 0,
      0, 0.5, 0, -1,
      0, 0, 2, -6,
      0, 0, 0, 1,
    ])
    const attrs = JSON.parse(new TextDecoder().decode(store.get('/.zattrs')))
    attrs.multiscales[0].datasets[0].coordinateTransformations.push({
      type: 'translation',
      translation: [1, 2, 3],
    })
    store.set('/.zattrs', jsonBytes(attrs))
    // A translation is turned with the axes: y -2, z -1.
    // biome-ignore format: 4x4 matrix
    expect(omeZarrChunkedSource(await openOmeZarr(store)).affine).toEqual([
      0.5, 0, 0, 3,
      0, 0.5, 0, -3,
      0, 0, 2, -7,
      0, 0, 0, 1,
    ])
  })

  test('places a store by its RFC-4 orientations, swapping and flipping axes', async () => {
    const store = makeChunkedZyxStore()
    const way = (value: string) => ({ type: 'anatomical', value })
    const open = async (z: string, y: string, x: string) => {
      const axes = [
        { ...ZYX_AXES[0], orientation: way(z) },
        { ...ZYX_AXES[1], orientation: way(y) },
        { ...ZYX_AXES[2], orientation: way(x) },
      ]
      store.set('/.zattrs', zattrs(axes, [[2, 0.5, 0.5]]))
      return omeZarrChunkedSource(await openOmeZarr(store))
    }
    const source = await open(
      'anterior-to-posterior',
      'inferior-to-superior',
      'right-to-left',
    )
    // Stored z runs A to P and y I to S: shown y is stored z, shown z stored y.
    expect(source.order).toEqual({ x: 2, y: 0, z: 1 })
    // biome-ignore format: 4x4 matrix
    expect(source.affine).toEqual([
      0.5, 0, 0, -1.5,
      0, 2, 0, -6,
      0, 0, 0.5, 0,
      0, 0, 0, 1,
    ])
    // A coronal 2D image: its missing axis lands on display y, not z.
    const coronal = new Map<string, Uint8Array>()
    coronal.set('/.zgroup', jsonBytes({ zarr_format: 2 }))
    coronal.set(
      '/.zattrs',
      zattrs(
        [
          { ...ZYX_AXES[1], orientation: way('inferior-to-superior') },
          { ...ZYX_AXES[2], orientation: way('left-to-right') },
        ],
        [[1, 1]],
      ),
    )
    coronal.set('/0/.zarray', zarray([2, 2], [2, 2], '<u2'))
    coronal.set('/0/0.0', new Uint8Array(new Uint16Array([1, 2, 3, 4]).buffer))
    const slab = omeZarrChunkedSource(await openOmeZarr(coronal))
    expect(slab.levels[0].shape).toEqual([2, 1, 2])
    const read = await slab.fetchChunk({
      levelIndex: 0,
      texOrigin: [0, 0, 0],
      texDims: [2, 1, 2],
      bytesPerVoxel: 2,
    })
    expect([...voxels(read)]).toEqual([1, 2, 3, 4])
    // A stated L/R survives quadruped terms on the other axes (Allen mouse):
    // x right-to-left reverses x, which flips z to keep handedness.
    const mouse = await open(
      'rostral-to-caudal',
      'dorsal-to-ventral',
      'right-to-left',
    )
    // biome-ignore format: 4x4 matrix
    expect(mouse.affine).toEqual([
      0.5, 0, 0, -1.5,
      0, 0.5, 0, -1,
      0, 0, 2, 0,
      0, 0, 0, 1,
    ])
  })

  test('presents a 0.6 affine store in RAS order, flipping where needed', async () => {
    // zyx z=2 y=3 x=4 mm voxels; the affine sends stored z to -R, x to A and
    // y to S, so display x is stored z reversed, y is stored x, z stored y.
    const store = new Map<string, Uint8Array>()
    store.set('/.zgroup', jsonBytes({ zarr_format: 2 }))
    const axes = ZYX_AXES.map((a) => ({ ...a, unit: 'millimeter' }))
    store.set(
      '/.zattrs',
      jsonBytes({
        ome: {
          version: '0.6',
          multiscales: [
            {
              coordinateSystems: [
                // k, j, i: intrinsic axes map to x, y, z by position.
                {
                  name: 'intrinsic',
                  axes: axes.map((a, i) => ({ ...a, name: 'kji'[i] })),
                },
                { name: 'scanner', axes },
              ],
              datasets: [
                {
                  path: '0',
                  coordinateTransformations: [
                    {
                      type: 'sequence',
                      input: { path: '0' },
                      output: { name: 'intrinsic' },
                      transformations: [
                        { type: 'scale', scale: [1, 1, 1] },
                        { type: 'translation', translation: [0, 0, 0] },
                      ],
                    },
                  ],
                },
              ],
              coordinateTransformations: [
                {
                  type: 'affine',
                  input: { name: 'intrinsic' },
                  output: { name: 'scanner' },
                  // rows world z, y, x; columns intrinsic z, y, x, 1
                  affine: [
                    [0, 1, 0, 0],
                    [0, 0, 1, 0],
                    [-1, 0, 0, 5],
                  ],
                },
              ],
            },
          ],
        },
      }),
    )
    const data = new Uint16Array(2 * 3 * 4)
    for (let i = 0; i < data.length; i++) {
      data[i] =
        Math.floor(i / 12) * 100 + (Math.floor(i / 4) % 3) * 10 + (i % 4)
    }
    store.set('/0/.zarray', zarray([2, 3, 4], [2, 3, 4], '<u2'))
    store.set('/0/0.0.0', new Uint8Array(data.buffer))

    const opened = await openOmeZarr(store)
    // Slide workers read tiles in stored order, whatever the affine says.
    expect(
      omeZarrChunkedSource(opened, { storedOrder: true }).levels[0].shape,
    ).toEqual([4, 3, 2])
    const source = omeZarrChunkedSource(opened)
    expect(source.levels[0].shape).toEqual([2, 4, 3])
    // A millimetre store reaches core in mm: R = -(1 - x) + 5
    expect(source.xyztUnits).toBe(10)
    // biome-ignore format: 4x4 matrix
    expect(source.affine).toEqual([
      1, 0, 0, 4,
      0, 1, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ])
    // Runs one voxel past x, so the flipped clamp is exercised too.
    const out = voxels(
      await source.fetchChunk({
        levelIndex: 0,
        texOrigin: [1, 0, 0],
        texDims: [2, 4, 3],
        bytesPerVoxel: 2,
      }),
    )
    for (let z = 0; z < 3; z++) {
      for (let y = 0; y < 4; y++) {
        expect(out[y * 2 + z * 8]).toBe(z * 10 + y) // stored z = 1 - 1
        expect(out[1 + y * 2 + z * 8]).toBe(0)
      }
    }
  })

  test('validates its inputs before any read', async () => {
    const opened = await openOmeZarr(makeTczyxStore())
    expect(() => omeZarrChunkedSource(opened, { channel: 2 })).toThrow(
      'channel 2 is out of range',
    )
    expect(() => omeZarrChunkedSource(opened, { timepoint: 9 })).toThrow(
      'timepoint 9 is out of range',
    )
    const source = omeZarrChunkedSource(opened)
    await expect(
      source.fetchChunk({
        levelIndex: 5,
        texOrigin: [0, 0, 0],
        texDims: [1, 1, 1],
        bytesPerVoxel: 2,
      }),
    ).rejects.toThrow('level index 5 is out of range')
    await expect(
      source.fetchChunk({
        levelIndex: 0,
        texOrigin: [0, 0, 0],
        texDims: [1, 1, 1],
        bytesPerVoxel: 4,
      }),
    ).rejects.toThrow('4 bytes/voxel')
  })

  test('rejects a pyramid whose levels disagree on dtype', async () => {
    const store = makeTczyxStore()
    store.set('/1/.zarray', zarray([2, 2, 2, 2, 2], [2, 2, 2, 2, 2], '<u1'))
    const opened = await openOmeZarr(store)
    expect(() => omeZarrChunkedSource(opened)).toThrow('mixed level dtypes')
  })
})

describe('zarr byte cache', () => {
  test('with zarrita byte caching, an absent chunk is fetched once', async () => {
    const backing = makeChunkedZyxStore()
    backing.delete('/0/1.1.1') // the chunk holding the far corner
    const reads = new Map<string, number>()
    const counting = {
      async get(key: `/${string}`): Promise<Uint8Array | undefined> {
        reads.set(key, (reads.get(key) ?? 0) + 1)
        return backing.get(key)
      },
    }
    const store = zarr.withByteCaching(counting, {
      cache: new ByteLru<string, Uint8Array | undefined>(1024 * 1024),
    })
    const source = omeZarrChunkedSource(await openOmeZarr(store), STORED)
    const read = () =>
      source.fetchChunk({
        levelIndex: 0,
        texOrigin: [0, 2, 2],
        texDims: [4, 1, 2],
        bytesPerVoxel: 2,
      })
    const first = await read()
    // The absent chunk (x >= 2) reads as fill; present neighbours contribute.
    expect(voxels(first)[0]).toBe(2 * 100 + 2 * 10 + 0)
    expect(voxels(first)[1]).toBe(2 * 100 + 2 * 10 + 1)
    expect(voxels(first)[2]).toBe(0)
    await read()
    await read()
    expect(reads.get('/0/1.1.1')).toBe(1)
  })
})

test('T6: only a credential-free URL persists (no query, userinfo or custom fetch)', async () => {
  const { persistable } = await import('./omeZarrChunkedSource')
  expect(persistable('https://s3.example/a.zarr', {})).toBe(true)
  expect(persistable('https://s3.example/a.zarr?token=x', {})).toBe(false)
  expect(persistable('https://u:p@s3.example/a.zarr', {})).toBe(false)
  expect(persistable('blob:https://app/x', {})).toBe(false)
  expect(
    persistable('https://s3.example/a.zarr', {
      fetch: (u, init) => fetch(u, init),
    }),
  ).toBe(false)
})
