import { afterEach, beforeEach, expect, test } from 'bun:test'
import NiiVue, {
  type DocumentLoadError,
  type DocumentLoadedDetail,
  NiiDataType,
} from '@/index'
import {
  captureWarnings,
  devImageUrl,
  documentFile,
  niftiBytes,
  parseJsonDocument,
} from '@/testing/headless'

const MESH = devImageUrl('meshes/cortex_5124.mz3')
const SPHERE = devImageUrl('volumes/sphere.nii.gz')

let warnings: ReturnType<typeof captureWarnings>
beforeEach(() => {
  warnings = captureWarnings()
})
afterEach(() => warnings.restore())

function collectDocumentLoaded(nv: NiiVue): DocumentLoadedDetail[] {
  const seen: DocumentLoadedDetail[] = []
  nv.addEventListener('documentLoaded', (e) => seen.push(e.detail))
  return seen
}

test('loadDocument reports an empty error list when every item loads', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  try {
    await nv.loadDocument(
      documentFile(
        JSON.stringify({
          version: 11,
          volumes: [{ url: SPHERE }],
          meshes: [{ url: MESH }],
        }),
        'ok.json',
      ),
    )
    expect(nv.volumes).toHaveLength(1)
    expect(nv.meshes).toHaveLength(1)
    expect(events).toEqual([{ errors: [] }])
  } finally {
    nv.destroy()
  }
})

test('loadDocument reports an unreadable mesh and a surface with an unreadable layer (naming the layer)', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname
      if (path === '/broken.surf.gii') {
        return new Response('<GIFTI><DataArray>junk')
      }
      if (path === '/broken.func.gii') {
        return new Response('<GIFTI><DataArray>junk')
      }
      if (path === '/good.mz3') {
        const res = await fetch(MESH)
        return new Response(await res.arrayBuffer())
      }
      return new Response('not found', { status: 404 })
    },
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  try {
    const brokenMeshUrl = new URL('/broken.surf.gii', server.url).href
    const goodMeshUrl = new URL('/good.mz3', server.url).href
    const brokenLayerUrl = new URL('/broken.func.gii', server.url).href
    const doc = {
      version: 11,
      volumes: [{ url: SPHERE }],
      meshes: [
        { url: brokenMeshUrl, name: 'broken.surf.gii' },
        { url: goodMeshUrl, name: 'good.mz3' },
        {
          url: goodMeshUrl,
          name: 'surface-with-bad-layer.mz3',
          layers: [
            { url: brokenLayerUrl, name: '/broken.func.gii?sig=SECRET' },
          ],
        },
      ],
    }
    await nv.loadDocument(documentFile(JSON.stringify(doc), 'mixed.json'))

    // The good volume and good mesh still load.
    expect(nv.volumes).toHaveLength(1)
    expect(nv.meshes.map((m) => m.name)).toEqual(['good.mz3'])
    expect(events).toHaveLength(1)
    const errors: DocumentLoadError[] = events[0].errors
    expect(errors).toHaveLength(2)
    expect(errors[0]).toMatchObject({
      kind: 'mesh',
      index: 0,
      name: 'broken.surf.gii',
      url: brokenMeshUrl,
    })
    expect(errors[0].message).toContain('readGII')
    expect(errors[0].error).toBeInstanceOf(Error)
    expect(errors[1]).toMatchObject({
      kind: 'mesh',
      index: 2,
      name: 'surface-with-bad-layer.mz3',
      url: goodMeshUrl,
    })
    expect(errors[1].message).toContain('layer "/broken.func.gii"')
    expect(errors[1].message).toContain('readGII')
    expect(errors[1].error).toBeInstanceOf(Error)
    expect(warnings.messages.join('\n')).toContain(
      'Failed to load mesh broken.surf.gii',
    )
    expect(warnings.messages.join('\n')).not.toContain('SECRET')
  } finally {
    server.stop(true)
    nv.destroy()
  }
})

