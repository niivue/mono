import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'
import { test } from './sharedPage'

// A probe dragged on a 30-degree tilted volume, then moved through nv-mcp's
// edit_annotations: two slices deeper, then onto the crosshair's slice (the
// depth where_am_i reports). A drag stores the press depth but anchors at the
// release point, and on a tilted volume a depth picks a voxel layer only with
// an in-plane point: rebuilding the position from the depth alone sampled the
// wrong layer, which hand-built (undragged) fixtures never showed. Voxels hold
// their slice index k, so a probe's value is the layer it samples.
const here = path.dirname(fileURLToPath(import.meta.url))
// Built as an entry by vite.config.e2e.ts for the bundled suite.
const marks = path.resolve(here, '../../nv-mcp/src/browser/marks.ts')

test('a dragged probe on an oblique volume moves layers through nv-mcp', async ({
  page,
}) => {
  const out = await page.evaluate(`(async () => {
    const { default: NiiVue, SLICE_TYPE } = await import('/src/index.ts')
    const { markHandlers } = await import('/@fs${marks}')
    const n = 32, o = n / 2, c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6)
    const buf = new ArrayBuffer(352 + n * n * n * 2)
    const dv = new DataView(buf)
    dv.setInt32(0, 348, true)
    ;[3, n, n, n, 1, 1, 1, 1].forEach((v, i) => dv.setInt16(40 + i * 2, v, true))
    dv.setInt16(70, 512, true); dv.setInt16(72, 16, true) // uint16
    ;[1, 1, 1, 1].forEach((v, i) => dv.setFloat32(76 + i * 4, v, true))
    dv.setFloat32(108, 352, true); dv.setFloat32(112, 1, true)
    dv.setInt16(254, 1, true) // sform
    const srow = [[1, 0, 0, -o], [0, c, -s, -o], [0, s, c, -o]]
    srow.forEach((r, i) => r.forEach((v, j) => dv.setFloat32(280 + i * 16 + j * 4, v, true)))
    ;[0x6e, 0x2b, 0x31, 0].forEach((b, i) => dv.setUint8(344 + i, b))
    for (let i = 0; i < n * n * n; i++) dv.setUint16(352 + i * 2, Math.floor(i / (n * n)), true)
    const cv = document.createElement('canvas')
    cv.width = 400; cv.height = 400
    cv.style.cssText = 'position:fixed;left:0;top:0;width:400px;height:400px'
    document.body.appendChild(cv)
    const nv = new NiiVue({ backend: 'webgl2', sliceType: SLICE_TYPE.AXIAL })
    await nv.attachToCanvas(cv)
    await nv.loadVolumes([{ url: new File([buf], 'tilt.nii') }])
    nv.annotationIsEnabled = true
    nv.annotationTool = 'measurePoint'
    cv.setPointerCapture = () => {}
    cv.releasePointerCapture = () => {}
    const r = cv.getBoundingClientRect()
    const ev = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y,
      button: type === 'pointermove' ? -1 : 0, buttons: 1, pointerType: 'mouse' }))
    // Off the crosshair's half-voxel tie, mid-volume; press and release apart.
    nv.setCrosshairPos(nv.vox2mm([o - 1, o - 1, o - 1]))
    ev('pointerdown', 196, 197); ev('pointermove', 199, 199); ev('pointermove', 202, 200); ev('pointerup', 202, 200)
    const h = markHandlers({ view: nv, beforeAnswer() {} })
    const listed = () => h.list_annotations({ polygons: true }).annotations[0]
    const replace = (a) => h.edit_annotations({ action: 'replace', ids: [a.id], annotations: [a] })
    const value = () => nv.annotations[0].stats?.value
    const paths = (svg) => svg.match(/<path /g)?.length ?? 0
    const cross = nv.getCrosshairPos()
    // The viewer's depth (along world z, at the crosshair) that shows layer k.
    const depthOf = (k) => (k + s * (cross[1] + o)) / c - o
    const k0 = Math.round(value())
    replace({ ...listed(), slicePosition: listed().slicePosition + 2 / c })
    const rel = { value: value(), atDest: paths(nv.annotationsToSVG(0, depthOf(k0 + 2))), atOld: paths(nv.annotationsToSVG(0, depthOf(k0))) }
    nv.setCrosshairPos([cross[0], cross[1], depthOf(k0 - 2)])
    const z = nv.getCrosshairPos()[2]
    replace({ ...listed(), slicePosition: z })
    const abs = { value: value(), here: paths(nv.annotationsToSVG(0, z)) }
    return { k0, rel, abs }
  })()`)
  const { k0, rel, abs } = out as {
    k0: number
    rel: { value: number; atDest: number; atOld: number }
    abs: { value: number; here: number }
  }
  expect(k0).toBeGreaterThan(2)
  expect(rel).toEqual({ value: k0 + 2, atDest: 1, atOld: 0 })
  expect(abs).toEqual({ value: k0 - 2, here: 1 })
})
