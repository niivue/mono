import NiiVue from '../src/index.ts'
import {
  DRAG_MODE,
  MULTIPLANAR_TYPE,
  SHOW_RENDER,
  SLICE_TYPE,
} from '../src/NVConstants.ts'

const brushLabel = document.getElementById('brushLabel')
const brushRadius = document.getElementById('brushRadius')
const clearBtn = document.getElementById('clearBtn')
const clickPlaceCheck = document.getElementById('clickPlaceCheck')
const fillOpacity = document.getElementById('fillOpacity')
const fromCenterCheck = document.getElementById('fromCenterCheck')
const labelSelect = document.getElementById('labelSelect')
const loadBtn = document.getElementById('loadBtn')
const loadFile = document.getElementById('loadFile')
const modeHint = document.getElementById('modeHint')
const primaryDrag = document.getElementById('primaryDrag')
const redoBtn = document.getElementById('redoBtn')
const saveBtn = document.getElementById('saveBtn')
const secondaryDrag = document.getElementById('secondaryDrag')
const show3dCheck = document.getElementById('show3dCheck')
const strokeWidth = document.getElementById('strokeWidth')
const textInput = document.getElementById('textInput')
const toolSelect = document.getElementById('toolSelect')
const undoBtn = document.getElementById('undoBtn')
const volOpacity = document.getElementById('volOpacity')
const webgpuCheck = document.getElementById('webgpuCheck')

const LABEL_COLORS = {
  1: { fill: [1, 0, 0, 0.3], stroke: [1, 0, 0, 1] },
  2: { fill: [0, 1, 0, 0.3], stroke: [0, 1, 0, 1] },
  3: { fill: [0, 0.4, 1, 0.3], stroke: [0, 0.4, 1, 1] },
  4: { fill: [1, 1, 0, 0.3], stroke: [1, 1, 0, 1] },
}

// Picking a palette label recolours only: width and fill alpha stay (a
// restored width may sit between the slider's steps). A label outside the
// palette keeps its colours.
function updateStyle() {
  const colors = LABEL_COLORS[parseInt(labelSelect.value, 10)]
  if (!colors) return
  const style = nv1.annotationStyle
  const [r, g, b] = colors.fill
  nv1.annotationStyle = {
    ...style,
    fillColor: [r, g, b, style.fillColor[3]],
    strokeColor: colors.stroke,
  }
}

// Every drag mode, so a mode restored from a document always shows.
for (const select of [primaryDrag, secondaryDrag])
  for (const [name, value] of Object.entries(DRAG_MODE))
    if (typeof value === 'number') select.add(new Option(name, String(value)))

// The one table of which controls apply in each mode, read from NiiVue's
// pointer handling. Modes are exclusive: none, select/edit, eraser, or one tool.
// brush: freehand width (1 or less draws a closed polygon) and the eraser's
//   width; shapes ignore it. The eraser ignores the tool and cuts every label.
// fill: closed regions only; a line, arrow, probe or angle is a stroke.
// stroke: outline width, a line's or arrow's width, a probe's dot radius.
// place: click-to-place for two-point shapes and closing a spline or livewire.
// center: only ellipse and circle grow from their centre.
const CLOSED = ['label', 'fill', 'stroke', 'place']
const OPEN = ['label', 'stroke']
const MODE_CONTROLS = {
  '': [],
  select: [],
  eraser: ['brush'],
  freehand: ['label', 'fill', 'stroke', 'brush'],
  ellipse: [...CLOSED, 'center'],
  rectangle: CLOSED,
  circle: [...CLOSED, 'center'],
  spline: CLOSED,
  livewire: CLOSED,
  line: [...OPEN, 'place'],
  arrow: [...OPEN, 'place'],
  bidirectional: [...OPEN, 'place'],
  text: ['label', 'text'],
  measureEllipse: [...CLOSED, 'center'],
  measureRect: CLOSED,
  measureCircle: [...CLOSED, 'center'],
  measureSpline: CLOSED,
  measureLivewire: CLOSED,
  measureLine: [...OPEN, 'place'],
  measureBidirectional: [...OPEN, 'place'],
  measurePoint: OPEN,
  measureAngle: OPEN,
  measureCobbAngle: OPEN,
}
const MODE_HINTS = {
  select: 'Click a shape, drag a handle; Esc cancels',
  eraser: 'Drag over shapes to cut them',
  spline:
    'Click points; double-click (or, with Click to place, the first point) closes; Esc cancels',
  livewire:
    'Click points along an edge; double-click (or, with Click to place, the first point) closes; Esc cancels',
  text: 'Type text, then click a slice to place it',
  measurePoint: 'Click a voxel to probe it',
  measureAngle: 'Click 3 points: arm, vertex, arm; Esc cancels',
  measureCobbAngle: 'Click 2 points per line, 4 in all; Esc cancels',
}
MODE_HINTS.measureSpline = MODE_HINTS.spline
MODE_HINTS.measureLivewire = MODE_HINTS.livewire
// Every other tool draws with one drag (or two clicks with Click to place).
const DRAG_HINT = 'Drag on a slice to draw; Esc cancels'

