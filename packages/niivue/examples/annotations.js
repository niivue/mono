import { annotationAnchorMM } from '../src/annotation/sliceProjection.ts'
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
const fillLabel = document.getElementById('fillLabel')
const fillOpacity = document.getElementById('fillOpacity')
const fromCenterCheck = document.getElementById('fromCenterCheck')
const handleGrabCheck = document.getElementById('handleGrabCheck')
const labelSelect = document.getElementById('labelSelect')
const loadBtn = document.getElementById('loadBtn')
const loadFile = document.getElementById('loadFile')
const navGroup = document.getElementById('navGroup')
const redoBtn = document.getElementById('redoBtn')
const saveBtn = document.getElementById('saveBtn')
const secondaryDrag = document.getElementById('secondaryDrag')
const selectedPanel = document.getElementById('selectedPanel')
const selLabel = document.getElementById('selLabel')
const shapeOptions = document.getElementById('shapeOptions')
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

selLabel.innerHTML = labelSelect.innerHTML

// Picking a palette label recolours only: width and fill alpha stay (a
// restored width may sit between the slider's steps). A label outside the
// palette keeps its colours (undefined).
function recolor(style, label) {
  const colors = LABEL_COLORS[label]
  if (!colors) return
  const [r, g, b] = colors.fill
  return {
    ...style,
    fillColor: [r, g, b, style.fillColor[3]],
    strokeColor: colors.stroke,
  }
}

function updateStyle() {
  const style = recolor(nv1.annotationStyle, parseInt(labelSelect.value, 10))
  if (style) nv1.annotationStyle = style
  showSwatch()
}

// The swatch shows the current stroke colour (a document may restore one
// that differs from the label's palette colour).
function showSwatch() {
  const [r, g, b] = nv1.annotationStyle.strokeColor.map((v) =>
    Math.round(v * 255),
  )
  // --ink tints the swatch, the Tool menu border and the new-shape sliders.
  document.documentElement.style.setProperty('--ink', `rgb(${r},${g},${b})`)
}

// Plain-language names (every DRAG_MODE gets a Right drag option, so a
// restored mode always shows).
const DRAG_NAMES = {
  none: 'Nothing',
  contrast: 'Contrast (box)',
  measurement: 'Measure distance',
  pan: 'Pan',
  slicer3D: 'Zoom',
  callbackOnly: 'Nothing (app event)',
  roiSelection: 'Zoom box',
  angle: 'Measure angle',
  crosshair: 'Move crosshair',
  windowing: 'Window/level (brightness)',
  crosshairPan: 'Crosshair or pan',
  slice: 'Scroll slices',
}
for (const [name, value] of Object.entries(DRAG_MODE))
  if (typeof value === 'number')
    secondaryDrag.add(new Option(DRAG_NAMES[name] ?? name, String(value)))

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
  select:
    'Click a shape to select it, drag it to move, drag its square handles to reshape. Delete removes it; Esc deselects.',
  erase: 'Drag over shapes to erase what you cross.',
  freehand: 'Drag to draw. Set Brush to 1 or less for a closed polygon.',
  ellipse: ELLIPSE,
  rectangle: BOX,
  circle: CIRCLE,
  line: LINE,
  arrow: 'Press where the arrow points, then drag to the tail.',
  spline: CLICKS,
  bezier:
    'Click for a corner, drag for a curve; click the first point or double-click to close.',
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
// Click to place suits two-point shapes and contours that close on a click
// (interactions.ts): every tool but these.
const NO_CLICK_PLACE = [
  'bezier',
  'freehand',
  'text',
  'measurePoint',
  'measureAngle',
  'measureCobbAngle',
]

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

// The Tool menu is the one thing that decides what a left drag does:
// navigating (a DRAG_MODE), selecting, erasing or drawing a shape.
const navMode = (tool) =>
  tool.startsWith('nav:') ? parseInt(tool.slice(4), 10) : null
const isShapeTool = (tool) =>
  navMode(tool) === null && tool !== 'select' && tool !== 'erase'

