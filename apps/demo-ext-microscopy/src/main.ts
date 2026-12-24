import { renderCredit } from '@niivue/demo-kit/credit'
import { el, formatBytes, urlParamSelect } from '@niivue/demo-kit/ui'
import NiiVue, {
  type AnnotationTool,
  CHANNEL_COLORMAPS,
  CHANNEL_GRAY_COLORMAP,
  DRAG_MODE,
  type NVSlideAttribution,
  SHOW_RENDER,
  SLICE_TYPE,
} from '@niivue/niivue'
import {
  loadMicroscopyVolumes,
  type MicroscopyImage,
  openMicroscopy,
} from '@niivue/nv-ext-microscopy'
import { UIKitMagnifierOverlay } from '@niivue/uikit'
import { DATASETS } from './data'

const FRAME_MS = 60 // the shortest time a playing frame stays up
const CHANNEL_RGB = new Map(
  [...CHANNEL_COLORMAPS, CHANNEL_GRAY_COLORMAP].map((c) => [c.name, c.rgb]),
)

const params = new URLSearchParams(location.search)
const backend = params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu'
const source = el<HTMLSelectElement>('source')
const picker = el<HTMLInputElement>('file')
const series = el<HTMLSelectElement>('series')
const tool = el<HTMLSelectElement>('tool')
const layout = el<HTMLSelectElement>('layout')
const channelList = el('channelList')
const timepoint = el<HTMLInputElement>('timepoint')
const play = el<HTMLButtonElement>('play')
const scaleBar = el<HTMLInputElement>('scaleBar')
const status = el('status')
const cancel = el<HTMLButtonElement>('cancel')

// Left, right, anterior and so on mean nothing on a cell.
const nv = new NiiVue({
  backend,
  isDragDropEnabled: false,
  isOrientationTextVisible: false,
  isOrientCubeVisible: false,
  crosshairWidth: 0.5,
  showRender: SHOW_RENDER.ALWAYS,
  secondaryDragMode: DRAG_MODE.pan,
  isYoked3DTo2DZoom: true,
  // Every channel counts alike, on black, as fluorescence viewers show them.
  volumeIsChannelStack: true,
  elevation: 35, // most stacks are thin: look down on them
})
await nv.attachTo('gl')

const say = (text: string, isError = false) => {
  status.textContent = status.title = text
  if (isError) console.error(text)
  status.classList.toggle('error', isError)
}

/** The file on screen: its images, and its place in the Source menu. */
interface Opened {
  value: string
  name: string
  images: MicroscopyImage[]
  hidden: number[]
  credit?: NVSlideAttribution
}
let shown: Opened | null = null
let shownImage = 0
let localFile: File | null = null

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
      cancel.hidden = el('spinner').hidden = false
      say(`${label}...`)
      say(await work(mine.signal))
    } catch (e) {
      if (mine.signal.aborted) say(`${label}: cancelled`)
      else say(`${label}: ${e instanceof Error ? e.message : e}`, true)
    }
    if (job !== mine) return
    cancel.hidden = el('spinner').hidden = true
    // A failed or cancelled job leaves the last image up.
    source.value = shown?.value ?? ''
    series.value = String(shownImage)
  })()
  return running
}

async function download(url: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
  const total = Number(response.headers.get('content-length'))
  const parts: Uint8Array<ArrayBuffer>[] = []
  let done = 0
  const reader = response.body.getReader()
  for (;;) {
    const { value } = await reader.read()
    if (!value) return new Blob(parts)
    parts.push(value)
    done += value.length
    say(
      `Downloading ${formatBytes(done)}${total ? ` of ${formatBytes(total)}` : ''}`,
    )
  }
}

async function show(file: Opened, index: number, signal: AbortSignal) {
  say(`${file.name}: reading...`)
  const image = file.images[index]
  const volumes = await loadMicroscopyVolumes(file.images, { image: index })
  signal.throwIfAborted()
  stopPlaying()
  await nv.loadVolumes(volumes)

  const isNewFile = shown !== file
  shown = file
  shownImage = index
  if (isNewFile) {
    series.replaceChildren(
      ...file.images.map(
        (each, i) => new Option(each.name || `Image ${i + 1}`, String(i)),
      ),
    )
    el('seriesLabel').hidden = file.images.length < 2
    renderCredit(el('credit'), file.credit)
    if (file.value === 'local') params.delete('data')
    else params.set('data', file.value) // for a reload with the other backend
    history.replaceState(null, '', `?${params}`)
  }
  el('location').textContent = ''
  nv.clearAnnotations() // and the undo history: they were on another image
  fit()
  layout.disabled = image.dims[2] === 1
  applyLayout()
  nv.annotationCalibration = image.spacingUm
    ? null
    : { scale: 1, lengthUnit: 'px', areaUnit: 'px²' }
  scaleBar.disabled = !image.spacingUm
  applyScaleBar()
  el('time').hidden = image.timepoints === 1
  timepoint.max = String(image.timepoints - 1)
  showTimeText(0)
  listChannels(image, file.hidden)

  const count = (n: number, what: string) => (n > 1 ? `, ${n} ${what}` : '')
  const spacing = image.spacingUm
    ?.slice(0, image.dims[2] > 1 ? 3 : 2)
    .map((um) => Number(um.toPrecision(3)))
    .join(' x ')
  return (
    `${file.name}: ${image.dims.filter((n) => n > 1).join(' x ')}` +
    count(image.channels.length, 'channels') +
    count(image.timepoints, 'time points') +
    (spacing ? `, ${spacing} µm` : ', not calibrated')
  )
}

