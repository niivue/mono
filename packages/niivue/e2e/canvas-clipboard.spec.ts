import { expect } from '@playwright/test'
import { test } from './sharedPage'

// The system clipboard is shared by parallel workers and the user's desktop:
// navigator.clipboard is stubbed and the paste event is synthetic.
test('Cmd/Ctrl+C copies a PNG and a scene; paste reopens the scene', async ({
  page,
}) => {
  const result = await page.evaluate(`(async () => {
    const { default: NiiVue } = await import('/src/index.ts')
    const { pointerRig, waitUntil } = window.__e2eHelpers
    const { c, ev } = pointerRig(400, 300)
    const nv = new NiiVue({ backend: 'webgl2', devicePixelRatio: 1 })
    await nv.attachToCanvas(c)
    await nv.loadVolumes([{ url: '/volumes/mni152.nii.gz', colormap: 'warm' }])
    let written = null
    navigator.clipboard.write = async (items) => { written = items }
    navigator.clipboard.read = async () => written
    ev('pointermove', 100, 100, { buttons: 0 })
    const copy = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true })
    c.dispatchEvent(copy)
    await waitUntil(() => written)
    const [item] = written
    const png = await item.getType('image/png')
    const scene = await item.getType('web application/x-niivue-document')
    await nv.setVolume(0, { colormap: 'gray' })
    const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })
    c.dispatchEvent(paste)
    await waitUntil(() => nv.volumes[0]?.colormap === 'warm')
    // No scene readable (Safari, Firefox, a denied prompt): the copied PNG
    // must not replace the scene as a volume.
    navigator.clipboard.read = async () => { throw new DOMException('denied', 'NotAllowedError') }
    const pngOnly = new DataTransfer()
    pngOnly.items.add(new File([png], 'image.png', { type: 'image/png' }))
    const loads = []
    const loadFiles = nv.loadFiles.bind(nv)
    nv.loadFiles = async (files) => { loads.push(files.length); return loadFiles(files) }
    c.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: pngOnly }))
    await new Promise((r) => setTimeout(r, 100))
    const imageLoads = loads.length
    const url = nv.volumes[0].url
    // A volume fetched by a bare relative name links too; only a File embeds.
    nv.volumes[0].url = 'mni152.nii.gz'
    written = null
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
    await waitUntil(() => written)
    const relative = await written[0].getType('web application/x-niivue-document')
    // A File's bare name stays unfetchable after a paste restores it from the
    // embedded data, so the next copy must embed it again.
    const bytes = await (await fetch('/volumes/mni152.nii.gz')).arrayBuffer()
    await nv.loadFiles([new File([bytes], 'mni152.nii.gz')])
    const copyScene = async () => {
      written = null
      c.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
      await waitUntil(() => written)
      return written[0].getType('web application/x-niivue-document')
    }
    const fromFile = await copyScene()
    navigator.clipboard.read = async () => written
    c.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() }))
    await waitUntil(() => nv.volumes[0] && !nv.volumes[0]._sourceFile)
    const recopied = await copyScene()
    // Detached image data the document cannot link (here a File) embeds, and
    // the volume a paste restores from it embeds again on the next copy.
    const afni = '/volumes/afni/DT_FA+orig'
    const brik = await (await fetch(afni + '.BRIK.gz')).arrayBuffer()
    await nv.loadVolumes([{ url: afni + '.HEAD', urlImageData: new File([brik], 'fa.BRIK.gz') }])
    const pairCopy = await copyScene()
    c.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() }))
    await waitUntil(() => nv.volumes[0] && !nv.volumes[0]._urlImageData)
    const pairRecopy = await copyScene()
    // A mesh restored from an embedded document keeps a url it never fetched.
    await nv.loadMeshes([{ url: '/meshes/CIT168.mz3' }])
    const meshLinked = await copyScene()
    await nv.loadDocument(new File([nv.serializeDocument()], 'embedded.nvd'))
    const meshRecopy = await copyScene()
    // An embedded mesh over the 64 MB cap is caught before serializing.
    nv.meshes[0].perVertexColors = new Uint32Array(17 * 1024 * 1024)
    let serialized = 0
    const serialize = nv.serializeDocument.bind(nv)
    nv.serializeDocument = (o) => (serialized++, serialize(o))
    written = null
    c.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true }))
    await waitUntil(() => written)
    return {
      overCap: { serialized, types: written[0].types },
      meshBytes: [meshLinked.size, meshRecopy.size],
      pairBytes: [pairCopy.size, pairRecopy.size],
      fromFileBytes: fromFile.size,
      recopiedBytes: recopied.size,
      relativeSceneBytes: relative.size,
      imageLoads,
      volumeCount: nv.volumes.length,
      copyPrevented: copy.defaultPrevented,
      clipPlaneIndex: nv.currentClipPlaneIndex,
      types: item.types,
      pngType: png.type,
      pngBytes: png.size,
      sceneBytes: scene.size,
      sceneType: scene.type,
      pastePrevented: paste.defaultPrevented,
      url,
    }
  })()`)
  expect(result).toMatchObject({
    copyPrevented: true,
    clipPlaneIndex: 0,
    types: ['image/png', 'web application/x-niivue-document'],
    pngType: 'image/png',
    // Chromium refuses the whole item when a blob's type differs from its key.
    sceneType: 'web application/x-niivue-document',
    pastePrevented: true,
    imageLoads: 0,
    volumeCount: 1,
  })
  expect(result.pngBytes).toBeGreaterThan(1000)
  // Linked, not embedded: the MNI voxels alone are megabytes.
  expect(result.sceneBytes).toBeLessThan(64 * 1024)
  expect(result.relativeSceneBytes).toBeLessThan(64 * 1024)
  expect(result.fromFileBytes).toBeGreaterThan(1024 * 1024)
  expect(result.recopiedBytes).toBeGreaterThan(1024 * 1024)
  expect(Math.min(...result.pairBytes)).toBeGreaterThan(64 * 1024)
  expect(result.overCap).toEqual({ serialized: 0, types: ['image/png'] })
  expect(result.meshBytes[1]).toBeGreaterThan(result.meshBytes[0] + 64 * 1024)
  expect(result.url).toMatch(/^http.*\/volumes\/mni152\.nii\.gz$/)
})
