// Runs the built widget.js in Chromium with stand-in models, as a notebook
// frontend would: two viewers sharing one module (marimo does that; Jupyter
// imports the module once per viewer). No Python, no network.
import { deepStrictEqual, ok } from 'node:assert'
import { chromium } from '@playwright/test'
import { defaultLaunchOptions } from '../../niivue/e2e/launchOptions'
import { syntheticVolume } from '../../niivue/e2e/syntheticVolume'

const page_ = `<!doctype html><div id="a"></div><div id="b"></div><div id="a2"></div>
<script type="module">
import widget from '/widget.js'
const file = (${syntheticVolume})()
const bytes = new DataView(await file.arrayBuffer())
async function viewer(id, height) {
  const values = {
    _anywidget_id: 'ipyniivue.widget.NiiVue', _viewer_id: id, height,
    backend: 'webgl2', _subscribed_events: [], _msg_inbox: [], _slot_1: bytes,
  }
  const handlers = {}
  const waiting = {}
  const model = {
    get: (k) => values[k] ?? null,
    set(k, v) {
      values[k] = v
      if (k === '_msg_outbox') for (const m of v) waiting[m.body.req_id]?.(m.body)
    },
    save_changes() {},
    on: (e, h) => { handlers[e] = h },
    off() {},
  }
  let seq = 0
  const call = (cmd, args, extra) => new Promise((resolve) => {
    waiting[++seq] = resolve
    values._msg_inbox = [{ seq, body: { cmd, args, req_id: seq, ...extra } }]
    handlers['change:_msg_inbox']()
  })
  await widget.initialize({ model })
  const show = (at = id) => widget.render({ model, el: document.getElementById(at) })
  const hide = await show()
  const loaded = await call('__add_volume_from_bytes', [file.name, {}], { _slot: '_slot_1' })
  if (!loaded.ok) throw new Error(loaded.error)
  return { call, show, hide }
}
window.a = await viewer('a', 300)
window.b = await viewer('b', 200)
window.ready = true
</script>`

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (req) =>
    new URL(req.url).pathname === '/widget.js'
      ? new Response(
          Bun.file(`${import.meta.dir}/../src/ipyniivue/static/widget.js`),
        )
      : new Response(page_, { headers: { 'content-type': 'text/html' } }),
})
const browser = await chromium.launch(defaultLaunchOptions)
try {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.text().includes('no view ready')) errors.push(m.text())
  })
  await page.goto(server.url.href)
  await page
    .waitForFunction('window.ready', null, { timeout: 30_000 })
    .catch((e) => {
      throw new Error(`${errors.join('\n')}\n${e}`)
    })

  const check = async (id: string, height: number) => {
    const canvas = page.locator(`#${id} canvas`)
    deepStrictEqual((await canvas.boundingBox())?.height, height)
    // The volume is mid-grey to white on black; labels alone cover far less.
    const png = (await canvas.screenshot()).toString('base64')
    const lit = await page.evaluate(async (data) => {
      const blob = await (await fetch(`data:image/png;base64,${data}`)).blob()
      const image = await createImageBitmap(blob)
      const ctx = new OffscreenCanvas(image.width, image.height).getContext(
        '2d',
      )
      ctx?.drawImage(image, 0, 0)
      const px = ctx?.getImageData(0, 0, image.width, image.height).data ?? []
      let n = 0
      for (let i = 0; i < px.length; i += 4) if (px[i] > 60) n++
      return n / (px.length / 4)
    }, png)
    ok(lit > 0.05, `viewer ${id} shows no image (${lit})`)
  }
  await check('a', 300)
  await check('b', 200)

  // A second view takes the canvas and gives it back when it closes.
  await page.evaluate(`a.show('a2').then((hide) => { a.hide2 = hide })`)
  await check('a2', 300)
  await page.evaluate('a.hide2()')
  await check('a', 300)

  // broadcast_to moves the other viewer, until it is cleared.
  const crosshairOfB = async (script: string) => {
    await page.evaluate(script)
    await page.waitForTimeout(200)
    const reply = (await page.evaluate(`b.call('getCrosshairPos', [])`)) as {
      result: number[]
    }
    return reply.result.map(Math.round)
  }
  deepStrictEqual(
    await crosshairOfB(
      `a.call('broadcastTo', [['b'], { '2d': true }]); a.call('setCrosshairPos', [[9, -12, 21]]).then(() => {})`,
    ),
    [9, -12, 21],
  )
  deepStrictEqual(
    await crosshairOfB(
      `a.call('broadcastTo', [[]]); a.call('setCrosshairPos', [[0, 0, 0]]).then(() => {})`,
    ),
    [9, -12, 21],
  )

  // Bytes arrive as bytes at any size, and a reply that would drop the kernel
  // connection becomes an error.
  const documentOf = (customData: string) =>
    page.evaluate(`(async () => {
      globalThis.__ipyniivue_viewers.get('b').nv.customData = ${customData}
      const { ok, result, error } = await b.call('serializeDocument', [{ linkData: true, linkUrl: () => 'x.nii' }])
      return ok ? result.__ipyniivue_binary__ : error
    })()`)
  ok(/too large/.test(String(await documentOf(`'x'.repeat(8e6)`))))
  deepStrictEqual(await documentOf('null'), true)

  // A viewer whose cell is rerun gives up its GPU context, and gets its scene
  // back when shown again.
  const lost = `document.querySelector('#a canvas').getContext('webgl2').isContextLost()`
  // Three times: NiiVue gives up on a context that fails that often.
  for (let i = 0; i < 3; i++) {
    await page.evaluate('a.hide()')
    await page.waitForFunction(lost)
    // The screenshot asked for at once has to wait for the rebuilt view.
    await page.evaluate(
      `a.saved = a.call('saveBitmap', ['a.png']); a.show().then((hide) => { a.hide = hide })`,
    )
    deepStrictEqual(await page.evaluate('a.saved.then((r) => r.ok)'), true)
    await page.waitForTimeout(500)
    await check('a', 300)
  }
  deepStrictEqual(errors, [])
  console.log('ipyniivue widget e2e: ok')
} finally {
  await browser.close()
  server.stop(true)
}