// --- Channels: volume order is channel order.
function listChannels(image: MicroscopyImage, hidden: number[]) {
  channelList.replaceChildren(
    ...image.channels.map(({ name }, c) => {
      const volume = nv.volumes[c]
      const row = document.createElement('div')
      const label = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = volume.visible !== false && !hidden.includes(c)
      box.onchange = () => nv.setVolume(c, { visible: box.checked })
      const swatch = document.createElement('span')
      swatch.className = 'swatch'
      label.append(box, swatch, name || `Channel ${c + 1}`)
      row.append(label)
      const rgb = CHANNEL_RGB.get(volume.colormap ?? '')
      // A color image has no window.
      if (image.channels[c].datatypeCode === 128 || !rgb) {
        if (!box.checked) box.onchange?.(new Event('change'))
        return row
      }
      swatch.style.background = `rgb(${rgb.join(',')})`
      const ends = ['minimum', 'maximum'].map((end) => {
        const input = document.createElement('input')
        input.type = 'number'
        input.title = `Window ${end}`
        input.setAttribute('aria-label', `${name} window ${end}`)
        return input
      })
      // Only the edited end: the other box shows a rounded value.
      const edit = () => {
        const { calMin, calMax } = nv.volumes[c]
        const [low, high] = ends.map((input) => input.valueAsNumber)
        const window =
          document.activeElement === ends[0]
            ? { calMin: low, calMax }
            : { calMin, calMax: high }
        if (window.calMax > window.calMin) nv.setVolume(c, window)
      }
      for (const input of ends) input.oninput = edit
      const span = document.createElement('span')
      span.append(...ends)
      row.append(span)
      // Mostly background: the full range would leave the signal near black.
      nv.setVolume(c, {
        visible: box.checked,
        calMin: volume.robustMin ?? volume.globalMin,
        calMax: volume.robustMax ?? volume.globalMax,
      })
      showWindow(row, nv.volumes[c])
      return row
    }),
  )
  el('channels').hidden = false
}
function showWindow(
  row: Element | undefined,
  { calMin, calMax }: { calMin: number; calMax: number },
) {
  const ends = [
    ...(row?.querySelectorAll<HTMLInputElement>('input[type=number]') ?? []),
  ]
  // Not while the user types.
  if (!ends.length || ends.some((e) => e === document.activeElement)) return
  ends[0].value = String(Number(calMin.toPrecision(4)))
  ends[1].value = String(Number(calMax.toPrecision(4)))
}
// A window/level drag changes it too.
nv.addEventListener('volumeUpdated', ({ detail: { volume, volumeIndex } }) =>
  showWindow(channelList.children[volumeIndex], volume),
)

// --- Time
const showTimeText = (t: number) => {
  timepoint.value = String(t)
  el('timeText').textContent = `${t + 1} / ${Number(timepoint.max) + 1}`
}
async function showTime(t: number) {
  const id = nv.volumes[0]?.id
  if (!id) return
  try {
    await nv.setFrame4D(id, t)
  } catch (e) {
    stopPlaying()
    say(`Time point ${t + 1}: ${e instanceof Error ? e.message : e}`, true)
    if (nv.volumes[0]?.id === id) showTimeText(nv.getFrame4D(id))
  }
}
let playing = 0
function stopPlaying() {
  playing++
  play.textContent = 'Play'
}
play.onclick = async () => {
  if (play.textContent !== 'Play') return stopPlaying()
  const mine = ++playing
  play.textContent = 'Pause'
  while (mine === playing) {
    const started = performance.now()
    const t = (Number(timepoint.value) + 1) % (Number(timepoint.max) + 1)
    await showTime(t)
    if (mine !== playing) return
    showTimeText(t)
    await new Promise((resolve) =>
      setTimeout(resolve, FRAME_MS - (performance.now() - started)),
    )
  }
}
timepoint.oninput = () => {
  stopPlaying()
  const t = Number(timepoint.value)
  showTimeText(t)
  void showTime(t)
}

