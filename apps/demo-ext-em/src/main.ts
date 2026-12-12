import { el, formatBytes } from '@niivue/demo-kit/ui'
import NiiVue, { SHOW_RENDER, SLICE_TYPE } from '@niivue/niivue'
import {
  emImageToNifti,
  inflateMrc,
  naturalOrder,
  readMrc,
  registerEmLoaders,
  stackSlices,
} from '@niivue/nv-ext-em'
import { streamOmeZarr } from '@niivue/nv-ext-tile/zarr'
import { type Credit, DATASETS } from './data'

const params = new URLSearchParams(location.search)
const backend = params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu'
let shownData = ''
const dataMenu = el<HTMLSelectElement>('data')
const viewMenu = el<HTMLSelectElement>('view')
const surface = el<HTMLInputElement>('surface')
const level = el<HTMLInputElement>('level')
const status = el('status')
const cancel = el<HTMLButtonElement>('cancel')

// Left, right, anterior and so on mean nothing on a protein or a cell.
const nv = new NiiVue({
  backend,
  isDragDropEnabled: false,
  isOrientationTextVisible: false,
  isOrientCubeVisible: false,
  isRulerVisible: true,
  crosshairWidth: 0.5,
  showRender: SHOW_RENDER.ALWAYS,
})
registerEmLoaders(nv)
await nv.attachTo('gl')
nv.addEventListener('locationChange', (e) => {
  el('location').textContent = e.detail.string
})

const say = (text: string, isError = false) => {
  status.textContent = text
  status.classList.toggle('error', isError)
}

// One job at a time: a new one cancels the last and waits for it to stop, so
// two loads never both change the scene.
let job = new AbortController()
let running: Promise<unknown> = Promise.resolve()
function run(label: string, work: (signal: AbortSignal) => Promise<string>) {
  job.abort()
  const mine = new AbortController()
  job = mine
  const before = running
  running = (async () => {
    await before
    if (mine.signal.aborted) return
    cancel.hidden = false
    say(`${label}...`)
    try {
      say(await work(mine.signal))
    } catch (e) {
      if (mine.signal.aborted) say(`${label}: cancelled`)
      else say(`${label}: ${e instanceof Error ? e.message : e}`, true)
    }
    cancel.hidden = true
    // A failed or cancelled load leaves the last dataset up.
    if (job === mine) dataMenu.value = shownData
  })()
  return running
}

/** A whole file. Public archives drop connections now and then, so try thrice. */
async function download(url: string, signal: AbortSignal): Promise<File> {
  const name = url.split('/').pop() ?? url
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal })
      if (!response.ok || !response.body)
        throw new Error(`HTTP ${response.status}`)
      const total = Number(response.headers.get('content-length'))
      const parts: Uint8Array<ArrayBuffer>[] = []
      let done = 0
      const reader = response.body.getReader()
      for (;;) {
        const { value } = await reader.read()
        if (!value) return new File(parts, name)
        parts.push(value)
        done += value.length
        say(
          `${name}: ${formatBytes(done)}${total ? ` of ${formatBytes(total)}` : ''}`,
        )
      }
    } catch (e) {
      signal.throwIfAborted()
      if (attempt === 3)
        throw new Error(
          `${new URL(url).host} did not send it (${e instanceof Error ? e.message : e})`,
        )
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    }
  }
}

// The map on screen, when a surface can be made from it.
let map: File | null = null

function showCredit(credit?: Credit) {
  const box = el('credit')
  box.replaceChildren()
  if (!credit) return
  box.append(
    Object.assign(document.createElement('a'), {
      href: credit.url,
      target: '_blank',
      rel: 'noopener',
      textContent: credit.title,
    }),
    `. ${credit.text}`,
  )
}

/** What every newly shown dataset needs; `value` is its place in the menu. */
function shown(value: string, view: number, credit?: Credit) {
  hideDensityIn3D(false)
  shownData = value
  dataMenu.value = value
  nv.sliceType = view
  viewMenu.value = String(view)
  showCredit(credit)
}

async function showFile(
  file: File,
  value: string,
  depositorLevel?: number,
  credit?: Credit,
) {
  await nv.loadVolumes([{ url: file }])
  await nv.removeAllMeshes()
  const volume = nv.volumes[0]
  if (!volume?.img) throw new Error(`${file.name} holds nothing to show`)
  const [, nx, ny, nz] = volume.hdr.dims
  const [, dx, , dz] = volume.hdr.pixDims
  const isThin = nz * dz < 0.1 * nx * dx
  map = /\.(mrc|map|ccp4|rec)(\.gz)?$/i.test(file.name) && nz > 1 ? file : null
  el('surfaceBox').hidden = !map
  surface.checked = false
  if (map) {
    let sum = 0
    let squares = 0
    const voxels = volume.img
    for (let i = 0; i < voxels.length; i++) {
      sum += voxels[i]
      squares += voxels[i] * voxels[i]
    }
    const mean = sum / voxels.length
    const rms = Math.sqrt(squares / voxels.length - mean * mean)
    const start = depositorLevel ?? mean + 4 * rms
    level.min = String(mean + rms)
    level.max = String(Math.max(start * 1.5, mean + 12 * rms))
    level.value = String(start)
    showLevel()
  }
  shown(value, isThin ? SLICE_TYPE.AXIAL : SLICE_TYPE.MULTIPLANAR, credit)
  return `${file.name}: ${[nx, ny, nz].filter((n) => n > 1).join(' x ')}`
}

const showLevel = () => {
  el('levelText').textContent = Number(level.value).toPrecision(3)
}

// With a surface on, 3D shows only the surface: a plane clips away all of the
// density, which would hide it. Clip planes leave meshes and slices alone. The
// box ends at 0.5; beyond 1 means no clipping.
const hideDensityIn3D = (isHidden: boolean) =>
  nv.setClipPlane([isHidden ? -0.9 : 2, 0, 0])

