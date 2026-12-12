/**
 * Browser check of a FITS slide on a synthetic 96 x 64 x 2 image served from
 * memory (no network): its first row draws at the bottom, the readout gives
 * the value and sky position under the pointer, a stretch changes the picture
 * and ends with the plane it was made for, an SVG export is upright, and local
 * files open, a bad one among them reported.
 *
 *   bunx nx e2e demo-ext-tile      # builds first, via Nx
 */

import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { chromium, firefox, webkit } from '@playwright/test'
import { serve } from './serve.mjs'

const [W, H, Z] = [96, 64, 2]
const cards = [
  ['SIMPLE', 'T'],
  ['BITPIX', 16],
  ['NAXIS', 3],
  ['NAXIS1', W],
  ['NAXIS2', H],
  ['NAXIS3', Z],
  ['CTYPE1', "'RA---TAN'"],
  ['CTYPE2', "'DEC--TAN'"],
  ['CRVAL1', 150],
  ['CRVAL2', 20],
  ['CRPIX1', 24.5],
  ['CRPIX2', 16.5],
  ['CDELT1', -0.001],
  ['CDELT2', 0.001],
].map(([k, v]) => `${k.padEnd(8)}= ${v}`.padEnd(80))
const header = [...cards, 'END'.padEnd(80)].join('').padEnd(2880)
const EMPTY = Buffer.from(
  ['SIMPLE  = T', 'BITPIX  = 8', 'NAXIS   = 0', 'END']
    .map((card) => card.padEnd(80))
    .join('')
    .padEnd(2880),
)
const body = Buffer.alloc(Math.ceil((W * H * Z * 2) / 2880) * 2880)
// Dark but for the first rows, left half: the bottom left of the screen.
const valueAt = (x, y, z) => (x < W / 2 && y < H / 2 ? 1000 : 10 + x + 100 * z)
for (let i = 0; i < W * H * Z; i++)
  body.writeInt16BE(
    valueAt(i % W, Math.floor(i / W) % H, Math.floor(i / W / H)),
    i * 2,
  )
const file = Buffer.concat([Buffer.from(header, 'latin1'), body])

const server = await serve((path, _req, res) => {
  if (path === 'a.fits') return res.end(file) // the whole file, as a cutout service
})
const { port } = server.address()
const origin = `http://127.0.0.1:${port}`
const engine = process.env.E2E_BROWSER ?? 'chromium'
const channel = process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || undefined
const browser = await { chromium, firefox, webkit }[engine].launch(
  engine !== 'chromium'
    ? {}
    : channel
      ? { channel, args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] }
      : { args: ['--enable-unsafe-swiftshader'] },
)

