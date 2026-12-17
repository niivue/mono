import NiiVue, { DRAG_MODE, PEN_SHAPE, SHOW_RENDER } from '../src/index.ts'
import { bindCommonControls, isAntiAlias } from './displayControls.js'

// Bitmap drawing with the core API only; demo-ext-drawing adds interpolation
// and the extension's previewing magic wand.
const $ = (id) => document.getElementById(id)
const toolSelect = $('toolSelect')
const penColor = $('penColor')
const filledCheck = $('filledCheck')
const overwriteCheck = $('overwriteCheck')
const penShape = $('penShape')
const penSize = $('penSize')
const toleranceSlider = $('toleranceSlider')
const is2DCb = $('is2DCb')
const antiAliasCheck = $('antiAliasCheck')
const status = $('status')
const canvas = $('gl1')
const report = (text) => {
  status.textContent = text
}

const nv1 = new NiiVue({ isAntiAlias, showRender: SHOW_RENDER.ALWAYS })
const ctx = nv1.createExtensionContext()
bindCommonControls(nv1, {
  backend: $('webgpuCheck'),
  sliceType: $('sliceType'),
  location: $('location'),
})
await nv1.attachToCanvas(canvas)
$('webgpuCheck').checked = nv1.backend === 'webgpu'
await nv1.loadVolumes({ url: '/volumes/mni152.nii.gz' })
await nv1.loadDrawing('/volumes/drawing.nii.gz')

// --- Tool menu: the one control deciding what a left drag does ---
const HINTS = {
  erase: 'Drag to erase.',
  pen: 'Drag to draw.',
  rect: 'Drag a box to fill it.',
  circle: 'Drag from center to edge to fill a circle.',
  wand: 'Click to fill a region of similar intensity.',
  bucket: 'Click to fill the region around a voxel (bounded by other colors).',
  'nav:2': 'Drag to measure a length.',
  'nav:7': 'Drag one arm, then click to place the second.',
}
const SHAPES = { rect: PEN_SHAPE.RECTANGLE, circle: PEN_SHAPE.CIRCLE }

function applyTool() {
  const tool = toolSelect.value
  const shape = tool in SHAPES
  const brush = tool === 'pen' || tool === 'erase'
  const region = tool === 'wand' || tool === 'bucket'
  const colored = tool === 'pen' || shape || region
  if (tool !== 'nav:8' && !nv1.drawingVolume) nv1.createEmptyDrawing()
  // Shapes fill on dragRelease (below); wand and bucket are clicks with the pen on.
  if (tool.startsWith('nav:')) nv1.primaryDragMode = Number(tool.slice(4))
  else if (shape) nv1.primaryDragMode = DRAG_MODE.callbackOnly
  nv1.drawIsEnabled = brush || region
  nv1.drawTool = region ? tool : 'pen'
  nv1.drawPenValue = tool === 'erase' ? 0 : Number(penColor.value)
  setFilled()
  penColor.disabled = !colored
  overwriteCheck.disabled = !colored || region
  filledCheck.disabled = tool !== 'pen'
  is2DCb.disabled = !region
  penSize.disabled = penShape.disabled = !brush
  const wandMenu = $('wandMenu')
  wandMenu.classList.toggle('off', tool !== 'wand')
  wandMenu.inert = tool !== 'wand'
  if (tool !== 'wand') wandMenu.open = false
  report(HINTS[tool] ?? 'Drag to navigate.')
}
toolSelect.onchange = applyTool

let button = 0
// On the container: a renderer switch replaces the canvas.
$('canvas-container').addEventListener('pointerdown', (e) => {
  button = e.button
})
nv1.addEventListener('dragRelease', (e) => {
  const shape = SHAPES[toolSelect.value]
  const info = e.detail
  if (shape === undefined || button !== 0 || !info.mmLength) return
  nv1.drawShapeFill(shape, info.mmStart, info.mmEnd, info.axCorSag)
})
nv1.addEventListener('clickToSegment', (e) => {
  const d = e.detail
  report(
    `Filled ${d.voxelCount} voxels (${d.mL.toFixed(2)} mL)${d.hitCap ? ', stopped at the voxel cap' : ''}`,
  )
})

