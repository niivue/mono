import { renderCredit } from '@niivue/demo-kit/credit'
import { el, formatBytes, urlParamSelect } from '@niivue/demo-kit/ui'
import NiiVue, { type NVSlideAttribution, SHOW_RENDER } from '@niivue/niivue'
import {
  naturalOrder,
  readDm,
  registerEmLoaders,
  stackSlices,
} from '@niivue/nv-ext-em'
import { streamOmeZarr } from '@niivue/nv-ext-tile/zarr'
import { UIKitMagnifierOverlay } from '@niivue/uikit'
import { DATASETS } from './data'

const params = new URLSearchParams(location.search)
const backend = params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu'
let shownData = ''
const dataMenu = el<HTMLSelectElement>('data')
const sliceType = el<HTMLSelectElement>('sliceType')
const primaryDrag = el<HTMLSelectElement>('primaryDrag')
const surface = el<HTMLInputElement>('surface')
const level = el<HTMLInputElement>('level')
const picker = el<HTMLInputElement>('files')
const status = el('status')
const cancel = el<HTMLButtonElement>('cancel')

// Left, right, anterior and so on mean nothing on a protein or a cell.
const nv = new NiiVue({
  backend,
  isDragDropEnabled: false,
  isOrientationTextVisible: false,
  isOrientCubeVisible: false,
  sliceType: Number(sliceType.value),
  primaryDragMode: Number(primaryDrag.value),
  crosshairWidth: 0.5,
  showRender: SHOW_RENDER.ALWAYS,
})
registerEmLoaders(nv)
await nv.attachTo('gl')
let isCalibrated = true
nv.addEventListener('locationChange', (e) => {
  const text = e.detail.string
  el('location').textContent = isCalibrated
    ? text
    : text.replace(/ [mµ]m/, ' px')
})

const say = (text: string, isError = false) => {
  status.textContent = status.title = text
  if (isError) console.error(text)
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
    if (job !== mine) return
    try {
      mine.signal.throwIfAborted()
      cancel.hidden = false
      say(`${label}...`)
      say(await work(mine.signal))
    } catch (e) {
      if (mine.signal.aborted) say(`${label}: cancelled`)
      else say(`${label}: ${e instanceof Error ? e.message : e}`, true)
    }
    cancel.hidden = true
    // A failed or cancelled job leaves the last dataset, or no surface, up.
    if (job === mine) dataMenu.value = shownData
    surface.checked = nv.meshes.length > 0
  })()
  return running
}

