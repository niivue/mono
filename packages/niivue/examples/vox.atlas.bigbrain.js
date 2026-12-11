import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const aboutBtn = document.getElementById('aboutBtn')
const colorBtn = document.getElementById('colorBtn')
const colorbarCheck = document.getElementById('colorbarCheck')
const darkCheck = document.getElementById('darkCheck')
const gl1 = document.getElementById('gl1')
const legendCheck = document.getElementById('legendCheck')
const nearestCheck = document.getElementById('nearestCheck')
const opacitySlider = document.getElementById('opacitySlider')
const webgpuCheck = document.getElementById('webgpuCheck')

// Label volumes default to nearest (NIFTI_INTENT_LABEL or a label colormap);
// this overrides it for the atlas.
nearestCheck.onclick = function () {
  nv1.setVolume(1, { isNearestInterpolation: this.checked })
}
darkCheck.onclick = function () {
  nv1.volumeIsAlphaClipDark = this.checked
}
opacitySlider.oninput = function () {
  nv1.setVolume(1, {
    opacity: this.value * 0.01,
  })
}
legendCheck.onclick = async function () {
  await nv1.setVolume(1, { isLegendVisible: this.checked })
}
colorbarCheck.onclick = function () {
  nv1.isColorbarVisible = this.checked
}
aboutBtn.onclick = () => {
  window.alert('The Automated Anatomical Labeling atlas PMID: 11771995.')
}

// Click a legend colour box to hide/show that region, double-click to show only
// it; the name moves the crosshair.
const nv1 = new NiiVue({
  backgroundColor: [0.3, 0.3, 0.5, 1],
  isLegendToggleEnabled: true,
})
bindCommonControls(nv1, {
  backend: webgpuCheck,
  backgroundColor: colorBtn,
  location: document.getElementById('location'),
  locationPrefix: '&nbsp;&nbsp;',
})
await nv1.attachToCanvas(gl1)

nv1.showRender = 1
var volumeList = [
  { url: '/volumes/bigbrain/ICBM2009asym.nii.gz' },
  { url: '/volumes/bigbrain/bigbrain.nii.gz' },
]
await nv1.loadVolumes(volumeList)
// Registered under its file name; a `labels` array makes it a label map.
await nv1.addColormapFromUrl('/volumes/bigbrain/bigbrain.json')
await nv1.setVolume(1, { colormap: 'bigbrain' })
darkCheck.onclick()
legendCheck.onclick()
nearestCheck.onclick()
opacitySlider.oninput()