penColor.onchange = () => {
  if (toolSelect.value !== 'erase') nv1.drawPenValue = Number(penColor.value)
}
// Only the pen fills: the eraser would close and clear its stroke.
function setFilled() {
  nv1.drawPenFilled = nv1.drawPenAutoClose =
    toolSelect.value === 'pen' && filledCheck.checked
}
filledCheck.onchange = setFilled
overwriteCheck.onchange = () => {
  nv1.drawIsFillOverwriting = overwriteCheck.checked
}
penShape.onchange = () => {
  nv1.drawPenShape = Number(penShape.value)
}
penSize.oninput = () => {
  nv1.drawPenSize = Number(penSize.value)
  $('penSizeVal').textContent = penSize.value
}
toleranceSlider.oninput = () => {
  nv1.drawClickToSegmentTolerance = Number(toleranceSlider.value) / 100
  $('toleranceVal').textContent = nv1.drawClickToSegmentTolerance.toFixed(2)
}
is2DCb.onchange = () => {
  nv1.drawClickToSegmentIs2D = is2DCb.checked
}

// --- Undo, Redo, Clear, Open, Save, Stats ---
$('undoBtn').onclick = () => nv1.drawUndo()
$('redoBtn').onclick = () => nv1.drawRedo()
$('clearBtn').onclick = () => {
  const dr = ctx.drawing
  if (!dr) return
  dr.pushUndo()
  dr.update(new Uint8Array(dr.bitmap.length))
  report('Cleared (Undo brings it back).')
}
const openFile = $('openFile')
$('openBtn').onclick = () => openFile.click()
openFile.onchange = async () => {
  const file = openFile.files?.[0]
  openFile.value = ''
  if (!file) return
  const ok = await nv1.loadDrawing(file)
  applyTool() // loading turns the pen on whatever the tool
  report(
    ok ? `Opened ${file.name}` : `${file.name} does not match this volume.`,
  )
}
$('saveBtn').onclick = () => nv1.saveDrawing('drawing.nii.gz')
$('statsBtn').onclick = () => {
  const roi = nv1.drawingVolume
    ? nv1.getDescriptives({ volumeIndex: 0, isDrawingMask: true })
    : null
  report(
    roi?.nVox
      ? `${roi.nVox} voxels, ${roi.volumeML.toFixed(2)} mL, mean ${roi.mean.toFixed(1)} ± ${roi.stdev.toFixed(1)}, range ${roi.min.toFixed(0)}–${roi.max.toFixed(0)}`
      : 'Nothing drawn.',
  )
}

// --- View menu ---
antiAliasCheck.checked = nv1.isAntiAlias
antiAliasCheck.onchange = async () => {
  await nv1.reinitializeView({ isAntiAlias: antiAliasCheck.checked })
  antiAliasCheck.checked = nv1.isAntiAlias
}
$('opacitySlider').oninput = (e) => {
  nv1.drawOpacity = Number(e.target.value) / 100
}
$('rimCheck').onchange = (e) => {
  nv1.drawRimOpacity = e.target.checked ? 1 : -1
}
for (const btn of document.querySelectorAll('[data-nudge]')) {
  const [i, j, k] = btn.dataset.nudge.split(',').map(Number)
  btn.onclick = () => nv1.moveCrosshairInVox(i, j, k)
}

// Start from what the controls show.
nv1.drawOpacity = Number($('opacitySlider').value) / 100
nv1.drawRimOpacity = $('rimCheck').checked ? 1 : -1
nv1.drawIsFillOverwriting = overwriteCheck.checked
nv1.drawPenShape = Number(penShape.value)
nv1.drawPenSize = Number(penSize.value)
nv1.drawClickToSegmentTolerance = Number(toleranceSlider.value) / 100
nv1.drawClickToSegmentIs2D = is2DCb.checked
applyTool()
