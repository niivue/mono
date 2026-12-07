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
const editRadio = document.getElementById('editRadio')
const fillLabel = document.getElementById('fillLabel')
const fillOpacity = document.getElementById('fillOpacity')
const fromCenterCheck = document.getElementById('fromCenterCheck')
const handleGrabCheck = document.getElementById('handleGrabCheck')
const labelSelect = document.getElementById('labelSelect')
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
  const colors = LABEL_COLORS[parseInt(labelSelect.value, 10)]
  if (colors) {
    const style = nv1.annotationStyle
    const [r, g, b] = colors.fill
    nv1.annotationStyle = {
      ...style,
      fillColor: [r, g, b, style.fillColor[3]],
      strokeColor: colors.stroke,
    }
  }
  showSwatch()
}

// The swatch shows the current stroke colour (a document may restore one
// that differs from the label's palette colour).
function showSwatch() {
  const [r, g, b] = nv1.annotationStyle.strokeColor.map((v) =>
    Math.round(v * 255),
  )
  // --ink tints the swatch, sliders, switch, focus rings and hint bar.
  document.documentElement.style.setProperty('--ink', `rgb(${r},${g},${b})`)
}

// Plain-language names (every DRAG_MODE gets an option, so a restored mode
// always shows).
const DRAG_NAMES = {
  none: 'Nothing',
  contrast: 'Contrast (box)',
  measurement: 'Measure distance',
  pan: 'Pan',
  slicer3D: 'Zoom',
  callbackOnly: 'Nothing (app event)',
  roiSelection: 'Selection box',
  angle: 'Measure angle',
  crosshair: 'Move crosshair',
  windowing: 'Window/level (brightness)',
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
  'Click to add points; double-click to close (with Click to place, also click the first point).'
const SNAP = ' The edge snaps to image boundaries.'
const LINE = 'Drag from start to end.'
const BIDIR = 'Drag along the long axis; the short axis is added for you.'
const ELLIPSE = `${BOX} With Start at center, press at the center.`
// Circles are square boxes unless Start at center makes the press the center.
const CIRCLE =
  'Drag corner to corner; with Start at center, drag out the radius.'
const TOOL_HINTS = {
  '': 'Start here: pick a tool, then drag on any 2D slice. Edit selects and reshapes. Esc returns to navigating; Ctrl+Z undoes.',
  freehand: 'Drag to draw. Set Brush to 1 or less for a closed polygon.',
  ellipse: ELLIPSE,
  rectangle: BOX,
  circle: CIRCLE,
  line: LINE,
  arrow: 'Press where the arrow points, then drag to the tail.',
  spline: CLICKS,
  livewire: CLICKS + SNAP,
  bidirectional: BIDIR,
  text: 'Type the label text, then click a slice to place it.',
  measureEllipse: ELLIPSE,
  measureRect: BOX,
  measureCircle: CIRCLE,
  measureSpline: CLICKS,
  measureLivewire: CLICKS + SNAP,
  measureLine: LINE,
  measureBidirectional: BIDIR,
  measurePoint: 'Click a point to read its value.',
  measureAngle: 'Click 3 points: arm, vertex, arm.',
  measureCobbAngle: 'Click 4 points: two lines.',
}
// Two-point shapes, and contours that close on a click (interactions.ts).
const CLICK_PLACE_TOOLS = [
  'ellipse',
  'rectangle',
  'circle',
  'line',
  'arrow',
  'spline',
  'livewire',
  'bidirectional',
  'measureEllipse',
  'measureRect',
  'measureCircle',
  'measureSpline',
  'measureLivewire',
  'measureLine',
  'measureBidirectional',
]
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
  // The eraser (any active tool) uses the brush radius too.
  const erasing = eraseRadio.checked && tool !== ''
  // Edit works on every shape, so it needs no tool; Add and Erase do.
  const drawing = tool !== '' && drawRadio.checked
  brushRadius.disabled = !(drawing && tool === 'freehand') && !erasing
  // From Edit, Add and Erase bring back the last tool.
  drawRadio.disabled = eraseRadio.disabled = tool === '' && !editRadio.checked
  textInput.disabled = !drawing || tool !== 'text'
  clickPlaceCheck.disabled = !drawing || !CLICK_PLACE_TOOLS.includes(tool)
  fromCenterCheck.disabled = !drawing || !FROM_CENTER_TOOLS.includes(tool)
  showBrush()
  showToolHint()
}

