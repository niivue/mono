import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const aboutBtn = document.getElementById('aboutBtn')
const alphaMode = document.getElementById('alphaMode')
const checkCutaway = document.getElementById('checkCutaway')
const clipSelect = document.getElementById('clipSelect')
const colorBtn = document.getElementById('colorBtn')
const colorSelect = document.getElementById('colorSelect')
const depthFadeSlide = document.getElementById('depthFadeSlide')
const gl1 = document.getElementById('gl1')
const invertCheck = document.getElementById('invertCheck')
const outlineSlide = document.getElementById('outlineSlide')
const sliceType = document.getElementById('sliceType')
const slideMin = document.getElementById('slideMin')
const slideMinNeg = document.getElementById('slideMinNeg')
const slideRange = document.getElementById('slideRange')
const slideRangeNeg = document.getElementById('slideRangeNeg')
const webgpuCheck = document.getElementById('webgpuCheck')

checkCutaway.onclick = function () {
  nv1.isClipPlaneCutaway = this.checked
}
aboutBtn.onclick = () => {
  window.alert(
    'NiiVue allows asymmetric positive and negative statistical thresholds.',
  )
}
function updateThresholds() {
  const minNeg = slideMinNeg.value * -0.1
  const maxNeg = minNeg + slideRangeNeg.value * -0.1
  const min = slideMin.value * 0.1
  const mx = min + slideRange.value * 0.1
  const cmapType = alphaMode.selectedIndex
  nv1.setVolume(1, {
    calMinNeg: minNeg,
    calMaxNeg: maxNeg,
    calMin: min,
    calMax: mx,
    colormapType: cmapType,
  })
}
slideMin.oninput = () => {
  updateThresholds()
}
slideRange.oninput = () => {
  updateThresholds()
}
slideMinNeg.oninput = () => {
  updateThresholds()
}
slideRangeNeg.oninput = () => {
  updateThresholds()
}
outlineSlide.oninput = function () {
  nv1.volumeOutlineWidth = 0.25 * this.value
}
depthFadeSlide.oninput = function () {
  nv1.volumeLayerDepthFade = this.value / 100
}
invertCheck.onchange = function () {
  // Reverses redyell and winter together, colorbars included.
  nv1.setVolume(1, { isColormapInverted: this.checked })
}
alphaMode.onchange = () => {
  updateThresholds()
}
const nv1 = new NiiVue({
  isColorbarVisible: true,
  backgroundColor: [0.1, 0.1, 0.1, 1],
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  sliceType,
  backgroundColor: colorBtn,
  clipPresets: clipSelect,
  clipColor: colorSelect,
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
await nv1.attachToCanvas(gl1)
nv1.showRender = 1
var volumeList = [
  {
    url: '/volumes/mni152.nii.gz',
    isColorbarVisible: false,
    calMin: 30,
    calMax: 80,
  },
  {
    url: '/volumes/spmMotor.nii.gz',
    colormap: 'redyell',
    colormapNegative: 'winter',
  },
]
await nv1.loadVolumes(volumeList)
updateThresholds()
clipSelect.onchange()
checkCutaway.onclick()
colorSelect.onchange()
