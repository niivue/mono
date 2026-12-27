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
    // A relative name: the page is /examples/index.html.
    await nv.loadVolumes([{ url: '../volumes/mni152.nii.gz', colormap: 'warm' }])
    let written = null
    navigator.clipboard.write = async (items) => { written = items }
    navigator.clipboard.read = async () => written
    ev('pointermove', 100, 100, { buttons: 0 })
    const TYPE = 'web application/x-niivue-document'
    let copy
    const copyScene = async () => {
      written = null
      copy = new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true, cancelable: true })
      c.dispatchEvent(copy)
      await waitUntil(() => written)
      return written[0].getType(TYPE)
    }
    const paste = (data = new DataTransfer()) => {
      const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
      c.dispatchEvent(e)
      return e
    }
    // Links resolve where the volume was fetched, not against a later route.
    const page = location.href
    history.replaceState(null, '', '/examples/view/x/')
    const scene = await copyScene()
    history.replaceState(null, '', page)
    const [item] = written
    const png = await item.getType('image/png')
    await nv.setVolume(0, { colormap: 'gray' })
    const pasted = paste()
    await waitUntil(() => nv.volumes[0]?.colormap === 'warm')
    const url = nv.volumes[0].url
    // No scene readable (Safari, Firefox, a denied prompt): the copied PNG
    // must not replace the scene as a volume.
    navigator.clipboard.read = async () => { throw new DOMException('denied', 'NotAllowedError') }
    let loads = 0
    const loadFiles = nv.loadFiles.bind(nv)
    nv.loadFiles = async (files) => { loads++; return loadFiles(files) }
    const pngOnly = new DataTransfer()
    pngOnly.items.add(new File([png], 'image.png', { type: 'image/png' }))
    paste(pngOnly)
    await new Promise((r) => setTimeout(r, 100))
    nv.loadFiles = loadFiles
    // A moved volume embeds, so it pastes where it was moved.
    const x0 = nv.volumes[0].hdr.affine[0][3]
    await nv.applyVolumeTransform(0, { translation: [20, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    const moved = await copyScene()
    navigator.clipboard.read = async () => written
    await nv.applyVolumeTransform(0, { translation: [-20, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    paste()
    await waitUntil(() => nv.volumes[0] && nv.volumes[0].hdr.affine[0][3] !== x0)
    const movedBy = nv.volumes[0].hdr.affine[0][3] - x0
    // A dropped File, and the volume a paste restores from it, embed too.
    const bytes = await (await fetch('/volumes/mni152.nii.gz')).arrayBuffer()
    await nv.loadFiles([new File([bytes], 'mni152.nii.gz')])
    const fromFile = await copyScene()
    const dropped = nv.volumes[0]
    paste()
    await waitUntil(() => nv.volumes[0] && nv.volumes[0] !== dropped)
    const recopied = await copyScene()
    // A paste whose clipboard read outlasts a newer load must not replace it.
    let release
    navigator.clipboard.read = () => new Promise((r) => { release = () => r(written) })
    paste()
    await nv.loadVolumes([{ url: '/volumes/hippo.nii.gz' }])
    release()
    await new Promise((r) => setTimeout(r, 300))
    const afterLatePaste = nv.volumes.map((v) => v.name)
    navigator.clipboard.read = () => new Promise((r) => { release = () => r(written) })
    paste()
    await nv.loadMeshes([{ url: '/meshes/CIT168.mz3' }])
    release()
    await new Promise((r) => setTimeout(r, 300))
    const meshAfterLatePaste = nv.meshes.map((m) => m.url)
    // A route change during the AFNI sibling probe still pairs the header with
    // the data beside it, and the rest of a one-frame preview loads from there.
    await nv.loadVolumes([{ url: '../volumes/afni/DT_V1+orig.HEAD', limitFrames4D: 1 }])
    const realFetch = window.fetch
    window.fetch = (u, o) => {
      history.replaceState(null, '', '/examples/view/x/')
      return realFetch(u, o)
    }
    await nv.addVolume({ url: '../volumes/afni/DT_FA+orig.HEAD' })
    window.fetch = realFetch
    const afniData = nv.volumes[1]?._urlImageData
    await nv.loadDeferred4DVolumes(nv.volumes[0].id)
    const v1Frames = [nv.volumes[0].nFrame4D, nv.volumes[0].nTotalFrame4D]
    history.replaceState(null, '', page)
    return {
      types: item.types,
      pngType: png.type,
      pngBytes: png.size,
      sceneType: scene.type,
      sceneBytes: scene.size,
      embeddedBytes: [moved.size, fromFile.size, recopied.size],
      movedBy,
      copyPrevented: copy.defaultPrevented,
      pastePrevented: pasted.defaultPrevented,
      clipPlaneIndex: nv.currentClipPlaneIndex,
      imageLoads: loads,
      afterLatePaste,
      meshAfterLatePaste,
      afniData,
      v1Frames,
      url,
    }
  })()`)
  expect(result).toMatchObject({
    types: ['image/png', 'web application/x-niivue-document'],
    pngType: 'image/png',
    // Chromium refuses the whole item when a blob's type differs from its key.
    sceneType: 'web application/x-niivue-document',
    copyPrevented: true,
    pastePrevented: true,
    clipPlaneIndex: 0,
    imageLoads: 0,
    movedBy: 20,
    afterLatePaste: ['/volumes/hippo.nii.gz'],
    meshAfterLatePaste: ['/meshes/CIT168.mz3'],
    v1Frames: [3, 3],
  })
  expect(result.afniData).toMatch(/^http.*\/volumes\/afni\/DT_FA\+orig\.BRIK/)
  expect(result.pngBytes).toBeGreaterThan(1000)
  // Linked, not embedded: the MNI voxels alone are megabytes.
  expect(result.sceneBytes).toBeLessThan(64 * 1024)
  expect(Math.min(...result.embeddedBytes)).toBeGreaterThan(1024 * 1024)
  expect(result.url).toMatch(/^http.*\/volumes\/mni152\.nii\.gz$/)
})
