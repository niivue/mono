import { expect, test } from 'bun:test'
import NiiVue, {
  type ChunkedVolumeSource,
  type DocumentSourceResolver,
  NiiDataType,
  type VolumeFrameSource,
} from '@/index'
import {
  captureWarnings,
  devImagePath,
  devImageUrl,
  documentFile,
} from '@/testing/headless'
import { channelVolumeFile } from '@/volume/channelVolumeFile'

// VOL-02: lazy-time document restore through the host's resolveSource.

const SHAPE: [number, number, number] = [8, 8, 8]

const until = async (ok: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !ok(); i++)
    await new Promise((r) => setImmediate(r))
  if (!ok()) throw new Error('timed out')
}

function chunkedSource(
  opts: { frames?: number; revision?: string; disposed?: string[] } = {},
): ChunkedVolumeSource {
  return {
    levels: [{ level: 0, shape: SHAPE, spacing: [1, 1, 1] }],
    datatypeCode: NiiDataType.DT_UINT8,
    frames: opts.frames ?? 3,
    revision: opts.revision,
    async fetchChunk({ texDims, frame = 0 }) {
      return new Uint8Array(texDims[0] * texDims[1] * texDims[2]).fill(
        10 + frame,
      )
    },
    dispose: () => opts.disposed?.push(opts.revision ?? 'source'),
  }
}

const DESCRIPTOR = {
  kind: 'test-zarr',
  url: 'https://user:pw@example.org/store.zarr?X-Amz-Signature=sigq#frag',
  params: {
    channel: 1,
    token: 'secret',
    level: 0,
    keyframe: 2,
    next: 'https://example.org/x?X-Amz-Signature=sigq',
  },
}

async function savedStreamed(revision = 'r1'): Promise<Uint8Array> {
  const nv = new NiiVue({ backend: 'webgl2' })
  const chunked = await nv.loadChunkedVolume(chunkedSource({ revision }), {
    coarseFloor: false,
    descriptor: DESCRIPTOR,
    calMin: 5,
    calMax: 50,
    name: 'stream',
  })
  await chunked.setFrame(2)
  return nv.serializeDocument({ format: 'json' })
}

test('a streamed volume saves its descriptor, frame and window, never credentials', async () => {
  const text = new TextDecoder().decode(await savedStreamed())
  for (const secret of ['sigq', 'secret', 'X-Amz', 'pw@', 'frag', 'token'])
    expect(text).not.toContain(secret)
  const doc = JSON.parse(text)
  expect(doc.volumes[0].source).toEqual({
    descriptor: {
      kind: 'test-zarr',
      url: 'https://example.org/store.zarr',
      params: { channel: 1, level: 0, keyframe: 2 },
      revision: 'r1',
    },
    frame: 2,
  })
  expect(doc.volumes[0].url).toBeUndefined()
})

test('restore reopens the source through the host and shows the saved frame', async () => {
  const seen: unknown[] = []
  const resolveSource: DocumentSourceResolver = (d, ctx) => {
    seen.push({ d, streamed: ctx.streamed })
    return chunkedSource({ revision: 'r1' })
  }
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadDocument(documentFile(await savedStreamed()), { resolveSource })
  expect(seen).toEqual([
    {
      d: {
        kind: 'test-zarr',
        url: 'https://example.org/store.zarr',
        params: { channel: 1, level: 0, keyframe: 2 },
        revision: 'r1',
      },
      streamed: true,
    },
  ])
  const vol = nv.volumes[0]
  expect(vol.name).toBe('stream')
  expect(nv.getFrame4D(vol.id)).toBe(2)
  expect([vol.calMin, vol.calMax]).toEqual([5, 50])
  // Saving again keeps the descriptor.
  const again = JSON.parse(
    new TextDecoder().decode(nv.serializeDocument({ format: 'json' })),
  )
  expect(again.volumes[0].source.frame).toBe(2)
})

