import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const autoCalCheck = document.getElementById('autoCalCheck')
const colorBtn = document.getElementById('colorBtn')
const colorbarCheck = document.getElementById('colorbarCheck')
const dprSelect = document.getElementById('dprSelect')
const fixedRangeCheck = document.getElementById('fixedRangeCheck')
const gl1 = document.getElementById('gl1')
const graphCheck = document.getElementById('graphCheck')
const graphTile = document.getElementById('graphTile')
const loadAllBtn = document.getElementById('loadAllBtn')
const nextFrame = document.getElementById('nextFrame')
const normalCheck = document.getElementById('normalCheck')
const prevFrame = document.getElementById('prevFrame')
const sliceType = document.getElementById('sliceType')
const webgpuCheck = document.getElementById('webgpuCheck')

graphCheck.onclick = function () {
  nv1.isGraphVisible = this.checked
}
graphTile.onchange = function () {
  nv1.graphPosition = this.checked ? 'multiplanar' : 'right'
}
normalCheck.onclick = function () {
  nv1.graphNormalizeValues = this.checked
}
fixedRangeCheck.onclick = function () {
  nv1.graphIsRangeCalMinMax = this.checked
}
autoCalCheck.onchange = function () {
  // When toggled on, immediately recalibrate to the current frame
  if (this.checked) {
    const vol = nv1.volumes[0]
    if (vol) nv1.recalculateCalMinMax(0, vol.frame4D ?? 0)
  }
}
colorbarCheck.onclick = function () {
  nv1.isColorbarVisible = this.checked
}
dprSelect.onchange = async () => {
  let v = dprSelect.value.trim()
  if (v.toLowerCase() === 'auto') v = '-1'
  nv1.devicePixelRatio = parseFloat(v)
}
prevFrame.onclick = () => {
  let currentVol = nv1.getFrame4D(nv1.volumes[0].id)
  currentVol--
  nv1.setFrame4D(nv1.volumes[0].id, currentVol)
}
nextFrame.onclick = () => {
  let currentVol = nv1.getFrame4D(nv1.volumes[0].id)
  currentVol++
  nv1.setFrame4D(nv1.volumes[0].id, currentVol)
}
loadAllBtn.onclick = async () => {
  const vol = nv1.volumes[0]
  if (vol.nTotalFrame4D > vol.nFrame4D) {
    loadAllBtn.textContent = 'Loading...'
    await nv1.loadDeferred4DVolumes(vol.id)
    loadAllBtn.textContent = `Loaded all ${vol.nFrame4D} frames`
  } else {
    document.getElementById('location').textContent =
      `\u00a0\u00a0All ${vol.nFrame4D} frames are loaded.`
  }
}
function handleFrameChange(_volume, frame) {
  if (autoCalCheck.checked) {
    nv1.recalculateCalMinMax(0, frame)
  }
}
const nv1 = new NiiVue({
  backgroundColor: [0.1, 0.1, 0.1, 1],
  isGraphVisible: true,
  isFrameHotKeyEnabled: true,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  sliceType,
  backgroundColor: colorBtn,
  location: document.getElementById('location'),
  locationPrefix: '\u00a0\u00a0',
})
nv1.addEventListener('frameChange', (e) =>
  handleFrameChange(e.detail.volume, e.detail.frame),
)
await nv1.attachToCanvas(gl1)
nv1.showRender = 1
var volumeList = [{ url: '/volumes/mpld_asl.nii.gz', limitFrames4D: 5 }]
await nv1.loadVolumes(volumeList)
