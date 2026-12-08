import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import NiiVue, {
  type ChunkedVolumeFetch,
  NVSlide,
  type NVSlideTileManifest,
  type SlideFetch,
  type SlideTileSource,
} from '@niivue/niivue'
import { openSlide, resolveSlideSource } from '../open'
import {
  fetchPrecomputedChunkedSource,
  openPrecomputed,
  precomputedChunkedSource,
} from './precomputedChunkedSource'
import { parsePrecomputedInfo } from './precomputedInfo'
import { httpPrecomputedIo, type PrecomputedIo } from './precomputedIo'
import { precomputedSlideSource } from './precomputedSlideSource'

// Fixtures written by TensorStore (fixtures/precomputed/generate.py): every
// voxel is a formula of its scale and local voxel position.
const FIXTURES = new URL('../../fixtures/precomputed/', import.meta.url)
const ROOT = 'https://fixtures.test'

const value = (scale: number, x: number, y: number, z: number): number =>
  ((x * 7 + y * 13 + z * 29 + scale * 101) % 251) + 1

interface Served {
  fetch: (url: string, init?: RequestInit) => Promise<Response>
  requests: string[]
}

// A static file server over the fixtures that answers Range with 206.
function server(): Served {
  const requests: string[] = []
  return {
    requests,
    async fetch(url, init) {
      init?.signal?.throwIfAborted()
      const path = url.slice(ROOT.length + 1)
      const range = (init?.headers as Record<string, string> | undefined)?.Range
      requests.push(range ? `${path} ${range}` : path)
      let body: Uint8Array
      try {
        body = new Uint8Array(await readFile(new URL(path, FIXTURES)))
      } catch {
        return new Response(null, { status: 404 })
      }
      if (!range)
        return new Response(body as Uint8Array<ArrayBuffer>, { status: 200 })
      const m = /^bytes=(\d+)-(\d+)$/.exec(range)
      if (!m) return new Response(null, { status: 416 })
      const start = Number(m[1])
      const end = Math.min(Number(m[2]), body.length - 1)
      return new Response(
        body.slice(start, end + 1) as Uint8Array<ArrayBuffer>,
        {
          status: 206,
          headers: { 'Content-Range': `bytes ${start}-${end}/${body.length}` },
        },
      )
    },
  }
}

const fetchReq = (
  levelIndex: number,
  texOrigin: [number, number, number],
  texDims: [number, number, number],
  bytesPerVoxel: number,
  signal?: AbortSignal,
): ChunkedVolumeFetch => ({
  levelIndex,
  texOrigin,
  texDims,
  bytesPerVoxel,
  signal,
})

function expectRegion(
  brick: Uint8Array,
  bpv: number,
  scale: number,
  size: number[],
  o: number[],
  d: number[],
): void {
  const view =
    bpv === 2
      ? new Uint16Array(brick.buffer, brick.byteOffset, brick.byteLength / 2)
      : brick
  let bad = 0
  for (let z = 0; z < d[2]; z++)
    for (let y = 0; y < d[1]; y++)
      for (let x = 0; x < d[0]; x++) {
        // The source reverses y and z.
        const [gx, gy, gz] = [
          o[0] + x,
          size[1] - 1 - (o[1] + y),
          size[2] - 1 - (o[2] + z),
        ]
        const inside =
          gx >= 0 &&
          gy >= 0 &&
          gz >= 0 &&
          gx < size[0] &&
          gy < size[1] &&
          gz < size[2]
        const want = inside ? value(scale, gx, gy, gz) : 0
        if (view[(z * d[1] + y) * d[0] + x] !== want) bad++
      }
  expect(bad).toBe(0)
}

