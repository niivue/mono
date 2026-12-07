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
const drawRadio = document.getElementById('drawRadio')
const eraseRadio = document.getElementById('eraseRadio')
const fillLabel = document.getElementById('fillLabel')
const fillOpacity = document.getElementById('fillOpacity')
const fromCenterCheck = document.getElementById('fromCenterCheck')
const handleGrabCheck = document.getElementById('handleGrabCheck')
const labelSelect = document.getElementById('labelSelect')
const labelSwatch = document.getElementById('labelSwatch')
const loadBtn = document.getElementById('loadBtn')
const loadFile = document.getElementById('loadFile')
const primaryDrag = document.getElementById('primaryDrag')
const redoBtn = document.getElementById('redoBtn')
const saveBtn = document.getElementById('saveBtn')
const secondaryDrag = document.getElementById('secondaryDrag')
const show3dCheck = document.getElementById('show3dCheck')
const strokeLabel = document.getElementById('strokeLabel')
const strokeWidth = document.getElementById('strokeWidth')
const textInput = document.getElementById('textInput')
const toolHint = document.getElementById('toolHint')
const toolSelect = document.getElementById('toolSelect')
const undoBtn = document.getElementById('undoBtn')
const volLabel = document.getElementById('volLabel')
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
  showSwatch()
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

// The swatch shows the stroke colour of the active label.
function showSwatch() {
  const colors = LABEL_COLORS[parseInt(labelSelect.value, 10)]
  const c = colors ? colors.stroke : nv1.annotationStyle.strokeColor
  const [r, g, b] = c.map((v) => Math.round(v * 255))
  labelSwatch.style.background = `rgb(${r},${g},${b})`
}

// Plain-language names; every drag mode is listed so a mode restored from a
// document always shows.
const DRAG_NAMES = {
  none: 'Nothing',
  contrast: 'Contrast (box)',
  measurement: 'Measure distance',
  pan: 'Pan',
  slicer3D: '3D slicer',
  callbackOnly: 'App callback',
  roiSelection: 'ROI box',
  angle: 'Measure angle',
  crosshair: 'Move crosshair',
  windowing: 'Window/level',
  crosshairPan: 'Crosshair or pan',
  slice: 'Scroll slices',
}
for (const select of [primaryDrag, secondaryDrag])
  for (const [name, value] of Object.entries(DRAG_MODE))
    if (typeof value === 'number')
      select.add(new Option(DRAG_NAMES[name] ?? name, String(value)))

// How to use each tool, shown under the toolbar instead of in option names.
const BOX = 'Drag corner to corner; hold Shift for a square or circle.'
const CLICKS =
  'Click to add points; click the first point or double-click to close.'
const SNAP = ' The edge snaps to image boundaries.'
const ELLIPSE = BOX + ' With From center, start at the centre.'
// Circles are square boxes unless From center makes the press the centre.
const CIRCLE = 'Drag corner to corner; with From center, drag out the radius.'
const TOOL_HINTS = {
  '': 'Drag to navigate. Pick a tool to annotate.',
  freehand: 'Drag to draw. Set Brush to 1 or less for a closed polygon.',
  ellipse: ELLIPSE,
  rectangle: BOX,
  circle: CIRCLE,
  line: 'Drag from start to end.',
  arrow: 'Drag from the tail to the point.',
  spline: CLICKS,
  livewire: CLICKS + SNAP,
  bidirectional: 'Drag along the long axis; the short axis is added for you.',
  text: 'Type the label text, then click a slice to place it.',
  measureEllipse: ELLIPSE,
  measureRect: BOX,
  measureCircle: CIRCLE,
  measureSpline: CLICKS,
  measureLivewire: CLICKS + SNAP,
  measureLine: 'Drag from start to end.',
  measureBidirectional:
    'Drag along the long axis; the short axis is added for you.',
  measurePoint: 'Click a point to read its value.',
  measureAngle: 'Click 3 points: arm, vertex, arm.',
  measureCobbAngle: 'Click 4 points: two lines.',
}
const FROM_CENTER_TOOLS = [
  'ellipse',
  'circle',
  'measureEllipse',
  'measureCircle',
]

// Options that do not apply to the current tool are disabled, not hidden, so
// the toolbar never shifts under the pointer.
function showToolOptions() {
  const tool = toolSelect.value
  brushRadius.disabled = tool !== 'freehand'
  textInput.disabled = tool !== 'text'
  fromCenterCheck.disabled = !FROM_CENTER_TOOLS.includes(tool)
  const erasing = eraseRadio.checked
  toolHint.value = erasing
    ? 'Erase: drag over shapes to remove them.'
    : (TOOL_HINTS[tool] ?? '')
}