test('missing source: no resolver, null, or a throw skips the streamed volume with a warning', async () => {
  const bytes = await savedStreamed()
  for (const resolveSource of [
    undefined,
    () => null,
    () => {
      throw new Error('offline')
    },
  ] as (DocumentSourceResolver | undefined)[]) {
    const warn = captureWarnings()
    const nv = new NiiVue({ backend: 'webgl2' })
    try {
      await nv.loadDocument(documentFile(bytes), { resolveSource })
    } finally {
      warn.restore()
    }
    expect(nv.volumes.length).toBe(0)
    expect(warn.messages.join('\n')).toContain('not restored')
  }
})

test('a changed source revision warns and clamps the frame to the new count', async () => {
  const warn = captureWarnings()
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    await nv.loadDocument(documentFile(await savedStreamed('r1')), {
      resolveSource: () => chunkedSource({ revision: 'r2', frames: 2 }),
    })
  } finally {
    warn.restore()
  }
  expect(warn.messages.join('\n')).toContain('revision r1 -> r2')
  expect(nv.getFrame4D(nv.volumes[0].id ?? '')).toBe(1)
  const again = JSON.parse(
    new TextDecoder().decode(nv.serializeDocument({ format: 'json' })),
  )
  expect(again.volumes[0].source.descriptor.revision).toBe('r2')
})

test('a newer document replaces a pending restore, which disposes its source', async () => {
  const streamed = await savedStreamed()
  const plain = new NiiVue({ backend: 'webgl2' })
  await plain.loadVolumes([
    {
      url: channelVolumeFile(
        [2, 2, 2],
        [1, 1, 1],
        NiiDataType.DT_UINT8,
        new Uint8Array(8).fill(7),
        'plain',
      ),
    },
  ])
  const plainDoc = plain.serializeDocument()
  const disposed: string[] = []
  let release: () => void = () => {}
  let signal: AbortSignal | undefined
  const nv = new NiiVue({ backend: 'webgl2' })
  const first = nv.loadDocument(documentFile(streamed), {
    resolveSource: async (_d, ctx) => {
      signal = ctx.signal
      await new Promise<void>((r) => {
        release = r
      })
      return chunkedSource({ revision: 'r1', disposed })
    },
  })
  await until(() => signal !== undefined)
  await nv.loadDocument(documentFile(plainDoc))
  // The resolver ignores its signal, yet the superseded load finishes.
  await first
  expect(signal?.aborted).toBe(true)
  release()
  await until(() => disposed.length > 0)
  expect(disposed).toEqual(['r1'])
  expect(nv.volumes.map((v) => v.name)).toEqual(['plain.nii'])
})

test('a superseded restore keeps the newer copy of the same document', async () => {
  const doc = documentFile(await savedStreamed())
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  let reads = 0
  const held = chunkedSource({ revision: 'r1' })
  const fetchChunk = held.fetchChunk
  held.fetchChunk = async (req) => {
    reads++
    await gate
    return fetchChunk(req)
  }
  const nv = new NiiVue({ backend: 'webgl2' })
  const first = nv.loadDocument(doc, { resolveSource: () => held })
  await until(() => reads > 0)
  await nv.loadDocument(doc, {
    resolveSource: () => chunkedSource({ revision: 'r1' }),
  })
  const newer = nv.volumes[0]
  release()
  await first
  // Both restores give the volume one id; only the stale one may go.
  expect(nv.volumes).toEqual([newer])
})

// A whole lazy volume: the shown frame is embedded, the source reattached.

const N = 8
function frameSource(
  descriptor = DESCRIPTOR,
  revision = 'r1',
  loads: number[] = [],
): VolumeFrameSource {
  return {
    count: 5,
    frame: 0,
    group: {},
    descriptor,
    revision,
    load: async (t) => {
      loads.push(t)
      return new Uint8Array(N).fill(100 + t)
    },
  }
}

async function savedLazy(): Promise<Uint8Array> {
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadVolumes([
    {
      url: channelVolumeFile(
        [2, 2, 2],
        [1, 1, 1],
        NiiDataType.DT_UINT8,
        new Uint8Array(N).fill(100),
        'lazy',
      ),
      frameSource: frameSource(),
    },
  ])
  await nv.setFrame4D('lazy.nii', 3)
  return nv.serializeDocument()
}

