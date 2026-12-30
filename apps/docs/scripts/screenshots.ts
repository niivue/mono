// Captures a thumbnail of every gallery example into public/img/gallery.
//
//   bunx nx screenshots docs-site                  # all examples
//   bunx nx screenshots docs-site -- vox-clip      # only these slugs
//
// Pages load from DOCS_EXAMPLES_BASE (default: the published examples site),
// so point it at a local `bun run dev` in packages/niivue to capture
// unpublished examples. Give the server root
// (DOCS_EXAMPLES_BASE=http://localhost:5273/), not /examples/: page paths
// already start with examples/, and a doubled one captures a blank 404.
// Each thumbnail is the page's largest canvas, scaled down and saved as WebP.
// Notebooks run in JupyterLab from ipyniivue's Pixi `notebook` environment, on
// a temporary copy, and show the whole cell output.
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import sharp from 'sharp'
import { buildGraph, collectGallery, NOTEBOOKS_DIR } from '../src/lib/gallery'

const WIDTH = 480
const NOTEBOOK_WIDTH = 960
const SETTLE_MS = Number(process.env.SETTLE_MS ?? 2500)
const LOAD_TIMEOUT_MS = 30000
type Clip = { x: number; y: number; width: number; height: number }
async function canvasBox(page: Page): Promise<Clip> {
  const box = await page.locator('canvas').first().boundingBox()
  if (!box) throw new Error('no canvas')
  return box
}