/** A whole file. Public archives drop connections now and then, so try thrice. */
async function download(
  url: string,
  signal: AbortSignal,
  onBytes?: (done: number) => void,
): Promise<File> {
  const name = url.split('?')[0].split('/').pop() ?? url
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
        if (onBytes) onBytes(done)
        else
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

/** What every newly shown dataset needs; `value` is its place in the menu. */
function shown(value: string, credit?: NVSlideAttribution) {
  hideDensityIn3D(false)
  clearMeasures()
  el('location').textContent = ''
  // A pan across a cell would put a protein out of sight.
  nv.pan2Dxyzmm = [0, 0, 0, 1]
  shownData = value
  dataMenu.value = value
  params.set('data', value) // for a reload with the other backend
  history.replaceState(null, '', `?${params}`)
  const { name, hdr } = nv.volumes[0]
  const { dims, pixDims, xyzt_units } = hdr
  // NiiVue gives a TIFF that states no pixel size 1 µm pixels.
  isCalibrated =
    (xyzt_units & 7) !== 0 &&
    !(/\.tiff?(\.gz)?$/i.test(name) && pixDims[1] === 1 && pixDims[2] === 1)
  // The automatic ruler starts at 1 µm, too long for a view under 2 µm.
  const isTiny = isCalibrated && dims[1] * pixDims[1] < 2
  nv.isRulerVisible = isCalibrated
  nv.rulerUnits = isTiny ? 'nm' : 'auto'
  nv.annotationCalibration = isTiny
    ? { scale: 1000, lengthUnit: 'nm', areaUnit: 'nm²' }
    : isCalibrated
      ? null
      : { scale: 1, lengthUnit: 'px', areaUnit: 'px²' }
  renderCredit(el('credit'), credit)
}

async function showFile(
  file: File,
  value: string,
  depositorLevel?: number,
  credit?: NVSlideAttribution,
) {
  await nv.loadVolumes([{ url: file }])
  await nv.removeAllMeshes()
  const volume = nv.volumes[0]
  if (!volume?.img) throw new Error(`${file.name} holds nothing to show`)
  const [, nx, ny, nz] = volume.hdr.dims
  map = /\.(mrc|map|ccp4|rec)(\.gz)?$/i.test(file.name) && nz > 1 ? file : null
  el('surfaceBox').hidden = !map
  surface.checked = false
  if (map) {
    // A sample is enough for a slider, and getDescriptives would copy a
    // 1.5 GB tomogram as float32.
    const voxels = volume.img
    // A prime, so that rows are not all sampled at the same columns.
    const step = voxels.length > 2 ** 24 ? 37 : 1
    let count = 0
    let sum = 0
    let squares = 0
    for (let i = 0; i < voxels.length; i += step) {
      const value = voxels[i]
      if (!Number.isFinite(value)) continue // masked maps may hold NaN
      count++
      sum += value
      squares += value * value
    }
    const mean = sum / count
    const rms = Math.sqrt(squares / count - mean * mean)
    // Masks, and structures the sample missed, put these outside the map's
    // range or at NaN, which fails every comparison.
    const { globalMin, globalMax } = volume
    let low = mean + rms
    if (!(low < globalMax)) low = globalMin
    let start = depositorLevel ?? mean + 4 * rms
    if (!(start > low && start < globalMax)) start = (low + globalMax) / 2
    let high = Math.max(start * 1.5, mean + 12 * rms)
    if (!(high > start && high < globalMax)) high = globalMax
    level.min = String(low)
    level.max = String(high)
    level.value = String(start)
    showLevel()
  }
  if (value === 'own') {
    ownFile.text = file.name
    ownFiles.before(ownFile)
  }
  shown(value, credit)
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
  const nifti = (await nv.saveVolume()) as Uint8Array<ArrayBuffer>
  signal.throwIfAborted()
  // l: 0 keeps every piece, not only the largest; r: 0.25 keeps a quarter of
  // the triangles.
  const mesh = await tool
    .image(new File([nifti], 'map.nii'))
    .mesh({ i: at, l: 0, r: 0.25 })
    .run('surface.mz3')
    .catch((e: unknown) => {
      tool.dispose() // its worker may have died: start afresh next time
      niimath = undefined
      throw /memory/.test(String(e)) ? new Error('this map is too large') : e
    })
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
      await streamOmeZarr(nv, data.url, { replace: true, signal })
      await nv.removeAllMeshes()
      map = null
      el('surfaceBox').hidden = true
      shown(id, data.credit)
      return 'Zoom in for finer detail'
    }
    if (data.kind === 'slices') {
      const bytes = new Map<string, number>()
      const file = await stackSlices(data.urls, {
        spacingUm: data.spacingUm,
        name: data.id,
        signal,
        fetch: async (url, init) =>
          new Response(
            await download(url, init.signal ?? signal, (done) => {
              bytes.set(url, done)
              const sum = [...bytes.values()].reduce((a, b) => a + b, 0)
              say(`${data.label}: ${formatBytes(sum)}`)
            }),
          ),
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

async function openFiles(files: File[]) {
  if (files.length === 0) return
  if (files.length === 1) {
    run(files[0].name, () => showFile(files[0], 'own'))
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
  el('stackTitle').textContent = `Stack ${files.length} slices, in this order`
  dialog.querySelector('form')?.reset()
  showOrder()
  // A DM slice states its pixel size.
  if (/\.dm[34]$/i.test(ordered[0].name)) {
    try {
      const nm = (um: number) => String(Number((um * 1000).toPrecision(6)))
      const { isCalibrated, spacingUm } = readDm(await ordered[0].arrayBuffer())
      if (isCalibrated) {
        el<HTMLInputElement>('xNm').value = nm(spacingUm[0])
        el<HTMLInputElement>('yNm').value = nm(spacingUm[1])
      }
    } catch (e) {
      say(`${ordered[0].name}: ${e instanceof Error ? e.message : e}`, true)
      return
    }
  }
  dialog.returnValue = ''
  dialog.onclose = () => {
    if (dialog.returnValue !== 'stack') return
    const um = (id: string) => el<HTMLInputElement>(id).valueAsNumber / 1000
    run('Stacking', async (signal) =>
      showFile(
        await stackSlices(list(), {
          spacingUm: [um('xNm'), um('yNm'), um('zNm')],
          signal,
          onSlice: (done, total) => say(`Slice ${done} of ${total}`),
        }),
        'own',
      ),
    )
  }
  el('stackCancel').onclick = () => dialog.close()
  dialog.showModal()
}

// Names the file shown, so that choosing 'Your own files...' again is a change.
const ownFile = new Option('', 'own')
ownFile.disabled = true
const ownFiles = new Option('Your own files...', 'open')
ownFiles.title =
  'MRC, CCP4, DM3, DM4 or TIFF; pick several slices to stack them'
dataMenu.append(...DATASETS.map((d) => new Option(d.label, d.id)), ownFiles)
dataMenu.onchange = () => {
  if (dataMenu.value === 'open') {
    dataMenu.value = shownData
    picker.click()
    return
  }
  showDataset(dataMenu.value)
}
sliceType.onchange = () => {
  nv.sliceType = Number(sliceType.value)
}
// Magnify is a lens, not a drag mode: the last mode returns when it ends.
let dragMode = primaryDrag.value
let endLens: (() => void) | null = null
primaryDrag.onchange = () => {
  endLens?.()
  endLens = null
  if (primaryDrag.value !== 'magnify') {
    dragMode = primaryDrag.value
    nv.primaryDragMode = Number(dragMode)
    return
  }
  const lens = new UIKitMagnifierOverlay({
    radiusCss: 100,
    zoom: 3,
    onExit: () => {
      primaryDrag.value = dragMode
      primaryDrag.dispatchEvent(new Event('change'))
    },
  })
  const unregister = nv.registerOverlayRenderer(lens)
  const detach = lens.attach(nv)
  endLens = () => {
    detach()
    unregister()
    lens.destroy()
    nv.drawScene()
  }
}
// Context recovery replaces the canvas the lens listens on.
nv.addEventListener('viewDestroyed', () => {
  if (!endLens) return
  primaryDrag.value = dragMode
  primaryDrag.dispatchEvent(new Event('change'))
})
function clearMeasures() {
  nv.cancelAnnotationInProgress()
  nv.removeAnnotations(nv.annotations.map((a) => a.id))
}
el('clearMeasures').onclick = clearMeasures
surface.onchange = () => {
  const isWanted = surface.checked // a cancelled job resets the box
  return run('Surface', async (signal) => {
    if (isWanted) return makeSurface(signal)
    await nv.removeAllMeshes()
    hideDensityIn3D(false)
    return 'Surface removed'
  })
}
level.oninput = showLevel
level.onchange = () => {
  surface.checked = true
  run('Surface', makeSurface)
}
cancel.onclick = () => job.abort()
urlParamSelect(
  el<HTMLSelectElement>('backend'),
  'backend',
  nv.backend ?? backend,
)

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
