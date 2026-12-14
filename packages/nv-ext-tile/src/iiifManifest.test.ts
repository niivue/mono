import { describe, expect, spyOn, test } from 'bun:test'
import NiiVue, {
  type DocumentSourceResolver,
  NVSlide,
  type SlideFetch,
} from '@niivue/niivue'
import { openSlide, resolveSlideSource, SLIDE_SOURCE_KIND } from './open'

const V2 = 'http://iiif.io/api/presentation/2/context.json'
const V3 = 'http://iiif.io/api/presentation/3/context.json'
const PDM = 'http://creativecommons.org/publicdomain/mark/1.0/'
const IMAGE2 = 'http://iiif.io/api/image/2/level1.json'

/** Serves JSON by URL, as a server that ignores Range does. */
const serve =
  (docs: Record<string, unknown>): SlideFetch =>
  async (url) =>
    url in docs ? Response.json(docs[url]) : new Response('', { status: 404 })

const v3Canvas = (label: string, service: object) => ({
  type: 'Canvas',
  label: { none: [label] },
  items: [{ items: [{ body: { type: 'Image', service: [service] } }] }],
})
const v3 = {
  '@context': V3,
  id: 'https://h.test/v3',
  type: 'Manifest',
  label: { de: ['Buch'], en: ['Book'] },
  rights: PDM,
  requiredStatement: {
    label: { en: ['Attribution'] },
    value: { en: ['<span>A &amp; B<script>x</script></span>'] },
  },
  items: [
    // A v2 service, as Wellcome embeds in v3, and a label that says nothing.
    v3Canvas('-', {
      '@id': 'https://img.test/1',
      '@type': 'ImageService2',
      profile: IMAGE2,
    }),
    v3Canvas('closed', {
      id: 'https://img.test/2',
      type: 'ImageService3',
      service: [{ id: 'https://img.test/login', type: 'AuthProbeService2' }],
    }),
    { type: 'Canvas' },
    v3Canvas('fol. 2r', {
      '@context': 'http://iiif.io/api/image/2/context.json',
      '@id': 'https://img.test/3/',
    }),
  ],
}
const v2 = {
  '@context': V2,
  '@id': 'https://h.test/v2',
  '@type': 'sc:Manifest',
  label: 'Livre',
  license: PDM,
  attribution: 'The <b>Library</b>',
  sequences: [
    {
      canvases: ['1r', '1v'].map((label) => ({
        label,
        images: [
          {
            on: `https://h.test/${label}#xywh=10,10,5,5`,
            resource: { service: { '@id': 'https://no', profile: IMAGE2 } },
          },
          {
            resource: {
              service: { '@id': `https://img.test/${label}`, profile: IMAGE2 },
            },
          },
        ],
      })),
    },
  ],
}
const info = {
  '@id': 'https://img.test/1',
  width: 300,
  height: 200,
  tiles: [{ width: 256, scaleFactors: [1, 2] }],
}

