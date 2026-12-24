/**
 * Bitmap drawing with NiiVue and @niivue/nv-ext-drawing: pen, shapes, the
 * extension's magic wand, and slice interpolation (draw on a few slices, then
 * Interpolate fills the slices between them).
 *
 * The page keeps no state the viewer does not: tools, pen settings and the
 * drawing live in NiiVue's model, so they survive a renderer switch.
 */

import { el as $ } from '@niivue/demo-kit/ui'
import NiiVue, { DRAG_MODE, PEN_SHAPE, SHOW_RENDER } from '@niivue/niivue'
import {
  findDrawingBoundarySlices,
  interpolateMaskSlices,
  type SliceType,
} from '@niivue/nv-ext-drawing'
import { reportStrokeFrames } from './timing'
import { setupWand } from './wand'

const toolSelect = $<HTMLSelectElement>('toolSelect')
const penColorSelect = $<HTMLSelectElement>('penColor')
const filledCheck = $<HTMLInputElement>('filledCheck')
const overwriteCheck = $<HTMLInputElement>('overwriteCheck')
const penShapeSelect = $<HTMLSelectElement>('penShape')
const penSizeInput = $<HTMLInputElement>('penSize')
const is2DCb = $<HTMLInputElement>('is2DCb')
const sliceTypeSelect = $<HTMLSelectElement>('sliceType')
const opacitySlider = $<HTMLInputElement>('opacitySlider')
const rimCheck = $<HTMLInputElement>('rimCheck')
const webgpuCheck = $<HTMLInputElement>('webgpuCheck')
const antiAliasCheck = $<HTMLInputElement>('antiAliasCheck')
const intensityGuidedCb = $<HTMLInputElement>('intensityGuided')
const alphaSlider = $<HTMLInputElement>('alphaSlider')
const sigmaSlider = $<HTMLInputElement>('sigmaSlider')
const threshSlider = $<HTMLInputElement>('threshSlider')
const smoothCb = $<HTMLInputElement>('smoothCb')
const status = $('status')
const canvas = $<HTMLCanvasElement>('gl1')
// A renderer switch replaces the canvas, so pointer listeners go on its parent.
const viewer = canvas.parentElement as HTMLElement

// WebKit runs WebGPU about 4x slower with anti-aliasing on (#381).
const isWebKit =
  /AppleWebKit/.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg\//.test(navigator.userAgent)
const backend = new URLSearchParams(location.search).get('backend')
const nv = new NiiVue({
  ...(backend === 'webgpu' || backend === 'webgl2' ? { backend } : {}),
  isAntiAlias: !isWebKit,
  showRender: SHOW_RENDER.ALWAYS,
})
const ctx = nv.createExtensionContext()
ctx.on('locationChange', (e) => {
  $('location').textContent = e.detail.string
})
await nv.attachToCanvas(canvas)
// ?volume=<url> replaces the demo volume, e.g. with a large one.
const volume =
  new URLSearchParams(location.search).get('volume') || '/volumes/mni152.nii.gz'
await nv.loadVolumes([{ url: volume }])
reportStrokeFrames(
  viewer,
  () => nv.drawIsEnabled,
  (text) => {
    status.textContent = text
  },
)

// Bumped by every drawing change and every pen-down (a stroke only reports
// on release), so a slow Interpolate can tell the drawing changed under it.
let revision = 0
nv.addEventListener('drawingChanged', () => {
  revision++
})

const wand = setupWand(
  ctx,
  status,
  () => toolSelect.value === 'wand',
  () => Number(penColorSelect.value),
)
/** Run an edit the wand did not make, with its preview out of the drawing. */
async function edit(change: () => unknown) {
  wand.suspend()
  try {
    await change()
  } finally {
    wand.resume()
  }
}

// --- Tool menu: the one control deciding what a left drag does ---
const HINTS: Record<string, string> = {
  erase: 'Drag to erase.',
  pen: 'Draw on a few slices, then Interpolate.',
  rect: 'Drag a box to fill it.',
  circle: 'Drag from center to edge to fill a circle.',
  wand: 'Hover to preview, click to apply.',
  bucket: 'Click to fill the region around a voxel (bounded by other colors).',
  'nav:2': 'Drag to measure a length.',
  'nav:7': 'Drag one arm, then click to place the second.',
}
const SHAPES: Record<string, PEN_SHAPE> = {
  rect: PEN_SHAPE.RECTANGLE,
  circle: PEN_SHAPE.CIRCLE,
}