function applyTool() {
  const tool = toolSelect.value
  const nav = navMode(tool)
  if (nav !== null) nv1.primaryDragMode = nav
  nv1.annotationIsEnabled = nav === null
  nv1.annotationIsErasing = tool === 'erase'
  nv1.annotationPressMode = tool === 'select' ? 'edit' : 'add'
  if (isShapeTool(tool)) nv1.annotationTool = tool
  showToolOptions()
  // Navigating may have dropped the selection the panel still names.
  if (tool === 'select') showSelection()
}
toolSelect.onchange = applyTool

const sliceTypeSelect = document.getElementById('sliceType')
sliceTypeSelect.onchange = () => {
  nv1.sliceType = parseInt(sliceTypeSelect.value, 10)
}
const crosshairCheck = document.getElementById('crosshairCheck')
crosshairCheck.onchange = () => {
  nv1.crosshairWidth = crosshairCheck.checked ? 1 : 0
}
const themeSelect = document.getElementById('themeSelect')
themeSelect.onchange = () => {
  document.documentElement.style.colorScheme = themeSelect.value
}
if (!CSS.supports('color', 'light-dark(white, black)')) {
  themeSelect.value = 'light'
  themeSelect.disabled = true
}

// Only the current tool's options show, like a ribbon's contextual tab.
function showToolOptions() {
  const tool = toolSelect.value
  const shape = isShapeTool(tool)
  const show = (el, on) => {
    el.closest('label').hidden = !on
  }
  shapeOptions.hidden = !shape
  show(fillOpacity, !UNFILLED.has(tool))
  show(textInput, tool === 'text')
  show(clickPlaceCheck, !NO_CLICK_PLACE.includes(tool))
  show(fromCenterCheck, /ellipse|circle/i.test(tool))
  show(brushRadius, tool === 'freehand' || tool === 'erase')
  // Handles grab only outside a shape tool; Select always reshapes.
  show(handleGrabCheck, navMode(tool) !== null)
  selectedPanel.hidden = tool !== 'select'
  showBrush()
  showToolHint()
}

function showToolHint() {
  const tool = toolSelect.value
  toolHint.value =
    navMode(tool) !== null
      ? 'Drag on a slice to navigate. Pick Select, Erase or a shape from the Tool menu to annotate; Ctrl+Z undoes.'
      : (TOOL_HINTS[tool] ?? '')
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
  brushLabel.value =
    r <= 1 && toolSelect.value !== 'erase' ? 'Polygon' : r.toFixed(1)
}

// The viewer's left-drag mode as a Tool value; a restored mode outside the
// menu gets its own entry.
function navTool() {
  const value = `nav:${nv1.primaryDragMode}`
  if (!toolSelect.querySelector(`option[value="${value}"]`)) {
    const name = Object.keys(DRAG_MODE).find(
      (k) => DRAG_MODE[k] === nv1.primaryDragMode,
    )
    navGroup.append(new Option(DRAG_NAMES[name] ?? name, value))
  }
  return value
}

function toolFromViewer() {
  if (!nv1.annotationIsEnabled) return navTool()
  if (nv1.annotationIsErasing) return 'erase'
  if (nv1.annotationPressMode === 'edit') return 'select'
  return nv1.annotationTool
}