// Examples that draw nothing until the user acts; act for them, then wait.
// A step may return the page region to frame when the drawing is small.
const PREPARE: Record<string, (page: Page) => Promise<Clip | undefined>> = {
  cifti: async (page) => {
    await page.getByText('Subcortex · MNI152').waitFor()
    return (await page.locator('#views').boundingBox()) ?? undefined
  },
  font: async (page) => {
    await page.waitForSelector('#fontSelect option:nth-child(2)', {
      state: 'attached',
    })
    await page.selectOption('#fontSelect', 'GaramondBold')
    await page.locator('#fontSlide').fill('20')
    return { x: 260, y: 0, width: 480, height: 360 }
  },
  // The extension demos all open on the same MNI152 view; show each tool's result.
  'demo-ext-image-processing-imgproc': async (page) => {
    await page.selectOption('#transformSelect', 'otsu')
    await page.click('#applyBtn') // the options dialog, left at its defaults
    return undefined
  },
  // Both panels: the scan before and after registration.
  'demo-ext-image-processing-register': async (page) => {
    await page.selectOption('#sliceType', '0')
    await page.waitForFunction(
      () =>
        document
          .getElementById('status')
          ?.textContent?.startsWith('Registered in'),
      null,
      { timeout: 120000 },
    )
    return (await page.locator('main').boundingBox()) ?? undefined
  },
  // The finer of the protein surfaces, which fills the middle of the 3D view.
  'demo-ext-em': async (page) => {
    await page.selectOption('#data', 'emd-3061')
    await page.waitForFunction(
      () =>
        document
          .getElementById('status')
          ?.textContent?.startsWith('emd_3061.map.gz: surface'),
      null,
      { timeout: 120000 },
    )
    await page.selectOption('#sliceType', '4')
    const r = await canvasBox(page)
    return {
      x: r.x + r.width / 2 - 200,
      y: r.y + r.height / 2 - 150,
      width: 400,
      height: 300,
    }
  },
  'demo-ext-microscopy': async (page) => {
    await page.selectOption('#source', 'fluocells')
    await page.waitForFunction(
      () =>
        document
          .getElementById('status')
          ?.textContent?.startsWith('fluocells.nd2: 1430'),
      null,
      { timeout: 120000 },
    )
    await page.click('#channels summary') // fold the panel over the image
    const r = await canvasBox(page)
    return { x: r.x + 60, y: r.y + 20, width: 800, height: 600 }
  },
  'demo-ext-microscopy-slide2D': async (page) => {
    await page.selectOption('#source', 'he-stain')
    await page.waitForFunction(
      () =>
        document
          .getElementById('status')
          ?.textContent?.startsWith('he-stain.nd2: 2880'),
      null,
      { timeout: 120000 },
    )
    await page.click('#channels summary') // fold the panel over the image
    const r = await canvasBox(page)
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -200)
    await page.waitForTimeout(1500)
    return { x: r.x + r.width - 640, y: r.y, width: 640, height: 480 }
  },
  // Default is the T1 brain under the stats panel; show a streamed
  // OME-Zarr render with its brick grid instead.
  'demo-ext-tile-range': async (page) => {
    await page.selectOption('#source', 'calyptratus')
    await page.selectOption('#layout', '4')
    await page.check('#grid')
    await page.click('#hudToggle')
    return undefined
  },
  'demo-ext-save-html': async (page) => {
    await page.selectOption('#sliceType', '2') // a single sagittal slice
    return undefined
  },
  'demo-ext-drawing-drawing': async (page) => {
    // Layout is in the View menu, which must be open to pick it.
    const layout = async (value: string) => {
      await page.click('#viewMenu summary')
      await page.selectOption('#sliceType', value)
      await page.click('#viewMenu summary')
    }
    await layout('0')
    await page.selectOption('#toolSelect', 'pen')
    await page.check('#filledCheck')
    await page.waitForTimeout(500)
    const r = await canvasBox(page)
    const loop = async (cx: number, cy: number, rad: number) => {
      const pt = (a: number) => [
        r.x + r.width * (cx + rad * Math.cos(a)),
        r.y + r.height * (cy + rad * Math.sin(a)),
      ]
      const [x0, y0] = pt(0)
      await page.mouse.move(x0, y0)
      await page.mouse.down()
      for (let i = 1; i <= 24; i++) {
        const [x, y] = pt((i / 24) * 2 * Math.PI)
        await page.mouse.move(x, y)
      }
      await page.mouse.up()
    }
    // Two outlines eight slices apart; Interpolate fills the slices between.
    await loop(0.42, 0.4, 0.06)
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100)
    await loop(0.46, 0.45, 0.09)
    await page.click('#interpolateBtn')
    await layout('3') // A+C+S+R shows the filled run
    return undefined
  },
  'demo-nv-web-component': async (page) => {
    await page.click('#loadViewerBtn')
    await page.click('#loadSceneBtn')
    // Its canvases are in shadow roots, so the whole page is captured.
    await page.evaluate(() => window.scrollTo(0, 0))
    return undefined
  },
  // Fetches and decodes ~70 MB of NRRD before its first frame.
  'allen-ccf': async (page) => {
    await page.waitForFunction(
      () =>
        document.getElementById('location')?.textContent?.includes('loaded'),
      null,
      { timeout: 180000 },
    )
    return undefined
  },
  // Image alignment keeps an oblique scan's slice upright and tilts the compass.
  'vox-alignment': async (page) => {
    const isIdle = () => page.waitForSelector('#imageSelect:enabled')
    await isIdle()
    await page.selectOption('#imageSelect', 'oblique')
    await isIdle()
    await page.selectOption('#sliceType', '2')
    await page.locator('#compassSlide').fill('5')
    await page.check('#darkCheck')
    // Frame the compass (top right) and the brain beside it.
    const r = await canvasBox(page)
    return { x: r.x + r.width - 600, y: r.y, width: 600, height: 450 }
  },
  // Electrode grids on a CT skull: low gradient opacity plus silhouette keep
  // both bright; frame the head.
  'vox-gradopacity': async (page) => {
    await page.waitForFunction('window.nv1')
    await page.selectOption('#volumeSelect', 'ct_electrodes')
    await page.waitForFunction(
      "nv1.volumes[0]?.name.includes('CT_Electrodes')",
      null,
      { timeout: LOAD_TIMEOUT_MS },
    )
    await page.locator('#opacitySlider').fill('30')
    await page.locator('#silhouetteSlider').fill('50')
    await page.locator('#gradSlider').fill('90')
    await page.uncheck('#clipCheck')
    const r = await canvasBox(page)
    return { x: r.x + r.width / 2 - 320, y: r.y + 95, width: 640, height: 480 }
  },
  // A short renderer-only run; it ends on the opaque brain mesh.
  benchmark: async (page) => {
    await page.fill('#frameCount', '30')
    await page.uncheck('#runCompute')
    await page.click('#runBtn')
    await page.waitForFunction(() => '__benchDone' in window, null, {
      timeout: 180000,
    })
    // The canvas is a wide strip; frame a 4:3 area around its centre to fit the card.
    const r = await canvasBox(page)
    const width = Math.min(r.width, (r.height * 4) / 3)
    return { x: r.x + (r.width - width) / 2, y: r.y, width, height: r.height }
  },
}

// Examples that stream for a while before their first useful frame.
const SLOW: Record<string, number> = {
  // Path-traced: give the progressive render time to converge.
  'cinematic-mr-siam': 10000,
  'cinematic-mr-mni152-tract': 10000,
  'vox-block-pick': 8000,
  'demo-ext-tile-range': 15000,
}

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(siteDir, '../..')
const outDir = path.join(siteDir, 'public/img/gallery')
const base = process.env.DOCS_EXAMPLES_BASE ?? 'https://niivue.com/'

const only = new Set(process.argv.slice(2))
const examples = collectGallery(repoRoot, buildGraph(repoRoot)).filter(
  (e) => only.size === 0 || only.has(e.slug),
)