test('a lazy volume restores its embedded frame and reattaches the source', async () => {
  const bytes = await savedLazy()
  const loads: number[] = []
  const nv = new NiiVue({ backend: 'webgl2' })
  await nv.loadDocument(documentFile(bytes), {
    resolveSource: (_d, ctx) =>
      ctx.streamed ? null : frameSource(DESCRIPTOR, 'r1', loads),
  })
  expect(nv.volumes[0].img?.[0]).toBe(103)
  expect(nv.getFrame4D('lazy.nii')).toBe(3)
  expect(loads).toEqual([]) // same revision: the embedded frame is current
  await nv.setFrame4D('lazy.nii', 4)
  expect(nv.volumes[0].img?.[0]).toBe(104)
})

test('a lazy volume refetches its shown frame when the revision moved, and stays static offline', async () => {
  const bytes = await savedLazy()
  const loads: number[] = []
  const warn = captureWarnings()
  const moved = new NiiVue({ backend: 'webgl2' })
  const offline = new NiiVue({ backend: 'webgl2' })
  try {
    await moved.loadDocument(documentFile(bytes), {
      resolveSource: () => ({
        ...frameSource(DESCRIPTOR, 'r2', loads),
        load: async (t: number) => {
          loads.push(t)
          return new Uint8Array(N).fill(200 + t)
        },
      }),
    })
    await offline.loadDocument(documentFile(bytes), {
      resolveSource: () => {
        throw new Error('offline')
      },
    })
  } finally {
    warn.restore()
  }
  expect(loads).toEqual([3])
  expect(moved.volumes[0].img?.[0]).toBe(203)
  expect(offline.volumes[0].img?.[0]).toBe(103)
  expect(offline.volumes[0].frameSource).toBeUndefined()
})

test('a streamed volume that fails to open is skipped; the rest of the document loads', async () => {
  const bytes = await savedStreamed()
  const disposed: string[] = []
  const warn = captureWarnings()
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    await nv.loadDocument(documentFile(bytes), {
      resolveSource: () => ({
        ...chunkedSource({ revision: 'r1', disposed }),
        levels: [],
      }),
    })
  } finally {
    warn.restore()
  }
  expect(nv.volumes.length).toBe(0)
  expect(disposed).toEqual(['r1'])
  expect(warn.messages.join('\n')).toContain('not restored')
})

test('restore keeps every saved display field of a streamed volume', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const unoriented = { ...chunkedSource(), isOrientationUnknown: true }
  await nv.loadChunkedVolume(unoriented, {
    coarseFloor: false,
    descriptor: DESCRIPTOR,
    calMin: 5,
    calMax: 50,
  })
  await nv.setVolume(0, {
    isColormapInverted: true,
    isColormapAlphaKept: true,
    colormapType: 1,
    isLegendVisible: false,
    visible: false,
  })
  const bytes = nv.serializeDocument()
  const back = new NiiVue({ backend: 'webgl2' })
  await back.loadDocument(documentFile(bytes), {
    resolveSource: () => chunkedSource({ revision: 'r1' }),
  })
  const v = back.volumes[0]
  expect([
    v.isColormapInverted,
    v.isColormapAlphaKept,
    v.colormapType,
    v.isLegendVisible,
    v.visible,
    v.isOrientationUnknown,
  ]).toEqual([true, true, 1, false, false, true])
})

test('loadVolumes supersedes a document still restoring', async () => {
  const streamed = await savedStreamed()
  let release: (() => void) | null = null
  let disposed = 0
  const nv = new NiiVue({ backend: 'webgl2' })
  const restoring = nv.loadDocument(documentFile(streamed), {
    resolveSource: async () => {
      await new Promise<void>((r) => {
        release = r
      })
      return { ...chunkedSource({ revision: 'r1' }), dispose: () => disposed++ }
    },
  })
  await until(() => release !== null)
  await nv.loadVolumes([
    {
      url: channelVolumeFile(
        [2, 2, 2],
        [1, 1, 1],
        NiiDataType.DT_UINT8,
        new Uint8Array(8).fill(7),
        'plain',
      ),
    },
  ])
  await restoring
  ;(release as unknown as () => void)()
  await until(() => disposed > 0)
  expect(nv.volumes.map((v) => v.name)).toEqual(['plain.nii'])
})

