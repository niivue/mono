import { el, urlParamSelect } from '@niivue/demo-kit/ui'
import {
  createSlideView,
  type DRAG_MODE,
  formatSlideSample,
  NVSlide,
  type NVSlidePoint,
  type SlideAnnotationTool,
} from '@niivue/niivue'
import {
  attachSlideChannelPanel,
  attachSlideMagnifier,
  attachSlideMinimap,
  attachSlidePlaneControl,
} from '@niivue/niivue/uikit'
import { DATASETS } from './data'
import { bind, describe, type Opened, params, say, start } from './page'
import { MicroscopySlideSource } from './slideSource'

const FRAME_MS = 60 // the shortest time a playing frame stays up

const tool = el<HTMLSelectElement>('tool')
const play = el<HTMLButtonElement>('play')
const scaleBar = el<HTMLInputElement>('scaleBar')
const minimap = el<HTMLInputElement>('minimap')
let steps: (() => void)[] = []

let hover: NVSlidePoint | null = null
const view = await createSlideView(el<HTMLCanvasElement>('gl'), {
  backend: params.get('backend') === 'webgl2' ? 'webgl2' : 'webgpu',
  controller: {
    onHover: (point) => {
      hover = point
      showReadout()
    },
  },
  onRender: showReadout, // tiles landing refine it
})
const { controller } = view
function showReadout() {
  const { slide } = view
  el('location').textContent =
    slide && hover
      ? formatSlideSample(hover.x, hover.y, slide.sampleAt(hover.x, hover.y))
      : ''
}

async function show(file: Opened, index: number, signal: AbortSignal) {
  const image = file.images[index]
  const plane = { z: image.dims[2] >> 1, t: 0 }
  const source = await MicroscopySlideSource.open(
    image,
    file.name,
    file.hidden,
    plane,
    signal,
  )
  signal.throwIfAborted()
  const slide = NVSlide.fromSource(source)
  await slide.setPlaneIndex(plane)
  if (signal.aborted) slide.dispose()
  signal.throwIfAborted()
  stopPlaying()
  view.setSlide(slide)
  steps = [] // the shapes went with the last slide
  hover = null
  play.hidden = image.timepoints === 1
  scaleBar.disabled = !image.spacingUm
  return describe(file.name, image)
}

attachSlideChannelPanel(view, el('channels'))
attachSlidePlaneControl(view, el('planes'))
let detachMinimap: (() => void) | null = null
minimap.onchange = () => {
  detachMinimap?.()
  detachMinimap = minimap.checked
    ? attachSlideMinimap(view, { corner: 'top-right' })
    : null
}
minimap.onchange(new Event('change'))

// --- Time
let playing = 0
function stopPlaying() {
  playing++
  play.textContent = 'Play'
}
play.onclick = async () => {
  if (play.textContent !== 'Play') return stopPlaying()
  const mine = ++playing
  play.textContent = 'Pause'
  while (mine === playing && view.slide) {
    const { slide } = view
    const started = performance.now()
    const { z } = slide.planeIndex
    const t = (slide.planeIndex.t + 1) % slide.planes.t
    try {
      await slide.setPlaneIndex({ z, t })
    } catch (e) {
      if (mine !== playing) return
      stopPlaying()
      say(`Time point ${t + 1}: ${e instanceof Error ? e.message : e}`, true)
    }
    await new Promise((resolve) =>
      setTimeout(resolve, FRAME_MS - (performance.now() - started)),
    )
  }
}
// Moving a slider takes over from Play.
el('planes').addEventListener('input', stopPlaying, { capture: true })

// --- Tools: a drag mode, the lens or a measurement.
let lastTool = tool.value
let endLens: (() => void) | null = null
function applyTool() {
  endLens?.()
  endLens = null
  if (!controller) return
  const [kind, name] = tool.value.split(':')
  controller.annotationTool =
    kind === 'measure' ? (name as SlideAnnotationTool) : null
  if (kind === 'lens') {
    endLens = attachSlideMagnifier(view, {
      radiusCss: 100,
      zoom: 3,
      onExit: () => {
        tool.value = lastTool
        applyTool()
      },
    })
    return
  }
  lastTool = tool.value
  if (kind === 'nav') controller.primaryDragMode = Number(name) as DRAG_MODE
}
tool.onchange = applyTool
applyTool()

// Undo takes back a new shape too; NVSlide's own history holds only edits.
const annotations = controller?.annotations
annotations?.addEventListener('added', (e) => {
  const { id } = (e as CustomEvent<{ id: string }>).detail
  steps.push(() => annotations.remove(id))
})
annotations?.addEventListener('annotationHistoryPush', () =>
  steps.push(() => annotations.annotationUndo()),
)
el('undo').onclick = () => steps.pop()?.()
el('clear').onclick = () => {
  controller?.cancelGesture() // a polygon still being drawn
  annotations?.clear()
  steps = []
}
el('fit').onclick = () => view.fit()

// --- View menu
scaleBar.onchange = () => {
  view.overlayStyle = { isRulerVisible: scaleBar.checked }
}
scaleBar.onchange(new Event('change'))
bind('drag2', (v) => {
  if (controller) controller.secondaryDragMode = Number(v) as DRAG_MODE
})
bind('filter', (v) => {
  view.renderer.isNearestInterpolation = v === 'nearest'
  view.requestRender()
})
bind('background', (v) => {
  const [r, g, b] = v.split(' ').map(Number)
  view.renderer.clearColor = [r, g, b]
  view.requestRender()
})
urlParamSelect(el<HTMLSelectElement>('backend'), 'backend', view.backend)

await start(
  DATASETS.filter((d) => d.is2D),
  show,
)
