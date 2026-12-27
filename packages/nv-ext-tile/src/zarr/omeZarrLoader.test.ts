import { describe, expect, test } from 'bun:test'
import { channelColormapsFor } from '@niivue/niivue'
import { makeXyzStore, tczyxVoxels, ZYX_AXES } from '../testing/zarr'
import { json as jsonBytes, zarray, zattrs } from './n5Store'
import { omeZarrChunkedSource } from './omeZarrChunkedSource'
import {
  countingFetch,
  defaultOmeZarrLevel,
  fetchOmeZarr,
  omeZarrBlockToDisplay,
  omeZarrChannelFile,
  omeZarrChannelName,
  omeZarrChannelOptions,
  omeZarrFetchStore,
  omeZarrVolumesFrom,
  openOmeZarr,
} from './omeZarrLoader'

/**
 * A 5D tczyx store: t=2, c=2, z=2, y=3, x=4 uint16, plus a coarse level.
 * Every voxel encodes its own coordinates, so a load proves exactly which
 * hyperslab was read and in which order it was laid out.
 */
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
        [1, 1, 2, 0.5, 0.5],
        [1, 1, 2, 1, 1],
      ],
      {
        omero: {
          channels: [
            {
              label: 'nuclei',
              color: '00FF00',
              window: { start: 0, end: 1500, min: 0, max: 65535 },
            },
            {
              label: 'membrane',
              color: 'FF0000',
              window: { start: 100, end: 3000, min: 0, max: 65535 },
            },
          ],
        },
      },
    ),
  )

  const fine = tczyxVoxels()
  store.set('/0/.zarray', zarray([2, 2, 2, 3, 4], '<u2'))
  store.set('/0/0.0.0.0.0', new Uint8Array(fine.buffer))

  const coarse = new Uint16Array(2 * 2 * 1 * 2 * 2)
  store.set('/1/.zarray', zarray([2, 2, 1, 2, 2], '<u2'))
  store.set('/1/0.0.0.0.0', new Uint8Array(coarse.buffer))
  return store
}

/** World box [min, max] per axis of an axis-aligned NIfTI `File` (srow_x/y/z). */
async function fileWorldBox(file: File): Promise<number[][]> {
  const view = new DataView(await file.arrayBuffer())
  return [0, 1, 2].map((a) => {
    const n = view.getInt16(42 + 2 * a, true)
    const s = view.getFloat32(280 + 16 * a + 4 * a, true)
    const o = view.getFloat32(280 + 16 * a + 12, true)
    // A reversed axis (negative s) runs high to low.
    return [o - 0.5 * s, o + (n - 0.5) * s].sort((p, q) => p - q)
  })
}

/** The voxel payload of a produced NIfTI `File` (352-byte header assumed). */
async function fileVoxels(file: File): Promise<Uint16Array> {
  const buffer = await file.arrayBuffer()
  return new Uint16Array(buffer.slice(352))
}

describe('openOmeZarr', () => {
  test('describes the pyramid in display terms', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    expect(source.levels).toHaveLength(2)
    expect(source.channelCount).toBe(2)
    expect(source.timepointCount).toBe(2)
    expect(source.levels[0].dtype).toBe('uint16')
    expect(source.levels[0].dims).toEqual([4, 3, 2])
    expect(source.levels[0].spacingUm).toEqual([0.5, 0.5, 2])
    expect(source.levels[0].channelBytes).toBe(4 * 3 * 2 * 2)
    expect(source.levels[1].dims).toEqual([2, 2, 1])
    expect(omeZarrChannelName(source, 0)).toBe('nuclei')
    expect(omeZarrChannelName(source, 1)).toBe('membrane')
    expect(
      channelColormapsFor(source.info.channels.map((c) => c.color)),
    ).toEqual(['green', 'red'])
  })

  test('a known zarrVersion skips the v3 probe', async () => {
    const map = makeTczyxStore()
    const asked: string[] = []
    const spy = {
      get: (key: string) => {
        asked.push(key)
        return map.get(key)
      },
    }
    await openOmeZarr(spy)
    expect(asked).toContain('/zarr.json')
    asked.length = 0
    const source = await openOmeZarr(spy, { zarrVersion: 2 })
    expect(source.levels).toHaveLength(2)
    expect(asked.some((key) => key.endsWith('zarr.json'))).toBe(false)
  })

  test('rejects a store whose root is an array', async () => {
    const store = new Map<string, Uint8Array>()
    store.set('/.zarray', zarray([2, 2], '<u2'))
    store.set('/0.0', new Uint8Array(8))
    await expect(openOmeZarr(store)).rejects.toThrow('not a group')
  })
})