function showModeControls(mode) {
  const shown = MODE_CONTROLS[mode] ?? []
  for (const el of document.querySelectorAll('[data-control]'))
    el.hidden = !shown.includes(el.dataset.control)
  modeHint.textContent = MODE_HINTS[mode] ?? (mode ? DRAG_HINT : '')
}

// Select/edit is NiiVue's handle grab with drawing off: a press on a shape's
// handle drags it, and a press elsewhere never starts a shape.
function setMode(mode) {
  const isTool = mode !== '' && mode !== 'select' && mode !== 'eraser'
  nv1.annotationIsEnabled = isTool || mode === 'eraser'
  nv1.annotationIsErasing = mode === 'eraser'
  nv1.annotationIsHandleGrab = mode === 'select'
  if (isTool) nv1.annotationTool = mode
  else nv1.selectAnnotation(null)
  showModeControls(mode)
  showBrushLabel()
}

function currentMode() {
  if (nv1.annotationIsEnabled && nv1.annotationIsErasing) return 'eraser'
  if (nv1.annotationIsEnabled) return nv1.annotationTool
  return nv1.annotationIsHandleGrab ? 'select' : ''
}

toolSelect.onchange = function () {
  setMode(this.value)
}

// The toolbar shows the viewer's state (also after a document loads or drops).
function syncControls() {
  toolSelect.value = currentMode()
  showModeControls(toolSelect.value)
  // A restored label outside the menu gets its own entry.
  const label = String(nv1.annotationActiveLabel)
  if (![...labelSelect.options].some((o) => o.value === label))
    labelSelect.add(new Option(label, label))
  labelSelect.value = label
  clickPlaceCheck.checked = nv1.annotationIsClickToPlace
  fromCenterCheck.checked = nv1.annotationIsDrawnFromCenter
  primaryDrag.value = nv1.primaryDragMode
  secondaryDrag.value = nv1.secondaryDragMode
  show3dCheck.checked = nv1.annotationIsVisibleIn3D
  // A restored value may exceed a slider's range (other pages allow more).
  const fit = (slider, v) => {
    slider.max = Math.max(Number(slider.max), v)
    slider.value = v
  }
  const r = nv1.annotationBrushRadius
  fit(brushRadius, r)
  showBrushLabel()
  const { fillColor, strokeWidth: sw } = nv1.annotationStyle
  fillOpacity.value = Math.round(fillColor[3] * 100)
  fit(strokeWidth, sw)
  volOpacity.value = Math.round((nv1.volumes[0]?.opacity ?? 1) * 100)
}

clickPlaceCheck.onchange = function () {
  nv1.annotationIsClickToPlace = this.checked
}

fromCenterCheck.onchange = function () {
  nv1.annotationIsDrawnFromCenter = this.checked
}

primaryDrag.onchange = function () {
  nv1.primaryDragMode = parseInt(this.value, 10)
}