test('loadDocument strips signed-URL credentials from error messages and urls', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response('forbidden', { status: 403 }),
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  try {
    // A mesh loaded without a name is saved with its URL as the name, which
    // stays when linkUrl rewrites the link.
    const signed = '/m.mz3?X-Amz-Signature=TOPSECRET'
    const doc = {
      version: 11,
      volumes: [
        { url: 'vol-id.nii.gz', name: 'vol-id.nii.gz' },
        { name: signed, source: { descriptor: { kind: 'x', url: signed } } },
      ],
      meshes: [
        { url: 'mesh-id.mz3', name: 'mesh-id.mz3' },
        { url: 'rewritten.mz3', name: signed },
        { url: 'rewritten.mz3', name: '/s;jsessionid=TOPSECRET/m.mz3' },
      ],
    }
    await nv.loadDocument(documentFile(JSON.stringify(doc), 'signed.json'), {
      resolveUrl: (id) =>
        new URL(`/${id}?X-Amz-Signature=TOPSECRET`, server.url).href,
      resolveSource: () => null,
    })
    expect(events).toHaveLength(1)
    expect(warnings.messages.join()).not.toContain('TOPSECRET')
    expect(events[0].errors).toHaveLength(5)
    for (const err of events[0].errors) {
      expect(err.name ?? '').not.toContain('TOPSECRET')
      expect(err.message).toMatch(/403|no source/)
      expect(err.message).not.toContain('TOPSECRET')
      expect(err.url).not.toContain('TOPSECRET')
      expect((err.error as Error).message).not.toContain('TOPSECRET')
    }
  } finally {
    server.stop(true)
    nv.destroy()
  }
})

test('loadDocument reports failed meshes in document order even when fetches fail out of order', async () => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const path = new URL(req.url).pathname
      if (path === '/slow-bad.surf.gii') {
        await Bun.sleep(25)
        return new Response('<GIFTI>slow-bad')
      }
      return new Response('<GIFTI>fast-bad')
    },
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  try {
    const doc = {
      version: 11,
      meshes: [
        { url: new URL('/slow-bad.surf.gii', server.url).href, name: 'first' },
        { url: new URL('/fast-bad.surf.gii', server.url).href, name: 'second' },
      ],
    }
    await nv.loadDocument(documentFile(JSON.stringify(doc), 'order.json'))
    expect(events).toHaveLength(1)
    expect(events[0].errors.map((e) => [e.index, e.name])).toEqual([
      [0, 'first'],
      [1, 'second'],
    ])
  } finally {
    server.stop(true)
    nv.destroy()
  }
})

test('loadDocument reports empty entries, malformed sources, resolver throws, stream init failures and slide failures in document order', async () => {
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadChunkedVolume(
    {
      levels: [{ level: 0, shape: [8, 8, 8], spacing: [1, 1, 1] }],
      datatypeCode: NiiDataType.DT_UINT8,
      async fetchChunk({ texDims }) {
        return new Uint8Array(texDims[0] * texDims[1] * texDims[2])
      },
    },
    {
      coarseFloor: false,
      descriptor: { kind: 'init-fail', url: 'https://example.org/init.zarr' },
      name: 'stream-init-fail',
    },
  )
  await src.loadChunkedVolume(
    {
      levels: [{ level: 0, shape: [8, 8, 8], spacing: [1, 1, 1] }],
      datatypeCode: NiiDataType.DT_UINT8,
      async fetchChunk({ texDims }) {
        return new Uint8Array(texDims[0] * texDims[1] * texDims[2])
      },
    },
    {
      coarseFloor: false,
      descriptor: { kind: 'null-throw', url: 'https://example.org/null.zarr' },
      name: 'stream-null-throw',
    },
  )
  const doc = parseJsonDocument(src.serializeDocument({ format: 'json' }))
  src.destroy()

  const streamedVols = doc.volumes as Record<string, unknown>[]
  doc.volumes = [
    ...streamedVols,
    { name: 'bad-source', source: { descriptor: { kind: 42 } } },
  ]
  doc.meshes = [{ name: 'empty-mesh' }]
  doc.signals = [
    { kind: 'spectroscopy', name: 'bad-sig', fid: { byteLength: 99 } },
  ]
  doc.slidePlane = {
    manifest: {
      id: 's',
      name: 'slide-a',
      width: 256,
      height: 256,
      tileSize: 256,
      dtype: 'uint8',
      channels: 'encoded-rgb',
      levels: [],
    },
    source: { kind: 'slide', url: 'https://example.org/slide.tif' },
    pixelToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  }

  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  const slideBoom = new Error('slide auth failed')
  try {
    await nv.loadDocument(documentFile(JSON.stringify(doc), 'all-kinds.json'), {
      resolveSource: (d) => {
        if (d.kind === 'init-fail') {
          return {
            levels: [],
            datatypeCode: NiiDataType.DT_UINT8,
            fetchChunk: async () => new Uint8Array(0),
          }
        }
        if (d.kind === 'null-throw') {
          throw Object.create(null)
        }
        throw slideBoom
      },
    })
    expect(events).toHaveLength(1)
    // Sorted by kind (volume -> mesh -> signal -> slidePlane) then index,
    // even though stream-init-fail failed in _finishDocument after meshes/signals.
    expect(events[0].errors.map((e) => [e.kind, e.index, e.name])).toEqual([
      ['volume', 0, 'stream-init-fail'],
      ['volume', 1, 'stream-null-throw'],
      ['volume', 2, 'bad-source'],
      ['mesh', 0, 'empty-mesh'],
      ['signal', 0, 'bad-sig'],
      ['slidePlane', undefined, 'slide-a'],
    ])
    expect(events[0].errors[1].message).toBe('Unknown error')
    expect(events[0].errors[2].message).toContain('malformed source')
    expect(events[0].errors[3].message).toContain('neither data nor a url')
    expect(events[0].errors[5].error).toBe(slideBoom)
    expect(events[0].errors[5].message).toBe('slide auth failed')
  } finally {
    nv.destroy()
  }
})