describe('sharded uint8 (murmurhash3, gzip index and data)', () => {
  test('levels are finest first in micrometres', async () => {
    const { fetch } = server()
    const source = await fetchPrecomputedChunkedSource(
      `precomputed://${ROOT}/sharded-u8`,
      {
        fetch,
      },
    )
    expect(source.levels.map((l) => l.shape)).toEqual([
      [70, 45, 21],
      [35, 23, 21],
    ])
    expect(source.levels[0].spacing).toEqual([0.008, 0.008, 0.04])
    expect(source.datatypeCode).toBe(2)
  })

  test('a region spanning chunks, shards and the volume edge', async () => {
    const { fetch } = server()
    const source = await fetchPrecomputedChunkedSource(`${ROOT}/sharded-u8`, {
      fetch,
    })
    const o: [number, number, number] = [-3, 10, 5]
    const d: [number, number, number] = [80, 40, 20]
    const brick = await source.fetchChunk(fetchReq(0, o, d, 1))
    expect(brick.byteLength).toBe(d[0] * d[1] * d[2])
    expectRegion(brick, 1, 0, [70, 45, 21], o, d)
  })

  test('the coarser level reads its own grid', async () => {
    const { fetch } = server()
    const source = await fetchPrecomputedChunkedSource(`${ROOT}/sharded-u8`, {
      fetch,
    })
    const o: [number, number, number] = [0, 0, 0]
    const d: [number, number, number] = [35, 23, 21]
    expectRegion(
      await source.fetchChunk(fetchReq(1, o, d, 1)),
      1,
      1,
      [35, 23, 21],
      o,
      d,
    )
  })

  test('decoded chunks are cached; indices are read once per shard', async () => {
    const served = server()
    const source = await fetchPrecomputedChunkedSource(`${ROOT}/sharded-u8`, {
      fetch: served.fetch,
    })
    const req = fetchReq(0, [0, 0, 0], [32, 32, 16], 1)
    await source.fetchChunk(req)
    const first = served.requests.length
    await source.fetchChunk(req)
    expect(served.requests.length).toBe(first)
    // One shard-index read per shard file touched.
    const indexReads = served.requests.filter((r) => r.endsWith('bytes=0-63'))
    expect(new Set(indexReads).size).toBe(indexReads.length)
  })

  test('scales picks levels, and the finest picked sets the grid', async () => {
    const { fetch } = server()
    const source = await fetchPrecomputedChunkedSource(`${ROOT}/sharded-u8`, {
      fetch,
      scales: [1],
    })
    expect(source.levels).toHaveLength(1)
    expect(source.levels[0].level).toBe(1)
    expect(source.levels[0].shape).toEqual([35, 23, 21])
  })
})

describe('unsharded uint16 with a voxel offset', () => {
  test('regions read in local voxels', async () => {
    const { fetch } = server()
    const source = await fetchPrecomputedChunkedSource(
      `${ROOT}/unsharded-u16`,
      { fetch },
    )
    expect(source.voxelOffset).toEqual([10, 6, 0])
    expect(source.datatypeCode).toBe(512)
    const o: [number, number, number] = [5, -2, 3]
    const d: [number, number, number] = [30, 25, 8]
    expectRegion(
      await source.fetchChunk(fetchReq(0, o, d, 2)),
      2,
      0,
      [33, 20, 9],
      o,
      d,
    )
    const o1: [number, number, number] = [0, 0, 0]
    const d1: [number, number, number] = [17, 10, 9]
    expectRegion(
      await source.fetchChunk(fetchReq(1, o1, d1, 2)),
      2,
      1,
      [17, 10, 9],
      o1,
      d1,
    )
  })

  test('an absent chunk reads as zeros', async () => {
    const served = server()
    const missing = async (
      url: string,
      init?: RequestInit,
    ): Promise<Response> =>
      url.endsWith('4_4_40/10-18_6-14_0-4')
        ? new Response(null, { status: 404 })
        : served.fetch(url, init)
    const source = await fetchPrecomputedChunkedSource(
      `${ROOT}/unsharded-u16`,
      {
        fetch: missing,
      },
    )
    const brick = await source.fetchChunk(fetchReq(0, [0, 12, 5], [8, 8, 4], 2))
    expect(new Uint16Array(brick.buffer).every((v) => v === 0)).toBe(true)
  })
})