// --- Source and Series menus
const customOption = new Option()
const urlOption = new Option('Custom URL...', 'url')
source.append(
  ...DATASETS.map((d) => new Option(d.label, d.id)),
  urlOption,
  new Option('Your own file...', 'file'),
)
function listCustom(value: string, name: string) {
  customOption.value = value
  customOption.text = `${name} (custom)`
  urlOption.before(customOption)
}
const baseName = (url: string) => url.split(/[?#]/)[0].split('/').pop() || url

/** Open a sample by id, or any other value as a URL. */
function openUrl(value: string) {
  const data = DATASETS.find((d) => d.id === value)
  const url = data?.url ?? value
  const name = baseName(url)
  return run(name, async (signal) => {
    const images = await openMicroscopy(await download(url, signal))
    const { hidden = [], credit } = data ?? {}
    const text = await show({ value, name, images, hidden, credit }, 0, signal)
    if (!data) listCustom(value, name)
    return text
  })
}
function openFile(file: File) {
  return run(file.name, async (signal) => {
    const images = await openMicroscopy(file)
    const opened = { value: 'local', name: file.name, images, hidden: [] }
    const text = await show(opened, 0, signal)
    localFile = file
    listCustom('local', file.name)
    return text
  })
}
const urlDialog = el<HTMLDialogElement>('urlDialog')
const urlInput = el<HTMLInputElement>('url')
source.onchange = () => {
  const { value } = source
  if (value === 'file' || value === 'url') {
    source.value = shown?.value ?? ''
    if (value === 'file') return picker.click()
    urlDialog.returnValue = '' // Escape keeps the last one
    urlDialog.showModal()
    return
  }
  if (value === 'local' && localFile) void openFile(localFile)
  else void openUrl(value)
}
urlDialog.onclose = () => {
  if (urlDialog.returnValue === 'open') void openUrl(urlInput.value)
}
el('urlCancel').onclick = () => urlDialog.close()
series.onchange = () => {
  const file = shown
  const index = Number(series.value)
  if (file) void run(file.name, (signal) => show(file, index, signal))
}
cancel.onclick = () => job.abort()
picker.onchange = () => {
  const file = picker.files?.[0]
  if (file) void openFile(file)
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
  const file = e.dataTransfer?.files[0]
  if (file) void openFile(file)
})

// --- Tools: a drag mode, the lens or a measurement.
let lastTool = tool.value
let endLens: (() => void) | null = null
function applyTool() {
  endLens?.()
  endLens = null
  const { value } = tool
  nv.annotationIsEnabled = value.startsWith('measure')
  if (value === 'magnify') return startLens()
  lastTool = value
  if (nv.annotationIsEnabled) nv.annotationTool = value as AnnotationTool
  else nv.primaryDragMode = Number(value)
}
const leaveLens = () => {
  tool.value = lastTool
  applyTool()
}
function startLens() {
  const lens = new UIKitMagnifierOverlay({
    radiusCss: 100,
    zoom: 3,
    onExit: leaveLens,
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
tool.onchange = applyTool
applyTool()
// Context recovery replaces the canvas the lens listens on.
nv.addEventListener('viewDestroyed', () => endLens && leaveLens())
function clearMeasures() {
  nv.cancelAnnotationInProgress()
  nv.removeAnnotations(
    nv.annotations.map((a) => a.id),
    true,
  )
}
el('clear').onclick = clearMeasures
el('undo').onclick = () => nv.annotationUndo()
function fit() {
  nv.pan2Dxyzmm = [0, 0, 0, 1]
  nv.scaleMultiplier = 1
}
el('fit').onclick = fit

// --- View menu
const applyLayout = () => {
  nv.sliceType = layout.disabled ? SLICE_TYPE.AXIAL : Number(layout.value)
}
const applyScaleBar = () => {
  nv.isRulerVisible = scaleBar.checked && !scaleBar.disabled
}
layout.onchange = applyLayout
scaleBar.onchange = applyScaleBar
/** Calls `apply` with the menu's value, now and on each change. */
function bind(id: string, apply: (value: string) => void) {
  const menu = el<HTMLSelectElement>(id)
  menu.onchange = () => apply(menu.value)
  apply(menu.value)
}
bind('renderMode', (v) => {
  nv.volumeRenderMode = Number(v)
})
bind('blend', (v) => {
  nv.volumeOverlayColorBlend = Number(v)
})
bind('drag2', (v) => {
  nv.secondaryDragMode = Number(v)
})
bind('filter', (v) => {
  nv.volumeIsNearestInterpolation = v === 'nearest'
})
bind('background', (v) => {
  const [r, g, b] = v.split(' ').map(Number)
  nv.backgroundColor = [r, g, b, 1]
})
bind('theme', (v) => {
  document.documentElement.style.colorScheme = v
})
urlParamSelect(
  el<HTMLSelectElement>('backend'),
  'backend',
  nv.backend ?? backend,
)
nv.addEventListener('locationChange', (e) => {
  el('location').textContent = e.detail.string
})

await openUrl(params.get('data') || DATASETS[0].id)