test('skipping volume 0 via resolveUrl does not report a drawing error; a mismatched drawing does and is not installed', async () => {
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadVolumes([{ url: SPHERE }])
  src.createEmptyDrawing()
  const linkedDoc = parseJsonDocument(
    src.serializeDocument({ format: 'json', linkData: true }),
  )
  const embeddedDoc = parseJsonDocument(
    src.serializeDocument({ format: 'json' }),
  )
  src.destroy()

  const nvSkip = new NiiVue({ backend: 'webgl2' })
  const skipEvents = collectDocumentLoaded(nvSkip)
  try {
    await nvSkip.loadDocument(
      documentFile(JSON.stringify(linkedDoc), 'skip-bg.json'),
      { resolveUrl: () => null },
    )
    expect(nvSkip.volumes).toHaveLength(0)
    expect(skipEvents).toEqual([{ errors: [] }])
  } finally {
    nvSkip.destroy()
  }

  const { drawingBitmapRLE: rle } = embeddedDoc as {
    drawingBitmapRLE: { b64: string }
  }
  const wideRuns = Buffer.from(
    Uint16Array.from(Buffer.from(rle.b64, 'base64')).buffer,
  )
  for (const [bad, message] of [
    [{ drawingBitmapLength: 999_999 }, 'drawing length'],
    [{ drawingBitmapLength: 0 }, 'drawing length'],
    // Elements that count up to the volume, but are not bytes.
    [
      {
        drawingBitmapRLE: {
          $ta: 'Uint16Array',
          b64: wideRuns.toString('base64'),
        },
      },
      'does not fill',
    ],
    // Two voxels, for a whole volume.
    [{ drawingBitmapRLE: { $ta: 'Uint8Array', b64: '/wE=' } }, 'does not fill'],
  ] as const) {
    const nvBadDraw = new NiiVue({ backend: 'webgl2' })
    const drawEvents = collectDocumentLoaded(nvBadDraw)
    try {
      await nvBadDraw.loadDocument(
        documentFile(
          JSON.stringify({ ...embeddedDoc, ...bad }),
          'bad-draw.json',
        ),
      )
      expect(nvBadDraw.volumes).toHaveLength(1)
      expect(nvBadDraw.drawingVolume).toBeNull()
      expect(drawEvents).toHaveLength(1)
      expect(drawEvents[0].errors.map((e) => e.kind)).toEqual(['drawing'])
      expect(drawEvents[0].errors[0].message).toContain(message)
    } finally {
      nvBadDraw.destroy()
    }
  }
})

test('cancelling a document from a drawingChanged listener suppresses documentLoaded', async () => {
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadVolumes([{ url: SPHERE }])
  src.createEmptyDrawing()
  const bytes = src.serializeDocument({ format: 'json' })
  src.destroy()

  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  nv.addEventListener('drawingChanged', () => {
    void nv.loadVolumes([])
  })
  try {
    await nv.loadDocument(documentFile(bytes, 'cancel-draw.json'))
    expect(events).toEqual([])
  } finally {
    nv.destroy()
  }
})

test('a superseded loadDocument with a failing mesh emits no documentLoaded event', async () => {
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  let requested = false
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch() {
      requested = true
      await gate
      return new Response('<GIFTI>broken')
    },
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  try {
    const doc = {
      version: 11,
      meshes: [{ url: new URL('/broken.surf.gii', server.url).href }],
    }
    const loading = nv.loadDocument(
      documentFile(JSON.stringify(doc), 'cancelled.json'),
    )
    for (let i = 0; i < 1000 && !requested; i++) await Bun.sleep(2)
    await nv.loadImage(
      new File(
        [niftiBytes({ dims: [2, 2, 2], datatype: 'uint8', voxel: () => 1 })],
        'winner.nii',
      ),
    )
    release()
    await loading
    expect(events).toEqual([])
    expect(nv.volumes.map((v) => v.name)).toEqual(['winner.nii'])
  } finally {
    server.stop(true)
    nv.destroy()
  }
})

