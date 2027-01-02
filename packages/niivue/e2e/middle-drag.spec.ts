import { expect } from '@playwright/test'
import { test } from './sharedPage'
import { syntheticVolume } from './syntheticVolume'

test('a middle drag pans the slice and reports its button', async ({
  page,
}) => {
  await page.evaluate(`(async () => {
    const { default: NiiVue, SLICE_TYPE } = await import('/src/index.ts')
    const synth = ${syntheticVolume}
    const c = window.__e2eHelpers.pointerRig(300).c
    const nv = new NiiVue({ sliceType: SLICE_TYPE.AXIAL })
    await nv.attachToCanvas(c)
    await nv.loadVolumes([{ url: synth() }])
    window.seen = { buttons: [], isAutoScrollBlocked: false }
    nv.addEventListener('dragRelease', (e) => seen.buttons.push(e.detail.button))
    c.addEventListener('mousedown', (e) => { seen.isAutoScrollBlocked = e.defaultPrevented })
    window.nv = nv
    window.target = c
  })()`)
  const box = await page.evaluate(`(() => {
    const r = target.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  const { x, y } = box as { x: number; y: number }
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x + 40, y, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  const r = (await page.evaluate(
    `({ ...seen, pan: [...nv.pan2Dxyzmm], cross: [...nv.crosshairPos] })`,
  )) as Record<string, unknown>
  expect(Math.abs((r.pan as number[])[0])).toBeGreaterThan(1)
  expect(r.cross).toEqual([0.5, 0.5, 0.5])
  expect(r.buttons).toEqual([1])
  expect(r.isAutoScrollBlocked).toBe(true)
})