let niimath: Promise<import('@niivue/niimath').Niimath> | undefined
function loadNiimath() {
  niimath ??= import('@niivue/niimath').then(async ({ Niimath }) => {
    const tool = new Niimath()
    await tool.init()
    return tool
  })
  niimath.catch(() => {
    niimath = undefined // a failed load may be tried again
  })
  return niimath
}

async function makeSurface(signal: AbortSignal): Promise<string> {
  if (!map) return ''
  say('Making the surface...')
  const source = map
  const at = Number(level.value)
  const tool = await loadNiimath()
  const nifti = emImageToNifti(
    readMrc(await inflateMrc(await source.arrayBuffer())),
  )
  signal.throwIfAborted()
  // l: 0 keeps every piece, not only the largest; r: 0.25 keeps a quarter of
  // the triangles.
  const mesh = await tool
    .image(new File([nifti], 'map.nii'))
    .mesh({ i: at, l: 0, r: 0.25 })
    .run('surface.mz3')
  signal.throwIfAborted()
  // crosscut2 outlines the surface on a slice instead of covering it.
  await nv.loadMeshes([
    { url: mesh, color: [0.45, 0.7, 1, 1], sliceShaderType: 'crosscut2' },
  ])
  hideDensityIn3D(true)
  return `${source.name}: surface at ${at.toPrecision(3)}`
}

function showDataset(id: string) {
  const data = DATASETS.find((d) => d.id === id)
  if (!data) return
  return run(data.label, async (signal) => {
    if (data.kind === 'zarr') {
      await streamOmeZarr(nv, data.url, { replace: true })
      await nv.removeAllMeshes()
      map = null
      el('surfaceBox').hidden = true
      shown(id, SLICE_TYPE.AXIAL, data.credit)
      return 'Zoom in for finer detail'
    }
    if (data.kind === 'slices') {
      const file = await stackSlices(data.urls, {
        spacingUm: data.spacingUm,
        name: data.id,
        signal,
        fetch: async (url) => new Response(await download(url, signal)),
      })
      return showFile(file, id, undefined, data.credit)
    }
    const file = await download(data.url, signal)
    const text = await showFile(file, id, data.level, data.credit)
    if (data.level === undefined) return text
    surface.checked = true
    return makeSurface(signal)
  })
}

const isSlice = (file: File) => /\.(tiff?|dm[34])$/i.test(file.name)

function openFiles(files: File[]) {
  if (files.length === 0) return
  if (files.length === 1) {
    run(files[0].name, () => showFile(files[0], ''))
    return
  }
  if (!files.every(isSlice)) {
    say('Open one file, or several TIFF, DM3 or DM4 slices', true)
    return
  }
  const ordered = naturalOrder(files)
  const dialog = el<HTMLDialogElement>('stack')
  const reverse = el<HTMLInputElement>('reverse')
  const list = () => (reverse.checked ? [...ordered].reverse() : ordered)
  const showOrder = () =>
    el('stackList').replaceChildren(
      ...list().map((f) =>
        Object.assign(document.createElement('li'), { textContent: f.name }),
      ),
    )
  reverse.onchange = showOrder
  reverse.checked = false
  showOrder()
  el('stackTitle').textContent = `Stack ${files.length} slices, in this order`
  dialog.returnValue = ''
  dialog.onclose = () => {
    if (dialog.returnValue !== 'stack') return
    const pixel = el<HTMLInputElement>('pixelNm').valueAsNumber / 1000
    const spacing = el<HTMLInputElement>('sliceNm').valueAsNumber / 1000
    run('Stacking', async (signal) =>
      showFile(
        await stackSlices(list(), {
          spacingUm: [pixel, pixel, spacing],
          signal,
          onSlice: (done, total) => say(`Slice ${done} of ${total}`),
        }),
        '',
      ),
    )
  }
  dialog.showModal()
}

dataMenu.append(
  ...DATASETS.map((d) => new Option(d.label, d.id)),
  new Option('Your own files', '', false, false),
)
dataMenu.onchange = () => {
  if (!dataMenu.value) {
    dataMenu.value = shownData
    el<HTMLInputElement>('files').click()
    return
  }
  showDataset(dataMenu.value)
}
viewMenu.onchange = () => {
  nv.sliceType = Number(viewMenu.value)
}
surface.onchange = () =>
  run('Surface', async (signal) => {
    if (surface.checked) return makeSurface(signal)
    await nv.removeAllMeshes()
    hideDensityIn3D(false)
    return 'Surface removed'
  })
level.oninput = showLevel
level.onchange = () => {
  surface.checked = true
  run('Surface', makeSurface)
}
cancel.onclick = () => job.abort()
const backendMenu = el<HTMLSelectElement>('backend')
backendMenu.value = backend
backendMenu.onchange = () => {
  params.set('backend', backendMenu.value)
  params.set('data', shownData || DATASETS[0].id)
  location.search = params.toString()
}

const picker = el<HTMLInputElement>('files')
el('open').onclick = () => picker.click()
picker.onchange = () => {
  openFiles([...(picker.files ?? [])])
  picker.value = ''
}
const main = document.querySelector('main') as HTMLElement
main.addEventListener('dragover', (e) => {
  e.preventDefault()
  main.classList.add('drop')
})
main.addEventListener('dragleave', () => main.classList.remove('drop'))
main.addEventListener('drop', (e) => {
  e.preventDefault()
  main.classList.remove('drop')
  openFiles([...(e.dataTransfer?.files ?? [])])
})

const first = params.get('data') ?? ''
await showDataset(DATASETS.some((d) => d.id === first) ? first : DATASETS[0].id)