test('a signal loaded while a document loads joins it, keeping its id', async () => {
  const signal = devImageUrl('signals/cardiac.tsv.gz')
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadVolumes([
    {
      url: channelVolumeFile(
        [2, 2, 2],
        [1, 1, 1],
        NiiDataType.DT_UINT8,
        new Uint8Array(8).fill(7),
        'plain',
      ),
    },
  ])
  await src.loadSignals({ url: signal })
  const bytes = src.serializeDocument()
  let reached = false
  let release = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch() {
      reached = true
      await gate
      return new Response(documentFile(bytes))
    },
  })
  try {
    const nv = new NiiVue({ backend: 'webgl2' })
    const announced: string[] = []
    nv.addEventListener('signalLoaded', (e) =>
      announced.push(e.detail.signal.id),
    )
    const loading = nv.loadDocument(new URL('/scene.nvd', server.url).href)
    for (let i = 0; i < 1000 && !reached; i++) await Bun.sleep(2) // HTTP time
    // Shares the document signal's id; loadImage of a signal must not abort it.
    await nv.loadImage(signal)
    const late = nv.signals[0]
    release()
    await loading
    expect(nv.volumes.length).toBe(1)
    expect(nv.signals.length).toBe(2)
    expect(nv.signals.at(-1)).toBe(late)
    expect(late.id).toBe(announced[0])
    expect(announced.filter((id) => id === late.id)).toHaveLength(1)
  } finally {
    server.stop(true)
  }
})

test('a volume loadImage cancels a pending document whole', async () => {
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadSignals({ url: devImageUrl('signals/cardiac.tsv.gz') })
  const doc = documentFile(src.serializeDocument())
  const image = await Bun.file(
    new URL(devImageUrl('volumes/RAS.nii.gz')).pathname,
  ).arrayBuffer()
  const held = new Map<string, () => void>()
  const gates = new Map<string, Promise<void>>()
  for (const path of ['/scene.nvd', '/RAS.nii.gz'])
    gates.set(path, new Promise<void>((r) => held.set(path, r)))
  const reached = new Set<string>()
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname
      reached.add(path)
      await gates.get(path)
      return new Response(path === '/scene.nvd' ? doc : image)
    },
  })
  const until = async (path: string) => {
    for (let i = 0; i < 1000 && !reached.has(path); i++) await Bun.sleep(2) // HTTP time
  }
  try {
    const nv = new NiiVue({ backend: 'webgl2' })
    const loading = nv.loadDocument(new URL('/scene.nvd', server.url).href)
    await until('/scene.nvd')
    // The document lands while the .nii header is still being read.
    const imageUrl = new URL('/RAS.nii.gz', server.url).href
    const imaging = nv.loadImage(imageUrl)
    await until('/RAS.nii.gz')
    held.get('/scene.nvd')?.()
    await loading
    held.get('/RAS.nii.gz')?.()
    await imaging
    expect(nv.volumes.map((v) => v.name)).toEqual([imageUrl])
    expect(nv.signals).toHaveLength(0)
  } finally {
    server.stop(true)
  }
})

test('a superseded document drops the meshes it added late', async () => {
  const root = devImagePath()
  let open: () => void = () => {}
  const gate = new Promise<void>((r) => {
    open = r
  })
  let onRequest: () => void = () => {}
  const requested = new Promise<void>((r) => {
    onRequest = r
  })
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      onRequest()
      await gate
      return new Response(Bun.file(root + new URL(req.url).pathname))
    },
  })
  try {
    const doc = JSON.stringify({
      version: 11,
      meshes: [{ url: new URL('/meshes/CIT168.mz3', server.url).href }],
    })
    const plainDoc = new NiiVue({ backend: 'webgl2' }).serializeDocument()
    const nv = new NiiVue({ backend: 'webgl2' })
    const first = nv.loadDocument(documentFile(doc, 'mesh.json'))
    await requested
    await nv.loadDocument(documentFile(plainDoc))
    open()
    await first
    expect(nv.meshes.length).toBe(0)
  } finally {
    server.stop(true)
  }
})