describe('sharing and cancellation', () => {
  test('two bricks share one read; aborting one leaves the other', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => {
      release = r
    })
    const served = server()
    let chunkReads = 0
    const slow = async (url: string, init?: RequestInit): Promise<Response> => {
      if (/\/\d+-\d+_/.test(url)) {
        chunkReads++
        await gate
      }
      return served.fetch(url, init)
    }
    const source = await fetchPrecomputedChunkedSource(
      `${ROOT}/unsharded-u16`,
      {
        fetch: slow,
      },
    )
    const ac = new AbortController()
    const a = source.fetchChunk(
      fetchReq(0, [0, 12, 5], [8, 8, 4], 2, ac.signal),
    )
    const b = source.fetchChunk(fetchReq(0, [0, 12, 5], [8, 8, 4], 2))
    await Bun.sleep(0)
    ac.abort()
    release()
    await expect(a).rejects.toThrow()
    expectRegion(await b, 2, 0, [33, 20, 9], [0, 12, 5], [8, 8, 4])
    expect(chunkReads).toBe(1)
  })

  test('aborting every waiter abandons the read', async () => {
    const served = server()
    let sawAbort = false
    const hang = (url: string, init?: RequestInit): Promise<Response> =>
      /\/\d+-\d+_/.test(url)
        ? new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              sawAbort = true
              reject(init.signal?.reason)
            })
          })
        : served.fetch(url, init)
    const source = await fetchPrecomputedChunkedSource(
      `${ROOT}/unsharded-u16`,
      {
        fetch: hang,
      },
    )
    const ac = new AbortController()
    const a = source.fetchChunk(
      fetchReq(0, [0, 12, 5], [8, 8, 4], 2, ac.signal),
    )
    await Bun.sleep(0)
    ac.abort()
    await expect(a).rejects.toThrow()
    await Bun.sleep(0)
    expect(sawAbort).toBe(true)
  })
  test('an abandoned read that finishes late does not replace the cache', async () => {
    // An I/O layer that ignores aborts, answering each read when told.
    const pending: ((v: Uint8Array) => void)[] = []
    let reads = 0
    const io: PrecomputedIo = {
      get: () => {
        reads++
        return new Promise((resolve) => pending.push(resolve))
      },
      getRange: async () => undefined,
    }
    const source = precomputedChunkedSource(
      {
        url: ROOT,
        io,
        info: {
          type: 'image',
          dataType: 'uint8',
          numChannels: 1,
          scales: [
            {
              key: 's',
              size: [1, 1, 1],
              resolution: [1, 1, 1],
              voxelOffset: [0, 0, 0],
              chunkSize: [1, 1, 1],
              encoding: 'raw',
            },
          ],
        },
      },
      { floorLevels: false },
    )
    const req = (signal?: AbortSignal) =>
      fetchReq(0, [0, 0, 0], [1, 1, 1], 1, signal)
    const ac = new AbortController()
    const stale = source.fetchChunk(req(ac.signal))
    ac.abort()
    await expect(stale).rejects.toThrow()
    const fresh = source.fetchChunk(req())
    pending[1](new Uint8Array([2]))
    expect([...(await fresh)]).toEqual([2])
    pending[0](new Uint8Array([1]))
    await Bun.sleep(0)
    expect([...(await source.fetchChunk(req()))]).toEqual([2])
    expect(reads).toBe(2)
  })
})

describe('refusals', () => {
  test('uint64 volumes wait for relabelling', async () => {
    const { fetch } = server()
    const volume = await openPrecomputed(`${ROOT}/sharded-u8`, { fetch })
    const info = { ...volume.info, dataType: 'uint64' as const }
    expect(() => precomputedChunkedSource({ ...volume, info })).toThrow(
      '64-bit',
    )
  })

  test('a missing info names the URL', async () => {
    const { fetch } = server()
    await expect(openPrecomputed(`${ROOT}/nothing`, { fetch })).rejects.toThrow(
      'no info file at https://fixtures.test/nothing/info',
    )
  })
})

