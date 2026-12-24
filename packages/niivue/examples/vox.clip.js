import NiiVue from '../src/index.ts'
import { bindCommonControls } from './displayControls.js'

const gl1 = document.getElementById('gl1')

const checkCutaway = document.getElementById('checkCutaway')
const clipSelect = document.getElementById('clipSelect')
const colorSelect = document.getElementById('colorSelect')
const xrayCheck = document.getElementById('xrayCheck')

checkCutaway.onclick = function () {
  nv1.isClipPlaneCutaway = this.checked
}
xrayCheck.onclick = function () {
  nv1.meshXRay = +this.checked * 0.1
}
const nv1 = new NiiVue({ meshXRay: 0.1 })
window.nv1 = nv1
bindCommonControls(nv1, { clipPresets: clipSelect, clipColor: colorSelect })
await nv1.attachToCanvas(gl1)
nv1.sliceType = 4
await nv1.loadVolumes([{ url: '/volumes/mni152.nii.gz' }])
clipSelect.onchange()
