/**
 * Judge a registration by checkerboard: a scan over the MNI152 template as it
 * was acquired (left) and after niimath aligned it to the template (right).
 */
import { el } from '@niivue/demo-kit/ui'
import { Niimath } from '@niivue/niimath'
import NiiVue from '@niivue/niivue'

const DEMO_IMAGES =
  'https://raw.githubusercontent.com/niivue/niivue-demo-images/main/'
const SCANS: [label: string, url: string][] = [
  ['T1', `${DEMO_IMAGES}register/T1_head.nii.gz`],
  ['T2', `${DEMO_IMAGES}chris_t2.nii.gz`],
  ['Proton density', `${DEMO_IMAGES}chris_PD.nii.gz`],
  ['FLAIR', `${DEMO_IMAGES}register/FLAIR_2D.nii.gz`],
  ['CT', `${DEMO_IMAGES}CT_Philips.nii.gz`],
]

const sliceType = el<HTMLSelectElement>('sliceType')
const moving = el<HTMLSelectElement>('moving')
const compare = el<HTMLSelectElement>('compare')
const size = el<HTMLInputElement>('size')
const tint = el<HTMLInputElement>('tint')
const animate = el<HTMLButtonElement>('animate')
const webgpuCheck = el<HTMLInputElement>('webgpuCheck')
const status = el('status')

const before = new NiiVue({ isDragDropEnabled: false })
const after = new NiiVue({ isDragDropEnabled: false })
const viewers = [before, after]
await before.attachToCanvas(el<HTMLCanvasElement>('before'))
await after.attachToCanvas(el<HTMLCanvasElement>('after'))
webgpuCheck.checked = before.backend === 'webgpu'
for (const nv of viewers) {
  // Black to near-white through a tint, so contrast survives.
  nv.addColormap('Fixed', {
    R: [0, 40, 200],
    G: [0, 130, 235],
    B: [0, 230, 255],
    A: [0, 64, 128],
    I: [0, 160, 255],
  })
  nv.addColormap('Moving', {
    R: [0, 235, 255],
    G: [0, 120, 225],
    B: [0, 20, 180],
    A: [0, 64, 128],
    I: [0, 160, 255],
  })
  nv.addEventListener('locationChange', (e) => {
    const isBefore = nv === before
    el(isBefore ? 'beforeLocation' : 'afterLocation').textContent =
      `${isBefore ? 'Before' : 'After'}: ${e.detail.string}`
  })
}
// Both panels are in template space, so one crosshair serves both.
before.broadcastTo([after])
after.broadcastTo([before])

const colormap = (index: number) =>
  tint.checked ? ['Fixed', 'Moving'][index] : 'gray'

// Two swaps a second: slow enough to be safe for photosensitive viewers.
const SWAP_MS = 500
let timer = 0

function swapSquares(isSwapped: boolean) {
  for (const nv of viewers) nv.volumeIsCheckerboardSwapped = isSwapped
}

function stopAnimation() {
  clearInterval(timer)
  timer = 0
  animate.ariaPressed = 'false'
  swapSquares(false)
}

function showComparison() {
  const isChecker = compare.value === 'checkerboard'
  size.disabled = !isChecker
  animate.disabled = !isChecker
  if (!isChecker) stopAnimation()
  el('sizeText').textContent = `${size.value} mm`
  for (const nv of viewers)
    nv.volumeCheckerboardSize = isChecker ? Number(size.value) : 0
}

/** The template, and `scan` over it. The checkerboard ignores the opacity. */
async function show(nv: NiiVue, scan?: File) {
  const base = await nv.prepareVolume({ url: template, colormap: colormap(0) })
  if (!scan) return nv.loadVolumes(base)
  const over = await nv.prepareVolume({
    url: scan,
    colormap: colormap(1),
    opacity: 0.5,
  })
  // An overlay is drawn only inside the base, so fit the view to the base:
  // both panels then share one scale.
  over.extentsMin = base.extentsMin
  over.extentsMax = base.extentsMax
  return nv.loadVolumes([base, over])
}

async function fetchFile(url: string): Promise<File> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return new File([await res.blob()], url.split('/').pop() ?? 'scan.nii.gz')
}

let niimath: Niimath | null = null
let template: File

async function register() {
  const [label, url] = SCANS[Number(moving.value)]
  // One run at a time: a Niimath instance serves one pipeline.
  moving.disabled = true
  tint.disabled = true
  webgpuCheck.disabled = true
  status.textContent = `Loading ${label}...`
  try {
    template ??= await fetchFile('/volumes/mni152.nii.gz')
    // The last result does not describe the new scan.
    await Promise.all([show(before), show(after)])
    const scan = await fetchFile(url)
    await show(before, scan)
    status.textContent = `Registering ${label}...`
    if (!niimath) {
      niimath = new Niimath()
      await niimath.init()
    }
    const t0 = performance.now()
    const aligned = await niimath
      .image(scan)
      .gz(0)
      .allineate(template)
      .run('aligned.nii')
    const seconds = ((performance.now() - t0) / 1000).toFixed(1)
    await show(after, aligned)
    status.textContent = `Registered in ${seconds} s`
  } catch (e) {
    // A failed run can leave the worker unusable: start afresh next time.
    niimath?.dispose()
    niimath = null
    status.textContent = `${label} failed: ${e instanceof Error ? e.message : e}`
  } finally {
    moving.disabled = false
    tint.disabled = false
    webgpuCheck.disabled = false
  }
}

animate.onclick = () => {
  if (timer) return stopAnimation()
  animate.ariaPressed = 'true'
  swapSquares(true)
  timer = window.setInterval(
    () => swapSquares(!before.volumeIsCheckerboardSwapped),
    SWAP_MS,
  )
}
webgpuCheck.onchange = async () => {
  webgpuCheck.disabled = true
  moving.disabled = true
  const backend = webgpuCheck.checked ? 'webgpu' : 'webgl2'
  for (const nv of viewers) await nv.reinitializeView({ backend })
  webgpuCheck.checked = before.backend === 'webgpu'
  webgpuCheck.disabled = false
  moving.disabled = false
}
sliceType.onchange = () => {
  for (const nv of viewers) nv.sliceType = Number(sliceType.value)
}
compare.onchange = showComparison
size.oninput = showComparison
tint.onchange = () => {
  for (const nv of viewers)
    nv.volumes.forEach((_, i) => {
      nv.setVolume(i, { colormap: colormap(i) })
    })
}
moving.append(...SCANS.map(([label], i) => new Option(label, String(i))))
moving.onchange = register

sliceType.dispatchEvent(new Event('change'))
showComparison()
await register()
