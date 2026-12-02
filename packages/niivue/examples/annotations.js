import NiiVue from '../src/index.ts'
import {
  DRAG_MODE,
  MULTIPLANAR_TYPE,
  SHOW_RENDER,
  SLICE_TYPE,
} from '../src/NVConstants.ts'

const annOpacity = document.getElementById('annOpacity')
const brushLabel = document.getElementById('brushLabel')
const brushRadius = document.getElementById('brushRadius')
const clearBtn = document.getElementById('clearBtn')
const clickPlaceCheck = document.getElementById('clickPlaceCheck')
const enableCheck = document.getElementById('enableCheck')
const eraserCheck = document.getElementById('eraserCheck')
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

enableCheck.onchange = function () {
  nv1.annotationIsEnabled = this.checked
}

// Every drag mode, so a mode restored from a document always shows.
for (const select of [primaryDrag, secondaryDrag])
  for (const [name, value] of Object.entries(DRAG_MODE))
    if (typeof value === 'number') select.add(new Option(name, String(value)))

function showBrush() {
  const shown = toolSelect.value === 'freehand' ? '' : 'none'
  brushRadius.style.display = shown
  brushLabel.style.display = shown
  document.querySelector('label[for="brushRadius"]').style.display = shown
}

toolSelect.onchange = function () {
  nv1.annotationTool = this.value
  showBrush()
}

// The toolbar shows the viewer's state (also after a document loads or drops).
function syncControls() {
  enableCheck.checked = nv1.annotationIsEnabled
  toolSelect.value = nv1.annotationTool
  showBrush()
  // A restored label outside the menu gets its own entry.
  const label = String(nv1.annotationActiveLabel)
  if (![...labelSelect.options].some((o) => o.value === label))
    labelSelect.add(new Option(label, label))
  labelSelect.value = label
  clickPlaceCheck.checked = nv1.annotationIsClickToPlace
  fromCenterCheck.checked = nv1.annotationIsDrawnFromCenter
  handleGrabCheck.checked = nv1.annotationIsHandleGrab
  primaryDrag.value = nv1.primaryDragMode
  secondaryDrag.value = nv1.secondaryDragMode
  eraserCheck.checked = nv1.annotationIsErasing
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
  fit(strokeWidth, sw)
  volOpacity.value = Math.round((nv1.volumes[0]?.opacity ?? 1) * 100)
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

eraserCheck.onchange = function () {
  nv1.annotationIsErasing = this.checked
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

annOpacity.oninput = function () {
  const alpha = parseInt(this.value, 10) / 100
  const style = nv1.annotationStyle
  const fc = style.fillColor
  nv1.annotationStyle = {
    ...style,
    fillColor: [fc[0], fc[1], fc[2], alpha],
  }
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