// A stream dropped by a newer load must not install its coarse floor over the
// newer scene's, nor stay registered.
test('a superseded loadChunkedVolume comes back disposed', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  /** A source of values from..from+15 whose reads wait for `open`. */
  const held = (from: number) => {
    let open: () => void = () => {}
    const gate = new Promise<void>((r) => {
      open = r
    })
    let reads = 0
    return {
      open,
      reading: () => until(() => reads > 0),
      source: {
        ...chunkedSource(),
        async fetchChunk({ texDims }: { texDims: number[] }) {
          reads++
          await gate
          const n = texDims[0] * texDims[1] * texDims[2]
          return Uint8Array.from({ length: n }, (_, i) => from + (i % 16))
        },
      },
    }
  }
  // A source switch: both floors in flight, the newer one released first.
  const old = held(7)
  const stale = nv.loadChunkedVolume(old.source, { name: 'old' })
  await old.reading()
  await nv.loadVolumes([])
  const fresh = held(42)
  const current = nv.loadChunkedVolume(fresh.source, { name: 'new' })
  await fresh.reading()
  fresh.open()
  old.open()
  await Promise.all([stale, current])
  expect([
    nv.volumes.map((v) => v.name),
    nv._baseCoarseFloor?.img?.[0],
    nv._chunkedVolumeCount,
  ]).toEqual([['new'], 42, 1])
})

// A newer load of the same kind wins whichever finishes first; volumes and
// meshes load independently; a document replaces both.
test('loads keep the newest of each kind, in call order', async () => {
  const root = devImagePath()
  // Waits on HTTP round trips, so by time rather than by ticks.
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 1000 && !ok(); i++) await Bun.sleep(2)
    if (!ok()) throw new Error('timed out')
  }
  const hits = new Map<string, number>()
  const gates = new Map<string, Promise<void>>()
  /** Holds requests for `path` until the returned function runs. */
  const hold = (path: string) => {
    let release = () => {}
    gates.set(
      path,
      new Promise<void>((r) => {
        release = r
      }),
    )
    const arrived = hits.get(path) ?? 0
    return {
      reached: () => until(() => (hits.get(path) ?? 0) > arrived),
      release: () => {
        gates.delete(path)
        release()
      },
    }
  }
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname
      hits.set(path, (hits.get(path) ?? 0) + 1)
      await gates.get(path)
      return new Response(Bun.file(root + path))
    },
  })
  try {
    const nv = new NiiVue({ backend: 'webgl2' })
    const url = (path: string) => new URL(path, server.url).href
    const scene = () => [nv.volumes.map((v) => v.name), nv.meshes.length]
    const [a, b, hippo] = ['i16', 'RAS', 'hippo'].map(
      (f) => `/volumes/${f}.nii.gz`,
    )
    const mesh = '/meshes/CIT168.mz3'
    // A slow image clicked first loses to the one clicked after it.
    let heldA = hold(a)
    const late = nv.loadImage(url(a))
    await heldA.reached()
    await nv.loadImage(url(b))
    heldA.release()
    await late
    expect(scene()).toEqual([[url(b)], 0])
    // A volume and a mesh in flight together: a newer volume supersedes its
    // kind only.
    const held = [hold(hippo), hold(mesh)]
    const stale = Promise.all([
      nv.loadVolumes([{ url: url(hippo) }]),
      nv.loadMeshes([{ url: url(mesh) }]),
    ])
    await Promise.all(held.map((h) => h.reached()))
    await nv.loadVolumes([{ url: url(b) }])
    for (const h of held) h.release()
    await stale
    expect(scene()).toEqual([[url(b)], 1])
    // A document replaces a load still on its way.
    heldA = hold(a)
    const pending = nv.loadImage(url(a))
    await heldA.reached()
    const empty = new NiiVue({ backend: 'webgl2' }).serializeDocument()
    await nv.loadDocument(documentFile(empty))
    heldA.release()
    await pending
    expect(scene()).toEqual([[], 0])
    // A load queued behind the thumbnail still loses to a newer click.
    nv.isThumbnailVisible = true
    await nv.loadVolumes([{ url: url(b) }])
    heldA = hold(a)
    const clicked = nv.loadImage(url(a))
    await heldA.reached()
    nv.isThumbnailVisible = false
    heldA.release()
    await clicked
    await Bun.sleep(50)
    expect(scene()).toEqual([[url(a)], 0])
    // A dropped batch of files ends once another load supersedes it.
    const file = async (path: string) =>
      new File([await Bun.file(root + path).arrayBuffer()], path.slice(9))
    const batch = nv.loadFiles([await file(a), await file(hippo)])
    await nv.loadVolumes([{ url: url(b) }])
    await batch
    expect(scene()).toEqual([[url(b)], 0])
    // Dropped together, the files replace the scene, not each other. An older
    // load that lands first is part of that scene, not of the drop.
    const older = nv.loadVolumes([{ url: url(hippo) }])
    const sidecar = new File([], 'x.json')
    sidecar.text = async () => {
      await older
      return '{}'
    }
    const both = [await file(a), await file(b)]
    const names = both.map((f) => f.name)
    await nv.loadFiles([sidecar, ...both])
    expect(nv.volumes.map((v) => v.name)).toEqual(names)
    // So do files dropped on the thumbnail, once it is hidden.
    await nv.removeAllVolumes()
    nv.isThumbnailVisible = true
    const unreadable = new File(['x'], 'unreadable.nii')
    await nv.loadFiles([unreadable, ...both])
    await nv.loadMeshes([{ url: url(mesh) }])
    nv.isThumbnailVisible = false
    await until(() => nv.volumes.length === 2 && nv.meshes.length === 1)
    expect(nv.volumes.map((v) => v.name)).toEqual(names)
    // An unreadable volume does not take the meshes with it.
    await nv.removeAllMeshes()
    nv.isThumbnailVisible = true
    await nv.loadFiles([unreadable, await file(mesh)])
    nv.isThumbnailVisible = false
    await until(() => nv.meshes.length === 1)
  } finally {
    server.stop(true)
  }
})

