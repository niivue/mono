import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const gl1 = document.getElementById('gl1')

const checkCutaway = document.getElementById('checkCutaway')
const clipSelect = document.getElementById('clipSelect')
const colorSelect = document.getElementById('colorSelect')

checkCutaway.onclick = function () {
  nv1.isClipPlaneCutaway = this.checked
}
const nv1 = new NiiVue()
window.nv1 = nv1
bindCommonControls(nv1, { clipPresets: clipSelect, clipColor: colorSelect })
await nv1.attachToCanvas(gl1)
nv1.sliceType = 4
await nv1.loadVolumes([{ url: '/volumes/mni152.nii.gz' }])
clipSelect.onchange()
