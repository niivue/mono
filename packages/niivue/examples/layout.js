import NiiVue, { DRAG_MODE } from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const colorBtn = document.getElementById('colorBtn')
const darkCheck = document.getElementById('darkCheck')
const flipH = document.getElementById('flipH')
const flipV = document.getElementById('flipV')
const forceRenderCheck = document.getElementById('forceRenderCheck')
const gl1 = document.getElementById('gl1')
const heroPosition = document.getElementById('heroPosition')
const heroSlide = document.getElementById('heroSlide')
const marginSlide = document.getElementById('marginSlide')
const mosaicBtn = document.getElementById('mosaicBtn')
const mosaicStr = document.getElementById('mosaicStr')
const multiplanarType = document.getElementById('multiplanarType')
const orientText = document.getElementById('orientText')
const primaryDrag = document.getElementById('primaryDrag')
const radioCheck = document.getElementById('radioCheck')
const rotCCW = document.getElementById('rotCCW')
const rotCW = document.getElementById('rotCW')
const rulerCheck = document.getElementById('rulerCheck')
const sagNose = document.getElementById('sagNose')
const secondaryDrag = document.getElementById('secondaryDrag')
const sizeCheck = document.getElementById('sizeCheck')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')

marginSlide.oninput = function () {
  nv1.tileMargin = this.value * 2
}

heroSlide.oninput = function () {
  nv1.heroFraction = this.value * 0.1
}

heroPosition.onchange = function () {
  nv1.heroPosition = this.value
}

sizeCheck.onclick = function () {
  nv1.isEqualSize = this.checked
}

darkCheck.onclick = function () {
  nv1.volumeIsAlphaClipDark = this.checked
}

function updateMultiplanarEnabled() {
  const isDisabled = parseInt(sliceType.value, 10) !== 3
  multiplanarType.disabled = isDisabled
  heroSlide.disabled = isDisabled
  heroPosition.disabled = isDisabled
  forceRenderCheck.disabled = isDisabled
  const isMosaic = parseInt(sliceType.value, 10) === 5
  mosaicStr.disabled = !isMosaic
}

multiplanarType.onchange = function () {
  nv1.multiplanarType = parseInt(this.value, 10)
}

sliceType.onchange = () => {
  const v = parseInt(sliceType.value, 10)
  updateMultiplanarEnabled()
  if (v > 4) {
    nv1.mosaicString = mosaicStr.value
    return
  }
  nv1.mosaicString = ''
  nv1.sliceType = v
}

updateMultiplanarEnabled()

mosaicBtn.onclick = () => {
  window.alert(
    'Choose axial (A), coronal (C) or sagittal (S) slices. Modify with cross slices (X), renderings (R).',
  )
}

mosaicStr.addEventListener('keyup', (_e) => {
  sliceType.value = '5'
  nv1.mosaicString = mosaicStr.value
})

gl1.ondblclick = (e) => {
  if (nv1.heroFraction <= 0) return
  const rect = gl1.getBoundingClientRect()
  const x = (e.clientX - rect.left) * (gl1.width / rect.width)
  const y = (e.clientY - rect.top) * (gl1.height / rect.height)
  const hit = nv1.view?.hitTest(x, y)
  if (!hit) return
  const tiles = nv1.view?.screenSlices
  if (!tiles?.[hit.tileIndex]) return
  const clickType = tiles[hit.tileIndex].axCorSag
  if (clickType === nv1.heroSliceType) {
    nv1.heroSliceType = 4 // RENDER
  } else {
    nv1.heroSliceType = clickType
  }
}
radioCheck.onclick = function () {
  nv1.isRadiological = this.checked
}
// Independent of Radiological: AFNI sets left/right and the sagittal nose
// separately. 'auto' (null) keeps sagittal following the radiological switch.
sagNose.onchange = function () {
  nv1.isSagittalNoseLeft = this.value === 'auto' ? null : this.value === 'left'
}
rotCCW.onclick = () => nv1.rotate2D(-1)
rotCW.onclick = () => nv1.rotate2D(1)
flipH.onclick = () => nv1.flip2D('horizontal')
flipV.onclick = () => nv1.flip2D('vertical')
// 'corner' draws one label (e.g. RS) at each 2D tile's top-left corner, which
// keeps the letters off the brain on short, wide multiplanar canvases.
orientText.onchange = function () {
  nv1.orientationTextPosition = this.value
}
primaryDrag.onchange = function () {
  nv1.primaryDragMode = parseInt(this.value, 10)
}
secondaryDrag.onchange = function () {
  nv1.secondaryDragMode = parseInt(this.value, 10)
}
rulerCheck.onclick = function () {
  nv1.isRulerVisible = this.checked
}
forceRenderCheck.onclick = function () {
  nv1.showRender = Number(this.checked)
}

const nv1 = new NiiVue({
  isColorbarVisible: true,
  // Letterboxed, a single slice grows into the free space only as it zooms.
  isSingleViewFillCanvas: false,
  secondaryDragMode: DRAG_MODE.pan,
  backgroundColor: [0.2, 0.2, 0.2, 1],
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  backgroundColor: colorBtn,
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
await nv1.attachToCanvas(gl1)
const volumeList = [{ url: '/volumes/mni152.nii.gz' }]
await nv1.loadVolumes(volumeList)
await nv1.loadMeshes([{ url: '/meshes/dpsv.trx' }])
sliceType.onchange()