describe('openOmeZarr level selection', () => {
  test('opens only the requested dataset indices, keeping their labels', async () => {
    const source = await openOmeZarr(makeTczyxStore(), { levels: [1] })
    expect(source.levels).toHaveLength(1)
    expect(source.levels[0].datasetIndex).toBe(1)
    expect(source.levels[0].dims).toEqual([2, 2, 1])
    expect(() => source.levels[0]).not.toThrow()
    await expect(
      openOmeZarr(makeTczyxStore(), { levels: [7] }),
    ).rejects.toThrow('level 7 is out of range')
  })

  test('a missing level throws unless ignoreMissingLevels is set', async () => {
    const store = makeTczyxStore()
    store.delete('/1/.zarray')
    await expect(openOmeZarr(store)).rejects.toThrow()
    const source = await openOmeZarr(store, { ignoreMissingLevels: true })
    expect(source.levels.map((l) => l.datasetIndex)).toEqual([0])
    store.delete('/0/.zarray')
    await expect(
      openOmeZarr(store, { ignoreMissingLevels: true }),
    ).rejects.toThrow('none of the requested levels are present')
  })

  test('a v2 store is opened version-pinned, with no v3 probes per level', async () => {
    const backing = makeTczyxStore()
    const reads: string[] = []
    const counting = {
      get(key: `/${string}`): Uint8Array | undefined {
        reads.push(key)
        return backing.get(key)
      },
    }
    await openOmeZarr(counting)
    // The root pays one v3 probe; the level arrays must not.
    expect(reads.filter((k) => k.endsWith('zarr.json'))).toEqual(['/zarr.json'])
  })
  test('an HTML fallback page or an S3 403 reads as a missing key', async () => {
    const store = makeTczyxStore()
    // A dev server answers every missing path with its index page.
    const fetchImpl = async (url: string) => {
      const bytes = store.get(new URL(url).pathname.slice(2) as `/${string}`)
      return bytes
        ? new Response(bytes as Uint8Array<ArrayBuffer>)
        : new Response('<!doctype html>', {
            headers: { 'content-type': 'text/html' },
          })
    }
    const source = await fetchOmeZarr('http://x/s', { fetch: fetchImpl })
    expect(source.levels.length).toBeGreaterThan(0)
    // An HTML error page is still an error, not a missing key.
    const outage = omeZarrFetchStore(
      'http://x/s',
      async () =>
        new Response('<h1>503</h1>', {
          status: 503,
          headers: { 'content-type': 'Text/HTML; charset=utf-8' },
        }),
    )
    await expect(outage.get('/zarr.json')).rejects.toThrow()
    // S3 answers an anonymous missing key 403 AccessDenied (HEAD has no body);
    // another code, a credentialed 403, or another host's, is a denial.
    const s3Error =
      (code: string) => async (_url: string, init?: RequestInit) =>
        new Response(
          init?.method === 'HEAD'
            ? null
            : `<Error><Code>${code}</Code></Error>`,
          { status: 403 },
        )
    const denied = s3Error('AccessDenied')
    const s3 = 'https://b.s3.us-east-1.amazonaws.com/v'
    const anon = omeZarrFetchStore(s3, denied, true)
    expect(await anon.get('/0/0.0.0')).toBeUndefined()
    expect(await anon.getRange('/0/c', { suffixLength: 8 })).toBeUndefined()
    const archived = omeZarrFetchStore(s3, s3Error('InvalidObjectState'), true)
    await expect(archived.get('/0/0.0.0')).rejects.toThrow()
    await expect(
      omeZarrFetchStore(s3, denied).get('/0/0.0.0'),
    ).rejects.toThrow()
    const gcs = omeZarrFetchStore(
      'https://storage.googleapis.com/b/v',
      denied,
      true,
    )
    await expect(gcs.get('/0/0.0.0')).rejects.toThrow()
  })

  test('a ranged read answered 200 is rejected; plain GET passes', async () => {
    // A server that ignores Range: every answer is the whole file, 200.
    const store = omeZarrFetchStore(
      'http://x/s',
      async () =>
        new Response(new Uint8Array(64), {
          headers: { 'Content-Length': '64' },
        }),
    )
    expect((await store.get('/zarr.json'))?.length).toBe(64)
    await expect(
      store.getRange('/0/c/0/0', { offset: 0, length: 8 }),
    ).rejects.toThrow('ignored the Range request')
    await expect(
      store.getRange('/0/c/0/0', { suffixLength: 8 }),
    ).rejects.toThrow('ignored the Range request')
  })

  test('a suffix read answered whole or from the head falls back to HEAD + range', async () => {
    const file = Uint8Array.from({ length: 64 }, (_, i) => i)
    // Hosts that serve explicit ranges but mishandle `bytes=-N`: the whole
    // file streamed (no Content-Length), or its head, with Content-Range or
    // with it hidden (cross-origin).
    for (const suffixReply of [
      () => new Response(new Blob([file]).stream()),
      () =>
        new Response(file.slice(0, 8), {
          status: 206,
          headers: { 'Content-Range': 'bytes 0-7/64' },
        }),
      () => new Response(file.slice(0, 8), { status: 206 }),
    ]) {
      let counted = 0
      const fetchImpl = countingFetch(
        async (_url, init) => {
          const range = new Headers(init?.headers).get('range') ?? ''
          if (range.startsWith('bytes=-')) return suffixReply()
          if (init?.method === 'HEAD')
            return new Response(null, { headers: { 'Content-Length': '64' } })
          const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(range) ?? []
          return new Response(file.slice(Number(a), Number(b) + 1), {
            status: 206,
            headers: { 'Content-Range': `bytes ${a}-${b}/64` },
          })
        },
        (n) => {
          counted += n
        },
      )
      const store = omeZarrFetchStore('http://x/s', fetchImpl)
      expect([
        ...((await store.getRange('/0/c/0/0', { suffixLength: 8 })) ?? []),
      ]).toEqual([56, 57, 58, 59, 60, 61, 62, 63])
      // The rejected whole file is cancelled, not read.
      expect(counted).toBeLessThan(64)
    }
  })

  test('a page-relative URL resolves against the page', async () => {
    const urls: string[] = []
    const page = Object.getOwnPropertyDescriptor(globalThis, 'location')
    Object.defineProperty(globalThis, 'location', {
      value: { href: 'http://x/app/index.html' },
      configurable: true,
    })
    try {
      const store = omeZarrFetchStore('./s.zarr', async (url) => {
        urls.push(url)
        return new Response(new Uint8Array(4))
      })
      await store.get('/zarr.json')
    } finally {
      if (page) Object.defineProperty(globalThis, 'location', page)
      else Reflect.deleteProperty(globalThis, 'location')
    }
    expect(urls).toEqual(['http://x/app/s.zarr/zarr.json'])
  })
})