function applyTool() {
  const tool = toolSelect.value
  const shape = tool in SHAPES
  const brush = tool === 'pen' || tool === 'erase'
  const region = tool === 'wand' || tool === 'bucket'
  const colored = tool === 'pen' || shape || region
  if (tool !== 'nav:8' && !ctx.drawing) ctx.createEmptyDrawing()
  wand.clear()
  // Shapes fill on dragRelease (below); the extension wand fills on its own
  // clicks, the core bucket on a click with the pen on.
  if (tool.startsWith('nav:')) nv.primaryDragMode = Number(tool.slice(4))
  else if (!brush) nv.primaryDragMode = DRAG_MODE.callbackOnly
  nv.drawIsEnabled = brush || tool === 'bucket'
  nv.drawTool = tool === 'bucket' ? 'bucket' : 'pen'
  nv.drawPenValue = tool === 'erase' ? 0 : Number(penColorSelect.value)
  setFilled()
  penColorSelect.disabled = !colored
  overwriteCheck.disabled = !colored || region
  filledCheck.disabled = tool !== 'pen'
  is2DCb.disabled = !region
  penSizeInput.disabled = penShapeSelect.disabled = !brush
  const wandMenu = $<HTMLDetailsElement>('wandMenu')
  wandMenu.classList.toggle('off', tool !== 'wand')
  wandMenu.inert = tool !== 'wand' // greyed out must not open or take clicks
  if (tool !== 'wand') wandMenu.open = false
  status.textContent = HINTS[tool] ?? 'Drag to navigate.'
}
toolSelect.onchange = applyTool

let button = 0
viewer.addEventListener('pointerdown', (e) => {
  button = e.button
  if (nv.drawIsEnabled) revision++
})
nv.addEventListener('dragRelease', (e) => {
  const shape = SHAPES[toolSelect.value]
  const info = e.detail
  if (shape === undefined || button !== 0 || !info.mmLength) return
  nv.drawShapeFill(shape, info.mmStart, info.mmEnd, info.axCorSag)
})

// The plane last drawn on, which Interpolate fills across.
let drawnPlane: SliceType = 0
ctx.on('slicePointerUp', (e) => {
  // Erasing in another plane must not move Interpolate off the drawn one.
  if (toolSelect.value.startsWith('nav:') || toolSelect.value === 'erase')
    return
  const plane = e.detail.sliceType
  if (plane <= 2) drawnPlane = plane as SliceType
})

penColorSelect.onchange = () => {
  if (toolSelect.value !== 'erase')
    nv.drawPenValue = Number(penColorSelect.value)
}
// Only the pen fills: the eraser would close and clear its stroke.
function setFilled() {
  nv.drawPenFilled = nv.drawPenAutoClose =
    toolSelect.value === 'pen' && filledCheck.checked
}
filledCheck.onchange = setFilled
overwriteCheck.onchange = () => {
  nv.drawIsFillOverwriting = overwriteCheck.checked
}
penShapeSelect.onchange = () => {
  nv.drawPenShape = Number(penShapeSelect.value) as PEN_SHAPE
}
// The wand reads it at click time; the core bucket from the viewer.
is2DCb.onchange = () => {
  nv.drawClickToSegmentIs2D = is2DCb.checked
}
penSizeInput.oninput = () => {
  nv.drawPenSize = Number(penSizeInput.value)
  $('penSizeVal').textContent = penSizeInput.value
}

// --- Undo, Redo, Clear, Open, Save, Stats ---
$('undoBtn').onclick = () => edit(() => ctx.drawUndo())
$('redoBtn').onclick = () => edit(() => ctx.drawRedo())
$('clearBtn').onclick = () =>
  edit(() => {
    const dr = ctx.drawing
    if (!dr) return
    dr.pushUndo()
    dr.update(new Uint8Array(dr.bitmap.length))
    status.textContent = 'Cleared (Undo brings it back).'
  })

const openFile = $<HTMLInputElement>('openFile')
$('openBtn').onclick = () => openFile.click()
openFile.onchange = () =>
  edit(async () => {
    const file = openFile.files?.[0]
    openFile.value = ''
    if (!file) return
    const ok = await nv.loadDrawing(file)
    applyTool() // loading turns the pen on whatever the tool
    status.textContent = ok
      ? `Opened ${file.name}`
      : `${file.name} does not match this volume.`
  })
// Both read the drawing: without the wand preview, after its queued fills.
const STALE = 'Drawing changed while waiting for the wand: try again.'
$('saveBtn').onclick = async () => {
  if (!(await wand.idle())) {
    status.textContent = STALE
    return
  }
  nv.saveDrawing('drawing.nii.gz')
}
$('statsBtn').onclick = async () => {
  if (!(await wand.idle())) {
    status.textContent = STALE
    return
  }
  const roi = ctx.drawing
    ? nv.getDescriptives({ volumeIndex: 0, isDrawingMask: true })
    : null
  status.textContent = roi?.nVox
    ? `${roi.nVox} voxels, ${roi.volumeML.toFixed(2)} mL, mean ${roi.mean.toFixed(1)} ± ${roi.stdev.toFixed(1)}, range ${roi.min.toFixed(0)}–${roi.max.toFixed(0)}`
    : 'Nothing drawn.'
}

// --- View menu: every control shows the viewer's own state ---
function showView() {
  webgpuCheck.checked = nv.backend === 'webgpu'
  antiAliasCheck.checked = nv.isAntiAlias
}
async function reinitialize(
  options: Parameters<typeof nv.reinitializeView>[0],
) {
  status.textContent = 'Restarting viewer…'
  const ok = await nv.reinitializeView(options)
  showView()
  status.textContent = ok ? `Renderer: ${nv.backend}` : 'Restart failed.'
}
webgpuCheck.onchange = () =>
  reinitialize({ backend: webgpuCheck.checked ? 'webgpu' : 'webgl2' })