test('loadDocument handles non-string urls, strips signed source urls, and reports missing slide drawing dimensions', async () => {
  const nv = new NiiVue({ backend: 'webgl2' })
  const events = collectDocumentLoaded(nv)
  try {
    // Non-string urls on volumes, meshes and slide sources must not reject the document.
    const malformedDoc = {
      version: 11,
      volumes: [
        { name: 'null-vol', url: null },
        { name: 'num-vol', url: 42 },
      ],
      meshes: [{ name: 'null-mesh', url: null }],
      slidePlane: {
        manifest: {
          id: 's',
          name: 'bad-slide',
          width: 256,
          height: 256,
          tileSize: 256,
          dtype: 'uint8',
          channels: 'encoded-rgb',
          levels: [],
        },
        source: { kind: 'a', url: 42 },
        pixelToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      },
    }
    await nv.loadDocument(
      documentFile(JSON.stringify(malformedDoc), 'non-string-urls.json'),
      { resolveSource: () => null },
    )
    expect(events).toHaveLength(1)
    expect(
      events[0].errors.map((e) => [e.kind, e.index, e.name, e.url]),
    ).toEqual([
      ['volume', 0, 'null-vol', undefined],
      ['volume', 1, 'num-vol', undefined],
      ['mesh', 0, 'null-mesh', undefined],
      ['slidePlane', undefined, 'bad-slide', undefined],
    ])

    // Hand-written documents with signed source URLs must strip tokens from
    // messages, urls and warnings, and zero slide drawing dimensions must report.
    events.length = 0
    warnings.messages.length = 0
    const signedSourceDoc = {
      version: 11,
      volumes: [
        {
          name: '/s.zarr#access_token=SECRET_NAME',
          source: {
            descriptor: {
              kind: 'zarr',
              url: 'https://example.org/s.zarr?token=SECRET_VOL',
            },
            frame: 0,
          },
        },
      ],
      slidePlane: {
        manifest: {
          id: 's',
          name: 'signed-slide',
          width: 256,
          height: 256,
          tileSize: 256,
          dtype: 'uint8',
          channels: 'encoded-rgb',
          levels: [],
        },
        source: {
          kind: 'slide',
          url: 'https://example.org/s.tif?sig=SECRET_SLIDE',
        },
        pixelToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      },
    }
    await nv.loadDocument(
      documentFile(JSON.stringify(signedSourceDoc), 'signed-sources.json'),
      { resolveSource: () => null },
    )
    await nv.loadDocument(
      documentFile(JSON.stringify(signedSourceDoc), 'signed-sources.json'),
      {
        resolveSource: ({ url }) => {
          // The saved URL, and one the host signed itself.
          throw new Error(
            `cannot open ${url} (https://u:SECRET_PW@cdn.org/s?sig=SECRET_HOST)`,
          )
        },
      },
    )
    expect(warnings.messages.join('\n')).toContain('cannot open https://')
    expect(warnings.messages.join('\n')).not.toContain('SECRET_')
    expect(events).toHaveLength(2)
    for (const { errors } of events) {
      expect(errors.map((e) => e.kind)).toEqual(['volume', 'slidePlane'])
      for (const err of errors) {
        expect(err.message).not.toContain('SECRET_')
        expect(err.url).not.toContain('SECRET_')
        expect(err.name).not.toContain('SECRET_')
      }
    }

    events.length = 0
    const zeroSlideDrawDoc = {
      version: 11,
      slidePlane: {
        manifest: {
          id: 's',
          name: 'zero-draw-slide',
          width: 256,
          height: 256,
          tileSize: 256,
          dtype: 'uint8',
          channels: 'encoded-rgb',
          levels: [
            {
              index: 0,
              width: 256,
              height: 256,
              downsample: 1,
              tileWidth: 256,
              tileHeight: 256,
              columns: 1,
              rows: 1,
              codec: 'image/jpeg',
              tiles: [],
            },
          ],
        },
        pixelToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        drawingRLE: { $ta: 'Uint8Array', b64: 'AAA=' },
        drawingWidth: 0,
        drawingHeight: 256,
      },
    }
    await nv.loadDocument(
      documentFile(JSON.stringify(zeroSlideDrawDoc), 'zero-slide-draw.json'),
    )
    expect(events).toHaveLength(1)
    expect(events[0].errors.map((e) => e.kind)).toEqual(['slidePlane'])
    expect(events[0].errors[0].message).toContain('not valid')

    events.length = 0
    zeroSlideDrawDoc.slidePlane.drawingWidth = 256 // one pixel of 256x256
    await nv.loadDocument(
      documentFile(JSON.stringify(zeroSlideDrawDoc), 'cut-slide-draw.json'),
    )
    expect(events[0].errors.map((e) => e.kind)).toEqual(['slidePlane'])
    expect(events[0].errors[0].message).toContain('does not fill')
  } finally {
    nv.destroy()
  }
})