describe('omeZarrVolumesFrom', () => {
  test('loads every channel with its label, colormap and window', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    const volumes = await omeZarrVolumesFrom(source)
    expect(volumes).toHaveLength(2)
    expect(volumes[0].name).toBe('nuclei')
    expect(volumes[0].colormap).toBe('green')
    expect(volumes[0].calMin).toBe(0)
    expect(volumes[0].calMax).toBe(1500)
    expect(volumes[0].isOrientationUnknown).toBe(true)
    expect(volumes[1].name).toBe('membrane')
    expect(volumes[1].calMin).toBe(100)

    const file = volumes[0].url as File
    expect(file.name).toBe('nuclei.nii')
    const voxels = await fileVoxels(file)
    expect(voxels).toHaveLength(4 * 3 * 2)
    // x-fastest layout of channel 0, timepoint 0.
    for (let z = 0; z < 2; z++) {
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 4; x++) {
          expect(voxels[x + y * 4 + z * 12]).toBe(z * 100 + y * 10 + x)
        }
      }
    }
  })

  test('drops a placeholder window and gives white channels distinct ramps', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    // The block Allen's nuc-morph stores carry: white, windowed 0 to 1.
    const placeholder = { start: 0, end: 1, min: 0, max: 1 }
    source.info.channels = source.info.channels.map((channel) => ({
      ...channel,
      color: [255, 255, 255],
      window: placeholder,
    }))
    const volumes = await omeZarrVolumesFrom(source)
    expect(volumes[0].calMin).toBeUndefined()
    expect(volumes[0].calMax).toBeUndefined()
    expect(volumes[1].calMin).toBeUndefined()
    expect(volumes[0].colormap).toBe('gray')
    expect(volumes[1].colormap).toBe('violet')
  })

  test.each([
    [
      'mixed flags (missing counts active)',
      [undefined, false],
      undefined,
      ['nuclei'],
      [true],
    ],
    ['all inactive: channel 0', [false, false], undefined, ['nuclei'], [true]],
    [
      'explicit channels show',
      [false, false],
      [1, 0],
      ['membrane', 'nuclei'],
      [true, true],
    ],
    [
      "'all' hides inactive",
      [false, true],
      'all',
      ['nuclei', 'membrane'],
      [false, true],
    ],
    [
      "'all', all inactive: channel 0",
      [false, false],
      'all',
      ['nuclei', 'membrane'],
      [true, false],
    ],
  ] as const)('%s', async (_, flags, channels, names, visible) => {
    const source = await openOmeZarr(makeTczyxStore())
    source.info.channels = source.info.channels.map((channel, c) => ({
      ...channel,
      active: flags[c] ?? true,
    }))
    const volumes = await omeZarrVolumesFrom(source, {
      channels: channels as number[] | 'all' | undefined,
    })
    expect(volumes.map((v) => v.name)).toEqual([...names])
    expect(volumes.map((v) => v.visible)).toEqual([...visible])
  })

  test('omeZarrChannelOptions matches the loaded volumes', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    const volumes = await omeZarrVolumesFrom(source, { channels: [1] })
    const { url: _url, isOrientationUnknown: _unknown, ...loaded } = volumes[0]
    expect(omeZarrChannelOptions(source, 1, [1])).toEqual(loaded as never)
    expect(omeZarrChannelOptions(source, 1)).toEqual({
      name: 'membrane',
      colormap: 'red',
      calMin: 100,
      calMax: 3000,
      visible: true,
    })
  })

  test('omeZarrChannelOptions defaults `together` to the active channels', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    source.info.channels = source.info.channels.map((channel) => ({
      ...channel,
      color: null,
      active: channel.label === 'membrane',
    }))
    // Palette rotation over [membrane]: membrane first, nuclei appended.
    expect(omeZarrChannelOptions(source, 1)).toMatchObject({
      colormap: 'green',
      visible: true,
    })
    expect(omeZarrChannelOptions(source, 0)).toMatchObject({
      colormap: 'violet',
      visible: false,
    })
  })

  test('a repeated channel gets a ramp per position', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    const volumes = await omeZarrVolumesFrom(source, { channels: [1, 1] })
    expect(volumes.map((v) => v.colormap)).toEqual(['red', 'violet'])
  })

  test('windows against the loaded level dtype', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    source.info.channels[0].window = { start: 0, end: 1, min: 0, max: 1 }
    // Usable on float data, a placeholder on uint16.
    source.levels[1].dtype = 'float32'
    const [coarse] = await omeZarrVolumesFrom(source, {
      channels: [0],
      level: 1,
    })
    expect(coarse.calMax).toBe(1)
    const [fine] = await omeZarrVolumesFrom(source, { channels: [0], level: 0 })
    expect(fine.calMax).toBeUndefined()
  })

  test('reads active flags from the store attributes', async () => {
    const store = makeTczyxStore()
    const attrs = JSON.parse(new TextDecoder().decode(store.get('/.zattrs')))
    attrs.omero.channels[0].active = false
    store.set('/.zattrs', jsonBytes(attrs))
    const source = await openOmeZarr(store)
    expect(source.info.channels.map((c) => c.active)).toEqual([false, true])
    const volumes = await omeZarrVolumesFrom(source)
    expect(volumes.map((v) => v.name)).toEqual(['membrane'])
  })

  test('pins the requested channel and timepoint', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    const volumes = await omeZarrVolumesFrom(source, {
      channels: [1],
      timepoint: 1,
    })
    expect(volumes).toHaveLength(1)
    // Requested channel 1 is first in the list, so it takes palette entry 0.
    expect(volumes[0].colormap).toBe('red')
    const voxels = await fileVoxels(volumes[0].url as File)
    expect(voxels[0]).toBe(11000)
    expect(voxels[4 * 3 * 2 - 1]).toBe(11000 + 100 + 20 + 3)
  })

  test('honours an explicit level and the budget default', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    expect(defaultOmeZarrLevel(source)).toBe(0)
    expect(defaultOmeZarrLevel(source, source.levels[0].channelBytes - 1)).toBe(
      1,
    )
    // Nothing fits: the coarsest.
    expect(defaultOmeZarrLevel(source, 0)).toBe(1)
    const volumes = await omeZarrVolumesFrom(source, { level: 1 })
    const voxels = await fileVoxels(volumes[0].url as File)
    expect(voxels).toHaveLength(2 * 2)
    // Every whole level covers the streamed volume's box.
    const { levels, affine } = omeZarrChunkedSource(source)
    const m = affine ?? []
    const box = levels[0].shape.map((n, a) => [
      m[a * 4 + 3] - 0.5 * m[a * 5],
      m[a * 4 + 3] + (n - 0.5) * m[a * 5],
    ])
    const level0 = await omeZarrVolumesFrom(source, { level: 0 })
    expect(await fileWorldBox(level0[0].url as File)).toEqual(box)
    expect(await fileWorldBox(volumes[0].url as File)).toEqual(box)
  })

  test('skips levels with an unknown decoded size', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    // A level whose channelBytes could not be computed must not be chosen
    // just because 0 fits any budget.
    const patched = {
      ...source,
      levels: source.levels.map((level, i) =>
        i === 0 ? { ...level, channelBytes: 0 } : level,
      ),
    }
    expect(defaultOmeZarrLevel(patched, Number.MAX_SAFE_INTEGER)).toBe(1)
  })

  test('a failing channel aborts the other channels in flight', async () => {
    // One chunk per channel, so each channel is its own read.
    const files = makeTczyxStore()
    files.set('/0/.zarray', zarray([2, 2, 2, 3, 4], '<u2', [1, 1, 2, 3, 4]))
    files.set('/0/0.0.0.0.0', new Uint8Array(24 * 2))
    let otherAborted = false
    const store = {
      get: async (key: string, opts?: { signal?: AbortSignal }) => {
        if (key === '/0/0.0.0.0.0') throw new Error('channel 0 failed')
        if (key !== '/0/0.1.0.0.0') return files.get(key)
        // Channel 1 stalls until aborted.
        return new Promise<undefined>((resolve) =>
          opts?.signal?.addEventListener('abort', () => {
            otherAborted = true
            resolve(undefined)
          }),
        )
      },
    }
    const source = await openOmeZarr(store)
    await expect(
      omeZarrVolumesFrom(source, { channels: [0, 1], level: 0 }),
    ).rejects.toThrow('channel 0 failed')
    expect(otherAborted).toBe(true)
  })

  test('validates channel, timepoint and level before any read', async () => {
    const source = await openOmeZarr(makeTczyxStore())
    await expect(omeZarrVolumesFrom(source, { channels: [2] })).rejects.toThrow(
      'channel 2 is out of range',
    )
    await expect(omeZarrVolumesFrom(source, { timepoint: 2 })).rejects.toThrow(
      'timepoint 2 is out of range',
    )
    await expect(omeZarrVolumesFrom(source, { level: 5 })).rejects.toThrow(
      'level 5 is out of range',
    )
  })

  test('transposes an x y z-ordered store to x-fastest layout', async () => {
    const source = await openOmeZarr(makeXyzStore())
    expect(source.channelCount).toBe(1)
    expect(source.levels[0].dims).toEqual([2, 3, 4])
    const volumes = await omeZarrVolumesFrom(source)
    expect(volumes[0].name).toBe('Channel 1')
    const voxels = await fileVoxels(volumes[0].url as File)
    for (let z = 0; z < 4; z++) {
      for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 2; x++) {
          expect(voxels[x + y * 2 + z * 6]).toBe(x * 100 + y * 10 + z)
        }
      }
    }
  })

  test('a sparse store reads absent chunks as the fill value', async () => {
    const store = new Map<string, Uint8Array>()
    store.set('/.zgroup', jsonBytes({ zarr_format: 2 }))
    store.set(
      '/.zattrs',
      jsonBytes({
        multiscales: [
          {
            version: '0.4',
            axes: [
              { name: 'z', type: 'space' },
              { name: 'y', type: 'space' },
              { name: 'x', type: 'space' },
            ],
            datasets: [
              {
                path: '0',
                coordinateTransformations: [
                  { type: 'scale', scale: [1, 1, 1] },
                ],
              },
            ],
          },
        ],
      }),
    )
    // 4x2x2 in 2x2x2 chunks: two chunks along z, only the first stored.
    // Sparse stores lean on zarr's absent-chunk-means-fill-value convention
    // (the stag beetle's finest level omits 121 of 256 chunks), and the fill
    // value is deliberately nonzero so a zero-filled default cannot pass.
    store.set(
      '/0/.zarray',
      jsonBytes({
        zarr_format: 2,
        shape: [4, 2, 2],
        chunks: [2, 2, 2],
        dtype: '<u2',
        compressor: null,
        fill_value: 7,
        order: 'C',
        filters: null,
      }),
    )
    store.set(
      '/0/0.0.0',
      new Uint8Array(new Uint16Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer),
    )
    const volumes = await omeZarrVolumesFrom(await openOmeZarr(store))
    const voxels = await fileVoxels(volumes[0].url as File)
    expect([...voxels.slice(0, 8)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect([...voxels.slice(8)]).toEqual([7, 7, 7, 7, 7, 7, 7, 7])
  })

  test('rejects an unsupported dtype', async () => {
    const store = makeXyzStore()
    store.set('/0/.zarray', zarray([2, 3, 4], '<i8'))
    const source = await openOmeZarr(store)
    await expect(omeZarrVolumesFrom(source)).rejects.toThrow(
      "dtype 'int64' is not supported",
    )
  })
})