antiAliasCheck.onchange = () =>
  reinitialize({ isAntiAlias: antiAliasCheck.checked })
sliceTypeSelect.onchange = () => {
  nv.sliceType = Number(sliceTypeSelect.value)
}
opacitySlider.oninput = () => {
  nv.drawOpacity = Number(opacitySlider.value) / 100
}
rimCheck.onchange = () => {
  nv.drawRimOpacity = rimCheck.checked ? 1 : -1
}
for (const btn of document.querySelectorAll<HTMLButtonElement>(
  '[data-nudge]',
)) {
  const [i, j, k] = (btn.dataset.nudge ?? '').split(',').map(Number)
  btn.onclick = () => nv.moveCrosshairInVox(i, j, k)
}

// Start from what the controls show.
nv.drawIsFillOverwriting = overwriteCheck.checked
nv.drawClickToSegmentIs2D = is2DCb.checked
nv.drawPenShape = Number(penShapeSelect.value) as PEN_SHAPE
nv.drawPenSize = Number(penSizeInput.value)
nv.drawOpacity = Number(opacitySlider.value) / 100
nv.drawRimOpacity = rimCheck.checked ? 1 : -1
showView()
applyTool()

// --- Interpolation ---
intensityGuidedCb.onchange = () => {
  alphaSlider.disabled = sigmaSlider.disabled = !intensityGuidedCb.checked
}
for (const [slider, out] of [
  [alphaSlider, 'alphaVal'],
  [sigmaSlider, 'sigmaVal'],
  [threshSlider, 'threshVal'],
] as const) {
  slider.oninput = () => {
    $(out).textContent = (Number(slider.value) / 100).toFixed(2)
  }
}

const PLANES = ['axial', 'coronal', 'sagittal']

$('interpolateBtn').onclick = () =>
  edit(async () => {
    const dr = ctx.drawing
    if (!dr) return
    // A single 2D view is the plane; in a multiplanar one, the plane drawn on.
    const axis = (nv.sliceType <= 2 ? nv.sliceType : drawnPlane) as SliceType
    const plane = PLANES[axis]
    const start = revision
    const useIntensity = intensityGuidedCb.checked
    const bg = ctx.backgroundVolume
    let imageData: ArrayLike<number> | null = null
    let maxVal = 1
    if (useIntensity && bg) {
      // imgRAS is raw; globalMin/globalMax are scaled by scl_slope and scl_inter.
      imageData = bg.imgRAS
      const { scl_slope, scl_inter } = bg.hdr
      const toRaw = (v: number) => (v - scl_inter) / scl_slope
      maxVal =
        Math.max(
          Math.abs(toRaw(bg.globalMin)),
          Math.abs(toRaw(bg.globalMax)),
        ) || 1
    }
    status.textContent = `Interpolating ${plane} slices…`
    const t0 = performance.now()
    const filled = await interpolateMaskSlices(
      dr.bitmap,
      dr.dims,
      imageData,
      maxVal,
      undefined,
      undefined,
      {
        sliceType: axis,
        useIntensityGuided: useIntensity,
        intensityWeight: Number(alphaSlider.value) / 100,
        intensitySigma: Number(sigmaSlider.value) / 100,
        binaryThreshold: Number(threshSlider.value) / 100,
        applySmoothingToSlices: smoothCb.checked,
      },
    )
    const ms = (performance.now() - t0).toFixed(0)
    if (revision !== start) {
      status.textContent = 'Drawing changed while interpolating: try again.'
      return
    }
    // Fill only empty voxels: the worker may label over drawn ones.
    const old = dr.bitmap
    let added = 0
    for (let i = 0; i < filled.length; i++) {
      if (old[i]) filled[i] = old[i]
      else if (filled[i]) added++
    }
    if (!added) {
      status.textContent = `Nothing to fill: draw on two ${plane} slices with a gap between.`
      return
    }
    dr.pushUndo() // the interpolation is one undoable edit
    dr.update(filled) // emits drawingChanged synchronously
    const filledAt = revision
    const done = `Filled ${added} voxels between ${plane} slices, ${ms} ms`
    status.textContent = done
    // The lookup copies the bitmap to a worker: run it after the edit, and not
    // awaited, so edit() resumes the wand now. Skip the span if anything since
    // changed the drawing or the status (a tool hint, Stats).
    void findDrawingBoundarySlices(axis, filled, dr.dims).then((range) => {
      if (!range || revision !== filledAt || status.textContent !== done) return
      // 0-based voxel indices of the whole drawing on this axis, not only the
      // filled gap. Span first: the one-line footer clips the tail when narrow.
      const Plane = plane[0].toUpperCase() + plane.slice(1)
      status.textContent = `${Plane} span ${range.first}-${range.last} · ${added} voxels filled in ${ms} ms`
    })
  })