describe('synthetic floor levels', () => {
  test('core caps: the fixtures already fit, so none are added', async () => {
    const { fetch } = server()
    const source = await fetchPrecomputedChunkedSource(`${ROOT}/sharded-u8`, {
      fetch,
    })
    expect(source.floorFactors).toEqual([])
    expect(source.levels).toHaveLength(2)
  })

  test('levels are added until the coarsest fits, and read as 2x means', async () => {
    const { fetch } = server()
    // Coarsest stated scale is 35 x 23 x 21; caps of 12 per edge need 2x and 4x.
    const source = await fetchPrecomputedChunkedSource(`${ROOT}/sharded-u8`, {
      fetch,
      floorLevels: { maxVoxels: 12 ** 3, maxEdge: 12 },
    })
    expect(source.floorFactors).toEqual([2, 4])
    expect(source.levels.map((l) => l.shape)).toEqual([
      [70, 45, 21],
      [35, 23, 21],
      [18, 12, 11],
      [9, 6, 6],
    ])
    expect(source.levels[2].spacing).toEqual([0.032, 0.032, 0.08])
    // The whole 4x level, as the core's floor read asks for it.
    const d: [number, number, number] = [9, 6, 6]
    const floor = await source.fetchChunk(fetchReq(3, [0, 0, 0], d, 1))
    const size = [35, 23, 21]
    let bad = 0
    for (let z = 0; z < d[2]; z++)
      for (let y = 0; y < d[1]; y++)
        for (let x = 0; x < d[0]; x++) {
          let sum = 0
          let n = 0
          for (let k = z * 4; k < Math.min(size[2], z * 4 + 4); k++)
            for (let j = y * 4; j < Math.min(size[1], y * 4 + 4); j++)
              for (let i = x * 4; i < Math.min(size[0], x * 4 + 4); i++) {
                sum += value(1, i, j, k)
                n++
              }
          const at = ((d[2] - 1 - z) * d[1] + d[1] - 1 - y) * d[0] + x
          if (floor[at] !== Math.round(sum / n)) bad++
        }
    expect(bad).toBe(0)
  })
})

describe('rgb', () => {
  // One 4 x 2 x 1 raw chunk, 3 channels (channel the slowest axis): R = i,
  // G = 10 + i, B = 20 + i for voxel i.
  const volume = {
    url: ROOT,
    info: {
      type: 'image' as const,
      dataType: 'uint8' as const,
      numChannels: 3,
      scales: [
        {
          key: 's0',
          size: [4, 2, 1] as [number, number, number],
          resolution: [1000, 1000, 1000] as [number, number, number],
          voxelOffset: [0, 0, 0] as [number, number, number],
          chunkSize: [4, 2, 1] as [number, number, number],
          encoding: 'raw' as const,
        },
      ],
    },
    io: {
      get: async () =>
        new Uint8Array(
          [0, 10, 20].flatMap((c) => [...Array(8)].map((_, i) => c + i)),
        ),
      getRange: async () => undefined,
    } as PrecomputedIo,
  }

  test('interleaves channels 0-2 as RGB24', async () => {
    const source = precomputedChunkedSource(volume, { rgb: true })
    expect(source.datatypeCode).toBe(128)
    const brick = await source.fetchChunk(fetchReq(0, [1, 0, 0], [2, 2, 1], 3))
    // Rows reversed: source row 1 first.
    expect([...brick]).toEqual([5, 15, 25, 6, 16, 26, 1, 11, 21, 2, 12, 22])
    expect(source.revision).not.toBe(precomputedChunkedSource(volume).revision)
  })

  test('synthetic levels average each component', async () => {
    const source = precomputedChunkedSource(volume, {
      rgb: true,
      floorLevels: { maxVoxels: 2, maxEdge: 2 },
    })
    expect(source.floorFactors).toEqual([2])
    const floor = await source.fetchChunk(fetchReq(1, [0, 0, 0], [2, 1, 1], 3))
    // Means of voxels {0, 1, 4, 5} and {2, 3, 6, 7}.
    expect([...floor]).toEqual([3, 13, 23, 5, 15, 25])
  })

  test('needs 3 uint8 channels', () => {
    const info = { ...volume.info, numChannels: 1 }
    expect(() =>
      precomputedChunkedSource({ ...volume, info }, { rgb: true }),
    ).toThrow('rgb needs 3 uint8 channels')
  })
})

test('gs:// reads through the GCS JSON API, which always sends CORS', async () => {
  const served = server()
  const urls: string[] = []
  const gcs = async (url: string, init?: RequestInit): Promise<Response> => {
    urls.push(url)
    const m =
      /^https:\/\/www\.googleapis\.com\/storage\/v1\/b\/b\/o\/(.+)\?alt=media$/.exec(
        url,
      )
    return m
      ? served.fetch(
          `${ROOT}/${decodeURIComponent(m[1]).slice('p/'.length)}`,
          init,
        )
      : new Response(null, { status: 404 })
  }
  const volume = await openPrecomputed('gs://b/p/sharded-u8', { fetch: gcs })
  expect(urls[0]).toBe(
    'https://www.googleapis.com/storage/v1/b/b/o/p%2Fsharded-u8%2Finfo?alt=media',
  )
  const brick = await precomputedChunkedSource(volume).fetchChunk(
    fetchReq(0, [0, 0, 0], [2, 2, 2], 1),
  )
  expect(brick.length).toBe(8)
})

