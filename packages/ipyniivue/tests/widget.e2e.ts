// Runs the built widget.js in Chromium with stand-in models, as a notebook
// frontend would: two viewers sharing one module (marimo does that; Jupyter
// imports the module once per viewer). No Python, no network.
import { deepStrictEqual, ok } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { chromium } from '@playwright/test'
import { defaultLaunchOptions } from '../../niivue/e2e/launchOptions'
import { syntheticVolume } from '../../niivue/e2e/syntheticVolume'

const page_ = `<!doctype html><div id="a"></div><div id="b"></div><div id="a2"></div><div id="c"></div>
<script type="module">
import widget from '/widget.js'
const file = (${syntheticVolume})()
const bytes = new DataView(await file.arrayBuffer())
const scene = [[{ name: file.name, url: { __ipyniivue_slot__: '_slot_1', name: file.name } }]]
async function viewer(id, height, reloaded = false) {
  const values = {
    _anywidget_id: 'ipyniivue.widget.NiiVue', _viewer_id: id, height,
    backend: 'webgl2', _subscribed_events: ['keyDown'], _msg_inbox: [], _slot_1: bytes,
    _msg_inbox_ack: reloaded ? 1 : 0, key_events: ['s'],
  }
  const handlers = {}
  const waiting = {}
  const sent = []
  const model = {
    get: (k) => values[k] ?? null,
    set(k, v) {
      values[k] = v
      if (k !== '_msg_outbox') return
      for (const m of v) waiting[m.body.req_id]?.(m.body)
      sent.push(v.at(-1).body)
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
  const _slots = ['_slot_1']
  if (reloaded) {
    const { page } = sent.find((m) => m.kind === 'replay')
    call('__replay__', [{ cmd: 'loadVolumes', args: scene }], { _slots, _page: page, req_id: undefined })
    await call('__ready__', [])
  } else {
    const loaded = await call('loadVolumes', scene, { _slots })
    if (!loaded.ok) throw new Error(loaded.error)
  }
  return { call, show, hide, sent }
}
window.a = await viewer('a', 300)
window.b = await viewer('b', 200)
window.reload = async () => { window.c = await viewer('c', 250, true) }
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

  const check = async (
    id: string,
    height: number,
    canvas = page.locator(`#${id} canvas`),
  ) => {
    await canvas.waitFor()
    await page.waitForTimeout(500)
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

  // A page that starts after the commands were taken asks for the scene.
  await page.evaluate('reload()')
  await check('c', 250)

  // Only the keys asked for, and only with focus, reach Python and not the page.
  await page.locator('#c canvas').click()
  const keys = (await page.evaluate(`(async () => {
    const leaked = []
    document.addEventListener('keydown', (e) => leaked.push(e.key))
    const press = (at, key) => at.dispatchEvent(
      new KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true, cancelable: true }))
    const box = document.querySelector('#c canvas').parentElement
    press(document.activeElement, 's')
    press(box, 'x')
    press(document.body, 's')
    const sent = c.sent.filter((m) => m.name === 'keyDown').map((m) => m.detail)
    return { focused: document.activeElement === box, leaked, sent }
  })()`)) as unknown
  deepStrictEqual(keys, {
    focused: true,
    leaked: ['x', 's'],
    sent: [
      {
        key: 's',
        shiftKey: true,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      },
    ],
  })

  // Python writes a page that works from disk and in an iframe, offline.
  const dir = mkdtempSync(`${tmpdir()}/ipyniivue-`)
  try {
    const python = Bun.spawnSync(
      ['pixi', 'run', '-e', 'dev', 'python', 'tests/export_page.py', dir],
      { cwd: `${import.meta.dir}/..`, stderr: 'inherit' },
    )
    deepStrictEqual(python.exitCode, 0)
    for (const name of ['page', 'framed']) {
      const exported = await browser.newPage()
      exported.on('pageerror', (e) => errors.push(`${name}: ${e}`))
      exported.on('console', (m) => {
        if (m.type() === 'error') errors.push(`${name}: ${m.text()}`)
      })
      await exported.goto(`file://${dir}/${name}.html`)
      const frame = name === 'page' ? exported : exported.frameLocator('iframe')
      await check(name, 300, frame.locator('#viewer canvas'))
      await exported.close()
    }
    await page.goto(`file://${dir}/probe.html`)
    await page.waitForFunction('window.y')
    deepStrictEqual(await page.evaluate('window.y'), [
      -Infinity,
      Infinity,
      NaN,
      '-Infinity',
    ])
  } finally {
    rmSync(dir, { recursive: true })
  }
  deepStrictEqual(errors, [])
  console.log('ipyniivue widget e2e: ok')
} finally {
  await browser.close()
  server.stop(true)
}