toolSelect.onchange = function () {
  nv1.annotationIsEnabled = this.value !== ''
  if (this.value) nv1.annotationTool = this.value
  showToolOptions()
}

// The toolbar shows the viewer's state (also after a document loads or drops).
function syncControls() {
  toolSelect.value = nv1.annotationIsEnabled ? nv1.annotationTool : ''
  // A restored label outside the menu gets its own entry.
  const label = String(nv1.annotationActiveLabel)
  if (![...labelSelect.options].some((o) => o.value === label))
    labelSelect.add(new Option(label, label))
  labelSelect.value = label
  showSwatch()
  clickPlaceCheck.checked = nv1.annotationIsClickToPlace
  fromCenterCheck.checked = nv1.annotationIsDrawnFromCenter
  handleGrabCheck.checked = nv1.annotationIsHandleGrab
  primaryDrag.value = nv1.primaryDragMode
  secondaryDrag.value = nv1.secondaryDragMode
  eraseRadio.checked = nv1.annotationIsErasing
  drawRadio.checked = !nv1.annotationIsErasing
  show3dCheck.checked = nv1.annotationIsVisibleIn3D
  // A restored value may exceed a slider's range (other pages allow more).
  const fit = (slider, v) => {
    slider.max = Math.max(Number(slider.max), v)
    slider.value = v
  }
  const r = nv1.annotationBrushRadius
  fit(brushRadius, r)
  brushLabel.textContent = r <= 1 ? 'Polygon' : r.toFixed(1)
  const { fillColor, strokeWidth: sw } = nv1.annotationStyle
  fillOpacity.value = Math.round(fillColor[3] * 100)
  fillLabel.value = `${fillOpacity.value}%`
  fit(strokeWidth, sw)
  strokeLabel.value = sw.toFixed(1)
  volOpacity.value = Math.round((nv1.volumes[0]?.opacity ?? 1) * 100)
  volLabel.value = `${volOpacity.value}%`
  showToolOptions()
}

clickPlaceCheck.onchange = function () {
  nv1.annotationIsClickToPlace = this.checked
}

fromCenterCheck.onchange = function () {
  nv1.annotationIsDrawnFromCenter = this.checked
}

handleGrabCheck.onchange = function () {
  nv1.annotationIsHandleGrab = this.checked
}

primaryDrag.onchange = function () {
  nv1.primaryDragMode = parseInt(this.value, 10)
}

secondaryDrag.onchange = function () {
  nv1.secondaryDragMode = parseInt(this.value, 10)
}

drawRadio.onchange = eraseRadio.onchange = function () {
  nv1.annotationIsErasing = eraseRadio.checked
  showToolOptions()
}

labelSelect.onchange = function () {
  nv1.annotationActiveLabel = parseInt(this.value, 10)
  updateStyle()
}

brushRadius.oninput = function () {
  const r = parseFloat(this.value)
  nv1.annotationBrushRadius = r
  brushLabel.textContent = r <= 1 ? 'Polygon' : r.toFixed(1)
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
  fillLabel.value = `${this.value}%`
}

strokeWidth.oninput = function () {
  nv1.annotationStyle = {
    ...nv1.annotationStyle,
    strokeWidth: parseFloat(this.value),
  }
  strokeLabel.value = parseFloat(this.value).toFixed(1)
}

undoBtn.onclick = () => nv1.annotationUndo()
redoBtn.onclick = () => nv1.annotationRedo()
// Clear cannot be undone in one step from the user's view, so it asks first.
clearBtn.onclick = () => {
  const n = nv1.annotations.length
  if (n === 0) return
  if (confirm(`Delete all ${n} annotation(s)?`)) nv1.clearAnnotations()
}

// Standard shortcuts, ignored while typing in a field.
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
  const mod = e.ctrlKey || e.metaKey
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    if (e.shiftKey) nv1.annotationRedo()
    else nv1.annotationUndo()
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault()
    nv1.annotationRedo()
  } else if (e.key === 'Escape' && toolSelect.value) {
    toolSelect.value = ''
    toolSelect.onchange()
  }
})

show3dCheck.onchange = function () {
  nv1.annotationIsVisibleIn3D = this.checked
}

volOpacity.oninput = function () {
  const opacity = parseInt(this.value, 10) / 100
  nv1.setVolume(0, { opacity })
  volLabel.value = `${this.value}%`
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
  await nv1.attachToCanvas(document.getElementById('gl1'))
  await nv1.loadVolumes([
    {
      url: 'https://niivue.github.io/niivue-demo-images/CT_pitch.nii.gz',
    },
  ])
}

main()