function showToolHint() {
  const tool = toolSelect.value
  toolHint.value = editRadio.checked
    ? 'Edit: click a shape to select it, drag it to move, drag its square handles to reshape, Delete removes it. Esc deselects, then exits.'
    : eraseRadio.checked && tool !== ''
      ? 'Erase: drag over shapes to erase what you cross.'
      : tool
        ? `${TOOL_HINTS[tool] ?? ''} To select a shape, switch to Edit.`
        : TOOL_HINTS['']
}

// The hint line also explains whatever control the pointer or keyboard is on,
// so the help in each title is readable without waiting for a tooltip.
// The Tool menu keeps the current tool's hint, since that is what it controls.
function showControlHelp(e) {
  const help = e.target !== toolSelect && e.target.closest('[title]')?.title
  if (help) toolHint.value = help
  else showToolHint()
}
const header = document.querySelector('header')
header.addEventListener('pointerover', showControlHelp)
header.addEventListener('focusin', showControlHelp)
header.addEventListener('pointerleave', showToolHint)
header.addEventListener('focusout', showToolHint)

// At 1 or below freehand draws a polygon; the eraser always uses the radius.
function showBrush() {
  const r = nv1.annotationBrushRadius
  brushLabel.value = r <= 1 && !eraseRadio.checked ? 'Polygon' : r.toFixed(1)
}

// Add and Edit set what a press does (pressMode); Erase is its own flag.
function applyMode() {
  const tool = toolSelect.value
  // Picking a tool means drawing: leave Edit for Add.
  nv1.annotationIsEnabled = tool !== '' || editRadio.checked
  if (tool) nv1.annotationTool = tool
  nv1.annotationIsErasing = eraseRadio.checked
  nv1.annotationPressMode = editRadio.checked ? 'edit' : 'add'
  showToolOptions()
}

toolSelect.onchange = function () {
  if (this.value && editRadio.checked) drawRadio.checked = true
  applyMode()
}

