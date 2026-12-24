import { el, urlParamSelect } from '@niivue/demo-kit/ui'
import NiiVue, {
  type AnnotationTool,
  CHANNEL_COLORMAPS,
  CHANNEL_GRAY_COLORMAP,
  SHOW_RENDER,
  SLICE_TYPE,
} from '@niivue/niivue'
import {
  loadMicroscopyVolumes,
  type MicroscopyImage,
} from '@niivue/nv-ext-microscopy'
import { UIKitMagnifierOverlay } from '@niivue/uikit'
import { DATASETS } from './data'
import { bind, describe, type Opened, params, say, start } from './page'

const FRAME_MS = 60 // the shortest time a playing frame stays up
const CHANNEL_RGB = new Map(
  [...CHANNEL_COLORMAPS, CHANNEL_GRAY_COLORMAP].map((c) => [c.name, c.rgb]),
)

const backend = params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu'
const tool = el<HTMLSelectElement>('tool')
const layout = el<HTMLSelectElement>('layout')
const channelList = el('channelList')
const timepoint = el<HTMLInputElement>('timepoint')
const play = el<HTMLButtonElement>('play')
const scaleBar = el<HTMLInputElement>('scaleBar')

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

async function show(file: Opened, index: number, signal: AbortSignal) {
  const image = file.images[index]
  const volumes = await loadMicroscopyVolumes(file.images, { image: index })
  signal.throwIfAborted()
  for (const c of file.hidden) volumes[c].visible = false
  // From here the old image is going: nothing to cancel or play.
  stopPlaying()
  el('cancel').hidden = el('time').inert = true
  try {
    await nv.loadVolumes(volumes)
  } finally {
    el('time').inert = false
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

  return (
    describe(file.name, image) +
    // NiiVue tiles an image larger than a texture, and then only one volume.
    (nv.volumes.length > 1 && nv.volumes[0].chunkPlan
      ? '. Too large to show more than the first channel here: try the 2D slide view'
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
urlParamSelect(
  el<HTMLSelectElement>('backend'),
  'backend',
  nv.backend ?? backend,
)
nv.addEventListener('locationChange', (e) => {
  el('location').textContent = e.detail.string
})

await start(DATASETS, show)