async function capture(
  page: Page,
  url: string,
  settleMs: number,
  prepare?: (page: Page) => Promise<Clip | undefined>,
): Promise<Buffer> {
  await page.goto(url, { waitUntil: 'load', timeout: LOAD_TIMEOUT_MS })
  // Streaming examples never go idle; take what has drawn by the timeout.
  await page
    .waitForLoadState('networkidle', { timeout: LOAD_TIMEOUT_MS })
    .catch(() => {})
  const clip = await prepare?.(page)
  await page.waitForTimeout(settleMs)
  if (clip) return page.screenshot({ clip })
  const canvas = await page.evaluateHandle(() => {
    let best: HTMLCanvasElement | null = null
    let area = 0
    for (const c of Array.from(document.querySelectorAll('canvas'))) {
      const r = c.getBoundingClientRect()
      if (r.width * r.height > area) {
        area = r.width * r.height
        best = c
      }
    }
    return area > 200 * 150 ? best : null
  })
  const el = canvas.asElement()
  return el ? el.screenshot() : page.screenshot()
}

// JupyterLab over a copy of the notebooks, since it saves their outputs.
async function startJupyter() {
  const dir = mkdtempSync(path.join(tmpdir(), 'notebooks-'))
  cpSync(path.join(repoRoot, NOTEBOOKS_DIR), dir, { recursive: true })
  const token = crypto.randomUUID()
  const port = 8899
  const server = spawn(
    'pixi',
    [
      ...['run', '-e', 'notebook', 'jupyter', 'lab', '--no-browser'],
      ...[`--port=${port}`, '--ServerApp.port_retries=0'],
      `--ServerApp.root_dir=${dir}`,
      `--IdentityProvider.token=${token}`,
      '--expose-app-in-browser',
    ],
    { cwd: path.join(repoRoot, 'packages/ipyniivue'), stdio: 'ignore' },
  )
  const url = `http://localhost:${port}`
  for (let i = 0; ; i++) {
    const up = await fetch(`${url}/api`).catch(() => null)
    if (up?.ok) break
    if (i > 60 || server.exitCode !== null)
      throw new Error('JupyterLab did not start')
    await Bun.sleep(500)
  }
  return {
    page: (source: string) =>
      `${url}/doc/tree/${path.basename(source)}?token=${token}`,
    stop() {
      server.kill()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

async function captureNotebook(page: Page, url: string): Promise<Buffer> {
  await page.setViewportSize({ width: 1100, height: 1400 })
  await page.goto(url)
  await page.waitForFunction(
    () =>
      // biome-ignore lint/suspicious/noExplicitAny: JupyterLab's own global
      (window as any).jupyterapp?.shell.currentWidget?.sessionContext?.session
        ?.kernel?.status === 'idle',
  )
  await page.evaluate(() =>
    // biome-ignore lint/suspicious/noExplicitAny: JupyterLab's own global
    (window as any).jupyterapp.commands.execute('notebook:run-all-cells'),
  )
  const output = page.locator('.jp-OutputArea', { has: page.locator('canvas') })
  await output.first().waitFor()
  await page.waitForTimeout(SETTLE_MS + 5000)
  const error = page.locator('.jp-OutputArea-output[data-mime-type*=error]')
  if (await error.count()) throw new Error(await error.first().innerText())
  return output.first().screenshot()
}

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({
  args: [
    '--ignore-gpu-blocklist',
    '--enable-unsafe-webgpu',
    '--use-angle=metal',
    '--enable-gpu',
  ],
})
const context = await browser.newContext({
  viewport: { width: 1000, height: 750 },
  deviceScaleFactor: 1,
})
const jupyter = examples.some((e) => !e.page) ? await startJupyter() : null
const failed: string[] = []
for (const example of examples) {
  const page = await context.newPage()
  try {
    const notebook = !example.page && jupyter
    const png = notebook
      ? await captureNotebook(page, notebook.page(example.source))
      : await capture(
          page,
          new URL(example.page, base).href,
          SLOW[example.slug] ?? SETTLE_MS,
          PREPARE[example.slug],
        )
    const webp = await sharp(png)
      .resize({
        width: notebook ? NOTEBOOK_WIDTH : WIDTH,
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer()
    writeFileSync(path.join(outDir, `${example.slug}.webp`), webp)
    console.log(`${example.slug} ${(webp.length / 1024).toFixed(0)} KB`)
  } catch (err) {
    failed.push(example.slug)
    console.error(`${example.slug} failed: ${(err as Error).message}`)
  } finally {
    await page.close()
  }
}
await browser.close()
jupyter?.stop()
if (failed.length) {
  console.error(`Failed: ${failed.join(' ')}`)
  process.exit(1)
}