// The toolbar shows the viewer's state (also after a document loads or drops).
function syncControls() {
  toolSelect.value =
    nv1.annotationIsEnabled && nv1.annotationPressMode !== 'edit'
      ? nv1.annotationTool
      : ''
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
  // A document saved with 'auto' opens in Add, which this page always uses.
  if (nv1.annotationPressMode === 'auto') nv1.annotationPressMode = 'add'
  const editing = nv1.annotationPressMode === 'edit'
  eraseRadio.checked = nv1.annotationIsErasing
  editRadio.checked = editing && !nv1.annotationIsErasing
  drawRadio.checked = !editing && !nv1.annotationIsErasing
  show3dCheck.checked = nv1.annotationIsVisibleIn3D
  // A restored value may exceed a slider's range (other pages allow more).
  const fit = (slider, v) => {
    slider.max = Math.max(Number(slider.max), v)
    slider.value = v
  }
  fit(brushRadius, nv1.annotationBrushRadius)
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

drawRadio.onchange =
  editRadio.onchange =
  eraseRadio.onchange =
    () => {
      // Edit picks shapes, not tools.
      if (editRadio.checked) toolSelect.value = ''
      else if (!toolSelect.value) toolSelect.value = nv1.annotationTool
      applyMode()
    }

labelSelect.onchange = function () {
  nv1.annotationActiveLabel = parseInt(this.value, 10)
  updateStyle()
}

brushRadius.oninput = function () {
  nv1.annotationBrushRadius = parseFloat(this.value)
  showBrush()
}

// Fill and Line width change only their own field: a restored custom label keeps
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
// Clear also empties the undo history, so it asks first.
clearBtn.onclick = () => {
  const n = nv1.annotations.length
  if (n === 0) return
  if (confirm(`Delete all ${n} annotation(s)?`)) nv1.clearAnnotations()
}

// Standard shortcuts; undo and redo are ignored while typing in a field.
document.addEventListener('keydown', (e) => {
  // Esc works from the text field too, and with the pointer off the canvas,
  // where NiiVue ignores keys. First Esc cancels a half-drawn shape.
  if (e.key === 'Escape' && toolSelect.value) {
    if (!nv1.cancelAnnotationInProgress()) {
      toolSelect.value = ''
      toolSelect.onchange()
    }
    return
  }
  // In Edit, Esc deselects, then returns to navigating.
  if (e.key === 'Escape' && editRadio.checked) {
    if (nv1.selectedAnnotation) nv1.selectAnnotation(null)
    else {
      drawRadio.checked = true
      applyMode()
    }
    return
  }
  if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
  if (
    editRadio.checked &&
    (e.key === 'Delete' || e.key === 'Backspace') &&
    nv1.selectedAnnotation
  ) {
    e.preventDefault()
    nv1.removeAnnotation(nv1.selectedAnnotation, true)
    return
  }
  const mod = e.ctrlKey || e.metaKey
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    if (e.shiftKey) nv1.annotationRedo()
    else nv1.annotationUndo()
  } else if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault()
    nv1.annotationRedo()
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
// The switch can fail or fall back to WebGL2: show the backend in use.
webgpuCheck.onchange = async function () {
  await nv1.reinitializeView({ backend: this.checked ? 'webgpu' : 'webgl2' })
  this.checked = nv1.backend === 'webgpu'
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

// Selected shape panel: every edit is one undoable replace of that shape.
const shapeList = document.getElementById('shapeList')
const selEdit = document.getElementById('selEdit')
const selLabel = document.getElementById('selLabel')
const selFill = document.getElementById('selFill')
const selStroke = document.getElementById('selStroke')
const selText = document.getElementById('selText')
const selStats = document.getElementById('selStats')
const selHow = document.getElementById('selHow')
const VIEW_NAMES = ['axial', 'coronal', 'sagittal']
// Shapes drawn as strokes or marks: no area to fill.
const UNFILLED = new Set([
  'line',
  'arrow',
  'bidirectional',
  'text',
  'measureLine',
  'measureBidirectional',
  'measurePoint',
  'measureAngle',
  'measureCobbAngle',
])

function shapeName(ann) {
  const type = ann.shape?.type ?? 'freehand'
  const option = toolSelect.querySelector(`option[value="${type}"]`)
  return option ? option.textContent.replace(/ \(.*$/, '') : type
}

function selected() {
  return nv1.annotations.find((a) => a.id === nv1.selectedAnnotation)
}

function editSelected(change) {
  const ann = selected()
  if (!ann) return
  // Stats are dropped so a measurement is measured again where it lies.
  nv1.replaceAnnotations(
    [ann.id],
    [{ ...ann, ...change(ann), stats: undefined }],
    true,
  )
  nv1.selectAnnotation(ann.id)
  showSelection()
}

const fmt = (v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3))
function statsText(st) {
  if (!st) return ''
  const lines = []
  if (st.value !== undefined) lines.push(`Value ${fmt(st.value)}`)
  if (st.angle !== undefined) lines.push(`Angle ${st.angle.toFixed(1)}°`)
  if (st.length !== undefined) lines.push(`Length ${fmt(st.length)} mm`)
  if (st.shortLength !== undefined)
    lines.push(`Short axis ${fmt(st.shortLength)} mm`)
  if (st.area > 0) {
    lines.push(`Area ${fmt(st.area)} mm²`)
    lines.push(`Mean ${fmt(st.mean)} ± ${fmt(st.stdDev)}`)
    lines.push(`Range ${fmt(st.min)} to ${fmt(st.max)}`)
  }
  return lines.join('\n')
}

function showSelection() {
  const id = nv1.selectedAnnotation
  shapeList.replaceChildren(
    new Option(nv1.annotations.length ? 'None selected' : 'No shapes yet', ''),
    ...nv1.annotations.map(
      (a, i) =>
        new Option(
          `${i + 1}. ${shapeName(a)}, label ${a.label}, ${VIEW_NAMES[a.sliceType] ?? 'slice'}`,
          a.id,
        ),
    ),
  )
  shapeList.value = id ?? ''
  const ann = selected()
  selEdit.hidden = !ann
  if (!ann) return
  if (![...selLabel.options].some((o) => o.value === String(ann.label)))
    selLabel.add(new Option(String(ann.label), String(ann.label)))
  selLabel.value = String(ann.label)
  document.getElementById('selFillRow').hidden = UNFILLED.has(ann.shape?.type)
  document.getElementById('selTextName').textContent =
    ann.shape?.type === 'text' ? 'Text' : 'Note'
  selFill.value = Math.round(ann.style.fillColor[3] * 100)
  selStroke.value = ann.style.strokeWidth
  if (document.activeElement !== selText) selText.value = ann.text ?? ''
  selStats.value = statsText(ann.stats)
  selHow.textContent = ann.shape
    ? 'Drag it on the slice to move it, or its square handles to reshape it.'
    : 'Drag it on the slice to move it. A freehand or merged region has no handles: trim it with Erase.'
}

shapeList.onchange = function () {
  if (this.value && !editRadio.checked) {
    editRadio.checked = true
    editRadio.onchange()
  }
  nv1.selectAnnotation(this.value || null)
  const ann = selected()
  // Show the slice it lies on.
  if (ann?.anchorMM) nv1.crosshairPos = nv1.model.mm2scene(ann.anchorMM)
  showSelection()
}
selLabel.onchange = function () {
  const label = parseInt(this.value, 10)
  const colors = LABEL_COLORS[label]
  editSelected((ann) => ({
    label,
    style: colors
      ? {
          ...ann.style,
          fillColor: [...colors.fill.slice(0, 3), ann.style.fillColor[3]],
          strokeColor: colors.stroke,
        }
      : ann.style,
  }))
}
selFill.onchange = function () {
  editSelected((ann) => ({
    style: {
      ...ann.style,
      fillColor: [
        ...ann.style.fillColor.slice(0, 3),
        parseInt(this.value, 10) / 100,
      ],
    },
  }))
}
selStroke.onchange = function () {
  editSelected((ann) => ({
    style: { ...ann.style, strokeWidth: parseFloat(this.value) },
  }))
}
// Typing previews live; committing records one undo step back to the note
// from before typing began. The shape is fixed at focus, as Esc can deselect it
// while the field keeps focus.
let noteId = null
let noteBefore = ''
selText.onfocus = () => {
  const ann = selected()
  noteId = ann?.id ?? null
  noteBefore = ann?.text ?? ''
}
selText.oninput = function () {
  if (noteId) nv1.setAnnotationText(noteId, this.value)
}
selText.onchange = function () {
  const ann = nv1.annotations.find((a) => a.id === noteId)
  if (!ann) return
  const wasSelected = nv1.selectedAnnotation === ann.id
  nv1.setAnnotationText(ann.id, noteBefore)
  nv1.replaceAnnotations(
    [ann.id],
    [{ ...ann, text: this.value || undefined }],
    true,
  )
  if (wasSelected) nv1.selectAnnotation(ann.id)
  noteBefore = this.value
  showSelection()
}
document.getElementById('selDelete').onclick = () => {
  if (nv1.selectedAnnotation) nv1.removeAnnotation(nv1.selectedAnnotation, true)
  showSelection()
}
document.getElementById('selDone').onclick = () => {
  nv1.selectAnnotation(null)
  showSelection()
}
// NiiVue has no selection event: refresh after anything that can change it.
nv1.addEventListener('annotationChanged', showSelection)
nv1.addEventListener('documentLoaded', showSelection)
document.getElementById('gl1').addEventListener('pointerup', showSelection)
document.addEventListener('keyup', showSelection)
showSelection()

async function main() {
  await nv1.attachToCanvas(document.getElementById('gl1'))
  await nv1.loadVolumes([
    {
      url: 'https://niivue.github.io/niivue-demo-images/CT_pitch.nii.gz',
    },
  ])
}

main()
