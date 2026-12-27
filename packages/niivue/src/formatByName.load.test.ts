import { expect, spyOn, test } from 'bun:test'
import NiiVue from '@/index'
import { readDevImageBuffer } from '@/testing/headless'

// Object stores (IPFS, presigned blobs) serve files at URLs with no extension,
// so only `name` tells the format.

test('formats fall back to name', async () => {
  const files: Record<string, BodyInit> = {
    'https://x.test/tri': 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n',
    'https://x.test/tract': readDevImageBuffer('meshes/tract.IFOF_R.trk'),
    'https://x.test/weights': '1\n2\n',
    'https://x.test/label': '#!ascii label\n1\n2 0.0 1.0 0.0 0.0\n',
    'https://x.test/signal': '1\t2\n3\t4\n',
  }
  const fetchMock = spyOn(globalThis, 'fetch').mockImplementation(
    (async (input: RequestInfo | URL) =>
      new Response(files[String(input)])) as typeof fetch,
  )
  const nv = new NiiVue()
  try {
    await nv.loadMeshes([
      {
        url: 'https://x.test/tri',
        name: 'tri.obj',
        layers: [{ url: 'https://x.test/label', name: 'lh.motor.label' }],
      },
      {
        url: 'https://x.test/tract',
        name: 'IFOF.trk',
        layers: [{ url: 'https://x.test/weights', name: 'weights.txt' }],
      },
    ])
    // loadImage picks the kind of loader, not only the reader.
    await nv.addImage('https://x.test/tri', { name: 'tri.obj' })
    await nv.addImage('https://x.test/signal', {
      name: 'physio.tsv',
      sidecar: { samplingFrequency: 1, startTime: 0, columns: ['a', 'b'] },
    })
    expect(nv.meshes.map((m) => m.kind)).toEqual(['mesh', 'tract', 'mesh'])
    expect(nv.meshes[0].layers[0].colormapLabel?.labels).toContain('motor')
    expect(Object.keys(nv.meshes[1].trx?.dps ?? {})).toEqual(['weights.txt'])
    expect(nv.signals.map((s) => s.name)).toEqual(['physio.tsv'])
  } finally {
    fetchMock.mockRestore()
    nv.destroy()
  }
})