async function check(backend) {
  const fail = (msg) => {
    console.error(`FAIL ${backend}: ${msg}`)
    process.exitCode = 1
  }
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(
    `${origin}/index.html?backend=${backend}&bench&url=${encodeURIComponent(`${origin}/a.fits`)}`,
  )
  await page.waitForFunction(() =>
    /tiles +\d+ visible, 0 pending.*failures +0/s.test(
      document.getElementById('hud').textContent,
    ),
  )
  // Screen position of a slide point, and the brightness drawn there.
  const at = (x, y) =>
    page.evaluate(
      ([x, y]) => {
        const r = document.getElementById('canvas').getBoundingClientRect()
        const p = nvBench.slide().slideToScreen(x, y, nvBench.screen())
        return [r.x + p.xCss, r.y + p.yCss]
      },
      [x, y],
    )
  const brightness = async (x, y) => {
    const [cx, cy] = await at(x, y)
    const png = await page.screenshot({
      clip: { x: Math.round(cx), y: Math.round(cy), width: 1, height: 1 },
    })
    return page.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = new OffscreenCanvas(1, 1).getContext('2d')
      c.drawImage(img, 0, 0)
      return c.getImageData(0, 0, 1, 1).data[0]
    }, png.toString('base64'))
  }

  // Waits for the next frames to draw what `isRight` accepts.
  const drawn = async (x, y, isRight, what) => {
    let v
    for (let i = 0; i < 50; i++) {
      v = await brightness(x, y)
      if (isRight(v)) return
      await page.waitForTimeout(100)
    }
    fail(`${what}: ${v} drawn`)
  }

  const [, low] = await at(24, 8)
  const [, high] = await at(24, 56)
  if (low <= high) fail('the first row is not at the bottom')
  const corner = await brightness(24, 8)
  const dark = await brightness(24, 56)
  if (corner < 200 || dark > 100) fail(`bright ${corner}, dark ${dark}`)

  // The centre of pixel (23, 15) is the reference pixel, 24.5, 16.5, less half.
  await page.mouse.move(...(await at(24, 16)))
  await page.waitForFunction(() =>
    /1000 .*RA (150\.000|149\.999)\d\d° Dec (20\.000|19\.999)\d\d°$/.test(
      document.getElementById('readout').value,
    ),
  )

  // Asinh lifts the faint side; a new plane goes back to linear.
  await page.evaluate(() => {
    document.getElementById('viewMenu').open = true
  })
  const faint = await brightness(60, 40)
  await page.selectOption('#stretch', 'asinh')
  await drawn(60, 40, (v) => v >= faint + 20, 'asinh lifts the faint side')
  await page.selectOption('#stretch', 'linear')
  await drawn(60, 40, (v) => Math.abs(v - faint) <= 1, 'linear restores it')
  await page.selectOption('#stretch', 'log')
  await page.evaluate(() => {
    const slide = nvBench.slide()
    return slide.setPlaneIndex({ z: 1 - slide.planeIndex.z, t: 0 })
  })
  await page.waitForFunction(
    () => document.getElementById('stretch').value === 'linear',
  )
  const colormap = await page.evaluate(
    () => nvBench.slide().channels[0].colormap,
  )
  if (/stretch/i.test(colormap)) fail(`colormap ${colormap} kept`)

  // The background shows beside the slide, not through it.
  await page.selectOption('#background', 'white')
  await drawn(-4, 32, (v) => v > 250, 'white beside the slide')

  // A box drawn in the low rows, at the bottom, exports at the bottom.
  await page.selectOption('#toolSelect', 'measure:rectangle')
  await page.mouse.move(...(await at(60, 4)))
  await page.mouse.down()
  await page.mouse.move(...(await at(80, 14)), { steps: 4 })
  await page.mouse.up()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#exportSvg'),
  ])
  const svg = await readFile(await download.path(), 'utf8')
  const ys = [...svg.matchAll(/[\d.]+[ ,]([\d.]+)/g)].map((m) => Number(m[1]))
  if (!ys.some((y) => y > 45 && y < 63)) fail(`SVG upside down: ${svg}`)

  // Local files: gzipped, beside one with no image, which is reported.
  await page.setInputFiles('#files', [
    { name: 'b.fits.gz', mimeType: '', buffer: gzipSync(file) },
    { name: 'empty.fits', mimeType: '', buffer: EMPTY },
  ])
  await page.waitForFunction(
    () =>
      /b\.fits\.gz/.test(document.getElementById('hud').textContent) &&
      /empty\.fits/.test(document.getElementById('status').title),
  )
  await page.setInputFiles('#files', {
    name: 'empty.fits',
    mimeType: '',
    buffer: EMPTY,
  })
  await page.waitForFunction(() =>
    /empty\.fits: no image/.test(document.getElementById('status').textContent),
  )

  if (errors.length) fail(errors.join('; '))
  await page.close()
}

const backends = (process.env.DEMO_E2E_BACKENDS ?? 'webgl2,webgpu').split(',')
for (const backend of backends) await check(backend)
await browser.close()
server.close()
if (!process.exitCode) console.log('fits.e2e ok')
