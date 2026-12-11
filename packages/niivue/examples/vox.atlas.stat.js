import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const aboutBtn = document.getElementById('aboutBtn')
const colorBtn = document.getElementById('colorBtn')
const colorbarCheck = document.getElementById('colorbarCheck')
const darkCheck = document.getElementById('darkCheck')
const gl1 = document.getElementById('gl1')
const legendCheck = document.getElementById('legendCheck')
const legendToggleCheck = document.getElementById('legendToggleCheck')
const nearestCheck = document.getElementById('nearestCheck')
const opacitySlider = document.getElementById('opacitySlider')
const opacitySlider2 = document.getElementById('opacitySlider2')
const outlineSlider = document.getElementById('outlineSlider')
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
// Opacity 0 also drops the stat colorbar (collectColorbars skips undrawn volumes).
opacitySlider2.oninput = function () {
  nv1.setVolume(2, {
    opacity: this.value * 0.01,
  })
}
legendToggleCheck.onchange = function () {
  nv1.isLegendToggleEnabled = this.checked
}
outlineSlider.oninput = function () {
  // 0 fills each region; a positive value is the neighbour probe distance in
  // the atlas' own voxels, so a wider setting draws a thicker border.
  nv1.setAtlasOutline(parseInt(this.value, 10), 1)
}
legendCheck.onchange = async function () {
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
  {
    url: '/volumes/mni152.nii.gz',
    calMin: 30,
    calMax: 80,
    isColorbarVisible: false,
  },
  { url: '/volumes/aal.nii.gz' },
  {
    url: '/volumes/spmMotor.nii.gz',
    colormap: 'hot',
    calMin: 3,
    calMax: 8,
  },
]
await nv1.loadVolumes(volumeList)
// Registered under its file name; a `labels` array makes it a label map.
await nv1.addColormapFromUrl('/volumes/aal.json')
await nv1.setVolume(1, { colormap: 'aal' })
darkCheck.onclick()
colorbarCheck.onclick() // the box starts checked; show the overlay's colorbar
//nearestCheck.onclick()
opacitySlider.oninput()
opacitySlider2.oninput()