describe('omeZarrBlockToDisplay', () => {
  test('passes a z y x block through without copying', () => {
    const data = new Uint16Array([0, 1, 2, 3, 4, 5, 6, 7])
    const { img, dims } = omeZarrBlockToDisplay(data, [2, 2, 2], [4, 2, 1], {
      x: 2,
      y: 1,
      z: 0,
    })
    expect(img).toBe(data)
    expect(dims).toEqual([2, 2, 2])
  })

  test('flattens a 2D block into a single-slice volume', () => {
    const data = new Uint16Array([0, 1, 2, 3, 4, 5])
    const { img, dims } = omeZarrBlockToDisplay(data, [2, 3], [3, 1], {
      x: 1,
      y: 0,
      z: -1,
    })
    expect(img).toBe(data)
    expect(dims).toEqual([3, 2, 1])
  })
})

describe('countingFetch', () => {
  test('counts the body when there is no Content-Length, and keeps it readable', async () => {
    const counted: number[] = []
    const f = countingFetch(
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(Uint8Array.from([1, 2, 3]))
              c.close()
            },
          }),
          { status: 206 },
        ),
      (n) => counted.push(n),
    )
    const r = await f('http://x/s/0/c/0')
    expect(r.headers.get('content-length')).toBeNull()
    expect(counted).toEqual([3])
    expect(r.status).toBe(206)
    expect(Array.from(new Uint8Array(await r.arrayBuffer()))).toEqual([1, 2, 3])
  })

  test('a suffix read with no Content-Length is not buffered', async () => {
    let pulled = 0
    const counted: number[] = []
    const f = countingFetch(
      async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              pulled++
              controller.enqueue(new Uint8Array(256))
              if (pulled === 4) controller.close()
            },
          }),
          { status: 206 },
        ),
      (n) => counted.push(n),
    )
    const r = await f('http://x/s/0/c/0', { headers: { range: 'bytes=-8' } })
    await r.body?.cancel()
    expect(pulled).toBeLessThan(4)
    expect(counted).toEqual([8])
  })

  test('an abort while counting a stalled body rejects and cancels it', async () => {
    let cancelled = false
    const ac = new AbortController()
    const f = countingFetch(
      async () =>
        new Response(
          new ReadableStream({
            cancel() {
              cancelled = true
            },
          }),
          { status: 206 },
        ),
      () => {},
    )
    const r = f('http://x/s/0/c/0', { signal: ac.signal })
    setTimeout(() => ac.abort(), 0)
    const outcome = await Promise.race([
      r.then(
        () => 'resolved',
        (e: Error) => e.name,
      ),
      new Promise((done) => setTimeout(() => done('pending'), 100)),
    ])
    expect(outcome).toBe('AbortError')
    expect(cancelled).toBe(true)
  })
})

test('omeZarrChannelFile converts its micrometres to the unit it states', async () => {
  const level0 = { dims: [4, 4, 4], spacingUm: [1000, 1000, 1000] } as const
  const header = async (xyztUnits?: number) => {
    const file = omeZarrChannelFile(
      [2, 2, 2],
      [2000, 2000, 2000],
      2,
      new Uint8Array(8),
      'c',
      level0,
      xyztUnits,
    )
    const view = new DataView(await file.arrayBuffer())
    return [80, 280, 292].map((at) => view.getFloat32(at, true))
  }
  // pixDims[1], then the affine's first scale and origin.
  expect(await header()).toEqual([2000, 2000, 500])
  expect(await header(10)).toEqual([2, 2, 0.5])
  expect(await header(8)).toEqual([2000, 2000, 500])
})
