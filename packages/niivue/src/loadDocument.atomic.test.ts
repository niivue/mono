import { expect, test } from 'bun:test'
import { lookupColorMap } from '@/cmap/NVCmaps'
import NiiVue, { type ChunkedVolumeSource, NiiDataType } from '@/index'
import {
  devImagePath,
  devImageUrl,
  documentFile,
  niftiBytes,
  parseJsonDocument,
} from '@/testing/headless'

// A document with a signal and a linked mesh whose fetch the test holds open,
// so a load can land while the document is still loading its data.
async function heldDocument(colormaps?: Record<string, unknown>) {
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadSignals({ url: devImageUrl('signals/cardiac.tsv.gz') })
  const doc = parseJsonDocument(src.serializeDocument({ format: 'json' }))
  src.destroy()
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  let requests = 0
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      requests++
      await gate
      return new Response(Bun.file(devImagePath(new URL(req.url).pathname)))
    },
  })
  const meshUrl = new URL('/meshes/CIT168.mz3', server.url).href
  doc.meshes = [{ url: meshUrl }]
  if (colormaps) doc.colormaps = colormaps as typeof doc.colormaps
  const file = documentFile(JSON.stringify(doc), 'held.json')
  const fetched = async (count = 1) => {
    for (let i = 0; i < 1000 && requests < count; i++) await Bun.sleep(2) // HTTP time
  }
  return { file, meshUrl, release, fetched, server }
}

test('a volume load while a document loads its data leaves the scene whole', async () => {
  const held = await heldDocument()
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    await nv.loadMeshes([{ url: devImageUrl('meshes/scalp.mz3') }])
    await nv.loadSignals({ url: devImageUrl('signals/cardiac.tsv.gz') })
    nv.azimuth = 200
    const [mesh] = nv.meshes
    const [signal] = nv.model.signals
    const seen: string[] = []
    for (const type of [
      'meshRemoved',
      'signalRemoved',
      'documentLoaded',
      'change',
    ])
      nv.addEventListener(type, () => seen.push(type))

    const loading = nv.loadDocument(held.file)
    await held.fetched()
    const image = new File(
      [niftiBytes({ dims: [2, 2, 2], datatype: 'uint8', voxel: () => 1 })],
      'next.nii',
    )
    await nv.loadImage(image)
    held.release()
    await loading

    // Nothing of the document applied; the image joined the old scene.
    expect(nv.volumes.map((v) => v.name)).toEqual(['next.nii'])
    expect(nv.meshes).toEqual([mesh])
    expect(nv.model.signals).toEqual([signal])
    expect(nv.azimuth).toBe(200)
    expect(seen).toEqual([])
  } finally {
    held.server.stop(true)
    nv.destroy()
  }
})

test('a signal added while a document loads its data joins the document', async () => {
  const held = await heldDocument()
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    const loading = nv.loadDocument(held.file)
    await held.fetched()
    await nv.loadSignals({ url: devImageUrl('signals/bold.nii.gz') })
    const [late] = nv.model.signals
    held.release()
    await loading

    expect(nv.meshes.map((m) => m.name)).toEqual([held.meshUrl])
    expect(nv.model.signals).toHaveLength(2) // the document's, then the late one
    expect(nv.model.signals[1]).toBe(late)
  } finally {
    held.server.stop(true)
    nv.destroy()
  }
})

test('a mesh load after a document swapped in keeps its streamed volume coming', async () => {
  // Chunk fetches wait on `gate` while `holding`.
  let holding = false
  let fetching = false
  let release: () => void = () => {}
  const gate = new Promise<void>((r) => {
    release = r
  })
  const source = (): ChunkedVolumeSource => ({
    levels: [{ level: 0, shape: [8, 8, 8], spacing: [1, 1, 1] }],
    datatypeCode: NiiDataType.DT_UINT8,
    async fetchChunk({ texDims }) {
      fetching = true
      if (holding) await gate
      return new Uint8Array(texDims[0] * texDims[1] * texDims[2]).fill(9)
    },
  })
  const src = new NiiVue({ backend: 'webgl2' })
  await src.loadVolumes([{ url: devImageUrl('volumes/mni152.nii.gz') }])
  await src.loadChunkedVolume(source(), {
    coarseFloor: false,
    descriptor: { kind: 'test', url: 'https://example.org/s.zarr' },
    name: 'stream',
  })
  const bytes = src.serializeDocument({ format: 'json' })
  src.destroy()

  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    let loaded = false
    nv.addEventListener('documentLoaded', () => {
      loaded = true
    })
    holding = true
    fetching = false
    const loading = nv.loadDocument(documentFile(bytes), {
      resolveSource: source,
    })
    for (let i = 0; i < 1000 && !fetching; i++) await Bun.sleep(2)
    // Swapped in: the streamed volume is still loading.
    expect(nv.volumes[0]?.name).toEndWith('mni152.nii.gz')
    expect(loaded).toBe(false)
    const meshes = nv.loadMeshes([{ url: devImageUrl('meshes/scalp.mz3') }])
    release()
    await Promise.all([loading, meshes])
    expect(nv.volumes.map((v) => v.name.split('/').pop())).toEqual([
      'mni152.nii.gz',
      'stream',
    ])
    expect(nv.meshes.length).toBe(1)
    expect(loaded).toBe(true)
  } finally {
    nv.destroy()
  }
})

test('documents cancelled while loading leave no colormaps behind', async () => {
  const held = await heldDocument({
    AtomicTestRed: { R: [0, 255], G: [0, 0], B: [0, 0] },
  })
  const nv = new NiiVue({ backend: 'webgl2' })
  try {
    const first = nv.loadDocument(held.file)
    await held.fetched()
    const second = nv.loadDocument(held.file)
    await held.fetched(2)
    await nv.loadImage(
      new File(
        [niftiBytes({ dims: [2, 2, 2], datatype: 'uint8', voxel: () => 1 })],
        'next.nii',
      ),
    )
    held.release()
    await Promise.all([first, second])
    expect(lookupColorMap('AtomicTestRed')).toBeNull()
  } finally {
    held.server.stop(true)
    nv.destroy()
  }
})