describe('precomputedSlideSource', () => {
  test('a tile is one z slice of its level, y down', async () => {
    const { fetch } = server()
    const volume = await openPrecomputed(`${ROOT}/sharded-u8`, { fetch })
    const src = precomputedSlideSource(volume)
    expect(src.planes.z).toBe(21)
    const manifest = await src.preparePlane({ z: 5, t: 0 })
    const level = manifest.levels[1]
    const tile = level.tiles[0] as NVSlideTileManifest
    expect([level.columns, level.rows, tile.width, tile.height]).toEqual([
      1, 1, 35, 23,
    ])
    const bytes = await src.fetchTileBytes(level, tile, '')
    for (const [x, y] of [
      [0, 0],
      [34, 0],
      [3, 22],
    ])
      expect(bytes[y * 35 + x]).toBe(value(1, x, y, 5))
    src.dispose?.()
  })

  test('a saved document reopens a precomputed:// slide', async () => {
    const { fetch } = server()
    // NiiVue schedules renders with requestAnimationFrame, absent under bun.
    const g = globalThis as Record<string, unknown>
    const had = { raf: g.requestAnimationFrame, cancel: g.cancelAnimationFrame }
    g.requestAnimationFrame = (cb: FrameRequestCallback) =>
      setTimeout(() => cb(0), 0)
    g.cancelAnimationFrame = clearTimeout
    try {
      const nv = new NiiVue({ backend: 'webgl2' })
      const src = await (
        await openSlide(`precomputed://${ROOT}/sharded-u8`, { fetch })
      ).candidates[0]?.open()
      if (!src) throw new Error('no source')
      nv.setSlidePlane(NVSlide.fromSource(src), {
        pixelToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      })
      const bytes = nv.serializeDocument({ format: 'json' })
      nv.destroy()
      const again = new NiiVue({ backend: 'webgl2' })
      const resolve = resolveSlideSource({ fetch })
      const reopened: Promise<SlideTileSource | null>[] = []
      await again.loadDocument(new File([new Uint8Array(bytes)], 'doc.nvd'), {
        resolveSource: (d, ctx) => {
          const r = resolve(d, ctx) as Promise<SlideTileSource | null>
          reopened.push(r)
          return r
        },
      })
      expect((await reopened[0])?.manifest.width).toBe(src.manifest.width)
      again.destroy()
    } finally {
      g.requestAnimationFrame = had.raf
      g.cancelAnimationFrame = had.cancel
    }
  })
})

test('a large region reads at most 32 chunks at once', async () => {
  let active = 0
  let peak = 0
  let reads = 0
  const io: PrecomputedIo = {
    async get() {
      reads++
      peak = Math.max(peak, ++active)
      await new Promise((r) => setTimeout(r, 0))
      active--
      return undefined
    },
    getRange: async () => undefined,
  }
  const info = parsePrecomputedInfo({
    '@type': 'neuroglancer_multiscale_volume',
    type: 'image',
    data_type: 'uint8',
    num_channels: 1,
    scales: [
      {
        key: 's0',
        size: [32, 32, 1],
        resolution: [1, 1, 1],
        chunk_sizes: [[1, 1, 1]],
        encoding: 'raw',
      },
    ],
  })
  const src = precomputedChunkedSource(
    { url: ROOT, info, io },
    { floorLevels: false },
  )
  await src.readRegion(fetchReq(0, [0, 0, 0], [32, 32, 1], 1))
  expect([reads, peak]).toEqual([1024, 32])
})

test('a 403 means absent only from S3', async () => {
  const denied: SlideFetch = async () => new Response('denied', { status: 403 })
  for (const root of [
    'https://b.s3.amazonaws.com/p',
    'https://b.s3.us-east-1.amazonaws.com/p',
    'https://s3-us-west-2.amazonaws.com/b/p',
  ])
    expect(await httpPrecomputedIo(root, denied).get('x')).toBeUndefined()
  for (const root of [
    'https://private.example/p',
    'https://s3.notamazonaws.com/p',
    'https://storage.googleapis.com/b/p',
  ])
    await expect(httpPrecomputedIo(root, denied).get('info')).rejects.toThrow()
})
