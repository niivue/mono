import { UIKitMagnifierOverlay } from '@niivue/uikit'
import NiiVue, { DRAG_MODE, SHOW_RENDER } from '../src/index.ts'
import {
  backendFromUrl,
  bindCommonControls,
  isWebKit,
} from './displayControls.js'

const gl1 = document.getElementById('gl1')

const clearAllBtn = document.getElementById('clearAllBtn')
const clearAnglesBtn = document.getElementById('clearAnglesBtn')
const clearRulersBtn = document.getElementById('clearRulersBtn')
const clipCheck = document.getElementById('clipCheck')
const clipDepth = document.getElementById('clipDepth')
const fillCheck = document.getElementById('fillCheck')
const primaryDrag = document.getElementById('primaryDrag')
const renderDrag = document.getElementById('renderDrag')
const secondaryDrag = document.getElementById('secondaryDrag')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')

// Magnify is a lens, not a drag mode: the previous mode stays active and the
// menu returns to it when a press ends the lens.
let primaryMode = primaryDrag.value
let unmagnify = null
primaryDrag.onchange = function () {
  unmagnify?.()
  unmagnify = null
  if (this.value !== 'magnify') {
    primaryMode = this.value
    nv1.primaryDragMode = parseInt(this.value, 10)
    return
  }
  const lens = new UIKitMagnifierOverlay({
    radiusCss: 100,
    zoom: 3,
    onExit: () => {
      primaryDrag.value = primaryMode
      primaryDrag.onchange()
    },
  })
  const unregister = nv1.registerOverlayRenderer(lens)
  const detach = lens.attach(nv1)
  unmagnify = () => {
    detach()
    unregister()
    lens.destroy()
    nv1.drawScene()
  }
}
secondaryDrag.onchange = function () {
  nv1.secondaryDragMode = parseInt(this.value, 10)
}
const HINTS = {
  match: '3D: drag rotates the view, wheel or pinch zooms.',
  clipPlane:
    '3D: drag turns the clip plane, wheel or pinch moves it. Right drag rotates the view.',
}
function setRenderDrag(mode) {
  renderDrag.value = mode
  nv1.renderDragMode = mode
  document.getElementById('gestureHint').textContent = HINTS[mode]
}
// Depth 2 is outside the volume: no plane.
function showClip(isOn) {
  clipCheck.checked = isOn
  clipDepth.disabled = !isOn
  nv1.setClipPlane(isOn ? [0.1, 180, 20] : [2, 180, 20])
}
renderDrag.onchange = () => {
  setRenderDrag(renderDrag.value)
  if (renderDrag.value === 'clipPlane' && !clipCheck.checked) showClip(true)
}
clipCheck.onchange = () => {
  showClip(clipCheck.checked)
  setRenderDrag(clipCheck.checked ? 'clipPlane' : 'match')
}
clipDepth.oninput = () => {
  const [, azimuth, elevation] = nv1.getClipPlaneDepthAziElev()
  nv1.setClipPlane([Number(clipDepth.value), azimuth, elevation])
}
// Read the element rather than `this`: the startup call below is a bare
// call, and a module is strict mode, so `this` would be undefined.
sliceType.onchange = () => {
  const type = parseInt(sliceType.value, 10)
  nv1.sliceType = type
  // Fill Canvas only governs a lone 2D slice (axial/coronal/sagittal).
  fillCheck.disabled = type > 2
}
// Drag-mode rulers and angles are measureLine / measureAngle annotations.
const removeMeasures = (...types) => {
  nv1.cancelAnnotationInProgress()
  nv1.removeAnnotations(
    nv1.annotations
      .filter((a) => types.includes(a.shape?.type))
      .map((a) => a.id),
  )
}
clearRulersBtn.onclick = () => removeMeasures('measureLine')
clearAnglesBtn.onclick = () => removeMeasures('measureAngle')
clearAllBtn.onclick = () => removeMeasures('measureLine', 'measureAngle')
fillCheck.onchange = function () {
  nv1.isSingleViewFillCanvas = this.checked
}
function handleDragRelease(info) {
  if (info.tileIdx < 0) {
    document.getElementById('location').innerHTML = 'Invalid drag'
  } else {
    const orientNames = ['Axial', 'Coronal', 'Sagittal', 'Multi', 'Render']
    document.getElementById('location').innerHTML =
      `Tile:${info.tileIdx} ` +
      `Orient:${orientNames[info.axCorSag] ?? info.axCorSag} ` +
      `Length:${Math.round(info.mmLength)}mm ` +
      `x:${info.voxStart[0]}..${info.voxEnd[0]} ` +
      `y:${info.voxStart[1]}..${info.voxEnd[1]} ` +
      `z:${info.voxStart[2]}..${info.voxEnd[2]}`
  }
}

const initialBackend = backendFromUrl()
webgpuCheck.checked = initialBackend === 'webgpu'

const nv1 = new NiiVue({
  backgroundColor: [0.2, 0.2, 0.2, 1],
  isColorbarVisible: true,
  secondaryDragMode: DRAG_MODE.pan,
  primaryDragMode: DRAG_MODE.crosshair,
  showRender: SHOW_RENDER.ALWAYS,
  backend: initialBackend,
  isAntiAlias: !isWebKit,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
nv1.addEventListener('clipPlaneChange', (e) => {
  if (clipCheck.checked) clipDepth.value = e.detail.clipPlane[0]
})
nv1.addEventListener('dragRelease', (e) => handleDragRelease(e.detail))
// A backend switch or context recovery replaces the canvas the lens listens
// on: end the lens and restore the previous mode.
nv1.addEventListener('viewDestroyed', () => {
  if (!unmagnify) return
  primaryDrag.value = primaryMode
  primaryDrag.onchange()
})
await nv1.attachToCanvas(gl1)
sliceType.onchange()
clipCheck.onchange()
await nv1.loadVolumes({ url: '/volumes/mni152.nii.gz' })