test('credential params are matched by word and stripped from saved URLs; keyframe and design are kept', async () => {
  const { savedDescriptor, isCredentialParam } = await import(
    '@/documentSources'
  )
  for (const bad of [
    'token',
    'access_token',
    'X-Amz-Signature',
    'x-goog-credential',
    'Key-Pair-Id',
    'apiKey',
    'api_key',
    'accessKey',
    'clientSecret',
    'passwd',
    'sig',
    'sessionId',
    'Authorization',
    'jwt',
    'JWT',
    'pwd',
    'pass',
    'bearer',
    'cookie',
    'hdnts',
    'GoogleAccessId',
    'Policy',
    'header',
    'jsessionid',
  ])
    expect([bad, isCredentialParam(bad)]).toEqual([bad, true])
  for (const ok of ['keyframe', 'design', 'channel', 'level', 'signal'])
    expect([ok, isCredentialParam(ok)]).toEqual([ok, false])
  // A relative URL keeps no query and a scheme URL that does not parse no user info.
  expect(savedDescriptor({ kind: 'k', url: 'stores/a.zarr?sig=1#x' }).url).toBe(
    'stores/a.zarr',
  )
  expect(savedDescriptor({ kind: 'k', url: 'http://u:p@[bad/x?y' }).url).toBe(
    'http://[bad/x',
  )
  // Bearer values, protocol-relative user info and path session ids.
  const d = savedDescriptor({
    kind: 'k',
    url: '//user:pw@host/a.zarr;jsessionid=XYZ',
    params: {
      channel: 1,
      note: 'Bearer abc',
      other: 'bearer\tabc',
      mirror: '//alice:secret@cdn.example.org/a',
      spaced: '  Bearer abc123',
    },
  })
  expect(d).toEqual({ kind: 'k', url: '//host/a.zarr', params: { channel: 1 } })
  expect(
    savedDescriptor({ kind: 'k', url: 'https://h/a;JSESSIONID=1/b.zarr' }).url,
  ).toBe('https://h/a/b.zarr')
})