// The toolbar shows the viewer's state (also after a document loads or drops).
function syncControls() {
  // A document saved with 'auto' opens in Add, which this page always uses.
  if (nv1.annotationPressMode === 'auto') nv1.annotationPressMode = 'add'
  toolSelect.value = toolFromViewer()
  // A restored label outside the menu gets its own entry.
  const label = String(nv1.annotationActiveLabel)
  if (![...labelSelect.options].some((o) => o.value === label))
    labelSelect.add(new Option(label, label))
  labelSelect.value = label
  showSwatch()
  clickPlaceCheck.checked = nv1.annotationIsClickToPlace
  fromCenterCheck.checked = nv1.annotationIsDrawnFromCenter
  handleGrabCheck.checked = nv1.annotationIsHandleGrab
  secondaryDrag.value = nv1.secondaryDragMode
  crosshairCheck.checked = nv1.crosshairWidth > 0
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

secondaryDrag.onchange = function () {
  nv1.secondaryDragMode = parseInt(this.value, 10)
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
  // where NiiVue ignores keys. It cancels a half-drawn shape, else deselects,
  // else returns to the last navigate tool.
  if (e.key === 'Escape') {
    if (nv1.cancelAnnotationInProgress()) return
    if (nv1.selectedAnnotation) nv1.selectAnnotation(null)
    else if (navMode(toolSelect.value) === null) {
      toolSelect.value = navTool()
      applyTool()
    }
    return
  }
  if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
  if ((e.key === 'Delete' || e.key === 'Backspace') && nv1.selectedAnnotation) {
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

syncControls()

nv1.addEventListener('locationChange', (e) => {
  document.getElementById('location').textContent = e.detail.string
})

// Selected shape panel: every edit is one undoable replace of that shape.
const shapeList = document.getElementById('shapeList')
const selEdit = document.getElementById('selEdit')
const selFill = document.getElementById('selFill')
const selStroke = document.getElementById('selStroke')
const selText = document.getElementById('selText')
const selStats = document.getElementById('selStats')
const VIEW_NAMES = ['axial', 'coronal', 'sagittal']
function shapeName(ann) {
  const type = ann.shape?.type ?? 'freehand'
  // Not a selector: a document's type may hold a quote.
  const option = [...toolSelect.options].find((o) => o.value === type)
  return option ? option.textContent.replace(/ \(.*$/, '') : type
}

function selected() {
  return nv1.annotations.find((a) => a.id === nv1.selectedAnnotation)
}

function editSelected(change) {
  const ann = selected()
  if (!ann) return
  // Appearance only: keep the stats, which another frame would read differently.
  nv1.replaceAnnotations([ann.id], [{ ...ann, ...change(ann) }], true)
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
  return lines.join(', ')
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
}

shapeList.onchange = function () {
  nv1.selectAnnotation(this.value || null)
  const ann = selected()
  // The renderer's placement: an imported shape may lack anchorMM.
  const mm = ann && annotationAnchorMM(ann)
  if (mm) nv1.crosshairPos = nv1.model.mm2scene(mm)
  showSelection()
}
selLabel.onchange = function () {
  const label = parseInt(this.value, 10)
  editSelected((ann) => ({
    label,
    style: recolor(ann.style, label) ?? ann.style,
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
  // Restoring the old note refreshes this field: read the edit first.
  const note = this.value
  nv1.setAnnotationText(ann.id, noteBefore)
  nv1.replaceAnnotations([ann.id], [{ ...ann, text: note || undefined }], true)
  if (wasSelected) nv1.selectAnnotation(ann.id)
  noteBefore = note
  showSelection()
}
document.getElementById('selDelete').onclick = () => {
  if (nv1.selectedAnnotation) nv1.removeAnnotation(nv1.selectedAnnotation, true)
  showSelection()
}
// NiiVue has no selection event: refresh after anything that can change it.
nv1.addEventListener('annotationChanged', (e) => {
  document.getElementById('location').textContent =
    `Annotation: ${e.detail.action} | ${nv1.annotations.length} annotation(s)`
  // A text box placed with the Text tool takes the field's text.
  if (e.detail.action === 'draw' && textInput.value)
    for (const id of e.detail.added) {
      const ann = nv1.annotations.find((a) => a.id === id)
      if (ann?.shape?.type === 'text')
        nv1.setAnnotationText(id, textInput.value)
    }
  showSelection()
})
// The Layout menu follows a document load or the view-mode key (V) too.
nv1.addEventListener('sliceTypeChange', (e) => {
  sliceTypeSelect.value = e.detail.sliceType
})
nv1.addEventListener('documentLoaded', () => {
  syncControls()
  showSelection()
})
nv1.addEventListener('slicePointerUp', showSelection)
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