secondaryDrag.onchange = function () {
  nv1.secondaryDragMode = parseInt(this.value, 10)
}

labelSelect.onchange = function () {
  nv1.annotationActiveLabel = parseInt(this.value, 10)
  updateStyle()
}

brushRadius.oninput = function () {
  nv1.annotationBrushRadius = parseFloat(this.value)
  showBrushLabel()
}

// Freehand at radius 1 or less draws a closed polygon; the eraser is a brush.
function showBrushLabel() {
  const r = nv1.annotationBrushRadius
  brushLabel.textContent =
    r <= 1 && toolSelect.value !== 'eraser' ? 'Polygon' : r.toFixed(1)
}

// Fill and Stroke change only their own field: a restored custom label keeps
// its colours (the palette applies when a label is picked).
fillOpacity.oninput = function () {
  const style = nv1.annotationStyle
  const [r, g, b] = style.fillColor
  nv1.annotationStyle = {
    ...style,
    fillColor: [r, g, b, parseInt(this.value, 10) / 100],
  }
}

strokeWidth.oninput = function () {
  nv1.annotationStyle = {
    ...nv1.annotationStyle,
    strokeWidth: parseFloat(this.value),
  }
}

undoBtn.onclick = () => nv1.annotationUndo()
redoBtn.onclick = () => nv1.annotationRedo()
clearBtn.onclick = () => nv1.clearAnnotations()

show3dCheck.onchange = function () {
  nv1.annotationIsVisibleIn3D = this.checked
}

volOpacity.oninput = function () {
  const opacity = parseInt(this.value, 10) / 100
  nv1.setVolume(0, { opacity })
}

saveBtn.onclick = () => nv1.saveDocument('annotations.nvd')

loadBtn.onclick = () => loadFile.click()
loadFile.onchange = async function () {
  if (this.files.length > 0) await nv1.loadDocument(this.files[0])
}

const backend = webgpuCheck.checked ? 'webgpu' : 'webgl2'
webgpuCheck.onchange = function () {
  nv1.reinitializeView({ backend: this.checked ? 'webgpu' : 'webgl2' })
}

const nv1 = new NiiVue({
  backend,
  isColorbarVisible: true,
  annotationBrushRadius: 2.0,
  crosshairWidth: 0,
  sliceType: SLICE_TYPE.MULTIPLANAR,
  multiplanarType: MULTIPLANAR_TYPE.GRID,
  showRender: SHOW_RENDER.ALWAYS,
})

nv1.addEventListener('documentLoaded', syncControls)
// Handles show on the selected shape only; with drawing off a click does not
// select, so select/edit picks the shape under the click itself. A viewer
// event, so it survives the WebGPU checkbox replacing the canvas.
nv1.addEventListener('slicePointerUp', ({ detail: { canvasX, canvasY } }) => {
  if (currentMode() !== 'select') return
  nv1.selectAnnotation(
    nv1.pickAnnotation(canvasX, canvasY)?.annotation.id ?? null,
  )
})
syncControls()

nv1.addEventListener('locationChange', (e) => {
  document.getElementById('location').textContent = e.detail.string
})

nv1.addEventListener('annotationChanged', (e) => {
  document.getElementById('location').textContent =
    `Annotation: ${e.detail.action} | ${nv1.annotations.length} annotation(s)`
})

// A text box placed with the Text tool takes the field's text.
nv1.addEventListener('annotationChanged', (e) => {
  if (e.detail.action !== 'draw' || !textInput.value) return
  for (const id of e.detail.added) {
    const ann = nv1.annotations.find((a) => a.id === id)
    if (ann?.shape?.type === 'text') nv1.setAnnotationText(id, textInput.value)
  }
})

async function main() {
  const canvas = document.getElementById('gl1')
  await nv1.attachToCanvas(canvas)
  await nv1.loadVolumes([
    {
      url: 'https://niivue.github.io/niivue-demo-images/CT_pitch.nii.gz',
    },
  ])
}

main()