describe('a IIIF manifest', () => {
  test('v3: lists canvases, reports the rest, and opens one as a saveable image', async () => {
    const asked: string[] = []
    // The images are on another origin, so a plain fetch reads them.
    const plain = spyOn(globalThis, 'fetch').mockImplementation((async (
      url: string,
      init?: RequestInit,
    ) => {
      asked.push(`${url} ${init?.credentials}`)
      return Response.json(info)
    }) as typeof fetch)
    try {
      const { kind, candidates, skipped } = await openSlide(
        'https://h.test/v3',
        { fetch: serve({ 'https://h.test/v3': v3 }) },
      )
      expect(kind).toBe('iiif-manifest')
      expect(candidates.map((c) => c.label)).toEqual([
        'canvas 1',
        'canvas 4: fol. 2r',
      ])
      expect(skipped).toEqual([
        { label: 'canvas 2: closed', reason: 'needs a login' },
        { label: 'canvas 3', reason: 'no IIIF image service' },
      ])
      const source = await candidates[0]?.open()
      expect(asked).toEqual(['https://img.test/1/info.json omit'])
      expect(source?.manifest.attribution).toEqual({
        title: 'Book',
        license: PDM,
        credit: 'A & B x',
      })
      expect(source?.descriptor).toEqual({
        kind: SLIDE_SOURCE_KIND,
        url: 'https://img.test/1/info.json',
        params: { format: 'iiif', foreign: true },
      })
    } finally {
      plain.mockRestore()
    }
  })

  test('a saved canvas reopens with its credit, and without a fetch it was not entitled to', async () => {
    const g = globalThis as Record<string, unknown>
    const had = { raf: g.requestAnimationFrame, cancel: g.cancelAnimationFrame }
    g.requestAnimationFrame = () => 0 // both absent under bun
    g.cancelAnimationFrame = () => {}
    const plain = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      Response.json(info)) as unknown as typeof globalThis.fetch)
    const authed: string[] = []
    const docs = serve({ 'https://h.test/v3': v3 })
    const fetch: SlideFetch = (url) => {
      authed.push(url)
      return docs(url)
    }
    try {
      const { candidates } = await openSlide('https://h.test/v3', { fetch })
      const first = await candidates[0]?.open()
      if (!first) throw new Error('no source')
      authed.length = 0
      let source = first
      // Twice: a reopened slide is saved again.
      for (let i = 0; i < 2; i++) {
        const nv = new NiiVue({ backend: 'webgl2' })
        nv.setSlidePlane(NVSlide.fromSource(source), {
          pixelToWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        })
        const bytes = nv.serializeDocument({ format: 'json' })
        nv.destroy()
        let reopened: ReturnType<DocumentSourceResolver>
        const again = new NiiVue({ backend: 'webgl2' })
        await again.loadDocument(new File([new Uint8Array(bytes)], 'doc.nvd'), {
          resolveSource: (d, context) => {
            reopened = resolveSlideSource({ fetch })(d, context)
            return reopened
          },
        })
        source = (await reopened) as typeof first
        again.destroy()
        expect(source.manifest.attribution).toEqual(first.manifest.attribution)
        expect(source.descriptor).toEqual(first.descriptor)
      }
      expect(authed).toEqual([])
    } finally {
      plain.mockRestore()
      g.requestAnimationFrame = had.raf
      g.cancelAnimationFrame = had.cancel
    }
  })

  test('v2: takes the image that fills each canvas', async () => {
    const fetch = serve({
      'https://h.test/v2': v2,
    })
    const { candidates } = await openSlide('https://h.test/v2', { fetch })
    expect(candidates.map((c) => c.label)).toEqual([
      'canvas 1: 1r',
      'canvas 2: 1v',
    ])
  })
})

describe('a IIIF collection', () => {
  const collection = (id: string, parts: object) => ({
    '@context': V2,
    '@id': id,
    '@type': 'sc:Collection',
    ...parts,
  })
  const sub = (n: number) => ({
    '@id': `https://h.test/c${n}`,
    '@type': 'sc:Collection',
    label: `c${n}`,
  })

  test('lists members on demand, and drops a collection it is inside', async () => {
    const fetch = serve({
      'https://h.test/c0': collection('https://h.test/c0', {
        manifests: [
          {
            '@id': 'https://h.test/v2',
            '@type': 'sc:Manifest',
            label: 'Livre',
          },
        ],
        collections: [sub(1)],
      }),
      'https://h.test/c1': collection('https://h.test/c1', {
        members: [sub(0), sub(2)],
      }),
      'https://h.test/v2': v2,
    })
    const { candidates } = await openSlide('https://h.test/c0', { fetch })
    expect(candidates.map((c) => c.label)).toEqual(['c1', 'Livre'])
    expect((await candidates[1]?.list?.())?.length).toBe(2)
    const inner = await candidates[0]?.list?.()
    expect(inner?.map((c) => c.label)).toEqual(['c2'])
  })

  test('stops an endless nest', async () => {
    const fetch: SlideFetch = async (url) => {
      const n = Number(url.slice('https://h.test/c'.length))
      return Response.json(collection(url, { collections: [sub(n + 1)] }))
    }
    let { candidates } = await openSlide('https://h.test/c0', { fetch })
    const descend = async () => {
      for (let i = 0; i < 20; i++)
        candidates = (await candidates[0]?.list?.()) ?? []
    }
    await expect(descend()).rejects.toThrow('over 8 nested')
  })
})
