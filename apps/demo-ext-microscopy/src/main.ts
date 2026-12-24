import { renderCredit } from '@niivue/demo-kit/credit'
import { el, formatBytes, urlParamSelect } from '@niivue/demo-kit/ui'
import NiiVue, {
  type AnnotationTool,
  CHANNEL_COLORMAPS,
  CHANNEL_GRAY_COLORMAP,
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
  let next = 0 // a screen reader speaks each status text
  for (;;) {
    const { value } = await reader.read()
    if (!value) return new Blob(parts)
    parts.push(value)
    done += value.length
    if (performance.now() < next) continue
    next = performance.now() + 500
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
  for (const c of file.hidden) volumes[c].visible = false
  // From here the old image is going: nothing to cancel or play.
  stopPlaying()
  cancel.hidden = el('time').inert = true
  try {
    await nv.loadVolumes(volumes)
  } finally {
    el('time').inert = false
  }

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
  listChannels(image)

  const count = (n: number, what: string) => (n > 1 ? `, ${n} ${what}` : '')
  const spacing = image.spacingUm
    ?.slice(0, image.dims[2] > 1 ? 3 : 2)
    .map((um) => Number(um.toPrecision(3)))
    .join(' x ')
  return (
    `${file.name}: ${image.dims.filter((n) => n > 1).join(' x ')}` +
    count(image.channels.length, 'channels') +
    count(image.timepoints, 'time points') +
    (spacing ? `, ${spacing} µm` : ', not calibrated') +
    // NiiVue tiles an image larger than a texture, and then only one volume.
    (nv.volumes.length > 1 && nv.volumes[0].chunkPlan
      ? '. Too large to show more than the first channel'
      : '')
  )
}

// --- Channels: volume order is channel order.
function listChannels(image: MicroscopyImage) {
  channelList.replaceChildren(
    ...image.channels.map(({ name, datatypeCode }, c) => {
      const volume = nv.volumes[c]
      const row = document.createElement('div')
      const label = document.createElement('label')
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = volume.visible !== false
      box.onchange = () => nv.setVolume(c, { visible: box.checked })
      const swatch = document.createElement('span')
      swatch.className = 'nv-swatch'
      label.append(box, swatch, name || `Channel ${c + 1}`)
      row.append(label)
      if (datatypeCode === 128) return row // a color image has no window
      swatch.style.background = `rgb(${CHANNEL_RGB.get(volume.colormap ?? '')})`
      const ends = ['minimum', 'maximum'].map((end) => {
        const input = document.createElement('input')
        input.type = 'number'
        input.title = `${name || `Channel ${c + 1}`} window ${end}`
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
      for (const input of ends) {
        input.oninput = edit
        // Back to the window in use, if what was typed is not one.
        input.onblur = () => {
          if (nv.volumes[c]) showWindow(row, nv.volumes[c])
        }
      }
      const span = document.createElement('span')
      span.append(...ends)
      row.append(span)
      showWindow(row, volume)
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
// Also when a frame arrives after Pause.
nv.addEventListener('frameChange', ({ detail: { volume, frame } }) => {
  if (volume === nv.volumes[0]) showTimeText(frame)
})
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
document.addEventListener('dragover', (e) => {
  e.preventDefault()
  main.classList.add('drop')
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) main.classList.remove('drop') // left the window
})
document.addEventListener('drop', (e) => {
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
  }
}
tool.onchange = applyTool
applyTool()
// Context recovery replaces the canvas the lens listens on.
nv.addEventListener('viewDestroyed', () => endLens && leaveLens())
el('clear').onclick = () => {
  nv.cancelAnnotationInProgress()
  nv.removeAnnotations(
    nv.annotations.map((a) => a.id),
    true,
  )
}
el('undo').onclick = () => nv.annotationUndo()
function fit() {
  nv.pan2Dxyzmm = [0, 0, 0, 1]
  nv.scaleMultiplier = 1
  nv.renderPan = [0, 0]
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