test('a malformed source cannot fail a load after the scene is cleared', async () => {
  const doc = JSON.parse(new TextDecoder().decode(await savedStreamed()))
  doc.volumes[0].source = { descriptor: { kind: 7 }, frame: 2 }
  const lazy = JSON.parse(new TextDecoder().decode(await savedStreamed()))
    .volumes[0]
  lazy.source.frame = 'two'
  doc.volumes.push(lazy)
  const warn = captureWarnings()
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    await nv.loadDocument(documentFile(JSON.stringify(doc), 'doc.json'), {
      resolveSource: () => chunkedSource({ revision: 'r1' }),
    })
  } finally {
    warn.restore()
  }
  const text = warn.messages.join('\n')
  expect(text).toContain('malformed source')
  expect(text).toContain('showing frame 0')
  expect(nv.volumes.length).toBe(1)
  expect(nv.getFrame4D(nv.volumes[0].id ?? '')).toBe(0)
})

test('a streamed first volume that is not restored does not hand its drawing to the next volume', async () => {
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadChunkedVolume(chunkedSource({ revision: 'r1' }), {
    coarseFloor: false,
    descriptor: DESCRIPTOR,
    name: 'stream',
  })
  await src.addVolume(
    await (async () => {
      const other = new NiiVue({ backend: 'webgl2' })
      await other.loadVolumes([
        {
          url: channelVolumeFile(
            SHAPE,
            [1, 1, 1],
            NiiDataType.DT_UINT8,
            new Uint8Array(512).fill(1),
            'next',
          ),
        },
      ])
      return other.volumes[0]
    })(),
  )
  src.createEmptyDrawing()
  const dv = src.drawingVolume
  if (!dv?.img) throw new Error('no drawing')
  dv.img.fill(7)
  const bytes = await src.serializeDocument()
  const warn = captureWarnings()
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    await nv.loadDocument(documentFile(bytes), { resolveSource: () => null })
  } finally {
    warn.restore()
  }
  expect(nv.volumes.map((v) => v.name)).toEqual(['next.nii'])
  expect(nv.drawingVolume).toBeNull()
  expect(warn.messages.join('\n')).toContain('drawing is not loaded')
})

test('a resolver that supersedes its document synchronously does not hold the old restore', async () => {
  const streamed = await savedStreamed()
  const nv = new NiiVue({ backend: 'webgl2' })
  let next: Promise<unknown> = Promise.resolve()
  const first = nv.loadDocument(documentFile(streamed), {
    resolveSource: () => {
      next = nv.loadDocument(documentFile(streamed), {
        resolveSource: () => chunkedSource({ revision: 'r1' }),
      })
      return new Promise<null>(() => {})
    },
  })
  const settled = await Promise.race([
    first.then(() => true),
    new Promise((r) => setTimeout(() => r(false), 200)),
  ])
  await next
  expect(settled).toBe(true)
})

test('a source of the wrong kind is disposed', async () => {
  const disposed: string[] = []
  const lazy = new NiiVue({ backend: 'webgl2' })
  await lazy.loadDocument(documentFile(await savedLazy()), {
    resolveSource: () => chunkedSource({ revision: 'lazy', disposed }),
  })
  const streamed = new NiiVue({ backend: 'webgl2' })
  await streamed.loadDocument(documentFile(await savedStreamed()), {
    resolveSource: () => ({
      ...frameSource(),
      dispose: () => disposed.push('streamed'),
    }),
  })
  expect(disposed).toEqual(['lazy', 'streamed'])
})

test('a lazy restore superseded during its revision refresh disposes its source', async () => {
  const bytes = await savedLazy()
  let disposed = 0
  const nv = new NiiVue({ backend: 'webgl2' })
  let next: Promise<unknown> = Promise.resolve()
  const first = nv.loadDocument(documentFile(bytes), {
    resolveSource: () => ({
      ...frameSource(DESCRIPTOR, 'r2'),
      load: async () => {
        next = nv.loadDocument(documentFile(bytes))
        return new Uint8Array(N)
      },
      dispose: () => disposed++,
    }),
  })
  await first
  await next
  expect(disposed).toBe(1)
})
