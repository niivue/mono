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
    return {
      copyPrevented: copy.defaultPrevented,
      clipPlaneIndex: nv.currentClipPlaneIndex,
      types: item.types,
      pngType: png.type,
      pngBytes: png.size,
      sceneBytes: scene.size,
      pastePrevented: paste.defaultPrevented,
      url: nv.volumes[0].url,
    }
  })()`)
  expect(result).toMatchObject({
    copyPrevented: true,
    clipPlaneIndex: 0,
    types: ['image/png', 'web application/x-niivue-document'],
    pngType: 'image/png',
    pastePrevented: true,
  })
  expect(result.pngBytes).toBeGreaterThan(1000)
  // Linked, not embedded: the MNI voxels alone are megabytes.
  expect(result.sceneBytes).toBeLessThan(64 * 1024)
  expect(result.url).toMatch(/^http.*\/volumes\/mni152\.nii\.gz$/)
})
